"""Compare alternative routes and pick the safest. Pure functions, no I/O.

Ranking is lexicographic, so it is easy to explain. Routes are compared on the
first rule where they differ:

  1. Routes crossing an active road-closure report are excluded (ranked last).
  2. Fewer high-risk (red) segments.
  3. Lower maximum segment risk.
  4. Less distance through high-risk segments.
  5. Fewer segments we could not assess (missing data counts against a route).
  6. Lower exposure score: sum of (risk x km) over amber and red segments.
  7. Shorter duration, then shorter distance (tie-breakers only).

It never simply picks the shortest route and never averages all segments into
one number to decide.
"""

from __future__ import annotations

from dataclasses import dataclass, field

RANKING_RULES = [
    "1. Routes that cross an active road-closure report are excluded.",
    "2. Fewer high-risk (red, 70-100) segments.",
    "3. Lower maximum segment risk.",
    "4. Less distance through high-risk segments.",
    "5. Fewer segments without enough data to assess.",
    "6. Lower exposure to amber/red conditions (sum of risk x km).",
    "7. Shorter travel time, then shorter distance (tie-breakers only).",
]

HAZARD_WORDS = {
    "fog": "fog",
    "chill": "riding chill",
    "ice": "black ice",
    "snow": "snow",
    "air": "air pollution",
    "rider_report": "rider hazard reports",
}


@dataclass(frozen=True)
class SegmentResult:
    distance_m: float
    overall_risk: int | None  # None = not assessed
    level: str | None  # green | amber | red
    main_hazard: str | None
    closure: bool
    hill: bool
    weather_assessed: bool = True


@dataclass
class RouteStats:
    route_id: str
    distance_m: float
    duration_s: float
    max_risk: int | None
    avg_risk: float | None
    green: int
    moderate: int
    high: int
    unassessed: int
    high_m: float
    moderate_m: float
    exposure: float
    closures: int
    hill_segments: int
    main_hazard: str | None
    extra: dict = field(default_factory=dict)

    @property
    def excluded(self) -> bool:
        return self.closures > 0

    def sort_key(self) -> tuple:
        return (
            1 if self.excluded else 0,
            self.high,
            self.max_risk if self.max_risk is not None else 101,
            round(self.high_m, 1),
            self.unassessed,
            round(self.exposure, 2),
            round(self.duration_s, 1),
            round(self.distance_m, 1),
        )


def summarise_route(
    route_id: str, distance_m: float, duration_s: float, segs: list[SegmentResult]
) -> RouteStats:
    assessed = [s for s in segs if s.overall_risk is not None]
    max_risk = max((s.overall_risk for s in assessed), default=None)  # type: ignore[type-var]
    total_m = sum(s.distance_m for s in assessed)
    avg = (
        round(sum(s.overall_risk * s.distance_m for s in assessed) / total_m, 1)  # type: ignore[operator]
        if assessed and total_m > 0
        else None
    )
    worst = max(assessed, key=lambda s: s.overall_risk, default=None)  # type: ignore[arg-type,return-value]
    return RouteStats(
        route_id=route_id,
        distance_m=distance_m,
        duration_s=duration_s,
        max_risk=max_risk,
        avg_risk=avg,
        green=sum(1 for s in assessed if s.level == "green"),
        moderate=sum(1 for s in assessed if s.level == "amber"),
        high=sum(1 for s in assessed if s.level == "red"),
        unassessed=sum(1 for s in segs if s.overall_risk is None or not s.weather_assessed),
        high_m=sum(s.distance_m for s in assessed if s.level == "red"),
        moderate_m=sum(s.distance_m for s in assessed if s.level == "amber"),
        exposure=sum(
            s.overall_risk * s.distance_m / 1000  # type: ignore[operator]
            for s in assessed
            if s.level in ("amber", "red")
        ),
        closures=sum(1 for s in segs if s.closure),
        hill_segments=sum(1 for s in segs if s.hill),
        main_hazard=worst.main_hazard if worst else None,
    )


def rank_routes(stats: list[RouteStats]) -> list[RouteStats]:
    """Safest first. Stable for exact ties (keeps the provider's order)."""
    return sorted(stats, key=lambda s: s.sort_key())


def _km(m: float) -> str:
    return f"{m / 1000:.1f} km"


def _deciding_reason(best: RouteStats, other: RouteStats) -> str:
    if best.excluded != other.excluded:
        return f"{other.route_id} crosses an active road-closure report"
    if best.high != other.high:
        return f"{best.high} high-risk segment(s) vs {other.high} on {other.route_id}"
    if best.max_risk != other.max_risk:
        return f"lower worst-segment risk ({best.max_risk} vs {other.max_risk} on {other.route_id})"
    if round(best.high_m, 1) != round(other.high_m, 1):
        return f"less distance in high risk ({_km(best.high_m)} vs {_km(other.high_m)} on {other.route_id})"
    if best.unassessed != other.unassessed:
        return f"more of it could be assessed ({best.unassessed} vs {other.unassessed} unassessed segments)"
    if round(best.exposure, 2) != round(other.exposure, 2):
        return f"less exposure to amber/red conditions ({best.exposure:.0f} vs {other.exposure:.0f})"
    if round(best.duration_s) != round(other.duration_s):
        return (
            f"risk is equal, and it is faster ({best.duration_s / 60:.0f} vs {other.duration_s / 60:.0f} min)"
        )
    return "risk, time and distance are effectively equal; kept the routing engine's primary route"


def explain(ranked: list[RouteStats]) -> tuple[str | None, list[str]]:
    """Return (recommended route id or None, human-readable explanation lines)."""
    if not ranked:
        return None, ["No route to evaluate."]
    best = ranked[0]
    lines: list[str] = []
    if best.excluded:
        return None, [
            "Every available route crosses an active road-closure report, so none is recommended.",
            "Check the closure reports on the map or wait for them to expire or be cleared.",
        ]
    if best.max_risk is None:
        return None, [
            "Weather data was unavailable, so no route's risk could be assessed and none is recommended.",
            "Routes are listed in the routing engine's order; check conditions before riding.",
        ]
    if len(ranked) == 1:
        lines.append(f"Only one route was available ({best.route_id}); it was assessed but not compared.")
    else:
        runner = ranked[1]
        lines.append(f"{best.route_id} is recommended: {_deciding_reason(best, runner)}.")
        extra_m = best.distance_m - runner.distance_m
        extra_s = best.duration_s - runner.duration_s
        if extra_m > 50 or extra_s > 30:
            lines.append(
                f"It is {_km(max(extra_m, 0))} longer and about {max(extra_s, 0) / 60:.0f} min slower than "
                f"{runner.route_id}; safety is ranked ahead of distance and time."
            )
        excluded = [s.route_id for s in ranked if s.excluded]
        if excluded:
            lines.append("Excluded (active closure reports): " + ", ".join(excluded) + ".")
    if best.high > 0:
        hz = HAZARD_WORDS.get(best.main_hazard or "", best.main_hazard or "hazards")
        lines.append(
            f"Caution: even this route has {best.high} high-risk segment(s) ({_km(best.high_m)}), mainly "
            f"{hz}. Consider waiting or riding slowly."
        )
    elif best.moderate > 0:
        lines.append(f"{best.moderate} moderate-risk segment(s) ({_km(best.moderate_m)}). Ride carefully.")
    else:
        lines.append("No segment is above low risk in the current forecast.")
    if best.unassessed:
        lines.append(f"{best.unassessed} segment(s) could not be fully assessed (missing data).")
    return best.route_id, lines
