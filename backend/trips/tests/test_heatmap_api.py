import json
from unittest.mock import patch
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit

from trips import views
from trips.clients import open_meteo
from trips.services.heatmap import grid_points
from trips.tests.made_up_open_meteo import DAILY, HOURLY, MINUTELY, made_up_place
from trips.tests.test_weather_api import (
    BUSY,
    SEARCH_HOUR,
    SERVER_ERROR,
    WEATHER_AGAIN,
    WeatherApiCase,
    checkpoint,
    route,
    weather,
)

DEPART_AT = "2026-12-26T20:20:00Z"
CALM = "1" * 49
GRID = [[-104.8, 41.2]]  # [longitude, latitude], like everything the page sends here
STOPS = [[-104.83, 41.17]]


class HeatmapApiCase(WeatherApiCase):
    """`ask` still asks for the weather."""

    def start_over(self):
        super().start_over()
        self.asked = []  # the (latitude, longitude) of every place asked for

    def answer(self, request, timeout):
        query = parse_qs(urlsplit(request.full_url).query)
        latitudes, longitudes = (
            map(float, query[name][0].split(",")) for name in ("latitude", "longitude")
        )
        self.asked += zip(latitudes, longitudes, strict=True)
        return super().answer(request, timeout)

    def ask_heatmap(self, **changes):
        sent = {
            "search_hour": SEARCH_HOUR,
            "load_lb": 20_000,
            "depart_at": DEPART_AT,
            "grid_points": GRID,
            "checkpoints": STOPS,
            **changes,
        }
        sent = {name: value for name, value in sent.items() if value != "missing"}
        body = json.dumps(sent).replace("Infinity", "1e400")  # as in `ask`
        return self.client.generic("POST", "/api/heatmap", body, content_type="application/json")

    def ask_heatmap_done(self, **changes):
        response = self.ask_heatmap(**changes)
        self.assertEqual(response.status_code, 200, response.content)
        reply = response.json()
        self.assertEqual(reply["status"], "done")
        return reply


class DoneTests(HeatmapApiCase):
    def test_the_whole_reply_with_each_place_in_the_order_sent(self):
        self.forecasts = {
            41.0: weather(gusts=[30]),
            42.0: weather(gusts=[10, 40]),
            43.5: weather(gusts=[30], rain=[0.6]),
            44.5: weather(snow=[None, 0.7]),
        }

        reply = self.ask_heatmap_done(
            grid_points=[[-101.0, 42.0], [-100.0, 41.0]],
            checkpoints=[[-103.0, 44.5], [-102.0, 43.5]],
        )

        self.assertEqual(
            reply,
            {
                "status": "done",
                "grid": {
                    "overall": ["13" + "1" * 47, "2" + "1" * 48],
                    "wind": ["13" + "1" * 47, "2" + "1" * 48],
                    "rain": [CALM, CALM],
                    "snow": [CALM, CALM],
                },
                "checkpoints": {
                    "overall": ["02" + "1" * 47, "4" + "1" * 48],
                    "wind": [CALM, "2" + "1" * 48],
                    "rain": [CALM, "4" + "1" * 48],
                    "snow": ["02" + "1" * 47, CALM],
                },
            },
        )
        self.assertEqual(self.sizes, [4])
        self.assertCountEqual(
            self.asked, [(42.0, -101.0), (41.0, -100.0), (44.5, -103.0), (43.5, -102.0)]
        )

    def test_hours_0_24_and_48_use_the_right_forecast(self):
        # Leaving at 20:20, so hour 0 uses 21:00.
        self.usual_forecast = weather(gusts=[30, *[10] * 23, 40, *[10] * 23, 50, 60])

        reply = self.ask_heatmap_done()

        expected = "2" + "1" * 23 + "3" + "1" * 23 + "4"
        self.assertEqual(reply["grid"]["overall"], [expected])
        self.assertEqual(reply["checkpoints"]["overall"], [expected])

    def test_the_load_changes_the_level(self):
        self.usual_forecast = weather(gusts=[40])
        for load_lb, level in [(40_000, "3"), (45_000, "4")]:
            with self.subTest(load_lb=load_lb):
                reply = self.ask_heatmap_done(load_lb=load_lb)
                self.assertEqual(reply["grid"]["overall"], [level + "1" * 48])

    def test_a_checkpoint_has_the_same_level_here_and_in_the_weather(self):
        # It is reached at hour 5, when the weather is unlike the hours beside it.
        self.usual_forecast = weather(gusts=[10, 10, 10, 10, 10, 40, 60])
        stops = [checkpoint(0), checkpoint(25.5, "2026-12-27T01:20:00Z", place=(41.5, -104.1))]
        (weather_route,) = self.ask_done([route(checkpoints=stops)], load_lb=45_000)["routes"]
        self.assertEqual(weather_route["checkpoints"][1]["level"], "severe")
        self.asked.clear()

        reply = self.ask_heatmap_done(
            load_lb=45_000, checkpoints=[[stop["longitude"], stop["latitude"]] for stop in stops]
        )

        self.assertEqual(reply["checkpoints"]["overall"][1][5], "4")
        self.assertEqual(self.asked, [(41.2, -104.8)])  # the checkpoints' forecasts are reused

    def test_no_request_when_every_forecast_is_saved(self):
        self.ask_heatmap_done()
        self.sizes.clear()
        self.assertEqual(self.ask_heatmap_done()["grid"]["overall"], [CALM])
        self.assertEqual(self.sizes, [])

    def test_a_place_in_both_lists_is_asked_for_once(self):
        reply = self.ask_heatmap_done(grid_points=STOPS)
        self.assertEqual(reply["grid"], reply["checkpoints"])
        self.assertEqual(self.sizes, [1])

    def test_hours_past_the_forecast_are_unknown(self):
        self.usual_forecast = made_up_place(
            first_gust=0, hours=24, rain=[0] * 24, snowfall=[0] * 24
        )
        self.usual_forecast["hourly"]["showers"] = [0] * 24
        reply = self.ask_heatmap_done()
        self.assertEqual(reply["grid"]["overall"], ["111" + "0" * 46])

    def test_the_longest_trip_the_routes_reply_can_send_is_accepted(self):
        planned = self.plan_the_longest_trip()

        response = self.ask_heatmap(
            search_hour=planned["search_hour"],
            load_lb=50_000,
            depart_at=planned["depart_at"],
            grid_points=planned["heatmap_grid"]["points"],
            checkpoints=[
                [stop["longitude"], stop["latitude"]]
                for each in planned["routes"]
                for stop in each["checkpoints"]
            ],
        )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "waiting")  # too many for one minute

    def test_grid_points_past_the_edge_of_the_country_are_accepted(self):
        # The grid reaches 25 miles past the road, so further than any place in the form.
        for latitude, longitude in [(24, -125), (50, -125), (24, -66), (50, -66), (48.38, -124.73)]:
            with self.subTest(latitude=latitude, longitude=longitude):
                _, points = grid_points([[(latitude, longitude)]])
                self.start_over()
                self.ask_heatmap_done(grid_points=[[east, north] for north, east in points])


class NotReadyTests(HeatmapApiCase):
    def test_a_partly_fetched_heatmap_has_no_levels(self):
        grid = [[-100.0, round(30 + number / 10, 1)] for number in range(150)]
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
                    response = self.ask_heatmap(grid_points=grid)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), expected)

                self.sizes.clear()
                reply = self.ask_heatmap_done(grid_points=grid)
                self.assertEqual(reply["grid"]["overall"], [CALM] * 150)
                self.assertEqual(self.sizes, [51])  # with the checkpoint

    def test_our_own_count_says_when_to_try_again(self):
        with patch("trips.clients.open_meteo.monotonic", return_value=5000.0):
            open_meteo.counted_tries.append((5000.0 - 1230, 5000))
            reply = self.ask_heatmap().json()
        self.assertEqual(reply, {**BUSY, "retry_text": "Try again in about 40 minutes"})


class InputTests(HeatmapApiCase):
    def assert_refused(self, response):
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(response.json(), {"code": "invalid", "message": WEATHER_AGAIN})
        self.assertEqual(self.sizes, [])

    def test_the_search_hour_and_load_are_checked_as_for_the_weather(self):
        for name, values in {
            "search_hour": [
                "2026-12-26T15:00:00Z",
                "2026-12-26T18:05:00Z",
                "2026-12-26T19:00:00Z",
                "missing",
                None,
                True,
            ],
            "load_lb": ["missing", None, "heavy", -1, 50_001, 1.5, 1e400, True, False, [1]],
        }.items():
            for value in values:
                with self.subTest(name, value=value):
                    self.assert_refused(self.ask_heatmap(**{name: value}))
        self.ask_heatmap_done(search_hour="2026-12-26T16:00:00Z", load_lb=0)

    def test_departures(self):
        # From an hour before the search hour to 10 days after the last moment of that hour.
        for depart_at in ["2026-12-26T17:00:00Z", "2027-01-05T19:00:00Z"]:
            with self.subTest(depart_at=depart_at):
                self.ask_heatmap_done(depart_at=depart_at)
        self.start_over()
        for depart_at in [
            "2026-12-26T16:59:59Z",
            "2027-01-05T19:00:01Z",
            "0001-01-01T00:00:00Z",
            "9999-12-31T23:59:59Z",
            "2026-12-26T20:20",
            "missing",
            None,
            5,
            True,
            [DEPART_AT],
        ]:
            with self.subTest(depart_at=depart_at):
                self.assert_refused(self.ask_heatmap(depart_at=depart_at))

    def test_how_many_places(self):
        places = [[-100.0, round(30 + number / 100, 2)] for number in range(1801)]
        for name, most in {"grid_points": 1500, "checkpoints": 1800}.items():
            with self.subTest(name):
                # Over a minute's worth of places, so an accepted list gets a wait and no levels.
                response = self.ask_heatmap(**{name: places[:most]})
                self.assertEqual(response.status_code, 200, response.content)
                self.start_over()
                self.assert_refused(self.ask_heatmap(**{name: places[: most + 1]}))

    def test_lists_that_cannot_be_right(self):
        good = [-100.0, 41.0]
        cases = {
            "missing": "missing",
            "nothing": None,
            "empty": [],
            "text": "places",
            "an object": {},
            "a number": 5,
            "numbers": good,
            "a list in a list": [[good]],
            "an object for a pair": [{"0": -100.0, "1": 41.0}],
            "text for a pair": ["ab"],
            "nothing for a pair": [None],
            "an empty pair": [[]],
            "one number": [[-100.0]],
            "three numbers": [[-100.0, 41.0, 5.0]],
        }
        for name in ["grid_points", "checkpoints"]:
            for case, places in cases.items():
                with self.subTest(name, case=case):
                    self.assert_refused(self.ask_heatmap(**{name: places}))
                    if isinstance(places, list) and case != "empty":  # also after a good one
                        self.assert_refused(self.ask_heatmap(**{name: [good, *places]}))

    def test_places(self):
        values = [None, "north", True, False, 1e400, -1e400, 1e300, 10**400, [41], {}]
        latitudes = [*values, 22.9, 51.1, -100.0]
        longitudes = [*values, -126.1, -64.9, 41.0]
        cases = [[-100.0, value] for value in latitudes] + [[value, 41.0] for value in longitudes]
        for name in ["grid_points", "checkpoints"]:
            for pair in cases:
                with self.subTest(name, pair=str(pair)[:50]):
                    self.assert_refused(self.ask_heatmap(**{name: [pair]}))

    def test_whole_numbers_and_the_furthest_places_are_accepted(self):
        self.ask_heatmap_done(grid_points=[[-126, 23], [-65, 51], [-100, 41]])
        self.assertIn((41.0, -100.0), self.asked)

    def test_not_a_number_is_not_json(self):
        body = b'{"grid_points": [[NaN, 41.0]]}'
        response = self.client.generic("POST", "/api/heatmap", body, "application/json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["code"], "invalid")

    def test_requests_that_are_not_even_a_heatmap(self):
        for body in [b"[]", b"null", b'"a trip"', b"5"]:
            with self.subTest(body=body):
                self.assert_refused(
                    self.client.generic("POST", "/api/heatmap", body, "application/json")
                )


class LimitAndLogTests(HeatmapApiCase):
    def test_200_a_day_shared_with_the_weather(self):
        self.ask_done()
        for _ in range(198):
            self.assertEqual(self.ask_heatmap(load_lb=-1).status_code, 400)
        self.assertEqual(self.ask_heatmap().status_code, 200)

        self.assertEqual(self.ask_heatmap().status_code, 429)
        self.assertEqual(self.ask().status_code, 429)

    def test_every_kind_of_reply_logs_one_line_with_two_times(self):
        for errors, status in [([], "done"), ([MINUTELY], "waiting"), ([HOURLY], "busy")]:
            with self.subTest(status), self.assertLogs("trips", level="DEBUG") as logs:
                self.start_over()
                self.errors = errors[:]
                self.assertEqual(self.ask_heatmap().json()["status"], status)
            lines = [record.getMessage() for record in logs.records]
            self.assertEqual(len(lines), 1 + len(errors))
            self.assertRegex(
                lines[-1], r"^Heatmap: \d\.\d s waiting for Open-Meteo, \d\.\d s calculating$"
            )

    def test_an_unexpected_error_gives_no_details(self):
        with (
            patch.object(views, "heatmap_reply", side_effect=RuntimeError("at 41.17")),
            self.assertLogs(level="DEBUG") as logs,
        ):
            response = self.ask_heatmap()
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json(), SERVER_ERROR)
        self.assertNotIn("41.17", " ".join(record.getMessage() for record in logs.records))
