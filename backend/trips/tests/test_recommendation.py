from django.test import SimpleTestCase

from trips.services.recommendation import extra_time_texts, route_count_note

HOUR = 3600


class ExtraTimeTextTests(SimpleTestCase):
    def texts(self, *driving_hours):
        return list(extra_time_texts([hours * HOUR for hours in driving_hours]).values())

    def test_each_route_against_the_fastest(self):
        self.assertEqual(
            extra_time_texts([2 * HOUR, 3.5 * HOUR]),
            {"route-1": "Fastest route", "route-2": "1.5 hours longer than the fastest"},
        )

    def test_any_route_can_be_the_fastest(self):
        self.assertEqual(
            self.texts(4, 3, 2),
            [
                "2 hours longer than the fastest",
                "1 hour longer than the fastest",
                "Fastest route",
            ],
        )

    def test_rest_counts(self):
        # 11 h needs no rest, and 11.5 h needs 10 hours.
        self.assertEqual(
            self.texts(11.5, 11), ["10.5 hours longer than the fastest", "Fastest route"]
        )

    def test_a_difference_too_small_to_show(self):
        self.assertEqual(
            self.texts(2, 2.04), ["Fastest route", "About the same time as the fastest"]
        )
        self.assertEqual(self.texts(2, 2), ["Fastest route", "About the same time as the fastest"])
        self.assertEqual(self.texts(2, 2.06)[1], "0.1 hours longer than the fastest")


class RouteCountNoteTests(SimpleTestCase):
    def test_says_why_there_are_fewer_than_3(self):
        why = "Other truck routes were too similar, much longer or left the US."
        self.assertEqual(
            route_count_note(1, some_failed=False), f"Only 1 distinct route found. {why}"
        )
        self.assertEqual(
            route_count_note(2, some_failed=False), f"Only 2 distinct routes found. {why}"
        )
        self.assertIsNone(route_count_note(3, some_failed=False))

    def test_says_when_a_try_failed(self):
        start = "Couldn't look for another route. Showing the"
        self.assertEqual(route_count_note(1, some_failed=True), f"{start} 1 we found.")
        self.assertEqual(route_count_note(2, some_failed=True), f"{start} 2 we found.")
        self.assertIsNone(route_count_note(3, some_failed=True))
