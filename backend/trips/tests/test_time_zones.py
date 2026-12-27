from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from django.test import SimpleTestCase

from trips.services.time_zones import (
    DepartureError,
    SkippedTimeError,
    choose_departure,
    clock_text,
    day_clock_text,
    time_zone_at,
    to_utc,
)

DALLAS = ZoneInfo("America/Chicago")
PHOENIX = ZoneInfo("America/Phoenix")
NOW = datetime(2026, 12, 28, 18, 0, tzinfo=UTC)


class TimeZoneAtTests(SimpleTestCase):
    def test_zone_for_places_in_each_us_zone(self):
        places = {
            "New_York": (40.7128, -74.0060),
            "Chicago": (41.8781, -87.6298),
            "Denver": (39.7392, -104.9903),
            "Phoenix": (33.4484, -112.0740),
            "Los_Angeles": (34.0522, -118.2437),
            "Detroit": (42.3314, -83.0458),
            "Boise": (43.6150, -116.2023),
        }
        for name, (latitude, longitude) in places.items():
            with self.subTest(name):
                self.assertEqual(time_zone_at(latitude, longitude), ZoneInfo(f"America/{name}"))

    def test_swapped_coordinates_are_an_error(self):
        places = {"Denver": (39.7392, -104.9903), "Miami": (25.7617, -80.1918)}
        for name, (latitude, longitude) in places.items():
            with self.subTest(name), self.assertRaises(ValueError):
                time_zone_at(longitude, latitude)


class ToUtcTests(SimpleTestCase):
    def test_normal_time(self):
        self.assertEqual(
            to_utc(datetime(2026, 12, 28, 14, 20), DALLAS),
            datetime(2026, 12, 28, 20, 20, tzinfo=UTC),
        )

    def test_skipped_time(self):
        typed = datetime(2027, 3, 14, 2, 30)
        with self.assertRaises(SkippedTimeError):
            to_utc(typed, DALLAS)
        self.assertEqual(to_utc(typed, PHOENIX), datetime(2027, 3, 14, 9, 30, tzinfo=UTC))

    def test_repeated_time_means_the_first_one(self):
        self.assertEqual(
            to_utc(datetime(2027, 11, 7, 1, 30), DALLAS),
            datetime(2027, 11, 7, 6, 30, tzinfo=UTC),
        )


class ChooseDepartureTests(SimpleTestCase):
    def test_up_to_one_hour_ago_counts_as_now(self):
        for ago in (timedelta(minutes=59), timedelta(hours=1)):
            with self.subTest(ago=ago):
                self.assertEqual(choose_departure(NOW - ago, NOW), NOW)

    def test_more_than_one_hour_ago_is_an_error(self):
        with self.assertRaisesMessage(
            DepartureError, "That time has passed. Pick a time from now on"
        ):
            choose_departure(NOW - timedelta(minutes=61), NOW)

    def test_up_to_ten_days_ahead_is_kept(self):
        typed = NOW + timedelta(days=10)
        self.assertEqual(choose_departure(typed, NOW), typed)

    def test_more_than_ten_days_ahead_is_an_error(self):
        with self.assertRaisesMessage(DepartureError, "Pick a time in the next 10 days"):
            choose_departure(NOW + timedelta(days=10, minutes=1), NOW)


class ClockTextTests(SimpleTestCase):
    def test_hour_has_no_leading_zero(self):
        moment = datetime(2026, 12, 28, 23, 10, tzinfo=UTC)
        self.assertEqual(clock_text(moment, DALLAS), "5:10 PM CST")

    def test_rest_over_a_clock_change(self):
        rest_start = to_utc(datetime(2027, 3, 13, 20, 0), DALLAS)
        self.assertEqual(clock_text(rest_start + timedelta(hours=10), DALLAS), "7:00 AM CDT")

    def test_day_and_time(self):
        moment = datetime(2026, 12, 28, 20, 20, tzinfo=UTC)
        self.assertEqual(day_clock_text(moment, DALLAS), "Mon, Dec 28, 2:20 PM CST")

    def test_day_and_hour_have_no_leading_zero(self):
        moment = datetime(2027, 1, 4, 15, 5, tzinfo=UTC)
        self.assertEqual(day_clock_text(moment, DALLAS), "Mon, Jan 4, 9:05 AM CST")
