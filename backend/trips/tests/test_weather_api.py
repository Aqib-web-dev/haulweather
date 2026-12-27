import json
from datetime import UTC, datetime, timedelta
from unittest.mock import patch
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit

from django.test import override_settings
from rest_framework.test import APISimpleTestCase

from trips import views
from trips.clients import open_meteo
from trips.clients.open_meteo import Busy
from trips.tests.clear_caches import ClearCachesMixin
from trips.tests.made_up_open_meteo import (
    DAILY,
    HOURLY,
    MINUTELY,
    START_AT,
    limit_reason,
    made_up_place,
)
from trips.tests.made_up_tomtom import route_result, routes_response
from trips.tests.made_up_web import json_response, refusal

NOW = datetime(2026, 12, 26, 18, 5, 30, tzinfo=UTC)
SEARCH_HOUR = "2026-12-26T18:00:00Z"
HOURS = 384
FIRST_HOUR = 21  # the forecast hour for the made-up departure at 20:20
PLACE = (41.17, -104.83)

WEATHER_AGAIN = "Plan the trip again to see the weather"
PAST_FORECAST = "The forecast doesn't reach the end of this trip. Try leaving earlier."
BUSY = {"status": "busy", "message": "The weather service is busy", "retry_text": None}
SERVER_ERROR = {"code": "server_error", "message": "Something went wrong on our side"}


def hourly(*values, usual=0.0):
    """These values from the departure's forecast hour on, and the usual one in every other."""
    before = [usual] * FIRST_HOUR
    return [*before, *values, *[usual] * (HOURS - FIRST_HOUR - len(values))]


def weather(gusts=(), wind=(), rain=(), showers=(), snow=()):
    """One place's forecast. What isn't given is calm and dry."""
    return made_up_place(
        hours=HOURS,
        wind_gusts_10m=hourly(*gusts),
        wind_speed_10m=hourly(*wind),
        rain=hourly(*rain),
        showers=hourly(*showers),
        snowfall=hourly(*snow),
    )


def checkpoint(mile, arrive_at="2026-12-26T20:20:00Z", place=PLACE, **changes):
    latitude, longitude = place
    return {
        "mile": mile,
        "latitude": latitude,
        "longitude": longitude,
        "arrive_at": arrive_at,
        **changes,
    }


def route(number=1, checkpoints=None, **changes):
    return {
        "id": f"route-{number}",
        "name": f"Route {number}",
        "distance_miles": 25.5,
        "driving_seconds": 1800.5,
        "rest_seconds": 0,
        "checkpoints": checkpoints or [checkpoint(0), checkpoint(25.5)],
        **changes,
    }


USUAL_ROUTES = [route()]


@override_settings(WEATHER_URL="https://weather.example/v1/forecast", WORKER_SECRET="made-up")
class WeatherApiCase(ClearCachesMixin, APISimpleTestCase):
    maxDiff = None

    def setUp(self):
        self.start_over()
        for target, stand_in in {
            "trips.clients.open_meteo.urlopen": lambda *a, **k: self.answer(*a, **k),
            "django.utils.timezone.now": lambda: self.now,
        }.items():
            patcher = patch(target, stand_in)
            patcher.start()
            self.addCleanup(patcher.stop)

    def start_over(self):
        super().setUp()
        self.now = NOW
        self.sizes = []  # how many places each request asked for
        self.errors = []  # one for each request: None, an error, or the reason for a refusal
        self.usual_forecast = weather()
        self.forecasts = {}  # by latitude, for places that need their own

    def answer(self, request, timeout):
        latitudes = parse_qs(urlsplit(request.full_url).query)["latitude"][0].split(",")
        self.sizes.append(len(latitudes))
        error = self.errors.pop(0) if self.errors else None
        if isinstance(error, str):
            raise refusal(request, limit_reason(error), status=429)
        if error:
            raise error
        return json_response(
            [self.forecasts.get(float(latitude), self.usual_forecast) for latitude in latitudes]
        )

    def ask(self, routes=USUAL_ROUTES, **changes):
        sent = {
            "search_hour": SEARCH_HOUR,
            "load_lb": 20_000,
            "routes": routes,
            **changes,
        }
        sent = {name: value for name, value in sent.items() if value != "missing"}
        # Python would write infinity as "Infinity", which isn't JSON. 1e400 is, and means it.
        body = json.dumps(sent).replace("Infinity", "1e400")
        return self.client.generic("POST", "/api/weather", body, content_type="application/json")

    def ask_done(self, routes=USUAL_ROUTES, **changes):
        response = self.ask(routes, **changes)
        self.assertEqual(response.status_code, 200, response.content)
        reply = response.json()
        self.assertEqual(reply["status"], "done")
        return reply

    def plan_the_longest_trip(self):
        """Our own routes address's reply for it, with 362 checkpoints on each of 3 routes."""
        roads = [
            route_result(driving_seconds=230_000, metres=5_800_000.7, latitude=40 + n, spacing=2)
            for n in range(3)
        ]
        ends = [
            {"label": "Made Up", "latitude": 40.0, "longitude": longitude, "state_code": "KS"}
            for longitude in (-100.0, -98.0)
        ]
        trip = {
            "origin": ends[0],
            "destination": ends[1],
            "departure_local": "2027-01-05T12:05",  # 10 days ahead, less a few seconds
            "load_lb": 50_000,
            "interval_miles": 10,
        }

        def tomtom(request, timeout):
            if "/copyrights/" in request.full_url:
                raise URLError("made up")
            return routes_response(*roads)

        with (
            override_settings(TOMTOM_API_KEY="made-up"),
            patch("trips.clients.tomtom.urlopen", tomtom),
        ):
            return self.client.post("/api/routes", trip, format="json").json()

    def first_checkpoint(self, forecast, **changes):
        self.start_over()
        self.usual_forecast = forecast
        return self.ask_done(**changes)["routes"][0]["checkpoints"][0]


class DoneTests(WeatherApiCase):
    def test_the_whole_reply(self):
        self.usual_forecast = weather(
            gusts=[40.2, 56], wind=[18, 22.5], rain=[0.06, 0], showers=[0.04, 0], snow=[0, 0.7]
        )
        later = checkpoint(25.5, "2026-12-26T21:20:00Z")

        response = self.ask([route(checkpoints=[checkpoint(0), later])], load_lb=45_000)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "status": "done",
                "route_order": ["route-1"],
                "runs_past_forecast_note": None,
                "recommendation": {
                    "route_id": None,
                    "headline": "No safe route for this departure time",
                    "reasons": [
                        "Route 1 was ruled out because it has 13 No Travel miles",
                        "Try another departure time",
                    ],
                    "tag_checkpoint_index": None,
                },
                "routes": [
                    {
                        "id": "route-1",
                        "average_text": "Average risk 4.5 of 5, between Severe and No Travel",
                        "short_average_text": "average risk 4.5 of 5, between Severe and No Travel",
                        "miles_by_level": [
                            {"level": "no_travel", "miles_text": "13 miles"},
                            {"level": "severe", "miles_text": "13 miles"},
                            {"level": "high", "miles_text": "0 miles"},
                            {"level": "moderate", "miles_text": "0 miles"},
                            {"level": "low", "miles_text": "0 miles"},
                            {"level": "unknown", "miles_text": "0 miles"},
                        ],
                        "missing_text": None,
                        "ruled_out_text": "Ruled out because it has 13 No Travel miles",
                        "checkpoints": [
                            {
                                "level": "severe",
                                "cause_text": "Severe: 40.2 mph gusts with a 45,000 lb load",
                                "gust_text": "40.2 mph",
                                "wind_text": "18 mph",
                                "rain_text": "0.10 in/hr",
                                "snow_text": "0.00 in/hr",
                            },
                            {
                                "level": "no_travel",
                                "cause_text": "No Travel: 56 mph gusts",
                                "gust_text": "56 mph",
                                "wind_text": "22.5 mph",
                                "rain_text": "0.00 in/hr",
                                "snow_text": "0.70 in/hr",
                            },
                        ],
                    }
                ],
            },
        )

    def test_recommends_a_route_and_ranks_the_rest(self):
        # One place for each kind of weather, and a road north of the others for the second route.
        calm, bend, windy, stormy = (40, -100), (41, -99.5), (42, -100), (43, -100)
        self.forecasts = {42: weather(gusts=[50]), 43: weather(gusts=[60])}

        def through(number, hours, *places):
            stops = [checkpoint(20 * mile, place=place) for mile, place in enumerate(places)]
            length = stops[-1]["mile"]
            return route(number, stops, distance_miles=length, driving_seconds=hours * 3600)

        reply = self.ask_done(
            [
                through(1, 1, calm, stormy, calm),
                through(2, 2.5, calm, bend, calm, calm),
                through(3, 2, calm, windy, calm),
            ]
        )

        self.assertEqual(reply["route_order"], ["route-2", "route-3", "route-1"])
        self.assertEqual(
            reply["recommendation"],
            {
                "route_id": "route-2",
                "headline": "Route 2 is recommended",
                "reasons": ["1.5 hours longer than the fastest route, avoids 20 No Travel miles"],
                "tag_checkpoint_index": 1,
            },
        )
        self.assertEqual(
            [each["id"] for each in reply["routes"]], ["route-1", "route-2", "route-3"]
        )
        self.assertEqual(
            [each["ruled_out_text"] for each in reply["routes"]],
            ["Ruled out because it has 20 No Travel miles", None, None],
        )
        self.assertEqual(reply["routes"][1]["average_text"], "Average risk 1.0 of 5, Low")

    def test_a_tie_is_settled_by_the_number_whatever_order_the_routes_are_sent_in(self):
        reply = self.ask_done([route(3), route(1), route(2)])

        self.assertEqual(reply["route_order"], ["route-1", "route-2", "route-3"])
        self.assertEqual(reply["recommendation"]["route_id"], "route-1")
        self.assertEqual(reply["recommendation"]["reasons"], ["It is also the fastest route"])

    def test_rest_counts_in_the_total_time(self):
        reply = self.ask_done([route(1, rest_seconds=36_000), route(2, driving_seconds=7200)])

        self.assertEqual(reply["recommendation"]["route_id"], "route-2")

    def test_nothing_is_recommended_when_all_the_weather_is_missing(self):
        self.usual_forecast = weather(gusts=[None])

        reply = self.ask_done([route(1), route(2)])

        self.assertEqual(reply["route_order"], ["route-1", "route-2"])
        self.assertEqual(
            reply["recommendation"],
            {
                "route_id": None,
                "headline": "No route can be recommended",
                "reasons": [
                    "Route 1 was ruled out because weather is missing for 26 of its 26 miles",
                    "Route 2 was ruled out because weather is missing for 26 of its 26 miles",
                    "Try another departure time",
                ],
                "tag_checkpoint_index": None,
            },
        )
        for each in reply["routes"]:
            self.assertEqual(each["average_text"], "Not enough weather data")
            self.assertEqual(each["short_average_text"], "Not enough weather data")
            self.assertEqual(each["missing_text"], "Weather missing for 26 of 26 miles")
            self.assertEqual(
                each["miles_by_level"][-1], {"level": "unknown", "miles_text": "26 miles"}
            )

    def test_each_checkpoint_has_the_weather_for_its_arrival(self):
        # All at the same place, so only the time can tell them apart.
        self.usual_forecast = weather(gusts=[10, 26, 36, 46, 56])
        arrivals = {
            "2026-12-26T20:20:00Z": "low",
            "2026-12-26T21:00:00Z": "low",
            "2026-12-26T21:00:01Z": "moderate",
            "2026-12-26T22:20:00Z": "high",
            "2026-12-26T23:59:59Z": "severe",
            "2026-12-27T00:20:00Z": "no_travel",
            "2026-12-27T01:20:00Z": "low",
        }
        checkpoints = [checkpoint(mile, arrival) for mile, arrival in enumerate(arrivals)]

        (reply,) = self.ask_done([route(checkpoints=checkpoints)])["routes"]

        self.assertEqual([stop["level"] for stop in reply["checkpoints"]], list(arrivals.values()))
        self.assertEqual(self.sizes, [1])

    def test_routes_keep_their_order_and_each_checkpoint_its_own_place(self):
        places = {latitude: (latitude, -104.0) for latitude in (40, 41, 42, 43, 44)}
        self.forecasts = {latitude: weather(gusts=[latitude / 2]) for latitude in places}
        routes = [
            route(3, [checkpoint(mile, place=places[41 + mile]) for mile in range(3)]),
            route(1, [checkpoint(mile, place=places[43 + mile]) for mile in range(2)]),
            route(2, [checkpoint(mile, place=places[41 - mile]) for mile in range(2)]),
        ]

        reply = self.ask_done(routes)["routes"]

        self.assertEqual(
            [(each["id"], [stop["gust_text"] for stop in each["checkpoints"]]) for each in reply],
            [
                ("route-3", ["20.5 mph", "21 mph", "21.5 mph"]),
                ("route-1", ["21.5 mph", "22 mph"]),
                ("route-2", ["20.5 mph", "20 mph"]),
            ],
        )

    def test_the_load_changes_the_level(self):
        for load_lb, level, cause in [
            (40_000, "high", "High: 40 mph gusts"),
            (45_000, "severe", "Severe: 40 mph gusts with a 45,000 lb load"),
        ]:
            with self.subTest(load_lb=load_lb):
                stop = self.first_checkpoint(weather(gusts=[40]), load_lb=load_lb)
                self.assertEqual((stop["level"], stop["cause_text"]), (level, cause))
                self.assertEqual(stop["gust_text"], "40 mph")

    def test_texts(self):
        cases = [
            ({"gusts": [40.2]}, "gust_text", "40.2 mph"),
            ({"gusts": [-0.0]}, "gust_text", "0 mph"),
            ({"gusts": [None]}, "gust_text", "Missing"),
            ({"wind": [18.0]}, "wind_text", "18 mph"),
            ({"wind": [34.96]}, "wind_text", "35 mph"),
            ({"wind": [None]}, "wind_text", "Missing"),
            ({"rain": [0.02], "showers": [0.08]}, "rain_text", "0.10 in/hr"),
            ({"rain": [0.499]}, "rain_text", "0.499 in/hr"),
            ({"rain": [None]}, "rain_text", "Missing"),
            ({"showers": [None]}, "rain_text", "Missing"),
            ({"snow": [0.7]}, "snow_text", "0.70 in/hr"),
            ({"snow": [None]}, "snow_text", "Missing"),
        ]
        for readings, name, text in cases:
            with self.subTest(readings=readings):
                self.assertEqual(self.first_checkpoint(weather(**readings))[name], text)

    def test_missing_readings(self):
        for readings, level, cause in [
            ({"gusts": [None]}, "unknown", "Unknown: no wind forecast"),
            ({"gusts": [None], "rain": [1.2]}, "no_travel", "No Travel: 1.20 in/hr rain"),
            ({"wind": [None]}, "low", "Low"),  # steady wind has no level
        ]:
            with self.subTest(readings=readings):
                stop = self.first_checkpoint(weather(**readings))
                self.assertEqual((stop["level"], stop["cause_text"]), (level, cause))

    def test_the_note_is_only_for_an_arrival_past_the_last_hour(self):
        last = START_AT + timedelta(hours=HOURS - 1)
        no_readings = made_up_place(hours=HOURS, **dict.fromkeys(open_meteo.READING_NAMES.values()))
        # Fetched after midnight for a search that started before it.
        starts_late = weather()
        starts_late["hourly"]["time"] = [time + 24 * 3600 for time in starts_late["hourly"]["time"]]
        for name, forecast, arrival, note, level in [
            ("at the last hour", weather(), last, None, "low"),
            ("a second later", weather(), last + timedelta(seconds=1), PAST_FORECAST, "unknown"),
            ("a gap in the last hour", no_readings, last, None, "unknown"),
            ("before the first hour", starts_late, NOW, None, "unknown"),
        ]:
            with self.subTest(name):
                self.start_over()
                self.usual_forecast = forecast
                end = checkpoint(25.5, f"{arrival:%Y-%m-%dT%H:%M:%SZ}")
                routes = [route(1), route(2, [checkpoint(0), end])]

                reply = self.ask_done(routes)

                self.assertEqual(reply["runs_past_forecast_note"], note)
                self.assertEqual(reply["routes"][1]["checkpoints"][1]["level"], level)

    def test_the_note_shows_when_only_the_first_route_runs_past_the_forecast(self):
        too_late = START_AT + timedelta(hours=HOURS)
        end = checkpoint(25.5, f"{too_late:%Y-%m-%dT%H:%M:%SZ}")

        reply = self.ask_done([route(1, [checkpoint(0), end]), route(2)])

        self.assertEqual(reply["runs_past_forecast_note"], PAST_FORECAST)
        levels = [[stop["level"] for stop in each["checkpoints"]] for each in reply["routes"]]
        self.assertEqual(levels, [["low", "unknown"], ["low", "low"]])

    def test_the_longest_trip_the_routes_reply_can_send_is_accepted(self):
        planned = self.plan_the_longest_trip()
        names = ["id", "name", "distance_miles", "driving_seconds", "rest_seconds", "checkpoints"]
        routes = [{name: each[name] for name in names} for each in planned["routes"]]
        self.assertEqual([len(each["checkpoints"]) for each in routes], [362] * 3)

        response = self.ask(routes, search_hour=planned["search_hour"], load_lb=50_000)

        # Too many places for one minute, so this is the first part.
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "waiting")
        self.assertEqual(self.sizes, [100] * 6)


class NotReadyTests(WeatherApiCase):
    def many_places(self, count=150):
        places = [(round(30 + number / 100, 2), -100.0) for number in range(count)]
        return [route(checkpoints=[checkpoint(mile, place=at) for mile, at in enumerate(places)])]

    def test_a_partly_fetched_trip_has_no_levels(self):
        waiting = {"status": "waiting", "wait_seconds": 60, "was_refused": True}
        for errors, expected in [
            ([None, MINUTELY], waiting),
            ([None, HOURLY], BUSY),
            ([None, DAILY], BUSY),
            ([None, URLError("no"), URLError("no")], BUSY),
        ]:
            with self.subTest(errors=errors):
                self.start_over()
                self.errors = errors[:]
                with self.assertLogs("trips"):  # so the warnings stay out of the test's output
                    response = self.ask(self.many_places())
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), expected)

                self.sizes.clear()
                (reply,) = self.ask_done(self.many_places())["routes"]
                self.assertEqual(len(reply["checkpoints"]), 150)
                self.assertEqual(self.sizes, [50])

    def test_a_planned_wait_is_not_a_refusal(self):
        with patch("trips.clients.open_meteo.monotonic", return_value=1000.0):
            open_meteo.counted_tries.append((980.0, 600))
            reply = self.ask().json()
        self.assertEqual(reply, {"status": "waiting", "wait_seconds": 40, "was_refused": False})

    def test_our_own_count_says_when_to_try_again(self):
        with patch("trips.clients.open_meteo.monotonic", return_value=5000.0):
            open_meteo.counted_tries.append((5000.0 - 1230, 5000))
            reply = self.ask().json()
        self.assertEqual(reply, {**BUSY, "retry_text": "Try again in about 40 minutes"})

    def test_when_to_try_again_is_never_too_early(self):
        for seconds, when in [
            (1, "about 1 minute"),
            (60, "about 1 minute"),
            (61, "about 2 minutes"),
            (2400, "about 40 minutes"),
            (2401, "about 41 minutes"),
            (59 * 60, "about 59 minutes"),
            (59 * 60 + 1, "about 1 hour"),
            (3600, "about 1 hour"),
            (3601, "about 2 hours"),
            (24 * 3600, "about 24 hours"),
        ]:
            with (
                self.subTest(seconds=seconds),
                patch.object(views, "get_forecasts", return_value=Busy(seconds)),
            ):
                self.assertEqual(self.ask().json()["retry_text"], f"Try again in {when}")


class InputTests(WeatherApiCase):
    def assert_refused(self, response):
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(response.json(), {"code": "invalid", "message": WEATHER_AGAIN})
        self.assertEqual(self.sizes, [])

    def assert_checkpoint_refused(self, **changes):
        for checkpoints in [
            [checkpoint(0, **changes), checkpoint(25.5)],
            [checkpoint(0), {**checkpoint(25.5), **changes}],
        ]:
            self.assert_refused(self.ask([route(checkpoints=checkpoints)]))

    def test_search_hours(self):
        for now, search_hour, is_allowed in [
            (NOW, "2026-12-26T18:00:00Z", True),
            (NOW, "2026-12-26T16:00:00Z", True),
            (NOW, "2026-12-26T15:00:00Z", False),
            (NOW.replace(minute=0, second=0), "2026-12-26T15:00:00Z", True),  # 3 hours exactly
            (NOW, "2026-12-26T19:00:00Z", False),
            # The clock was put back a little after the search.
            (NOW.replace(hour=17, minute=59, second=0), "2026-12-26T18:00:00Z", True),
            (NOW.replace(hour=17, minute=58, second=59), "2026-12-26T18:00:00Z", False),
            (NOW, "2026-12-26T18:05:00Z", False),
            (NOW, "2026-12-26T18:00:01Z", False),
            (NOW, "2026-12-26T18:00", False),
            (NOW, "2026-12-26", False),
            (NOW, "0001-01-01T00:00:00Z", False),
            (NOW, "9999-12-31T23:00:00Z", False),
            (NOW, "missing", False),
            (NOW, None, False),
            (NOW, 1_798_308_000, False),
            (NOW, True, False),
            (NOW, [SEARCH_HOUR], False),
        ]:
            with self.subTest(now=now, search_hour=search_hour):
                self.start_over()
                self.now = now
                response = self.ask(search_hour=search_hour)
                if is_allowed:
                    self.assertEqual(response.status_code, 200, response.content)
                else:
                    self.assert_refused(response)

    def test_loads(self):
        for load_lb in ["missing", None, "", "heavy", -1, 50_001, 1.5, 1e400, True, False, [1]]:
            with self.subTest(load_lb=load_lb):
                self.assert_refused(self.ask(load_lb=load_lb))
        for load_lb in [0, 50_000]:
            with self.subTest(load_lb=load_lb):
                self.ask_done(load_lb=load_lb)

    def test_routes_that_cannot_be_right(self):
        cases = {
            "missing": "missing",
            "nothing": None,
            "none": [],
            "text": "route-1",
            "not a route": [5],
            "4 routes": [route(1), route(2), route(3), route(3)],
            "the same id twice": [route(1), route(2), route(1)],
            "an id we never give": [route(4)],
            "an odd id": [route(id="route-01")],
            "a number as the id": [route(id=1)],
            "a list as the id": [route(id=["route-1"])],
            "no id": [{name: value for name, value in route().items() if name != "id"}],
            "a list as the name": [route(name=["Route 1"])],
            "true as the name": [route(name=True)],
            "a very long name": [route(name="Route 1" * 1000)],
        }
        for name, routes in cases.items():
            with self.subTest(name):
                self.assert_refused(self.ask(routes))
        for name in ["distance_miles", "driving_seconds", "rest_seconds"]:
            for value in [None, "far", True, False, -1, 1e400, float("nan"), "NaN", 1e8, [1]]:
                with self.subTest(name, value=value):
                    response = self.ask([route(**{name: value})])
                    if value != value:  # NaN isn't JSON, so the whole request can't be read
                        self.assertEqual(response.status_code, 400)
                        self.assertEqual(response.json()["code"], "invalid")
                    else:
                        self.assert_refused(response)

    def test_how_many_checkpoints(self):
        stops = [checkpoint(mile) for mile in range(601)]
        self.ask_done([route(number, stops[:600]) for number in (1, 2, 3)])
        self.ask_done([route(checkpoints=stops[:2])])
        self.start_over()
        cases = {
            "601": stops,
            "one": stops[:1],
            "none": [],
            "nothing": None,
            "text": "0",
            "an object": {},
            "numbers": [5, 6],
            "a list in a list": [stops[:2]],
        }
        for name, checkpoints in cases.items():
            with self.subTest(name):
                self.assert_refused(self.ask([{**route(), "checkpoints": checkpoints}]))

    def test_miles(self):
        for miles in [[0, 0], [25, 0], [0, 50, 25], [0, 25, 25, 50], [-1, 0], [0, 10_001]]:
            with self.subTest(miles=miles):
                checkpoints = [checkpoint(mile) for mile in miles]
                self.assert_refused(self.ask([route(checkpoints=checkpoints)]))
        for mile in [None, "far", True, False, 1e400, [1]]:
            with self.subTest(mile=mile):
                self.assert_refused(
                    self.ask([route(checkpoints=[checkpoint(0), checkpoint(mile)])])
                )

    def test_places(self):
        for name, values in {
            "latitude": [None, "north", True, False, 1e400, 23.9, 50.1, [41]],
            "longitude": [None, "west", True, False, 1e400, -125.1, -65.9, [-104]],
        }.items():
            for value in values:
                with self.subTest(name, value=value):
                    self.assert_checkpoint_refused(**{name: value})

    def test_arrivals(self):
        # The longest: an hour after the search hour, 10 days ahead, then 14 days of driving with
        # 30 rests of 10 hours.
        for arrive_at in ["2026-12-26T18:00:00Z", "2027-02-01T07:00:00Z"]:
            with self.subTest(arrive_at=arrive_at):
                self.ask_done([route(checkpoints=[checkpoint(0), checkpoint(25.5, arrive_at)])])
        self.start_over()
        for arrive_at in [
            "2026-12-26T17:59:59Z",
            "2027-02-01T07:00:01Z",
            "0001-01-01T00:00:00Z",
            "9999-12-31T23:59:59Z",
            "2026-12-26T20:20",
            None,
            5,
            True,
            ["2026-12-26T20:20:00Z"],
        ]:
            with self.subTest(arrive_at=arrive_at):
                self.assert_checkpoint_refused(arrive_at=arrive_at)

    def test_requests_that_are_not_even_a_trip(self):
        for body in [b"[]", b"null", b'"a trip"', b"5"]:
            with self.subTest(body=body):
                self.assert_refused(
                    self.client.generic(
                        "POST", "/api/weather", body, content_type="application/json"
                    )
                )


class LimitAndLogTests(WeatherApiCase):
    def log_lines(self, *times):
        return [
            f"Weather: {waited} s waiting for Open-Meteo, {calculating} s calculating"
            for waited, calculating in times
        ]

    def messages(self, logs):
        for record in logs.records:
            self.assertIsNone(record.exc_info)
        return [record.getMessage() for record in logs.records]

    def use_clock(self):
        """One made-up clock for the view and for Open-Meteo."""
        self.clock = 1000.0
        for target in ["trips.views.perf_counter", "trips.clients.open_meteo.monotonic"]:
            patcher = patch(target, lambda: self.clock)
            patcher.start()
            self.addCleanup(patcher.stop)

    def slow(self, target, name, seconds):
        """Make something take this long on the made-up clock."""
        real = getattr(target, name)

        def work(*values, **options):
            self.clock += seconds
            return real(*values, **options)

        return patch.object(target, name, work)

    def test_200_a_day_with_refused_requests_counted(self):
        self.ask_done()
        for _ in range(199):
            self.assertEqual(self.ask(load_lb=-1).status_code, 400)
        self.sizes.clear()

        response = self.ask()

        self.assertEqual(response.status_code, 429)
        self.assertEqual(
            response.json(),
            {
                "code": "limit_reached",
                "message": "You've reached today's limit. Try again in about 24 hours.",
            },
        )
        self.assertEqual(self.sizes, [])

    def test_every_kind_of_reply_logs_one_line_with_two_times(self):
        self.use_clock()
        refused, failed = "Open-Meteo refused a request", "Open-Meteo request failed: URLError"
        cases = {
            "done": ([], "done", [], ("3.0", "1.5")),
            "waiting": ([MINUTELY], "waiting", [f"{refused}: minute limit"], ("3.0", "0.7")),
            "busy": ([HOURLY], "busy", [f"{refused}: hour limit"], ("3.0", "0.7")),
            "failed": ([URLError("41.17")] * 2, "busy", [failed] * 2, ("6.0", "0.7")),
        }
        for name, (errors, status, warnings, times) in cases.items():
            with (
                self.subTest(name),
                self.slow(self, "answer", 3),
                self.slow(open_meteo, "_read_forecasts", 0.5),
                self.slow(views, "weather_reply", 1),
                self.slow(views, "not_ready_reply", 0.7),
                self.assertLogs("trips", level="DEBUG") as logs,
            ):
                self.start_over()
                self.errors = errors[:]
                self.assertEqual(self.ask().json()["status"], status)
            self.assertEqual(self.messages(logs), [*warnings, *self.log_lines(times)])

    def test_two_visitors_at_once_each_log_their_own_times(self):
        self.use_clock()
        self.ask_done()  # so the second visitor's place is saved
        elsewhere = [checkpoint(mile, place=(45.5, -100)) for mile in range(2)]
        plain_answer = self.answer

        def answer(request, timeout):
            # The first visitor is waiting for this, so the second one's whole visit is inside it.
            self.clock += 2
            self.ask_done()
            self.clock += 2
            return plain_answer(request, timeout)

        with (
            patch("trips.clients.open_meteo.urlopen", answer),
            self.slow(views, "weather_reply", 1),
            self.assertLogs("trips", level="DEBUG") as logs,
        ):
            self.ask_done([route(checkpoints=elsewhere)])

        self.assertEqual(self.messages(logs), self.log_lines(("0.0", "1.0"), ("5.0", "1.0")))

    def test_an_unexpected_error_gives_no_details(self):
        for target in ["get_forecasts", "weather_reply"]:
            for debug in [False, True]:
                with (
                    self.subTest(target, debug=debug),
                    override_settings(DEBUG=debug),
                    patch.object(views, target, side_effect=RuntimeError(f"at {PLACE}")),
                    self.assertLogs(level="DEBUG") as logs,
                ):
                    response = self.ask()

                    self.assertEqual(response.status_code, 500)
                    self.assertEqual(response.json(), SERVER_ERROR)
                    messages = self.messages(logs)
                    self.assertRegex(
                        messages[0], r"^Unexpected error: RuntimeError at views\.py:\d+$"
                    )
                    self.assertNotIn(str(PLACE[0]), " ".join(messages))  # nor in Django's own line
