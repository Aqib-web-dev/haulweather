"""Asks Open-Meteo for forecasts, saves them and counts what we ask for.

The only file that reads the Worker's secret.

The address holds the trip's places, so no address, reply or original error is ever logged or
passed on.
"""

import json
import logging
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import partial
from itertools import islice
from math import ceil
from threading import Lock
from time import monotonic
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request

from django.conf import settings
from django.core.cache import caches

from trips.clients.time_limit import run_within
from trips.clients.web_requests import read_body, urlopen
from trips.services.risk import Forecast
from trips.services.routes import Point

logger = logging.getLogger(__name__)

OPEN_METEO_HOST = "api.open-meteo.com"
TRIES = 2
TRY_SECONDS = 20
MOST_REFUSAL_BYTES = 10_000
MOST_PLACES_PER_REQUEST = 100
REFUSED_WAIT_SECONDS = 60
# After this, a call starts nothing new. Its last batch can take 40 seconds more, which is still
# well under the page's 150. And a call waiting for the lock ends before Render restarts the app,
# which it does when the health check has had no free thread for 60 seconds.
CALL_SECONDS = 50
# The free plan's limits: how long each period is, and the most places in it.
PERIODS = {"minute": (60, 600), "hour": (3600, 5000), "day": (86_400, 10_000)}

HOUR_SECONDS = 3600
# Open-Meteo's name for each part of a `Forecast`.
READING_NAMES = {
    "gust_mph": "wind_gusts_10m",
    "wind_mph": "wind_speed_10m",
    "rain_in": "rain",
    "showers_in": "showers",
    "snow_in": "snowfall",
}
FORECAST_SETTINGS = {
    "hourly": ",".join(READING_NAMES.values()),
    "forecast_days": 16,  # always, so another departure day can reuse the forecasts (Q26)
    "wind_speed_unit": "mph",
    "precipitation_unit": "inch",
    "timeformat": "unixtime",
}

saved_forecasts = caches["forecasts"]
# Held for each batch, so two visitors' batches never overlap or ask for the same places.
one_batch_at_a_time = Lock()
# When each try in the last day was sent and its number of places, oldest first. Only used with
# the lock held.
counted_tries: deque[tuple[float, int]] = deque()


@dataclass(frozen=True)
class Done:
    """A forecast for each place, in the order asked."""

    forecasts: list[Forecast]


@dataclass(frozen=True)
class Waiting:
    """Ask again after the wait. `was_refused` is only for Open-Meteo's refusals, not our count."""

    wait_seconds: int
    was_refused: bool


@dataclass(frozen=True)
class Busy:
    """Stop asking. `retry_seconds` is None when we don't know how long it will take."""

    retry_seconds: int | None


OUT_OF_TIME = Waiting(wait_seconds=1, was_refused=False)


class Stopwatch:
    """Adds up one request's seconds of waiting: `with stopwatch:` around each wait.

    Every request makes its own, so visitors at the same time don't add to each other's.
    """

    def __init__(self):
        self.seconds = 0.0

    def __enter__(self):
        self._started = monotonic()

    def __exit__(self, *error):
        self.seconds += monotonic() - self._started


class OpenMeteoError(Exception):
    """Open-Meteo didn't give a usable reply."""


class LimitError(OpenMeteoError):
    """Open-Meteo says we asked too much. `period` is "minute", "hour" or "day"."""

    def __init__(self, period: str):
        super().__init__(f"Open-Meteo's limit for the {period} is reached")
        self.period = period


class _NoRoomError(Exception):
    """Our own count has no room for another try."""

    def __init__(self, reply: Waiting | Busy):
        super().__init__("No room for another try")
        self.reply = reply


def _forecast_request(places: list[Point]) -> Request:
    query = urlencode(
        {
            "latitude": ",".join(f"{latitude:.6f}" for latitude, _ in places),
            "longitude": ",".join(f"{longitude:.6f}" for _, longitude in places),
            **FORECAST_SETTINGS,
        },
        safe=",",
    )
    headers = {"Accept-Encoding": "gzip"}
    if urlsplit(settings.WEATHER_URL).hostname != OPEN_METEO_HOST:
        headers["X-Worker-Secret"] = settings.WORKER_SECRET
        # Cloudflare refuses Python's own name ("error code: 1010") before the Worker sees it.
        headers["User-Agent"] = "weather-client"
    return Request(f"{settings.WEATHER_URL}?{query}", headers=headers)


def _refused_period(error: HTTPError) -> str | None:
    """Which of Open-Meteo's limits is reached, or None if this isn't one of its refusals."""
    if error.code != 429:
        return None
    try:
        reason = json.loads(read_body(error, MOST_REFUSAL_BYTES))["reason"]
    except Exception:  # the Worker's own limit isn't JSON, and any reply can be cut off
        return None
    if not isinstance(reason, str):
        return None
    if "Hourly" in reason:
        return "hour"
    if "Daily" in reason:
        return "day"
    return "minute"


def _download(request: Request) -> bytes:
    """`TRY_SECONDS` restarts with every piece of data that comes in, so use `run_within` too."""
    try:
        with urlopen(request, timeout=TRY_SECONDS) as response:
            return read_body(response)
    except HTTPError as error:
        with error:  # so its connection closes
            period = _refused_period(error)
        if period is None:
            raise
    # Raised out here, so the original error isn't attached to it.
    raise LimitError(period)


def _read_values(values: list | None, hours: int) -> list:
    """One reading for every hour, with None for a gap. `Forecast` checks the numbers."""
    if values is None:
        return [None] * hours
    # True would be saved as 1. The `set` makes it quick: a few types to compare, not hundreds.
    if len(values) != hours or bool in set(map(type, values)):
        raise ValueError("Not a number or a gap for every hour")
    return values


def _read_forecast(result: dict) -> Forecast:
    hourly = result["hourly"]
    times = hourly["time"]
    first, hours = times[0], len(times)
    # A reading is found by counting hours from the first, so none can be out of place.
    if times != list(range(first, first + hours * HOUR_SECONDS, HOUR_SECONDS)):
        raise ValueError("The times must be an hour apart")
    return Forecast(
        start_at=datetime.fromtimestamp(first, UTC),
        **{field: _read_values(hourly.get(name), hours) for field, name in READING_NAMES.items()},
    )


def _read_forecasts(body: bytes, place_count: int) -> list[Forecast]:
    reply = json.loads(body)
    # One place comes back as an object, more than one as a list.
    results = reply if isinstance(reply, list) else [reply]
    if len(results) != place_count:
        raise ValueError("Not one forecast for each place")
    return [_read_forecast(result) for result in results]


def fetch_batch(
    places: list[Point], count_try: Callable[[], None], stopwatch: Stopwatch
) -> list[Forecast]:
    """A forecast for each of 1 to 100 places, in the order asked.

    A failure is tried once more, and a refusal never is. `count_try` is called before each
    try. If it raises, nothing more is sent and its error is passed on.
    """
    for _ in range(TRIES):
        count_try()
        try:
            download = partial(_download, _forecast_request(places))
            with stopwatch:
                body = run_within(TRY_SECONDS, download)
            return _read_forecasts(body, len(places))
        except LimitError as error:
            logger.warning("Open-Meteo refused a request: %s limit", error.period)
            raise
        except Exception as error:  # failed, too slow, no thread, or any unexpected shape
            logger.warning("Open-Meteo request failed: %s", type(error).__name__)
    # Raised out here, so the original error isn't attached to it.
    raise OpenMeteoError("Open-Meteo request failed")


def _room_left(now: float) -> int:
    """How many places can be asked for now without passing any limit."""
    return min(
        most - sum(places for sent_at, places in counted_tries if sent_at + seconds > now)
        for seconds, most in PERIODS.values()
    )


def _seconds_until_room(period: str, places: int, now: float) -> float:
    """How long until this many places fit in the period, or until it is empty if they never do."""
    seconds, most = PERIODS[period]
    for sent_at, sent_places in reversed(counted_tries):
        places += sent_places
        if places > most:  # so this try, and any before it, must be over a period ago
            return max(0, sent_at + seconds - now)
    return 0


def _no_room_reply(needed: int, wanted: int, now: float) -> Waiting | Busy:
    """What to say when `needed` places don't fit. The wait is until `wanted` do."""
    full = [period for period in PERIODS if _seconds_until_room(period, needed, now)]
    if full == ["minute"]:
        return Waiting(ceil(_seconds_until_room("minute", wanted, now)), was_refused=False)
    return Busy(ceil(max(_seconds_until_room(period, wanted, now) for period in PERIODS)))


def _count_try(places: int, missing: int):
    """Add a try to our own count, or raise `_NoRoomError` if it doesn't fit."""
    now = monotonic()
    if places > _room_left(now):
        # Only a second try. Wait until the next batch can be tried twice, or a service that is
        # down would get one try after every wait and never be called busy.
        wanted = missing + min(missing, MOST_PLACES_PER_REQUEST)
        raise _NoRoomError(_no_room_reply(places, wanted, now))
    day_seconds, _ = PERIODS["day"]
    while counted_tries and counted_tries[0][0] + day_seconds <= now:
        counted_tries.popleft()
    counted_tries.append((now, places))


def _fetch_next_batch(
    missing: dict[str, Point], stopwatch: Stopwatch
) -> dict[str, Forecast] | Waiting | Busy:
    """Fetch and save as many of the missing places as fit in one request. Needs the lock."""
    now = monotonic()
    size = min(MOST_PLACES_PER_REQUEST, _room_left(now))
    if size < 1:
        return _no_room_reply(1, len(missing), now)
    batch = dict(islice(missing.items(), size))
    try:
        count_try = partial(_count_try, len(batch), len(missing))
        forecasts = fetch_batch(list(batch.values()), count_try, stopwatch)
    except _NoRoomError as error:
        return error.reply
    except LimitError as error:
        if error.period == "minute":
            return Waiting(REFUSED_WAIT_SECONDS, was_refused=True)
        return Busy(None)  # it doesn't say when its hour or day ends
    except OpenMeteoError:
        return Busy(None)
    fetched = dict(zip(batch, forecasts, strict=True))
    saved_forecasts.set_many(fetched)
    return fetched


def get_forecasts(
    places: list[Point], search_hour: datetime, stopwatch: Stopwatch
) -> Done | Waiting | Busy:
    """Saved forecasts where we have them, and the rest from Open-Meteo.

    What was fetched before a `Waiting` or `Busy` stays saved, so asking again fetches the rest.
    The time spent waiting for Open-Meteo, or for another visitor's batch, is added to `stopwatch`.
    """
    stop_at = monotonic() + CALL_SECONDS
    hour = int(search_hour.timestamp())
    # 6 decimals, like the request.
    keys = [f"{latitude:.6f},{longitude:.6f},{hour}" for latitude, longitude in places]
    wanted = dict(zip(keys, places, strict=True))
    # Kept here and not read back at the end, because the cache can drop any of them meanwhile.
    found = saved_forecasts.get_many(wanted)
    while missing := {key: place for key, place in wanted.items() if key not in found}:
        with stopwatch:
            # Never below 0, because -1 would wait for ever.
            is_our_turn = one_batch_at_a_time.acquire(timeout=max(0, stop_at - monotonic()))
        if not is_our_turn:
            return OUT_OF_TIME
        try:
            # Another visitor may have fetched some of them while we waited.
            fetched = saved_forecasts.get_many(missing)
            if not fetched:
                if monotonic() >= stop_at:
                    return OUT_OF_TIME
                fetched = _fetch_next_batch(missing, stopwatch)
                if isinstance(fetched, Waiting | Busy):
                    return fetched
        finally:
            one_batch_at_a_time.release()
        found.update(fetched)
    return Done([found[key] for key in keys])
