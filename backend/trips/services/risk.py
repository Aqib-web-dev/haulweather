"""The risk levels, their wording and the hourly forecast they are read from.

The route line, checkpoint details, recommendation and heatmap all use these.
"""

from array import array
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import IntEnum
from math import ceil, isfinite, isnan, nan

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
            numbers = array("f", [nan if value is None else value for value in values])
            # Checked as 4 byte numbers, because 1e300 becomes infinity there.
            if sum(map(isfinite, numbers)) != len(values) - values.count(None):
                raise ValueError("A reading must be finite")
            object.__setattr__(self, name, numbers)
            lengths.add(len(numbers))
        if len(lengths) > 1:
            raise ValueError("Every reading needs the same number of hours")

    def readings_at(self, moment: datetime) -> Readings:
        """The first hour at or after the moment. Outside the forecast, all are missing."""
        hour = ceil((moment - self.start_at) / timedelta(hours=1))
        if not 0 <= hour < len(self.gust_mph):
            return Readings(None, None, None, None)
        rain_in = _as_sent(self.rain_in[hour])
        showers_in = _as_sent(self.showers_in[hour])
        if rain_in is not None and showers_in is not None:
            rain_in = round(rain_in + showers_in, RAIN_DECIMALS)
        else:
            rain_in = None
        return Readings(
            _as_sent(self.gust_mph[hour]),
            _as_sent(self.wind_mph[hour]),
            rain_in,
            _as_sent(self.snow_in[hour]),
        )

    def ends_before(self, moment: datetime) -> bool:
        return moment > self.start_at + timedelta(hours=len(self.gust_mph) - 1)


def _as_sent(value: float) -> float | None:
    return None if isnan(value) else round(value, SAVED_DECIMALS)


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
