from unittest.mock import patch

from django.conf import settings
from django.core.cache import caches
from django.test import override_settings
from rest_framework.response import Response
from rest_framework.test import APIRequestFactory, APISimpleTestCase
from rest_framework.views import APIView

from trips.tests.clear_caches import ClearCachesMixin
from trips.throttles import VisitorLimit

START = 1_000_000.0
HOUR = 3600


def view_with_scope(scope):
    """A stand-in for any address with this scope. Some don't have their view yet."""

    class ScopedView(APIView):
        throttle_classes = [VisitorLimit]
        throttle_scope = scope

        def get(self, request):
            return Response({})

    return ScopedView.as_view()


class VisitorLimitTests(ClearCachesMixin, APISimpleTestCase):
    def setUp(self):
        super().setUp()
        patcher = patch.object(VisitorLimit, "timer", return_value=START)
        self.timer = patcher.start()
        self.addCleanup(patcher.stop)

    def ask(self, view, address="203.0.113.7", forwarded_for=None):
        headers = {"HTTP_X_FORWARDED_FOR": forwarded_for} if forwarded_for else {}
        return view(APIRequestFactory().get("/", REMOTE_ADDR=address, **headers))

    def use_up(self, view, times, **visitor):
        for number in range(times):
            self.assertEqual(self.ask(view, **visitor).status_code, 200, number + 1)

    def assert_blocked(self, response, when):
        self.assertEqual(response.status_code, 429)
        self.assertEqual(
            response.data,
            {
                "code": "limit_reached",
                "message": f"You've reached today's limit. Try again in {when}.",
            },
        )

    def test_each_scope_has_its_daily_limit(self):
        for scope, limit in [("places", 100), ("routes", 40), ("weather", 200)]:
            with self.subTest(scope=scope):
                view = view_with_scope(scope)
                self.use_up(view, limit)
                self.assert_blocked(self.ask(view), "about 24 hours")

    def test_the_place_search_blocks_number_101_and_blank_text_counts(self):
        for number in range(100):
            response = self.client.get("/api/places", {"text": " " if number % 2 else "ab"})
            self.assertEqual(response.status_code, 400, number + 1)

        response = self.client.get("/api/places", {"text": ""})

        self.assert_blocked(response, "about 24 hours")

    def test_the_time_to_try_again_is_rounded_up_to_whole_hours(self):
        view = view_with_scope("routes")
        self.use_up(view, 40)

        for passed, when in [
            (21 * HOUR, "about 3 hours"),
            (21.5 * HOUR, "about 3 hours"),
            (23 * HOUR, "about 1 hour"),
            (24 * HOUR - 1, "about 1 hour"),
        ]:
            with self.subTest(passed=passed):
                self.timer.return_value = START + passed
                self.assert_blocked(self.ask(view), when)

        self.timer.return_value = START + 24 * HOUR
        self.assertEqual(self.ask(view).status_code, 200)

    def test_views_with_the_same_scope_share_its_limit(self):
        self.use_up(view_with_scope("routes"), 40)

        self.assertEqual(self.ask(view_with_scope("routes")).status_code, 429)
        self.assertEqual(self.ask(view_with_scope("weather")).status_code, 200)

    def test_counts_are_kept_in_their_own_cache_for_many_visitors(self):
        view = view_with_scope("routes")
        self.use_up(view, 40)
        for number in range(400):  # more than a cache holds by default
            self.ask(view, address=f"198.51.{number // 250}.{number % 250}")
        caches["default"].clear()

        self.assertEqual(self.ask(view).status_code, 429)
        self.assertEqual(settings.CACHES["visitor_limits"]["OPTIONS"], {"MAX_ENTRIES": 30_000})

    @override_settings(REST_FRAMEWORK={**settings.REST_FRAMEWORK, "NUM_PROXIES": 3})
    def test_two_visitors_behind_three_proxies_get_separate_limits(self):
        view = view_with_scope("routes")
        proxies = "10.0.0.1, 10.0.0.2"
        self.use_up(view, 40, forwarded_for=f"203.0.113.7, {proxies}")

        first = self.ask(view, forwarded_for=f"203.0.113.7, {proxies}")
        second = self.ask(view, forwarded_for=f"203.0.113.8, {proxies}")

        self.assertEqual(first.status_code, 429)
        self.assertEqual(second.status_code, 200)

    @override_settings(REST_FRAMEWORK={**settings.REST_FRAMEWORK, "NUM_PROXIES": 3})
    def test_a_different_faked_address_every_time_is_still_blocked(self):
        view = view_with_scope("routes")
        statuses = [
            self.ask(
                view, forwarded_for=f"192.0.2.{number}, 203.0.113.7, 10.0.0.1, 10.0.0.2"
            ).status_code
            for number in range(43)
        ]

        self.assertEqual(statuses, [200] * 40 + [429] * 3)
