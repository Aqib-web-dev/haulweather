"""The routes' totals against each other, which route to recommend and why, and the wording.

Also where the map's "Recommended" tag goes.
"""

from dataclasses import dataclass
from decimal import Decimal
from itertools import pairwise
from math import cos, inf, radians

from trips.services.checkpoints import cover_edges, half_up, hours_number, rest_seconds
from trips.services.risk import Level, level_name
from trips.services.routes import MOST_ROUTES, Point, squared_degrees_apart

MOST_UNKNOWN_SHARE = 0.25
NOT_ENOUGH_WEATHER = "Not enough weather data"
UNDER_1_MILE = Decimal("0.5")  # stands for "<1", between 0 and 1
# The levels a reason can name, worst first. Low miles are never a reason.
NAMED_LEVELS = (Level.NO_TRAVEL, Level.SEVERE, Level.HIGH, Level.MODERATE)


@dataclass(frozen=True)
class RouteScore:
    route_id: str
    name: str  # such as "Route 1"
    distance_miles: float
    total_seconds: float  # driving and rest
    miles_by_level: dict[Level, float]  # every level, in exact miles
    average: float  # from 1 to 5, not rounded, with unknown miles counted as Severe
    unknown_share: float  # from 0 to 1

    @property
    def has_enough_weather(self) -> bool:
        return self.unknown_share <= MOST_UNKNOWN_SHARE

    @property
    def shown_average(self) -> Decimal:
        """Only for a route that has enough weather."""
        return half_up(self.average, 1)

    @property
    def is_ruled_out(self) -> bool:
        """In exact miles, so even 0.3 No Travel miles is too much."""
        return self.miles_by_level[Level.NO_TRAVEL] > 0 or not self.has_enough_weather

    @property
    def shown_severe_and_unknown(self) -> Decimal:
        return as_shown(self.miles_by_level[Level.SEVERE] + self.miles_by_level[Level.UNKNOWN])

    def shown(self, level: Level) -> Decimal:
        return as_shown(self.miles_by_level[level])


@dataclass(frozen=True)
class Recommendation:
    route_id: str | None  # None when every route is ruled out
    headline: str
    reasons: list[str]


def score_route(route: dict, levels: list[Level]) -> RouteScore:
    """The totals of a route as the page sends it, with the level at each of its checkpoints."""
    edges = cover_edges([checkpoint["mile"] for checkpoint in route["checkpoints"]])
    miles_by_level = dict.fromkeys(Level, 0.0)
    for level, (start, end) in zip(levels, pairwise(edges), strict=True):
        miles_by_level[level] += end - start
    covered = sum(miles_by_level.values())
    weighted = sum(
        miles * (Level.SEVERE if level == Level.UNKNOWN else level)
        for level, miles in miles_by_level.items()
    )
    return RouteScore(
        route_id=route["id"],
        name=route["name"],
        distance_miles=route["distance_miles"],
        total_seconds=route["driving_seconds"] + route["rest_seconds"],
        miles_by_level=miles_by_level,
        average=weighted / covered,
        # Rounded only to drop floating point noise, so exactly a quarter stays a quarter.
        unknown_share=round(miles_by_level[Level.UNKNOWN] / covered, 9),
    )


def as_shown(miles: float) -> Decimal:
    """Miles that compare in the order we show them: 0, then "<1", then 1, 2, 3 and so on.

    Miles that are already as shown stay the same.
    """
    # To 6 places first, so a whole mile that adding up left a hair short isn't "<1".
    if 0 < half_up(miles, 6) < 1:
        return UNDER_1_MILE
    return half_up(miles, 0)


def shown_miles(miles: float) -> str:
    """Such as "0", "<1" or "2,790"."""
    shown = as_shown(miles)
    return "<1" if shown == UNDER_1_MILE else f"{shown:,}"


def miles_text(miles: float, kind: str = "") -> str:
    """Such as "<1 mile", or "40 unknown miles" for the kind "unknown"."""
    number = shown_miles(miles)
    word = "mile" if number in ("1", "<1") else "miles"
    return f"{number} {kind} {word}" if kind else f"{number} {word}"


def short_average_text(score: RouteScore) -> str:
    """For the summary on the map, where it follows the time and the miles."""
    if not score.has_enough_weather:
        return NOT_ENOUGH_WEATHER
    shown = score.shown_average
    lower = int(shown)
    words = level_name(Level(lower))
    if shown != lower:
        words = f"between {words} and {level_name(Level(lower + 1))}"
    text = f"average risk {shown} of 5, {words}"
    unknown = score.miles_by_level[Level.UNKNOWN]
    if shown_miles(unknown) == "0":
        return text
    return f"{text}. {miles_text(unknown, 'unknown')} counted as Severe"


def average_text(score: RouteScore) -> str:
    """The same words for the full summary, starting with a capital letter."""
    text = short_average_text(score)
    return text[0].upper() + text[1:]


def missing_text(score: RouteScore) -> str | None:
    unknown = score.miles_by_level[Level.UNKNOWN]
    if shown_miles(unknown) == "0":
        return None
    return f"Weather missing for {shown_miles(unknown)} of {miles_text(score.distance_miles)}"


def _why_ruled_out(score: RouteScore) -> str:
    """To go after "because"."""
    reasons = []
    if not score.has_enough_weather:
        unknown = shown_miles(score.miles_by_level[Level.UNKNOWN])
        reasons.append(
            f"weather is missing for {unknown} of its {miles_text(score.distance_miles)}"
        )
    if score.miles_by_level[Level.NO_TRAVEL] > 0:
        reasons.append(f"it has {miles_text(score.miles_by_level[Level.NO_TRAVEL], 'No Travel')}")
    return " and ".join(reasons)


def ruled_out_text(score: RouteScore) -> str | None:
    return f"Ruled out because {_why_ruled_out(score)}" if score.is_ruled_out else None


def route_id(number: int) -> str:
    return f"route-{number}"


def _fastest_index(total_seconds: list[float]) -> int:
    """The first of the shortest times, so the texts never disagree on which route is fastest."""
    return total_seconds.index(min(total_seconds))


def _hours_longer(seconds: float) -> str | None:
    """Such as "1.5 hours longer". None when it would say 0 hours."""
    hours = hours_number(seconds)
    return None if hours == "0" else f"{hours} hour{'' if hours == '1' else 's'} longer"


def _longer_than_fastest(seconds: float) -> str:
    longer = _hours_longer(seconds)
    return f"{longer} than the fastest" if longer else "About the same time as the fastest"


def extra_time_texts(driving_seconds: list[float]) -> dict[str, str]:
    """For every route in order, how much longer it takes than the fastest, rests included."""
    totals = [driving + rest_seconds(driving) for driving in driving_seconds]
    fastest = _fastest_index(totals)
    return {
        route_id(index + 1): "Fastest route"
        if index == fastest
        else _longer_than_fastest(total - totals[fastest])
        for index, total in enumerate(totals)
    }


def rank_routes(scores: list[RouteScore]) -> list[RouteScore]:
    """Best first. A full tie keeps the order the routes came in."""

    def rank(score: RouteScore) -> tuple:
        if score.is_ruled_out:
            return True, score.shown(Level.NO_TRAVEL)
        return (
            False,
            score.shown_severe_and_unknown,
            score.shown(Level.HIGH),
            score.shown_average,
            score.total_seconds,
        )

    return sorted(scores, key=rank)


def recommend(scores: list[RouteScore]) -> Recommendation:
    """The best route and why, for routes in the order of their numbers."""
    ranked = rank_routes(scores)
    best = ranked[0]
    if best.is_ruled_out:
        none_are_safe = all(score.miles_by_level[Level.NO_TRAVEL] > 0 for score in scores)
        return Recommendation(
            route_id=None,
            headline="No safe route for this departure time"
            if none_are_safe
            else "No route can be recommended",
            reasons=[
                *(
                    f"{score.name} was ruled out because {_why_ruled_out(score)}"
                    for score in ranked
                ),
                "Try another departure time",
            ],
        )
    fastest = scores[_fastest_index([score.total_seconds for score in scores])]
    reasons = ["It is also the fastest route"] if best is fastest else _trade_off(best, fastest)
    if best.shown(Level.UNKNOWN) > 0:
        missing = miles_text(best.miles_by_level[Level.UNKNOWN])
        reasons.append(f"Weather is missing for {missing} of this route")
    return Recommendation(best.route_id, f"{best.name} is recommended", reasons)


def _trade_off(best: RouteScore, fastest: RouteScore) -> list[str]:
    """What the driver gains and loses by not taking the fastest route.

    The first reason is the first of these that is true:
    1. The fastest route was ruled out for missing weather.
    2. This route has fewer miles at a named level.
    3. It has fewer Severe and unknown miles together. The next reason explains that.
    4. Otherwise, it won on its average.
    """
    seconds = best.total_seconds - fastest.total_seconds
    longer = f"{_longer_than_fastest(seconds)} route"
    if not fastest.has_enough_weather:
        return [f"{longer}, which was ruled out because {_why_ruled_out(fastest)}"]

    avoided = next((each for each in NAMED_LEVELS if best.shown(each) < fastest.shown(each)), None)
    more = " and ".join(
        _more_text(level, best, fastest)
        for level in NAMED_LEVELS
        if best.shown(level) > fastest.shown(level) and (avoided is None or level > avoided)
    )
    fewer_severe_and_unknown = best.shown_severe_and_unknown < fastest.shown_severe_and_unknown

    if avoided is not None:
        reasons = [f"{longer}, {_avoided_text(avoided, best, fastest, more)}"]
    elif fewer_severe_and_unknown:
        reasons = [f"{longer}, with {more}" if more else longer]
    else:
        averages = f"lower average risk ({best.shown_average} vs {fastest.shown_average})"
        same_or_more = more or _same_text(best)
        reasons = [f"{_hours_longer(seconds) or longer}, {same_or_more}, {averages}"]

    if best.shown(Level.UNKNOWN) < fastest.shown(Level.UNKNOWN):
        reasons.append(_more_unknown_text(best, fastest))
    elif fewer_severe_and_unknown and avoided not in (Level.NO_TRAVEL, Level.SEVERE):
        # Neither number on the page shows the difference. Such as 10.2 + 5 against 10.4 + 5.4,
        # where it shows 10 and 5 for both.
        reasons.append(
            "Its Severe miles and miles with no weather data add up to slightly fewer "
            "before rounding"
        )
    return reasons


def _difference(level: Level, one: RouteScore, other: RouteScore) -> Decimal | None:
    """Between the miles on the page, so the driver can check it. None when either is "<1"."""
    shown = one.shown(level), other.shown(level)
    return None if UNDER_1_MILE in shown else abs(shown[0] - shown[1])


def _avoided_text(level: Level, best: RouteScore, fastest: RouteScore, more: str) -> str:
    """Such as "avoids 8 High miles, but has 5 more Severe miles"."""
    fewer = _difference(level, best, fastest)
    if fewer is not None:
        text = f"avoids {miles_text(fewer, level_name(level))}"
        return f"{text}, but has {more}" if more else text
    text = (
        f"{miles_text(best.shown(level), level_name(level))}, "
        f"the fastest route has {shown_miles(fastest.shown(level))}"
    )
    # "but has" would be about the fastest route here.
    return f"{text}, but this route has {more}" if more else text


def _more_text(level: Level, best: RouteScore, fastest: RouteScore) -> str:
    """Such as "5 more Severe miles"."""
    more = _difference(level, best, fastest)
    if more is not None:
        return miles_text(more, f"more {level_name(level)}")
    has = miles_text(best.shown(level), level_name(level))
    return f"{has} (the fastest route has {shown_miles(fastest.shown(level))})"


def _same_text(best: RouteScore) -> str:
    """For two routes that show the same at every named level: Moderate, or else the worst."""
    for level in (Level.MODERATE, Level.SEVERE, Level.HIGH):
        if best.shown(level) > 0:
            return f"same {level_name(level)} miles"
    # With only Low miles, both averages would be 1.0.
    return "same miles with no weather data"


def _more_unknown_text(best: RouteScore, fastest: RouteScore) -> str:
    more = _difference(Level.UNKNOWN, best, fastest)
    # When either is "<1", this gives the fastest route's miles. The best route's own are in the
    # sentence about its missing weather.
    has = miles_text(fastest.shown(Level.UNKNOWN)) if more is None else miles_text(more, "more")
    count = "counts" if has.endswith("mile") else "count"
    return f"The fastest route has {has} with no weather data, which {count} as Severe"


def tag_checkpoint_index(route: dict, others: list[dict]) -> int:
    """The checkpoint furthest from the lines through the other routes' checkpoints.

    The middle one for a single route, and the nearest to the middle on a tie.
    """
    places = _places(route)
    pieces = [piece for other in others for piece in pairwise(_places(other))]
    middle = len(places) // 2
    furthest_index, furthest = middle, -1.0
    # From the middle out, because routes are usually furthest apart there. Most of the other
    # checkpoints then stop early, at a piece of line that is nearer.
    for index in sorted(range(len(places)), key=lambda index: abs(index - middle)):
        shrink = cos(radians(places[index][0]))
        nearest = inf
        for start, end in pieces:
            nearest = min(nearest, squared_degrees_apart(places[index], start, end, shrink))
            if nearest <= furthest:
                break
        if nearest > furthest:
            furthest_index, furthest = index, nearest
    return furthest_index


def _places(route: dict) -> list[Point]:
    return [(stop["latitude"], stop["longitude"]) for stop in route["checkpoints"]]


def route_count_note(count: int, some_failed: bool) -> str | None:
    """Why there are fewer than 3 routes, once the backups have been tried."""
    if count >= MOST_ROUTES:
        return None
    if some_failed:  # so we can't say what the other routes were like
        return f"Couldn't look for another route. Showing the {count} we found."
    found = f"Only {count} distinct route{'' if count == 1 else 's'} found."
    return f"{found} Other truck routes were too similar, much longer or left the US."
