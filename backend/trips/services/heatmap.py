"""The heatmap's grid points."""

from itertools import pairwise
from math import ceil, cos, floor, radians

from trips.services.routes import MILES_PER_DEGREE, Point, distance_miles, offset_to_piece

CORRIDOR_MILES = 25
LOOK_AHEAD_MILES = 5  # the most road one search can rule out
MOST_FINE_POINTS = 450
# A grid place is (row, column) on the 0.2 degree grid: latitude row / 5, longitude
# column / 5. Dividing gives exactly 32.8, where multiplying by 0.2 gives 32.800000000000004.
POINTS_PER_DEGREE = 5


def _miles_to_piece(point: Point, start: Point, end: Point) -> float:
    shrink = cos(radians(point[0]))
    north, east = offset_to_piece(point, start, end, shrink)
    nearest = point[0] + north, point[1] + east / shrink
    return distance_miles(point, nearest)


def _grid_range(lowest: float, highest: float) -> range:
    return range(ceil(lowest * POINTS_PER_DEGREE), floor(highest * POINTS_PER_DEGREE) + 1)


def _add_places_near(start: Point, end: Point, places: set[tuple[int, int]]) -> float:
    """Add the places within 25 miles of the piece.

    Returns how many miles more than 25 the nearest other place is, up to the look-ahead.
    """
    clear_miles = LOOK_AHEAD_MILES
    latitude_reach = (CORRIDOR_MILES + LOOK_AHEAD_MILES) / MILES_PER_DEGREE
    south, north = sorted((start[0], end[0]))
    west, east = sorted((start[1], end[1]))
    # A degree of longitude is shortest furthest from the equator.
    furthest = max(abs(south - latitude_reach), abs(north + latitude_reach))
    longitude_reach = latitude_reach / cos(radians(furthest))
    for row in _grid_range(south - latitude_reach, north + latitude_reach):
        for column in _grid_range(west - longitude_reach, east + longitude_reach):
            if (row, column) not in places:
                point = row / POINTS_PER_DEGREE, column / POINTS_PER_DEGREE
                miles = _miles_to_piece(point, start, end)
                if miles <= CORRIDOR_MILES:
                    places.add((row, column))
                else:
                    clear_miles = min(clear_miles, miles - CORRIDOR_MILES)
    return clear_miles


def grid_points(lines: list[list[Point]]) -> tuple[float, list[Point]]:
    """The spacing in degrees, and every grid point within 25 miles of any line.

    South to north, then west to east. Every 0.4 point is also a 0.2 point.
    """
    places = set()
    for line in lines:
        clear_miles = 0
        for start, end in pairwise(line if len(line) > 1 else line * 2):
            # No new place can be within 25 miles until the line has run clear_miles from
            # the last piece searched, so the pieces before that are skipped.
            clear_miles -= distance_miles(start, end)
            if clear_miles <= 0:
                clear_miles = _add_places_near(start, end, places)
    spacing = 0.2
    if len(places) > MOST_FINE_POINTS:
        spacing = 0.4
        places = {(row, column) for row, column in places if row % 2 == 0 and column % 2 == 0}
    return spacing, [
        (row / POINTS_PER_DEGREE, column / POINTS_PER_DEGREE) for row, column in sorted(places)
    ]
