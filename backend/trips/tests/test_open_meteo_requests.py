import gc
import gzip
import json
import logging
import time
import traceback
import weakref
from datetime import timedelta
from http.client import IncompleteRead
from pathlib import Path
from threading import Event, current_thread
from unittest.mock import Mock, patch
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit

from django.test import SimpleTestCase, override_settings

from trips.clients import open_meteo
from trips.clients.open_meteo import LimitError, OpenMeteoError, Stopwatch, fetch_batch
from trips.services.risk import Readings
from trips.tests.made_up_open_meteo import (
    DAILY,
    HOURLY,
    MINUTELY,
    START_AT,
    START_SECONDS,
    limit_reason,
    made_up_place,
)
from trips.tests.made_up_web import (
    LocalServer,
    MadeUpResponse,
    TricklingServer,
    json_response,
    refusal,
)

WORKER_URL = "https://weather.example/v1/forecast"
DIRECT_URL = "https://api.open-meteo.com/v1/forecast"
SECRET = "made-up-secret-123"
TOMTOM_KEY = "made-up-key-123"
REAL_URLOPEN = open_meteo.urlopen
# A real reply for Denver, then Cheyenne, recorded on 26 December 2026.
RECORDED = json.loads(Path(__file__).with_name("open_meteo_reply.json").read_text())
DENVER = (39.7392, -104.9903)
CHEYENNE = (41.14, -104.8202)
PLACES = [DENVER, CHEYENNE]
PRIVATE_TEXTS = [SECRET, TOMTOM_KEY, "weather.example", "127.0.0.1", "open-meteo.com"]
PRIVATE_TEXTS += ["39.73", "104.99", "41.14", "104.82", "API request limit"]
NAMES = ["wind_gusts_10m", "wind_speed_10m", "rain", "showers", "snowfall"]


@override_settings(WEATHER_URL=WORKER_URL, WORKER_SECRET=SECRET, TOMTOM_API_KEY=TOMTOM_KEY)
class OpenMeteoTestCase(SimpleTestCase):
    def setUp(self):
        patcher = patch("trips.clients.open_meteo.urlopen")
        self.urlopen = patcher.start()
        self.addCleanup(patcher.stop)
        self.reply_with(RECORDED)
        self.count_try = Mock()

    def reply_with(self, reply, **details):
        self.urlopen.side_effect = lambda request, timeout: json_response(reply, **details)

    def reply_with_body(self, body, encoding=None):
        self.urlopen.side_effect = lambda request, timeout: MadeUpResponse(body, encoding)

    def refuse_with(self, body, **details):
        def refuse(request, timeout):
            raise refusal(request, body, **{"status": 429, **details})

        self.urlopen.side_effect = refuse

    def requests(self):
        return [call.args[0] for call in self.urlopen.call_args_list]

    def fetch(self, places=PLACES):
        return fetch_batch(places, self.count_try, Stopwatch())

    def assert_fails(self, places=PLACES, kind=OpenMeteoError, tries=2, requests=None):
        """It fails after this many tries, and neither its error nor the log says anything else."""
        self.urlopen.reset_mock()
        self.count_try.reset_mock()
        with self.assertLogs("trips", logging.DEBUG) as logs:
            try:  # `assertRaises` would take the traceback away
                self.fetch(places)
            except Exception as caught:
                error = caught
            else:
                self.fail("Nothing was raised")
        self.assertIs(type(error), kind)
        self.assertEqual(self.count_try.call_count, tries)
        self.assertEqual(self.urlopen.call_count, tries if requests is None else requests)
        self.assertEqual(len(logs.records), tries)
        self.assert_nothing_private(error, logs)
        return error, "\n".join(logs.output)

    def assert_nothing_private(self, error, logs):
        shown = "".join(traceback.format_exception(error))
        self.assertIn("/clients/open_meteo.py", shown)  # so it really is the full traceback
        # The error behind this one can hold anything, even when a traceback hides it.
        self.assertIsNone(error.__cause__)
        self.assertIsNone(error.__context__)
        for text in [shown, repr(error), *logs.output]:
            for private in PRIVATE_TEXTS:
                self.assertNotIn(private, text)
        for record in logs.records:
            self.assertIsNone(record.exc_info)


class RequestTests(OpenMeteoTestCase):
    def test_the_request_has_the_agreed_settings(self):
        for places, reply in [(PLACES, RECORDED), ([DENVER], RECORDED[0])]:
            with self.subTest(places=len(places)):
                self.urlopen.reset_mock()
                self.reply_with(reply)
                self.fetch(places)
                (request,) = self.requests()
                address = urlsplit(request.full_url)
                self.assertEqual(address._replace(query="").geturl(), WORKER_URL)
                self.assertEqual(
                    parse_qs(address.query),
                    {
                        "latitude": [",".join(f"{latitude:.6f}" for latitude, _ in places)],
                        "longitude": [",".join(f"{longitude:.6f}" for _, longitude in places)],
                        "hourly": [",".join(NAMES)],
                        "forecast_days": ["16"],
                        "wind_speed_unit": ["mph"],
                        "precipitation_unit": ["inch"],
                        "timeformat": ["unixtime"],
                    },
                )
                self.assertEqual(request.get_method(), "GET")
                self.assertEqual(request.get_header("Accept-encoding"), "gzip")
                self.assertEqual(self.urlopen.call_args.kwargs["timeout"], 20)

    def test_the_secret_goes_to_the_worker_and_never_to_open_meteo(self):
        addresses = {
            WORKER_URL: SECRET,
            "https://api.open-meteo.com.weather.example/v1/forecast": SECRET,
            "https://weather.example/api.open-meteo.com": SECRET,
            "https://weather.example/v1/forecast?from=api.open-meteo.com": SECRET,
            DIRECT_URL: None,
            "https://API.Open-Meteo.com/v1/forecast": None,
            "https://api.open-meteo.com:443/v1/forecast": None,
            "https://weather.example@api.open-meteo.com/v1/forecast": None,
        }
        for address, secret in addresses.items():
            with self.subTest(address), override_settings(WEATHER_URL=address):
                self.urlopen.reset_mock()
                self.fetch()
                (request,) = self.requests()
                self.assertTrue(request.full_url.startswith(address))
                self.assertEqual(request.get_header("X-worker-secret"), secret)
                # Cloudflare refuses Python's own name before the Worker sees the request.
                self.assertEqual(
                    request.get_header("User-agent"), "weather-client" if secret else None
                )
                self.assertNotIn(SECRET, request.full_url)
                self.assertNotIn(TOMTOM_KEY, f"{request.full_url} {request.header_items()}")

    def test_a_failing_address_never_falls_back_to_the_other(self):
        for address in [WORKER_URL, DIRECT_URL]:
            with self.subTest(address), override_settings(WEATHER_URL=address):
                self.refuse_with(b"Not allowed", status=403)
                self.assert_fails()
                for request in self.requests():
                    self.assertTrue(request.full_url.startswith(address + "?"))

    def test_a_redirect_is_refused_not_followed(self):
        self.urlopen.side_effect = REAL_URLOPEN
        for status in [301, 302, 303, 307, 308]:
            with self.subTest(status=status):
                elsewhere = LocalServer(self, 200, {}, json.dumps(RECORDED).encode())
                first = LocalServer(self, status, {"Location": elsewhere.url})
                with override_settings(WEATHER_URL=first.url):
                    self.assert_fails()
                self.assertEqual((len(first.requests), len(elsewhere.requests)), (2, 0))


class ReadForecastsTests(OpenMeteoTestCase):
    def test_a_real_reply_is_read_in_the_order_asked(self):
        forecasts = self.fetch()
        self.assertEqual(len(forecasts), 2)
        for forecast, sent in zip(forecasts, RECORDED, strict=True):
            hourly = sent["hourly"]
            self.assertEqual(forecast.start_at, START_AT)
            self.assertEqual(len(forecast.gust_mph), 384)
            for hour in range(384):
                self.assertEqual(
                    forecast.readings_at(START_AT + timedelta(hours=hour)),
                    Readings(
                        hourly["wind_gusts_10m"][hour],
                        hourly["wind_speed_10m"][hour],
                        round(hourly["rain"][hour] + hourly["showers"][hour], 3),
                        hourly["snowfall"][hour],
                    ),
                )

    def test_one_place_comes_back_as_an_object(self):
        self.reply_with(RECORDED[0])
        (forecast,) = self.fetch([DENVER])
        self.assertEqual(
            forecast.readings_at(START_AT).gust_mph, RECORDED[0]["hourly"]["wind_gusts_10m"][0]
        )

    def test_a_hundred_places_stay_in_order(self):
        self.reply_with([made_up_place(first_gust=number) for number in range(100)])
        forecasts = self.fetch([(30 + number / 10, -100) for number in range(100)])
        self.assertEqual([forecast.gust_mph[0] for forecast in forecasts], list(range(100)))

    def test_each_reading_goes_to_its_own_field(self):
        self.reply_with(made_up_place())
        (forecast,) = self.fetch([DENVER])
        self.assertEqual(list(forecast.gust_mph), [10, 11, 12])
        self.assertEqual(list(forecast.wind_mph), [5] * 3)
        self.assertEqual(list(forecast.rain_in), [0.25] * 3)
        self.assertEqual(list(forecast.showers_in), [0.5] * 3)
        self.assertEqual(list(forecast.snow_in), [0.75] * 3)

    def test_a_gzipped_reply_is_read(self):
        self.reply_with(RECORDED, zipped=True)
        self.assertEqual(len(self.fetch()), 2)

    def test_a_gap_is_a_missing_reading_not_a_failure(self):
        self.reply_with(made_up_place(wind_gusts_10m=[10, None, 12], snowfall=[None, 1, 2]))
        (forecast,) = self.fetch([DENVER])
        hours = [forecast.readings_at(START_AT + timedelta(hours=hour)) for hour in range(3)]
        self.assertEqual([hour.gust_mph for hour in hours], [10, None, 12])
        self.assertEqual([hour.snow_in for hour in hours], [None, 1, 2])
        self.assertEqual([hour.rain_in for hour in hours], [0.75] * 3)
        self.count_try.assert_called_once_with()

    def test_a_reading_that_is_left_out_is_a_gap_for_every_hour(self):
        left_out = made_up_place(snowfall=None)
        sent_as_null = made_up_place()
        sent_as_null["hourly"]["snowfall"] = None
        for reply in [left_out, sent_as_null]:
            with self.subTest(reply=reply):
                self.reply_with(reply)
                (forecast,) = self.fetch([DENVER])
                for hour in range(3):
                    readings = forecast.readings_at(START_AT + timedelta(hours=hour))
                    self.assertEqual(readings, Readings(10 + hour, 5, 0.75, None))

    def test_with_every_reading_left_out_every_hour_is_a_gap(self):
        self.reply_with(made_up_place(**dict.fromkeys(NAMES)))
        (forecast,) = self.fetch([DENVER])
        self.assertEqual(len(forecast.gust_mph), 3)
        self.assertEqual(forecast.readings_at(START_AT), Readings(None, None, None, None))


class FailureTests(OpenMeteoTestCase):
    def test_a_failure_then_a_good_reply_gives_the_forecasts(self):
        for failure in [TimeoutError("timed out"), URLError("no"), MadeUpResponse(b"<html>")]:
            with self.subTest(failure=failure):
                self.count_try.reset_mock()
                self.urlopen.side_effect = [failure, json_response(RECORDED)]
                with self.assertLogs("trips", logging.DEBUG) as logs:
                    self.assertEqual(len(self.fetch()), 2)
                self.assertEqual(len(logs.records), 1)
                self.assertEqual(self.count_try.call_count, 2)

    def test_connection_trouble_is_tried_twice(self):
        troubles = {
            "cannot connect": lambda request: URLError(f"could not open {request.full_url}"),
            "timed out": lambda request: TimeoutError(request.full_url),
            "cut off": lambda request: IncompleteRead(request.full_url.encode()),
            "bad header": lambda request: ValueError(f"Invalid header value {SECRET}"),
        }
        for name, trouble in troubles.items():
            with self.subTest(name):

                def raise_it(request, timeout, trouble=trouble):
                    raise trouble(request)

                self.urlopen.side_effect = raise_it
                self.assert_fails()

    def test_an_error_status_is_tried_twice(self):
        for status in [400, 403, 404, 500, 502, 503]:
            with self.subTest(status=status):
                self.refuse_with(limit_reason(HOURLY), status=status)  # only 429 is a refusal
                _, logged = self.assert_fails()
                self.assertIn("HTTPError", logged)

    def test_an_unusable_address_or_secret_fails_without_saying_what_it_was(self):
        self.urlopen.side_effect = REAL_URLOPEN
        for address in ["", "weather.example/v1/forecast", "https://[weather.example"]:
            with self.subTest(address), override_settings(WEATHER_URL=address):
                self.assert_fails(requests=0)
        server = LocalServer(self, 200, {})
        with override_settings(WEATHER_URL=server.url, WORKER_SECRET=f"{SECRET}\nmore"):
            self.assert_fails()
        self.assertEqual(server.requests, [])

    def test_a_reply_that_is_not_json_is_tried_twice(self):
        whole = json.dumps(RECORDED).encode()
        for body in [b"", b"<html>busy</html>", b"\xff\xfe\x00", whole[:-9], b"[" * 200_000]:
            with self.subTest(body=body[:20]):
                self.reply_with_body(body)
                self.assert_fails()

    def test_bad_gzip_is_tried_twice(self):
        zipped = gzip.compress(json.dumps(RECORDED).encode())
        for body in [b"not gzip", zipped[:-6], zipped[:10] + b"\xff" * 20]:
            with self.subTest(body=body[:20]):
                self.reply_with_body(body, "gzip")
                self.assert_fails()

    def test_the_wrong_number_of_places_is_tried_twice(self):
        denver, cheyenne = RECORDED
        for reply in [[], [denver], denver, [denver, cheyenne, denver]]:
            with self.subTest(places=len(reply)):
                self.reply_with(reply)
                self.assert_fails()
        for reply in [[], RECORDED]:
            with self.subTest(places=len(reply), asked=1):
                self.reply_with(reply)
                self.assert_fails([DENVER])

    def test_one_unusable_place_fails_the_whole_reply(self):
        hour = 3600
        first, second, third = (START_SECONDS + hour * number for number in range(3))
        bad = [None, 7, "text", [], {}, {"error": True, "reason": HOURLY}]
        bad += [{"hourly": value} for value in [None, [], "text", {}]]
        bad += [
            made_up_place(time=times)
            for times in [
                None,
                [],
                "text",
                [first, second],
                [first, second, third, third + hour],
                [first, third, third + hour],  # an hour is missing
                [first, first, second],
                [third, second, first],
                [first, None, third],
                ["2026-12-26T00:00", "2026-12-26T01:00", "2026-12-26T02:00"],
                [10**30, 10**30 + hour, 10**30 + 2 * hour],
            ]
        ]
        nan, infinity = float("nan"), float("inf")
        for name in NAMES:
            bad += [
                made_up_place(**{name: values})
                for values in [
                    [],
                    [1, 2],
                    [1, 2, 3, 4],
                    7,
                    "123",
                    {"1": 1, "2": 2, "3": 3},
                    [1, "2", 3],
                    [1, [2], 3],
                    [1, True, 3],
                    [1, nan, 3],
                    [1, infinity, 3],
                    [infinity, -infinity, 3],
                    [1, 1e300, 3],
                    [None, -1e300, 3],
                    [1, 10**400, 3],
                ]
            ]
        # All five agree with each other, but not with the times.
        bad += [made_up_place(**{name: [1, 2] for name in NAMES})]
        for place in bad:
            with self.subTest(place=place):
                self.reply_with([made_up_place(), place])
                self.assert_fails()

    def test_a_number_too_big_for_json_to_read_fails(self):
        body = json.dumps(made_up_place()).replace("0.25", "1e999", 1).encode()
        self.reply_with_body(body)
        self.assert_fails([DENVER])

    def test_a_thread_that_cannot_start_fails(self):
        thread = Mock(start=Mock(side_effect=RuntimeError("can't start new thread")))
        with patch("trips.clients.time_limit.Thread", return_value=thread):
            _, logged = self.assert_fails(requests=0)
        self.assertIn("RuntimeError", logged)

    def test_a_handled_failure_lets_go_of_the_reply_at_once(self):
        self.addCleanup(gc.enable)
        gc.disable()
        for body, tries in [(b"busy", 2), (limit_reason(HOURLY), 1)]:
            with self.subTest(body=body):
                refusals, threads = [], []

                def refuse(request, timeout, body=body, refusals=refusals, threads=threads):
                    error = refusal(request, body, status=429)
                    refusals.append(weakref.ref(error))
                    threads.append(current_thread())
                    try:
                        raise error
                    finally:
                        del error  # or this function would hold it

                self.urlopen.side_effect = refuse
                with self.assertLogs("trips", logging.DEBUG):
                    try:
                        self.fetch()
                    except OpenMeteoError:
                        pass
                for thread in threads:
                    thread.join(10)
                self.assertEqual([held() for held in refusals], [None] * tries)


class RefusalTests(OpenMeteoTestCase):
    def test_each_refusal_is_tried_once_and_has_its_period(self):
        periods = {
            HOURLY: "hour",
            DAILY: "day",
            MINUTELY: "minute",
            "Too many concurrent requests": "minute",
            "": "minute",
        }
        for reason, period in periods.items():
            for encoding in [None, "gzip"]:
                with self.subTest(reason=reason, encoding=encoding):
                    body = limit_reason(reason)
                    self.refuse_with(gzip.compress(body) if encoding else body, encoding=encoding)
                    error, logged = self.assert_fails(kind=LimitError, tries=1)
                    self.assertEqual(error.period, period)
                    self.assertIn(period, logged)

    def test_a_429_without_a_reason_is_a_failure(self):
        bodies = [b"", b"<html>error code: 1027</html>", b"\xff\xfe\x00", b"[" * 200_000]
        bodies += [limit_reason(reason) for reason in [None, 7, [HOURLY], {"Hourly": 1}]]
        bodies += [
            json.dumps(reply).encode()
            for reply in [None, 7, HOURLY, [], [HOURLY], {}, {"error": 1}]
        ]
        for body in bodies:
            with self.subTest(body=body[:40]):
                self.refuse_with(body)
                self.assert_fails()
        self.refuse_with(limit_reason(HOURLY), encoding="gzip")  # it isn't really zipped
        self.assert_fails()

    def test_only_the_start_of_a_huge_429_is_read(self):
        huge = limit_reason(HOURLY + "!" * 5_000_000)
        reads = []

        def refuse(request, timeout):
            error = refusal(request, huge, status=429)
            error.read = Mock(wraps=error.read)
            reads.append(error.read)
            raise error

        self.urlopen.side_effect = refuse
        self.assert_fails()  # its JSON is cut off, so there is no reason to read
        for read in reads:
            read.assert_called_once_with(10_000)

    def test_a_refusal_after_a_failure_stops_there(self):
        def refuse(request):
            raise refusal(request, limit_reason(DAILY), status=429)

        answers = iter([URLError("no"), refuse])

        def answer(request, timeout):
            step = next(answers)
            if isinstance(step, Exception):
                raise step
            return step(request)

        self.urlopen.side_effect = answer
        error, _ = self.assert_fails(kind=LimitError)
        self.assertEqual(error.period, "day")


class CountTryTests(OpenMeteoTestCase):
    def test_each_try_is_counted_before_it_is_sent(self):
        steps = []
        self.count_try.side_effect = lambda: steps.append("count")

        def fail(request, timeout):
            steps.append("send")
            raise URLError("no")

        self.urlopen.side_effect = fail
        with self.assertLogs("trips", logging.DEBUG), self.assertRaises(OpenMeteoError):
            self.fetch()
        self.assertEqual(steps, ["count", "send"] * 2)

    def test_a_good_reply_is_counted_once(self):
        self.fetch()
        self.count_try.assert_called_once_with()

    def test_what_counting_raises_is_passed_on_and_nothing_more_is_sent(self):
        class NoRoomError(Exception):
            pass

        self.urlopen.side_effect = URLError("no")
        for no_room in [
            NoRoomError("full"),
            OpenMeteoError("full"),
            LimitError("day"),
            TimeoutError(),
        ]:
            for sent, counts in [(0, [no_room]), (1, [None, no_room])]:
                with self.subTest(no_room=no_room, sent=sent):
                    self.urlopen.reset_mock()
                    self.count_try.side_effect = counts
                    with patch.object(open_meteo.logger, "warning") as log:
                        with self.assertRaises(type(no_room)) as caught:
                            self.fetch()
                    self.assertIs(caught.exception, no_room)
                    self.assertIsNone(no_room.__context__)
                    self.assertEqual(self.urlopen.call_count, sent)
                    self.assertEqual(log.call_count, sent)


@patch("trips.clients.open_meteo.TRY_SECONDS", 0.2)
class TimeLimitTests(OpenMeteoTestCase):
    def assert_stopped_twice(self):
        started = time.monotonic()
        _, logged = self.assert_fails()
        took = time.monotonic() - started
        self.assertGreaterEqual(took, 0.39)
        self.assertLess(took, 0.6)
        return logged

    def test_a_service_that_sends_a_byte_now_and_then_is_stopped_and_tried_once_more(self):
        self.urlopen.side_effect = REAL_URLOPEN
        for status in [200, 429]:  # a 429's text is read too, to look for its reason
            with self.subTest(status=status):
                server = TricklingServer(self, status)
                with override_settings(WEATHER_URL=server.url):
                    self.assertEqual(self.assert_stopped_twice().count("TimeoutError"), 2)
                server.stop.set()

    def test_a_silent_service_is_stopped_and_tried_once_more_and_its_late_answers_ignored(self):
        release, threads = Event(), []
        self.addCleanup(release.set)

        def answer_late(request, timeout):
            threads.append(current_thread())
            release.wait(10)
            raise refusal(request, limit_reason(HOURLY), status=429)

        self.urlopen.side_effect = answer_late
        self.assertEqual(self.assert_stopped_twice().count("TimeoutError"), 2)
        self.assertEqual(self.urlopen.call_args.kwargs["timeout"], 0.2)
        with patch("threading.excepthook") as print_error, self.assertNoLogs("trips"):
            release.set()
            for thread in threads:
                thread.join(10)
        self.assertFalse(any(thread.is_alive() for thread in threads))
        print_error.assert_not_called()

    def test_a_stuck_try_then_a_good_reply_gives_the_forecasts(self):
        release = Event()
        self.addCleanup(release.set)

        def stuck_once(request, timeout):
            if self.urlopen.call_count == 1:
                release.wait(10)
            return json_response(RECORDED)

        self.urlopen.side_effect = stuck_once
        with self.assertLogs("trips", logging.DEBUG) as logs:
            self.assertEqual(len(self.fetch()), 2)
        self.assertEqual(len(logs.records), 1)
        self.assertEqual(self.count_try.call_count, 2)


class LimitTests(SimpleTestCase):
    def test_a_try_has_20_seconds(self):
        self.assertEqual(open_meteo.TRY_SECONDS, 20)

    def test_a_limit_error_is_also_an_open_meteo_error(self):
        self.assertTrue(issubclass(LimitError, OpenMeteoError))
