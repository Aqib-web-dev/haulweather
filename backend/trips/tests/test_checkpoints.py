from dataclasses import replace
from datetime import UTC, datetime, timedelta
from math import sin

from django.test import SimpleTestCase

from trips.services.checkpoints import (
    Checkpoint,
    arrival_text,
    build_checkpoints,
    checkpoint_miles,
    cover_edges,
    cut_lines,
    find_rests,
    hours_text,
    rest_seconds,
    truck_positions,
)
from trips.services.routes import TruckRoute, choose_backups

HOUR = 3600
DEPART_AT = datetime(2026, 12, 28, 20, 0, tzinfo=UTC)


def straight_route(distance, at_miles, timed, driving_seconds):
    """Points due north, so latitude grows evenly with miles: mile m is at 32 + m / 1000.

    `timed` is {mile: seconds} for the points TomTom gives a time at.
    """
    return TruckRoute(
        points=[(32 + mile / 1000, -97.0) for mile in at_miles],
        progress=[(at_miles.index(mile), seconds) for mile, seconds in timed.items()],
        distance_miles=distance,
        driving_seconds=driving_seconds,
        country_codes={"USA"},
    )


def steady_route(hours, distance=250):
    return straight_route(distance, [0, distance], {}, hours * HOUR)


class CheckpointMilesTests(SimpleTestCase):
    def test_every_interval_and_the_destination(self):
        self.assertEqual(checkpoint_miles(90, 10), [0, 10, 20, 30, 40, 50, 60, 70, 80, 90])
        self.assertEqual(checkpoint_miles(90, 25), [0, 25, 50, 75, 90])
        self.assertEqual(checkpoint_miles(90, 50), [0, 50, 90])

    def test_destination_on_a_multiple_appears_once(self):
        for distance in (100, 100 + 1e-9, 100 - 1e-9):
            with self.subTest(distance):
                self.assertEqual(checkpoint_miles(distance, 25), [0, 25, 50, 75, distance])

    def test_destination_just_past_a_multiple_is_its_own_checkpoint(self):
        self.assertEqual(checkpoint_miles(100.003, 25), [0, 25, 50, 75, 100, 100.003])

    def test_trip_shorter_than_one_interval(self):
        self.assertEqual(checkpoint_miles(7.5, 25), [0, 7.5])


class CoverEdgesTests(SimpleTestCase):
    def test_start_halfway_points_and_end(self):
        self.assertEqual(cover_edges([0, 25, 50, 75, 90]), [0, 12.5, 37.5, 62.5, 82.5, 90])

    def test_only_two_checkpoints(self):
        self.assertEqual(cover_edges([0, 7]), [0, 3.5, 7])


class RestSecondsTests(SimpleTestCase):
    def test_ten_hours_after_every_eleven_passed(self):
        cases = [(0, 0), (10.9, 0), (11, 0), (11.1, 10), (22, 10), (22.1, 20), (33, 20)]
        for driving, rest in [*cases, (41.4, 30)]:
            with self.subTest(driving):
                self.assertEqual(rest_seconds(driving * HOUR), rest * HOUR)

    def test_one_second_over_eleven_hours_gives_a_rest(self):
        self.assertEqual(rest_seconds(11 * HOUR + 1), 10 * HOUR)

    def test_rounding_noise_over_eleven_hours_is_not_over(self):
        for driving in (11, 22, 33):
            with self.subTest(driving):
                noisy = driving * HOUR + 1e-7
                self.assertEqual(rest_seconds(noisy), rest_seconds(driving * HOUR))


class BuildCheckpointsTests(SimpleTestCase):
    def test_slow_part_then_fast_part(self):
        route = straight_route(100, [0, 10, 50, 100], {0: 0, 50: 2 * HOUR, 100: 3 * HOUR}, 3 * HOUR)

        checkpoints = build_checkpoints(route, 25, DEPART_AT)

        self.assertEqual([c.mile for c in checkpoints], [0, 25, 50, 75, 100])
        hours = [c.driving_seconds / HOUR for c in checkpoints]
        for got, expected in zip(hours, [0, 1, 2, 2.5, 3], strict=True):
            self.assertAlmostEqual(got, expected)
        self.assertEqual((checkpoints[1].latitude, checkpoints[1].longitude), (32.025, -97.0))
        self.assertEqual(checkpoints[3].arrive_at, DEPART_AT + timedelta(hours=2.5))

    def test_long_gap_between_two_times_is_filled_by_distance(self):
        # 69.5 miles from 15.25 to 84.75, so mile 50 is halfway through it.
        route = straight_route(
            100,
            [0, 15.25, 20, 84.75, 100],
            {0: 0, 15.25: 1000, 84.75: 6000, 100: 7000},
            7000,
        )

        halfway = build_checkpoints(route, 50, DEPART_AT)[1]

        self.assertAlmostEqual(halfway.driving_seconds, 3500)

    def test_times_missing_at_both_ends(self):
        # The start is at 0 s and the last point is at the route's driving time.
        route = straight_route(100, [0, 40, 60, 100], {40: 4000, 60: 5000}, 9000)

        checkpoints = build_checkpoints(route, 10, DEPART_AT)

        self.assertAlmostEqual(checkpoints[2].driving_seconds, 2000)
        self.assertAlmostEqual(checkpoints[8].driving_seconds, 7000)
        self.assertEqual(checkpoints[-1].driving_seconds, 9000)

    def test_start_is_at_0_s_whatever_time_tomtom_gives_it(self):
        route = straight_route(100, [0, 100], {0: 60, 100: 2 * HOUR}, 2 * HOUR)

        start = build_checkpoints(route, 50, DEPART_AT)[0]

        self.assertEqual((start.driving_seconds, start.arrive_at), (0, DEPART_AT))

    def test_driving_time_replaces_tomtoms_time_on_the_last_point(self):
        route = straight_route(200, [0, 100, 200], {100: 10 * HOUR, 200: 16 * HOUR}, 14 * HOUR)

        near_the_end = build_checkpoints(route, 25, DEPART_AT)[-2]
        (rest,) = find_rests(route, DEPART_AT)

        self.assertEqual(near_the_end.mile, 175)
        self.assertAlmostEqual(near_the_end.driving_seconds, 13 * HOUR)
        self.assertAlmostEqual(rest.mile, 125)

    def test_destination_takes_the_driving_time_over_the_last_known_time(self):
        route = straight_route(100, [0, 100, 100], {100: 7190}, 2 * HOUR)

        destination = build_checkpoints(route, 25, DEPART_AT)[-1]

        self.assertEqual(destination.driving_seconds, 2 * HOUR)

    def test_coordinates_are_rounded_to_4_decimals(self):
        route = TruckRoute(
            points=[(32.123456, -97.987654), (33.000049, -96.000051)],
            progress=[],
            distance_miles=130,
            driving_seconds=2 * HOUR,
            country_codes={"USA"},
        )

        start, *_, end = build_checkpoints(route, 50, DEPART_AT)

        self.assertEqual((start.latitude, start.longitude), (32.1235, -97.9877))
        self.assertEqual((end.latitude, end.longitude), (33.0, -96.0001))

    def test_arrival_includes_the_rests_already_taken(self):
        checkpoints = build_checkpoints(steady_route(25), 10, DEPART_AT)

        arrivals = {c.mile: c.arrive_at - DEPART_AT for c in checkpoints}

        self.assertEqual(arrivals[110], timedelta(hours=11))  # reached before the rest
        self.assertEqual(arrivals[120], timedelta(hours=22))
        self.assertEqual(arrivals[220], timedelta(hours=32))
        self.assertEqual(arrivals[250], timedelta(hours=45))


class CutLinesTests(SimpleTestCase):
    def test_each_piece_ends_halfway_to_the_next_checkpoint(self):
        route = straight_route(100, [0, 10, 20, 60, 100], {}, 2 * HOUR)

        lines = cut_lines(route, build_checkpoints(route, 25, DEPART_AT))

        # Checkpoints at 0, 25, 50, 75 and 100, on a straight road.
        self.assertEqual(
            lines,
            [
                [(32.0, -97.0), (32.0125, -97.0)],
                [(32.0125, -97.0), (32.0375, -97.0)],
                [(32.0375, -97.0), (32.0625, -97.0)],
                [(32.0625, -97.0), (32.0875, -97.0)],
                [(32.0875, -97.0), (32.1, -97.0)],
            ],
        )

    def test_bends_stay_in_the_piece_they_belong_to(self):
        # The corners are at about mile 35 and mile 95. The cuts are at 25, 75, 125 and 175.
        corners = [(32.5, -97.0), (32.5, -96.0)]
        points = [(32.0, -97.0), *corners, (34.0, -96.0)]
        route = TruckRoute(points, [], 200, 4 * HOUR, {"USA"})

        lines = cut_lines(route, build_checkpoints(route, 50, DEPART_AT))

        self.assertEqual([len(line) for line in lines], [2, 3, 3, 2, 2])
        self.assertEqual([lines[1][1], lines[2][1]], corners)
        self.assertEqual([line[-1] for line in lines[:-1]], [line[0] for line in lines[1:]])

    def test_a_cut_exactly_on_a_point_of_the_route(self):
        route = straight_route(100, [0, 25, 75, 100], {}, 2 * HOUR)

        lines = cut_lines(route, build_checkpoints(route, 50, DEPART_AT))

        self.assertEqual(
            lines,
            [
                [(32.0, -97.0), (32.025, -97.0)],
                [(32.025, -97.0), (32.075, -97.0)],
                [(32.075, -97.0), (32.1, -97.0)],
            ],
        )

    def test_cuts_are_rounded_to_5_decimals(self):
        route = TruckRoute([(32.0, -97.0), (32.0, -96.0)], [], 58.6, HOUR, {"USA"})

        lines = cut_lines(route, build_checkpoints(route, 10, DEPART_AT))

        cut = lines[0][-1]
        self.assertEqual(cut, (32.0, round(-97 + 5 / 58.6, 5)))
        self.assertEqual(lines[1][0], cut)

    def test_the_joined_pieces_choose_the_same_backups_as_the_full_route(self):
        # Winding roads about 350 miles long. The other leaves for its last 16% or 24%.
        def winding(leaves_at=1.0):
            return [
                (
                    32 + 0.03 * sin(index / 40) + 3 * max(0, index / 6000 - leaves_at),
                    -97 + index / 1000,
                )
                for index in range(6001)
            ]

        kept = TruckRoute(winding(), [], 350, 6 * HOUR, {"USA"})
        pieces = cut_lines(kept, build_checkpoints(kept, 10, DEPART_AT))
        joined = replace(kept, points=[point for piece in pieces for point in piece])

        self.assertLess(len(joined.points), len(kept.points) / 5)
        for leaves_at, is_chosen in [(0.84, False), (0.76, True)]:
            with self.subTest(leaves_at):
                backup = TruckRoute(winding(leaves_at), [], 350, 6 * HOUR, {"USA"})
                chosen = [backup] if is_chosen else []
                self.assertEqual(choose_backups([backup], [kept]), chosen)
                self.assertEqual(choose_backups([backup], [joined]), chosen)


class FindRestsTests(SimpleTestCase):
    def test_rests_where_driving_reaches_11_and_22_hours(self):
        rests = find_rests(steady_route(25), DEPART_AT)

        self.assertEqual(
            [(rest.latitude, rest.longitude) for rest in rests], [(32.11, -97.0), (32.22, -97.0)]
        )
        self.assertEqual(
            [rest.start_at - DEPART_AT for rest in rests],
            [timedelta(hours=11), timedelta(hours=32)],
        )
        self.assertAlmostEqual(rests[0].mile, 110)
        self.assertAlmostEqual(rests[1].mile, 220)

    def test_rest_is_placed_using_the_known_times(self):
        route = straight_route(200, [0, 100, 200], {100: 10 * HOUR}, 14 * HOUR)

        (rest,) = find_rests(route, DEPART_AT)

        self.assertAlmostEqual(rest.mile, 125)
        self.assertEqual(rest.latitude, 32.125)

    def test_number_of_rests_matches_the_rest_time(self):
        for driving in (10.9, 11, 11.1, 22, 22.1, 33, 33.1, 41.4):
            with self.subTest(driving):
                route = steady_route(driving)
                destination = build_checkpoints(route, 25, DEPART_AT)[-1]
                rested = destination.arrive_at - DEPART_AT - timedelta(hours=driving)

                self.assertEqual(rested, timedelta(seconds=rest_seconds(driving * HOUR)))
                self.assertEqual(rested, len(find_rests(route, DEPART_AT)) * timedelta(hours=10))


class TruckPositionsTests(SimpleTestCase):
    def positions(self, route):
        positions = truck_positions(route, find_rests(route, DEPART_AT), DEPART_AT)
        self.assertEqual(len(positions), 49)
        return positions

    def test_waits_at_the_start_drives_by_the_known_times_and_stays_at_the_end(self):
        """100 miles in 2 hours, then 60 miles in 3."""
        timed = {0: 0, 100: 2 * HOUR, 160: 5 * HOUR}
        route = straight_route(160, [0, 30, 100, 160], timed, 5 * HOUR)

        positions = self.positions(route)

        self.assertEqual(
            positions[:6],
            [[-97, 32], [-97, 32.05], [-97, 32.1], [-97, 32.12], [-97, 32.14], [-97, 32.16]],
        )
        self.assertEqual(positions[6:], [[-97, 32.16]] * 43)

    def test_stays_in_one_place_for_each_whole_rest(self):
        """10 miles an hour, so the rests are at miles 110 and 220, between checkpoints."""
        positions = self.positions(steady_route(hours=25))

        self.assertEqual(positions[10], [-97, 32.1])
        self.assertEqual(positions[11:22], [[-97, 32.11]] * 11)  # both ends of the 10 hours
        self.assertEqual(positions[22], [-97, 32.12])
        self.assertEqual(positions[31], [-97, 32.21])
        self.assertEqual(positions[32:43], [[-97, 32.22]] * 11)
        self.assertEqual(positions[43:], [[-97, 32.23], [-97, 32.24], *[[-97, 32.25]] * 4])

    def test_is_at_each_checkpoint_when_it_arrives(self):
        route = steady_route(hours=30, distance=300)
        positions = self.positions(route)
        checked = 0
        for checkpoint in build_checkpoints(route, 10, DEPART_AT):
            hour = (checkpoint.arrive_at - DEPART_AT) / timedelta(hours=1)
            if hour <= 48:
                self.assertEqual(
                    positions[int(hour)], [checkpoint.longitude, checkpoint.latitude], hour
                )
                checked += 1
        self.assertEqual(checked, 29)  # hours 0 to 11, 22 to 32 and 43 to 48

    def test_is_at_the_end_on_arrival_when_an_earlier_point_has_the_same_time(self):
        route = straight_route(100, [0, 90, 100], {90: HOUR}, HOUR)

        self.assertEqual(self.positions(route)[1], [-97, 32.1])

    def test_is_still_driving_or_resting_when_the_slider_ends(self):
        self.assertEqual(self.positions(steady_route(hours=50, distance=500))[48], [-97, 32.28])


class TextTests(SimpleTestCase):
    def test_hours(self):
        self.assertEqual(hours_text(8 * HOUR), "8 h")
        self.assertEqual(hours_text(41.4 * HOUR), "41.4 h")
        self.assertEqual(hours_text(7.96 * HOUR), "8 h")
        self.assertEqual(hours_text(0), "0 h")

    def test_half_a_tenth_of_an_hour_rounds_up(self):
        self.assertEqual(hours_text(1.25 * HOUR), "1.3 h")
        self.assertEqual(hours_text(1.45 * HOUR), "1.5 h")  # held as a hair under 1.45
        self.assertEqual(hours_text(5220 - 0.000001), "1.5 h")  # arrivals are to the microsecond

    def test_each_arrival_uses_the_zone_at_the_checkpoint(self):
        route = TruckRoute(
            points=[(32.7767, -96.797), (31.7619, -106.485)],  # Dallas, El Paso
            progress=[],
            distance_miles=636,
            driving_seconds=9 * HOUR,
            country_codes={"USA"},
        )

        start, *_, end = build_checkpoints(route, 50, DEPART_AT)

        self.assertEqual(arrival_text(start, DEPART_AT), "Mon 2:00 PM CST, 0 h after departure")
        self.assertEqual(arrival_text(end, DEPART_AT), "Mon 10:00 PM MST, 9 h after departure")

    def test_clocks_going_forward_during_the_trip(self):
        depart_at = datetime(2027, 3, 14, 2, 0, tzinfo=UTC)  # 8 PM on 13 March in Dallas
        arrive_at = depart_at + timedelta(hours=10)
        checkpoint = Checkpoint(500, 32.7767, -96.797, 10 * HOUR, arrive_at)

        self.assertEqual(
            arrival_text(checkpoint, depart_at), "Sun 7:00 AM CDT, 10 h after departure"
        )

    def test_the_day_is_the_one_at_the_checkpoint(self):
        """1:24 AM on Tuesday in New York is still Monday in Dallas, and Tuesday in UTC."""
        arrive_at = datetime(2026, 12, 29, 6, 24, tzinfo=UTC)
        depart_at = arrive_at - timedelta(hours=10)
        for place, text in [
            ((40.7128, -74.006), "Tue 1:24 AM EST"),
            ((32.7767, -96.797), "Tue 12:24 AM CST"),
            ((39.7392, -104.9903), "Mon 11:24 PM MST"),
        ]:
            with self.subTest(text=text):
                checkpoint = Checkpoint(500, *place, 10 * HOUR, arrive_at)

                self.assertEqual(
                    arrival_text(checkpoint, depart_at), f"{text}, 10 h after departure"
                )
