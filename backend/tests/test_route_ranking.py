"""Safest-route ranking rules."""

from app.services.route_ranking import SegmentResult, explain, rank_routes, summarise_route


def seg(risk, level, km=1.0, hazard="fog", closure=False, hill=False):
    return SegmentResult(km * 1000, risk, level, hazard, closure, hill, risk is not None)


def route(rid, segs, dist_km=None, dur_min=None):
    dist = (dist_km if dist_km is not None else len(segs)) * 1000
    return summarise_route(rid, dist, (dur_min if dur_min is not None else len(segs) * 2.4) * 60, segs)


def test_summary_counts_and_exposure():
    st = route("a", [seg(10, "green"), seg(50, "amber"), seg(80, "red", km=0.5, hazard="ice")])
    assert (st.green, st.moderate, st.high) == (1, 1, 1)
    assert st.max_risk == 80 and st.main_hazard == "ice"
    assert st.high_m == 500 and st.moderate_m == 1000
    assert st.exposure == 50 * 1 + 80 * 0.5
    assert st.avg_risk == round((10 + 50 + 40) / 2.5, 1)


def test_closure_route_is_excluded_even_if_shorter_and_greener():
    short = route("short", [seg(10, "green"), seg(100, "red", hazard="snow", closure=True)])
    long = route("long", [seg(50, "amber")] * 4)
    ranked = rank_routes([short, long])
    assert [r.route_id for r in ranked] == ["long", "short"]
    rid, lines = explain(ranked)
    assert rid == "long" and "closure" in lines[0]


def test_fewer_high_segments_beats_shorter_route():
    short = route("short", [seg(20, "green"), seg(75, "red")], dur_min=5)
    long = route("long", [seg(60, "amber")] * 5, dur_min=12)
    ranked = rank_routes([short, long])
    rid, lines = explain(ranked)
    assert rid == "long"
    assert "0 high-risk segment(s) vs 1" in lines[0]
    assert any("longer" in line for line in lines)


def test_lower_max_risk_then_exposure_then_time():
    a = route("a", [seg(60, "amber"), seg(60, "amber")])
    b = route("b", [seg(50, "amber"), seg(50, "amber")])
    assert rank_routes([a, b])[0].route_id == "b"
    c = route("c", [seg(60, "amber"), seg(10, "green")])
    d = route("d", [seg(60, "amber"), seg(60, "amber")])
    assert rank_routes([d, c])[0].route_id == "c"  # same max, less exposure
    e = route("e", [seg(10, "green")], dur_min=9)
    f = route("f", [seg(10, "green")], dur_min=7)
    ranked = rank_routes([e, f])
    assert ranked[0].route_id == "f"
    assert "faster" in explain(ranked)[1][0]


def test_unassessed_route_is_not_preferred():
    known = route("known", [seg(40, "amber")])
    unknown = route("unknown", [seg(None, None)])
    assert rank_routes([unknown, known])[0].route_id == "known"


def test_all_routes_closed_means_no_recommendation():
    a = route("a", [seg(100, "red", closure=True)])
    b = route("b", [seg(100, "red", closure=True)])
    rid, lines = explain(rank_routes([a, b]))
    assert rid is None and "closure" in lines[0]


def test_single_route_is_evaluated_normally():
    only = route("only", [seg(80, "red", hazard="ice")])
    rid, lines = explain(rank_routes([only]))
    assert rid == "only"
    assert "Only one route" in lines[0]
    assert any("black ice" in line for line in lines)


def test_nothing_assessed_means_no_recommendation():
    a = route("a", [seg(None, None)])
    b = route("b", [seg(None, None)])
    rid, lines = explain(rank_routes([a, b]))
    assert rid is None and "unavailable" in lines[0]
