from itertools import product

import numpy as np

from .dxf import validated_export
from .model import Engine, Parameters, SLEEVE_PATHS, SOLVER_TOLERANCE
from .seams import build_seam_graph


BODY_GRID = (-50, -33, -16, 0, 16, 33, 50)
SLEEVE_GRID = (-40, -27, -13, 0, 13, 27, 40)
WIDTH_FRACTIONS = (0, .107, .283, .50, .647, .815, 1)


def verify_sleeve_motion(base, trial, delta: float) -> tuple[float, float]:
    cap_motion = 0.0
    cuff_residual = 0.0
    for _, cap, _, cuff in SLEEVE_PATHS:
        cap_motion = max(cap_motion, float(np.max(np.linalg.norm(trial.lines[cap] - base.lines[cap], axis=1))))
        direction = 1 if base.lines[cuff][:, 1].mean() > base.lines[cap][:, 1].mean() else -1
        expected = np.array([0.0, direction * delta])
        cuff_residual = max(cuff_residual, float(np.max(np.linalg.norm(trial.lines[cuff] - base.lines[cuff] - expected, axis=1))))
    if max(cap_motion, cuff_residual) > SOLVER_TOLERANCE:
        raise ValueError(f"Sleeve motion is incorrect: crown {cap_motion:g}, cuff residual {cuff_residual:g} mm.")
    return cap_motion, cuff_residual


def run_matrix(engine: Engine) -> dict:
    cases = []
    for body, fraction in product(BODY_GRID, WIDTH_FRACTIONS):
        lo, hi = engine.limits(body)
        wanted = hi if fraction == 1 else lo + (hi - lo) * fraction
        front = engine.resolve(wanted, body)
        base = engine.generate(front)
        for sleeve in SLEEVE_GRID:
            trial = base if sleeve == 0 else engine.generate(Parameters(front.width_delta_mm, body, sleeve))
            crown_motion, cuff_residual = verify_sleeve_motion(base, trial, sleeve)
            checked = validated_export(trial, expected_section_mm=wanted)
            joins = build_seam_graph(engine.source, trial)["edges"]
            measured = [edge for edge in joins if "within_diagnostic_tolerance" in edge]
            cases.append({
                "body_delta_mm": body, "sleeve_delta_mm": sleeve, "width_delta_mm": front.width_delta_mm,
                "requested_section_mm": wanted, "dxf_section_mm": checked.control_section_mm,
                "minimum_allowance_mm": checked.minimum_allowance_mm, "overlap_mm2": checked.overlap_mm2,
                "maximum_crown_movement_mm": crown_motion, "maximum_cuff_residual_mm": cuff_residual,
                "maximum_seam_candidate_residual_mm": max(abs(edge["residual_mm"]) for edge in measured),
                "seam_candidates_outside_diagnostic_tolerance": [edge["id"] for edge in measured if not edge["within_diagnostic_tolerance"]],
                "release": False,
            })
    return {
        "cases": len(cases), "dxf_serialized_and_read_back": len(cases),
        "max_section_error_mm": max(abs(r["dxf_section_mm"] - r["requested_section_mm"]) for r in cases),
        "minimum_allowance_mm": min(r["minimum_allowance_mm"] for r in cases),
        "max_overlap_mm2": max(r["overlap_mm2"] for r in cases),
        "maximum_crown_movement_mm": max(r["maximum_crown_movement_mm"] for r in cases),
        "maximum_cuff_residual_mm": max(r["maximum_cuff_residual_mm"] for r in cases),
        "maximum_seam_candidate_residual_mm": max(r["maximum_seam_candidate_residual_mm"] for r in cases),
        "cases_with_seam_candidates_outside_diagnostic_tolerance": sum(bool(r["seam_candidates_outside_diagnostic_tolerance"]) for r in cases),
        "release": False, "details": cases,
    }
