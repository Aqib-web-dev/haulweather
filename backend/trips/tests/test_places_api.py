import logging
from unittest.mock import patch
from urllib.error import URLError

from django.test import override_settings
from rest_framework.test import APISimpleTestCase

from trips.tests.clear_caches import ClearCachesMixin
from trips.tests.made_up_tomtom import place_result, search_response

KEY = "made-up-key-123"
ADDRESS = "203.0.113.7"
TEXT = "Sample Town"

TOO_SHORT = "Type at least 3 letters"
TOO_LONG = "Type 200 letters or fewer"


@override_settings(TOMTOM_API_KEY=KEY)
class PlacesApiTests(ClearCachesMixin, APISimpleTestCase):
    def setUp(self):
        super().setUp()
        patcher = patch("trips.clients.tomtom.urlopen")
        self.urlopen = patcher.start()
        self.addCleanup(patcher.stop)
        self.urlopen.return_value = search_response(
            [place_result("Sample Town, TX", 31.5, -97.25, "TX")]
        )

    def search(self, text=TEXT):
        parameters = {} if text is None else {"text": text}
        return self.client.get("/api/places", parameters, REMOTE_ADDR=ADDRESS)

    def assert_nothing_private_logged(self, logs):
        for record in logs.records:
            self.assertIsNone(record.exc_info)
            for private in [TEXT, "Sample+Town", "Sample%20Town", KEY, ADDRESS, "private detail"]:
                self.assertNotIn(private, record.getMessage())

    def test_a_good_search_gives_the_places(self):
        response = self.search()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "places": [
                    {
                        "label": "Sample Town, TX",
                        "latitude": 31.5,
                        "longitude": -97.25,
                        "state_code": "TX",
                    }
                ]
            },
        )

    def test_a_failed_search_gives_places_failed(self):
        self.urlopen.side_effect = URLError("private detail")

        with self.assertLogs(level="DEBUG") as logs:
            response = self.search()

        self.assertEqual(response.status_code, 502)
        self.assertEqual(
            response.json(), {"code": "places_failed", "message": "Can't search places right now"}
        )
        self.assert_nothing_private_logged(logs)

    def test_text_of_3_to_200_letters_is_searched(self):
        for text in ["abc", "a" * 200]:
            with self.subTest(length=len(text)):
                self.urlopen.return_value = search_response([])
                self.assertEqual(self.search(text).status_code, 200)

    def test_missing_blank_short_and_long_text_say_how_to_fix_it(self):
        cases = [
            (None, TOO_SHORT),
            ("", TOO_SHORT),
            ("     ", TOO_SHORT),
            ("ab", TOO_SHORT),
            ("  ab  ", TOO_SHORT),
            ("a" * 201, TOO_LONG),
        ]
        for text, message in cases:
            with self.subTest(text=text):
                response = self.search(text)

                self.assertEqual(response.status_code, 400)
                self.assertEqual(
                    response.json(), {"code": "invalid", "message": message, "field": "text"}
                )
        self.urlopen.assert_not_called()

    def test_an_unexpected_error_gives_no_details(self):
        for debug in [False, True]:
            with (
                self.subTest(debug=debug),
                override_settings(DEBUG=debug),
                patch("trips.views.search_places", side_effect=RuntimeError("private detail")),
                self.assertLogs(level="DEBUG") as logs,
            ):
                response = self.search()

                self.assertEqual(response.status_code, 500)
                self.assertEqual(response["Content-Type"], "application/json")
                self.assertEqual(
                    response.json(),
                    {"code": "server_error", "message": "Something went wrong on our side"},
                )
                self.assertRegex(
                    logs.records[0].getMessage(),
                    r"^Unexpected error: RuntimeError at views\.py:\d+$",
                )
                self.assert_nothing_private_logged(logs)

    def test_other_request_errors_keep_their_status(self):
        with self.assertLogs(level="DEBUG"):
            response = self.client.post("/api/places")

        self.assertEqual(response.status_code, 405)

    def test_the_development_server_does_not_log_addresses(self):
        # runserver's request lines hold the query string, so the place text.
        logger = logging.getLogger("django.server")

        self.assertFalse(logger.propagate)
        self.assertEqual([type(handler) for handler in logger.handlers], [logging.NullHandler])
