import gc
import gzip
import json
import logging
import time
import traceback
import weakref
from datetime import UTC, datetime, timedelta, timezone
from http.client import IncompleteRead
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Event, Thread, current_thread
from unittest.mock import Mock, patch
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit

from django.test import SimpleTestCase, override_settings

from trips.clients import tomtom
from trips.clients.tomtom import (
    NoRouteError,
    Place,
    TomTomError,
    fetch_backup_routes,
    fetch_credit,
    fetch_routes,
    search_places,
)
from trips.services.routes import stays_in_us
from trips.tests.made_up_tomtom import (
    MadeUpResponse,
    country_section,
    json_error,
    json_response,
    refusal,
    route_result,
    routes_response,
    xml_error,
)

KEY = "made-up-key-123"
REAL_URLOPEN = tomtom.urlopen
ORIGIN = Place("Secret Start, TX", 32.1234, -96.5678, "TX")
DESTINATION = Place("Secret End, CO", 39.4321, -104.8765, "CO")
NORTH = (36.7777777, -99.3333333, 45_678.6)
SOUTH = (35.1111111, -102.2222222, 135_000)
DEPART_AT = datetime(2026, 12, 28, 20, 20, tzinfo=UTC)
PRIVATE_TEXTS = [KEY, "key=", "Secret", "api.tomtom.com", "127.0.0.1", "Engine error"]
PRIVATE_TEXTS += ["32.12", "96.56", "39.43", "104.87", "36.77", "99.33", "35.11", "102.22"]
PRIVATE_TEXTS += ["40.123", "100.456", "2026-12-28"]
SEARCH_TEXT = "Secret"


@override_settings(TOMTOM_API_KEY=KEY)
class TomTomRoutesTestCase(SimpleTestCase):
    def setUp(self):
        patcher = patch("trips.clients.tomtom.urlopen")
        self.urlopen = patcher.start()
        self.addCleanup(patcher.stop)
        self.urlopen.side_effect = lambda request, timeout: routes_response(route_result())

    def addresses(self):
        return [urlsplit(call.args[0].full_url) for call in self.urlopen.call_args_list]

    def reply_with(self, *routes):
        self.urlopen.side_effect = lambda request, timeout: routes_response(*routes)

    def refuse_with(self, body, **details):
        def refuse(request, timeout):
            raise refusal(request, body, **details)

        self.urlopen.side_effect = refuse

    def reply_by_circle(self, north, south):
        """Each is a function that returns a reply or raises an error."""

        def reply(request, timeout):
            return (north if "circle(36.7" in request.full_url else south)(request)

        self.urlopen.side_effect = reply

    def catch(self, fetch):
        """What `fetch` raises. `assertRaises` would take its traceback away."""
        try:
            fetch()
        except Exception as error:
            return error
        self.fail("Nothing was raised")

    def assert_nothing_private(self, error, logs):
        shown = "".join(traceback.format_exception(error))
        self.assertIn("/clients/tomtom.py", shown)  # so it really is the full traceback
        # A second one would be the error behind this one, which can hold anything.
        self.assertEqual(shown.count("Traceback"), 1, shown)
        for text in [shown, *logs.output]:
            for private in PRIVATE_TEXTS:
                self.assertNotIn(private, text)
        # The traceback shows our own code, so there these words are fine.
        for text in [str(error), repr(error), *logs.output]:
            for private in ["calculateRoute", "circle"]:
                self.assertNotIn(private, text)
        for record in logs.records:
            self.assertIsNone(record.exc_info)

    def assert_fails(
        self,
        fetch=lambda: fetch_routes(ORIGIN, DESTINATION, DEPART_AT),
        requests=1,
        failures=1,
        kind=TomTomError,
    ):
        self.urlopen.reset_mock()
        with self.assertLogs("trips", logging.DEBUG) as logs:
            error = self.catch(fetch)
        self.assertIs(type(error), kind)
        self.assertEqual(self.urlopen.call_count, requests)
        self.assert_nothing_private(error, logs)
        self.assertEqual(len(logs.records), failures)
        return "\n".join(logs.output)


SETTINGS_ON_EVERY_REQUEST = {
    "travelMode": ["truck"],
    "vehicleCommercial": ["true"],
    "vehicleWeight": ["36287"],
    "vehicleHeight": ["4.11"],
    "vehicleWidth": ["2.59"],
    "vehicleLength": ["21.34"],
    "routeType": ["fastest"],
    "traffic": ["true"],
    "departAt": ["2026-12-28T20:20:00+00:00"],
    "avoid": ["borderCrossings"],
    "sectionType": ["country"],
    "extendedRouteRepresentation": ["distance", "travelTime"],
    "key": [KEY],
}


class RequestTests(TomTomRoutesTestCase):
    def test_the_first_request_asks_for_two_alternatives(self):
        fetch_routes(ORIGIN, DESTINATION, DEPART_AT)
        [address] = self.addresses()
        self.assertEqual(f"{address.scheme}://{address.netloc}", "https://api.tomtom.com")
        self.assertEqual(
            address.path,
            "/routing/1/calculateRoute/32.123400,-96.567800:39.432100,-104.876500/json",
        )
        self.assertEqual(
            parse_qs(address.query), {**SETTINGS_ON_EVERY_REQUEST, "maxAlternatives": ["2"]}
        )
        request = self.urlopen.call_args.args[0]
        self.assertEqual(request.get_header("Accept-encoding"), "gzip")
        self.assertEqual(self.urlopen.call_args.kwargs["timeout"], 60)

    def test_each_backup_goes_through_its_circle_with_the_same_settings(self):
        fetch_backup_routes(ORIGIN, DESTINATION, [NORTH, SOUTH], DEPART_AT)
        self.assertEqual(
            {address.path for address in self.addresses()},
            {
                "/routing/1/calculateRoute/32.123400,-96.567800:"
                f"circle({circle}):39.432100,-104.876500/json"
                for circle in ["36.777778,-99.333333,45679", "35.111111,-102.222222,135000"]
            },
        )
        for address in self.addresses():
            self.assertEqual(parse_qs(address.query), SETTINGS_ON_EVERY_REQUEST)

    def test_the_departure_is_sent_in_utc_whatever_zone_it_came_in(self):
        central = DEPART_AT.astimezone(timezone(timedelta(hours=-6))).replace(microsecond=987_654)
        fetch_routes(ORIGIN, DESTINATION, central)
        [address] = self.addresses()
        # A plain plus sign would be read as a space.
        self.assertIn("&departAt=2026-12-28T20%3A20%3A00%2B00%3A00&", address.query)

    def test_no_circles_means_no_request(self):
        self.assertEqual(fetch_backup_routes(ORIGIN, DESTINATION, [], DEPART_AT), ([], False))
        self.urlopen.assert_not_called()


class ReadRoutesTests(TomTomRoutesTestCase):
    def fetch(self):
        return fetch_routes(ORIGIN, DESTINATION, DEPART_AT)

    def test_a_route_keeps_tomtoms_own_points_times_and_length(self):
        self.reply_with(route_result(leg_sizes=(21,), driving_seconds=7200, metres=160_934.4))
        [route] = self.fetch()
        self.assertEqual(len(route.points), 21)
        self.assertEqual(route.points[:2], [(40.0, -100.0), (40.0, -99.999)])
        self.assertEqual(route.progress, [(0, 0), (2, 720), (20, 7200)])
        self.assertAlmostEqual(route.distance_miles, 100)
        # TomTom's travel time already has the 600 seconds of traffic in it.
        self.assertEqual(route.driving_seconds, 7200)
        self.assertEqual(route.country_codes, {"USA"})

    def test_one_two_or_three_routes_stay_in_tomtoms_order(self):
        for hours in [[5], [5, 9], [5, 9, 7]]:
            with self.subTest(hours=hours):
                self.reply_with(*[route_result(driving_seconds=hour * 3600) for hour in hours])
                self.assertEqual([r.driving_seconds / 3600 for r in self.fetch()], hours)

    def test_plain_and_gzipped_replies_are_both_read(self):
        for zipped in [False, True]:
            with self.subTest(zipped=zipped):
                self.urlopen.side_effect = [routes_response(route_result(), zipped=zipped)]
                self.assertEqual(len(self.fetch()), 1)

    def test_a_route_through_canada_has_both_countries(self):
        self.reply_with(route_result(countries=("USA", "CAN", "USA")), route_result())
        through_canada, all_us = self.fetch()
        self.assertEqual(through_canada.country_codes, {"USA", "CAN"})
        self.assertEqual([stays_in_us(through_canada), stays_in_us(all_us)], [False, True])

    def test_only_country_sections_count_as_countries(self):
        route = route_result()
        route["sections"].append({**country_section("CAN", 0, 1), "sectionType": "TOLL_VIGNETTE"})
        self.reply_with(route)
        self.assertEqual(self.fetch()[0].country_codes, {"USA"})

    def test_a_route_with_no_country_is_not_counted_as_in_the_us(self):
        no_sections = route_result()
        del no_sections["sections"]
        self.reply_with(no_sections, route_result(countries=()))
        for route in self.fetch():
            self.assertEqual(route.country_codes, set())
            self.assertFalse(stays_in_us(route))

    def test_a_time_above_the_routes_total_is_limited_to_it(self):
        late = route_result(driving_seconds=7200)
        late["progress"][1]["travelTimeInSeconds"] = 7201
        late["progress"][2]["travelTimeInSeconds"] = 7205.5
        self.reply_with(late, route_result(driving_seconds=9000))
        first, second = self.fetch()
        self.assertEqual(first.progress, [(0, 0), (1, 7200), (10, 7200)])
        self.assertEqual(first.driving_seconds, 7200)
        self.assertEqual(second.progress[-1], (10, 9000))

    def test_a_backup_with_two_legs_is_joined_and_keeps_its_indexes_and_times(self):
        result = route_result(leg_sizes=(11, 10), countries=("USA", "CAN"))
        self.reply_with(result)
        [route], _ = fetch_backup_routes(ORIGIN, DESTINATION, [NORTH], DEPART_AT)
        self.assertEqual(len(route.points), 21)
        self.assertEqual(route.points[10], route.points[11])  # where the legs meet
        self.assertEqual(route.points[-1], (40.0, -99.981))
        self.assertEqual(route.progress, [(0, 0), (2, 720), (20, 7200)])
        self.assertEqual(route.country_codes, {"USA", "CAN"})


REMOVED = object()


def changed(*path, to):
    """A good route with one part changed, or taken out if `to` is `REMOVED`."""
    route = json.loads(json.dumps(route_result()))
    part = route
    for name in path[:-1]:
        part = part[name]
    if to is REMOVED:
        del part[path[-1]]
    else:
        part[path[-1]] = to
    return route


def malformed_routes():
    """One route for each way a route can be unusable."""
    nan, infinity = float("nan"), float("inf")
    bad = [None, 7, "route", [], {}]
    for name in ["summary", "legs", "progress"]:
        bad += [changed(name, to=value) for value in [REMOVED, None, 7, "text", [], {}, [None]]]
    bad += [changed("sections", to=value) for value in [None, 7, "text", [None], [{}]]]
    bad += [changed("sections", 0, "countryCode", to=value) for value in [REMOVED, None, 7, [], ""]]
    for name in ["lengthInMeters", "travelTimeInSeconds"]:
        for value in [REMOVED, None, "7200", True, -1, nan, infinity, 10**400]:
            bad += [changed("summary", name, to=value)]
    bad += [changed("legs", 0, "points", to=value) for value in [REMOVED, None, 7, "x", [], [7]]]
    for name, limit in [("latitude", 90), ("longitude", 180)]:
        for value in [REMOVED, None, "40", True, nan, infinity, limit + 0.1, -limit - 0.1]:
            bad += [changed("legs", 0, "points", 5, name, to=value)]
    # The second of three entries, at point 1 of 0 to 10 and 720 of 7200 seconds.
    for value in [REMOVED, None, "1", True, 1.0, -1, 11]:
        bad += [changed("progress", 1, "pointIndex", to=value)]
    for value in [REMOVED, None, "720", True, -1, nan, infinity]:
        bad += [changed("progress", 1, "travelTimeInSeconds", to=value)]
    index_goes_down = [
        {"pointIndex": index, "travelTimeInSeconds": seconds}
        for index, seconds in [(0, 0), (5, 3000), (3, 4000), (10, 7200)]
    ]
    time_goes_down_above_the_total = [
        {"pointIndex": index, "travelTimeInSeconds": seconds}
        for index, seconds in [(0, 0), (5, 7300), (10, 7250)]
    ]
    bad += [
        changed("progress", to=index_goes_down),
        changed("progress", to=time_goes_down_above_the_total),
        changed("progress", 0, "pointIndex", to=1),  # no time at the first point
        changed("progress", 2, "pointIndex", to=9),  # none at the last
        changed("progress", 2, "pointIndex", to=11),  # past the last
        changed("progress", 0, "travelTimeInSeconds", to=721),  # goes down
        changed("progress", 2, "travelTimeInSeconds", to=719),  # goes down
    ]
    return bad


class FailedRoutesTests(TomTomRoutesTestCase):
    def test_a_malformed_route_fails_even_beside_a_good_one(self):
        for bad in malformed_routes():
            for routes in [[bad], [route_result(), bad]]:
                with self.subTest(bad=bad, routes=len(routes)):
                    self.reply_with(*routes)
                    self.assert_fails()

    def test_a_malformed_reply_fails(self):
        for reply in [None, [], 7, "routes", {}, *({"routes": r} for r in [None, [], {}, 7, "x"])]:
            with self.subTest(reply=reply):
                self.urlopen.side_effect = lambda request, timeout, r=reply: json_response(r)
                self.assert_fails()

    def test_a_reply_that_is_not_json_fails(self):
        for body in [b"", b"<html>busy</html>", b"\xff\xfe\x00", b'{"routes": [']:
            with self.subTest(body=body):
                self.urlopen.side_effect = lambda request, timeout, b=body: MadeUpResponse(b)
                self.assert_fails()

    def test_each_no_route_code_gives_no_route_and_is_sent_once(self):
        for code in ["NO_ROUTE_FOUND", "MAP_MATCHING_FAILURE"]:
            for zipped in [False, True]:
                with self.subTest(code=code, zipped=zipped):
                    body = json_error(code)
                    if zipped:
                        self.refuse_with(gzip.compress(body), encoding="gzip")
                    else:
                        self.refuse_with(body)
                    self.assert_fails(kind=NoRouteError)

    def test_every_other_refusal_is_a_plain_failure(self):
        bodies = [json_error(code) for code in ["BAD_INPUT", "COMPUTE_TIME_LIMIT_EXCEEDED", "", 7]]
        bodies += [xml_error("FORBIDDEN"), xml_error("NO_ROUTE_FOUND"), b"", b"\xff", b"[]", b"7"]
        bodies += [b'{"detailedError": null}', b'{"detailedError": {"code": ["NO_ROUTE_FOUND"]}}']
        # The code only counts in its own field.
        bodies += [json_error("BAD_INPUT").replace(b"Engine error", b"NO_ROUTE_FOUND")]
        for body in bodies:
            with self.subTest(body=body):
                self.refuse_with(body)
                self.assertIn("HTTPError", self.assert_fails())
        self.refuse_with(b"not gzip", encoding="gzip")
        self.assert_fails()

    def test_connection_trouble_fails(self):
        for trouble in [
            lambda request: URLError(f"could not open {request.full_url}"),
            lambda request: TimeoutError(request.full_url),
            lambda request: IncompleteRead(request.full_url.encode()),
        ]:

            def raise_it(request, timeout, trouble=trouble):
                raise trouble(request)

            self.urlopen.side_effect = raise_it
            self.assert_fails()

    def test_a_no_route_error_is_also_a_tomtom_error(self):
        self.assertTrue(issubclass(NoRouteError, TomTomError))

    def test_only_a_routing_refusal_can_mean_no_route(self):
        self.refuse_with(json_error("NO_ROUTE_FOUND"))
        self.assertIn("HTTPError", self.assert_fails(lambda: search_places(SEARCH_TEXT)))

    def test_a_thread_that_cannot_start_fails(self):
        with patch("trips.clients.time_limit.Thread", return_value=thread_that_cannot_start()):
            self.assertIn("RuntimeError", self.assert_fails(requests=0))
            search = self.assert_fails(lambda: search_places(SEARCH_TEXT), requests=0)
            self.assertIn("RuntimeError", search)

    def test_each_step_hides_the_error_behind_its_own(self):
        # The public functions hide it again, so only calling these directly shows it.
        def request():
            tomtom._fetch_json("/made-up", {}, 5, is_routing=True)

        def read():
            tomtom._request_routes(["1,2", "3,4"], DEPART_AT)

        self.refuse_with(json_error("BAD_INPUT"))
        self.assert_fails(request)
        self.refuse_with(json_error("NO_ROUTE_FOUND"))
        self.assert_fails(request, kind=NoRouteError)
        self.reply_with({})
        self.assert_fails(read)

    def test_a_handled_failure_lets_go_of_the_reply_at_once(self):
        fetches = {
            "routes": lambda: fetch_routes(ORIGIN, DESTINATION, DEPART_AT),
            "backups": lambda: fetch_backup_routes(ORIGIN, DESTINATION, [NORTH, SOUTH], DEPART_AT),
            "places": lambda: search_places(SEARCH_TEXT),
            "credit": fetch_credit,
        }
        self.addCleanup(gc.enable)
        gc.disable()
        for name, fetch in fetches.items():
            with self.subTest(name):
                refusals, threads = [], []

                def refuse(request, timeout, refusals=refusals, threads=threads):
                    error = refusal(request, json_error("BAD_INPUT"))
                    refusals.append(weakref.ref(error))
                    threads.append(current_thread())
                    try:
                        raise error
                    finally:
                        del error  # or this function would hold it

                self.urlopen.side_effect = refuse
                with self.assertLogs("trips", logging.DEBUG):
                    try:
                        fetch()
                    except TomTomError:
                        pass
                for thread in threads:
                    if thread is not current_thread():
                        thread.join(10)
                self.assertEqual(len(refusals), 2 if name == "backups" else 1)
                self.assertEqual([held() for held in refusals], [None] * len(refusals))


def thread_that_cannot_start():
    return Mock(start=Mock(side_effect=RuntimeError("can't start new thread")))


def fine(request):
    return routes_response(route_result())


def no_route(request):
    raise refusal(request, json_error("NO_ROUTE_FOUND"))


def broken(request):
    raise URLError(request.full_url)


class BackupTests(TomTomRoutesTestCase):
    def fetch(self):
        return fetch_backup_routes(ORIGIN, DESTINATION, [NORTH, SOUTH], DEPART_AT)

    def test_both_routes_come_back_in_the_order_of_the_circles(self):
        self.reply_by_circle(
            lambda request: routes_response(route_result(driving_seconds=9000)),
            lambda request: routes_response(route_result(driving_seconds=8000)),
        )
        routes, some_failed = self.fetch()
        self.assertEqual([route.driving_seconds for route in routes], [9000, 8000])
        self.assertIs(some_failed, False)

    def test_one_without_a_route_still_gives_the_other_route(self):
        # "No route" is an answer. The others are failures.
        for other, is_failure in [
            (no_route, False),
            (broken, True),
            (lambda request: json_response({"routes": []}), True),
        ]:
            for replies in [(fine, other), (other, fine)]:
                with self.subTest(replies=replies):
                    self.urlopen.reset_mock()
                    self.reply_by_circle(*replies)
                    with self.assertLogs("trips", logging.DEBUG):
                        routes, some_failed = self.fetch()
                    self.assertEqual((len(routes), some_failed), (1, is_failure))
                    self.assertEqual(self.urlopen.call_count, 2)

    def test_both_failing_raises_and_neither_is_sent_again(self):
        self.reply_by_circle(broken, broken)
        self.assert_fails(self.fetch, requests=2, failures=2)

    def test_a_thread_that_cannot_start_still_gives_the_other_route(self):
        for broken_one in [0, 1]:
            with self.subTest(broken_one=broken_one):
                made = []

                def make_thread(made=made, broken_one=broken_one, **details):
                    made.append(details)
                    if len(made) - 1 == broken_one:
                        return thread_that_cannot_start()
                    return Thread(**details)

                with (
                    patch("trips.clients.time_limit.Thread", make_thread),
                    self.assertLogs("trips", logging.DEBUG) as logs,
                ):
                    routes, some_failed = self.fetch()
                self.assertEqual((len(routes), some_failed), (1, True))
                self.assertEqual(
                    [record.getMessage() for record in logs.records],
                    ["TomTom request failed: RuntimeError"],
                )

    def test_no_thread_starting_fails(self):
        with patch("trips.clients.time_limit.Thread", return_value=thread_that_cannot_start()):
            self.assert_fails(self.fetch, requests=0, failures=2)

    def test_no_route_is_only_said_when_both_say_it(self):
        self.reply_by_circle(no_route, no_route)
        self.assert_fails(self.fetch, requests=2, failures=2, kind=NoRouteError)
        for replies in [(no_route, broken), (broken, no_route)]:
            with self.subTest(replies=replies):
                self.reply_by_circle(*replies)
                self.assert_fails(self.fetch, requests=2, failures=2)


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


def wait_for_logs(logs, count):
    """Late failures are logged from their own thread, a moment after they happen."""
    give_up_at = time.monotonic() + 10
    while len(logs.records) < count and time.monotonic() < give_up_at:
        time.sleep(0.005)


class TimeLimitTests(TomTomRoutesTestCase):
    def test_the_limits_are_60_10_and_5_seconds(self):
        limits = (tomtom.ROUTES_SECONDS, tomtom.SEARCH_SECONDS, tomtom.CREDIT_SECONDS)
        self.assertEqual(limits, (60, 10, 5))

    def test_two_backups_run_at_the_same_time(self):
        def slow(request):
            time.sleep(0.3)
            return fine(request)

        self.reply_by_circle(slow, slow)
        started = time.monotonic()
        routes, _ = fetch_backup_routes(ORIGIN, DESTINATION, [NORTH, SOUTH], DEPART_AT)
        self.assertLess(time.monotonic() - started, 0.5)
        self.assertEqual(len(routes), 2)

    def test_a_reply_that_trickles_in_is_stopped_at_the_limit(self):
        self.urlopen.side_effect = REAL_URLOPEN

        def routes():
            fetch_routes(ORIGIN, DESTINATION, DEPART_AT)

        def backups():
            fetch_backup_routes(ORIGIN, DESTINATION, [NORTH, SOUTH], DEPART_AT)

        def places():
            search_places(SEARCH_TEXT)

        cases = [(routes, 1, 200), (backups, 2, 200), (places, 1, 200)]
        cases += [(routes, 1, 400)]  # its text is read too, to look for the no-route codes
        for fetch, requests, status in cases:
            with self.subTest(fetch=fetch.__name__, status=status):
                server = TricklingServer(self, status)
                with (
                    patch("trips.clients.tomtom.BASE_URL", server.url),
                    patch("trips.clients.tomtom.ROUTES_SECONDS", 0.5),
                    patch("trips.clients.tomtom.SEARCH_SECONDS", 0.5),
                    patch("threading.excepthook") as print_error,
                    self.assertLogs("trips", logging.DEBUG) as logs,
                ):
                    started = time.monotonic()
                    error = self.catch(fetch)
                    took = time.monotonic() - started
                    self.assertEqual(len(logs.records), requests)
                    server.stop.set()  # so the requests now fail, long after we stopped waiting
                    wait_for_logs(logs, requests * 2)
                self.assertGreaterEqual(took, 0.49)
                self.assertLess(took, 0.9)  # two limits one after the other would take 1
                self.assertEqual(len(logs.records), requests * 2)
                self.assertIs(type(error), TomTomError)
                self.assert_nothing_private(error, logs)
                print_error.assert_not_called()

    def test_one_stuck_backup_still_gives_the_other_route(self):
        release = Event()
        self.addCleanup(release.set)

        def stuck(request):
            release.wait(10)
            return fine(request)

        for replies in [(stuck, fine), (fine, stuck)]:
            with self.subTest(replies=replies):
                self.reply_by_circle(*replies)
                with patch("trips.clients.tomtom.ROUTES_SECONDS", 0.2):
                    with self.assertLogs("trips", logging.DEBUG):
                        routes, some_failed = fetch_backup_routes(
                            ORIGIN, DESTINATION, [NORTH, SOUTH], DEPART_AT
                        )
                self.assertEqual((len(routes), some_failed), (1, True))

    def test_place_search_and_credit_do_not_wait_for_a_refusals_text(self):
        self.urlopen.side_effect = REAL_URLOPEN
        server = TricklingServer(self, status=403)
        for fetch in [lambda: self.catch(lambda: search_places(SEARCH_TEXT)), fetch_credit]:
            with (
                self.subTest(fetch=fetch),
                patch("trips.clients.tomtom.BASE_URL", server.url),
                patch("trips.clients.tomtom.SEARCH_SECONDS", 1),
                patch("trips.clients.tomtom.CREDIT_SECONDS", 1),
                self.assertLogs("trips", logging.DEBUG) as logs,
            ):
                started = time.monotonic()
                fetch()
                self.assertLess(time.monotonic() - started, 0.5)
                self.assertIn("HTTPError", logs.output[0])

    def test_the_credit_is_stopped_at_its_own_limit(self):
        self.urlopen.side_effect = REAL_URLOPEN
        server = TricklingServer(self)
        with (
            patch("trips.clients.tomtom.BASE_URL", server.url),
            patch("trips.clients.tomtom.CREDIT_SECONDS", 0.2),
            self.assertLogs("trips", logging.DEBUG) as logs,
        ):
            started = time.monotonic()
            self.assertEqual(fetch_credit(), "©TomTom")
            self.assertLess(time.monotonic() - started, 0.6)
            server.stop.set()
            wait_for_logs(logs, 2)


class CreditTests(TomTomRoutesTestCase):
    def test_tomtoms_own_text_is_used(self):
        self.urlopen.side_effect = [json_response({"copyrightsCaption": "©TomTom, ©Someone"})]
        self.assertEqual(fetch_credit(), "©TomTom, ©Someone")
        [address] = self.addresses()
        self.assertEqual(address.path, "/map/2/copyrights/caption.json")
        self.assertEqual(parse_qs(address.query), {"key": [KEY]})
        self.assertEqual(self.urlopen.call_args.kwargs["timeout"], 5)

    def test_any_failure_gives_the_usual_credit_after_one_request(self):
        captions = [None, 7, "", "  ", [], {}, True]
        odd = [None, [], {}, "©Other", 7, *({"copyrightsCaption": c} for c in captions)]
        replies = [json_response(reply) for reply in odd]
        replies += [MadeUpResponse(body) for body in [b"", b"<caption/>", b"\xff"]]
        for reply in [*replies, None]:
            with self.subTest(body=reply and reply.body):
                self.urlopen.reset_mock()
                if reply:
                    self.urlopen.side_effect = lambda request, timeout, r=reply: r
                else:
                    self.refuse_with(xml_error("FORBIDDEN"), status=403)
                with self.assertLogs("trips", logging.DEBUG) as logs:
                    self.assertEqual(fetch_credit(), "©TomTom")
                self.assertEqual(self.urlopen.call_count, 1)
                self.assertEqual(len(logs.records), 1)
                self.assertNotIn(KEY, logs.output[0])
