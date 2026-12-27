"""Made-up TomTom replies for the tests. Every value is invented, none is recorded."""

import gzip
import json
from email.message import Message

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


def search_response(results, zipped=False):
    body = json.dumps({"summary": {}, "results": results}).encode()
    if zipped:
        return MadeUpResponse(gzip.compress(body), "gzip")
    return MadeUpResponse(body)
