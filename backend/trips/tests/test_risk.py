import math
import pickle
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from django.test import SimpleTestCase

from trips.services.risk import (
    Forecast,
    Level,
    Readings,
    cause_text,
    gust_number,
    level_with_load,
    overall_level,
    rain_level,
    rain_number,
    snow_level,
    snow_number,
    wind_level,
    wind_number,
)

UNKNOWN, LOW, MODERATE = Level.UNKNOWN, Level.LOW, Level.MODERATE
HIGH, SEVERE, NO_TRAVEL = Level.HIGH, Level.SEVERE, Level.NO_TRAVEL

START = datetime(2026, 12, 28, 0, 0, tzinfo=UTC)
NOTHING = Readings(None, None, None, None)


def readings(gust_mph=10, rain_in=0, snow_in=0):
    """What isn't named is Low."""
    return Readings(gust_mph, 5, rain_in, snow_in)


class LevelTests(SimpleTestCase):
    def test_numbers_and_order(self):
        self.assertEqual([level.value for level in Level], [0, 1, 2, 3, 4, 5])
        self.assertEqual(list(Level), [UNKNOWN, LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL])

    def test_gusts(self):
        cases = [
            (0, 20_000, LOW),
            (24.9, 20_000, LOW),
            (25, 20_000, MODERATE),
            (34.9, 20_000, MODERATE),
            (35, 20_000, HIGH),
            (44.9, 20_000, HIGH),
            (45, 20_000, SEVERE),
            (54.9, 20_000, SEVERE),
            (55, 20_000, NO_TRAVEL),
            (45, 30_000, SEVERE),
            (45, 30_001, NO_TRAVEL),
            (54.9, 30_001, NO_TRAVEL),
            (44.9, 30_001, HIGH),
            (35, 40_000, HIGH),
            (35, 40_001, SEVERE),
            (44.9, 40_001, SEVERE),
            (34, 45_000, MODERATE),
            (34.6, 45_000, MODERATE),
            (34.9, 45_000, MODERATE),
            (35, 45_000, SEVERE),
            (44, 45_000, SEVERE),
            (45, 45_000, NO_TRAVEL),
            (55, 0, NO_TRAVEL),
            (55, 50_000, NO_TRAVEL),
            (None, 45_000, UNKNOWN),
        ]
        for gust_mph, load_lb, level in cases:
            with self.subTest(f"{gust_mph} mph with {load_lb} lb"):
                self.assertEqual(wind_level(gust_mph, load_lb), level)

    def test_rain(self):
        cases = [
            (0, LOW),
            (0.099, LOW),
            (0.10, MODERATE),
            (0.249, MODERATE),
            (0.25, HIGH),
            (0.499, HIGH),
            (0.50, SEVERE),
            (1.00, SEVERE),
            (1.001, NO_TRAVEL),
            (None, UNKNOWN),
        ]
        for rain_in, level in cases:
            with self.subTest(f"rain {rain_in}"):
                self.assertEqual(rain_level(rain_in), level)

    def test_snow(self):
        cases = [
            (0, LOW),
            (0.49, LOW),
            (0.5, MODERATE),
            (0.99, MODERATE),
            (1.0, HIGH),
            (1.99, HIGH),
            (2.0, SEVERE),
            (3.0, SEVERE),
            (3.01, NO_TRAVEL),
            (None, UNKNOWN),
        ]
        for snow_in, level in cases:
            with self.subTest(f"snow {snow_in}"):
                self.assertEqual(snow_level(snow_in), level)

    def test_overall(self):
        cases = [
            ((LOW, LOW, LOW), LOW),
            ((SEVERE, LOW, LOW), SEVERE),
            ((LOW, HIGH, MODERATE), HIGH),
            ((LOW, LOW, MODERATE), MODERATE),
            ((UNKNOWN, LOW, LOW), UNKNOWN),
            ((LOW, UNKNOWN, SEVERE), UNKNOWN),
            ((LOW, SEVERE, UNKNOWN), UNKNOWN),
            ((UNKNOWN, UNKNOWN, UNKNOWN), UNKNOWN),
            ((UNKNOWN, NO_TRAVEL, LOW), NO_TRAVEL),
            ((LOW, UNKNOWN, NO_TRAVEL), NO_TRAVEL),
            ((NO_TRAVEL, SEVERE, LOW), NO_TRAVEL),
        ]
        for levels, level in cases:
            with self.subTest(" ".join(each.name for each in levels)):
                self.assertEqual(overall_level(*levels), level)

    def test_heavy_load_with_light_rain(self):
        levels = wind_level(40, 45_000), rain_level(0.05), snow_level(0)
        self.assertEqual(overall_level(*levels), SEVERE)


class CauseTextTests(SimpleTestCase):
    def test_reasons(self):
        cases = [
            (readings(40), 45_000, "Severe: 40 mph gusts with a 45,000 lb load"),
            (readings(50), 35_000, "No Travel: 50 mph gusts with a 35,000 lb load"),
            (readings(40), 20_000, "High: 40 mph gusts"),
            (readings(56), 45_000, "No Travel: 56 mph gusts"),
            (readings(28), 45_000, "Moderate: 28 mph gusts"),
            (readings(46, 0.6), 20_000, "Severe: 46 mph gusts, 0.60 in/hr rain"),
            (
                readings(40, 0.6),
                45_000,
                "Severe: 40 mph gusts with a 45,000 lb load, 0.60 in/hr rain",
            ),
            (
                readings(28, 0.2, 0.7),
                20_000,
                "Moderate: 28 mph gusts, 0.20 in/hr rain, 0.70 in/hr snow",
            ),
            (readings(40, 1.2), 45_000, "No Travel: 1.20 in/hr rain"),
            (readings(rain_in=0.499), 20_000, "High: 0.499 in/hr rain"),
            (readings(), 45_000, "Low"),
            (readings(0, 0, 0), 0, "Low"),
            (readings(None), 20_000, "Unknown: no wind forecast"),
            (readings(rain_in=None), 20_000, "Unknown: no rain forecast"),
            (readings(snow_in=None), 20_000, "Unknown: no snow forecast"),
            (readings(None, None), 20_000, "Unknown: no wind or rain forecast"),
            (NOTHING, 20_000, "Unknown: no wind, rain or snow forecast"),
            (readings(None, snow_in=2.5), 20_000, "Unknown: no wind forecast"),
            (readings(None, 1.2), 20_000, "No Travel: 1.20 in/hr rain"),
            # The load raised the gusts, but rain is worse than gusts, so neither is named.
            (readings(35, 1.2), 45_000, "No Travel: 1.20 in/hr rain"),
            (readings(snow_in=3.01), 45_000, "No Travel: 3.01 in/hr snow"),
        ]
        for case, load_lb, text in cases:
            with self.subTest(f"{case} with {load_lb} lb"):
                self.assertEqual(cause_text(case, load_lb), text)

    def test_the_level_is_the_one_in_the_reason(self):
        for case, load_lb, level in [
            (readings(40), 40_000, HIGH),
            (readings(40), 45_000, SEVERE),
            (readings(rain_in=0.2), 0, MODERATE),
            (readings(snow_in=3.01), 0, NO_TRAVEL),
            (readings(None), 0, UNKNOWN),
            (readings(), 50_000, LOW),
        ]:
            with self.subTest(f"{case} with {load_lb} lb"):
                self.assertEqual(level_with_load(case, load_lb), level)
                word = level.name.replace("_", " ").title()
                self.assertEqual(cause_text(case, load_lb).partition(":")[0], word)


class NumberTests(SimpleTestCase):
    def test_numbers_never_disagree_with_the_level(self):
        cases = [
            (gust_number, 40.0, "40"),
            (gust_number, 40.2, "40.2"),
            (gust_number, 34.6, "34.6"),
            (gust_number, 34.96, "34.96"),
            (gust_number, 34.996, "34.996"),
            (gust_number, 54.96, "54.96"),
            (gust_number, 0, "0"),
            (rain_number, 0, "0.00"),
            (rain_number, 0.123, "0.12"),
            (rain_number, 0.099, "0.099"),
            (rain_number, 0.499, "0.499"),
            (rain_number, 1.001, "1.001"),
            (snow_number, 0.499, "0.499"),
            (snow_number, 3.004, "3.004"),
            (snow_number, 0.7, "0.70"),
        ]
        for number, value, text in cases:
            with self.subTest(f"{number.__name__} {value}"):
                self.assertEqual(number(value), text)

    def test_steady_wind_has_its_own_rounding(self):
        # 34.96 would be "34.96" if it were a gust, because gusts have levels.
        for value, text in [(18.0, "18"), (17.5, "17.5"), (34.96, "35"), (0, "0")]:
            with self.subTest(value):
                self.assertEqual(wind_number(value), text)

    def test_zero_never_has_a_minus(self):
        cases = {gust_number: "0", wind_number: "0", rain_number: "0.00", snow_number: "0.00"}
        for number, text in cases.items():
            for value in [-0.0, -0.001]:
                with self.subTest(f"{number.__name__} {value}"):
                    self.assertEqual(number(value), text)


def changing_forecast(hours=6):
    """Every hour differs, so reading the wrong one shows."""
    return Forecast(
        START,
        gust_mph=[10 + hour for hour in range(hours)],
        wind_mph=[5 + hour for hour in range(hours)],
        rain_in=[hour / 100 for hour in range(hours)],
        showers_in=[hour / 1000 for hour in range(hours)],
        snow_in=[hour / 10 for hour in range(hours)],
    )


def hour_readings(hour):
    return Readings(10 + hour, 5 + hour, round(hour * 0.011, 3), hour / 10)


class ReadingsAtTests(SimpleTestCase):
    def test_first_hour_at_or_after(self):
        cases = {"2:20": (2, 20, 3), "3:00": (3, 0, 3), "3:01": (3, 1, 4)}
        forecast = changing_forecast()
        for name, (hour, minute, used) in cases.items():
            with self.subTest(name):
                moment = START.replace(hour=hour, minute=minute)
                self.assertEqual(forecast.readings_at(moment), hour_readings(used))

    def test_another_time_zone_uses_the_utc_hour(self):
        # 9:20 PM in Los Angeles is 05:20 UTC the next day, so the 06:00 hour.
        forecast = changing_forecast(48)
        arrival = datetime(2026, 12, 28, 21, 20, tzinfo=ZoneInfo("America/Los_Angeles"))
        self.assertEqual(forecast.readings_at(arrival), hour_readings(30))

    def test_edges_of_the_forecast(self):
        forecast = changing_forecast()
        last = START + timedelta(hours=5)
        second = timedelta(seconds=1)
        cases = {
            "an hour before the first": (START - timedelta(hours=1), NOTHING),
            "a day before the first": (START - timedelta(days=1), NOTHING),
            "just before the first": (START - second, hour_readings(0)),
            "the first": (START, hour_readings(0)),
            "the last": (last, hour_readings(5)),
            "just past the last": (last + second, NOTHING),
        }
        for name, (moment, expected) in cases.items():
            with self.subTest(name):
                self.assertEqual(forecast.readings_at(moment), expected)

    def test_only_a_moment_past_the_last_hour_is_past_the_end(self):
        gaps = Forecast(START, *[[None] * 6] * 5)
        last = START + timedelta(hours=5)
        for name, forecast in {"readings": changing_forecast(), "only gaps": gaps}.items():
            for moment, is_past in [
                (START - timedelta(days=1), False),
                (START, False),
                (last, False),
                (last + timedelta(seconds=1), True),
            ]:
                with self.subTest(name, moment=moment):
                    self.assertIs(forecast.ends_before(moment), is_past)

    def test_a_gap_is_missing_only_for_that_reading(self):
        full = {"gust_mph": 30.5, "wind_mph": 18, "rain_in": 0.2, "showers_in": 0.1, "snow_in": 1}
        expected = Readings(30.5, 18, 0.3, 1)
        cases = {
            "gust_mph": Readings(None, 18, 0.3, 1),
            "wind_mph": Readings(30.5, None, 0.3, 1),
            "rain_in": Readings(30.5, 18, None, 1),
            "showers_in": Readings(30.5, 18, None, 1),
            "snow_in": Readings(30.5, 18, 0.3, None),
        }
        whole = Forecast(START, **{name: [value] for name, value in full.items()})
        self.assertEqual(whole.readings_at(START), expected)
        for gap, missing in cases.items():
            with self.subTest(gap):
                values = {name: [None if name == gap else value] for name, value in full.items()}
                self.assertEqual(Forecast(START, **values).readings_at(START), missing)

    def test_zero_is_a_reading(self):
        forecast = Forecast(START, [0], [0], [0], [0], [0])
        self.assertEqual(forecast.readings_at(START), Readings(0, 0, 0, 0))

    def test_rain_plus_showers_is_rounded(self):
        forecast = Forecast(START, [10], [5], [0.01], [0.09], [0])
        rain_in = forecast.readings_at(START).rain_in
        self.assertEqual(rain_in, 0.1)
        self.assertEqual(rain_level(rain_in), MODERATE)

    def test_saved_values_come_back_as_they_were(self):
        # Gusts at every tenth from 0 to 99.9, snow at every thousandth from 0 to 0.999,
        # and snow on the upper table edges.
        cases = [(number / 10, number / 1000) for number in range(1000)]
        cases += [(0, 1.0), (0, 2.0), (0, 3.0)]
        for gust_mph, snow_in in cases:
            forecast = Forecast(START, [gust_mph], [gust_mph], [0], [0], [snow_in])
            saved = forecast.readings_at(START)
            self.assertEqual((saved.gust_mph, saved.snow_in), (gust_mph, snow_in))

    def test_arrays_of_different_lengths_are_an_error(self):
        names = ("gust_mph", "wind_mph", "rain_in", "showers_in", "snow_in")
        for short in names:
            with self.subTest(short), self.assertRaises(ValueError):
                Forecast(START, **{name: [0] if name == short else [0, 0] for name in names})

    def test_a_reading_that_is_not_finite_once_saved_is_an_error(self):
        names = ("gust_mph", "wind_mph", "rain_in", "showers_in", "snow_in")
        # Saved in 4 bytes, 1e300 and 3.5e38 would be infinity, and NaN would look like a gap.
        for wrong in [math.inf, -math.inf, 1e300, -1e300, 3.5e38, -3.5e38, math.nan]:
            for name in names:
                for beside in [1, None]:
                    values = {each: [1, 1] for each in names} | {name: [beside, wrong]}
                    with self.subTest(wrong=wrong, name=name, beside=beside):
                        with self.assertRaises(ValueError):
                            Forecast(START, **values)

    def test_the_largest_numbers_that_can_be_saved_are_not_an_error(self):
        for value in [3e38, -3e38]:
            for beside in [1, None]:
                with self.subTest(value=value, beside=beside):
                    readings = [beside, value, value]
                    forecast = Forecast(START, readings, readings, readings, readings, readings)
                    self.assertEqual(len(forecast.gust_mph), 3)

    def test_16_days_are_small_to_save(self):
        hours = [math.pi] * 384
        saved = pickle.dumps(Forecast(START, hours, hours, hours, hours, hours))
        self.assertLess(len(saved), 9_000)
        self.assertEqual(pickle.loads(saved).readings_at(START).gust_mph, 3.1416)
