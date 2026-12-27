from math import cos, radians

from django.test import SimpleTestCase

from trips.services.heatmap import grid_points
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
