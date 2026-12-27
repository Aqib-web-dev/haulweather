"""The risk levels, their wording and the hourly forecast they are read from.

The route line, checkpoint details, recommendation and heatmap all use these.
"""

from array import array
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import IntEnum
from math import ceil, hypot, isfinite, isnan, nan

GUST_LOAD_NO_TRAVEL_LB = 30_000
GUST_LOAD_SEVERE_LB = 40_000
RAIN_DECIMALS = 3
# A forecast is saved in 4 byte numbers. This many decimals gives back what was sent.
SAVED_DECIMALS = 4


class Level(IntEnum):
    UNKNOWN = 0
    LOW = 1
    MODERATE = 2
    HIGH = 3
    SEVERE = 4
    NO_TRAVEL = 5


@dataclass(frozen=True)
class Readings:
    gust_mph: float | None
    wind_mph: float | None
    rain_in: float | None
    snow_in: float | None


@dataclass(frozen=True)
class Forecast:
    """One value an hour from `start_at`, in UTC. Give None for a gap, which is kept as NaN."""

    start_at: datetime
    gust_mph: array
    wind_mph: array
    rain_in: array
    showers_in: array
    snow_in: array

    def __post_init__(self):
        lengths = set()
        for name in ("gust_mph", "wind_mph", "rain_in", "showers_in", "snow_in"):
            values = getattr(self, name)
            try:
                numbers, known = array("f", values), values
            except TypeError:  # usually a gap
                numbers = array("f", [nan if value is None else value for value in values])
                known = [value for value in values if value is not None]
            # `hypot` is never smaller than its largest number, so it nearly always settles this.
            # If not, each is checked as a 4 byte number, because 1e300 becomes infinity there.
            if not hypot(*known) < 1e38 and not all(map(isfinite, array("f", known))):
                raise ValueError("A reading must be finite")
            object.__setattr__(self, name, numbers)
            lengths.add(len(numbers))
        if len(lengths) > 1:
            raise ValueError("Every reading needs the same number of hours")

    def readings_at(self, moment: datetime) -> Readings:
        """The first hour at or after the moment. Outside the forecast, all are missing."""
        first = self._hour_at(moment)
        (gust_mph,), (wind_mph,), (snow_in,) = (
            _as_sent(values, first, 1) for values in (self.gust_mph, self.wind_mph, self.snow_in)
        )
        (rain_in,) = self._all_rain(first, 1)
        return Readings(gust_mph, wind_mph, rain_in, snow_in)

    def levels_from(self, moment: datetime, hours: int, load_lb: int) -> dict[str, list[Level]]:
        """The levels of `readings_at`, for the moment and every hour after it.

        `overall` is `level_with_load`. `wind`, `rain` and `snow` are the three it is made from.

        The heatmap needs 49 hours for each of over a thousand places, so this works through one
        kind of reading at a time and makes no `Readings`, which takes less than half the time.
        """
        first = self._hour_at(moment)
        wind = [wind_level(gust, load_lb) for gust in _as_sent(self.gust_mph, first, hours)]
        rain = [rain_level(each) for each in self._all_rain(first, hours)]
        snow = [snow_level(each) for each in _as_sent(self.snow_in, first, hours)]
        overall = list(map(overall_level, wind, rain, snow, strict=True))
        return {"overall": overall, "wind": wind, "rain": rain, "snow": snow}

    def _hour_at(self, moment: datetime) -> int:
        return ceil((moment - self.start_at) / timedelta(hours=1))

    def _all_rain(self, first: int, count: int) -> list[float | None]:
        """Rain and showers together, for `count` hours. Missing if either is."""
        return [
            None if rain is None or showers is None else round(rain + showers, RAIN_DECIMALS)
            for rain, showers in zip(
                _as_sent(self.rain_in, first, count),
                _as_sent(self.showers_in, first, count),
                strict=True,
            )
        ]

    def ends_before(self, moment: datetime) -> bool:
        return moment > self.start_at + timedelta(hours=len(self.gust_mph) - 1)


def _as_sent(values: array, first: int, count: int) -> list[float | None]:
    """The values for `count` hours. A gap, or an hour outside the forecast, is None."""
    inside = values[max(first, 0) : max(first + count, 0)]
    before = min(max(-first, 0), count)
    after = count - before - len(inside)
    # Most hours have no rain or snow, and 0 needs no rounding.
    known = [None if isnan(value) else value and round(value, SAVED_DECIMALS) for value in inside]
    return [None] * before + known + [None] * after


def _level_below_no_travel(value: float, moderate: float, high: float, severe: float) -> Level:
    """Each number is where its level starts."""
    if value < moderate:
        return Level.LOW
    if value < high:
        return Level.MODERATE
    if value < severe:
        return Level.HIGH
    return Level.SEVERE


def wind_level(gust_mph: float | None, load_lb: int) -> Level:
    if gust_mph is None:
        return Level.UNKNOWN
    if gust_mph >= 55:
        return Level.NO_TRAVEL
    level = _level_below_no_travel(gust_mph, 25, 35, 45)
    if level == Level.SEVERE and load_lb > GUST_LOAD_NO_TRAVEL_LB:
        return Level.NO_TRAVEL
    if level == Level.HIGH and load_lb > GUST_LOAD_SEVERE_LB:
        return Level.SEVERE
    return level


def rain_level(rain_in: float | None) -> Level:
    if rain_in is None:
        return Level.UNKNOWN
    if rain_in > 1.0:
        return Level.NO_TRAVEL
    return _level_below_no_travel(rain_in, 0.10, 0.25, 0.50)


def snow_level(snow_in: float | None) -> Level:
    if snow_in is None:
        return Level.UNKNOWN
    if snow_in > 3.0:
        return Level.NO_TRAVEL
    return _level_below_no_travel(snow_in, 0.5, 1.0, 2.0)


def level_name(level: Level) -> str:
    """Such as "No Travel"."""
    return level.name.replace("_", " ").title()


def overall_level(wind: Level, rain: Level, snow: Level) -> Level:
    levels = (wind, rain, snow)
    if Level.NO_TRAVEL in levels:
        return Level.NO_TRAVEL
    if Level.UNKNOWN in levels:
        return Level.UNKNOWN
    return max(levels)


def level_with_load(readings: Readings, load_lb: int) -> Level:
    return overall_level(
        wind_level(readings.gust_mph, load_lb),
        rain_level(readings.rain_in),
        snow_level(readings.snow_in),
    )


def _agreeing_number(value: float, decimals: int, level_of: Callable[[float], Level]) -> str:
    """The value with more decimals if rounding it would show a number on another level."""
    level = level_of(value)
    # The "z" writes a rounded -0.0 as "0.0".
    while level_of(float(text := f"{value:z.{decimals}f}")) != level:
        decimals += 1
    return text


def gust_number(gust_mph: float) -> str:
    """Such as "40.2", or "40" with no ".0"."""
    # With no load rule every band has its own level, so no table edge is hidden.
    return _agreeing_number(gust_mph, 1, lambda value: wind_level(value, 0)).removesuffix(".0")


def wind_number(wind_mph: float) -> str:
    """Steady wind, such as "18" or "17.5". It has no levels to agree with."""
    return f"{wind_mph:z.1f}".removesuffix(".0")


def rain_number(rain_in: float) -> str:
    return _agreeing_number(rain_in, 2, rain_level)


def snow_number(snow_in: float) -> str:
    return _agreeing_number(snow_in, 2, snow_level)


def cause_text(readings: Readings, load_lb: int) -> str:
    """The level and why, such as "Severe: 40 mph gusts with a 45,000 lb load"."""
    wind = wind_level(readings.gust_mph, load_lb)
    rain = rain_level(readings.rain_in)
    snow = snow_level(readings.snow_in)
    level = overall_level(wind, rain, snow)
    name = level_name(level)
    if level == Level.LOW:
        return name
    if level == Level.UNKNOWN:
        kinds = [("wind", wind), ("rain", rain), ("snow", snow)]
        *others, last = [kind for kind, each in kinds if each == Level.UNKNOWN]
        missing = f"{', '.join(others)} or {last}" if others else last
        return f"{name}: no {missing} forecast"
    causes = []
    if wind == level:
        load_raised_it = wind > wind_level(readings.gust_mph, 0)
        with_load = f" with a {load_lb:,} lb load" if load_raised_it else ""
        causes.append(f"{gust_number(readings.gust_mph)} mph gusts{with_load}")
    if rain == level:
        causes.append(f"{rain_number(readings.rain_in)} in/hr rain")
    if snow == level:
        causes.append(f"{snow_number(readings.snow_in)} in/hr snow")
    return f"{name}: {', '.join(causes)}"
