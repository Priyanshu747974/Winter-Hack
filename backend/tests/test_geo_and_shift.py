from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.core.config import RiskThresholds
from app.services import risk_engine as e
from app.services import shift_service as s
from app.utils.geo import grid_cell, haversine_m, polyline_length_m, split_polyline

IST = ZoneInfo("Asia/Kolkata")
T = RiskThresholds()


def test_haversine_noida_to_shimla_about_270_km():
    d = haversine_m((28.627, 77.3727), (31.1048, 77.1734)) / 1000
    assert 270 < d < 280


def test_split_polyline_into_1km_pieces():
    line = [(28.60, 77.30), (28.60, 77.40)]  # ~9.8 km east-west
    pieces = split_polyline(line, 1000)
    total = polyline_length_m(line)
    assert len(pieces) == int(total // 1000) + 1
    assert all(abs(polyline_length_m(p) - 1000) < 1 for p in pieces[:-1])
    assert sum(polyline_length_m(p) for p in pieces) == pytest.approx(total, rel=1e-6)
    assert pieces[0][0] == line[0] and pieces[-1][-1] == line[-1]


def test_grid_cell_rounding():
    assert grid_cell(28.6271, 77.3727) == (28.65, 77.35)


def _hour(i: int, level_score: int) -> e.RiskAssessment:
    t = datetime(2026, 12, 18, 18, tzinfo=IST) + timedelta(hours=i)
    return e.RiskAssessment(
        scores={"fog": level_score, "chill": 0, "ice": 0, "snow": 0, "air": 0},
        ride_risk=level_score,
        level=e.level_for(level_score, T),
        dominant="fog",
        feels_like_riding_c=None,
        reasons=[],
        valid_hour=t,
    )


def test_best_window_and_avoid():
    # 6 PM..8 AM: green x5, amber, red x6, green x3
    scores = [10] * 5 + [50] + [90] * 6 + [10] * 3
    hours = [_hour(i, sc) for i, sc in enumerate(scores)]
    best = s.best_window(hours)
    assert best is not None and best.hours == 5
    assert best.start.hour == 18 and best.end.hour == 23
    avoid = s.avoid_windows(hours)
    assert len(avoid) == 1 and avoid[0].start.hour == 0 and avoid[0].end.hour == 6
    text = s.summary_text(best, avoid)
    assert text == "Ride 6 PM to 11 PM. Avoid 12 AM to 6 AM: very dense fog."


def test_best_window_falls_back_to_amber():
    hours = [_hour(i, sc) for i, sc in enumerate([80, 40, 40, 80])]
    best = s.best_window(hours)
    assert best is not None and best.hours == 2 and best.level == e.RiskLevel.AMBER


def test_no_window_when_all_red():
    hours = [_hour(i, 90) for i in range(3)]
    assert s.best_window(hours) is None
    assert "No safe window" in s.summary_text(None, s.avoid_windows(hours))


def test_default_shift_date_before_8am_is_yesterday():
    assert s.default_shift_date(datetime(2026, 12, 19, 3, tzinfo=IST)).day == 18
    assert s.default_shift_date(datetime(2026, 12, 19, 20, tzinfo=IST)).day == 19


def test_distance_to_polyline():
    from app.utils.geo import distance_to_polyline_m

    line = [(28.60, 77.30), (28.60, 77.40)]
    # 0.001° north of the middle of the line ≈ 111 m
    assert distance_to_polyline_m((28.601, 77.35), line) == pytest.approx(111, abs=2)
