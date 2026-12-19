"""1 km segmentation along real road geometry, distances and ETAs."""

import pytest

from app.services.segmentation import segment_route, vertex_times
from app.utils.geo import (
    cumulative_distances_m,
    haversine_m,
    interpolate_series,
    lonlat_to_latlon,
    polyline_length_m,
    to_geojson_linestring,
)
from tests.routing_fakes import densify, shimla_paths

ROAD = shimla_paths()[0]  # curved, ~9 km, vertex every ~150 m


def test_one_km_pieces_follow_the_road_not_a_straight_line():
    segs = segment_route(ROAD, 1800)
    road_len = polyline_length_m(ROAD)
    straight = haversine_m(ROAD[0], ROAD[-1])
    assert road_len > straight  # the route bends
    assert len(segs) == int(road_len // 1000) + 1
    assert all(abs(s.length_m - 1000) < 1 for s in segs[:-1])
    assert sum(s.length_m for s in segs) == pytest.approx(road_len, rel=1e-6)


def test_short_final_segment_and_contiguity():
    segs = segment_route(ROAD, 1800)
    assert 0 < segs[-1].length_m < 1000
    for a, b in zip(segs, segs[1:], strict=False):
        assert a.points[-1] == b.points[0]  # no gaps
        assert a.end_offset_m == pytest.approx(b.start_offset_m)
    assert segs[0].start_offset_m == 0
    assert segs[-1].end_offset_m == pytest.approx(polyline_length_m(ROAD))
    assert segs[0].points[0] == ROAD[0] and segs[-1].points[-1] == ROAD[-1]


def test_original_vertices_are_preserved():
    segs = segment_route(ROAD, 1800)
    kept = {p for s in segs for p in s.points}
    assert all(v in kept for v in ROAD)


def test_route_shorter_than_one_km_is_one_segment():
    short = densify([(28.6, 77.3), (28.6, 77.305)])  # ~490 m
    segs = segment_route(short, 60)
    assert len(segs) == 1 and segs[0].length_m == pytest.approx(polyline_length_m(short))


def test_too_short_or_invalid_routes():
    with pytest.raises(ValueError):
        segment_route([(28.6, 77.3)], 10)
    with pytest.raises(ValueError):
        segment_route([(28.6, 77.3), (28.6, 77.3)], 10)


def test_eta_spread_by_distance_when_no_annotations():
    segs = segment_route(ROAD, 1800)
    total = polyline_length_m(ROAD)
    assert segs[0].t_start_s == 0
    assert segs[-1].t_end_s == pytest.approx(1800)
    assert segs[0].t_end_s == pytest.approx(1800 * segs[0].length_m / total)
    assert all(a.t_end_s <= b.t_start_s + 1e-9 for a, b in zip(segs, segs[1:], strict=False))


def test_eta_uses_provider_edge_durations():
    pts = [(28.6, 77.30), (28.6, 77.31), (28.6, 77.32)]  # two ~977 m edges
    # first edge slow (300 s), second fast (60 s)
    segs = segment_route(pts, 360, piece_m=977.0, given_vertex_times=[0.0, 300.0, 360.0])
    assert segs[0].duration_s == pytest.approx(300, rel=0.01)
    assert segs[1].duration_s == pytest.approx(60, rel=0.05)


def test_duration_factor_scales_etas():
    segs = segment_route(ROAD, 1000, duration_factor=1.5)
    assert segs[-1].t_end_s == pytest.approx(1500)


def test_vertex_times_falls_back_when_inconsistent():
    pts = [(28.6, 77.30), (28.6, 77.31), (28.6, 77.32)]
    assert vertex_times(pts, 100, [0.0, 5.0]) == pytest.approx([0, 50, 100], rel=1e-3)


def test_geo_helpers():
    assert lonlat_to_latlon([[77.1, 31.2]]) == [(31.2, 77.1)]
    gj = to_geojson_linestring([(31.2, 77.1), (31.3, 77.2)])
    assert gj == {"type": "LineString", "coordinates": [[77.1, 31.2], [77.2, 31.3]]}  # [lon, lat]
    cum = cumulative_distances_m([(28.6, 77.30), (28.6, 77.31), (28.6, 77.32)])
    assert cum[0] == 0 and cum[2] == pytest.approx(2 * cum[1])
    assert interpolate_series([0, 10], [0, 100], 2.5) == 25
    assert interpolate_series([0, 10], [0, 100], -1) == 0 and interpolate_series([0, 10], [0, 100], 99) == 100
