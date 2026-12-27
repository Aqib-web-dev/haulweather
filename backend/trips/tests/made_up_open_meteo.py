"""Made-up Open-Meteo replies for the tests."""

import json
from datetime import UTC, datetime

HOURLY = "Hourly API request limit exceeded. Please try again in the next hour."
DAILY = "Daily API request limit exceeded. Please try again tomorrow."
MINUTELY = "Minutely API request limit exceeded. Please try again in one minute."

START_AT = datetime(2026, 12, 26, tzinfo=UTC)
START_SECONDS = int(START_AT.timestamp())


def made_up_place(first_gust=10.0, hours=3, **changes):
    """One place's part of a reply. Gusts go up by 1 an hour. A change to None leaves it out."""
    hourly = {
        "time": [START_SECONDS + 3600 * hour for hour in range(hours)],
        "wind_gusts_10m": [first_gust + hour for hour in range(hours)],
        "wind_speed_10m": [5.0] * hours,
        "rain": [0.25] * hours,
        "showers": [0.5] * hours,
        "snowfall": [0.75] * hours,
        **changes,
    }
    return {"hourly": {name: values for name, values in hourly.items() if values is not None}}


def limit_reason(reason):
    return json.dumps({"error": True, "reason": reason}).encode()
