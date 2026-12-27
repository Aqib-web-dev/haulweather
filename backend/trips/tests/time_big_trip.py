"""Time our own calculations for a made-up trip the size of Los Angeles to New York.

A script, not a test. Run it from the backend folder, with nothing else busy:

    uv run --no-project --python .venv/bin/python --env-file ../.env.example \
        python -m trips.tests.time_big_trip

It sends whole requests to our own addresses, with every outside service faked. For the routes,
the seconds are the ones the log calls "calculating".

For the weather they are a little more. The log counts unzipping Open-Meteo's replies as waiting,
because it happens while we wait. Here nothing else is waited for, so all of it is counted. A trip
with over 600 places takes more than one request, a minute apart. Their seconds are added up, and
the minute is skipped.
"""

import json
import logging
import os
from datetime import timedelta
from math import pi, sin
from statistics import median
from unittest.mock import patch
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit

import django

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django.setup()

from django.conf import settings  # noqa: E402
from django.core.cache import caches  # noqa: E402
from django.utils import timezone  # noqa: E402
from rest_framework.test import APIClient  # noqa: E402

from trips.clients.open_meteo import counted_tries  # noqa: E402
from trips.tests.made_up_tomtom import country_section, routes_response  # noqa: E402
from trips.tests.made_up_web import json_response  # noqa: E402

TIMES_EACH = 5
POINTS_PER_ROUTE = 38_334  # about 115,000 in all, like the real reply
RENDER_ROUTES_SECONDS = 5.6  # 25-mile checkpoints, on 26 December 2026 (Q31)

LOS_ANGELES = {"label": "Los Angeles, CA", "latitude": 34.05, "longitude": -118.24}
NEW_YORK = {"label": "New York, NY", "latitude": 40.71, "longitude": -74.0}


def made_up_road(bulge):
    """A winding line between the two cities, up to `bulge` degrees north of the straight one."""
    last = POINTS_PER_ROUTE - 1
    points = []
    for number in range(POINTS_PER_ROUTE):
        share = number / last
        winding = 0.2 * sin(share * 20 * pi) + 0.02 * sin(share * 300 * pi)
        winding += 0.002 * sin(share * 3000 * pi)
        latitude = 34.05 + 6.66 * share + bulge * sin(share * pi) + winding
        points.append(
            {"latitude": round(latitude, 5), "longitude": round(-118.24 + 44.24 * share, 5)}
        )
    return points


def made_up_route(bulge, miles, hours):
    last, seconds, metres = POINTS_PER_ROUTE - 1, hours * 3600, miles * 1609.344
    indexes = [*range(0, last, 150), last]
    return {
        "summary": {"lengthInMeters": metres, "travelTimeInSeconds": seconds},
        "legs": [{"summary": {}, "points": made_up_road(bulge)}],
        "progress": [
            {
                "pointIndex": index,
                "travelTimeInSeconds": round(seconds * index / last),
                "distanceInMeters": round(metres * index / last),
            }
            for index in indexes
        ],
        "sections": [country_section("USA", 0, last)],
    }


def clear_saved():
    for name in settings.CACHES:
        caches[name].clear()
    counted_tries.clear()


def time_routes(client, tomtom_reply, interval_miles):
    """The middle time of several tries, and the last reply."""

    def answer(request, *args, **kwargs):
        if "calculateRoute" in request.full_url:
            return tomtom_reply
        raise URLError("faked")  # the credit, which has its own fallback

    trip = {
        "origin": {**LOS_ANGELES, "state_code": "CA"},
        "destination": {**NEW_YORK, "state_code": "NY"},
        "departure_local": f"{timezone.now() + timedelta(days=1):%Y-%m-%dT08:00}",
        "load_lb": 45_000,
        "interval_miles": interval_miles,
    }
    seconds = []
    with (
        patch("trips.clients.tomtom.urlopen", side_effect=answer),
        patch(
            "trips.views._log_seconds",
            side_effect=lambda name, service, total, waited: seconds.append(total - waited),
        ),
    ):
        for _ in range(TIMES_EACH):
            clear_saved()
            response = client.post("/api/routes", trip, format="json")
            assert response.status_code == 200, response.data
    return median(seconds), response.json()


def made_up_forecast(place_number):
    """384 hours of weather that changes every hour and is different at each place."""
    start = timezone.now().replace(hour=0, minute=0, second=0, microsecond=0)
    hours = range(384)
    waves = [sin((hour + 7 * place_number) * 0.37) for hour in hours]
    return {
        "hourly": {
            "time": [int(start.timestamp()) + 3600 * hour for hour in hours],
            "wind_gusts_10m": [round(30 + 29 * wave, 1) for wave in waves],
            "wind_speed_10m": [round(15 + 14 * wave, 1) for wave in waves],
            "rain": [round(max(0, 0.3 * wave), 3) for wave in waves],
            "showers": [round(max(0, 0.2 * -wave), 3) for wave in waves],
            "snowfall": [round(max(0, wave - 0.5), 3) for wave in waves],
        }
    }


def time_weather(client, routes_reply):
    """The middle time of several tries, and how many requests each took."""
    forecasts = [made_up_forecast(number) for number in range(100)]
    replies = {}  # by number of places, so only the first try has to make them

    def answer(request, *args, **kwargs):
        latitudes = parse_qs(urlsplit(request.full_url).query)["latitude"][0].split(",")
        size = len(latitudes)
        if size not in replies:
            replies[size] = json_response(forecasts[:size], zipped=True)
        return replies[size]

    sent = ["id", "name", "distance_miles", "driving_seconds", "rest_seconds", "checkpoints"]
    trip = {
        "search_hour": routes_reply["search_hour"],
        "load_lb": 45_000,
        "routes": [
            {
                **{name: route[name] for name in sent},
                "checkpoints": [
                    {name: stop[name] for name in ("mile", "latitude", "longitude", "arrive_at")}
                    for stop in route["checkpoints"]
                ],
            }
            for route in routes_reply["routes"]
        ],
    }
    body = json.dumps(trip)
    seconds = []

    def add_seconds(name, service, total, waited):
        seconds[-1].append(total)

    with (
        patch("trips.clients.open_meteo.urlopen", side_effect=answer),
        patch("trips.views._log_seconds", side_effect=add_seconds),
    ):
        for _ in range(1 + TIMES_EACH):
            clear_saved()
            seconds.append([])
            status = "waiting"
            while status == "waiting":
                counted_tries.clear()  # as if the minute has passed
                response = client.post("/api/weather", body, content_type="application/json")
                assert response.status_code == 200, response.data
                status = response.data["status"]
            assert status == "done", status
    return median(map(sum, seconds[1:])), len(seconds[-1])


def main():
    logging.disable()
    client = APIClient()
    tomtom_reply = routes_response(
        made_up_route(0, 2790, 45), made_up_route(2, 2850, 46), made_up_route(-2, 2900, 47)
    )
    found = {}
    for miles in (25, 10):
        routes_seconds, reply = time_routes(client, tomtom_reply, miles)
        found[miles] = (routes_seconds, *time_weather(client, reply), reply)
    times_slower = RENDER_ROUTES_SECONDS / found[25][0]
    print(f"X: Render is about {times_slower:.1f} times slower than this computer")
    for interval_miles, (routes_seconds, weather_seconds, requests, reply) in found.items():
        checkpoints = sum(len(route["checkpoints"]) for route in reply["routes"])
        grid = reply["heatmap_grid"]
        print(
            f"\n{interval_miles}-mile checkpoints: {len(reply['routes'])} routes, "
            f"{checkpoints} checkpoints, {len(grid['points'])} grid points "
            f"{grid['spacing_degrees']} degrees apart"
        )
        for name, here in {
            "Routes": routes_seconds,
            f"Weather, in {requests} request{'' if requests == 1 else 's'}": weather_seconds,
            "Both": routes_seconds + weather_seconds,
        }.items():
            on_render = here * times_slower
            print(f"  {name}: {here:.3f} s here, about {on_render:.1f} s on Render")


if __name__ == "__main__":
    main()
