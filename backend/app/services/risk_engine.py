"""Night Rider risk engine.

Pure, deterministic functions: numbers in, scores out. No HTTP, no database.
That keeps the core logic easy to read, test and explain.

Every hazard is scored from 0 (no risk) to 100 (maximum risk):

    RideRisk = max(fog, chill, ice, snow, air)

Levels: green 0-34, amber 35-69, red 70-100 (configurable).

IMPORTANT: these thresholds are a first version built from public references
(IMD fog categories, the standard North American wind-chill formula, CPCB PM2.5
bands). They are NOT scientifically validated for riders. Every value lives in
`app.core.config.RiskThresholds` so it can be tuned without code changes.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum

from app.core.config import RiskThresholds

HAZARDS = ("fog", "chill", "ice", "snow", "air")
# When two hazards have the same score, the first one in this order is "dominant".
DOMINANT_TIE_ORDER = ("ice", "fog", "snow", "chill", "air")


class RiskLevel(StrEnum):
    GREEN = "green"
    AMBER = "amber"
    RED = "red"


@dataclass(frozen=True)
class RiskInputs:
    """Weather and road conditions for one place and one hour."""

    visibility_m: float | None = None
    temp_c: float | None = None
    wind_kmh: float | None = None
    humidity_pct: float | None = None
    rain_6h_mm: float | None = None  # precipitation in the previous 6 hours
    snowfall_cm: float | None = None  # per hour
    freezing_level_m: float | None = None
    pm25: float | None = None
    elevation_m: float | None = None
    grade_pct: float | None = None  # road slope, if known
    # Hill mode: True forces slope logic on, False forces it off,
    # None decides automatically from elevation / grade.
    hill_mode: bool | None = None
    closure_reported: bool = False  # a rider/police report says the road is closed
    riding_speed_kmh: float | None = None  # None -> default from thresholds


@dataclass
class HazardScore:
    score: int
    reason: str | None  # None when there is nothing worth saying


@dataclass
class RiskAssessment:
    scores: dict[str, int]
    ride_risk: int
    level: RiskLevel
    dominant: str
    feels_like_riding_c: float | None
    reasons: list[str]
    valid_hour: datetime | None = None
    inputs: RiskInputs = field(default_factory=RiskInputs)
    recommended_speed_kmh: int = 40
    speed_advice: str = "Normal night riding conditions — stay alert."


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def lerp(x: float, x0: float, x1: float, y0: float, y1: float) -> float:
    """Map x from [x0, x1] to [y0, y1], clamped to that output range."""
    if x1 == x0:
        return y1
    t = (x - x0) / (x1 - x0)
    t = max(0.0, min(1.0, t))
    return y0 + t * (y1 - y0)


def _clamp_score(value: float) -> int:
    return int(round(max(0.0, min(100.0, value))))


def level_for(score: int, t: RiskThresholds) -> RiskLevel:
    if score >= t.levels.red_from:
        return RiskLevel.RED
    if score >= t.levels.amber_from:
        return RiskLevel.AMBER
    return RiskLevel.GREEN


def hill_reason(inputs: RiskInputs, t: RiskThresholds) -> str | None:
    """Why hill mode is on: "manual", "elevation" or "slope"; None when it is off."""
    if inputs.hill_mode is not None:
        return "manual" if inputs.hill_mode else None
    if inputs.elevation_m is not None and inputs.elevation_m > t.ice.hill_elevation_m:
        return "elevation"
    if inputs.grade_pct is not None and abs(inputs.grade_pct) > t.ice.hill_grade_pct:
        return "slope"
    return None


def is_hill(inputs: RiskInputs, t: RiskThresholds) -> bool:
    """Hill mode: forced by the flag, or automatic from elevation / slope."""
    return hill_reason(inputs, t) is not None


# --------------------------------------------------------------------------- #
# 1. Fog (visibility, IMD-style bands)
# --------------------------------------------------------------------------- #
def score_fog(visibility_m: float | None, t: RiskThresholds) -> HazardScore:
    f = t.fog
    if visibility_m is None:
        return HazardScore(0, None)
    v = visibility_m
    if v >= f.clear_m:
        s = 0.0
    elif v > f.amber_below_m:  # 500-1000 m: mist, 0-34
        s = lerp(v, f.clear_m, f.amber_below_m, 0, t.levels.amber_from - 1)
    elif v >= f.red_below_m:  # 200-500 m (inclusive): moderate fog, 35-69
        s = lerp(
            v,
            f.amber_below_m,
            f.red_below_m,
            t.levels.amber_from,
            t.levels.red_from - 1,
        )
    elif v >= f.max_below_m:  # 50-200 m: dense fog, 70-99
        s = lerp(v, f.red_below_m, f.max_below_m, t.levels.red_from, 99)
    else:  # under 50 m: very dense fog
        s = 100
    score = _clamp_score(s)
    if score == 0:
        return HazardScore(0, None)
    if v < f.max_below_m:
        label = "very dense fog"
    elif v < f.red_below_m:
        label = "dense fog"
    elif v <= f.amber_below_m:
        label = "moderate fog"
    else:
        label = "mist"
    return HazardScore(score, f"Visibility {v:.0f} m ({label})")


# --------------------------------------------------------------------------- #
# 2. Riding chill (wind chill at wind + riding speed)
# --------------------------------------------------------------------------- #
def wind_chill_c(temp_c: float, speed_kmh: float) -> float:
    """Standard wind-chill index (Environment Canada / US NWS, metric).

    Valid for temp <= 10 °C and speed >= 4.8 km/h. Outside that range the
    formula is not meaningful, so we return the air temperature.
    """
    if temp_c > 10 or speed_kmh < 4.8:
        return temp_c
    v016 = speed_kmh**0.16
    return 13.12 + 0.6215 * temp_c - 11.37 * v016 + 0.3965 * temp_c * v016


def feels_like_riding(inputs: RiskInputs, t: RiskThresholds) -> float | None:
    if inputs.temp_c is None:
        return None
    riding = inputs.riding_speed_kmh if inputs.riding_speed_kmh is not None else t.chill.riding_speed_kmh
    speed = (inputs.wind_kmh or 0.0) + riding
    return round(wind_chill_c(inputs.temp_c, speed), 1)


def score_chill(feels_like_c: float | None, riding_kmh: float, t: RiskThresholds) -> HazardScore:
    c = t.chill
    if feels_like_c is None:
        return HazardScore(0, None)
    x = feels_like_c
    if x >= c.comfortable_c:
        s = 0.0
    elif x >= c.amber_below_c:  # 5-10 °C: 0-34
        s = lerp(x, c.comfortable_c, c.amber_below_c, 0, t.levels.amber_from - 1)
    elif x >= c.red_below_c:  # 0-5 °C: 35-69
        s = lerp(
            x,
            c.amber_below_c,
            c.red_below_c,
            t.levels.amber_from,
            t.levels.red_from - 1,
        )
    else:  # below 0 °C: 70-100 (100 at max_below_c)
        s = lerp(x, c.red_below_c, c.max_below_c, t.levels.red_from, 100)
    score = _clamp_score(s)
    if score == 0:
        return HazardScore(0, None)
    return HazardScore(score, f"Feels like {x:.1f} °C at {riding_kmh:.0f} km/h riding speed")


# --------------------------------------------------------------------------- #
# 3. Black ice (cold + wet or humid, worse on slopes)
# --------------------------------------------------------------------------- #
def score_ice(inputs: RiskInputs, t: RiskThresholds) -> HazardScore:
    i = t.ice
    temp = inputs.temp_c
    if temp is None:
        return HazardScore(0, None)
    wet = (inputs.rain_6h_mm or 0.0) >= i.wet_rain_6h_mm
    humid = (inputs.humidity_pct or 0.0) >= i.humid_pct
    n = int(wet) + int(humid)
    hill = is_hill(inputs, t)

    if temp > i.watch_c:
        return HazardScore(0, None)
    if temp > i.freeze_c:
        if n == 0:
            return HazardScore(0, None)
        return HazardScore(
            20,
            f"Near freezing ({temp:.1f} °C) with {'wet roads' if wet else 'high humidity'}",
        )

    # temp <= freeze point
    if n == 0:
        s = 15
    elif n == 1:
        s = 50
    else:
        s = 75
    if n >= 1 and hill:
        s += 15
    if temp <= i.hard_freeze_c and wet:
        s = max(s, 95)
    score = _clamp_score(s)

    parts = [f"{temp:.1f} °C"]
    if wet:
        parts.append(f"rain in last 6 h ({inputs.rain_6h_mm:.1f} mm)")
    if humid:
        parts.append(f"humidity {inputs.humidity_pct:.0f}%")
    if hill and n >= 1:
        parts.append("on a slope")
    return HazardScore(score, "Black ice risk: " + ", ".join(parts))


# --------------------------------------------------------------------------- #
# 4. Snow (snowfall rate, freezing level, closures)
# --------------------------------------------------------------------------- #
def score_snow(inputs: RiskInputs, t: RiskThresholds) -> HazardScore:
    sn = t.snow
    if inputs.closure_reported:
        return HazardScore(100, "Road closure reported nearby")
    snow = inputs.snowfall_cm or 0.0
    if snow > sn.red_above_cm_h:
        s = lerp(snow, sn.red_above_cm_h, sn.max_at_cm_h, t.levels.red_from, 100)
        return HazardScore(_clamp_score(s), f"Heavy snowfall {snow:.1f} cm/h")
    if snow > 0:
        s = lerp(snow, 0.0, sn.red_above_cm_h, 40, t.levels.red_from - 1)
        return HazardScore(_clamp_score(s), f"Snowfall {snow:.1f} cm/h")
    if (
        inputs.freezing_level_m is not None
        and inputs.elevation_m is not None
        and inputs.freezing_level_m < inputs.elevation_m + sn.freezing_level_margin_m
    ):
        return HazardScore(25, f"Freezing level ({inputs.freezing_level_m:.0f} m) at road height")
    return HazardScore(0, None)


# --------------------------------------------------------------------------- #
# 5. Air (PM2.5, CPCB-style bands)
# --------------------------------------------------------------------------- #
def score_air(pm25: float | None, t: RiskThresholds) -> HazardScore:
    a = t.air
    if pm25 is None:
        return HazardScore(0, None)
    if pm25 <= a.clean_below:
        s = 0.0
    elif pm25 < a.amber_from:  # 60-150: 0-34
        s = lerp(pm25, a.clean_below, a.amber_from, 0, t.levels.amber_from - 1)
    elif pm25 <= a.red_above:  # 150-250: 35-69
        s = lerp(pm25, a.amber_from, a.red_above, t.levels.amber_from, t.levels.red_from - 1)
    else:  # >250: 70-100
        s = lerp(pm25, a.red_above, a.max_at, t.levels.red_from, 100)
    score = _clamp_score(s)
    if score == 0:
        return HazardScore(0, None)
    return HazardScore(score, f"PM2.5 {pm25:.0f} µg/m³")


def recommended_speed_limit(
    inputs: RiskInputs, scores: dict[str, int], t: RiskThresholds
) -> tuple[int, str]:
    """Compute a conservative max safe speed suggestion (km/h) from live conditions."""
    if inputs.closure_reported:
        return 0, "Road closure reported — do not enter, take an alternate route."

    limit = 40
    reasons: list[str] = []

    vis = inputs.visibility_m
    if vis is not None:
        if vis < 50:
            limit = min(limit, 10)
            reasons.append(f"very dense fog ({vis:.0f} m)")
        elif vis < 200:
            limit = min(limit, 15)
            reasons.append(f"dense fog ({vis:.0f} m)")
        elif vis < 500:
            limit = min(limit, 25)
            reasons.append(f"moderate fog ({vis:.0f} m)")
        elif vis < 1000:
            limit = min(limit, 30)
            reasons.append(f"mist ({vis:.0f} m)")

    if scores.get("ice", 0) >= t.levels.red_from:
        limit = min(limit, 15)
        reasons.append("high black-ice risk")
    elif scores.get("ice", 0) >= t.levels.amber_from:
        limit = min(limit, 25)
        reasons.append("possible black ice")

    if scores.get("snow", 0) >= t.levels.red_from:
        limit = min(limit, 15)
        reasons.append("heavy snowfall")
    elif scores.get("snow", 0) >= t.levels.amber_from:
        limit = min(limit, 25)
        reasons.append("snowfall")

    if is_hill(inputs, t):
        limit = min(limit, 25)
        reasons.append("hill / steep slope")

    if scores.get("chill", 0) >= t.levels.red_from:
        limit = min(limit, 25)
        reasons.append("severe wind chill")

    if not reasons:
        return limit, "Conditions look clear — maintain safe night distance."
    return limit, f"Keep speed ≤ {limit} km/h due to {', '.join(reasons)}."


# --------------------------------------------------------------------------- #
# Combine
# --------------------------------------------------------------------------- #
def assess(inputs: RiskInputs, t: RiskThresholds, valid_hour: datetime | None = None) -> RiskAssessment:
    """Score all five hazards and combine them into one Ride Risk."""
    feels = feels_like_riding(inputs, t)
    riding = inputs.riding_speed_kmh if inputs.riding_speed_kmh is not None else t.chill.riding_speed_kmh

    parts: dict[str, HazardScore] = {
        "fog": score_fog(inputs.visibility_m, t),
        "chill": score_chill(feels, riding, t),
        "ice": score_ice(inputs, t),
        "snow": score_snow(inputs, t),
        "air": score_air(inputs.pm25, t),
    }
    scores = {k: v.score for k, v in parts.items()}
    ride_risk = max(scores.values())
    dominant = max(DOMINANT_TIE_ORDER, key=lambda h: (scores[h], -DOMINANT_TIE_ORDER.index(h)))
    rec_speed, speed_note = recommended_speed_limit(inputs, scores, t)

    # Reasons, worst first; only hazards that actually contribute.
    ordered = sorted(parts.items(), key=lambda kv: kv[1].score, reverse=True)
    reasons = [hs.reason for _, hs in ordered if hs.reason]
    if not reasons:
        reasons = ["No significant winter hazard"]

    return RiskAssessment(
        scores=scores,
        ride_risk=ride_risk,
        level=level_for(ride_risk, t),
        dominant=dominant,
        feels_like_riding_c=feels,
        reasons=reasons,
        valid_hour=valid_hour,
        inputs=inputs,
        recommended_speed_kmh=rec_speed,
        speed_advice=speed_note,
    )


HAZARD_PHRASES = {
    "fog": "very dense fog",
    "chill": "freezing wind chill",
    "ice": "black ice risk",
    "snow": "snowfall",
    "air": "very poor air",
}
