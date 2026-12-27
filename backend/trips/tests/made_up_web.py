"""Made-up replies and servers for tests of any outside service. Nothing leaves this computer."""

import gzip
import json
from email.message import Message
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from threading import Event, Thread
from urllib.error import HTTPError


class MadeUpResponse:
    """Stands in for what `urlopen` returns."""

    def __init__(self, body, encoding=None):
        self.body = body
        self.headers = Message()
        if encoding:
            self.headers["Content-Encoding"] = encoding

    def read(self, most_bytes=None):
        return self.body[:most_bytes]

    def __enter__(self):
        return self

    def __exit__(self, *details):
        return False


def json_response(reply, zipped=False):
    body = json.dumps(reply).encode()
    if zipped:
        return MadeUpResponse(gzip.compress(body), "gzip")
    return MadeUpResponse(body)


def refusal(request, body, status=400, encoding=None):
    """The error `urlopen` raises. Like the real one, it holds the address and so the key."""
    headers = Message()
    if encoding:
        headers["Content-Encoding"] = encoding
    return HTTPError(request.full_url, status, f"No: {request.full_url}", headers, BytesIO(body))


class LocalServer:
    """A real server on this computer that counts requests and sends one fixed reply."""

    def __init__(self, test, status, headers, body=b""):
        requests = self.requests = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                requests.append(self.path)
                self.send_response(status)
                for name, value in headers.items():
                    self.send_header(name, value)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *details):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{server.server_port}"
        Thread(target=server.serve_forever, args=(0.05,), daemon=True).start()
        test.addCleanup(server.server_close)
        test.addCleanup(server.shutdown)  # cleanups run last first


class TricklingServer:
    """A real server on this computer that sends a byte now and then, for 5 seconds."""

    def __init__(self, test, status=200):
        stop = self.stop = Event()

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(status)
                self.send_header("Content-Length", "1000000")
                self.end_headers()
                for _ in range(250):
                    if stop.wait(0.02):
                        break
                    self.wfile.write(b" ")

            def log_message(self, *details):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{server.server_port}"
        Thread(target=server.serve_forever, args=(0.05,), daemon=True).start()
        test.addCleanup(server.server_close)
        test.addCleanup(server.shutdown)
        test.addCleanup(stop.set)  # cleanups run last first
