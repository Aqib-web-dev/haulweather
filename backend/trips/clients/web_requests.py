"""How both services are asked: redirects are refused, and gzipped replies are unzipped."""

import gzip
from urllib.request import HTTPRedirectHandler, build_opener


class _RefuseRedirects(HTTPRedirectHandler):
    def redirect_request(self, *details):
        return None  # so a redirect is an HTTPError


# Following a redirect would be a second request, and could send a key or secret to another host.
urlopen = build_opener(_RefuseRedirects).open


def read_body(response, most_bytes: int | None = None) -> bytes:
    body = response.read(most_bytes)
    if response.headers.get("Content-Encoding") == "gzip":
        body = gzip.decompress(body)
    return body
