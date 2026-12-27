"""Time our own calculations for a made-up trip the size of Los Angeles to New York.

A script, not a test. Run it from the backend folder, with nothing else busy:

    uv run --no-project --python .venv/bin/python --env-file ../.env.example \
        python -m trips.tests.time_big_trip

It sends whole requests to our own addresses, with every outside service faked. For the routes,
the seconds are the ones the log calls "calculating".

For the weather and the heatmap they are a little more. The log counts unzipping Open-Meteo's
replies as waiting, because it happens while we wait. Here nothing else is waited for, so all of it
is counted. Over 600 places take more than one request, a minute apart. Their seconds are added up,
and the minute is skipped. The heatmap comes straight after the weather, so the checkpoints'
forecasts are already saved.

The Render numbers are estimates: the time here multiplied by `TIMES_SLOWER`.
"""

import json
import logging
import os
from contextlib import ExitStack, contextmanager
from datetime import timedelta
from math import pi, sin
from statistics import median
from time import perf_counter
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

from trips import replies, views  # noqa: E402
from trips.clients import open_meteo  # noqa: E402
from trips.services import routes  # noqa: E402
from trips.tests.made_up_tomtom import country_section, routes_response  # noqa: E402
from trips.tests.made_up_web import json_response  # noqa: E402

TIMES_EACH = 5
POINTS_PER_ROUTE = 38_334  # about 115,000 in all, like the real reply
# X: the routes with 25-mile checkpoints took 5.6 s on Render on 26 December 2026 (Q31), and the
# same code took 0.405 s on the Mac this was written on. It isn't worked out again on each run,
# because the code is faster now and the 5.6 s isn't.
TIMES_SLOWER = 13.8
# What to time inside each request, as (where it is looked up, its name). None is inside another.
STEPS = {
    "miles along each route": (routes, "cumulative_miles"),
    "simpler lines": (replies, "cut_lines"),
    "grid points": (views, "grid_reply"),
    "unzipping forecasts": (open_meteo, "read_body"),
    "reading forecasts": (open_meteo, "_read_forecasts"),
    "weather reply": (views, "weather_reply"),
    "heatmap levels": (views, "heatmap_reply"),
}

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
    open_meteo.counted_tries.clear()


class Timings:
    """The seconds of every try, for a whole part and for each of its steps."""

    def __init__(self):
        self.tries = []
        self.requests = 0

    def start_try(self):
        self.tries.append(dict.fromkeys(["total", *STEPS], 0.0))
        self.requests = 0

    def add_request(self, seconds):
        self.tries[-1]["total"] += seconds
        self.requests += 1

    def middle(self, name="total"):
        return median(each[name] for each in self.tries)

    def timed(self, step):
        """The step's own work, with its seconds added to this try."""
        real = getattr(*STEPS[step])

        def work(*values, **options):
            started = perf_counter()
            try:
                return real(*values, **options)
            finally:
                self.tries[-1][step] += perf_counter() - started

        return work

    @contextmanager
    def watching(self, seconds_of):
        """Add up each request the view logs. `seconds_of` gets the logged total and wait."""

        def add_seconds(name, service, total, waited):
            self.add_request(seconds_of(total, waited))

        with ExitStack() as patches:
            patches.enter_context(patch.object(views, "_log_seconds", add_seconds))
            for step, (place, name) in STEPS.items():
                patches.enter_context(patch.object(place, name, self.timed(step)))
            yield


def time_routes(client, tomtom_reply, interval_miles):
    """The timings, and the last reply."""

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
    timings = Timings()
    for _ in range(TIMES_EACH):
        clear_saved()
        timings.start_try()
        with (
            patch("trips.clients.tomtom.urlopen", side_effect=answer),
            # Reading the reply counts as waiting in the log, so it isn't in the total.
            timings.watching(lambda total, waited: total - waited),
        ):
            response = client.post("/api/routes", trip, format="json")
        assert response.status_code == 200, response.data
    return timings, response.json()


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


def ask_until_done(client, address, body):
    """The same request until it has every forecast, as the page does."""
    status = "waiting"
    while status == "waiting":
        open_meteo.counted_tries.clear()  # as if the minute has passed
        response = client.post(address, body, content_type="application/json")
        assert response.status_code == 200, response.data
        status = response.data["status"]
    assert status == "done", status


def weather_body(routes_reply):
    sent = ["id", "name", "distance_miles", "driving_seconds", "rest_seconds"]
    stop_names = ["mile", "latitude", "longitude", "arrive_at"]
    return json.dumps(
        {
            "search_hour": routes_reply["search_hour"],
            "load_lb": 45_000,
            "routes": [
                {name: route[name] for name in sent}
                | {
                    "checkpoints": [
                        {name: stop[name] for name in stop_names} for stop in route["checkpoints"]
                    ]
                }
                for route in routes_reply["routes"]
            ],
        }
    )


def heatmap_body(routes_reply):
    return json.dumps(
        {
            "search_hour": routes_reply["search_hour"],
            "load_lb": 45_000,
            "depart_at": routes_reply["depart_at"],
            "grid_points": routes_reply["heatmap_grid"]["points"],
            "checkpoints": [
                [stop["longitude"], stop["latitude"]]
                for route in routes_reply["routes"]
                for stop in route["checkpoints"]
            ],
        }
    )


def time_weather_and_heatmap(client, routes_reply):
    forecasts = [made_up_forecast(number) for number in range(100)]
    zipped = {}  # by number of places, so only the first try has to make them

    def answer(request, *args, **kwargs):
        latitudes = parse_qs(urlsplit(request.full_url).query)["latitude"][0].split(",")
        size = len(latitudes)
        if size not in zipped:
            zipped[size] = json_response(forecasts[:size], zipped=True)
        return zipped[size]

    asked = {
        "/api/weather": (weather_body(routes_reply), Timings()),
        "/api/heatmap": (heatmap_body(routes_reply), Timings()),
    }
    with patch("trips.clients.open_meteo.urlopen", side_effect=answer):
        for _ in range(1 + TIMES_EACH):
            clear_saved()
            for address, (body, timings) in asked.items():
                timings.start_try()
                with timings.watching(lambda total, waited: total):
                    ask_until_done(client, address, body)
    for _, timings in asked.values():
        del timings.tries[0]  # it also made the replies
    return [timings for _, timings in asked.values()]


def print_seconds(name, seconds):
    print(f"  {name}: {seconds:.3f} s here, about {seconds * TIMES_SLOWER:.1f} s on Render")


def main():
    logging.disable()
    client = APIClient()
    tomtom_reply = routes_response(
        made_up_route(0, 2790, 45), made_up_route(2, 2850, 46), made_up_route(-2, 2900, 47)
    )
    print(f"X: Render is about {TIMES_SLOWER} times slower than this computer")
    for interval_miles in (25, 10):
        routes_timings, reply = time_routes(client, tomtom_reply, interval_miles)
        weather_timings, heatmap_timings = time_weather_and_heatmap(client, reply)
        checkpoints = sum(len(route["checkpoints"]) for route in reply["routes"])
        grid = reply["heatmap_grid"]
        print(
            f"\n{interval_miles}-mile checkpoints: {len(reply['routes'])} routes, "
            f"{checkpoints} checkpoints, {len(grid['points'])} grid points "
            f"{grid['spacing_degrees']} degrees apart"
        )
        parts = {"Routes": routes_timings, "Weather": weather_timings, "Heatmap": heatmap_timings}
        for name, timings in parts.items():
            count = timings.requests
            print_seconds(
                f"{name}, in {count} request{'' if count == 1 else 's'}", timings.middle()
            )
            steps = {step: timings.middle(step) for step in STEPS}
            steps["the rest"] = timings.middle() - sum(steps.values())
            print("    " + ", ".join(f"{step} {t:.3f}" for step, t in steps.items() if t))
        print_seconds("All three", sum(timings.middle() for timings in parts.values()))


if __name__ == "__main__":
    main()
