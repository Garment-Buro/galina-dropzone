from io import StringIO
from itertools import product

import ezdxf
import pytest

from k52.dxf import encode, validate
from k52.model import Engine
from k52.qa import verify_sleeve_motion
from k52.source import Source
from k52.web import Preview


@pytest.fixture(scope="module")
def preview():
    return Preview(Engine(Source.load()))


@pytest.mark.parametrize("delta", [-50, 25, 50])
def test_preview_preserves_the_body_change_in_dxf(preview, delta):
    pattern, calculation_id = preview.pattern(delta)
    payload = preview.payload(pattern, calculation_id)
    base_pattern, base_id = preview.pattern(0)
    base_payload = preview.payload(base_pattern, base_id)
    document = ezdxf.read(StringIO(encode(pattern)))
    base_document = ezdxf.read(StringIO(encode(base_pattern)))

    def seam_height(file):
        [back] = file.modelspace().query('LWPOLYLINE[layer=="back_seam"]')
        ordinates = [y for _, y in back.get_points("xy")]
        return max(ordinates) - min(ordinates)

    assert payload["bodyDeltaMm"] == delta
    assert calculation_id != base_id
    assert preview.pattern(delta)[1] == calculation_id
    assert payload["release"] is False
    assert payload["bodyView"] == base_payload["bodyView"]
    assert len(payload["pieces"]) == validate(document).cuts == 11
    back = next(piece for piece in payload["pieces"] if piece["id"] == "back")
    baseline = next(piece for piece in base_payload["pieces"] if piece["id"] == "back")
    assert back["baseCut"] == baseline["cut"]
    assert back["cut"] != baseline["cut"]
    assert seam_height(document) - seam_height(base_document) == pytest.approx(delta, abs=.02)


@pytest.mark.parametrize("body,width,sleeve", [*product((-50, 50), (-45, 45), (-40, 40)), (20, 15, -25)])
def test_combined_adjustments_keep_control_dimensions(preview, body, width, sleeve):
    pattern, calculation_id = preview.pattern(body, width, sleeve)
    without_sleeve, _ = preview.pattern(body, width, 0)
    payload = preview.payload(pattern, calculation_id)
    document = ezdxf.read(StringIO(encode(pattern)))
    check = validate(document, preview.base.section_mm + 2 * width)
    crown, cuff = verify_sleeve_motion(without_sleeve, pattern, sleeve)

    assert check.cuts == 11
    assert check.overlap_mm2 == 0
    assert payload["dimensions"] == {"lengthMm": body, "widthMm": width, "sleeveMm": sleeve}
    assert payload["release"] is False
    assert crown == 0
    assert cuff < .001

def test_qa_bicep_has_a_distinct_id_and_preserves_old_three_axis_requests(preview):
    engine = Preview(preview.engine, allow_bicep=True)
    old, old_id = preview.pattern(20, 25, -30)
    zero, zero_id = engine.pattern(20, 25, -30, 0)
    assert old_id == zero_id
    assert old.seam["sleeve1"].equals_exact(zero.seam["sleeve1"], 0)
    assert "bicepMm" not in engine.payload(zero, zero_id)["dimensions"]
    with pytest.raises(ValueError):
        preview.pattern(20, 25, -30, 15)
    with pytest.raises(ValueError):
        engine.pattern(20, 25, -30, 21)
    changed, key = engine.pattern(20, 25, -30, 15)
    assert key != old_id
    payload = engine.payload(changed, key, 15)
    assert payload["dimensions"] == {"lengthMm": 20, "widthMm": 25, "sleeveMm": -30, "bicepMm": 15}
    assert payload["bicepAudit"]["mode"] == "qa-2d-only"
    assert payload["bicepAudit"]["stationMm"] == 50
    assert payload["release"] is False
    for sleeve in payload["bicepAudit"]["sleeves"]:
        assert sleeve["actual_width_mm"] - sleeve["baseline_width_mm"] == pytest.approx(15)
        assert sleeve["dxf_width_mm"] == pytest.approx(sleeve["target_width_mm"], abs=.001)
    for sleeve in ("sleeve1", "sleeve2"):
        assert not changed.seam[sleeve].equals_exact(old.seam[sleeve], .001)
    assert changed.seam["back"].equals_exact(old.seam["back"], 0)
    assert validate(ezdxf.read(StringIO(encode(changed)))).cuts == 11

@pytest.mark.parametrize("hem",[-20,20])
def test_qa_hem_is_independent_and_rechecked_in_dxf(preview,hem):
    candidate=Preview(preview.engine,allow_bicep=True,allow_hem=True)
    without,old_id=candidate.pattern(50,45,40,15)
    zero,zero_id=candidate.pattern(50,45,40,15,0)
    assert old_id==zero_id
    assert zero.seam["back"].equals_exact(without.seam["back"],0)
    changed,key=candidate.pattern(50,45,40,15,hem)
    assert key!=old_id
    payload=candidate.payload(changed,key,15,hem)
    assert payload["dimensions"]=={"lengthMm":50,"widthMm":45,"sleeveMm":40,"bicepMm":15,"hemMm":hem}
    check=payload["hemAudit"]
    assert check["dxf_hem_change_mm"]==pytest.approx(hem,abs=.05)
    assert check["chest_control_drift_mm"]==pytest.approx(0,abs=.001)
    assert check["zip_guard_drift_mm"]==pytest.approx(0,abs=.001)
    assert check["protected_marks_drift_mm"]==0
    assert max(map(abs,check["side_pair_residuals_mm"].values()))<.02
    assert check["waistband_sewing_span_mm"]==pytest.approx(.75*check["sewn_hem_arc_mm"],abs=.001)
    assert changed.seam["sleeve1"].equals_exact(without.seam["sleeve1"],0)
    assert validate(ezdxf.read(StringIO(encode(changed)))).overlap_mm2==0

def test_qa_hem_is_rejected_if_disabled_or_outside_probe(preview):
    with pytest.raises(ValueError):
        preview.pattern(0,0,0,0,10)
    candidate=Preview(preview.engine,allow_hem=True)
    with pytest.raises(ValueError):
        candidate.pattern(0,0,0,0,21)
    outgoing,cid=candidate.pattern(0,0,0,0,-10)
    assert candidate.payload(outgoing,cid,0,-10)["dimensions"]["hemMm"]==-10
