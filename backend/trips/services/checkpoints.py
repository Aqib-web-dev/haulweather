"""Checkpoints along a route, when the truck reaches each, and where it rests."""

from bisect import bisect_left
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from itertools import pairwise
from math import ceil

from trips.services.heatmap import SLIDER_HOURS
from trips.services.routes import Point, TruckRoute, simplify
from trips.services.time_zones import clock_text, time_zone_at

DRIVING_SECONDS_BEFORE_REST = 11 * 3600
REST_SECONDS = 10 * 3600

# Far below anything that matters on the road, and above floating point noise.
ROUNDING_MILES = 1e-6
ROUNDING_SECONDS = 1e-3

PLACE_DECIMALS = 4  # rounded so the page sends back the same place it was given
LINE_DECIMALS = 5  # about a metre, like TomTom's own points


@dataclass(frozen=True)
class Checkpoint:
    mile: float
    latitude: float
    longitude: float
    driving_seconds: float
    arrive_at: datetime


@dataclass(frozen=True)
class Rest:
    mile: float
    latitude: float
    longitude: float
    start_at: datetime


def checkpoint_miles(distance_miles: float, interval_miles: float) -> list[float]:
    before_the_end = ceil((distance_miles - ROUNDING_MILES) / interval_miles)
    return [number * interval_miles for number in range(before_the_end)] + [distance_miles]


def cover_edges(miles: list[float]) -> list[float]:
    """Where each checkpoint's stretch of road starts and ends."""
    return [miles[0], *((a + b) / 2 for a, b in pairwise(miles)), miles[-1]]


def _rests_taken(driving_seconds: float) -> int:
    """One for each 11 hours of driving already passed, so none at exactly 11."""
    passed = ceil((driving_seconds - ROUNDING_SECONDS) / DRIVING_SECONDS_BEFORE_REST) - 1
    return max(0, passed)


def rest_seconds(driving_seconds: float) -> int:
    return _rests_taken(driving_seconds) * REST_SECONDS


def _fill_in(value: float, knowns: list[float], answers: list[float]) -> float:
    """The answer for `value`, in a straight line between the two known values around it.

    `knowns` never goes down. A `value` exactly on a repeated one takes the first one's
    answer, which keeps the start at 0 seconds. Past the repeats, the last one counts.
    """
    after = bisect_left(knowns, value)
    if after == 0:
        return answers[0]
    if after == len(knowns):
        return answers[-1]
    share = (value - knowns[after - 1]) / (knowns[after] - knowns[after - 1])
    return answers[after - 1] + (answers[after] - answers[after - 1]) * share


def _known_times(route: TruckRoute) -> tuple[list[float], list[float]]:
    """The miles where the driving time is known, and those times.

    The first point is the start and the last is the destination, whatever TomTom gave.
    """
    seconds_at = {**dict(route.progress), 0: 0.0, len(route.miles) - 1: route.driving_seconds}
    indexes = sorted(seconds_at)
    return [route.miles[index] for index in indexes], [seconds_at[index] for index in indexes]


def _place_at(route: TruckRoute, mile: float, decimals: int) -> Point:
    # Only the two points around the mile are needed, so long routes stay quick.
    after = min(max(bisect_left(route.miles, mile), 1), len(route.miles) - 1)
    around = slice(after - 1, after + 1)
    miles, points = route.miles[around], route.points[around]
    return tuple(
        round(_fill_in(mile, miles, [point[axis] for point in points]), decimals) for axis in (0, 1)
    )


def build_checkpoints(
    route: TruckRoute, interval_miles: float, depart_at: datetime
) -> list[Checkpoint]:
    known_miles, known_seconds = _known_times(route)
    checkpoints = []
    for mile in checkpoint_miles(route.distance_miles, interval_miles):
        # The last point can be repeated, and _fill_in would take the first one's time.
        if mile == route.distance_miles:
            driving = route.driving_seconds
        else:
            driving = _fill_in(mile, known_miles, known_seconds)
        arrive_at = depart_at + timedelta(seconds=driving + rest_seconds(driving))
        checkpoints.append(
            Checkpoint(mile, *_place_at(route, mile, PLACE_DECIMALS), driving, arrive_at)
        )
    return checkpoints


def cut_lines(route: TruckRoute, checkpoints: list[Checkpoint]) -> list[list[Point]]:
    """The simplified piece of route each checkpoint covers. Each starts where the last ended."""
    cut_miles = cover_edges([checkpoint.mile for checkpoint in checkpoints])[1:-1]
    cuts = [_place_at(route, mile, LINE_DECIMALS) for mile in cut_miles]
    ends = [route.points[0], *cuts, route.points[-1]]
    # The first point of the route at or after each cut. The points between two go in one piece.
    after_cuts = [1, *(bisect_left(route.miles, mile) for mile in cut_miles), len(route.points) - 1]
    return [
        simplify([start, *route.points[first:last], end])
        for (start, end), (first, last) in zip(pairwise(ends), pairwise(after_cuts), strict=True)
    ]


def find_rests(route: TruckRoute, depart_at: datetime) -> list[Rest]:
    known_miles, known_seconds = _known_times(route)
    rests = []
    for number in range(_rests_taken(route.driving_seconds)):
        driving = (number + 1) * DRIVING_SECONDS_BEFORE_REST
        mile = _fill_in(driving, known_seconds, known_miles)
        start_at = depart_at + timedelta(seconds=driving + number * REST_SECONDS)
        rests.append(Rest(mile, *_place_at(route, mile, PLACE_DECIMALS), start_at))
    return rests


def truck_positions(route: TruckRoute, rests: list[Rest], depart_at: datetime) -> list[list[float]]:
    """Where the truck is at each hour on the slider, longitude first."""
    known_miles, known_seconds = _known_times(route)
    positions = []
    for hour in range(SLIDER_HOURS + 1):
        moment = depart_at + timedelta(hours=hour)
        started = [rest for rest in rests if rest.start_at <= moment]
        if started and moment <= started[-1].start_at + timedelta(seconds=REST_SECONDS):
            latitude, longitude = started[-1].latitude, started[-1].longitude
        else:
            driving = hour * 3600 - len(started) * REST_SECONDS
            # An earlier point can have the destination's time, and _fill_in would take that one.
            if driving >= route.driving_seconds:
                mile = route.distance_miles
            else:
                mile = _fill_in(driving, known_seconds, known_miles)
            latitude, longitude = _place_at(route, mile, PLACE_DECIMALS)
        positions.append([longitude, latitude])
    return positions


def half_up(value: float, places: int) -> Decimal:
    """The value as we show it, with halves rounded up.

    All shown miles, hours and average risks are rounded here. Weather readings are not: see
    `_agreeing_number` in risk.py.

    A sum can leave a half a hair short, like 2.4999999999999996, so it is first rounded to 6
    places, far below anything we show.
    """
    exact = Decimal(str(value)).quantize(Decimal("0.000001"), ROUND_HALF_UP)
    return exact.quantize(Decimal(1).scaleb(-places), ROUND_HALF_UP)


def hours_number(seconds: float) -> str:
    """Such as "1.5", or "8" with no ".0"."""
    return str(half_up(seconds / 3600, 1)).removesuffix(".0")


def hours_text(seconds: float) -> str:
    return f"{hours_number(seconds)} h"


def arrival_text(checkpoint: Checkpoint, depart_at: datetime) -> str:
    """Such as "Tue 12:24 AM CST, 10.1 h after departure". A long trip takes days."""
    zone = time_zone_at(checkpoint.latitude, checkpoint.longitude)
    day = f"{checkpoint.arrive_at.astimezone(zone):%a}"
    after_departure = hours_text((checkpoint.arrive_at - depart_at).total_seconds())
    return f"{day} {clock_text(checkpoint.arrive_at, zone)}, {after_departure} after departure"
