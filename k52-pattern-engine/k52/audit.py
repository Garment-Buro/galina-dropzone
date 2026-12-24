from itertools import combinations
import json
from pathlib import Path
import re

import ezdxf
import numpy as np
import pymupdf
from shapely.geometry import LineString, Polygon, box
from shapely.ops import polygonize, unary_union

from .model import ALLOWANCE, Engine, Parameters, SLEEVE_PATHS
from .source import MM_PER_PT, ROOT, Source, read_polygons, verify_manifest


VARIANT = re.compile(r"W([+-]\d+)_L([+-]\d+)_S([+-]\d+)\.dxf")


def audit_pdf(source: Source, root: Path) -> dict:
    contours = json.loads((root / "k52_007" / "measurements.json").read_text(encoding="utf-8"))
    cleaned = read_polygons(root / "k52_008" / "diagnostic.dxf", "_clean")
    invalid = 0
    differences = {}
    with pymupdf.open(source.pdf) as pdf:
        page = pdf[0]
        paths = page.get_drawings()

        def xy(point):
            return point.x * MM_PER_PT, (page.rect.height - point.y) * MM_PER_PT

        for item in contours:
            path = paths[item["path"]]
            edges = [(xy(start), xy(end)) for kind, start, end, *_ in path["items"] if kind == "l"]
            points = [edges[0][0], *(end for _, end in edges)]
            invalid += not Polygon(points).is_valid
            polygons = list(polygonize(unary_union([LineString(edge) for edge in edges])))
            if len(polygons) != 1:
                raise ValueError(f"{item['name']}: unexpected outcome from polygonization.")
            reference = cleaned[item["name"] + "_clean"]
            differences[item["name"]] = reference.boundary.hausdorff_distance(polygons[0].boundary)
        return {
            "pages": len(pdf), "page_mm_nominal": [page.rect.width * MM_PER_PT, page.rect.height * MM_PER_PT],
            "drawing_paths": len(paths), "lines": sum(item[0] == "l" for path in paths for item in path["items"]),
            "quads": sum(item[0] == "qu" for path in paths for item in path["items"]),
            "raster_images": len(page.get_images()), "outer_contours": len(contours),
            "invalid_raw_contours": invalid, "cleaned_contours": len(cleaned),
            "extracted_cut_vs_008_hausdorff_mm": differences,
            "source_scale_physically_verified": False,
        }


def audit_archived_sleeves(source: Source, root: Path) -> dict:
    before = root / "k52_028_029"
    after = root / "k52_032_033"
    reference = {
        f"crown_{index}": 1 if np.mean(source.paths[ids[-1]].points[:, 1]) > np.mean(source.paths[ids[1]].points[:, 1]) else -1
        for index, ids in enumerate(SLEEVE_PATHS, 1)
    }
    files = sorted(after.glob("*.dxf"))
    if len(files) != 27 or {p.name for p in before.glob("*.dxf")} != {p.name for p in files}:
        raise ValueError("The archived 028–029 and 032–033 batches must have the same 27 cases.")
    rows = []
    historical_stations = []
    base = {path.name: read_polygons(path) for path in after.glob("*_S+0.dxf")}
    for path in files:
        width, body, sleeve = map(int, VARIANT.fullmatch(path.name).groups())
        original = read_polygons(before / path.name)
        rebuilt = read_polygons(path)
        b = base[f"W{width:+}_L{body:+}_S+0.dxf"]
        overlaps = max((x.intersection(y).area for x, y in combinations(
            (g for name, g in rebuilt.items() if name.endswith("_cut")), 2
        )), default=0.0)
        station = 0.0
        for name in ("front_left_seam", "front_right_seam", "back_seam"):
            p = rebuilt[name]
            x, y, X, Y = p.bounds
            cut_at = Y - 300 if name == "back_seam" else y + 300
            station += p.intersection(LineString([(x - 1, cut_at), (X + 1, cut_at)])).length
        historical_stations.append({"width_delta_mm": width, "body_delta_mm": body, "sleeve_delta_mm": sleeve, "section_mm": station})
        for index in (1, 2):
            seam_name = f"sleeve{index}_seam"
            cut_name = f"sleeve{index}_cut"
            seam, cut, baseline = rebuilt[seam_name], rebuilt[cut_name], b[seam_name]
            x, y, X, Y = baseline.bounds
            lo, hi = [
                baseline.intersection(LineString([(x - 1, y + p * (Y - y)), (X + 1, y + p * (Y - y))])).length
                for p in (.05, .95)
            ]
            legacy_direction = 1 if hi < lo else -1
            true_direction = reference[f"crown_{index}"]
            limit = y + .4 * (Y - y) if true_direction == 1 else Y - .4 * (Y - y)
            zone = box(x - 1, y - 60 if true_direction == 1 else limit, X + 1, limit if true_direction == 1 else Y + 60)
            crown_motion = seam.boundary.intersection(zone).hausdorff_distance(baseline.boundary.intersection(zone))
            rows.append({
                "file": path.name, "sleeve": index, "sleeve_delta_mm": sleeve,
                "cuff_direction_from_pdf": true_direction, "cuff_direction_from_029": legacy_direction,
                "true_crown_zone_motion_mm": crown_motion,
                "seam_unchanged_during_033": seam.equals(original[seam_name]),
                "original_allowance_min_mm": original[seam_name].boundary.distance(original[cut_name].boundary),
                "rebuilt_allowance_min_mm": seam.boundary.distance(cut.boundary),
                "rebuilt_offset_error_mm": cut.boundary.hausdorff_distance(seam.buffer(ALLOWANCE, join_style="mitre").boundary),
                "overlap_mm2": overlaps,
            })

    original_report = json.loads((after / "report.json").read_text(encoding="utf-8"))
    report_rows = {(row["file"], int(row["sleeve"][-1])): row for row in original_report}
    report_error = max(
        abs(report_rows[row["file"], row["sleeve"]]["min_allowance"] - row["rebuilt_allowance_min_mm"])
        for row in rows
    )
    return {
        "files": len(files), "sleeves": len(rows),
        "cuff_direction_disagreements": sum(row["cuff_direction_from_029"] != row["cuff_direction_from_pdf"] for row in rows),
        "nonzero_variants_with_crown_motion": sum(row["sleeve_delta_mm"] != 0 and row["true_crown_zone_motion_mm"] > .01 for row in rows),
        "original_allowance_min_mm": min(row["original_allowance_min_mm"] for row in rows),
        "rebuilt_allowance_min_mm": min(row["rebuilt_allowance_min_mm"] for row in rows),
        "max_true_crown_motion_mm": max(row["true_crown_zone_motion_mm"] for row in rows),
        "max_overlap_mm2": max(row["overlap_mm2"] for row in rows),
        "seams_unchanged_during_033": all(row["seam_unchanged_during_033"] for row in rows),
        "max_033_allowance_report_error_mm": report_error,
        "old_height300_sections": historical_stations, "cases": rows,
    }


def audit_zero(engine: Engine, root: Path) -> dict:
    generated = engine.generate(Parameters())
    old = read_polygons(root / "k52_032_033" / "W+0_L+0_S+0.dxf")
    cuts, seams, _ = generated.packed()
    reproduction = {
        f"{name}_{suffix}": shape.boundary.hausdorff_distance(old[f"{name}_{suffix}"].boundary)
        for suffix, shapes in (("cut", cuts), ("seam", seams)) for name, shape in shapes.items()
    }
    clean = read_polygons(root / "k52_008" / "diagnostic.dxf", "_clean")
    merged_front = unary_union([generated.cut["front_left"], generated.cut["front_right"]])
    differences = {
        "front_with_zip_split_recombined": merged_front.boundary.hausdorff_distance(clean["front_clean"].boundary),
        "back": generated.cut["back"].boundary.hausdorff_distance(clean["back_clean"].boundary),
        "sleeve1": generated.cut["sleeve1"].boundary.hausdorff_distance(clean["sleeve_1_clean"].boundary),
        "sleeve2": generated.cut["sleeve2"].boundary.hausdorff_distance(clean["sleeve_2_clean"].boundary),
        "waistband": generated.cut["waistband"].boundary.hausdorff_distance(clean["waistband_clean"].boundary),
    }
    return {
        "zero_vs_033_hausdorff_mm": reproduction,
        "zero_vs_clean_pdf_cut_hausdorff_mm": differences,
        "central_cut_overlap_area_before_packing_mm2": generated.cut["front_left"].intersection(generated.cut["front_right"]).area,
    }


def audit_dxf_inventory(root: Path) -> dict:
    files = sorted(root.glob("k52_*/*.dxf")) + sorted((root / "seamly_pilot").glob("*.dxf"))
    results = {}
    for file in files:
        document = ezdxf.readfile(file)
        entry = results.setdefault(file.parent.name, {"files": 0, "entities": 0, "units_mm": 0, "dxf_errors": 0})
        entry["files"] += 1
        entry["entities"] += len(document.modelspace())
        entry["units_mm"] += document.units == 4
        entry["dxf_errors"] += len(document.audit().errors)
    return {"files": len(files), "by_iteration": results}


def audit_handoff(root: Path = ROOT) -> dict:
    verified = verify_manifest(root)
    source = Source.load(root)
    engine = Engine(source)
    return {
        "verified_manifest_files": verified, "pdf": audit_pdf(source, root),
        "archived_sleeves": audit_archived_sleeves(source, root),
        "baseline": audit_zero(engine, root), "dxf_inventory": audit_dxf_inventory(root), "release": False,
    }
