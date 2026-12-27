"""Checks everything the page sends, and builds the replies about routes and weather."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from itertools import pairwise
from math import ceil

from rest_framework import serializers

from trips.clients.open_meteo import Busy, Waiting
from trips.clients.tomtom import ALLOWED_STATES, Place
from trips.services.checkpoints import (
    Checkpoint,
    arrival_text,
    build_checkpoints,
    cut_lines,
    find_rests,
    half_up,
    hours_text,
    rest_seconds,
)
from trips.services.heatmap import grid_points
from trips.services.recommendation import (
    NAMED_LEVELS,
    RouteScore,
    average_text,
    miles_text,
    missing_text,
    rank_routes,
    recommend,
    route_id,
    ruled_out_text,
    score_route,
    short_average_text,
    tag_checkpoint_index,
)
from trips.services.risk import (
    Forecast,
    Level,
    Readings,
    cause_text,
    gust_number,
    level_with_load,
    rain_number,
    snow_number,
    wind_number,
)
from trips.services.routes import MOST_ROUTES, Point, TruckRoute, distance_miles
from trips.services.time_zones import (
    FURTHEST_AHEAD,
    TOO_FAR_AHEAD,
    DepartureError,
    SkippedTimeError,
    choose_departure,
    clock_text,
    day_clock_text,
    time_zone_at,
    to_utc,
)

TOO_SHORT = "Type at least 3 letters"
PLAN_AGAIN = "Plan the trip again to look for other routes"
WEATHER_AGAIN = "Plan the trip again to see the weather"
PAST_FORECAST = "The forecast doesn't reach the end of this trip. Try leaving earlier."
UNREADABLE = "Couldn't read that request. Reload the page and try again"
PICK_START = "Pick a starting place from the list"
HOW_TO_FIX = {
    "origin": PICK_START,
    "destination": "Pick a destination from the list",
    "departure_local": "Enter the departure date and time",
    "load_lb": "Enter a load from 0 to 50,000 lb",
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
# The latest departure, up to an hour after the search hour, and then the longest drive.
MOST_TRIP_TIME = (
    timedelta(hours=1)
    + FURTHEST_AHEAD
    + timedelta(seconds=MOST_DRIVING_SECONDS + rest_seconds(MOST_DRIVING_SECONDS))
)

TIME_FORMAT = "%Y-%m-%dT%H:%M:%SZ"
SLIDER_HOURS = 48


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


class LineField(LimitedListField):
    """A route line from the page: [longitude, latitude] pairs in, (latitude, longitude) out."""

    child = LimitedListField(child=NumberField(), min_length=2, max_length=2)

    def __init__(self, **options):
        super().__init__(min_length=2, max_length=MOST_LINE_POINTS, **options)

    def to_internal_value(self, data) -> list[Point]:
        longitude_field, latitude_field = _longitude(), _latitude()
        line = [
            (latitude_field.run_validation(latitude), longitude_field.run_validation(longitude))
            for longitude, latitude in super().to_internal_value(data)
        ]
        if sum(distance_miles(a, b) for a, b in pairwise(line)) > MOST_LINE_MILES:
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


class WeatherSerializer(serializers.Serializer):
    """The routes the page wants the weather for. Needs `now` in the context."""

    search_hour = serializers.DateTimeField(input_formats=[TIME_FORMAT])
    load_lb = serializers.IntegerField(min_value=0, max_value=MOST_LOAD_LB)
    routes = WeatherRouteSerializer(many=True, min_length=1, max_length=MOST_ROUTES)

    def validate_search_hour(self, search_hour: datetime) -> datetime:
        now = self.context["now"]
        # The minute is for a server clock that was put back a little after the search.
        if not now - timedelta(hours=3) <= search_hour <= now + timedelta(minutes=1):
            raise serializers.ValidationError("Not the hour of a recent search")
        if search_hour.minute or search_hour.second:
            raise serializers.ValidationError("Not a whole hour")
        return search_hour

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


def time_reply(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime(TIME_FORMAT)


def _line_reply(points: list[Point]) -> list[list[float]]:
    return [[longitude, latitude] for latitude, longitude in points]


def _checkpoint_reply(checkpoint: Checkpoint, line: list[Point], depart_at: datetime) -> dict:
    return {
        "mile": checkpoint.mile,
        "latitude": checkpoint.latitude,
        "longitude": checkpoint.longitude,
        "arrive_at": time_reply(checkpoint.arrive_at),
        "mile_text": f"Mile {half_up(checkpoint.mile, 0):,}",
        "arrival_text": arrival_text(checkpoint, depart_at),
        "line": _line_reply(line),
    }


def _route_reply(route: TruckRoute, number: int, interval_miles: int, depart_at: datetime) -> dict:
    checkpoints = build_checkpoints(route, interval_miles, depart_at)
    resting = rest_seconds(route.driving_seconds)
    time_text = f"{hours_text(route.driving_seconds)} driving"
    if resting:
        time_text += f" + {hours_text(resting)} rest"
    return {
        "id": route_id(number),
        "name": f"Route {number}",
        "distance_miles": route.distance_miles,
        "driving_seconds": route.driving_seconds,
        "rest_seconds": resting,
        "distance_text": miles_text(route.distance_miles),
        "time_text": time_text,
        "total_text": f"{hours_text(route.driving_seconds + resting)} total",
        "checkpoints": [
            _checkpoint_reply(checkpoint, line, depart_at)
            for checkpoint, line in zip(checkpoints, cut_lines(route, checkpoints), strict=True)
        ],
        "rests": [
            {
                "mile": rest.mile,
                "latitude": rest.latitude,
                "longitude": rest.longitude,
                "start_at": time_reply(rest.start_at),
            }
            for rest in find_rests(route, depart_at)
        ],
    }


def route_replies(
    routes: list[TruckRoute], interval_miles: int, depart_at: datetime, first_number: int = 1
) -> list[dict]:
    return [
        _route_reply(route, number, interval_miles, depart_at)
        for number, route in enumerate(routes, first_number)
    ]


def grid_reply(routes: list[TruckRoute]) -> dict:
    spacing, points = grid_points([route.points for route in routes])
    return {
        "spacing_degrees": spacing,
        "is_approximate": spacing > 0.2,
        "points": _line_reply(points),
    }


def slider_reply(depart_at: datetime, zone) -> list[dict]:
    """A step for each hour from the departure, in the origin's time zone."""
    moments = [depart_at + timedelta(hours=hour) for hour in range(SLIDER_HOURS + 1)]
    return [
        {
            "day_time_text": day_clock_text(moment, zone),
            "time_text": clock_text(moment, zone).rpartition(" ")[0],  # "2:20 PM", with no zone
        }
        for moment in moments
    ]


def _count_text(count: int, thing: str) -> str:
    return f"{count} {thing}{'' if count == 1 else 's'}"


def about_hours_text(seconds: float) -> str:
    """Such as "about 2 hours". Rounded up, so never too early."""
    return f"about {_count_text(max(1, ceil(seconds / 3600)), 'hour')}"


def _retry_text(seconds: int) -> str:
    minutes = ceil(seconds / 60)
    when = f"about {_count_text(minutes, 'minute')}" if minutes < 60 else about_hours_text(seconds)
    return f"Try again in {when}"


def not_ready_reply(result: Waiting | Busy) -> dict:
    """What the page gets when we don't have every forecast yet. Never any levels."""
    if isinstance(result, Waiting):
        return {
            "status": "waiting",
            "wait_seconds": result.wait_seconds,
            "was_refused": result.was_refused,
        }
    return {
        "status": "busy",
        "message": "The weather service is busy",
        "retry_text": None if result.retry_seconds is None else _retry_text(result.retry_seconds),
    }


def _reading_text(value: float | None, number: Callable[[float], str], unit: str) -> str:
    return "Missing" if value is None else f"{number(value)} {unit}"


def _checkpoint_weather(readings: Readings, level: Level, load_lb: int) -> dict:
    return {
        "level": level.name.lower(),
        "cause_text": cause_text(readings, load_lb),
        "gust_text": _reading_text(readings.gust_mph, gust_number, "mph"),
        "wind_text": _reading_text(readings.wind_mph, wind_number, "mph"),
        "rain_text": _reading_text(readings.rain_in, rain_number, "in/hr"),
        "snow_text": _reading_text(readings.snow_in, snow_number, "in/hr"),
    }


def checkpoint_places(routes: list[dict]) -> list[Point]:
    return [
        (checkpoint["latitude"], checkpoint["longitude"])
        for route in routes
        for checkpoint in route["checkpoints"]
    ]


def _score_reply(score: RouteScore) -> dict:
    return {
        "id": score.route_id,
        "average_text": average_text(score),
        "short_average_text": short_average_text(score),
        "miles_by_level": [
            {"level": level.name.lower(), "miles_text": miles_text(score.miles_by_level[level])}
            for level in (*NAMED_LEVELS, Level.LOW, Level.UNKNOWN)
        ],
        "missing_text": missing_text(score),
        "ruled_out_text": ruled_out_text(score),
    }


def _recommendation_reply(routes: list[dict], scores: list[RouteScore]) -> dict:
    best = recommend(scores)
    tag_index = None
    if best.route_id:
        (best_route,) = [route for route in routes if route["id"] == best.route_id]
        others = [route for route in routes if route is not best_route]
        tag_index = tag_checkpoint_index(best_route, others)
    return {
        "route_id": best.route_id,
        "headline": best.headline,
        "reasons": best.reasons,
        "tag_checkpoint_index": tag_index,
    }


def weather_reply(routes: list[dict], forecasts: list[Forecast], load_lb: int) -> dict:
    """The forecasts are for `checkpoint_places`, in the same order."""
    remaining = iter(forecasts)
    runs_past = False
    scores, replies = [], []
    for route in routes:
        levels, checkpoints = [], []
        for checkpoint in route["checkpoints"]:
            forecast, arrive_at = next(remaining), checkpoint["arrive_at"]
            runs_past = runs_past or forecast.ends_before(arrive_at)
            readings = forecast.readings_at(arrive_at)
            level = level_with_load(readings, load_lb)
            levels.append(level)
            checkpoints.append(_checkpoint_weather(readings, level, load_lb))
        score = score_route(route, levels)
        scores.append(score)
        replies.append({**_score_reply(score), "checkpoints": checkpoints})
    # By number, so that on a tie the fastest route is the one in `extra_time_texts`.
    scores.sort(key=lambda score: score.route_id)
    return {
        "status": "done",
        "route_order": [score.route_id for score in rank_routes(scores)],
        "runs_past_forecast_note": PAST_FORECAST if runs_past else None,
        "recommendation": _recommendation_reply(routes, scores),
        "routes": replies,
    }
