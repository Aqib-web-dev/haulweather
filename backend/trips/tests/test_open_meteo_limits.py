from datetime import timedelta
from threading import Event, Lock, Thread, get_ident
from unittest.mock import patch
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request

from django.core.cache import caches
from django.test import SimpleTestCase, override_settings

from trips.clients import open_meteo
from trips.clients.open_meteo import Busy, Done, Stopwatch, Waiting, get_forecasts
from trips.services.risk import Readings
from trips.tests.clear_caches import ClearCachesMixin
from trips.tests.made_up_open_meteo import (
    DAILY,
    HOURLY,
    MINUTELY,
    START_AT,
    limit_reason,
    made_up_place,
)
from trips.tests.made_up_web import TricklingServer, json_response, refusal

REAL_URLOPEN = open_meteo.urlopen
MINUTE, HOUR, DAY = 60, 3600, 86_400


def made_up_places(count, first=0):
    """Each has its own latitude, which is also the first gust in its forecast."""
    return [(round(20 + number / 100, 2), -100.0) for number in range(first, first + count)]


def good_reply(request, hours=3):
    latitudes = parse_qs(urlsplit(request.full_url).query)["latitude"][0].split(",")
    return json_response([made_up_place(float(latitude), hours) for latitude in latitudes])


def fail(request):
    raise URLError("no")


def refuse(reason):
    def answer(request):
        raise refusal(request, limit_reason(reason), status=429)

    return answer


def seconds_in(reply):
    return reply.wait_seconds if isinstance(reply, Waiting) else reply.retry_seconds


class WatchedLock:
    """A real lock that says when somebody has to wait for it, and when it is never released."""

    def __init__(self):
        self.lock = Lock()
        self.has_waiter = Event()
        self.timeouts = []
        self.holder = None

    def acquire(self, timeout):
        if self.holder == get_ident():
            raise AssertionError("The lock was never released")
        self.timeouts.append(timeout)
        if self.lock.locked():
            self.has_waiter.set()
        got_it = self.lock.acquire(timeout=timeout)
        if got_it:
            self.holder = get_ident()
        return got_it

    def release(self):
        self.holder = None
        self.lock.release()


@override_settings(WEATHER_URL="https://weather.example/v1/forecast", WORKER_SECRET="made-up")
class ForecastsTestCase(ClearCachesMixin, SimpleTestCase):
    def setUp(self):
        self.start_over()
        self.lock = WatchedLock()
        for name, stand_in in {
            "trips.clients.open_meteo.urlopen": self.answer,
            "trips.clients.open_meteo.monotonic": lambda: self.seconds,
            "time.time": lambda: self.seconds,  # what the cache uses
            "trips.clients.open_meteo.one_batch_at_a_time": self.lock,
        }.items():
            patcher = patch(name, stand_in)
            patcher.start()
            self.addCleanup(patcher.stop)
        quiet = patch.object(open_meteo.logger, "warning")
        quiet.start()
        self.addCleanup(quiet.stop)

    def start_over(self):
        super().setUp()
        self.seconds = 1_000_000.0
        self.request_seconds = 0  # how long each request takes on the fake clock
        self.next_answers = []  # one for each request, then `usual_answer`
        self.usual_answer = good_reply
        self.sent = []  # the latitudes in each request

    def answer(self, request, timeout):
        latitudes = parse_qs(urlsplit(request.full_url).query)["latitude"][0].split(",")
        self.sent.append([float(latitude) for latitude in latitudes])
        self.seconds += self.request_seconds
        answer = self.next_answers.pop(0) if self.next_answers else self.usual_answer
        return answer(request)

    def after(self, seconds, answer):
        """An answer that takes this long on the fake clock."""

        def late(request):
            self.seconds += seconds
            return answer(request)

        return late

    def sizes(self):
        """How many places each request since the last call asked for."""
        sizes = [len(latitudes) for latitudes in self.sent]
        self.sent.clear()
        return sizes

    def count(self, places, seconds_ago=0):
        """Add an earlier try to our own count. Give the oldest first."""
        open_meteo.counted_tries.append((self.seconds - seconds_ago, places))

    def count_all(self, earlier):
        """Add several earlier tries, each as (places, seconds ago)."""
        for places, seconds_ago in earlier:
            self.count(places, seconds_ago)

    def ask(self, places, search_hour=START_AT):
        self.stopwatch = Stopwatch()
        reply = get_forecasts(places, search_hour, self.stopwatch)
        self.assertFalse(self.lock.lock.locked())
        return reply

    def assert_done(self, reply, places):
        self.assertIsInstance(reply, Done)
        gusts = [forecast.readings_at(START_AT).gust_mph for forecast in reply.forecasts]
        self.assertEqual(gusts, [latitude for latitude, _ in places])


class SavingTests(ForecastsTestCase):
    def test_1151_forecasts_are_all_saved_and_still_there_after_2_hours(self):
        places = made_up_places(1151)
        self.assertEqual(self.ask(places), Waiting(60, False))
        self.seconds += 60
        self.assert_done(self.ask(places), places)
        self.assertEqual(self.sizes(), [100] * 11 + [51])
        self.seconds += 2 * HOUR
        self.assert_done(self.ask(places), places)
        self.assertEqual(self.sizes(), [])

    def test_a_forecast_is_kept_for_3_hours(self):
        places = made_up_places(2)
        self.ask(places)
        self.seconds += 3 * HOUR - 1
        self.assert_done(self.ask(places), places)
        self.assertEqual(self.sizes(), [2])
        self.seconds += 1
        self.assert_done(self.ask(places), places)
        self.assertEqual(self.sizes(), [2])

    def test_another_departure_day_uses_the_saved_forecast(self):
        self.usual_answer = lambda request: good_reply(request, hours=384)
        places = made_up_places(1)
        for days in [1, 10]:
            (forecast,) = self.ask(places).forecasts
            readings = forecast.readings_at(START_AT + timedelta(days=days))
            self.assertEqual(readings.gust_mph, 20 + 24 * days)
        self.assertEqual(self.sizes(), [1])

    def test_another_search_hour_has_its_own_forecasts(self):
        places = made_up_places(3)
        self.ask(places)
        self.ask(places, START_AT + timedelta(hours=1))
        self.assertEqual(self.sizes(), [3, 3])

    def test_a_repeated_place_is_asked_for_once_and_given_back_each_time(self):
        first, second, third = made_up_places(3)
        places = [third, first, third, second, first]
        for sizes in [[3], []]:
            self.assert_done(self.ask(places), places)
            self.assertEqual(self.sizes(), sizes)
        # The same place once written with the request's 6 decimals.
        latitude, longitude = first
        self.assert_done(self.ask([first, (latitude, longitude + 1e-9)]), [first, first])
        self.assertEqual(self.sizes(), [])

    def test_places_that_share_a_latitude_or_longitude_are_not_mixed_up(self):
        def answer(request):
            query = parse_qs(urlsplit(request.full_url).query)
            longitudes = query["longitude"][0].split(",")
            return json_response([made_up_place(-float(longitude)) for longitude in longitudes])

        self.usual_answer = answer
        places = [(40, -90), (40, -91), (41, -90)]
        for _ in range(2):
            forecasts = self.ask(places).forecasts
            self.assertEqual([forecast.gust_mph[0] for forecast in forecasts], [90, 91, 90])
        self.assertEqual(self.sizes(), [3])

    def test_no_places_need_no_request(self):
        self.assertEqual(self.ask([]), Done([]))
        self.assertEqual(self.sizes(), [])

    def test_a_gap_is_still_a_gap_after_saving(self):
        self.usual_answer = lambda request: json_response(made_up_place(rain=None))
        for _ in range(2):
            (forecast,) = self.ask(made_up_places(1)).forecasts
            self.assertEqual(forecast.readings_at(START_AT), Readings(10, 5, None, 0.75))
        self.assertEqual(self.sizes(), [1])

    def test_only_the_missing_places_are_asked_for_after_a_failure_or_refusal(self):
        places = made_up_places(250)
        stops = {
            "failure": ([good_reply, fail, fail], Busy(None)),
            "refusal": ([good_reply, refuse(MINUTELY)], Waiting(60, True)),
        }
        for name, (answers, expected) in stops.items():
            with self.subTest(name):
                self.start_over()
                self.next_answers = answers[:]
                self.assertEqual(self.ask(places), expected)
                self.sizes()
                self.assert_done(self.ask(places), places)
                self.assertEqual(self.sizes(), [100, 50])

    def test_forecasts_lost_while_fetching_the_rest_are_not_asked_for_again(self):
        places = made_up_places(250)
        with (
            self.subTest("full cache"),
            patch.object(open_meteo.saved_forecasts, "_max_entries", 9),
        ):
            self.assert_done(self.ask(places), places)
            self.assertEqual(self.sizes(), [100, 100, 50])
        with self.subTest("3 hours pass"):
            self.start_over()
            self.ask(places[:100])
            self.sizes()
            self.seconds += 3 * HOUR - 1
            self.request_seconds = 5
            self.assert_done(self.ask(places), places)
            self.assertEqual(self.sizes(), [100, 50])

    def test_there_is_room_for_10000_apart_from_the_other_caches(self):
        saved = caches["forecasts"]
        for number in range(10_000):
            saved.set(str(number), number)
        for other in ["default", "visitor_limits"]:
            caches[other].clear()
        self.assertEqual(len(saved.get_many(map(str, range(10_000)))), 10_000)


class OwnCountTests(ForecastsTestCase):
    def test_704_places_are_fetched_in_two_parts(self):
        places = made_up_places(704)
        self.assertEqual(self.ask(places), Waiting(60, False))
        self.assertEqual(self.sizes(), [100] * 6)
        self.seconds += 59.5
        self.assertEqual(self.ask(places), Waiting(1, False))  # rounded up, and never 0
        self.assertEqual(self.sizes(), [])
        self.seconds += 0.5
        self.assert_done(self.ask(places), places)
        self.assertEqual(self.sizes(), [100, 4])

    def test_the_wait_is_until_everything_missing_fits(self):
        places = made_up_places(704)
        self.request_seconds = 5  # so the six batches go at 0, 5, ... 25 seconds
        self.assertEqual(self.ask(places), Waiting(35, False))  # the second leaves at 65
        self.sizes()
        self.seconds += 35
        self.assert_done(self.ask(places), places)
        self.assertEqual(self.sizes(), [100, 4])

    def test_exactly_600_places_fit_in_a_minute(self):
        places = made_up_places(601)
        self.assert_done(self.ask(places[:600]), places[:600])
        self.assertEqual(self.ask(places), Waiting(60, False))
        self.assertEqual(self.sizes(), [100] * 6)

    def test_a_smaller_batch_is_sent_when_only_some_fit(self):
        places = made_up_places(100)
        for name, earlier in {"minute": [(560, 20)], "hour": [(4960, 600)]}.items():
            with self.subTest(name):
                self.start_over()
                self.count_all(earlier)
                reply = self.ask(places)
                self.assertEqual(self.sizes(), [40])
                expected = {"minute": Waiting(40, False), "hour": Busy(3000)}
                self.assertEqual(reply, expected[name])

    def test_a_full_minute_is_waiting_even_if_the_hour_has_room_for_only_some(self):
        self.count_all([(4350, 600), (600, 10)])
        places = made_up_places(100)
        self.assertEqual(self.ask(places), Waiting(50, False))
        self.seconds += 50
        self.assertEqual(self.ask(places), Busy(2950))
        self.assertEqual(self.sizes(), [50])

    def test_the_longest_full_period_decides_the_reply(self):
        cases = [
            # (places, seconds ago) of each earlier try, and the reply
            ([(600, 10)], Waiting(50, False)),
            ([(5000, 600)], Busy(3000)),
            ([(10_000, 5 * HOUR)], Busy(19 * HOUR)),
            ([(4400, 600), (600, 10)], Busy(3000)),  # the minute is full too
            ([(4400, 3590), (600, 10)], Busy(50)),  # and here it is the last to have room
            ([(5000, 5 * HOUR), (5000, 600)], Busy(19 * HOUR)),
            ([(9400, 5 * HOUR), (600, 10)], Busy(19 * HOUR)),
            ([(10_000, DAY - 30)], Busy(30)),
            ([(5000, 599.5)], Busy(3001)),
            # The day has room for 50 of the 100, so not all of them until some leave it.
            ([(4950, 5 * HOUR), (5000, 600)], Busy(19 * HOUR)),
        ]
        for earlier, expected in cases:
            with self.subTest(earlier=earlier):
                self.start_over()
                self.count_all(earlier)
                self.assertEqual(self.ask(made_up_places(100)), expected)
                self.assertEqual(self.sizes(), [])
                self.seconds += seconds_in(expected) - 1
                self.assertNotIsInstance(self.ask(made_up_places(100)), Done)
                self.seconds += 1
                self.assertIsInstance(self.ask(made_up_places(100)), Done)

    def test_busy_waits_for_as_many_as_are_missing(self):
        for missing, seconds in [(50, 100), (60, 600)]:
            with self.subTest(missing=missing):
                self.start_over()
                self.count_all([(50, 3500), (4950, 3000)])
                self.assertEqual(self.ask(made_up_places(missing)), Busy(seconds))

    def test_more_missing_than_a_period_allows_never_waits_longer_than_the_period(self):
        places = made_up_places(1400)
        self.assertEqual(self.ask(places), Waiting(60, False))
        self.seconds += 60
        self.assertEqual(self.ask(places), Waiting(60, False))
        self.seconds += 60
        self.assert_done(self.ask(places), places)

    def test_a_failed_batch_counts_twice_and_a_refused_one_once(self):
        for answers, counted in [([fail, fail], 200), ([fail], 200), ([refuse(DAILY)], 100)]:
            with self.subTest(counted=counted, answers=len(answers)):
                self.start_over()
                self.next_answers = answers[:]
                self.ask(made_up_places(100))
                self.assertEqual(sum(count for _, count in open_meteo.counted_tries), counted)

    def test_a_second_try_that_does_not_fit_is_not_sent(self):
        # The wait is until the rest fit, with two tries for the next batch.
        cases = {
            "minute": ([(200, 40), (360, 20)], 40, Waiting(40, False)),
            "hour": ([(100, 3500), (4750, 1200)], 100, Busy(2400)),
            "day": ([(5000, 5 * HOUR), (4850, 4 * HOUR)], 100, Busy(19 * HOUR)),
        }
        for name, (earlier, sent, expected) in cases.items():
            with self.subTest(name):
                self.start_over()
                self.count_all(earlier)
                self.next_answers = [fail]
                places = made_up_places(140)
                self.assertEqual(self.ask(places), expected)
                self.assertEqual(self.sizes(), [sent])
                self.seconds += seconds_in(expected)
                self.assert_done(self.ask(places), places)

    def test_waiting_always_comes_to_an_end(self):
        def fail_every_other(request):
            self.is_second = not self.is_second
            return fail(request) if self.is_second else good_reply(request)

        services = {"works": good_reply, "is down": fail, "needs two tries": fail_every_other}
        for name, service in services.items():
            for earlier in [[], [450], [501], [600], [10] * 60]:
                for missing in [1, 100, 140, 704]:
                    with self.subTest(name, earlier=earlier, missing=missing):
                        self.start_over()
                        self.is_second = False
                        self.usual_answer, self.request_seconds = service, 0.4
                        for number, count in enumerate(earlier):
                            self.count(count, 59 * (1 - number / len(earlier)))
                        places = made_up_places(missing)
                        asks = 1
                        while isinstance(reply := self.ask(places), Waiting):
                            self.assertFalse(reply.was_refused)
                            self.assertTrue(1 <= reply.wait_seconds <= 60)
                            self.seconds += reply.wait_seconds
                            asks += 1
                        self.assertLessEqual(asks, 5 if service is fail_every_other else 3)
                        self.assertIsInstance(reply, Busy if service is fail else Done)

    def test_tries_older_than_a_day_are_forgotten(self):
        self.count_all([(5000, DAY + 1), (4000, DAY), (3000, DAY - 1)])
        self.ask(made_up_places(2))
        self.assertEqual([count for _, count in open_meteo.counted_tries], [3000, 2])


class ReplyTests(ForecastsTestCase):
    def test_each_failure_and_refusal_has_its_reply(self):
        cases = {
            MINUTELY: Waiting(60, True),
            "Too many concurrent requests": Waiting(60, True),
            HOURLY: Busy(None),
            DAILY: Busy(None),
        }
        for reason, expected in cases.items():
            for answers in [[refuse(reason)], [fail, refuse(reason)]]:
                with self.subTest(reason=reason, tries=len(answers)):
                    self.start_over()
                    self.next_answers = answers[:]
                    self.assertEqual(self.ask(made_up_places(5)), expected)
                    self.assertEqual(self.sizes(), [5] * len(answers))
        self.next_answers = [fail, fail]
        self.assertEqual(self.ask(made_up_places(5)), Busy(None))


class CallTimeTests(ForecastsTestCase):
    def slow_batches(self, count):
        """Each batch needs both tries, and each try takes all of its 20 seconds."""
        return [self.after(20, fail), self.after(20, good_reply)] * count

    def test_a_slow_service_is_asked_in_several_calls_and_each_place_is_fetched_once(self):
        places = made_up_places(450)
        self.next_answers = self.slow_batches(5)
        for sizes in [[100] * 4, [100] * 4]:
            started_at = self.seconds
            self.assertEqual(self.ask(places), Waiting(1, False))
            self.assertEqual(self.seconds - started_at, 80)
            self.assertEqual(self.sizes(), sizes)
            self.seconds += 1
        self.assert_done(self.ask(places), places)
        self.assertEqual(self.sizes(), [50, 50])

    def test_nothing_starts_once_50_seconds_are_up(self):
        self.request_seconds = 25
        self.assertEqual(self.ask(made_up_places(250)), Waiting(1, False))
        self.assertEqual(self.sizes(), [100, 100])

    def test_a_batch_started_just_before_the_limit_finishes_and_is_saved(self):
        places = made_up_places(350)
        self.next_answers = [
            *self.slow_batches(1),
            self.after(9.9, good_reply),
            *self.slow_batches(1),
        ]
        started_at = self.seconds
        self.assertEqual(self.ask(places), Waiting(1, False))
        self.assertAlmostEqual(self.seconds - started_at, 89.9)
        self.assertEqual(self.sizes(), [100] * 5)
        self.assert_done(self.ask(places), places)
        self.assertEqual(self.sizes(), [50])

    def test_it_is_done_if_the_last_batch_ends_after_the_limit(self):
        places = made_up_places(150)
        self.next_answers = self.slow_batches(2)
        self.assert_done(self.ask(places), places)

    def test_a_service_that_is_down_is_still_busy_after_the_limit(self):
        self.next_answers = [*self.slow_batches(1), self.after(20, fail), self.after(20, fail)]
        self.assertEqual(self.ask(made_up_places(150)), Busy(None))

    def test_waiting_for_the_lock_only_gets_the_time_that_is_left(self):
        self.request_seconds = 20
        self.ask(made_up_places(450))
        self.assertEqual(self.lock.timeouts, [50, 30, 10, 0])

    def test_a_visitor_that_cannot_get_the_lock_in_time_asks_again(self):
        places = made_up_places(150)
        with self.lock.lock, patch("trips.clients.open_meteo.CALL_SECONDS", 0.05):
            self.assertEqual(get_forecasts(places, START_AT, Stopwatch()), Waiting(1, False))
            self.assertTrue(self.lock.lock.locked())  # the other visitor still has it
        self.assertEqual(self.sizes(), [])
        self.assert_done(self.ask(places), places)
        self.assertEqual(self.sizes(), [100, 50])


class StopwatchTests(ForecastsTestCase):
    def slow_reading(self, seconds):
        """Make reading each reply, which is our own work, take this long on the fake clock."""
        real = open_meteo._read_forecasts

        def read(*values):
            self.seconds += seconds
            return real(*values)

        return patch.object(open_meteo, "_read_forecasts", read)

    def test_every_request_counts_and_reading_the_replies_does_not(self):
        cases = {
            "done": ([], Done, 6),
            "failed, then good": ([fail], Done, 8),
            "failed": ([good_reply, fail, fail], Busy, 6),
            "refused": ([good_reply, refuse(MINUTELY)], Waiting, 4),
        }
        for name, (answers, kind, waited_seconds) in cases.items():
            with self.subTest(name), self.slow_reading(0.5):
                self.start_over()
                self.request_seconds = 2
                self.next_answers = answers[:]
                self.assertIsInstance(self.ask(made_up_places(250)), kind)
                self.assertEqual(self.stopwatch.seconds, waited_seconds)

    def test_saved_forecasts_need_no_waiting(self):
        self.request_seconds = 2
        for waited_seconds in [2, 0]:
            self.ask(made_up_places(5))
            self.assertEqual(self.stopwatch.seconds, waited_seconds)

    def test_time_without_the_lock_counts_even_if_it_never_comes(self):
        def acquire(timeout):
            self.seconds += 3
            return got_it

        for got_it, kind in [(True, Done), (False, Waiting)]:
            with (
                self.subTest(got_it=got_it),
                patch("trips.clients.open_meteo.one_batch_at_a_time") as lock,
            ):
                lock.acquire = acquire
                self.start_over()
                self.assertIsInstance(self.ask(made_up_places(5)), kind)
                self.assertEqual(self.stopwatch.seconds, 3)


class LockTests(ForecastsTestCase):
    def setUp(self):
        super().setUp()
        self.open_requests = 0
        self.most_open_requests = 0
        self.release = Event()
        self.addCleanup(self.release.set)

    def never_answer(self, request):
        self.release.wait(10)
        return fail(request)

    def ask_together(self, first_places, second_places):
        """Both visitors' replies. The second asks while the first has the lock."""
        replies = {}
        self.waited = {"first": Stopwatch(), "second": Stopwatch()}

        def ask(name, places):
            replies[name] = get_forecasts(places, START_AT, self.waited[name])

        first = Thread(target=ask, args=("first", first_places), daemon=True)
        second = Thread(target=ask, args=("second", second_places), daemon=True)
        first.start()
        while not self.sent and first.is_alive():  # so the first one has the lock
            first.join(0.001)
        second.start()
        for name, thread in {"first": first, "second": second}.items():
            thread.join(10)
            if name not in replies:
                self.fail(f"The {name} visitor never finished")
        return replies["first"], replies["second"]

    def count_open(self, answer):
        def counted(request):
            self.open_requests += 1
            self.most_open_requests = max(self.most_open_requests, self.open_requests)
            try:
                return answer(request)
            finally:
                self.open_requests -= 1

        return counted

    def after_the_second_visitor_waits(self, answer):
        """An answer that is held back until another visitor is waiting for the lock."""

        def held(request):
            self.assertTrue(self.lock.has_waiter.wait(10))
            return answer(request)

        return held

    def test_a_visitor_whose_places_are_all_saved_never_waits_for_the_lock(self):
        places = made_up_places(150)
        self.ask(places)
        with self.lock.lock, patch("trips.clients.open_meteo.CALL_SECONDS", 0.05):
            self.assert_done(get_forecasts(places, START_AT, Stopwatch()), places)

    def test_two_visitors_with_the_same_places_send_each_batch_once(self):
        places = made_up_places(550)
        self.usual_answer = self.count_open(good_reply)
        self.next_answers = [self.count_open(self.after_the_second_visitor_waits(good_reply))]
        for reply in self.ask_together(places, places):
            self.assert_done(reply, places)
        self.assertEqual(self.sizes(), [100] * 5 + [50])
        self.assertEqual(self.most_open_requests, 1)

    def test_each_visitor_has_their_own_waiting_time(self):
        places = made_up_places(150)
        # The second one starts to wait before the clock moves, and never sends a request.
        self.next_answers = [
            self.after_the_second_visitor_waits(self.after(7, good_reply)),
            self.after(2, good_reply),
        ]
        self.ask_together(places, places[:100])
        self.assertEqual(self.waited["first"].seconds, 9)
        self.assertEqual(self.waited["second"].seconds, 7)

    def test_forecasts_another_visitor_saved_are_done_even_after_the_limit(self):
        places = made_up_places(100)
        self.next_answers = [self.after_the_second_visitor_waits(self.after(60, good_reply))]
        for reply in self.ask_together(places, places):
            self.assert_done(reply, places)
        self.assertEqual(self.sizes(), [100])

    def test_two_visitors_sharing_some_places_ask_for_each_once(self):
        first, second = made_up_places(250), made_up_places(250, first=150)
        self.usual_answer = self.count_open(good_reply)
        self.next_answers = [self.count_open(self.after_the_second_visitor_waits(good_reply))]
        first_reply, second_reply = self.ask_together(first, second)
        self.assert_done(first_reply, first)
        self.assert_done(second_reply, second)
        asked = [latitude for latitudes in self.sent for latitude in latitudes]
        self.assertEqual(sorted(asked), [latitude for latitude, _ in made_up_places(400)])
        self.assertEqual(self.most_open_requests, 1)

    @patch("trips.clients.open_meteo.TRY_SECONDS", 0.2)
    def assert_only_the_first_visitor_is_busy(self, stuck_answer):
        places = made_up_places(150)
        self.next_answers = [self.after_the_second_visitor_waits(stuck_answer), stuck_answer]
        first_reply, second_reply = self.ask_together(places, places)
        self.assertEqual(first_reply, Busy(None))
        self.assert_done(second_reply, places)
        self.assertEqual(self.sizes(), [100, 100, 100, 50])

    def test_a_silent_service_does_not_block_the_next_visitor(self):
        self.assert_only_the_first_visitor_is_busy(self.never_answer)

    def test_a_service_that_sends_a_byte_now_and_then_does_not_block_the_next_visitor(self):
        server = TricklingServer(self)
        self.assert_only_the_first_visitor_is_busy(
            lambda request: REAL_URLOPEN(Request(server.url), timeout=5)
        )

    def test_the_lock_is_free_after_every_ending(self):
        endings = {
            "success": [],
            "failure": [fail, fail],
            "timeout": [self.never_answer, self.never_answer],
            "refusal": [refuse(MINUTELY)],
        }
        for name, answers in endings.items():
            with self.subTest(name), patch("trips.clients.open_meteo.TRY_SECONDS", 0.05):
                self.start_over()
                self.next_answers = answers[:]
                self.ask(made_up_places(5))  # it checks the lock
        with self.subTest("a mistake in our own code"):
            self.start_over()
            with patch.object(open_meteo.saved_forecasts, "set_many", side_effect=MemoryError):
                with self.assertRaises(MemoryError):
                    self.ask(made_up_places(5))
            self.assertFalse(self.lock.lock.locked())
