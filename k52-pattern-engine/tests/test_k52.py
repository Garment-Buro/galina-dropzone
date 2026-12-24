from io import StringIO

import ezdxf
import pytest

from k52.audit import audit_archived_sleeves, audit_pdf, audit_zero
from k52.dxf import encode, validate, validated_export
from k52.model import Engine, Parameters, SOLVER_TOLERANCE
from k52.qa import verify_sleeve_motion
from k52.seams import build_seam_graph
from k52.source import ROOT, Source, verify_manifest


@pytest.fixture(scope="module")
def engine():
    return Engine(Source.load())


def test_original_source_and_reference_contours(engine):
    assert verify_manifest() == 187
    measured = audit_pdf(engine.source, ROOT)
    assert measured["drawing_paths"] == 730
    assert measured["lines"] == 5162
    assert measured["quads"] == 12
    assert measured["outer_contours"] == measured["invalid_raw_contours"] == measured["cleaned_contours"] == 10
    assert max(measured["extracted_cut_vs_008_hausdorff_mm"].values()) < SOLVER_TOLERANCE
    assert not measured["source_scale_physically_verified"]


def test_historical_documents_reveal_swapped_sleeve_ends(engine):
    report = audit_archived_sleeves(engine.source, ROOT)
    assert report["files"] == 27 and report["sleeves"] == 54
    assert report["cuff_direction_disagreements"] == 54
    assert report["nonzero_variants_with_crown_motion"] == 36
    assert report["max_true_crown_motion_mm"] == pytest.approx(40)
    assert report["original_allowance_min_mm"] == pytest.approx(6.42150, abs=1e-5)
    assert report["rebuilt_allowance_min_mm"] == pytest.approx(8, abs=SOLVER_TOLERANCE)


def test_base_matches_published_iteration_033(engine):
    comparison = audit_zero(engine, ROOT)
    assert max(comparison["zero_vs_033_hausdorff_mm"].values()) < SOLVER_TOLERANCE


@pytest.mark.parametrize("body,sleeve", [(-50, 40), (50, -40), (13.7, 19.5)])
def test_sleeve_length_moves_cuff_and_preserves_crown(engine, body, sleeve):
    base = engine.generate(Parameters(28.3, body, 0.0))
    changed = engine.generate(Parameters(28.3, body, sleeve))
    crown, cuff = verify_sleeve_motion(base, changed, sleeve)
    assert crown == 0
    assert cuff < SOLVER_TOLERANCE


@pytest.mark.parametrize("delta,length,sleeve", [(23.7, -15.0, 29.0), (-77.1, 23.3, -17.9), (100, 50, 40)])
def test_inverse_target_matches_reopened_dxf(engine, tmp_path, delta, length, sleeve):
    target = engine.section_for(delta, length)
    parameters = engine.resolve(target, length, sleeve)
    assert parameters.width_delta_mm == pytest.approx(delta, abs=1e-6)
    pattern = engine.generate(parameters)
    result = validated_export(pattern, tmp_path / "engineering.dxf", target)
    assert result.cuts == 11
    assert result.seam_contours == 6
    assert result.control_section_mm == pytest.approx(target, abs=SOLVER_TOLERANCE)
    assert not result.release


def test_graph_records_open_controls_and_refuses_production(engine):
    pattern = engine.generate(Parameters(27, -12, 39))
    graph = build_seam_graph(engine.source, pattern)
    ids = {edge["id"] for edge in graph["edges"]}
    assert {"waistband/hem", "hood/neckline", "zipper/front", "pocket/front"} <= ids
    assert len(graph["edges"]) == 16
    assert not graph["release"]
    assert "mounting_notch_pairing_unverified" in graph["release_blockers"]


@pytest.mark.parametrize("values", [(100.1, 0, 0), (0, -50.1, 0), (0, 0, 40.1), (float("inf"), 0, 0), (0, 0, float("nan"))])
def test_invalid_parameters_are_rejected(values):
    with pytest.raises(ValueError):
        Parameters(*values)


def test_width_extrapolation_is_rejected(engine):
    low, high = engine.limits()
    for off in (low - .001, high + .001, float("nan")):
        with pytest.raises(ValueError, match="No extrapolation"):
            engine.resolve(off)


@pytest.mark.parametrize("tamper", ["units", "duplicate", "allowance", "datum", "mark"])
def test_independent_validator_rejects_bad_dxf(engine, tamper):
    doc = ezdxf.read(StringIO(encode(engine.generate(Parameters()))))
    entities = doc.modelspace()
    if tamper == "units":
        doc.units = 1
    elif tamper == "duplicate":
        item = next(e for e in entities if e.dxf.layer == "back_cut")
        entities.add_lwpolyline(item.get_points("xy"), close=True, dxfattribs={"layer": "back_cut"})
    elif tamper == "allowance":
        next(e for e in entities if e.dxf.layer == "back_cut").translate(0, .2, 0)
    elif tamper == "datum":
        next(e for e in entities if e.dxf.layer == "K52_CONTROL_back_right").translate(25, 0, 0)
    else:
        entities.delete_entity(next(e for e in entities if e.dxf.layer == "K52_REFERENCE_ONLY"))
    with pytest.raises(ValueError):
        validate(doc)
