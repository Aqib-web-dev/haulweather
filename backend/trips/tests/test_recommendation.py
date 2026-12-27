from dataclasses import replace
from decimal import Decimal
from itertools import pairwise

from django.test import SimpleTestCase

from trips.services.recommendation import (
    as_shown,
    average_text,
    extra_time_texts,
    miles_text,
    missing_text,
    rank_routes,
    recommend,
    route_count_note,
    ruled_out_text,
    score_route,
    short_average_text,
    shown_miles,
    tag_checkpoint_index,
)
from trips.services.risk import Level

HOUR = 3600
UNKNOWN, LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL = Level


def route_at(*miles):
    """A route as the page sends it, with a checkpoint at each of these miles."""
    return {
        "id": "route-1",
        "name": "Route 1",
        "distance_miles": miles[-1],
        "driving_seconds": 12 * HOUR,
        "rest_seconds": 10 * HOUR,
        "checkpoints": [{"mile": mile} for mile in miles],
    }


def score_of(*stretches):
    """The score of a route made of (level, miles) stretches, in order.

    A checkpoint the same short way either side of each change puts the change exactly there.
    """
    reach = min(length for _, length in stretches) / 4
    miles, levels, end = [0], [stretches[0][0]], 0
    for (level, length), (next_level, _) in pairwise(stretches):
        end += length
        miles += [end - reach, end + reach]
        levels += [level, next_level]
    miles.append(end + stretches[-1][1])
    levels.append(stretches[-1][0])
    return score_route(route_at(*miles), levels)


def score(number, hours, *stretches, length=310, **changes):
    """The score of route `number`, which takes `hours` in all. What isn't given is Low."""
    low_miles = length - sum(miles for _, miles in stretches)
    return replace(
        score_of((LOW, low_miles), *stretches),
        route_id=f"route-{number}",
        name=f"Route {number}",
        total_seconds=hours * HOUR,
        **changes,
    )


class ScoreRouteTests(SimpleTestCase):
    def test_each_checkpoint_covers_halfway_to_its_neighbours(self):
        score = score_route(route_at(0, 25, 50, 75, 90), [LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL])

        self.assertEqual(
            score.miles_by_level,
            {UNKNOWN: 0, LOW: 12.5, MODERATE: 25, HIGH: 25, SEVERE: 20, NO_TRAVEL: 7.5},
        )

    def test_the_miles_add_up_to_the_length(self):
        miles = [number * 3.3 for number in range(857)] + [2826.4137]
        levels = [Level(number % 6) for number in range(len(miles))]

        score = score_route(route_at(*miles), levels)

        self.assertAlmostEqual(sum(score.miles_by_level.values()), 2826.4137, places=6)

    def test_keeps_the_id_name_length_and_total_time(self):
        score = score_route(route_at(0, 90), [LOW, LOW])

        self.assertEqual(
            (score.route_id, score.name, score.distance_miles, score.total_seconds),
            ("route-1", "Route 1", 90, 22 * HOUR),
        )

    def test_the_average_is_weighted_by_miles(self):
        for level, weight in [
            (LOW, 1),
            (MODERATE, 2),
            (HIGH, 3),
            (SEVERE, 4),
            (UNKNOWN, 4),
            (NO_TRAVEL, 5),
        ]:
            with self.subTest(level.name):
                self.assertEqual(score_of((level, 10)).average, weight)
        self.assertEqual(score_of((LOW, 75), (MODERATE, 25)).average, 1.25)


class ShownMilesTests(SimpleTestCase):
    def test_zero_under_1_and_whole_miles(self):
        for miles, text in [
            (0, "0"),
            (0.0000005, "<1"),  # the least a checkpoint can cover, half of ROUNDING_MILES
            (0.3, "<1"),
            (0.99, "<1"),
            (1, "1"),
            (1.5, "2"),
            (2.5, "3"),
            (2789.5, "2,790"),
            (0.9999999999999999, "1"),  # a whole mile that the adding up left a hair short
            (2.4999999999999996, "3"),
        ]:
            with self.subTest(miles):
                self.assertEqual(shown_miles(miles), text)

    def test_with_the_word(self):
        for miles, text in [
            (0, "0 miles"),
            (0.4, "<1 mile"),
            (1.2, "1 mile"),
            (1.5, "2 miles"),
        ]:
            with self.subTest(miles):
                self.assertEqual(miles_text(miles), text)
        self.assertEqual(miles_text(1, "Severe"), "1 Severe mile")

    def test_compared_in_the_order_they_are_shown(self):
        for fewer, more in [(0, 0.3), (0.3, 1), (0.7, 1), (0.99, 1.2), (1.4, 1.5), (9, 10)]:
            with self.subTest(fewer=fewer, more=more):
                self.assertLess(as_shown(fewer), as_shown(more))
        for one, other in [(0.3, 0.7), (10.2, 10.4), (0.9999999999999999, 1)]:
            with self.subTest(one=one, other=other):
                self.assertEqual(as_shown(one), as_shown(other))


class AverageTextTests(SimpleTestCase):
    def test_as_shown(self):
        self.assertEqual(score_of((LOW, 75), (MODERATE, 25)).shown_average, Decimal("1.3"))

    def test_always_with_words(self):
        for stretches, words in [
            ([(LOW, 10)], "1.0 of 5, Low"),
            ([(LOW, 75), (MODERATE, 25)], "1.3 of 5, between Low and Moderate"),
            ([(LOW, 50), (MODERATE, 50)], "1.5 of 5, between Low and Moderate"),
            ([(MODERATE, 10)], "2.0 of 5, Moderate"),
            ([(LOW, 4), (MODERATE, 96)], "2.0 of 5, Moderate"),  # 1.96
            ([(SEVERE, 50), (NO_TRAVEL, 50)], "4.5 of 5, between Severe and No Travel"),
            ([(NO_TRAVEL, 10)], "5.0 of 5, No Travel"),
        ]:
            with self.subTest(words):
                score = score_of(*stretches)
                self.assertEqual(average_text(score), f"Average risk {words}")
                self.assertEqual(short_average_text(score), f"average risk {words}")

    def test_exactly_a_quarter_unknown(self):
        score = score_of((LOW, 120), (UNKNOWN, 40))
        words = "risk 1.8 of 5, between Low and Moderate. 40 unknown miles counted as Severe"

        self.assertEqual(average_text(score), f"Average {words}")
        self.assertEqual(short_average_text(score), f"average {words}")

    def test_exactly_a_quarter_unknown_with_uneven_checkpoints(self):
        # Added up as floating point numbers, these come to 0.25000000000000006 of the route.
        miles = (0, 25, 50, 62.562499999999986, 87.58749999999999, 100.1)
        score = score_route(route_at(*miles), [LOW, LOW, LOW, LOW, UNKNOWN, UNKNOWN])

        self.assertEqual(score.unknown_share, 0.25)
        self.assertTrue(average_text(score).startswith("Average risk 1.8 of 5"))

    def test_more_than_a_quarter_unknown(self):
        for stretches in [[(LOW, 74.99), (UNKNOWN, 25.01)], [(UNKNOWN, 160)]]:
            with self.subTest(stretches):
                score = score_of(*stretches)
                self.assertEqual(average_text(score), "Not enough weather data")
                self.assertEqual(short_average_text(score), "Not enough weather data")

    def test_one_unknown_mile_and_less(self):
        for miles, words in [(1, "1 unknown mile"), (0.4, "<1 unknown mile")]:
            with self.subTest(miles):
                text = average_text(score_of((LOW, 100), (UNKNOWN, miles)))
                self.assertTrue(text.endswith(f". {words} counted as Severe"), text)


class MissingTextTests(SimpleTestCase):
    def test_how_much_of_the_route(self):
        self.assertEqual(
            missing_text(score_of((LOW, 270), (UNKNOWN, 40))), "Weather missing for 40 of 310 miles"
        )
        self.assertEqual(
            missing_text(score_of((UNKNOWN, 0.4), (LOW, 0.6))), "Weather missing for <1 of 1 mile"
        )

    def test_nothing_when_nothing_is_missing(self):
        self.assertIsNone(missing_text(score_of((LOW, 10))))


class RankRoutesTests(SimpleTestCase):
    def assert_order(self, *best_first):
        """The same order, whichever way round the routes come in."""
        ids = [each.route_id for each in best_first]
        for scores in [best_first, best_first[::-1]]:
            self.assertEqual([each.route_id for each in rank_routes(list(scores))], ids)

    def test_fewest_severe_miles_even_when_every_later_rule_disagrees(self):
        self.assert_order(
            score(1, 9, (SEVERE, 10), (HIGH, 50), average=2.5),
            score(2, 5, (SEVERE, 11), average=1.1),
        )

    def test_then_fewest_high_miles_even_when_every_later_rule_disagrees(self):
        self.assert_order(
            score(1, 9, (SEVERE, 10), (HIGH, 20), average=2.5),
            score(2, 5, (SEVERE, 10), (HIGH, 21), average=1.1),
        )

    def test_then_lowest_average_even_when_the_time_disagrees(self):
        self.assert_order(
            score(1, 9, (SEVERE, 10), (HIGH, 20), average=1.44),
            score(2, 5, (SEVERE, 10), (HIGH, 20), average=1.45),
        )

    def test_then_shortest_time(self):
        same = [(SEVERE, 10), (HIGH, 20)]
        # Both averages show as 1.5, and a second is enough.
        self.assert_order(
            score(1, 5, *same, average=1.54), score(2, 5 + 1 / HOUR, *same, average=1.46)
        )

    def test_a_full_tie_keeps_the_order_they_came_in(self):
        for numbers in [(1, 2, 3), (3, 1, 2)]:
            ranked = rank_routes([score(number, 5) for number in numbers])
            self.assertEqual([each.route_id for each in ranked], [f"route-{n}" for n in numbers])

    def test_severe_and_high_miles_compare_as_shown(self):
        for level in [SEVERE, HIGH, UNKNOWN]:
            for fewer, more in [(0, 0.3), (0.3, 1), (0.7, 1), (1, 2)]:
                with self.subTest(level.name, fewer=fewer, more=more):
                    self.assert_order(score(1, 9, (level, fewer)), score(2, 5, (level, more)))
            for one, other in [(0.7, 0.3), (10.4, 10.2)]:
                with self.subTest(level.name, one=one, other=other):  # tied, so the time decides
                    self.assert_order(
                        score(1, 5, (level, one), average=1.2),
                        score(2, 9, (level, other), average=1.2),
                    )

    def test_unknown_miles_are_added_to_severe(self):
        self.assert_order(
            score(1, 9, (SEVERE, 14)),
            score(2, 5, (SEVERE, 5), (UNKNOWN, 10)),
        )
        # 10.4 and 10.4 come to 20.8, which shows as 21.
        self.assert_order(
            score(1, 9, (SEVERE, 20)),
            score(2, 5, (SEVERE, 10.4), (UNKNOWN, 10.4)),
        )

    def test_ruled_out_routes_go_last_with_the_fewest_no_travel_miles_first(self):
        self.assert_order(
            score(1, 9, (SEVERE, 300)),
            score(2, 8, (UNKNOWN, 90)),
            score(3, 7, (NO_TRAVEL, 0.3)),
            score(4, 6, (NO_TRAVEL, 1), (UNKNOWN, 90)),
            score(5, 5, (NO_TRAVEL, 12)),
        )

    def test_exactly_a_quarter_unknown_is_allowed(self):
        self.assert_order(
            score(1, 9, (UNKNOWN, 25), length=100), score(2, 5, (UNKNOWN, 25.01), length=100)
        )
        self.assertEqual(recommend([score(1, 9, (UNKNOWN, 25), length=100)]).route_id, "route-1")
        self.assertIsNone(recommend([score(1, 9, (UNKNOWN, 25.01), length=100)]).route_id)


class RecommendTests(SimpleTestCase):
    maxDiff = None

    def assert_reasons(self, scores, best, reasons):
        found = recommend(scores)
        self.assertEqual(found.reasons, reasons)
        self.assertEqual(
            (found.route_id, found.headline), (f"route-{best}", f"Route {best} is recommended")
        )

    def test_the_fastest(self):
        fastest = "It is also the fastest route"
        for name, scores, reasons in [
            ("of two", [score(1, 5), score(2, 6)], [fastest]),
            ("the only route", [score(1, 5, (SEVERE, 40))], [fastest]),
            ("every route ties", [score(1, 5), score(2, 5), score(3, 5)], [fastest]),
            (
                "with miles missing",
                [score(1, 5, (UNKNOWN, 25)), score(2, 6, (SEVERE, 50))],
                [fastest, "Weather is missing for 25 miles of this route"],
            ),
            (
                "with under a mile missing",
                [score(1, 5, (UNKNOWN, 0.4)), score(2, 6, (SEVERE, 50))],
                [fastest, "Weather is missing for <1 mile of this route"],
            ),
        ]:
            with self.subTest(name):
                self.assert_reasons(scores, 1, reasons)

    def test_the_trade_off_against_the_fastest(self):
        longer = "1.5 hours longer than the fastest route"
        ruled_out = "which was ruled out because weather is missing for 90 of its 310 miles"
        end = "with no weather data, which count as Severe"
        ten_more_missing = f"The fastest route has 10 more miles {end}"
        slightly_fewer = (
            "Its Severe miles and miles with no weather data add up to slightly fewer "
            "before rounding"
        )
        for name, fastest, recommended, reasons in [
            (
                "fewer Moderate",
                [(MODERATE, 50)],
                [(MODERATE, 40)],
                [f"{longer}, avoids 10 Moderate miles"],
            ),
            ("one mile", [(SEVERE, 1)], [], [f"{longer}, avoids 1 Severe mile"]),
            (
                "only the worst level is named",
                [(SEVERE, 9), (HIGH, 8), (MODERATE, 7)],
                [],
                [f"{longer}, avoids 9 Severe miles"],
            ),
            (
                "the shown miles are taken away",  # 10.6 - 1.4 is 9.2, but the page shows 11 and 1
                [(HIGH, 10.6)],
                [(HIGH, 1.4)],
                [f"{longer}, avoids 10 High miles"],
            ),
            (
                "none against under 1",
                [(NO_TRAVEL, 0.4)],
                [],
                [f"{longer}, 0 No Travel miles, the fastest route has <1"],
            ),
            (
                "under 1 against more",
                [(HIGH, 12)],
                [(HIGH, 0.4)],
                [f"{longer}, <1 High mile, the fastest route has 12"],
            ),
            (
                "ruled out for No Travel miles",
                [(NO_TRAVEL, 12)],
                [(SEVERE, 40)],
                [f"{longer}, avoids 12 No Travel miles"],
            ),
            (
                "more at a worse level",
                [(HIGH, 8), (UNKNOWN, 10)],
                [(SEVERE, 5)],
                [
                    f"{longer}, avoids 8 High miles, but has 5 more Severe miles",
                    ten_more_missing,
                ],
            ),
            (
                "more at two worse levels",
                [(MODERATE, 8), (UNKNOWN, 10)],
                [(SEVERE, 1), (HIGH, 3)],
                [
                    f"{longer}, avoids 8 Moderate miles, but has 1 more Severe mile "
                    "and 3 more High miles",
                    ten_more_missing,
                ],
            ),
            (
                "under 1 at a worse level",
                [(HIGH, 8), (UNKNOWN, 10)],
                [(SEVERE, 0.4)],
                [
                    f"{longer}, avoids 8 High miles, "
                    "but has <1 Severe mile (the fastest route has 0)",
                    ten_more_missing,
                ],
            ),
            (
                "it is clear which route has more at a worse level",
                [(HIGH, 0.4), (UNKNOWN, 10)],
                [(SEVERE, 5)],
                [
                    f"{longer}, 0 High miles, the fastest route has <1, "
                    "but this route has 5 more Severe miles",
                    ten_more_missing,
                ],
            ),
            (
                "only unknown miles are avoided",
                [(UNKNOWN, 11)],
                [(UNKNOWN, 1)],
                [
                    longer,
                    ten_more_missing,
                    "Weather is missing for 1 mile of this route",
                ],
            ),
            (
                "one unknown mile",
                [(UNKNOWN, 1)],
                [],
                [
                    longer,
                    "The fastest route has 1 more mile "
                    "with no weather data, which counts as Severe",
                ],
            ),
            (
                "under 1 unknown mile",
                [(UNKNOWN, 5)],
                [(UNKNOWN, 0.4)],
                [
                    longer,
                    f"The fastest route has 5 miles {end}",
                    "Weather is missing for <1 mile of this route",
                ],
            ),
            (
                "only unknown miles are avoided, with more at other levels",
                [(UNKNOWN, 10)],
                [(SEVERE, 5), (MODERATE, 3)],
                [
                    f"{longer}, with 5 more Severe miles and 3 more Moderate miles",
                    ten_more_missing,
                ],
            ),
            (
                "avoids Severe miles, but some are unknown",
                [(SEVERE, 50)],
                [(UNKNOWN, 25)],
                [
                    f"{longer}, avoids 50 Severe miles",
                    "Weather is missing for 25 miles of this route",
                ],
            ),
            (
                "fewer Severe and unknown miles, but both show the same",  # 15 against 16 together
                [(SEVERE, 10.4), (UNKNOWN, 5.4)],
                [(SEVERE, 10.2), (UNKNOWN, 5)],
                [
                    longer,
                    slightly_fewer,
                    "Weather is missing for 5 miles of this route",
                ],
            ),
            (
                "the same, but it shows more Severe miles",  # 15 against 16 together again
                [(SEVERE, 10.4), (UNKNOWN, 5.4), (MODERATE, 8)],
                [(SEVERE, 10.6), (UNKNOWN, 4.6)],
                [
                    f"{longer}, avoids 8 Moderate miles, but has 1 more Severe mile",
                    slightly_fewer,
                    "Weather is missing for 5 miles of this route",
                ],
            ),
            (
                "ruled out for missing weather",
                [(UNKNOWN, 90)],
                [(MODERATE, 40)],
                [f"{longer}, {ruled_out}"],
            ),
            (
                "ruled out for missing weather and No Travel miles",
                [(UNKNOWN, 90), (NO_TRAVEL, 12)],
                [(UNKNOWN, 25)],
                [
                    f"{longer}, {ruled_out} and it has 12 No Travel miles",
                    "Weather is missing for 25 miles of this route",
                ],
            ),
        ]:
            with self.subTest(name):
                self.assert_reasons(
                    [score(1, 5, *fastest), score(2, 6.5, *recommended)], 2, reasons
                )

    def test_a_lower_average_is_all_that_is_better(self):
        for name, fastest, recommended, reason in [
            ("the same Moderate", [(MODERATE, 112)], [(MODERATE, 112)], "same Moderate miles"),
            ("more Moderate", [(MODERATE, 112)], [(MODERATE, 122)], "10 more Moderate miles"),
            (
                "under 1 more Moderate",
                [(HIGH, 56)],
                [(HIGH, 56), (MODERATE, 0.4)],
                "<1 Moderate mile (the fastest route has 0)",
            ),
            (
                "no Moderate, so the worst they share",
                [(SEVERE, 30), (HIGH, 11)],
                [(SEVERE, 30), (HIGH, 11)],
                "same Severe miles",
            ),
            ("only High", [(HIGH, 56)], [(HIGH, 56)], "same High miles"),
            ("only unknown", [(UNKNOWN, 37)], [(UNKNOWN, 37)], "same miles with no weather data"),
        ]:
            with self.subTest(name):
                scores = [
                    score(1, 5, *fastest, length=187),
                    score(2, 6.6, *recommended, length=280),
                ]
                missing = [
                    f"Weather is missing for {miles} miles of this route"
                    for level, miles in recommended
                    if level == UNKNOWN
                ]
                self.assert_reasons(
                    scores,
                    2,
                    [f"1.6 hours longer, {reason}, lower average risk (1.4 vs 1.6)", *missing],
                )

    def test_a_difference_in_time_too_small_to_show(self):
        same_time = "About the same time as the fastest route"
        for name, fastest, recommended, reason in [
            ("avoids miles", score(1, 5, (HIGH, 9)), score(2, 5.04), "avoids 9 High miles"),
            ("exactly the same time", score(1, 5, (HIGH, 9)), score(2, 5), "avoids 9 High miles"),
            (
                "a lower average",
                score(1, 5, (MODERATE, 112), length=187),
                score(2, 5.04, (MODERATE, 112), length=280),
                "same Moderate miles, lower average risk (1.4 vs 1.6)",
            ),
            (
                "ruled out",
                score(1, 5, (UNKNOWN, 90)),
                score(2, 5.04),
                "which was ruled out because weather is missing for 90 of its 310 miles",
            ),
        ]:
            with self.subTest(name):
                self.assert_reasons([fastest, recommended], 2, [f"{same_time}, {reason}"])

    def test_the_hours_are_the_ones_beside_the_route(self):
        for hours in [5.04, 5.05, 5.99, 6, 6.25, 27.96]:
            with self.subTest(hours):
                # Above 11 hours of driving, 10 of the hours are rest.
                beside = extra_time_texts([5 * HOUR, (hours - 10 * (hours > 11)) * HOUR])["route-2"]
                (reason,) = recommend([score(1, 5, (HIGH, 9)), score(2, hours)]).reasons
                self.assertEqual(reason, f"{beside} route, avoids 9 High miles")

    def test_the_fastest_is_compared_even_when_it_is_neither_first_nor_second_best(self):
        scores = [score(1, 6, (HIGH, 5)), score(2, 5, (SEVERE, 20)), score(3, 7)]
        self.assert_reasons(
            scores, 3, ["2 hours longer than the fastest route, avoids 20 Severe miles"]
        )

    def test_no_safe_route(self):
        found = recommend(
            [score(1, 5, (NO_TRAVEL, 12)), score(2, 6, (NO_TRAVEL, 0.3), (UNKNOWN, 90))]
        )

        self.assertIsNone(found.route_id)
        self.assertEqual(found.headline, "No safe route for this departure time")
        self.assertEqual(
            found.reasons,
            [
                "Route 2 was ruled out because weather is missing for 90 of its 310 miles "
                "and it has <1 No Travel mile",
                "Route 1 was ruled out because it has 12 No Travel miles",
                "Try another departure time",
            ],
        )

    def test_no_route_for_mixed_reasons(self):
        found = recommend([score(1, 5, (NO_TRAVEL, 1)), score(2, 6, (UNKNOWN, 310), length=310.5)])

        self.assertIsNone(found.route_id)
        self.assertEqual(found.headline, "No route can be recommended")
        self.assertEqual(
            found.reasons,
            [
                "Route 2 was ruled out because weather is missing for 310 of its 311 miles",
                "Route 1 was ruled out because it has 1 No Travel mile",
                "Try another departure time",
            ],
        )


class RuledOutTextTests(SimpleTestCase):
    def test_why(self):
        for stretches, text in [
            ([(NO_TRAVEL, 0.3)], "Ruled out because it has <1 No Travel mile"),
            ([(UNKNOWN, 90)], "Ruled out because weather is missing for 90 of its 310 miles"),
            ([(SEVERE, 300)], None),
        ]:
            with self.subTest(text):
                self.assertEqual(ruled_out_text(score(1, 5, *stretches)), text)


class TagCheckpointTests(SimpleTestCase):
    def route_through(self, *places):
        return {"checkpoints": [{"latitude": north, "longitude": east} for north, east in places]}

    def test_the_middle_of_a_single_route(self):
        for count, middle in [(2, 1), (3, 1), (5, 2), (6, 3)]:
            with self.subTest(count):
                route = self.route_through(*[(40, -100 + step) for step in range(count)])
                self.assertEqual(tag_checkpoint_index(route, []), middle)

    def test_the_furthest_from_the_other_route(self):
        route = self.route_through((40, -100), (40.5, -99), (41, -98), (40.2, -97), (40, -96))
        straight = self.route_through((40, -100), (40, -96))

        self.assertEqual(tag_checkpoint_index(route, [straight]), 2)

    def test_from_the_line_and_not_only_the_other_checkpoints(self):
        # The second is 2 degrees from the nearest checkpoint, but on the line between them.
        route = self.route_through((40, -100), (40, -98), (40.5, -96.5), (40, -96))
        straight = self.route_through((40, -100), (40, -96))

        self.assertEqual(tag_checkpoint_index(route, [straight]), 2)

    def test_the_nearest_of_the_other_routes_counts(self):
        # The second is furthest from the first route, but it is on the second one.
        route = self.route_through((40, -100), (42, -99), (40.5, -98), (40, -97))
        others = [
            self.route_through((40, -100), (40, -97)),
            self.route_through((40, -100), (42, -99), (42, -97), (40, -97)),
        ]
        for order in (others, others[::-1]):
            self.assertEqual(tag_checkpoint_index(route, order), 2)

    def test_the_nearest_piece_of_a_line_counts(self):
        # The middle one is 1 degree from the first piece, though far from the last.
        route = self.route_through((40, -100), (41, -100), (42, -96))
        straight = self.route_through((40, -100), (40, -97), (40, -90))

        self.assertEqual(tag_checkpoint_index(route, [straight]), 2)

    def test_a_degree_east_is_shorter_than_a_degree_north(self):
        # At 48 degrees north, 1.3 degrees east is only 0.87 of a degree north.
        route = self.route_through((47, -100), (48, -98.7), (49.9, -100), (49, -99))
        others = [
            self.route_through((47, -100), (49, -100)),
            self.route_through((49, -100), (49, -99)),
        ]

        self.assertEqual(tag_checkpoint_index(route, others), 2)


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

    def test_on_a_tie_the_first_is_the_fastest(self):
        same = "About the same time as the fastest"
        self.assertEqual(
            self.texts(3, 2, 2), ["1 hour longer than the fastest", "Fastest route", same]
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

    def test_halves_round_up(self):
        self.assertEqual(self.texts(1, 2.25)[1], "1.3 hours longer than the fastest")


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
