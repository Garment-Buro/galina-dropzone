from dataclasses import asdict

from shapely.geometry import LineString

from .model import ALLOWANCE, ASSEMBLY_CANDIDATE_TOLERANCE, SEAM_PIECES, SLEEVE_PATHS, ZIP_CENTER, Pattern
from .source import BODY_PATHS, Source


RELEASE_BLOCKERS = (
    "physical_scale_and_source_size_unverified",
    "mounting_notch_pairing_unverified",
    "cuff_and_waistband_material_stretch_unverified",
    "hood_neckline_zipper_and_pocket_technology_unverified",
    "virtual_and_physical_fit_unverified",
    "production_cad_import_unverified",
)


class SeamDiagnosticError(ValueError):
    """A checked seam pair exceeded the inherited digital tolerance."""


def build_seam_graph(source: Source, pattern: Pattern) -> dict:
    edges = []

    def endpoint(piece, path_id, role, points=None):
        datum = source.paths[path_id]
        coords = pattern.lines.get(path_id, datum.points) if points is None else points
        return {
            "piece": piece, "feature": role, "pdf_path": path_id,
            "length_mm": LineString(coords).length,
            "orientation": "ordered_points_in_pattern_coordinates",
            "start_mm": coords[0].tolist(), "end_mm": coords[-1].tolist(),
            "candidate_marks_original_pdf": [asdict(stroke) for stroke in datum.strokes],
            "seam_allowance_mm": ALLOWANCE if piece in SEAM_PIECES else None,
        }

    def pair(code, first, second, *, expected_delta=0.0, status="geometric_candidate"):
        delta = first["length_mm"] - second["length_mm"]
        residual = delta - expected_delta
        edges.append({
            "id": code, "status": status, "ends": [first, second],
            "delta_mm": delta, "target_delta_mm": expected_delta, "residual_mm": residual,
            "diagnostic_tolerance_mm": ASSEMBLY_CANDIDATE_TOLERANCE,
            "within_diagnostic_tolerance": abs(residual) <= ASSEMBLY_CANDIDATE_TOLERANCE,
            "mounting_orientation": "unverified",
        })

    for side, front_shoulder, back_shoulder, front_side, back_side in (
        ("drawing_right", 124, 253, 177, 255), ("drawing_left", 186, 257, 189, 259),
    ):
        front = "front_right" if side == "drawing_right" else "front_left"
        pair(f"shoulder/{side}", endpoint(front, front_shoulder, "shoulder"), endpoint("back", back_shoulder, "shoulder"))
        pair(f"torso_side/{side}", endpoint(front, front_side, "side"), endpoint("back", back_side, "side"))

    for index, (long_a, cap_id, long_b, cuff_id) in enumerate(SLEEVE_PATHS):
        sleeve = f"sleeve{index + 1}"
        cap = pattern.lines[cap_id]
        original = source.paths[cap_id].points
        apex = pattern.cap_splits[index]
        halves = ((cap[:apex+1], original[:apex+1]), (cap[apex:], original[apex:]))
        front = ("front_right" if index == 0 else "front_left", 176 + 12 * index, "front_armhole")
        back = ("back", 256 + 4 * index, "back_armhole")
        matching = (front, back) if pattern.cap_front_first[index] else (back, front)
        for half, (points, original_points), (piece, path_id, role) in zip((1, 2), halves, matching):
            preserved_delta = LineString(original_points).length - LineString(source.paths[path_id].points).length
            pair(
                f"armhole/{sleeve}/{half}", endpoint(sleeve, cap_id, f"cap_half_{half}", points),
                endpoint(piece, path_id, role), expected_delta=preserved_delta,
                status="half_mapping_inferred_from_length",
            )
        pair(f"underarm/{sleeve}", endpoint(sleeve, long_a, "underarm_a"), endpoint(sleeve, long_b, "underarm_b"))
        cuff_piece = f"cuff_{index + 1}_unchanged"
        cuff_a = endpoint(cuff_piece, (250, 423)[index], "cuff_attachment_candidate")
        cuff_b = endpoint(sleeve, cuff_id, "sleeve_lower_seam")
        edges.append({
            "id": f"cuff/{sleeve}", "status": "material_ratio_hypothesis", "ends": [cuff_a, cuff_b],
            "ratio_observed": cuff_a["length_mm"] / cuff_b["length_mm"], "ratio_hypothesis": .60,
            "diagnostic_tolerance_mm": None, "mounting_orientation": "unverified",
        })

    edges.append({
        "id": "waistband/hem", "status": "material_ratio_hypothesis",
        "ends": [endpoint("front", 178, "front_hem"), endpoint("back", 258, "back_hem"), endpoint("waistband", 546, "waistband_reference")],
        "generated_waistband_length_mm": pattern.belt_length_mm, "ratio_hypothesis": .75,
        "diagnostic_tolerance_mm": None, "mounting_orientation": "unverified",
    })
    edges.append({
        "id": "hood/neckline", "status": "source_paths_only",
        "ends": [endpoint(piece, path, feature) for piece, path, feature in (
            ("front", 185, "front_neckline"), ("back", 254, "back_neckline"),
            ("hood_1_unchanged", 551, "hood_edge_candidate"), ("hood_1_unchanged", 605, "hood_outline_candidate"),
            ("hood_2_unchanged", 669, "hood_edge_candidate"), ("hood_2_unchanged", 673, "hood_outline_candidate"),
        )],
        "diagnostic_tolerance_mm": None, "mounting_orientation": "unverified",
    })
    edges.append({
        "id": "zipper/front", "status": "center_cut_confirmed_zipper_spec_unverified",
        "ends": [endpoint("front", path, "center_marking") for path in (196, 197)],
        "front_split_x_mm": ZIP_CENTER,
        "zipper_length_mm": None, "diagnostic_tolerance_mm": None, "mounting_orientation": "unverified",
    })
    edges.append({
        "id": "pocket/front", "status": "position_and_processing_unverified",
        "ends": [endpoint("front", path, "placement_candidate") for path in BODY_PATHS["front"][-6:]]
        + [endpoint("pocket_unchanged", path, "pocket_edge_candidate") for path in (611, 613, 672)],
        "diagnostic_tolerance_mm": None, "mounting_orientation": "unverified",
    })
    return {
        "schema_version": 1, "units": "mm_nominal_pdf_scale", "coordinate_space": "unpacked_pattern",
        "release": False, "release_blockers": list(RELEASE_BLOCKERS),
        "pieces": list(pattern.cut), "edges": edges,
    }
