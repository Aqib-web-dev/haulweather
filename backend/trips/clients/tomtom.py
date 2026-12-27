"""TomTom. The only file that reads the TomTom key.

The key is part of every web address, so no address, reply or original error is ever logged
or passed on.
"""

import gzip
import json
import logging
from dataclasses import dataclass, replace
from urllib.parse import quote, urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

from django.conf import settings

from trips.services.routes import distance_miles

logger = logging.getLogger(__name__)

BASE_URL = "https://api.tomtom.com"
SEARCH_SECONDS = 10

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


class TomTomError(Exception):
    """TomTom didn't give a usable reply."""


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


def _failure(error: Exception) -> TomTomError:
    """Log the kind of error only. Raise what this returns `from None`."""
    logger.warning("TomTom request failed: %s", type(error).__name__)
    return TomTomError("TomTom request failed")


def _fetch_json(path: str, parameters: dict, seconds: float):
    """One request, never retried."""
    query = urlencode({**parameters, "key": settings.TOMTOM_API_KEY}, safe=",")
    try:
        request = Request(f"{BASE_URL}{path}?{query}", headers={"Accept-Encoding": "gzip"})
        with urlopen(request, timeout=seconds) as response:
            body = response.read()
            if response.headers.get("Content-Encoding") == "gzip":
                body = gzip.decompress(body)
        return json.loads(body)
    except Exception as error:  # every failure, whatever its kind, must lose the address
        raise _failure(error) from None


def _county_label(label: str, state_code: str, county: str | None) -> str:
    if not county:
        return label
    return f"{label} ({county} {'Parish' if state_code == 'LA' else 'County'})"


def _coordinate(value, limit: int) -> float:
    # NaN and the infinities fail the range check too.
    if type(value) not in (int, float) or not -limit <= value <= limit:
        raise ValueError("Not a coordinate")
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
    latitude = _coordinate(position["lat"], 90)
    longitude = _coordinate(position["lon"], 180)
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
    reply = _fetch_json(
        f"/search/2/search/{quote(text, safe='')}.json",
        {
            "countrySet": "US",
            "limit": 20,
            "typeahead": "true",
            "idxSet": "Geo,PAD,Addr,Str,XStr",  # no POI, so no business names
        },
        SEARCH_SECONDS,
    )
    try:
        results = reply["results"]
        if not isinstance(results, list):
            raise TypeError("results must be a list")
        return pick_places(results)
    except Exception as error:  # any unexpected shape
        raise _failure(error) from None
