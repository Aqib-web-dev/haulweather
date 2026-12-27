from itertools import pairwise
from math import cos, degrees, hypot, radians, sin

from django.test import SimpleTestCase

from trips.clients.tomtom import Place
from trips.services.routes import (
    EARTH_RADIUS_MILES,
    TruckRoute,
    backup_circles,
    choose_backups,
    cumulative_miles,
    different_share,
    distance_miles,
    simplify,
    squared_degrees_apart,
    stays_in_us,
)

START = (37.0, -100.0)
SOUTH_MIDDLE_AND_NORTH = (25.0, 37.0, 49.0)
METRES_PER_MILE = 1609.344
HOUR = 3600


def moved(point, north=0.0, east=0.0):
    """The point that many miles north, and then that many miles east."""
    latitude = point[0] + degrees(north / EARTH_RADIUS_MILES)
    return latitude, point[1] + degrees(east / EARTH_RADIUS_MILES / cos(radians(latitude)))


def line(*miles_north_and_east, start=START):
    return [moved(start, north, east) for north, east in miles_north_and_east]


def truck_route(points, hours=10, miles=100.0, countries=("USA",)):
    return TruckRoute(
        points=points,
        progress=[(0, 0), (len(points) - 1, hours * HOUR)],
        distance_miles=miles,
        driving_seconds=hours * HOUR,
        country_codes=set(countries),
    )


def metres_to_line(point, simplified):
    """Measured on a flat map centred on the point, which is right for short distances."""

    def metres_from_point(other):
        north = radians(other[0] - point[0]) * EARTH_RADIUS_MILES * METRES_PER_MILE
        east = radians(other[1] - point[1]) * EARTH_RADIUS_MILES * METRES_PER_MILE
        return north, east * cos(radians(point[0]))

    distances = []
    for (a_north, a_east), (b_north, b_east) in pairwise(map(metres_from_point, simplified)):
        north, east = b_north - a_north, b_east - a_east
        along = -(a_north * north + a_east * east) / (north**2 + east**2)
        along = min(1, max(0, along))
        distances.append(hypot(a_north + along * north, a_east + along * east))
    return min(distances)


class CumulativeMilesTests(SimpleTestCase):
    def test_distances_are_scaled_to_tomtoms_length(self):
        route = truck_route(line((0, 0), (10, 0), (10, 0), (30, 0)), miles=33.3)
        miles = cumulative_miles(route)
        for actual, expected in zip(miles, [0, 11.1, 11.1, 33.3], strict=True):
            self.assertAlmostEqual(actual, expected, places=6)
        self.assertEqual(miles[-1], 33.3)

    def test_a_routes_miles_are_worked_out_once(self):
        route = truck_route(line((0, 0), (10, 0)), miles=10)
        self.assertEqual(route.miles, cumulative_miles(route))
        self.assertIs(route.miles, route.miles)

    def test_routes_with_no_length(self):
        for points in ([], [START], [START, START]):
            with self.subTest(points=len(points)):
                route = truck_route(points, miles=0.0)
                self.assertEqual(cumulative_miles(route), [0.0] * len(points))


class SimplifyTests(SimpleTestCase):
    def test_every_original_point_is_within_100_metres(self):
        winding = line(*((i / 20, 5 * sin(i / 90) + 0.05 * sin(i / 3)) for i in range(2000)))
        simplified = simplify(winding)
        self.assertLess(len(simplified), 200)
        self.assertEqual((simplified[0], simplified[-1]), (winding[0], winding[-1]))
        self.assertLessEqual(max(metres_to_line(point, simplified) for point in winding), 100)

    def test_the_farthest_point_is_the_one_squared_degrees_apart_gives(self):
        # `simplify` has the same sums written out, and always keeps the farthest bend.
        for number in range(200):
            bends = [(sin(number + i) * 3, i + cos(number * i)) for i in range(1, 9)]
            road = line((0, 0), *bends, (0, 10))
            middle = road[1:-1]
            apart = [
                squared_degrees_apart(point, road[0], road[-1], cos(radians(point[0])))
                for point in middle
            ]
            with self.subTest(number=number):
                self.assertIn(middle[apart.index(max(apart))], simplify(road))

    def test_a_straight_road_keeps_only_its_ends(self):
        road = line(*((i, 0) for i in range(101)))
        self.assertEqual(simplify(road), [road[0], road[100]])

    def test_a_bend_is_dropped_at_90_metres_and_kept_at_110(self):
        directions = {"north": (1, 0), "east": (0, 1), "north-east": (0.6, 0.8)}
        for latitude in SOUTH_MIDDLE_AND_NORTH:
            for name, (north, east) in directions.items():
                for metres, points_left in ((90, 2), (110, 3)):
                    with self.subTest(latitude=latitude, road=name, metres=metres):
                        aside = metres / METRES_PER_MILE
                        road = line(
                            (0, 0),
                            (north - aside * east, east + aside * north),
                            (2 * north, 2 * east),
                            start=(latitude, -100.0),
                        )
                        self.assertEqual(len(simplify(road)), points_left)

    def test_a_bend_near_the_north_end_of_a_very_long_road(self):
        # A degree of longitude is a quarter shorter at the bend than at the start.
        for metres, points_left in ((90, 2), (110, 3)):
            with self.subTest(metres=metres):
                bend = moved((48.5, -100.0), 0, metres / METRES_PER_MILE)
                road = [(25.0, -100.0), bend, (49.0, -100.0)]
                self.assertEqual(len(simplify(road)), points_left)

    def test_a_road_that_goes_past_its_end_and_comes_back(self):
        road = line((0, 0), (2, 0), (1, 0))
        self.assertEqual(simplify(road), road)

    def test_a_loop_back_to_the_start(self):
        loop = line((0, 0), (1, 0), (2, 0), (2, 2), (0, 2), (0, 1), (0, 0))
        self.assertEqual(simplify(loop), [loop[0], loop[2], loop[3], loop[4], loop[6]])

    def test_a_road_that_would_be_too_deep_for_recursion(self):
        zigzag = line(*((i, i * (-1) ** i) for i in range(1500)), start=(30.0, -100.0))
        self.assertEqual(simplify(zigzag), zigzag)

    def test_very_short_lines(self):
        for points in ([], [START], [START, START], [START, START, START]):
            with self.subTest(points=len(points)):
                self.assertEqual(simplify(points), points[:2])


class DifferentShareTests(SimpleTestCase):
    def test_the_same_line_is_not_different(self):
        bends = [(0, 0), (10, 3), (12, 20), (40, 21)]
        road = line(*bends)
        self.assertEqual(different_share(road, road), 0)
        self.assertEqual(different_share(road, road[::-1]), 0)

    def test_the_limit_is_half_a_mile(self):
        directions = {"north": (1, 0), "east": (0, 1), "north-east": (0.6, 0.8)}
        for latitude in SOUTH_MIDDLE_AND_NORTH:
            for name, (north, east) in directions.items():
                for miles_away, share in ((0.4, 0), (0.49, 0), (0.51, 1), (0.6, 1)):
                    for side in (1, -1):
                        with self.subTest(
                            latitude=latitude, road=name, miles_away=miles_away, side=side
                        ):
                            aside = miles_away * side
                            start = (latitude, -100.0)
                            road = line((0, 0), (20 * north, 20 * east), start=start)
                            beside = [moved(p, -aside * east, aside * north) for p in road]
                            self.assertEqual(different_share(beside, road), share)

    def test_a_long_gap_in_the_candidate_does_not_hide_a_difference(self):
        # Both ends are on the other road, which goes round two sides of a 3-4-5 triangle.
        # Near the ends, 0.5 / 0.8 and 0.5 / 0.6 miles are within half a mile of it.
        straight = line((0, 0), (30, 40))
        around = line((0, 0), (30, 0), (30, 40))
        self.assertAlmostEqual(different_share(straight, around), 48.54 / 50, delta=0.01)

    def test_a_long_gap_in_the_other_line_does_not_invent_a_difference(self):
        ends = line((0, 0), (200, 300))
        (south, west), (north, east) = ends
        many = [
            (south + (north - south) * i / 2000, west + (east - west) * i / 2000)
            for i in range(2001)
        ]
        self.assertEqual(different_share(many, ends), 0)
        self.assertEqual(different_share(ends, many), 0)
        self.assertEqual(different_share([moved(p, 0.5, -0.5) for p in many], ends), 1)

    def test_miles_count_and_not_points(self):
        # 200 points on the shared 10 miles, then one gap of 30.5 miles, 30 of them different.
        shared = [(9.5 * i / 200, 0) for i in range(201)]
        candidate = line(*shared, (9.5, 30.5))
        self.assertAlmostEqual(different_share(candidate, line((0, 0), (50, 0))), 0.75, places=6)

    def test_lines_with_no_length(self):
        road = line((0, 0), (10, 0))
        far_away = moved(START, 0, 5)
        self.assertEqual(different_share([], road), 0)
        self.assertEqual(different_share(road, []), 1)
        self.assertEqual(different_share([START], road), 0)
        self.assertEqual(different_share([START, START], [START, START]), 0)
        self.assertEqual(different_share([START], [START]), 0)
        self.assertEqual(different_share([far_away, far_away], road), 1)
        self.assertEqual(different_share(line((0, 0), (0, 0), (10, 0), (10, 0)), road), 0)


class BackupCirclesTests(SimpleTestCase):
    def trip(self, kilometres, north=1.0, east=0.0, latitude=30.0):
        miles = kilometres * 1000 / METRES_PER_MILE
        start = (latitude, -100.0)
        ends = [start, moved(start, miles * north, miles * east)]
        return [Place("Sample Town", *end, "TX") for end in ends]

    def test_centres_and_radius_of_a_1000_km_trip(self):
        origin, destination = self.trip(1000)
        middle = ((origin.latitude + destination.latitude) / 2, -100.0)
        circles = backup_circles(origin, destination)
        self.assertEqual(len(circles), 2)
        for latitude, longitude, radius_m in circles:
            kilometres_out = distance_miles(middle, (latitude, longitude)) * METRES_PER_MILE / 1000
            self.assertAlmostEqual(kilometres_out, 120, places=3)
            self.assertAlmostEqual(radius_m, 40_000, places=3)
        self.assertEqual({longitude > -100 for _, longitude, _ in circles}, {True, False})

    def test_radius_limits(self):
        for kilometres, radius_m in ((30, 2_000), (4_000, 135_000)):
            with self.subTest(kilometres=kilometres):
                circles = backup_circles(*self.trip(kilometres, latitude=20.0))
                self.assertEqual([circle[2] for circle in circles], [radius_m, radius_m])

    def test_a_right_angle_on_the_ground(self):
        # In raw degrees this would be far off, because the trip is diagonal and in the north.
        origin, destination = self.trip(100, north=0.6, east=0.8, latitude=47.0)
        ends = [(place.latitude, place.longitude) for place in (origin, destination)]
        circles = backup_circles(origin, destination)
        for latitude, longitude, _ in circles:
            for end in ends:
                kilometres = distance_miles(end, (latitude, longitude)) * METRES_PER_MILE / 1000
                self.assertAlmostEqual(kilometres, hypot(50, 12), delta=0.3)
        first, second = (circle[:2] for circle in circles)
        self.assertAlmostEqual(
            distance_miles(first, second) * METRES_PER_MILE / 1000, 24, delta=0.1
        )

    def test_a_trip_with_no_length_has_no_sides(self):
        origin, _ = self.trip(0)
        self.assertEqual(backup_circles(origin, origin), [])


class ChooseBackupsTests(SimpleTestCase):
    first = truck_route(line((0, 0), (600, 0)), hours=10)

    def leaving_first(self, different_miles, hours=10, countries=("USA",), side=1):
        """500 miles long. It leaves the first route, and is different half a mile later."""
        aside = different_miles + 0.5
        points = line((0, 0), (500 - aside, 0), (500 - aside, side * aside))
        return truck_route(points, hours, countries=countries)

    def test_at_least_20_percent_different(self):
        dropped, kept = self.leaving_first(99.5), self.leaving_first(100)
        self.assertEqual(different_share(dropped.points, self.first.points), 0.199)
        self.assertEqual(different_share(kept.points, self.first.points), 0.2)
        self.assertEqual(choose_backups([dropped], [self.first]), [])
        self.assertEqual(choose_backups([kept], [self.first]), [kept])

    def test_longest_driving_time(self):
        # (fastest, backup, kept?): 50% longer up to 12 hours, then 6 hours longer.
        cases = [
            (10, 15, True),
            (10, 15.01, False),
            (12, 18, True),
            (12, 18.01, False),
            (20, 26, True),
            (20, 26.1, False),
        ]
        for fastest_hours, hours, is_kept in cases:
            with self.subTest(fastest=fastest_hours, hours=hours):
                first = truck_route(self.first.points, fastest_hours)
                backup = self.leaving_first(200, hours)
                self.assertEqual(choose_backups([backup], [first]), [backup] if is_kept else [])

    def test_time_is_compared_with_the_fastest_tomtom_route(self):
        slower_first = truck_route(line((0, 0), (0, -500)), hours=14)
        backup = self.leaving_first(200, hours=15.1)
        self.assertEqual(choose_backups([backup], [slower_first, self.first]), [])

        # A faster backup doesn't tighten the limit for the next one.
        fast, slow = self.leaving_first(200, hours=6), self.leaving_first(200, 15, side=-1)
        self.assertEqual(choose_backups([fast, slow], [self.first]), [fast, slow])

    def test_the_third_route_must_differ_from_the_second(self):
        # Their side roads are 0.3 miles apart.
        second, nearly_second = self.leaving_first(200, 11), self.leaving_first(200.3, 12)
        other_side = self.leaving_first(200, 13, side=-1)
        self.assertEqual(choose_backups([second, nearly_second], [self.first]), [second])
        self.assertEqual(
            choose_backups([second, nearly_second, other_side], [self.first]),
            [second, other_side],
        )

    def test_it_must_differ_from_every_first_route(self):
        also_first = self.leaving_first(200)
        self.assertEqual(
            choose_backups([self.leaving_first(200, 11)], [self.first, also_first]), []
        )

    def test_the_faster_one_is_checked_first_and_it_stops_at_three(self):
        slow, fast = self.leaving_first(200, 12), self.leaving_first(200, 11, side=-1)
        candidates, kept = [slow, fast], [self.first]
        self.assertEqual(choose_backups(candidates, kept), [fast, slow])
        self.assertEqual((candidates, kept), ([slow, fast], [self.first]))

        west = truck_route(line((0, 0), (0, -500)))
        self.assertEqual(choose_backups(candidates, [self.first, west]), [fast])
        self.assertEqual(choose_backups(candidates, [self.first, west, west]), [])

    def test_a_backup_that_leaves_the_us_is_dropped(self):
        for countries in (("USA", "CAN"), ("USA", "MEX"), ()):
            with self.subTest(countries=countries):
                abroad = self.leaving_first(200, 10, countries)
                backup = self.leaving_first(200, 11)
                self.assertEqual(choose_backups([abroad, backup], [self.first]), [backup])

    def test_nothing_to_choose_from(self):
        self.assertEqual(choose_backups([], [self.first]), [])
        self.assertEqual(choose_backups([self.leaving_first(200)], []), [])


class StaysInUsTests(SimpleTestCase):
    def test_only_the_us(self):
        cases = [
            (("USA",), True),
            (("USA", "CAN"), False),
            (("USA", "MEX"), False),
            (("CAN",), False),
            ((), False),
        ]
        for countries, expected in cases:
            with self.subTest(countries=countries):
                route = truck_route([START], countries=countries)
                self.assertIs(stays_in_us(route), expected)
