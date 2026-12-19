"""Cut a road route into ~1 km segments and time them.

Pure functions, no I/O. Geometry splitting reuses `utils.geo.split_polyline`
(the same splitter the legacy /route/risk uses): it walks the real road
polyline, keeps every original vertex, inserts a cut point every
`piece_m` metres of along-road distance (haversine), and lets the last piece be
shorter.

Timing: each vertex gets a cumulative travel time. If the routing engine gave
per-edge durations (OSRM `annotations=duration`) those are used, so slow hill
hairpins take longer than a straight highway. Otherwise the route duration is
spread in proportion to distance. A segment's ETA is the departure time plus
the cumulative time at its start / middle / end.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.utils.geo import (
    LatLon,
    cumulative_distances_m,
    interpolate_series,
    polyline_length_m,
    split_polyline,
)


@dataclass(frozen=True)
class PlannedSegment:
    index: int
    points: list[LatLon]  # road geometry of this segment, original vertices kept
    length_m: float
    start_offset_m: float  # along-route distance at the start
    end_offset_m: float  # along-route distance at the end (cumulative)
    t_start_s: float  # seconds after departure the rider reaches the start
    t_end_s: float

    @property
    def t_mid_s(self) -> float:
        return (self.t_start_s + self.t_end_s) / 2

    @property
    def duration_s(self) -> float:
        return self.t_end_s - self.t_start_s


def vertex_times(points: list[LatLon], duration_s: float, given: list[float] | None) -> list[float]:
    """Cumulative time at each vertex: provider values if consistent, else by distance."""
    if given is not None and len(given) == len(points) and given[-1] > 0:
        return given
    cum = cumulative_distances_m(points)
    total = cum[-1]
    if total <= 0:
        return [0.0 for _ in points]
    return [duration_s * d / total for d in cum]


def segment_route(
    points: list[LatLon],
    duration_s: float,
    *,
    piece_m: float = 1000.0,
    given_vertex_times: list[float] | None = None,
    duration_factor: float = 1.0,
) -> list[PlannedSegment]:
    """Split a route into ~piece_m segments with along-route offsets and travel times."""
    if len(points) < 2:
        raise ValueError("A route needs at least two points")
    pieces = split_polyline(points, piece_m)
    if not pieces:
        raise ValueError("Route is too short to segment")

    xs = cumulative_distances_m(points)
    ys = vertex_times(points, duration_s, given_vertex_times)

    out: list[PlannedSegment] = []
    offset = 0.0
    for idx, piece in enumerate(pieces):
        length = polyline_length_m(piece)
        start, end = offset, offset + length
        out.append(
            PlannedSegment(
                index=idx,
                points=piece,
                length_m=length,
                start_offset_m=start,
                end_offset_m=end,
                t_start_s=interpolate_series(xs, ys, start) * duration_factor,
                t_end_s=interpolate_series(xs, ys, end) * duration_factor,
            )
        )
        offset = end
    return out
