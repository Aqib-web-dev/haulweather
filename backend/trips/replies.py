"""Builds the replies about routes, weather and the heatmap."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from math import ceil

from trips.clients.open_meteo import Busy, Waiting
from trips.serializers import TIME_FORMAT
from trips.services.checkpoints import (
    Checkpoint,
    arrival_text,
    build_checkpoints,
    cut_lines,
    find_rests,
    half_up,
    hours_text,
    rest_seconds,
    truck_positions,
)
from trips.services.heatmap import SLIDER_HOURS, grid_points, level_digits
from trips.services.recommendation import (
    NAMED_LEVELS,
    RouteScore,
    average_text,
    miles_text,
    missing_text,
    rank_routes,
    recommend,
    route_id,
    ruled_out_text,
    score_route,
    short_average_text,
    tag_checkpoint_index,
)
from trips.services.risk import (
    Forecast,
    Level,
    Readings,
    cause_text,
    gust_number,
    level_with_load,
    rain_number,
    snow_number,
    wind_number,
)
from trips.services.routes import Point, TruckRoute
from trips.services.time_zones import clock_text, day_clock_text

PAST_FORECAST = "The forecast doesn't reach the end of this trip. Try leaving earlier."


def time_reply(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime(TIME_FORMAT)


def _line_reply(points: list[Point]) -> list[list[float]]:
    return [[longitude, latitude] for latitude, longitude in points]


def _checkpoint_reply(checkpoint: Checkpoint, line: list[Point], depart_at: datetime) -> dict:
    return {
        "mile": checkpoint.mile,
        "latitude": checkpoint.latitude,
        "longitude": checkpoint.longitude,
        "arrive_at": time_reply(checkpoint.arrive_at),
        "mile_text": f"Mile {half_up(checkpoint.mile, 0):,}",
        "arrival_text": arrival_text(checkpoint, depart_at),
        "line": _line_reply(line),
    }


def _route_reply(route: TruckRoute, number: int, interval_miles: int, depart_at: datetime) -> dict:
    checkpoints = build_checkpoints(route, interval_miles, depart_at)
    rests = find_rests(route, depart_at)
    resting = rest_seconds(route.driving_seconds)
    time_text = f"{hours_text(route.driving_seconds)} driving"
    if resting:
        time_text += f" + {hours_text(resting)} rest"
    return {
        "id": route_id(number),
        "name": f"Route {number}",
        "distance_miles": route.distance_miles,
        "driving_seconds": route.driving_seconds,
        "rest_seconds": resting,
        "distance_text": miles_text(route.distance_miles),
        "time_text": time_text,
        "total_text": f"{hours_text(route.driving_seconds + resting)} total",
        "checkpoints": [
            _checkpoint_reply(checkpoint, line, depart_at)
            for checkpoint, line in zip(checkpoints, cut_lines(route, checkpoints), strict=True)
        ],
        "rests": [
            {
                "mile": rest.mile,
                "latitude": rest.latitude,
                "longitude": rest.longitude,
                "start_at": time_reply(rest.start_at),
            }
            for rest in rests
        ],
        "truck_positions": truck_positions(route, rests, depart_at),
        "arrives_after_slider": route.driving_seconds + resting > SLIDER_HOURS * 3600,
    }


def route_replies(
    routes: list[TruckRoute], interval_miles: int, depart_at: datetime, first_number: int = 1
) -> list[dict]:
    return [
        _route_reply(route, number, interval_miles, depart_at)
        for number, route in enumerate(routes, first_number)
    ]


def grid_reply(routes: list[TruckRoute]) -> dict:
    spacing, points = grid_points(
        [route.points for route in routes], [route.step_miles for route in routes]
    )
    return {
        "spacing_degrees": spacing,
        "is_approximate": spacing > 0.2,
        "points": _line_reply(points),
    }


def slider_reply(depart_at: datetime, zone) -> list[dict]:
    """A step for each hour from the departure, in the origin's time zone."""
    moments = [depart_at + timedelta(hours=hour) for hour in range(SLIDER_HOURS + 1)]
    return [
        {
            "day_time_text": day_clock_text(moment, zone),
            "time_text": clock_text(moment, zone).rpartition(" ")[0],  # "2:20 PM", with no zone
        }
        for moment in moments
    ]


def _count_text(count: int, thing: str) -> str:
    return f"{count} {thing}{'' if count == 1 else 's'}"


def about_hours_text(seconds: float) -> str:
    """Such as "about 2 hours". Rounded up, so never too early."""
    return f"about {_count_text(max(1, ceil(seconds / 3600)), 'hour')}"


def _retry_text(seconds: int) -> str:
    minutes = ceil(seconds / 60)
    when = f"about {_count_text(minutes, 'minute')}" if minutes < 60 else about_hours_text(seconds)
    return f"Try again in {when}"


def not_ready_reply(result: Waiting | Busy) -> dict:
    """What the page gets when we don't have every forecast yet. Never any levels."""
    if isinstance(result, Waiting):
        return {
            "status": "waiting",
            "wait_seconds": result.wait_seconds,
            "was_refused": result.was_refused,
        }
    return {
        "status": "busy",
        "message": "The weather service is busy",
        "retry_text": None if result.retry_seconds is None else _retry_text(result.retry_seconds),
    }


def _reading_text(value: float | None, number: Callable[[float], str], unit: str) -> str:
    return "Missing" if value is None else f"{number(value)} {unit}"


def _checkpoint_weather(readings: Readings, level: Level, load_lb: int) -> dict:
    return {
        "level": level.name.lower(),
        "cause_text": cause_text(readings, load_lb),
        "gust_text": _reading_text(readings.gust_mph, gust_number, "mph"),
        "wind_text": _reading_text(readings.wind_mph, wind_number, "mph"),
        "rain_text": _reading_text(readings.rain_in, rain_number, "in/hr"),
        "snow_text": _reading_text(readings.snow_in, snow_number, "in/hr"),
    }


def checkpoint_places(routes: list[dict]) -> list[Point]:
    return [
        (checkpoint["latitude"], checkpoint["longitude"])
        for route in routes
        for checkpoint in route["checkpoints"]
    ]


def _score_reply(score: RouteScore) -> dict:
    return {
        "id": score.route_id,
        "average_text": average_text(score),
        "short_average_text": short_average_text(score),
        "miles_by_level": [
            {"level": level.name.lower(), "miles_text": miles_text(score.miles_by_level[level])}
            for level in (*NAMED_LEVELS, Level.LOW, Level.UNKNOWN)
        ],
        "missing_text": missing_text(score),
        "ruled_out_text": ruled_out_text(score),
    }


def _recommendation_reply(routes: list[dict], scores: list[RouteScore]) -> dict:
    best = recommend(scores)
    tag_index = None
    if best.route_id:
        (best_route,) = [route for route in routes if route["id"] == best.route_id]
        others = [route for route in routes if route is not best_route]
        tag_index = tag_checkpoint_index(best_route, others)
    return {
        "route_id": best.route_id,
        "headline": best.headline,
        "reasons": best.reasons,
        "tag_checkpoint_index": tag_index,
    }


def weather_reply(routes: list[dict], forecasts: list[Forecast], load_lb: int) -> dict:
    """The forecasts are for `checkpoint_places`, in the same order."""
    remaining = iter(forecasts)
    runs_past = False
    scores, replies = [], []
    for route in routes:
        levels, checkpoints = [], []
        for checkpoint in route["checkpoints"]:
            forecast, arrive_at = next(remaining), checkpoint["arrive_at"]
            runs_past = runs_past or forecast.ends_before(arrive_at)
            readings = forecast.readings_at(arrive_at)
            level = level_with_load(readings, load_lb)
            levels.append(level)
            checkpoints.append(_checkpoint_weather(readings, level, load_lb))
        score = score_route(route, levels)
        scores.append(score)
        replies.append({**_score_reply(score), "checkpoints": checkpoints})
    # By number, so that on a tie the fastest route is the one in `extra_time_texts`.
    scores.sort(key=lambda score: score.route_id)
    return {
        "status": "done",
        "route_order": [score.route_id for score in rank_routes(scores)],
        "runs_past_forecast_note": PAST_FORECAST if runs_past else None,
        "recommendation": _recommendation_reply(routes, scores),
        "routes": replies,
    }


def heatmap_places(sent: dict) -> list[Point]:
    """Checkpoints first: their forecasts are already saved."""
    return sent["checkpoints"] + sent["grid_points"]


def heatmap_reply(sent: dict, forecasts: list[Forecast]) -> dict:
    """The forecasts are for `heatmap_places`, in the same order."""
    digits = [level_digits(forecast, sent["depart_at"], sent["load_lb"]) for forecast in forecasts]
    checkpoint_count = len(sent["checkpoints"])
    return {
        "status": "done",
        "grid": _by_button(digits[checkpoint_count:]),
        "checkpoints": _by_button(digits[:checkpoint_count]),
    }


def _by_button(digits: list[dict[str, str]]) -> dict[str, list[str]]:
    return {
        button: [each[button] for each in digits] for button in ("overall", "wind", "rain", "snow")
    }
