"""Distances, simpler lines, and how different two routes are.

A point is (latitude, longitude), and a line is a list of points.
"""

from bisect import bisect_left
from collections import defaultdict
from dataclasses import dataclass
from functools import cached_property
from itertools import accumulate, pairwise
from math import asin, atan2, ceil, cos, degrees, floor, hypot, radians, sin, sqrt
from typing import TYPE_CHECKING

if TYPE_CHECKING:  # tomtom.py imports this file, so a normal import would go in a circle
    from trips.clients.tomtom import Place

type Point = tuple[float, float]

EARTH_RADIUS_MILES = 3958.8
METRES_PER_MILE = 1609.344
MILES_PER_DEGREE = radians(EARTH_RADIUS_MILES)  # of latitude

SIMPLIFY_METRES = 100

CHECK_EVERY_MILES = 0.25
DIFFERENT_MILES = 0.5
# Wide enough that everything within half a mile of a point is in its own cell or one
# beside it, anywhere south of 60 degrees north.
CELL_DEGREES = 0.02

MOST_ROUTES = 3
LEAST_DIFFERENT_SHARE = 0.2
MOST_TIMES_LONGER = 1.5
MOST_SECONDS_LONGER = 6 * 3600

CIRCLE_CENTRE_SHARE = 0.12
CIRCLE_RADIUS_SHARE = 0.04
SMALLEST_RADIUS_M = 2_000
LARGEST_RADIUS_M = 135_000


@dataclass(frozen=True)
class TruckRoute:
    points: list[Point]
    progress: list[tuple[int, float]]  # (point index, seconds from the start)
    distance_miles: float
    driving_seconds: float
    country_codes: set[str]

    @cached_property
    def step_miles(self) -> list[float]:
        """Miles from each point to the next, for `miles` and the heatmap's grid."""
        return step_miles(self.points)

    @cached_property
    def miles(self) -> list[float]:
        """Miles from the start at each point. Worked out once, as long routes take a while."""
        return cumulative_miles(self)


def distance_miles(a: Point, b: Point) -> float:
    """Straight-line distance between two (latitude, longitude) points."""
    return step_miles([a, b])[0]


def step_miles(line: list[Point]) -> list[float]:
    """Straight-line miles from each point to the next. Each point's part is worked out once."""
    if not line:
        return []
    steps = []
    latitude_a, longitude_a = map(radians, line[0])
    shrink_a = cos(latitude_a)
    for latitude, longitude in line[1:]:
        latitude_b, longitude_b = radians(latitude), radians(longitude)
        shrink_b = cos(latitude_b)
        half_chord = (
            sin((latitude_b - latitude_a) / 2) ** 2
            + shrink_a * shrink_b * sin((longitude_b - longitude_a) / 2) ** 2
        )
        steps.append(2 * EARTH_RADIUS_MILES * asin(sqrt(half_chord)))
        latitude_a, longitude_a, shrink_a = latitude_b, longitude_b, shrink_b
    return steps


def cumulative_miles(route: TruckRoute) -> list[float]:
    """Miles from the start at each point, scaled so the last is TomTom's length."""
    if not route.points:
        return []
    miles = list(accumulate(route.step_miles, initial=0.0))
    measured = miles[-1]
    if measured == 0:
        return miles
    return [mile / measured * route.distance_miles for mile in miles]


def offset_to_piece(point: Point, start: Point, end: Point, shrink: float) -> tuple[float, float]:
    """North and east from the point to the nearest place on the piece of line.

    Both are in degrees of latitude. `shrink` is the cosine of the point's latitude: how
    much shorter a degree of longitude is there. That makes short distances from the point
    right, however long the piece is.
    """
    north, east = start[0] - point[0], (start[1] - point[1]) * shrink
    piece_north, piece_east = end[0] - start[0], (end[1] - start[1]) * shrink
    squared_length = piece_north * piece_north + piece_east * piece_east
    if squared_length:
        along = -(north * piece_north + east * piece_east) / squared_length
        along = 0 if along < 0 else 1 if along > 1 else along
        north += along * piece_north
        east += along * piece_east
    return north, east


def squared_degrees_apart(point: Point, start: Point, end: Point, shrink: float) -> float:
    north, east = offset_to_piece(point, start, end, shrink)
    return north * north + east * east


def simplify(points: list[Point]) -> list[Point]:
    """Fewer points, with every original point within 100 m of the new line (Douglas-Peucker).

    The first and last points always stay.
    """
    if not points:
        return []
    limit = (SIMPLIFY_METRES / METRES_PER_MILE / MILES_PER_DEGREE) ** 2
    shrinks = [cos(radians(latitude)) for latitude, _ in points]
    kept = {0, len(points) - 1}
    pieces = [(0, len(points) - 1)]
    while pieces:
        first, last = pieces.pop()
        start_latitude, start_longitude = points[first]
        end_latitude, end_longitude = points[last]
        piece_north = end_latitude - start_latitude
        piece_longitude = end_longitude - start_longitude
        farthest, farthest_apart = None, limit
        # The same sums as `squared_degrees_apart`, written out because calling it here for every
        # point took a quarter of the time. A test checks that the two agree.
        for index in range(first + 1, last):
            latitude, longitude = points[index]
            shrink = shrinks[index]
            north, east = start_latitude - latitude, (start_longitude - longitude) * shrink
            piece_east = piece_longitude * shrink
            squared_length = piece_north * piece_north + piece_east * piece_east
            if squared_length:
                along = -(north * piece_north + east * piece_east) / squared_length
                along = 0 if along < 0 else 1 if along > 1 else along
                north += along * piece_north
                east += along * piece_east
            apart = north * north + east * east
            if apart > farthest_apart:
                farthest, farthest_apart = index, apart
        if farthest is not None:
            kept.add(farthest)
            pieces += [(first, farthest), (farthest, last)]
    return [points[index] for index in sorted(kept)]


def _part_way(start: Point, end: Point, share: float) -> Point:
    return (
        start[0] + (end[0] - start[0]) * share,
        start[1] + (end[1] - start[1]) * share,
    )


def _evenly_spaced(line: list[Point]) -> list[Point]:
    """Points about every 0.25 miles, each in the middle of an equal share of the line."""
    lengths = step_miles(line)
    total = sum(lengths)
    if total == 0:
        return line[:1]
    count = max(1, round(total / CHECK_EVERY_MILES))
    spacing = total / count
    ends = list(accumulate(lengths))
    spaced = []
    for number in range(count):
        miles = (number + 0.5) * spacing
        index = bisect_left(ends, miles)  # the first piece to reach it, so never an empty one
        share = 1 - (ends[index] - miles) / lengths[index]
        spaced.append(_part_way(line[index], line[index + 1], share))
    return spaced


def _cell(point: Point) -> tuple[int, int]:
    return floor(point[0] / CELL_DEGREES), floor(point[1] / CELL_DEGREES)


def _pieces_by_cell(line: list[Point]) -> dict[tuple[int, int], list[tuple[Point, Point]]]:
    """Each piece of the line, listed under the cells it goes through."""
    cells = defaultdict(list)
    for piece in pairwise(line if len(line) > 1 else line * 2):
        start, end = piece
        longest_side = max(abs(end[0] - start[0]), abs(end[1] - start[1]))
        # Steps of half a cell. One the piece only clips can be missed, but not one beside it.
        steps = max(1, ceil(longest_side / (CELL_DEGREES / 2)))
        for step in range(steps):
            cells[_cell(_part_way(start, end, (step + 0.5) / steps))].append(piece)
    return cells


def different_share(candidate_line: list[Point], other_line: list[Point]) -> float:
    """The share of the candidate's miles that are over half a mile from the other line."""
    checked = _evenly_spaced(candidate_line)
    if not checked:
        return 0.0
    cells = _pieces_by_cell(other_line)
    limit = (DIFFERENT_MILES / MILES_PER_DEGREE) ** 2

    def is_near(point: Point) -> bool:
        row, column = _cell(point)
        shrink = cos(radians(point[0]))
        return any(
            squared_degrees_apart(point, start, end, shrink) <= limit
            for near_row in (row, row - 1, row + 1)
            for near_column in (column, column - 1, column + 1)
            for start, end in cells.get((near_row, near_column), ())
        )

    return sum(not is_near(point) for point in checked) / len(checked)


def backup_circles(origin: Place, destination: Place) -> list[tuple[float, float, float]]:
    """A circle off to each side of the trip: (latitude, longitude, radius in metres).

    Worked out with arrows from the centre of the Earth, so the right angle is a true one.
    """
    start_x, start_y, start_z = _arrow(origin)
    end_x, end_y, end_z = _arrow(destination)
    middle = (start_x + end_x, start_y + end_y, start_z + end_z)
    # At a right angle to both places, so it points straight out to one side of the trip.
    side = (
        start_y * end_z - start_z * end_y,
        start_z * end_x - start_x * end_z,
        start_x * end_y - start_y * end_x,
    )
    middle_length, side_length = hypot(*middle), hypot(*side)
    if side_length == 0:
        return []  # the same place twice, so there are no sides

    trip_miles = distance_miles(
        (origin.latitude, origin.longitude), (destination.latitude, destination.longitude)
    )
    radius_m = trip_miles * METRES_PER_MILE * CIRCLE_RADIUS_SHARE
    radius_m = min(LARGEST_RADIUS_M, max(SMALLEST_RADIUS_M, radius_m))
    angle_out = trip_miles * CIRCLE_CENTRE_SHARE / EARTH_RADIUS_MILES
    circles = []
    for angle in (angle_out, -angle_out):
        x, y, z = (
            cos(angle) * m / middle_length + sin(angle) * s / side_length
            for m, s in zip(middle, side, strict=True)
        )
        circles.append((degrees(atan2(z, hypot(x, y))), degrees(atan2(y, x)), radius_m))
    return circles


def _arrow(place: Place) -> tuple[float, float, float]:
    """From the centre of the Earth to the place, with length 1."""
    latitude, longitude = radians(place.latitude), radians(place.longitude)
    return cos(latitude) * cos(longitude), cos(latitude) * sin(longitude), sin(latitude)


def stays_in_us(route: TruckRoute) -> bool:
    return route.country_codes == {"USA"}


def choose_backups(candidates: list[TruckRoute], kept: list[TruckRoute]) -> list[TruckRoute]:
    """The created routes worth showing beside `kept`, TomTom's own routes, faster one first."""
    if not kept:
        return []
    fastest = min(route.driving_seconds for route in kept)
    longest_allowed = min(fastest * MOST_TIMES_LONGER, fastest + MOST_SECONDS_LONGER)
    chosen = []
    for candidate in sorted(candidates, key=lambda route: route.driving_seconds):
        if len(kept) + len(chosen) >= MOST_ROUTES:
            break
        if (
            stays_in_us(candidate)
            and candidate.driving_seconds <= longest_allowed
            and all(
                different_share(candidate.points, other.points) >= LEAST_DIFFERENT_SHARE
                for other in kept + chosen
            )
        ):
            chosen.append(candidate)
    return chosen
