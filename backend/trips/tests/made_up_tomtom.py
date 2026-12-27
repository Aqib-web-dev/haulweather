"""Made-up TomTom replies for the tests. Every value is invented, none is recorded."""

import gzip
import json
from email.message import Message
from io import BytesIO
from urllib.error import HTTPError

# Degrees of latitude in one mile, near enough to place made-up results.
ONE_MILE = 1 / 69.09


def place_result(
    label,
    latitude=40.0,
    longitude=-100.0,
    state="TX",
    county="Made Up",
    entity_type="Municipality",
):
    address = {"freeformAddress": label, "countryCode": "US"}
    if state:
        address["countrySubdivision"] = state
    if county:
        address["countrySecondarySubdivision"] = county
    return {
        "type": "Geography",
        "entityType": entity_type,
        "address": address,
        "position": {"lat": latitude, "lon": longitude},
    }


class MadeUpResponse:
    """Stands in for what `urlopen` returns."""

    def __init__(self, body, encoding=None):
        self.body = body
        self.headers = Message()
        if encoding:
            self.headers["Content-Encoding"] = encoding

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *details):
        return False


def json_response(reply, zipped=False):
    body = json.dumps(reply).encode()
    if zipped:
        return MadeUpResponse(gzip.compress(body), "gzip")
    return MadeUpResponse(body)


def search_response(results, zipped=False):
    return json_response({"summary": {}, "results": results}, zipped)


def made_up_points(count, first=0, latitude=40.0, spacing=0.001):
    """Points going east from longitude -100, `spacing` degrees apart."""
    return [
        {"latitude": latitude, "longitude": round(-100 + number * spacing, 5)}
        for number in range(first, first + count)
    ]


def country_section(country, first_index, last_index):
    return {
        "startPointIndex": first_index,
        "endPointIndex": last_index,
        "sectionType": "COUNTRY",
        "countryCode": country,
    }


def route_result(
    leg_sizes=(11,),
    driving_seconds=7200,
    metres=160_934.4,
    countries=("USA",),
    latitude=40.0,
    spacing=0.001,
):
    """One route. Each leg starts on the point where the one before it ended.

    TomTom counts point indexes and times from the start of the route, not of the leg. The
    only times are at the start, at 1 point a tenth of the way along, and at the end.
    """
    legs, first = [], 0
    for size in leg_sizes:
        legs.append({"summary": {}, "points": made_up_points(size, first, latitude, spacing)})
        first += size - 1
    last_index = sum(leg_sizes) - 1
    tenth = last_index // 10
    return {
        "summary": {
            "lengthInMeters": metres,
            "travelTimeInSeconds": driving_seconds,
            "trafficDelayInSeconds": 600,
        },
        "legs": legs,
        "progress": [
            {"pointIndex": 0, "travelTimeInSeconds": 0, "distanceInMeters": 0},
            {
                "pointIndex": tenth,
                "travelTimeInSeconds": driving_seconds // 10,
                "distanceInMeters": metres / 10,
            },
            {
                "pointIndex": last_index,
                "travelTimeInSeconds": driving_seconds,
                "distanceInMeters": metres,
            },
        ],
        "sections": [country_section(country, 0, last_index) for country in countries],
    }


def routes_response(*routes, zipped=False):
    return json_response({"formatVersion": "0.0.12", "routes": list(routes)}, zipped)


def json_error(code):
    message = f"Engine error while executing route request: {code}: Origin (40.123, -100.456)"
    error = {"formatVersion": "0.0.12", "detailedError": {"code": code, "message": message}}
    return json.dumps(error).encode()


def xml_error(code):
    detail = f"<detailedError><code>{code}</code><message>No</message></detailedError>"
    return f'<errorResponse errorCode="403">{detail}</errorResponse>'.encode()


def refusal(request, body, status=400, encoding=None):
    """The error `urlopen` raises. Like the real one, it holds the address and so the key."""
    headers = Message()
    if encoding:
        headers["Content-Encoding"] = encoding
    return HTTPError(request.full_url, status, f"No: {request.full_url}", headers, BytesIO(body))
