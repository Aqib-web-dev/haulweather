"""The routes' total times against each other, and the wording for them."""

from trips.services.checkpoints import hours_number, rest_seconds
from trips.services.routes import MOST_ROUTES


def route_id(number: int) -> str:
    return f"route-{number}"


def extra_time_texts(driving_seconds: list[float]) -> dict[str, str]:
    """For every route in order, how much longer it takes than the fastest, rests included."""
    totals = [driving + rest_seconds(driving) for driving in driving_seconds]
    fastest = totals.index(min(totals))
    return {
        route_id(index + 1): "Fastest route"
        if index == fastest
        else _longer_text(total - totals[fastest])
        for index, total in enumerate(totals)
    }


def _longer_text(seconds: float) -> str:
    hours = hours_number(seconds)
    if hours == "0":
        return "About the same time as the fastest"
    return f"{hours} hour{'' if hours == '1' else 's'} longer than the fastest"


def route_count_note(count: int, some_failed: bool) -> str | None:
    """Why there are fewer than 3 routes, once the backups have been tried."""
    if count >= MOST_ROUTES:
        return None
    if some_failed:  # so we can't say what the other routes were like
        return f"Couldn't look for another route. Showing the {count} we found."
    found = f"Only {count} distinct route{'' if count == 1 else 's'} found."
    return f"{found} Other truck routes were too similar, much longer or left the US."
