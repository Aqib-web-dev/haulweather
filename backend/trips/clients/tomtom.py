"""TomTom. The only file that reads the TomTom key.

The key is part of every web address, so no address, reply or original error is ever logged
or passed on.
"""

import gzip
import json
import logging
import sys
from concurrent.futures import wait
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from functools import partial
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

from django.conf import settings

from trips.clients.time_limit import run_within, start
from trips.services.routes import METRES_PER_MILE, Point, TruckRoute, distance_miles

logger = logging.getLogger(__name__)

BASE_URL = "https://api.tomtom.com"
SEARCH_SECONDS = 10
ROUTES_SECONDS = 60
CREDIT_SECONDS = 5

MOST_PLACES = 5
SAME_PLACE_MILES = 5
AREA_TYPES = {
    "Country",
    "CountrySubdivision",
    "CountrySecondarySubdivision",
    "CountryTertiarySubdivision",
}
# The lower 48 states and Washington DC.
ALLOWED_STATES = set(
    "AL AZ AR CA CO CT DE DC FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT "
    "NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split()
)

# The standard truck: 80,000 lb, 13'6" high, 8'6" wide and 70 ft long (Q19).
ROUTE_SETTINGS = {
    "travelMode": "truck",
    "vehicleCommercial": "true",
    "vehicleWeight": 36287,  # kilograms, and the rest are in metres
    "vehicleHeight": 4.11,
    "vehicleWidth": 2.59,
    "vehicleLength": 21.34,
    "routeType": "fastest",
    "traffic": "true",
    "avoid": "borderCrossings",
    "sectionType": "country",
    "extendedRouteRepresentation": ["distance", "travelTime"],
}
NO_ROUTE_CODES = {"NO_ROUTE_FOUND", "MAP_MATCHING_FAILURE"}

USUAL_CREDIT = "©TomTom"


class TomTomError(Exception):
    """TomTom didn't give a usable reply."""


class NoRouteError(TomTomError):
    """TomTom has no route between the places, or no road near one of them."""


class _RefuseRedirects(HTTPRedirectHandler):
    def redirect_request(self, *details):
        return None  # so a redirect is an HTTPError


# Following a redirect would be a second request, and could send the key to another host.
urlopen = build_opener(_RefuseRedirects).open


@dataclass(frozen=True)
class Place:
    label: str
    latitude: float
    longitude: float
    state_code: str


def _read_body(response) -> bytes:
    body = response.read()
    if response.headers.get("Content-Encoding") == "gzip":
        body = gzip.decompress(body)
    return body


def _says_no_route(refusal: HTTPError) -> bool:
    try:
        return json.loads(_read_body(refusal))["detailedError"]["code"] in NO_ROUTE_CODES
    except Exception:  # some refusals are XML, and any of them can be cut off
        return False


def _failure(error: Exception) -> TomTomError:
    """Log the kind of error only. Raise what this returns `from None`."""
    if isinstance(error, TomTomError):  # already logged
        return error
    logger.warning("TomTom request failed: %s", type(error).__name__)
    return TomTomError("TomTom request failed")


def _fetch_json(path: str, parameters: dict, seconds: float, is_routing=False):
    """One request, never retried. `seconds` restarts with every piece of data that comes in."""
    query = urlencode({**parameters, "key": settings.TOMTOM_API_KEY}, doseq=True, safe=",")
    try:
        request = Request(f"{BASE_URL}{path}?{query}", headers={"Accept-Encoding": "gzip"})
        with urlopen(request, timeout=seconds) as response:
            body = _read_body(response)
        return json.loads(body)
    except Exception as error:  # every failure, whatever its kind, must lose the address
        if is_routing and isinstance(error, HTTPError) and _says_no_route(error):
            logger.warning("TomTom request failed: NoRouteError")
            raise NoRouteError("TomTom found no route") from None
        raise _failure(error) from None


def _county_label(label: str, state_code: str, county: str | None) -> str:
    if not county:
        return label
    return f"{label} ({county} {'Parish' if state_code == 'LA' else 'County'})"


def _number(value, least: float, most: float = sys.float_info.max) -> float:
    # NaN and the infinities fail the range check too.
    if type(value) not in (int, float) or not least <= value <= most:
        raise ValueError("Not a number in range")
    return float(value)


def _read_result(result) -> tuple[Place, str | None] | None:
    """The place and its county, or None if we don't allow it. Raises if it is unusable."""
    address = result["address"]
    state_code = address.get("countrySubdivisionCode") or address.get("countrySubdivision")
    if result.get("entityType") in AREA_TYPES or state_code not in ALLOWED_STATES:
        return None
    label = address["freeformAddress"]
    if not isinstance(label, str) or not label.strip():
        raise ValueError("A place needs text")
    position = result["position"]
    latitude = _number(position["lat"], -90, 90)
    longitude = _number(position["lon"], -180, 180)
    return Place(label, latitude, longitude, state_code), address.get("countrySecondarySubdivision")


def pick_places(results: list) -> list[Place]:
    """Up to 5 allowed places from TomTom's results, without repeats.

    An unusable result is skipped, unless every one is, which isn't the same as no matches.
    """
    same_text: dict[str, list[Place]] = {}  # label -> places kept with it
    kept = []
    unusable = 0
    for result in results:
        try:
            read = _read_result(result)
        except AttributeError, KeyError, TypeError, ValueError:
            unusable += 1
            continue
        if read is None:
            continue
        place, county = read
        point = (place.latitude, place.longitude)
        others = same_text.setdefault(place.label, [])
        if any(
            distance_miles(point, (other.latitude, other.longitude)) <= SAME_PLACE_MILES
            for other in others
        ):
            continue
        others.append(place)
        kept.append((place, county))

    if results and unusable == len(results):
        raise ValueError("Every result was unusable")
    return [
        replace(place, label=_county_label(place.label, place.state_code, county))
        if len(same_text[place.label]) > 1
        else place
        for place, county in kept[:MOST_PLACES]
    ]


def search_places(text: str) -> list[Place]:
    path = f"/search/2/search/{quote(text, safe='')}.json"
    parameters = {
        "countrySet": "US",
        "limit": 20,
        "typeahead": "true",
        "idxSet": "Geo,PAD,Addr,Str,XStr",  # no POI, so no business names
    }
    try:
        reply = run_within(SEARCH_SECONDS, partial(_fetch_json, path, parameters, SEARCH_SECONDS))
        results = reply["results"]
        if not isinstance(results, list):
            raise TypeError("results must be a list")
        return pick_places(results)
    except Exception as error:  # failed, too slow, no thread, or any unexpected shape
        raise _failure(error) from None


def _read_progress(
    entries: list, last_index: int, driving_seconds: float
) -> list[tuple[int, float]]:
    """TomTom's own times. Its indexes and times count from the start of the route, not the leg."""
    progress = []
    index, seconds = 0, 0.0
    for entry in entries:
        previous_index, index = index, entry["pointIndex"]
        if type(index) is not int or not previous_index <= index <= last_index:
            raise ValueError("Not a point after the one before")
        seconds = _number(entry["travelTimeInSeconds"], seconds)
        # TomTom doesn't promise that its last time matches the route's total.
        progress.append((index, min(seconds, driving_seconds)))
    # Also catches indexes that don't fit the joined points.
    if progress[0][0] != 0 or progress[-1][0] != last_index:
        raise ValueError("The times must cover the whole route")
    return progress


def _read_country(section: dict) -> str:
    country_code = section["countryCode"]
    if not isinstance(country_code, str) or not country_code:
        raise ValueError("A country needs a code")
    return country_code


def _read_route(route: dict) -> TruckRoute:
    summary = route["summary"]
    driving_seconds = _number(summary["travelTimeInSeconds"], 0)  # already includes traffic
    points: list[Point] = [
        (_number(point["latitude"], -90, 90), _number(point["longitude"], -180, 180))
        for leg in route["legs"]
        for point in leg["points"]
    ]
    return TruckRoute(
        points=points,
        progress=_read_progress(route["progress"], len(points) - 1, driving_seconds),
        distance_miles=_number(summary["lengthInMeters"], 0) / METRES_PER_MILE,
        driving_seconds=driving_seconds,
        # With no country, the route is dropped later, as we can't show it stays in the US.
        country_codes={
            _read_country(section)
            for section in route.get("sections", [])
            if section["sectionType"] == "COUNTRY"
        },
    )


def _position_text(latitude: float, longitude: float) -> str:
    return f"{latitude:.6f},{longitude:.6f}"


def _request_routes(stops: list[str], depart_at: datetime, **more_settings) -> list[TruckRoute]:
    reply = _fetch_json(
        f"/routing/1/calculateRoute/{':'.join(stops)}/json",
        {
            **ROUTE_SETTINGS,
            **more_settings,
            "departAt": depart_at.astimezone(UTC).isoformat(timespec="seconds"),
        },
        ROUTES_SECONDS,
        is_routing=True,
    )
    try:
        routes = [_read_route(route) for route in reply["routes"]]
        if not routes:
            raise ValueError("No routes")
        return routes
    except Exception as error:  # any unexpected shape
        raise _failure(error) from None


def fetch_routes(origin: Place, destination: Place, depart_at: datetime) -> list[TruckRoute]:
    """TomTom's fastest route and up to 2 alternatives."""
    stops = [_position_text(place.latitude, place.longitude) for place in (origin, destination)]
    try:
        return run_within(
            ROUTES_SECONDS, partial(_request_routes, stops, depart_at, maxAlternatives=2)
        )
    except Exception as error:  # failed, too slow, or its thread couldn't start
        raise _failure(error) from None


def fetch_backup_routes(
    origin: Place,
    destination: Place,
    circles: list[tuple[float, float, float]],
    depart_at: datetime,
) -> tuple[list[TruckRoute], bool]:
    """A route through each circle, all asked for at once, and whether any request failed.

    "No route" is an answer, not a failure. Raises only if every request ended without a route.
    """
    first, last = (
        _position_text(place.latitude, place.longitude) for place in (origin, destination)
    )
    answers = []
    for latitude, longitude, radius_m in circles:
        # TomTom only takes a whole number of metres.
        circle = f"circle({_position_text(latitude, longitude)},{round(radius_m)})"
        answers.append(start(partial(_request_routes, [first, circle, last], depart_at)))
    in_time, _ = wait(answers, timeout=ROUTES_SECONDS)

    routes, failures = [], []
    for answer in answers:
        error = answer.exception() if answer in in_time else TimeoutError()
        if error:
            failures.append(_failure(error))
        else:
            routes += answer.result()
    some_failed = any(not isinstance(failure, NoRouteError) for failure in failures)
    if failures and not routes:
        # "No route" is only true if every try said so.
        if some_failed:
            raise TomTomError("TomTom request failed")
        raise NoRouteError("TomTom found no route")
    return routes, some_failed


def fetch_credit() -> str:
    """The credit TomTom asks for, or its usual one if we can't get it."""
    path = "/map/2/copyrights/caption.json"
    try:
        reply = run_within(CREDIT_SECONDS, partial(_fetch_json, path, {}, CREDIT_SECONDS))
        caption = reply["copyrightsCaption"]
        if not isinstance(caption, str) or not caption.strip():
            raise ValueError("The credit needs text")
        return caption
    except Exception as error:  # failed, too slow, no thread, or any unexpected shape
        _failure(error)
        return USUAL_CREDIT
