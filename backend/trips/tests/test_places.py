import gzip
import json
import logging
import traceback
from http.client import IncompleteRead
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, unquote, urlsplit

from django.test import SimpleTestCase, override_settings

from trips.clients.tomtom import Place, TomTomError, pick_places, search_places
from trips.services.routes import distance_miles
from trips.tests.made_up_tomtom import ONE_MILE, MadeUpResponse, place_result, search_response

KEY = "made-up-key-123"
PRIVATE_SEARCH = "secretplace"

LOWER_48_AND_DC = """
    AL AZ AR CA CO CT DE DC FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT
    NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY
""".split()


def labels(places):
    return [place.label for place in places]


class DistanceTests(SimpleTestCase):
    def test_one_degree_of_latitude_is_about_69_miles(self):
        self.assertAlmostEqual(distance_miles((40, -100), (41, -100)), 69.09, places=1)

    def test_longitude_shrinks_away_from_the_equator(self):
        self.assertAlmostEqual(distance_miles((60, -100), (60, -99)), 34.55, places=1)


class PickPlacesTests(SimpleTestCase):
    def test_a_place_keeps_its_text_position_and_state(self):
        result = place_result("Sample Town, TX", 31.5, -97.25, "TX")
        self.assertEqual(pick_places([result]), [Place("Sample Town, TX", 31.5, -97.25, "TX")])

    def test_whole_states_counties_and_countries_are_left_out(self):
        results = [
            place_result(entity_type, entity_type=entity_type)
            for entity_type in [
                "Country",
                "CountrySubdivision",
                "CountrySecondarySubdivision",
                "CountryTertiarySubdivision",
            ]
        ]
        self.assertEqual(pick_places(results), [])

    def test_a_result_with_no_entity_type_is_kept(self):
        result = place_result("1 Sample Road, Sample Town, TX")
        del result["entityType"]
        self.assertEqual(len(pick_places([result])), 1)

    def test_every_lower_48_state_and_dc_is_allowed(self):
        self.assertEqual(len(LOWER_48_AND_DC), 49)
        for state in LOWER_48_AND_DC:
            with self.subTest(state=state):
                places = pick_places([place_result("Sample Town", state=state)])
                self.assertEqual([place.state_code for place in places], [state])

    def test_alaska_hawaii_puerto_rico_and_no_state_are_not_allowed(self):
        for state in ["AK", "HI", "PR", None]:
            with self.subTest(state=state):
                self.assertEqual(pick_places([place_result("Sample Town", state=state)]), [])

    def test_the_state_code_field_comes_first(self):
        result = place_result("Sample Town", state="Texas")
        result["address"]["countrySubdivisionCode"] = "TX"
        self.assertEqual([place.state_code for place in pick_places([result])], ["TX"])

    def test_left_out_and_repeated_results_still_leave_five(self):
        not_allowed = [place_result("Texas", entity_type="CountrySubdivision")] * 2
        not_allowed += [place_result("Far Town, AK", state="AK")] * 2
        repeats = [place_result("Town 1, TX")] * 5  # the first one of these counts
        good = [place_result(f"Town {number}, TX") for number in range(2, 13)]
        results = not_allowed + repeats + good
        self.assertEqual(len(results), 20)
        self.assertEqual(labels(pick_places(results)), [f"Town {n}, TX" for n in range(1, 6)])

    def test_the_same_text_close_together_shows_once(self):
        first = place_result("Dallas, TX", 32.0, -96.8, county="Dallas")
        second = place_result("Dallas, TX", 32.0 + ONE_MILE, -96.8, county="Collin")
        self.assertEqual(pick_places([first, second]), [Place("Dallas, TX", 32.0, -96.8, "TX")])

    def test_the_same_text_far_apart_shows_both_with_their_county(self):
        first = place_result("Dallas, TX", 32.0, -96.8, county="Dallas")
        second = place_result("Dallas, TX", 32.0 + 200 * ONE_MILE, -96.8, county="Sample")
        self.assertEqual(
            labels(pick_places([first, second])),
            ["Dallas, TX (Dallas County)", "Dallas, TX (Sample County)"],
        )

    def test_the_limit_for_the_same_place_is_five_miles(self):
        for miles, shown in [(4.9, 1), (5.1, 2)]:
            with self.subTest(miles=miles):
                results = [
                    place_result("Sample, TX", 32.0),
                    place_result("Sample, TX", 32.0 + miles * ONE_MILE),
                ]
                self.assertEqual(len(pick_places(results)), shown)

    def test_a_repeat_is_checked_against_every_kept_place_with_that_text(self):
        first = place_result("Sample, TX", 32.0, county="North")
        far = place_result("Sample, TX", 34.0, county="South")
        near_first = place_result("Sample, TX", 32.0 + ONE_MILE, county="Other")
        self.assertEqual(
            labels(pick_places([first, far, near_first])),
            ["Sample, TX (North County)", "Sample, TX (South County)"],
        )

    def test_louisiana_says_parish(self):
        results = [
            place_result("Sample, LA", 30.0, state="LA", county="North"),
            place_result("Sample, LA", 32.0, state="LA", county="South"),
        ]
        self.assertEqual(
            labels(pick_places(results)),
            ["Sample, LA (North Parish)", "Sample, LA (South Parish)"],
        )

    def test_with_no_county_the_text_stays_as_it_is(self):
        results = [
            place_result("Sample, TX", 30.0, county=None),
            place_result("Sample, TX", 32.0, county="South"),
        ]
        self.assertEqual(labels(pick_places(results)), ["Sample, TX", "Sample, TX (South County)"])


def bad_results():
    """One result for each way a result can be unusable."""
    good = place_result("Bad Town, TX")

    def with_part(name, value):
        return {**good, name: value}

    def with_address(**address):
        return with_part("address", {"countrySubdivision": "TX", **address})

    def at(latitude, longitude):
        return with_part("position", {"lat": latitude, "lon": longitude})

    bad = [None, "Bad Town", [], {}, with_part("entityType", [])]
    bad += [with_part("address", value) for value in [None, "Bad Town"]]
    bad += [{name: value for name, value in good.items() if name != "address"}]
    bad += [with_address()]
    bad += [with_address(freeformAddress=text) for text in [None, 7, "", "  "]]
    bad += [with_part("position", value) for value in [None, "north", {}, {"lat": 40}]]
    for wrong in [None, "40", True, float("nan"), float("inf"), 10**400]:
        bad += [at(wrong, -100), at(40, wrong)]
    bad += [at(90.1, -100), at(-90.1, -100), at(40, 180.1), at(40, -180.1)]
    return bad


@override_settings(TOMTOM_API_KEY=KEY)
class SearchPlacesTests(SimpleTestCase):
    def setUp(self):
        patcher = patch("trips.clients.tomtom.urlopen")
        self.urlopen = patcher.start()
        self.addCleanup(patcher.stop)
        self.urlopen.return_value = search_response([place_result("Sample Town, TX")])

    def sent_request(self):
        self.assertEqual(self.urlopen.call_count, 1)
        return self.urlopen.call_args.args[0]

    def test_the_request_has_the_agreed_settings(self):
        search_places("dallas")
        request = self.sent_request()
        address = urlsplit(request.full_url)
        self.assertEqual(address.scheme, "https")
        self.assertEqual(address.netloc, "api.tomtom.com")
        self.assertEqual(address.path, "/search/2/search/dallas.json")
        self.assertEqual(
            parse_qs(address.query),
            {
                "countrySet": ["US"],
                "limit": ["20"],
                "typeahead": ["true"],
                "idxSet": ["Geo,PAD,Addr,Str,XStr"],
                "key": [KEY],
            },
        )
        self.assertEqual(request.get_header("Accept-encoding"), "gzip")
        self.assertEqual(self.urlopen.call_args.kwargs["timeout"], 10)

    def test_the_typed_text_stays_inside_the_path(self):
        text = "1/2 Main St? #4 100% Cañon & key=x"
        search_places(text)
        address = urlsplit(self.sent_request().full_url)
        quoted = address.path.removeprefix("/search/2/search/").removesuffix(".json")
        self.assertNotIn("/", quoted)
        self.assertEqual(unquote(quoted), text)
        self.assertEqual(parse_qs(address.query)["key"], [KEY])
        self.assertEqual(address.fragment, "")

    def test_plain_and_gzipped_replies_are_both_read(self):
        for zipped in [False, True]:
            with self.subTest(zipped=zipped):
                results = [place_result("Sample Town, TX")]
                self.urlopen.return_value = search_response(results, zipped)
                self.assertEqual(labels(search_places("sample")), ["Sample Town, TX"])

    def test_a_bad_result_is_skipped_and_the_good_one_kept(self):
        good = place_result("Sample Town, TX")
        for bad in bad_results():
            with self.subTest(bad=bad):
                self.urlopen.return_value = search_response([bad, good])
                with self.assertNoLogs("trips", logging.DEBUG):
                    self.assertEqual(labels(search_places("sample")), ["Sample Town, TX"])

    def test_the_furthest_coordinates_are_still_usable(self):
        results = [place_result("South", -90, -180), place_result("North", 90, 180)]
        self.urlopen.return_value = search_response(results)
        self.assertEqual(labels(search_places("sample")), ["South", "North"])

    def test_results_that_are_all_bad_fail(self):
        self.assert_fails_once_without_leaking(return_value=search_response(bad_results()))

    def test_no_results_give_an_empty_list(self):
        self.urlopen.return_value = search_response([])
        self.assertEqual(search_places("sample"), [])

    def test_bad_and_not_allowed_results_give_an_empty_list(self):
        results = [None, place_result("Far Town, AK", state="AK")]
        self.urlopen.return_value = search_response(results)
        self.assertEqual(search_places("sample"), [])

    def assert_fails_once_without_leaking(self, **fake):
        self.urlopen.reset_mock()
        self.urlopen.configure_mock(**{"side_effect": None, **fake})
        shown = ""
        with self.assertLogs("trips", logging.DEBUG) as logs:
            try:  # `assertRaises` would take the traceback away
                search_places(PRIVATE_SEARCH)
            except TomTomError as error:
                shown = "".join(traceback.format_exception(error))
        self.assertEqual(self.urlopen.call_count, 1)
        self.assertIn("/clients/tomtom.py", shown)  # so it failed, and this is all of it
        # A second one would be the error behind this one, which can hold anything.
        self.assertEqual(shown.count("Traceback"), 1, shown)
        logged = "\n".join(logs.output)
        for text in [shown, logged]:
            for private in [KEY, "key=", PRIVATE_SEARCH, "api.tomtom.com"]:
                self.assertNotIn(private, text)
        self.assertEqual(len(logs.records), 1)
        self.assertIsNone(logs.records[0].exc_info)
        return logged

    def test_a_time_out_fails(self):
        logged = self.assert_fails_once_without_leaking(side_effect=TimeoutError("timed out"))
        self.assertIn("TimeoutError", logged)

    def test_a_refusal_fails(self):
        def refuse(request, timeout):
            raise HTTPError(request.full_url, 403, f"No: {request.full_url}", {}, None)

        logged = self.assert_fails_once_without_leaking(side_effect=refuse)
        self.assertIn("HTTPError", logged)

    def test_a_connection_error_fails(self):
        def cannot_connect(request, timeout):
            raise URLError(f"could not open {request.full_url}")

        self.assert_fails_once_without_leaking(side_effect=cannot_connect)

    def test_a_cut_off_reply_fails(self):
        response = MadeUpResponse(b"")
        with patch.object(response, "read", side_effect=IncompleteRead(b"")):
            self.assert_fails_once_without_leaking(return_value=response)

    def test_bad_gzip_fails(self):
        zipped = gzip.compress(b'{"results": []}')
        for body in [b"not gzip", zipped[:-6], zipped[:10] + b"\xff" * 20]:
            with self.subTest(body=body):
                response = MadeUpResponse(body, "gzip")
                self.assert_fails_once_without_leaking(return_value=response)

    def test_a_reply_that_is_not_json_or_has_the_wrong_shape_fails(self):
        def with_part(name, value):
            return {"results": [{**place_result("Sample Town, TX"), name: value}]}

        bodies = [b"<html>busy</html>", b"\xff\xfe\x00"]
        shapes = [
            [],
            None,
            {},
            {"results": None},
            {"results": {}},
            {"results": "none"},
            {"results": [None]},
            with_part("address", None),
            with_part("address", "Sample Town"),
            with_part("address", {"countrySubdivision": "TX"}),
            with_part("address", {"countrySubdivision": "TX", "freeformAddress": 7}),
            with_part("position", None),
            with_part("position", {"lat": 40}),
            with_part("position", {"lat": "north", "lon": -100}),
        ]
        bodies += [json.dumps(shape).encode() for shape in shapes]
        for body in bodies:
            with self.subTest(body=body):
                self.assert_fails_once_without_leaking(return_value=MadeUpResponse(body))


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


@override_settings(TOMTOM_API_KEY=KEY)
class RedirectTests(SimpleTestCase):
    def test_a_redirect_is_refused_not_followed(self):
        body = search_response([place_result("Sample Town, TX")]).read()
        for status in [301, 302, 303, 307, 308]:
            with self.subTest(status=status):
                elsewhere = LocalServer(self, 200, {}, body)
                first = LocalServer(self, status, {"Location": f"{elsewhere.url}/?key={KEY}"})
                with patch("trips.clients.tomtom.BASE_URL", first.url):
                    with self.assertLogs("trips", logging.DEBUG) as logs:
                        with self.assertRaises(TomTomError):
                            search_places("sample")
                self.assertEqual((len(first.requests), len(elsewhere.requests)), (1, 0))
                self.assertNotIn(KEY, "\n".join(logs.output))
