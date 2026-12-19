"""Shift planner: turn hourly risk into a safest window and hours to avoid.

The window logic is pure (works on a list of RiskAssessment) so it is easy to test.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.services.risk_engine import HAZARD_PHRASES, RiskAssessment, RiskLevel

SHIFT_START = time(18, 0)  # 6 PM
SHIFT_HOURS = 15  # 6 PM .. 8 AM inclusive (last slot starts at 8 AM)


@dataclass
class Window:
    start: datetime
    end: datetime  # exclusive
    hours: int
    level: RiskLevel | None
    dominant: str | None

    @property
    def label(self) -> str:
        return f"{fmt_time(self.start)} to {fmt_time(self.end)}"


def fmt_time(t: datetime) -> str:
    """6 PM, 11:30 PM, 12 AM ..."""
    s = t.strftime("%I:%M %p").lstrip("0")
    return s.replace(":00 ", " ")


def shift_start_for(shift_date: date, tz: ZoneInfo) -> datetime:
    return datetime.combine(shift_date, SHIFT_START, tzinfo=tz)


def default_shift_date(now: datetime) -> date:
    """Before 8 AM we are still in last night's shift."""
    return (now - timedelta(days=1)).date() if now.hour < 8 else now.date()


def _runs(items: list[RiskAssessment], keep) -> list[list[RiskAssessment]]:
    runs: list[list[RiskAssessment]] = []
    current: list[RiskAssessment] = []
    for a in items:
        if keep(a):
            current.append(a)
        elif current:
            runs.append(current)
            current = []
    if current:
        runs.append(current)
    return runs


def _window(run: list[RiskAssessment], level: RiskLevel | None, dominant: str | None) -> Window:
    assert run[0].valid_hour is not None and run[-1].valid_hour is not None
    return Window(
        start=run[0].valid_hour,
        end=run[-1].valid_hour + timedelta(hours=1),
        hours=len(run),
        level=level,
        dominant=dominant,
    )


def best_window(hours: list[RiskAssessment]) -> Window | None:
    """Longest run of green hours; if none, longest run of not-red hours. Ties -> earliest."""
    for keep, level in (
        (lambda a: a.level == RiskLevel.GREEN, RiskLevel.GREEN),
        (lambda a: a.level != RiskLevel.RED, RiskLevel.AMBER),
    ):
        runs = _runs(hours, keep)
        if runs:
            best = max(runs, key=len)  # max() keeps the first of equal lengths
            worst = max(best, key=lambda a: a.ride_risk)
            return _window(best, level if level == RiskLevel.GREEN else worst.level, None)
    return None


def avoid_windows(hours: list[RiskAssessment]) -> list[Window]:
    """Every run of red hours, labelled with its most common dominant hazard."""
    out = []
    for run in _runs(hours, lambda a: a.level == RiskLevel.RED):
        dominant = Counter(a.dominant for a in run).most_common(1)[0][0]
        out.append(_window(run, RiskLevel.RED, dominant))
    return out


def summary_text(best: Window | None, avoid: list[Window]) -> str:
    parts = []
    if best is None:
        parts.append("No safe window tonight. Stay off the road if you can.")
    elif best.level == RiskLevel.GREEN:
        parts.append(f"Ride {best.label}.")
    else:
        parts.append(f"Best available: {best.label} (some risk, ride carefully).")
    for w in avoid:
        parts.append(f"Avoid {w.label}: {HAZARD_PHRASES.get(w.dominant or '', 'high risk')}.")
    return " ".join(parts)
