"""Time zones, and turning the times a driver types into UTC (Q29)."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from tzfpy import get_tz

FURTHEST_AHEAD = timedelta(days=10)
TOO_FAR_AHEAD = "Pick a time in the next 10 days"


class SkippedTimeError(ValueError):
    """The typed time doesn't exist, because the clocks go forward over it."""


class DepartureError(ValueError):
    """The departure is outside the allowed range. The message is shown to the driver."""


def time_zone_at(latitude: float, longitude: float) -> ZoneInfo:
    name = get_tz(longitude, latitude)  # tzfpy takes longitude first
    # Swapped coordinates can give an Antarctica zone, so an empty check is not enough.
    if not name.startswith("America/"):
        raise ValueError("No US time zone at that place")
    return ZoneInfo(name)


def to_utc(typed: datetime, zone: ZoneInfo) -> datetime:
    """`typed` has no zone. A time that happens twice means the first one (fold=0)."""
    moment = typed.replace(tzinfo=zone, fold=0).astimezone(UTC)
    # A skipped time comes back from UTC as a different clock time.
    if moment.astimezone(zone).replace(tzinfo=None) != typed:
        raise SkippedTimeError("That time doesn't exist, because the clocks go forward")
    return moment


def choose_departure(typed_utc: datetime, now: datetime) -> datetime:
    if typed_utc < now - timedelta(hours=1):
        raise DepartureError("That time has passed. Pick a time from now on")
    if typed_utc > now + FURTHEST_AHEAD:
        raise DepartureError(TOO_FAR_AHEAD)
    return max(typed_utc, now)


def clock_text(moment: datetime, zone: ZoneInfo) -> str:
    return f"{moment.astimezone(zone):%I:%M %p %Z}".lstrip("0")


def day_clock_text(moment: datetime, zone: ZoneInfo) -> str:
    local = moment.astimezone(zone)
    return f"{local:%a, %b} {local.day}, {clock_text(moment, zone)}"
