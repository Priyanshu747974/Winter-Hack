"""Unit tests for the pure risk engine."""

import pytest

from app.core.config import RiskThresholds
from app.services import risk_engine as e

T = RiskThresholds()


# ---------------------------- fog ------------------------------------------ #
@pytest.mark.parametrize(
    ("vis", "low", "high"),
    [
        (5000, 0, 0),
        (1000, 0, 0),
        (750, 1, 34),
        (500, 35, 35),
        (350, 35, 69),
        (200, 69, 69),
        (199, 70, 70),
        (120, 70, 99),
        (50, 99, 99),
        (30, 100, 100),
    ],
)
def test_fog_bands(vis, low, high):
    s = e.score_fog(vis, T).score
    assert low <= s <= high


def test_fog_levels_match_spec():
    assert e.level_for(e.score_fog(300, T).score, T) == e.RiskLevel.AMBER
    assert e.level_for(e.score_fog(150, T).score, T) == e.RiskLevel.RED
    assert e.score_fog(None, T).score == 0


# ---------------------------- chill ---------------------------------------- #
def test_wind_chill_reference_value():
    # 6 °C, 10 km/h wind + 30 km/h riding speed -> about 0.6 °C
    assert e.wind_chill_c(6, 40) == pytest.approx(0.63, abs=0.05)


def test_wind_chill_not_applied_when_warm_or_still():
    assert e.wind_chill_c(15, 40) == 15
    assert e.wind_chill_c(5, 2) == 5


def test_feels_like_uses_riding_speed():
    inp = e.RiskInputs(temp_c=6, wind_kmh=10)
    assert e.feels_like_riding(inp, T) == pytest.approx(0.6, abs=0.1)
    slow = e.RiskInputs(temp_c=6, wind_kmh=10, riding_speed_kmh=10)
    assert e.feels_like_riding(slow, T) > e.feels_like_riding(inp, T)


@pytest.mark.parametrize(
    ("feels", "level"),
    [(12, e.RiskLevel.GREEN), (7, e.RiskLevel.GREEN), (3, e.RiskLevel.AMBER), (-1, e.RiskLevel.RED)],
)
def test_chill_levels(feels, level):
    assert e.level_for(e.score_chill(feels, 30, T).score, T) == level


# ---------------------------- black ice ------------------------------------ #
def test_ice_zero_when_warm():
    assert e.score_ice(e.RiskInputs(temp_c=5, humidity_pct=99, rain_6h_mm=5), T).score == 0


def test_ice_one_condition_is_amber():
    s = e.score_ice(e.RiskInputs(temp_c=0.5, humidity_pct=95, rain_6h_mm=0, hill_mode=False), T).score
    assert e.level_for(s, T) == e.RiskLevel.AMBER


def test_ice_both_conditions_on_slope_is_red():
    plains = e.score_ice(e.RiskInputs(temp_c=0, humidity_pct=95, rain_6h_mm=1, hill_mode=False), T).score
    hill = e.score_ice(e.RiskInputs(temp_c=0, humidity_pct=95, rain_6h_mm=1, hill_mode=True), T).score
    assert e.level_for(plains, T) == e.RiskLevel.RED
    assert hill > plains


def test_ice_hill_auto_from_elevation_and_grade():
    assert e.is_hill(e.RiskInputs(elevation_m=2200), T)
    assert e.is_hill(e.RiskInputs(grade_pct=8), T)
    assert not e.is_hill(e.RiskInputs(elevation_m=200, grade_pct=2), T)
    assert not e.is_hill(e.RiskInputs(elevation_m=2200, hill_mode=False), T)


def test_ice_hard_freeze_on_wet_road_is_near_max():
    assert e.score_ice(e.RiskInputs(temp_c=-3, rain_6h_mm=2, humidity_pct=50), T).score >= 95


# ---------------------------- snow ----------------------------------------- #
def test_snow_levels():
    assert e.score_snow(e.RiskInputs(snowfall_cm=0), T).score == 0
    assert e.level_for(e.score_snow(e.RiskInputs(snowfall_cm=0.2), T).score, T) == e.RiskLevel.AMBER
    assert e.level_for(e.score_snow(e.RiskInputs(snowfall_cm=1.0), T).score, T) == e.RiskLevel.RED
    assert e.score_snow(e.RiskInputs(snowfall_cm=5.0), T).score == 100


def test_snow_closure_report_is_max():
    assert e.score_snow(e.RiskInputs(closure_reported=True), T).score == 100


def test_snow_freezing_level_at_road_height():
    s = e.score_snow(e.RiskInputs(freezing_level_m=2000, elevation_m=2200), T).score
    assert s == 25


# ---------------------------- air ------------------------------------------ #
@pytest.mark.parametrize(
    ("pm", "level"),
    [(40, e.RiskLevel.GREEN), (100, e.RiskLevel.GREEN), (200, e.RiskLevel.AMBER), (300, e.RiskLevel.RED)],
)
def test_air_levels(pm, level):
    assert e.level_for(e.score_air(pm, T).score, T) == level


# ---------------------------- combined ------------------------------------- #
def test_ride_risk_is_max_and_dominant():
    a = e.assess(e.RiskInputs(visibility_m=120, temp_c=6, wind_kmh=8, humidity_pct=97, pm25=210), T)
    assert a.ride_risk == max(a.scores.values())
    assert a.dominant == "fog"
    assert a.level == e.RiskLevel.RED
    assert a.reasons[0].startswith("Visibility")


def test_dominant_tie_break_order():
    # fog and snow both 100 -> fog wins (tie order: ice, fog, snow, chill, air)
    a = e.assess(e.RiskInputs(visibility_m=30, closure_reported=True), T)
    assert a.scores["snow"] == 100 and a.scores["fog"] == 100
    assert a.dominant == "fog"


def test_clear_night_is_green():
    a = e.assess(e.RiskInputs(visibility_m=10000, temp_c=15, wind_kmh=5, humidity_pct=50, pm25=30), T)
    assert a.ride_risk == 0
    assert a.level == e.RiskLevel.GREEN
    assert a.reasons == ["No significant winter hazard"]


def test_missing_data_does_not_crash():
    a = e.assess(e.RiskInputs(), T)
    assert a.ride_risk == 0


def test_thresholds_are_configurable():
    strict = RiskThresholds.model_validate({"fog": {"red_below_m": 400}})
    assert e.level_for(e.score_fog(300, strict).score, strict) == e.RiskLevel.RED
    assert e.level_for(e.score_fog(300, T).score, T) == e.RiskLevel.AMBER
