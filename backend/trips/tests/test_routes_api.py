import json
import re
from concurrent.futures import Future
from datetime import UTC, datetime
from threading import Event
from time import monotonic
from unittest.mock import Mock, patch
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit

from django.test import SimpleTestCase, override_settings
from rest_framework.exceptions import ValidationError
from rest_framework.test import APISimpleTestCase

from trips import views
from trips.serializers import LineField
from trips.tests.clear_caches import ClearCachesMixin
from trips.tests.made_up_tomtom import (
    json_error,
    route_result,
    routes_response,
)
from trips.tests.made_up_web import json_response, refusal
from trips.views import handle_error

KEY = "made-up-key-123"
NOW = datetime(2026, 12, 28, 18, 5, 30, 250_000, tzinfo=UTC)  # 12:05 PM in Dallas
CREDIT = "Made-up credit"

START_NAME, END_NAME = "Sample Start, KS", "Sample End, KS"
# The made-up routes start at (40, -100), in Central time.
ORIGIN = {"label": START_NAME, "latitude": 40.0, "longitude": -100.0, "state_code": "KS"}
DESTINATION = {"label": END_NAME, "latitude": 40.0, "longitude": -98.0, "state_code": "KS"}
DALLAS = {"label": "Dallas, TX", "latitude": 32.7767, "longitude": -96.797, "state_code": "TX"}
PHOENIX = {"label": "Phoenix, AZ", "latitude": 33.4484, "longitude": -112.074, "state_code": "AZ"}
TRIP = {
    "origin": ORIGIN,
    "destination": DESTINATION,
    "departure_local": "2026-12-28T14:20",
    "load_lb": 42_000,
    "interval_miles": 25,
}

PICK_START = "Pick a starting place from the list"
PICK_END = "Pick a destination from the list"
PASSED = "That time has passed. Pick a time from now on"
TOO_FAR_AHEAD = "Pick a time in the next 10 days"
BAD_LOAD = "Enter a whole number from 0 to 50,000 lb"
PLAN_AGAIN = "Plan the trip again to look for other routes"
UNREADABLE = "Couldn't read that request. Reload the page and try again"
SERVER_ERROR = {"code": "server_error", "message": "Something went wrong on our side"}


def road(latitude=40.0, hours=2, countries=("USA",), miles=100, spacing=0.2):
    """A made-up route with 11 points, going east from longitude -100."""
    return route_result(
        driving_seconds=round(hours * 3600),
        metres=miles * 1609.344,
        countries=countries,
        latitude=latitude,
        spacing=spacing,
    )


def no_route():
    """TomTom's answer when there is no road. It can only be read once."""
    return refusal(type("Request", (), {"full_url": KEY}), json_error("NO_ROUTE_FOUND"))


@override_settings(TOMTOM_API_KEY=KEY)
class RoutesApiCase(ClearCachesMixin, APISimpleTestCase):
    def setUp(self):
        super().setUp()
        for target, options in [
            ("trips.clients.tomtom.urlopen", {"side_effect": self.answer}),
            ("django.utils.timezone.now", {"side_effect": lambda: self.now}),
        ]:
            patcher = patch(target, **options)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.now = NOW
        self.asked = []  # the address of each routing request
        self.answers = [routes_response(road())]  # one for each routing request

    def answer(self, request, timeout):
        if "/copyrights/" in request.full_url:
            return json_response({"copyrightsCaption": CREDIT})
        self.asked.append(request.full_url)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    def tomtom_gives(self, *routes):
        self.answers = [routes_response(*routes)]

    def tomtom_has_no_route(self, times=1):
        self.answers = [no_route() for _ in range(times)]

    def plan(self, **changes):
        trip = {name: value for name, value in {**TRIP, **changes}.items() if value != "missing"}
        # Python would write infinity as "Infinity", which isn't JSON. 1e400 is, and means it.
        body = json.dumps(trip).replace("Infinity", "1e400")
        return self.client.generic("POST", "/api/routes", body, content_type="application/json")

    def plan_backups(self, reply, **changes):
        """What the page sends after the routes reply."""
        sent = {
            "origin": ORIGIN,
            "destination": DESTINATION,
            "depart_at": reply["depart_at"],
            "interval_miles": 25,
            "kept_routes": [
                {
                    "id": route["id"],
                    "driving_seconds": route["driving_seconds"],
                    "line": [point for stop in route["checkpoints"] for point in stop["line"]],
                }
                for route in reply["routes"]
            ],
            **changes,
        }
        body = json.dumps(sent).replace("Infinity", "1e400")
        return self.client.generic(
            "POST", "/api/routes/backups", body, content_type="application/json"
        )

    def departures_sent(self):
        queries = [parse_qs(urlsplit(address).query) for address in self.asked]
        return [query["departAt"][0].replace("+00:00", "Z") for query in queries]

    def assert_invalid(self, response, message, field=None):
        self.assertEqual(response.status_code, 400, response.content)
        expected = {"code": "invalid", "message": message}
        self.assertEqual(response.json(), expected | ({"field": field} if field else {}))
        self.assertEqual(self.asked, [])


class TripInputTests(RoutesApiCase):
    def test_a_place_must_be_picked_from_the_list(self):
        cases = [
            "missing",
            None,
            "Dallas",
            [],
            {},
            {**ORIGIN, "latitude": "north"},
            {**ORIGIN, "latitude": None},
            {**ORIGIN, "latitude": 1e400},
            {**ORIGIN, "latitude": [40.0]},
            {**ORIGIN, "latitude": 51.0},  # Canada
            {**ORIGIN, "longitude": -140.0},
            {**ORIGIN, "latitude": True},
            {**ORIGIN, "longitude": False},
            {**ORIGIN, "state_code": "AK"},
            {**ORIGIN, "state_code": ["KS"]},
            {"latitude": 40.0, "longitude": -100.0},
        ]
        for place in cases:
            with self.subTest(place=place):
                self.assert_invalid(self.plan(origin=place), PICK_START, "origin")
                self.assert_invalid(self.plan(destination=place), PICK_END, "destination")

    def test_a_start_in_the_open_ocean(self):
        ocean = {**ORIGIN, "latitude": 30.0, "longitude": -70.0}
        self.assert_invalid(self.plan(origin=ocean), PICK_START, "origin")

    def test_the_two_places_must_be_different(self):
        message = "The two places must be different"
        # 0.001 degrees of latitude is 0.07 miles.
        for latitude in (40.0, 40.001):
            near = {**ORIGIN, "label": "Next Door", "latitude": latitude}
            self.assert_invalid(self.plan(destination=near), message, "destination")

        self.assertEqual(self.plan(destination={**ORIGIN, "latitude": 40.002}).status_code, 200)

    def test_load(self):
        for load in [
            "missing",
            None,
            "",
            "heavy",
            -1,
            50_001,
            1.5,
            1e400,
            True,
            False,
            [1],
            10**400,
        ]:
            with self.subTest(load=load):
                self.assert_invalid(self.plan(load_lb=load), BAD_LOAD, "load_lb")
        for load in [0, 50_000]:
            with self.subTest(load=load):
                self.tomtom_gives(road())
                self.asked = []
                self.assertEqual(self.plan(load_lb=load).status_code, 200)

    def test_interval(self):
        for interval in ["missing", None, 0, 24, 10.5, -25, True, False, [25], {}, "often"]:
            with self.subTest(interval=interval):
                self.assert_invalid(
                    self.plan(interval_miles=interval), "Pick 10, 25 or 50 miles", "interval_miles"
                )

    def test_a_departure_that_is_not_a_date_and_time(self):
        for typed in ["missing", None, "", "tomorrow", 5, [], "2026-12-28", "2026-02-30T10:00"]:
            with self.subTest(typed=typed):
                self.assert_invalid(
                    self.plan(departure_local=typed),
                    "Enter the departure date and time",
                    "departure_local",
                )

    def test_departures_outside_the_limits(self):
        # Now is 12:05:30 PM where the trip starts.
        for typed, message in [
            ("2026-12-28T11:05", PASSED),
            ("0001-01-01T00:00", PASSED),
            ("2027-01-07T12:06", TOO_FAR_AHEAD),
            ("9999-12-31T23:00", TOO_FAR_AHEAD),
        ]:
            with self.subTest(typed=typed):
                self.assert_invalid(self.plan(departure_local=typed), message, "departure_local")

    def test_departures_inside_the_limits(self):
        for typed, depart_at in [
            ("2026-12-28T11:06", "2026-12-28T18:05:30Z"),  # within the last hour, so now
            ("2026-12-28T11:35", "2026-12-28T18:05:30Z"),
            ("2026-12-28T12:06", "2026-12-28T18:06:00Z"),
            ("2027-01-07T12:05", "2027-01-07T18:05:00Z"),
        ]:
            with self.subTest(typed=typed):
                self.tomtom_gives(road())
                self.asked = []

                reply = self.plan(departure_local=typed).json()

                self.assertEqual(reply["depart_at"], depart_at)
                self.assertEqual(reply["routes"][0]["checkpoints"][0]["arrive_at"], depart_at)
                self.assertEqual(self.departures_sent(), [depart_at])

    def test_a_time_the_clocks_skip(self):
        self.now = datetime(2027, 3, 10, 18, 0, tzinfo=UTC)
        typed = "2027-03-14T02:30"

        self.assert_invalid(
            self.plan(origin=DALLAS, departure_local=typed),
            "2:30 AM doesn't exist on March 14, because the clocks go forward",
            "departure_local",
        )
        reply = self.plan(origin=PHOENIX, departure_local=typed).json()
        self.assertEqual(reply["depart_at"], "2027-03-14T09:30:00Z")
        self.assertEqual(reply["origin_time_zone"], "America/Phoenix")

    def test_one_error_at_a_time_from_the_top_of_the_form(self):
        self.assert_invalid(self.plan(load_lb=-1, origin=None), PICK_START, "origin")


class BadRequestTests(RoutesApiCase):
    def send(self, body, address="/api/routes", content_type="application/json"):
        return self.client.generic("POST", address, body, content_type=content_type)

    def test_requests_that_cannot_be_read(self):
        bodies = {
            "broken": b'{"origin": ',
            "not UTF-8": b"\xff\xfe",
            "NaN": json.dumps({**TRIP, "load_lb": float("nan")}).encode(),
            "too deep": b"[" * 200_000,
            "over 2.5 MB": json.dumps({**TRIP, "more": "x" * 2_700_000}).encode(),
            "a list": b"[]",
            "text": b'"a trip"',
            "nothing": b"null",
        }
        for address in ["/api/routes", "/api/routes/backups"]:
            for name, body in bodies.items():
                for debug in [False, True]:
                    with (
                        self.subTest(name, address=address, debug=debug),
                        override_settings(DEBUG=debug),
                    ):
                        response = self.send(body, address)

                        self.assertEqual(response.status_code, 400)
                        self.assertEqual(response["Content-Type"], "application/json")
                        reply = response.json()
                        self.assertEqual(set(reply), {"code", "message"})
                        self.assertEqual(reply["code"], "invalid")

    def test_the_message_for_a_request_that_cannot_be_read(self):
        for body in [b"{", b"[]", b'{"more": "' + b"x" * 2_700_000 + b'"}']:
            with self.subTest(body=body[:10]):
                self.assert_invalid(self.send(body), UNREADABLE)


class HandleErrorTests(SimpleTestCase):
    def reply(self, detail):
        return handle_error(ValidationError(detail), {}).data

    def test_every_shape_of_form_error_gives_one_message(self):
        cases = [
            ({"load_lb": ["Too heavy", "Second"]}, "Too heavy", "load_lb"),
            ({"origin": {"latitude": ["Not a number"]}}, "Not a number", "origin"),
            ({"routes": {2: {"line": {0: ["Too short"]}}}}, "Too short", "routes"),
            ({"routes": [{"id": ["Missing"]}]}, "Missing", "routes"),
            ({"routes": {"non_field_errors": ["Too many"]}}, "Too many", "routes"),
        ]
        for detail, message, field in cases:
            with self.subTest(detail=detail):
                self.assertEqual(
                    self.reply(detail), {"code": "invalid", "message": message, "field": field}
                )

    def test_an_error_that_is_not_about_one_field_names_none(self):
        for detail in ["Plan again", ["Plan again"], {"non_field_errors": ["Plan again"]}]:
            with self.subTest(detail=detail):
                self.assertEqual(self.reply(detail), {"code": "invalid", "message": "Plan again"})


class RoutesReplyTests(RoutesApiCase):
    maxDiff = None

    def test_the_whole_reply(self):
        self.tomtom_gives(road(hours=2), road(40.2, hours=3.5), road(40.4, hours=12))

        response = self.plan()

        self.assertEqual(response.status_code, 200)
        reply = response.json()
        first, second, third = reply.pop("routes")
        grid = reply.pop("heatmap_grid")
        slider_steps = reply.pop("slider_steps")
        self.assertEqual(
            reply,
            {
                "depart_at": "2026-12-28T20:20:00Z",
                "search_hour": "2026-12-28T18:00:00Z",
                "origin_time_zone": "America/Chicago",
                "needs_backups": False,
                "route_count_note": None,
                "credit": CREDIT,
                "extra_time_texts": {
                    "route-1": "Fastest route",
                    "route-2": "1.5 hours longer than the fastest",
                    "route-3": "20 hours longer than the fastest",
                },
            },
        )
        # 100 miles and 2 degrees long, so each mile is 0.02 degrees.
        cuts = [[-100, -99.75], [-99.75, -99.25], [-99.25, -98.75], [-98.75, -98.25], [-98.25, -98]]
        self.assertEqual(
            first,
            {
                "id": "route-1",
                "name": "Route 1",
                "distance_miles": 100,
                "driving_seconds": 7200,
                "rest_seconds": 0,
                "distance_text": "100 miles",
                "time_text": "2 h driving",
                "total_text": "2 h total",
                "checkpoints": [
                    {
                        "mile": 25 * number,
                        "latitude": 40,
                        "longitude": -100 + number / 2,
                        "arrive_at": f"2026-12-28T{arrival}:00Z",
                        "mile_text": f"Mile {25 * number}",
                        "arrival_text": text,
                        "line": [[longitude, 40] for longitude in cuts[number]],
                    }
                    for number, (arrival, text) in enumerate(
                        [
                            ("20:20", "Mon 2:20 PM CST, 0 h after departure"),
                            ("20:50", "Mon 2:50 PM CST, 0.5 h after departure"),
                            ("21:20", "Mon 3:20 PM CST, 1 h after departure"),
                            ("21:50", "Mon 3:50 PM CST, 1.5 h after departure"),
                            ("22:20", "Mon 4:20 PM CST, 2 h after departure"),
                        ]
                    )
                ],
                "rests": [],
                "truck_positions": [[-100, 40], [-99, 40], *[[-98, 40]] * 47],
                "arrives_after_slider": False,
            },
        )
        self.assertEqual((second["id"], second["name"]), ("route-2", "Route 2"))
        self.assertEqual((third["id"], third["name"]), ("route-3", "Route 3"))
        self.assertEqual(third["time_text"], "12 h driving + 10 h rest")
        self.assertEqual(third["total_text"], "22 h total")
        self.assertEqual(third["rest_seconds"], 36_000)
        # 11 of the 12 hours is mile 91.6667. Departure was at 20:20.
        (rest,) = third["rests"]
        self.assertAlmostEqual(rest.pop("mile"), 91.6667, places=3)
        self.assertEqual(
            rest,
            {"latitude": 40.4, "longitude": -98.1667, "start_at": "2026-12-29T07:20:00Z"},
        )
        self.assertEqual(third["truck_positions"][11:22], [[-98.1667, 40.4]] * 11)

        self.assertEqual((grid["spacing_degrees"], grid["is_approximate"]), (0.2, False))
        self.assertIn([-99.8, 40.6], grid["points"])  # longitude first
        self.assertEqual(len(slider_steps), 49)
        self.assertEqual(
            [slider_steps[hour] for hour in (0, 24, 48)],
            [
                {"day_time_text": "Mon, Dec 28, 2:20 PM CST", "time_text": "2:20 PM"},
                {"day_time_text": "Tue, Dec 29, 2:20 PM CST", "time_text": "2:20 PM"},
                {"day_time_text": "Wed, Dec 30, 2:20 PM CST", "time_text": "2:20 PM"},
            ],
        )

    def test_long_numbers_in_the_texts(self):
        self.tomtom_gives(road(hours=41.4, miles=2790, spacing=2))

        route = self.plan().json()["routes"][0]

        self.assertEqual(route["distance_text"], "2,790 miles")
        self.assertEqual(route["time_text"], "41.4 h driving + 30 h rest")
        self.assertEqual(route["total_text"], "71.4 h total")
        self.assertEqual(route["checkpoints"][-1]["mile_text"], "Mile 2,790")
        self.assertEqual(len(route["rests"]), 3)

    def test_whether_the_trip_ends_after_the_slider(self):
        # Each has two rests, 20 hours in all.
        for hours, is_after in [(27.9, False), (28, False), (28.1, True)]:
            with self.subTest(total_hours=hours + 20):
                self.tomtom_gives(road(hours=hours))

                (route,) = self.plan().json()["routes"]

                self.assertIs(route["arrives_after_slider"], is_after)

    def test_very_short_routes(self):
        for miles, text in [(0.4, "<1 mile"), (1.2, "1 mile"), (1.6, "2 miles")]:
            with self.subTest(miles=miles):
                self.tomtom_gives(road(miles=miles, hours=0.1))

                route = self.plan().json()["routes"][0]

                self.assertEqual(route["distance_text"], text)
                self.assertEqual(len(route["checkpoints"]), 2)

    def test_half_miles_round_up_in_the_length_and_the_last_mile_alike(self):
        self.tomtom_gives(road(miles=100.5, hours=2))

        route = self.plan().json()["routes"][0]

        self.assertEqual(route["distance_text"], "101 miles")
        self.assertEqual(route["checkpoints"][-1]["mile_text"], "Mile 101")

    def test_times_are_cut_to_whole_seconds(self):
        self.tomtom_gives(road(miles=90))  # mile 25 is at 2,000 s, and mile 50 is at 4,000 s

        checkpoints = self.plan(interval_miles=50).json()["routes"][0]["checkpoints"]

        self.assertEqual(checkpoints[1]["arrive_at"], "2026-12-28T21:26:40Z")

    def test_when_backups_are_needed(self):
        us, canada = ("USA",), ("USA", "CAN")
        for countries, kept in [([us] * 3, 3), ([us] * 2, 2), ([us], 1), ([us, canada, us], 2)]:
            with self.subTest(countries=countries):
                self.tomtom_gives(
                    *(
                        road(40 + index / 5, hours=2 + index, countries=codes)
                        for index, codes in enumerate(countries)
                    )
                )

                reply = self.plan().json()

                self.assertEqual(reply["needs_backups"], kept < 3)
                self.assertIsNone(reply["route_count_note"])
                ids = [f"route-{number + 1}" for number in range(kept)]
                self.assertEqual([route["id"] for route in reply["routes"]], ids)
                self.assertEqual(list(reply["extra_time_texts"]), ids)

    def test_a_dropped_route_leaves_nothing_behind(self):
        self.tomtom_gives(road(44, hours=1, countries=("USA", "CAN")), road(40, hours=2))

        reply = self.plan().json()

        self.assertEqual(reply["routes"][0]["checkpoints"][0]["latitude"], 40)
        self.assertEqual(reply["extra_time_texts"], {"route-1": "Fastest route"})
        self.assertLess(max(latitude for _, latitude in reply["heatmap_grid"]["points"]), 41)

    def test_errors_about_the_routes(self):
        leaves_us = {"code": "leaves_us", "message": "No truck route that stays in the US"}
        no_route = {"code": "no_route", "message": "No truck route between these places"}
        failed = {"code": "routes_failed", "message": "Couldn't get routes"}

        self.tomtom_gives(road(countries=("USA", "CAN")), road(countries=("MEX", "USA")))
        response = self.plan()
        self.assertEqual((response.status_code, response.json()), (422, leaves_us))

        self.tomtom_has_no_route()
        response = self.plan()
        self.assertEqual((response.status_code, response.json()), (422, no_route))

        self.answers = [URLError("down")]
        response = self.plan()
        self.assertEqual((response.status_code, response.json()), (502, failed))
        self.assertEqual(len(self.asked), 3)  # none was tried again

    def test_the_credit_does_not_stop_the_routes(self):
        with patch("trips.views.start") as start:
            start.return_value = Future()
            start.return_value.set_exception(RuntimeError("can't start new thread"))

            self.assertEqual(self.plan().json()["credit"], "©TomTom")

    def test_the_credit_is_asked_for_while_the_routes_are(self):
        credit_asked = Event()

        def answer(request, timeout):
            if "/copyrights/" in request.full_url:
                credit_asked.set()
                return json_response({"copyrightsCaption": CREDIT})
            self.assertTrue(credit_asked.wait(2))
            return routes_response(road())

        with patch("trips.clients.tomtom.urlopen", side_effect=answer):
            self.assertEqual(self.plan().json()["credit"], CREDIT)

    def test_routes_that_all_leave_the_us_do_not_wait_for_the_credit(self):
        release = Event()
        self.addCleanup(release.set)
        self.tomtom_gives(road(countries=("USA", "CAN")))

        started = monotonic()
        with patch.object(views, "fetch_credit", lambda: release.wait(2)):
            response = self.plan()

        self.assertEqual(response.json()["code"], "leaves_us")
        self.assertLess(monotonic() - started, 1)


class BackupsReplyTests(RoutesApiCase):
    def routes_then_backups(self, routes, *backups):
        """Both replies. Each backup answers one of the two requests, or is its error.

        With no backups, TomTom finds no route for either.
        """
        self.tomtom_gives(*routes)
        first = self.plan().json()
        self.asked = []
        if backups:
            self.answers = [
                backup if isinstance(backup, Exception) else routes_response(backup)
                for backup in backups
            ]
        else:
            self.tomtom_has_no_route(times=2)
        return first, self.plan_backups(first)

    def test_a_new_route_that_is_the_fastest(self):
        first, response = self.routes_then_backups(
            [road(40, hours=2), road(40.4, hours=3.5)], road(40.8, hours=1.5), road(40, hours=2)
        )

        self.assertEqual(response.status_code, 200)
        reply = response.json()
        self.assertEqual(
            set(reply), {"routes", "extra_time_texts", "route_count_note", "heatmap_grid"}
        )
        (route,) = reply["routes"]
        self.assertEqual((route["id"], route["name"]), ("route-3", "Route 3"))
        self.assertEqual(set(route), set(first["routes"][0]))
        self.assertEqual(
            [stop["arrive_at"] for stop in route["checkpoints"]][::4],
            ["2026-12-28T20:20:00Z", "2026-12-28T21:50:00Z"],
        )
        self.assertEqual(
            route["truck_positions"], [[-100, 40.8], [-98.6667, 40.8], *[[-98, 40.8]] * 47]
        )
        self.assertEqual(
            reply["extra_time_texts"],
            {
                "route-1": "0.5 hours longer than the fastest",
                "route-2": "2 hours longer than the fastest",
                "route-3": "Fastest route",
            },
        )
        self.assertIsNone(reply["route_count_note"])
        # The old points, and new ones further north.
        old, new = first["heatmap_grid"]["points"], reply["heatmap_grid"]["points"]
        self.assertEqual(reply["heatmap_grid"]["spacing_degrees"], 0.2)
        self.assertEqual([point for point in old if point not in new], [])
        self.assertEqual(max(latitude for _, latitude in old), 40.6)
        self.assertEqual(max(latitude for _, latitude in new), 41)

    def test_the_departure_is_the_same_even_when_it_has_passed(self):
        self.tomtom_gives(road())
        first = self.plan().json()
        self.now = datetime(2026, 12, 28, 20, 25, tzinfo=UTC)
        self.answers = [routes_response(road(40.4)), routes_response(road(40.8))]

        reply = self.plan_backups(first).json()

        self.assertEqual(self.departures_sent(), ["2026-12-28T20:20:00Z"] * 3)
        self.assertEqual(sum("circle" in address for address in self.asked), 2)
        for route in reply["routes"]:
            self.assertEqual(route["checkpoints"][0]["arrive_at"], "2026-12-28T20:20:00Z")

    def test_a_departure_of_now_is_sent_back_exactly(self):
        # Mile 50 is 3,600.4 seconds away. The part of a second in "now" must not add to it.
        self.now = NOW.replace(microsecond=750_000)
        self.tomtom_gives(road(hours=7201 / 3600))
        first = self.plan(departure_local="2026-12-28T11:35").json()
        self.assertEqual(first["routes"][0]["checkpoints"][2]["arrive_at"], "2026-12-28T19:05:30Z")
        self.answers = [routes_response(road(40.4)), routes_response(road(40.8))]
        self.plan_backups(first)

        self.assertEqual(self.departures_sent(), ["2026-12-28T18:05:30Z"] * 3)

    def test_two_new_routes_are_numbered_faster_one_first(self):
        _, response = self.routes_then_backups(
            [road(40, hours=2)], road(40.4, hours=2.6), road(40.8, hours=2.3)
        )

        routes = response.json()["routes"]
        self.assertEqual(
            [(route["id"], route["time_text"]) for route in routes],
            [("route-2", "2.3 h driving"), ("route-3", "2.6 h driving")],
        )

    def test_the_grid_can_become_wider(self):
        # 20 degrees of longitude, or about 1,060 miles.
        first, response = self.routes_then_backups(
            [road(40, hours=20, miles=1060, spacing=2)],
            road(41, hours=21, miles=1060, spacing=2),
            URLError("down"),
        )

        old, new = first["heatmap_grid"], response.json()["heatmap_grid"]
        self.assertEqual((old["spacing_degrees"], old["is_approximate"]), (0.2, False))
        self.assertEqual((new["spacing_degrees"], new["is_approximate"]), (0.4, True))
        # 40.4 is 27.6 miles from the first route, so it is outside the 25 miles.
        self.assertEqual({latitude for _, latitude in new["points"]}, {40, 40.8, 41.2})

    def test_kept_routes_keep_their_texts_unless_there_is_a_new_fastest(self):
        # Exactly 11 h needs no rest. A second more needs 10 hours.
        first, response = self.routes_then_backups(
            [road(40, hours=11), road(40.4, hours=11 + 1 / 3600)],
            road(40.8, hours=12),
            URLError("down"),
        )

        texts = response.json()["extra_time_texts"]
        self.assertEqual(texts.pop("route-3"), "11 hours longer than the fastest")
        self.assertEqual(texts, first["extra_time_texts"])
        self.assertEqual(texts["route-2"], "10 hours longer than the fastest")

    def test_no_new_routes(self):
        why = "Other truck routes were too similar, much longer or left the US."
        backups = {
            "too similar, or through Canada": (road(40), road(41, countries=("USA", "CAN"))),
            "much longer": (road(41, hours=3.1), road(42, hours=9)),
            "no route": (),
        }
        for name, answers in backups.items():
            for kept, note in [
                ([road(40)], f"Only 1 distinct route found. {why}"),
                ([road(40), road(40.4)], f"Only 2 distinct routes found. {why}"),
            ]:
                with self.subTest(name, kept=len(kept)):
                    first, response = self.routes_then_backups(kept, *answers)

                    self.assertEqual(response.status_code, 200)
                    reply = response.json()
                    self.assertEqual(reply["routes"], [])
                    self.assertEqual(reply["route_count_note"], note)
                    self.assertEqual(reply["extra_time_texts"], first["extra_time_texts"])
                    self.assertEqual(reply["heatmap_grid"], first["heatmap_grid"])

    def test_no_route_for_one_backup_is_an_answer_not_a_failure(self):
        _, response = self.routes_then_backups([road(40)], road(40.8), no_route())

        self.assertEqual(
            response.json()["route_count_note"],
            "Only 2 distinct routes found. "
            "Other truck routes were too similar, much longer or left the US.",
        )

    def test_a_failed_backup_is_said_if_there_are_fewer_than_3_routes(self):
        note = "Couldn't look for another route. Showing the {} we found."
        too_similar, new = road(40), road(40.8)
        for kept, answer, new_routes, expected in [
            ([road(40)], too_similar, 0, note.format(1)),
            ([road(40), road(40.4)], too_similar, 0, note.format(2)),
            ([road(40)], new, 1, note.format(2)),
            ([road(40), road(40.4)], new, 1, None),
        ]:
            with self.subTest(kept=len(kept), new_routes=new_routes):
                _, response = self.routes_then_backups(kept, answer, URLError("down"))

                self.assertEqual(response.status_code, 200)
                reply = response.json()
                self.assertEqual(len(reply["routes"]), new_routes)
                self.assertEqual(reply["route_count_note"], expected)

    def test_when_both_backups_fail(self):
        _, response = self.routes_then_backups([road()], URLError("down"), URLError("down"))

        self.assertEqual(response.status_code, 502)
        self.assertEqual(
            response.json(), {"code": "routes_failed", "message": "Couldn't get routes"}
        )
        self.assertEqual(len(self.asked), 2)


class BackupsInputTests(RoutesApiCase):
    line = [[-100, 40], [-98, 40]]

    def send(self, **changes):
        return self.plan_backups({"depart_at": "2026-12-28T20:20:00Z", "routes": []}, **changes)

    def kept(self, number=1, **changes):
        return {"id": f"route-{number}", "driving_seconds": 7200, "line": self.line, **changes}

    def assert_allowed(self, **changes):
        self.answers = [routes_response(road()), routes_response(road())]
        response = self.send(**changes)
        self.assertEqual(response.status_code, 200, response.content)
        self.asked = []

    def test_kept_routes_that_cannot_be_right(self):
        cases = {
            "not a list": "route-1",
            "nothing": None,
            "none": [],
            "3 routes": [self.kept(1), self.kept(2), self.kept(3)],
            "not a route": [5],
            "the same id twice": [self.kept(1), self.kept(1)],
            "starting at 2": [self.kept(2)],
            "an odd id": [self.kept(id="route-9")],
            "a list as the id": [self.kept(id=["route-1"])],
            "no id": [{"driving_seconds": 7200, "line": self.line}],
            "true as the time": [self.kept(driving_seconds=True)],
            "false as the time": [self.kept(driving_seconds=False)],
            "negative time": [self.kept(driving_seconds=-1)],
            "endless time": [self.kept(driving_seconds=1e400)],
            "a year of driving": [self.kept(driving_seconds=31_536_000)],
        }
        for name, kept_routes in cases.items():
            with self.subTest(name):
                self.assert_invalid(self.send(kept_routes=kept_routes), PLAN_AGAIN)

    def test_lines_that_cannot_be_right(self):
        cases = {
            "nothing": None,
            "text": "-100,40",
            "empty": [],
            "one point": [[-100, 40]],
            "a number": [-100, 40],
            "3 numbers": [[-100, 40, 5], [-98, 40, 5]],
            "text for a number": [["west", 40], [-98, 40]],
            "true as a longitude": [[True, 40], [-98, 40]],
            "false as a latitude": [[-100, False], [-98, 40]],
            "endless": [[-100, 1e400], [-98, 40]],
            "latitude first": [[40, -100], [40, -98]],
            "too far north": [[-100, 50.1], [-98, 40]],
            "too far east": [[-100, 40], [-65.9, 40]],
        }
        for name, line in cases.items():
            with self.subTest(name):
                self.assert_invalid(self.send(kept_routes=[self.kept(line=line)]), PLAN_AGAIN)

    def test_the_most_points(self):
        line = [[-100 + index / 10_000, 40] for index in range(20_000)]
        self.assert_allowed(kept_routes=[self.kept(line=line)])
        self.assert_invalid(
            self.send(kept_routes=[self.kept(), self.kept(2, line=[*line, [-98, 40]])]), PLAN_AGAIN
        )

    def test_a_list_that_is_too_long_is_refused_before_its_items_are_checked(self):
        # Checking every item of a 2.5 MB request takes 6 seconds and over 600 MB.
        for name, line in [("points", ["x"] * 20_001), ("numbers", [["x"] * 3, [-98, 40]])]:
            with self.subTest(name), self.assertRaises(ValidationError) as caught:
                LineField().run_validation(line)
            self.assertIn("Too many items", str(caught.exception))

    def test_the_longest_line(self):
        # From latitude 24 to 50 is 1,796 miles, so 5 times is 8,982 and 6 times is 10,778.
        up_and_down = [[-100, 50 if index % 2 else 24] for index in range(7)]
        self.assert_allowed(kept_routes=[self.kept(line=up_and_down[:-1])])
        with patch("trips.views.choose_backups") as choose_backups:
            self.assert_invalid(self.send(kept_routes=[self.kept(line=up_and_down)]), PLAN_AGAIN)
        choose_backups.assert_not_called()

    def test_departures(self):
        # Now is 18:05:30.25.
        for depart_at in ["2026-12-28T16:05:31Z", "2027-01-07T18:05:30Z"]:
            with self.subTest(depart_at=depart_at):
                self.assert_allowed(kept_routes=[self.kept()], depart_at=depart_at)
        for depart_at in [
            "2026-12-28T16:05:30Z",
            "2027-01-07T18:05:31Z",
            "0001-01-01T00:00:00Z",
            "9999-12-31T23:59:59Z",
            "2026-12-28T20:20",
            "2026-12-28",
            None,
            5,
        ]:
            with self.subTest(depart_at=depart_at):
                self.assert_invalid(
                    self.send(kept_routes=[self.kept()], depart_at=depart_at), PLAN_AGAIN
                )

    def test_the_other_values(self):
        for changes in [
            {"origin": None},
            {"destination": {**DESTINATION, "latitude": 1e400}},
            {"origin": {**ORIGIN, "latitude": True}},
            {"destination": {**DESTINATION, "longitude": False}},
            {"interval_miles": 1},
            {"interval_miles": True},
        ]:
            with self.subTest(changes=changes):
                self.assert_invalid(self.send(kept_routes=[self.kept()], **changes), PLAN_AGAIN)


class LimitAndLogTests(RoutesApiCase):
    def assert_nothing_private_logged(self, logs):
        private = [START_NAME, END_NAME, KEY, "Sample", "private detail", "40", "-100", "-98"]
        for record in logs.records:
            self.assertIsNone(record.exc_info)
            # A line number could be one of the made-up numbers.
            message = re.sub(r"\.py:\d+$", ".py", record.getMessage())
            for text in private:
                self.assertNotIn(text, message)

    def crash_everywhere(self):
        """Every place our own code could fail, with something private in the error."""
        self.tomtom_gives(road())
        first = self.plan().json()
        for name, send in [("Routes", self.plan), ("Backups", lambda: self.plan_backups(first))]:
            for target in ["trips.views.route_replies", "trips.views.grid_reply"]:
                yield name, target, send

    def test_routes_and_backups_share_40_a_day(self):
        self.tomtom_gives(road())
        first = self.plan().json()
        self.answers = [routes_response(road()), routes_response(road())]
        self.assertEqual(self.plan_backups(first).status_code, 200)
        # A refused form counts too, as in the place search.
        for _ in range(38):
            self.assertEqual(self.plan(load_lb=-1).status_code, 400)
        self.asked = []

        for response in [self.plan(), self.plan_backups(first)]:
            self.assertEqual(response.status_code, 429)
            self.assertEqual(
                response.json(),
                {
                    "code": "limit_reached",
                    "message": "You've reached today's limit. Try again in about 24 hours.",
                },
            )
        self.assertEqual(self.asked, [])

    def slow(self, name, seconds):
        """Make something the views call take this long on the made-up clock."""
        real = getattr(views, name)

        def work(*values, **options):
            self.clock += seconds
            return real(*values, **options)

        return patch.object(views, name, work)

    def test_one_log_line_with_two_times(self):
        self.clock = 0

        def credit_error():
            self.clock += 0.4  # the wait for the credit, after the routes have come

        credit = Mock(exception=credit_error, result=lambda: CREDIT)
        self.tomtom_gives(road())
        with (
            patch.object(views, "perf_counter", lambda: self.clock),
            patch.object(views, "start", return_value=credit),
            self.slow("fetch_routes", 3),
            self.slow("stays_in_us", 0.5),
            self.slow("route_replies", 1),
            self.assertLogs("trips", level="DEBUG") as logs,
        ):
            first = self.plan().json()
        self.assertEqual(
            [record.getMessage() for record in logs.records],
            ["Routes: 3.4 s waiting for TomTom, 1.5 s calculating"],
        )

        self.answers = [routes_response(road(40.4)), routes_response(road(40.8))]
        with (
            patch.object(views, "perf_counter", lambda: self.clock),
            self.slow("fetch_backup_routes", 2),
            self.slow("choose_backups", 0.7),
            self.assertLogs("trips", level="DEBUG") as logs,
        ):
            self.plan_backups(first)
        self.assertEqual(
            [record.getMessage() for record in logs.records],
            ["Backups: 2.0 s waiting for TomTom, 0.7 s calculating"],
        )

    def test_a_failure_logs_nothing_private(self):
        self.answers = [URLError("private detail")]
        with self.assertLogs(level="DEBUG") as logs:
            self.plan()
        self.assert_nothing_private_logged(logs)

    def test_an_unexpected_error_gives_no_details(self):
        for debug in [False, True]:
            for name, target, send in self.crash_everywhere():
                self.answers = [routes_response(road(41)), routes_response(road(42))]
                with (
                    self.subTest(name, target=target, debug=debug),
                    override_settings(DEBUG=debug),
                    patch(target, side_effect=RuntimeError("private detail")),
                    self.assertLogs(level="DEBUG") as logs,
                ):
                    response = send()

                    self.assertEqual(response.status_code, 500)
                    self.assertEqual(response["Content-Type"], "application/json")
                    self.assertEqual(response.json(), SERVER_ERROR)
                    self.assert_nothing_private_logged(logs)
                    # Our own line, not the one inside the library it called.
                    self.assertRegex(
                        logs.records[0].getMessage(),
                        r"^Unexpected error: RuntimeError at views\.py:\d+$",
                    )
