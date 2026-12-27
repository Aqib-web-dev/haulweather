"""Checks everything the page sends."""

from datetime import datetime, timedelta
from itertools import pairwise

from rest_framework import serializers

from trips.clients.tomtom import ALLOWED_STATES, Place
from trips.services.checkpoints import rest_seconds
from trips.services.recommendation import route_id
from trips.services.routes import MOST_ROUTES, Point, TruckRoute, distance_miles, step_miles
from trips.services.time_zones import (
    FURTHEST_AHEAD,
    TOO_FAR_AHEAD,
    DepartureError,
    SkippedTimeError,
    choose_departure,
    time_zone_at,
    to_utc,
)

TOO_SHORT = "Type at least 3 letters"
PLAN_AGAIN = "Plan the trip again to look for other routes"
WEATHER_AGAIN = "Plan the trip again to see the weather"
UNREADABLE = "Couldn't read that request. Reload the page and try again"
PICK_START = "Pick a starting place from the list"
HOW_TO_FIX = {
    "origin": PICK_START,
    "destination": "Pick a destination from the list",
    "departure_local": "Enter the departure date and time",
    "load_lb": "Enter a whole number from 0 to 50,000 lb",
    "interval_miles": "Pick 10, 25 or 50 miles",
}

INTERVALS_MILES = [10, 25, 50]
MOST_LOAD_LB = 50_000
CLOSEST_PLACES_MILES = 0.1

MOST_LINE_POINTS = 20_000
# No real trip in the lower 48 comes near these. Comparing routes takes longer with every mile,
# so a made-up line that crossed the country thousands of times would tie up the server.
MOST_LINE_MILES = 10_000
MOST_DRIVING_SECONDS = 14 * 24 * 3600

MOST_CHECKPOINTS = 600
MOST_GRID_POINTS = 1500
# From the search hour to the latest departure. The search can be up to an hour after its hour.
MOST_WAIT = timedelta(hours=1) + FURTHEST_AHEAD
# And then the longest drive.
MOST_TRIP_TIME = MOST_WAIT + timedelta(
    seconds=MOST_DRIVING_SECONDS + rest_seconds(MOST_DRIVING_SECONDS)
)

TIME_FORMAT = "%Y-%m-%dT%H:%M:%SZ"


class PlaceSearchSerializer(serializers.Serializer):
    text = serializers.CharField(
        min_length=3,
        max_length=200,
        error_messages={
            "required": TOO_SHORT,
            "blank": TOO_SHORT,
            "min_length": TOO_SHORT,
            "max_length": "Type 200 letters or fewer",
        },
    )


class NumberField(serializers.FloatField):
    """FloatField would read true as 1 and false as 0. The other fields we use refuse both."""

    def to_internal_value(self, data) -> float:
        if isinstance(data, bool):
            self.fail("invalid")
        return super().to_internal_value(data)


def _latitude() -> NumberField:
    """Anywhere in the lower 48 states. FloatField refuses NaN and infinity."""
    return NumberField(min_value=24, max_value=50)


def _longitude() -> NumberField:
    return NumberField(min_value=-125, max_value=-66)


class LimitedListField(serializers.ListField):
    """Refuses a list that is too long before looking inside it.

    ListField checks every item first. For one large request that took 6 s and over 600 MB.
    """

    def to_internal_value(self, data) -> list:
        if isinstance(data, list) and len(data) > self.max_length:
            raise serializers.ValidationError("Too many items")
        return super().to_internal_value(data)


class PointsField(LimitedListField):
    """[longitude, latitude] pairs from the page in, (latitude, longitude) out."""

    child = LimitedListField(child=NumberField(), min_length=2, max_length=2)
    latitude_field = _latitude()
    longitude_field = _longitude()

    def to_internal_value(self, data) -> list[Point]:
        return [
            (
                self.latitude_field.run_validation(latitude),
                self.longitude_field.run_validation(longitude),
            )
            for longitude, latitude in super().to_internal_value(data)
        ]


class LineField(PointsField):
    """A route line."""

    def __init__(self, **options):
        super().__init__(min_length=2, max_length=MOST_LINE_POINTS, **options)

    def to_internal_value(self, data) -> list[Point]:
        line = super().to_internal_value(data)
        if sum(step_miles(line)) > MOST_LINE_MILES:
            raise serializers.ValidationError("Longer than any real route")
        return line


class PlaceSerializer(serializers.Serializer):
    label = serializers.CharField()
    latitude = _latitude()
    longitude = _longitude()
    state_code = serializers.ChoiceField(sorted(ALLOWED_STATES))

    def to_internal_value(self, data) -> Place:
        return Place(**super().to_internal_value(data))


class TripSerializer(serializers.Serializer):
    """The form. Adds `depart_at`, in UTC, and `origin_time_zone`. Needs `now` in the context."""

    default_error_messages = {"invalid": UNREADABLE}  # when it isn't a form at all

    origin = PlaceSerializer()
    destination = PlaceSerializer()
    departure_local = serializers.DateTimeField(input_formats=["%Y-%m-%dT%H:%M"])
    load_lb = serializers.IntegerField(min_value=0, max_value=MOST_LOAD_LB)
    interval_miles = serializers.ChoiceField(INTERVALS_MILES)

    def to_internal_value(self, data):
        try:
            return super().to_internal_value(data)
        except serializers.ValidationError as error:
            raise serializers.ValidationError(
                {field: HOW_TO_FIX.get(field, messages) for field, messages in error.detail.items()}
            ) from None

    def validate(self, trip):
        origin, destination = trip["origin"], trip["destination"]
        try:
            zone = time_zone_at(origin.latitude, origin.longitude)
        except ValueError:  # out at sea
            raise serializers.ValidationError({"origin": PICK_START}) from None
        miles_apart = distance_miles(
            (origin.latitude, origin.longitude), (destination.latitude, destination.longitude)
        )
        if miles_apart < CLOSEST_PLACES_MILES:
            raise serializers.ValidationError({"destination": "The two places must be different"})
        try:
            depart_at = self._departure(trip["departure_local"], zone)
        except DepartureError as error:
            raise serializers.ValidationError({"departure_local": str(error)}) from None
        return {**trip, "depart_at": depart_at, "origin_time_zone": zone}

    def _departure(self, typed: datetime, zone) -> datetime:
        typed = typed.replace(tzinfo=None)  # Django marks it as UTC, but it is local time
        try:
            return choose_departure(to_utc(typed, zone), self.context["now"])
        except SkippedTimeError:
            skipped = f"{typed:%I:%M %p}".lstrip("0")
            raise DepartureError(
                f"{skipped} doesn't exist on {typed:%B} {typed.day}, because the clocks go forward"
            ) from None
        except OverflowError:  # the year 9999
            raise DepartureError(TOO_FAR_AHEAD) from None


class KeptRouteSerializer(serializers.Serializer):
    id = serializers.CharField()
    driving_seconds = NumberField(min_value=0, max_value=MOST_DRIVING_SECONDS)
    line = LineField()

    def to_internal_value(self, data) -> tuple[str, TruckRoute]:
        """The id and the route, as far as the page knows it."""
        kept = super().to_internal_value(data)
        return kept["id"], TruckRoute(
            points=kept["line"],
            progress=[],
            distance_miles=0,
            driving_seconds=kept["driving_seconds"],
            country_codes={"USA"},
        )


class BackupsSerializer(serializers.Serializer):
    """What the page sends back after the first routes. Needs `now` in the context."""

    origin = PlaceSerializer()
    destination = PlaceSerializer()
    depart_at = serializers.DateTimeField(input_formats=[TIME_FORMAT])
    interval_miles = serializers.ChoiceField(INTERVALS_MILES)
    kept_routes = KeptRouteSerializer(many=True, min_length=1, max_length=MOST_ROUTES - 1)

    def validate_depart_at(self, depart_at: datetime) -> datetime:
        """The routes request chose it a while ago, so it may have passed since."""
        now = self.context["now"]
        if not now - timedelta(hours=2) <= depart_at <= now + FURTHEST_AHEAD:
            raise serializers.ValidationError("Not the departure of a recent search")
        return depart_at

    def validate_kept_routes(self, kept: list[tuple[str, TruckRoute]]) -> list[TruckRoute]:
        if [kept_id for kept_id, _ in kept] != [route_id(n + 1) for n in range(len(kept))]:
            raise serializers.ValidationError("Not the ids we gave")
        return [route for _, route in kept]


class CheckpointSerializer(serializers.Serializer):
    mile = NumberField(min_value=0, max_value=MOST_LINE_MILES)
    latitude = _latitude()
    longitude = _longitude()
    arrive_at = serializers.DateTimeField(input_formats=[TIME_FORMAT])


class WeatherRouteSerializer(serializers.Serializer):
    id = serializers.ChoiceField([route_id(number + 1) for number in range(MOST_ROUTES)])
    name = serializers.CharField(max_length=50)
    distance_miles = NumberField(min_value=0, max_value=MOST_LINE_MILES)
    driving_seconds = NumberField(min_value=0, max_value=MOST_DRIVING_SECONDS)
    rest_seconds = NumberField(min_value=0, max_value=MOST_DRIVING_SECONDS)
    checkpoints = CheckpointSerializer(many=True, min_length=2, max_length=MOST_CHECKPOINTS)

    def validate_checkpoints(self, checkpoints: list[dict]) -> list[dict]:
        if any(a["mile"] >= b["mile"] for a, b in pairwise(checkpoints)):
            raise serializers.ValidationError("The miles must be in order")
        return checkpoints


class ForecastsSerializer(serializers.Serializer):
    """What every request that needs forecasts sends. Needs `now` in the context."""

    search_hour = serializers.DateTimeField(input_formats=[TIME_FORMAT])
    load_lb = serializers.IntegerField(min_value=0, max_value=MOST_LOAD_LB)

    def validate_search_hour(self, search_hour: datetime) -> datetime:
        now = self.context["now"]
        # The minute is for a server clock that was put back a little after the search.
        if not now - timedelta(hours=3) <= search_hour <= now + timedelta(minutes=1):
            raise serializers.ValidationError("Not the hour of a recent search")
        if search_hour.minute or search_hour.second:
            raise serializers.ValidationError("Not a whole hour")
        return search_hour


class WeatherSerializer(ForecastsSerializer):
    """The routes the page wants the weather for."""

    routes = WeatherRouteSerializer(many=True, min_length=1, max_length=MOST_ROUTES)

    def validate_routes(self, routes: list[dict]) -> list[dict]:
        if len({route["id"] for route in routes}) < len(routes):
            raise serializers.ValidationError("Two routes have the same id")
        return routes

    def validate(self, sent):
        earliest = sent["search_hour"]
        latest = earliest + MOST_TRIP_TIME
        for route in sent["routes"]:
            if any(not earliest <= stop["arrive_at"] <= latest for stop in route["checkpoints"]):
                raise serializers.ValidationError("Not an arrival on this trip")
        return sent


class HeatmapPointsField(PointsField):
    """Grid points reach 25 miles past the road, so further than any place in the form."""

    latitude_field = NumberField(min_value=23, max_value=51)
    longitude_field = NumberField(min_value=-126, max_value=-65)


class HeatmapSerializer(ForecastsSerializer):
    """The places the page wants the levels for, at every hour of the slider."""

    depart_at = serializers.DateTimeField(input_formats=[TIME_FORMAT])
    grid_points = HeatmapPointsField(min_length=1, max_length=MOST_GRID_POINTS)
    checkpoints = HeatmapPointsField(min_length=1, max_length=MOST_ROUTES * MOST_CHECKPOINTS)

    def validate(self, sent):
        since_search = sent["depart_at"] - sent["search_hour"]
        if not timedelta(hours=-1) <= since_search <= MOST_WAIT:
            raise serializers.ValidationError("Not the departure of this search")
        return sent
