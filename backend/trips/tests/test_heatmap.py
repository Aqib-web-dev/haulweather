from datetime import UTC, datetime, timedelta
from itertools import pairwise
from math import cos, radians, sin

from django.test import SimpleTestCase

from trips.services.heatmap import CORRIDOR_MILES, _miles_to_piece, grid_points, level_digits
from trips.services.risk import (
    Forecast,
    level_with_load,
    rain_level,
    snow_level,
    wind_level,
)
from trips.tests.test_routes import line, moved

# A place on both grids, so distances from it can be worked out by hand.
GRID_PLACE = (36.8, -100.0)


def east_west(latitude, columns, west=-110.0):
    """A line along a grid row, from one 0.2 degree column to the one `columns - 1` east.

    Within 25 miles of it are 3 rows: its own, with 2 more columns past each end, and the
    rows 13.8 miles either side, with 1 more. That is 3 * columns + 8 points.
    """
    return [(latitude, west), (latitude, west + (columns - 1) * 0.2)]


class GridPointsTest(SimpleTestCase):
    def test_24_miles_from_a_line_is_in_and_26_is_out_in_every_direction(self):
        for north, east in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            for miles, expected in ((24, True), (26, False)):
                with self.subTest(north=north, east=east, miles=miles):
                    middle = moved(GRID_PLACE, north * miles, east * miles)
                    # A line across the direction, so its middle is the nearest place.
                    ends = [moved(middle, 5 * side * east, 5 * side * north) for side in (1, -1)]
                    _, points = grid_points([ends])
                    self.assertEqual(GRID_PLACE in points, expected)

    def test_the_limit_is_25_miles(self):
        for miles, expected in ((24.99, True), (25.01, False)):
            with self.subTest(miles=miles):
                _, points = grid_points([[moved(GRID_PLACE, miles)]])
                self.assertEqual(GRID_PLACE in points, expected)

    def test_a_slanted_line_is_measured_square_to_itself(self):
        # Running north-east, this far north-west of the place. A degree of longitude is
        # shorter than one of latitude, so measuring in plain degrees would get this wrong.
        for miles, expected in ((24.9, True), (25.1, False)):
            with self.subTest(miles=miles):
                latitude, longitude = moved(GRID_PLACE, north=miles / 2**0.5)
                longitude -= (latitude - GRID_PLACE[0]) / cos(radians(GRID_PLACE[0]))
                half_north = 0.3
                half_east = half_north / cos(radians(GRID_PLACE[0]))
                ends = [
                    (latitude + side * half_north, longitude + side * half_east) for side in (1, -1)
                ]
                _, points = grid_points([ends])
                self.assertEqual(GRID_PLACE in points, expected)

    def test_a_long_gap_between_points_is_still_covered(self):
        ends = line((24, -100), (24, 100), start=GRID_PLACE)
        _, points = grid_points([ends])
        self.assertIn(GRID_PLACE, points)

    def test_the_north_end_of_a_long_north_south_piece_is_covered_to_its_full_width(self):
        # At latitude 47 a degree of longitude is 47 miles: 0.5 degrees from the line is
        # 23.6 miles and 0.7 is 33. Near the south end, 25 miles is under 0.42 degrees.
        _, points = grid_points([[(30.0, -99.5), (48.0, -99.5)]])
        row = [longitude for latitude, longitude in points if latitude == 47.0]
        self.assertEqual(row, [-100.0, -99.8, -99.6, -99.4, -99.2, -99.0])

    def test_a_road_of_short_pieces_that_only_just_comes_within_25_miles(self):
        # In from 40 miles away to 24.9 and back out, so the place is in reach for 0.2 miles.
        tenths = [*range(400, 248, -1), *range(249, 401)]
        for north, east in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            with self.subTest(north=north, east=east):
                road = [moved(GRID_PLACE, north * t / 10, east * t / 10) for t in tenths]
                _, points = grid_points([road])
                self.assertIn(GRID_PLACE, points)

    def test_a_new_search_for_places_measures_them_at_once(self):
        # Around the start of the second road, the first has already found every place but a few
        # far ones, which need no measuring for miles. The last piece brings two new places within
        # 25 miles. The road ends there, so they must be measured on that piece.
        first_road = [(36.15, -100.0), (36.15, -98.6)]
        second_road = [(36.14, -98.9), (36.15, -98.9), (36.3, -98.9)]
        _, points = grid_points([first_road, second_road])
        self.assertIn((36.6, -99.0), points)
        self.assertIn((36.6, -98.8), points)

    def test_skipping_far_places_gives_the_same_points_as_measuring_every_one(self):
        for miles_apart in (0.5, 4, 12, 40):
            with self.subTest(miles_apart=miles_apart):
                steps = [step * miles_apart for step in range(round(160 / miles_apart))]
                road = line(*((60 * sin(east / 25), east) for east in steps), start=GRID_PLACE)
                nearby = [
                    (row / 5, column / 5)
                    for row in range(34 * 5, 40 * 5)
                    for column in range(-102 * 5, -95 * 5)
                ]
                expected = [
                    place
                    for place in nearby
                    if any(
                        _miles_to_piece(place, *piece) <= CORRIDOR_MILES for piece in pairwise(road)
                    )
                ]
                self.assertEqual(grid_points([road]), (0.2, expected))

    def test_a_line_along_a_grid_row_has_exactly_these_points(self):
        spacing, points = grid_points([east_west(37.0, columns=2)])
        expected = [(36.8, column / 5) for column in range(-551, -547)]
        expected += [(37.0, column / 5) for column in range(-552, -546)]
        expected += [(37.2, column / 5) for column in range(-551, -547)]
        self.assertEqual(spacing, 0.2)
        self.assertEqual(points, expected)

    def test_a_300_mile_trip_uses_02_and_a_2500_mile_trip_04(self):
        short_spacing, _ = grid_points([line((0, 0), (0, 300))])
        long_spacing, _ = grid_points([line((0, 0), (0, 2500))])
        self.assertEqual((short_spacing, long_spacing), (0.2, 0.4))

    def test_450_points_stay_at_02(self):
        routes = [east_west(35.0, 47), east_west(37.0, 47), east_west(39.0, 48)]
        spacing, points = grid_points(routes)
        self.assertEqual((spacing, len(points)), (0.2, 450))

    def test_451_points_use_04(self):
        # Five lines, so 3 * 137 columns + 5 * 8 = 451 points.
        columns_at = {31.0: 27, 33.0: 27, 35.0: 27, 37.0: 28, 39.0: 28}
        routes = [east_west(latitude, columns) for latitude, columns in columns_at.items()]
        spacing, _ = grid_points(routes)
        self.assertEqual(spacing, 0.4)

    def test_a_third_route_past_450_moves_the_whole_list_to_04(self):
        first_two = [east_west(35.0, 70), east_west(37.0, 70)]
        third = east_west(39.0, 3)
        spacing, points = grid_points(first_two)
        self.assertEqual((spacing, len(points)), (0.2, 436))

        spacing, coarse = grid_points([*first_two, third])

        _, third_alone = grid_points([third])
        every_fine_point = set(points) | set(third_alone)
        self.assertEqual(len(every_fine_point), 453)
        self.assertEqual(spacing, 0.4)
        on_coarse_grid = [p for p in every_fine_point if all(round(v * 5) % 2 == 0 for v in p)]
        self.assertEqual(coarse, sorted(on_coarse_grid))

    def test_points_are_exact_multiples_of_the_spacing(self):
        for miles in (300, 2500):
            with self.subTest(miles=miles):
                spacing, points = grid_points([line((0, 0), (0, miles))])
                for value in (value for point in points for value in point):
                    # round() gives the same number as typing it, with no tail like
                    # 32.800000000000004
                    self.assertEqual(value, round(value, 1))
                    self.assertEqual(round(value / spacing, 6) % 1, 0)

    def test_overlapping_trips_share_the_same_points_without_repeats(self):
        first = line((0, 0), (0, 200))
        second = line((0, 100), (0, 300))
        _, first_points = grid_points([first])
        _, second_points = grid_points([second])
        _, both = grid_points([first, second])
        self.assertTrue(set(first_points) & set(second_points))
        self.assertEqual(both, sorted(set(first_points) | set(second_points)))

    def test_no_lines_and_empty_lines_give_no_points(self):
        self.assertEqual(grid_points([]), (0.2, []))
        self.assertEqual(grid_points([[]]), (0.2, []))

    def test_a_line_with_one_point_gives_the_points_around_it(self):
        _, points = grid_points([[GRID_PLACE]])
        self.assertIn(GRID_PLACE, points)


MIDNIGHT = datetime(2026, 12, 28, tzinfo=UTC)
GUSTS_BY_LEVEL = [None, 10, 30, 40, 50, 60]  # Unknown, Low and so on, with no load


def gusty(levels, **changes):
    """A forecast with a gust for each of these levels, from midnight on. The rest is dry."""
    calm = [0] * len(levels)
    readings = {
        "gust_mph": [GUSTS_BY_LEVEL[int(level)] for level in levels],
        "wind_mph": calm,
        "rain_in": calm,
        "showers_in": calm,
        "snow_in": calm,
    }
    return Forecast(MIDNIGHT, **readings | changes)


class LevelDigitsTest(SimpleTestCase):
    def test_hours_0_24_and_48_use_their_own_forecast_hour(self):
        levels = ["1"] * 72
        levels[3], levels[27], levels[51] = "2", "3", "4"

        digits = level_digits(gusty(levels), MIDNIGHT.replace(hour=3), 0)["overall"]

        self.assertEqual(digits, "2" + "1" * 23 + "3" + "1" * 23 + "4")

    def test_leaving_at_2_20_uses_3_00_at_hour_0(self):
        forecast = gusty("012345" * 12)
        for hour, minute, first in [(2, 20, 3), (3, 0, 3), (3, 1, 4)]:
            with self.subTest(hour=hour, minute=minute):
                depart_at = MIDNIGHT.replace(hour=hour, minute=minute)
                digits = level_digits(forecast, depart_at, 0)["overall"]
                self.assertEqual(len(digits), 49)
                self.assertEqual(digits, ("012345" * 12)[first:][:49])

    def test_the_load_rules_count_in_wind_and_overall(self):
        for gusts, load_lb, level in [
            ("4", 30_000, "4"),
            ("4", 30_001, "5"),
            ("3", 40_000, "3"),
            ("3", 45_000, "4"),
        ]:
            with self.subTest(gusts=gusts, load_lb=load_lb):
                digits = level_digits(gusty(gusts * 49), MIDNIGHT, load_lb)
                self.assertEqual(
                    digits,
                    {
                        "overall": level * 49,
                        "wind": level * 49,
                        "rain": "1" * 49,
                        "snow": "1" * 49,
                    },
                )

    def test_overall_is_the_worst_of_the_three(self):
        forecast = gusty(
            "3111",
            rain_in=[0.2, 0.04, 0.2, 0],
            showers_in=[0, 0.06, 1, 0],
            snow_in=[0.7, 0, 0, 2.5],
        )
        digits = level_digits(forecast, MIDNIGHT, 0)
        self.assertEqual(
            {button: levels[:4] for button, levels in digits.items()},
            {"overall": "3254", "wind": "3111", "rain": "2251", "snow": "2114"},
        )

    def test_missing_wind_is_unknown_in_wind_and_in_overall_unless_rain_is_no_travel(self):
        digits = level_digits(gusty("00", rain_in=[0.04, 1.2]), MIDNIGHT, 0)
        self.assertEqual(
            {button: levels[:2] for button, levels in digits.items()},
            {"overall": "05", "wind": "00", "rain": "15", "snow": "11"},
        )

    def test_missing_showers_or_snow_are_unknown_in_their_own_button_and_in_overall(self):
        digits = level_digits(gusty("11", showers_in=[None, 0], snow_in=[0, None]), MIDNIGHT, 0)
        self.assertEqual(
            {button: levels[:2] for button, levels in digits.items()},
            {"overall": "00", "wind": "11", "rain": "01", "snow": "10"},
        )

    def test_hours_outside_the_forecast_are_unknown(self):
        forecast = gusty("2" * 60)
        for hours, expected in [
            (-49, "0" * 49),
            (-3, "000" + "2" * 46),
            (11, "2" * 49),
            (12, "2" * 48 + "0"),
            (59, "2" + "0" * 48),
            (60, "0" * 49),
        ]:
            with self.subTest(hours=hours):
                depart_at = MIDNIGHT + timedelta(hours=hours)
                digits = level_digits(forecast, depart_at, 0)
                self.assertEqual(digits["overall"], expected)
                self.assertEqual(digits["wind"], expected)
                dry = expected.replace("2", "1")
                self.assertEqual((digits["rain"], digits["snow"]), (dry, dry))

    def test_every_digit_is_the_level_at_that_moment(self):
        forecast = gusty(
            "0123454321" * 6,
            rain_in=[0, None, 0.2, 0.3, 0.6, 1.2] * 10,
            snow_in=[0, 0.7, 1.5, None, 2.5, 3.5, 0] * 8 + [0] * 4,
        )
        for load_lb in [0, 35_000, 45_000]:
            for minute in [0, 20]:
                with self.subTest(load_lb=load_lb, minute=minute):
                    depart_at = MIDNIGHT.replace(hour=5, minute=minute)
                    digits = level_digits(forecast, depart_at, load_lb)
                    readings = [
                        forecast.readings_at(depart_at + timedelta(hours=hour))
                        for hour in range(49)
                    ]
                    expected = {
                        "overall": [level_with_load(each, load_lb) for each in readings],
                        "wind": [wind_level(each.gust_mph, load_lb) for each in readings],
                        "rain": [rain_level(each.rain_in) for each in readings],
                        "snow": [snow_level(each.snow_in) for each in readings],
                    }
                    self.assertEqual(
                        digits,
                        {
                            button: "".join(str(int(level)) for level in levels)
                            for button, levels in expected.items()
                        },
                    )
