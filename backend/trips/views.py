import logging
import math
from dataclasses import asdict

from rest_framework.decorators import api_view
from rest_framework.exceptions import APIException, Throttled, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView, exception_handler

from trips.clients.tomtom import TomTomError, search_places
from trips.serializers import PlaceSearchSerializer
from trips.throttles import VisitorLimit

logger = logging.getLogger(__name__)


class PlacesFailed(APIException):
    status_code = 502
    default_code = "places_failed"
    default_detail = "Can't search places right now"


def _error_reply(status: int, code: str, message: str, **extra) -> Response:
    return Response({"code": code, "message": message, **extra}, status=status)


def handle_error(error, context):
    """Build every error reply. Always returns one, so Django never shows its own error page."""
    if isinstance(error, ValidationError):
        field, messages = next(iter(error.detail.items()))
        return _error_reply(400, "invalid", messages[0], field=field)
    if isinstance(error, Throttled):
        hours = max(1, math.ceil(error.wait / 3600))  # rounded up, so never too early
        when = f"about {hours} hour{'' if hours == 1 else 's'}"
        message = f"You've reached today's limit. Try again in {when}."
        return _error_reply(429, "limit_reached", message)
    if isinstance(error, PlacesFailed):
        return _error_reply(error.status_code, error.default_code, error.default_detail)
    if isinstance(error, APIException):  # such as a wrong method, which our page never sends
        return exception_handler(error, context)
    # The type only: an error's text or traceback can hold the TomTom key or a place text.
    logger.error("Unexpected error: %s", type(error).__name__)
    return _error_reply(500, "server_error", "Something went wrong on our side")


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
