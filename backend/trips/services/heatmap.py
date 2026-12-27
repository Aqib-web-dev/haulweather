"""The heatmap's grid points, and the levels it shows at each hour."""

from datetime import datetime
from itertools import pairwise
from math import ceil, cos, floor, radians

from trips.services.risk import Forecast, Level
from trips.services.routes import (
    MILES_PER_DEGREE,
    Point,
    distance_miles,
    offset_to_piece,
    step_miles,
)

CORRIDOR_MILES = 25
LOOK_AHEAD_MILES = 5  # how far along the line one search for places lasts
# `_miles_to_piece` can say up to 0.001 miles too many, so a place is measured again this early.
# That is for straight pieces up to about 70 miles. On longer ones it can be further out, but only
# for places so far away that the next search measures them again first.
MARGIN_MILES = 0.01
MOST_FINE_POINTS = 450
# A grid place is (row, column) on the 0.2 degree grid: latitude row / 5, longitude
# column / 5. Dividing gives exactly 32.8, where multiplying by 0.2 gives 32.800000000000004.
POINTS_PER_DEGREE = 5
type Place = tuple[int, int]

SLIDER_HOURS = 48
# Turns each level's number into its digit. `str` on every level takes seven times as long.
DIGITS = bytes.maketrans(bytes(Level), b"012345")


def _miles_to_piece(point: Point, start: Point, end: Point) -> float:
    shrink = cos(radians(point[0]))
    north, east = offset_to_piece(point, start, end, shrink)
    nearest = point[0] + north, point[1] + east / shrink
    return distance_miles(point, nearest)


def _grid_range(lowest: float, highest: float) -> range:
    return range(ceil(lowest * POINTS_PER_DEGREE), floor(highest * POINTS_PER_DEGREE) + 1)


def _places_around(start: Point, end: Point) -> list[Place]:
    """Every place in a box that reaches at least 25 miles and the look-ahead past the piece."""
    reach_miles = CORRIDOR_MILES + LOOK_AHEAD_MILES + MARGIN_MILES
    latitude_reach = reach_miles / MILES_PER_DEGREE
    south, north = sorted((start[0], end[0]))
    west, east = sorted((start[1], end[1]))
    # A degree of longitude is shortest furthest from the equator.
    furthest = max(abs(south - latitude_reach), abs(north + latitude_reach))
    longitude_reach = latitude_reach / cos(radians(furthest))
    columns = _grid_range(west - longitude_reach, east + longitude_reach)
    return [
        (row, column)
        for row in _grid_range(south - latitude_reach, north + latitude_reach)
        for column in columns
    ]


def _add_places_near(line: list[Point], miles_to_next: list[float], places: set[Place]):
    """Add the places within 25 miles of the line.

    A place 32 miles away can't be within 25 until the line has run 7 more. `clear_until` keeps
    that mile for each place around, so that no place is measured again before it.
    """
    if len(line) == 1:
        line, miles_to_next = line * 2, [0.0]  # a piece with no length
    run_miles = look_at = measure_at = 0.0
    clear_until = {}
    for (start, end), miles in zip(pairwise(line), miles_to_next, strict=True):
        run_miles += miles
        if run_miles >= look_at:
            look_at = run_miles + LOOK_AHEAD_MILES
            # 0, so that every place is measured on this piece.
            clear_until = {
                place: 0.0 for place in _places_around(start, end) if place not in places
            }
            measure_at = 0.0
        if run_miles >= measure_at:
            for place in [place for place, mile in clear_until.items() if mile <= run_miles]:
                row, column = place
                point = row / POINTS_PER_DEGREE, column / POINTS_PER_DEGREE
                miles_away = _miles_to_piece(point, start, end)
                if miles_away <= CORRIDOR_MILES:
                    places.add(place)
                    del clear_until[place]
                else:
                    clear_miles = miles_away - CORRIDOR_MILES - MARGIN_MILES
                    clear_until[place] = run_miles + clear_miles
            measure_at = min(clear_until.values(), default=look_at)


def grid_points(
    lines: list[list[Point]], steps: list[list[float]] | None = None
) -> tuple[float, list[Point]]:
    """The spacing in degrees, and every grid point within 25 miles of any line.

    South to north, then west to east. Every 0.4 point is also a 0.2 point. `steps` is
    `step_miles` of each line, for a caller that has them already.
    """
    places = set()
    for line, miles_to_next in zip(lines, steps or map(step_miles, lines), strict=True):
        _add_places_near(line, miles_to_next, places)
    spacing = 0.2
    if len(places) > MOST_FINE_POINTS:
        spacing = 0.4
        places = {(row, column) for row, column in places if row % 2 == 0 and column % 2 == 0}
    return spacing, [
        (row / POINTS_PER_DEGREE, column / POINTS_PER_DEGREE) for row, column in sorted(places)
    ]


def level_digits(forecast: Forecast, depart_at: datetime, load_lb: int) -> dict[str, str]:
    """For each heatmap button, one digit for each hour of the slider, from the departure on.

    A digit is the number of the `Level`.
    """
    levels = forecast.levels_from(depart_at, SLIDER_HOURS + 1, load_lb)
    return {button: bytes(each).translate(DIGITS).decode() for button, each in levels.items()}
