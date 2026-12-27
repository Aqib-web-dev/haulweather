import logging
from dataclasses import asdict
from pathlib import Path
from time import perf_counter
from traceback import walk_tb

from django.core.exceptions import RequestDataTooBig
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.exceptions import APIException, ParseError, Throttled, ValidationError
from rest_framework.response import Response
from rest_framework.settings import api_settings
from rest_framework.views import APIView, exception_handler

from trips.clients.open_meteo import Done, Stopwatch, get_forecasts
from trips.clients.time_limit import start
from trips.clients.tomtom import (
    USUAL_CREDIT,
    NoRouteError,
    TomTomError,
    fetch_backup_routes,
    fetch_credit,
    fetch_routes,
    search_places,
)
from trips.replies import (
    about_hours_text,
    checkpoint_places,
    grid_reply,
    heatmap_places,
    heatmap_reply,
    not_ready_reply,
    route_replies,
    slider_reply,
    time_reply,
    weather_reply,
)
from trips.serializers import (
    PLAN_AGAIN,
    UNREADABLE,
    WEATHER_AGAIN,
    BackupsSerializer,
    ForecastsSerializer,
    HeatmapSerializer,
    PlaceSearchSerializer,
    TripSerializer,
    WeatherSerializer,
)
from trips.services.recommendation import extra_time_texts, route_count_note
from trips.services.risk import Forecast
from trips.services.routes import (
    MOST_ROUTES,
    Point,
    backup_circles,
    choose_backups,
    stays_in_us,
)
from trips.throttles import VisitorLimit

logger = logging.getLogger(__name__)

APP_FOLDER = Path(__file__).parent


class TripException(APIException):
    """Our own errors. Each has the code and message that the page gets."""


class PlacesFailed(TripException):
    status_code = 502
    default_code = "places_failed"
    default_detail = "Can't search places right now"


class RoutesFailed(TripException):
    status_code = 502
    default_code = "routes_failed"
    default_detail = "Couldn't get routes"


class NoRoute(TripException):
    status_code = 422
    default_code = "no_route"
    default_detail = "No truck route between these places"


class LeavesUs(TripException):
    status_code = 422
    default_code = "leaves_us"
    default_detail = "No truck route that stays in the US"


# JSON that is broken, over Django's 2.5 MB limit, or nested thousands deep.
UNREADABLE_ERRORS = (ParseError, RequestDataTooBig, RecursionError)


def _error_reply(status: int, code: str, message: str, **extra) -> Response:
    return Response({"code": code, "message": message, **extra}, status=status)


def _form_error(detail: dict | list) -> Response:
    """The first message, however deep it is, and the field of the form it is under."""
    named = {}
    if isinstance(detail, dict):
        field = next(iter(detail))
        if field != api_settings.NON_FIELD_ERRORS_KEY:
            named = {"field": field}
    while not isinstance(detail, str):
        detail = next(iter(detail.values() if isinstance(detail, dict) else detail))
    return _error_reply(400, "invalid", detail, **named)


def _place_of(error: Exception) -> str:
    """The last file and line of ours before the error, or the library's if it never got to us."""
    steps = walk_tb(error.__traceback__)
    places = [(Path(frame.f_code.co_filename), line) for frame, line in steps]
    ours = [place for place in places if place[0].is_relative_to(APP_FOLDER)]
    path, line = (ours or places)[-1]
    return f"{path.name}:{line}"


def handle_error(error, context):
    """Build every error reply. Always returns one, so Django never shows its own error page."""
    if isinstance(error, ValidationError):
        return _form_error(error.detail)
    if isinstance(error, UNREADABLE_ERRORS):
        return _error_reply(400, "invalid", UNREADABLE)
    if isinstance(error, Throttled):
        message = f"You've reached today's limit. Try again in {about_hours_text(error.wait)}."
        return _error_reply(429, "limit_reached", message)
    if isinstance(error, TripException):
        return _error_reply(error.status_code, error.default_code, error.default_detail)
    if isinstance(error, APIException):  # such as a wrong method, which our page never sends
        return exception_handler(error, context)
    # Never the error's text or traceback, which can hold the TomTom key or a place text.
    logger.error("Unexpected error: %s at %s", type(error).__name__, _place_of(error))
    return _error_reply(500, "server_error", "Something went wrong on our side")


def _log_seconds(name: str, service: str, total: float, waited: float):
    """How long a request took. Never anything about the trip."""
    calculating = total - waited
    logger.info("%s: %.1f s waiting for %s, %.1f s calculating", name, waited, service, calculating)


@api_view(["GET"])
def health(request):
    """Say the app is up. It calls no other service."""
    return Response({"status": "ok"})


class PlacesView(APIView):
    throttle_classes = [VisitorLimit]
    throttle_scope = "places"

    def get(self, request):
        search = PlaceSearchSerializer(data=request.query_params)
        search.is_valid(raise_exception=True)
        try:
            places = search_places(search.validated_data["text"])
        except TomTomError:
            raise PlacesFailed from None
        return Response({"places": [asdict(place) for place in places]})


class RoutesView(APIView):
    throttle_classes = [VisitorLimit]
    throttle_scope = "routes"

    def post(self, request):
        started = perf_counter()
        now = timezone.now().replace(microsecond=0)  # so the page gets the exact time we used
        form = TripSerializer(data=request.data, context={"now": now})
        form.is_valid(raise_exception=True)
        trip = form.validated_data
        depart_at = trip["depart_at"]

        asked = perf_counter()
        credit = start(fetch_credit)
        try:
            routes = fetch_routes(trip["origin"], trip["destination"], depart_at)
        except NoRouteError:
            raise NoRoute from None
        except TomTomError:
            raise RoutesFailed from None
        waited_seconds = perf_counter() - asked

        routes = [route for route in routes if stays_in_us(route)]
        if not routes:
            raise LeavesUs
        asked = perf_counter()
        # fetch_credit never fails, but its thread may not have started.
        credit_text = USUAL_CREDIT if credit.exception() else credit.result()
        waited_seconds += perf_counter() - asked

        reply = {
            "depart_at": time_reply(depart_at),
            "search_hour": time_reply(now.replace(minute=0, second=0)),
            "origin_time_zone": trip["origin_time_zone"].key,
            "needs_backups": len(routes) < MOST_ROUTES,
            "route_count_note": None,  # only the backups reply knows the final count
            "credit": credit_text,
            "slider_steps": slider_reply(depart_at, trip["origin_time_zone"]),
            "routes": route_replies(routes, trip["interval_miles"], depart_at),
            "extra_time_texts": extra_time_texts([route.driving_seconds for route in routes]),
            "heatmap_grid": grid_reply(routes),
        }
        _log_seconds("Routes", "TomTom", perf_counter() - started, waited_seconds)
        return Response(reply)


class BackupsView(APIView):
    throttle_classes = [VisitorLimit]
    throttle_scope = "routes"  # one count for both

    def post(self, request):
        started = perf_counter()
        search = BackupsSerializer(data=request.data, context={"now": timezone.now()})
        if not search.is_valid():
            raise ValidationError(PLAN_AGAIN)  # not a form, so there is no box to fix
        sent = search.validated_data
        origin, destination, kept = sent["origin"], sent["destination"], sent["kept_routes"]

        asked = perf_counter()
        try:
            circles = backup_circles(origin, destination)
            candidates, some_failed = fetch_backup_routes(
                origin, destination, circles, sent["depart_at"]
            )
        except NoRouteError:
            candidates, some_failed = [], False  # nothing went wrong: there is just no other road
        except TomTomError:
            raise RoutesFailed from None
        waited_seconds = perf_counter() - asked

        new_routes = choose_backups(candidates, kept)
        routes = kept + new_routes
        reply = {
            "routes": route_replies(
                new_routes, sent["interval_miles"], sent["depart_at"], first_number=len(kept) + 1
            ),
            "extra_time_texts": extra_time_texts([route.driving_seconds for route in routes]),
            "route_count_note": route_count_note(len(routes), some_failed),
            "heatmap_grid": grid_reply(routes),
        }
        _log_seconds("Backups", "TomTom", perf_counter() - started, waited_seconds)
        return Response(reply)


class ForecastsView(APIView):
    """What the weather and the heatmap share: both give levels once we have every forecast."""

    throttle_classes = [VisitorLimit]
    throttle_scope = "weather"  # one count for both

    name: str  # in the log
    serializer: type[ForecastsSerializer]

    def places(self, sent: dict) -> list[Point]:
        raise NotImplementedError

    def done_reply(self, sent: dict, forecasts: list[Forecast]) -> dict:
        """The forecasts are for `places`, in the same order."""
        raise NotImplementedError

    def post(self, request):
        started = perf_counter()
        search = self.serializer(data=request.data, context={"now": timezone.now()})
        if not search.is_valid():
            raise ValidationError(WEATHER_AGAIN)  # not a form, so there is no box to fix
        sent = search.validated_data

        stopwatch = Stopwatch()
        result = get_forecasts(self.places(sent), sent["search_hour"], stopwatch)
        if isinstance(result, Done):
            reply = self.done_reply(sent, result.forecasts)
        else:
            reply = not_ready_reply(result)
        _log_seconds(self.name, "Open-Meteo", perf_counter() - started, stopwatch.seconds)
        return Response(reply)


class WeatherView(ForecastsView):
    name = "Weather"
    serializer = WeatherSerializer

    def places(self, sent):
        return checkpoint_places(sent["routes"])

    def done_reply(self, sent, forecasts):
        return weather_reply(sent["routes"], forecasts, sent["load_lb"])


class HeatmapView(ForecastsView):
    name = "Heatmap"
    serializer = HeatmapSerializer

    def places(self, sent):
        return heatmap_places(sent)

    def done_reply(self, sent, forecasts):
        return heatmap_reply(sent, forecasts)
