from dataclasses import dataclass
from io import StringIO
from itertools import combinations
from math import isfinite
from pathlib import Path

import ezdxf
from shapely.geometry import Point, Polygon

from .model import ALLOWANCE, FIXED_PIECES, SEAM_PIECES, SOLVER_TOLERANCE, UNDERARM_PATHS, Pattern, measure_section


@dataclass(frozen=True)
class Validation:
    cuts: int
    seam_contours: int
    minimum_allowance_mm: float
    max_offset_deviation_mm: float
    max_anchor_distance_mm: float
    overlap_mm2: float
    control_section_mm: float
    release: bool = False


def encode(pattern: Pattern) -> str:
    document = ezdxf.new("R2013", units=4)
    packed_cut, packed_seam, anchors = pattern.packed()
    modelspace = document.modelspace()
    for suffix, contours in (("cut", packed_cut), ("seam", packed_seam)):
        for name, contour in contours.items():
            layer = f"{name}_{suffix}"
            document.layers.new(layer)
            modelspace.add_lwpolyline(list(contour.exterior.coords)[:-1], close=True, dxfattribs={"layer": layer})
    for name, point in anchors.items():
        layer = "K52_CONTROL_" + name
        document.layers.new(layer)
        modelspace.add_point(point, dxfattribs={"layer": layer})
    document.layers.new("K52_REFERENCE_ONLY")
    modelspace.add_text("K52 EXPERIMENTAL / RELEASE=false / DO NOT CUT", dxfattribs={"layer": "K52_REFERENCE_ONLY", "height": 16}).set_placement((0, -55))
    file = StringIO()
    document.write(file)
    return file.getvalue()


def validate(document, expected_section_mm: float | None = None) -> Validation:
    if document.units != 4:
        raise ValueError("DXF units must be millimeters ($INSUNITS=4).")
    contours = {"cut": {}, "seam": {}}
    anchors = {}
    marked = False
    for entity in document.modelspace():
        name = entity.dxf.layer
        if name == "K52_REFERENCE_ONLY" and entity.dxftype() == "TEXT":
            marked = entity.dxf.text == "K52 EXPERIMENTAL / RELEASE=false / DO NOT CUT"
            continue
        if name.startswith("K52_CONTROL_") and entity.dxftype() == "POINT":
            key = name.removeprefix("K52_CONTROL_")
            point = tuple(entity.dxf.location)[:2]
            if key in anchors or not all(isfinite(x) for x in point):
                raise ValueError(f"Duplicated or invalid datum {key}.")
            anchors[key] = point
            continue
        name, _, suffix = name.rpartition("_")
        if suffix not in contours or entity.dxftype() != "LWPOLYLINE" or not entity.closed or entity.has_arc:
            raise ValueError(f"Unexpected entity {entity.dxf.layer}.")
        if name in contours[suffix]:
            raise ValueError(f"Duplicate contour {name}_{suffix}.")
        coordinates = list(entity.get_points("xy"))
        if len(coordinates) < 3 or not all(isfinite(x) for point in coordinates for x in point):
            raise ValueError(f"Invalid contour coordinates {name}_{suffix}.")
        polygon = Polygon(coordinates)
        if not polygon.is_valid or polygon.area <= 0 or polygon.interiors:
            raise ValueError(f"Invalid polygon {name}_{suffix}.")
        contours[suffix][name] = polygon

    cuts, seams = contours["cut"], contours["seam"]
    if (set(cuts) != set(SEAM_PIECES + FIXED_PIECES) or set(seams) != set(SEAM_PIECES)
        or set(anchors) != set(UNDERARM_PATHS) or not marked):
        raise ValueError("Missing or unexpected pattern contours, datum points or experimental marking.")
    overlap = max((a.intersection(b).area for a, b in combinations(cuts.values(), 2)), default=0.0)
    if overlap > 1e-6:
        raise ValueError(f"Cut contours overlap by {overlap:.6f} mm².")
    distances = []
    offset_errors = []
    for name, seam in seams.items():
        cut = cuts[name]
        if not cut.contains(seam):
            raise ValueError(f"Cut contour does not enclose sewing contour for {name}.")
        distance = seam.boundary.distance(cut.boundary)
        error = cut.boundary.hausdorff_distance(seam.buffer(ALLOWANCE, join_style="mitre").boundary)
        if distance < ALLOWANCE - SOLVER_TOLERANCE or error > SOLVER_TOLERANCE:
            raise ValueError(f"Allowance mismatch for {name}, distance={distance:.6f}, offset error={error:.6f} mm.")
        distances.append(distance)
        offset_errors.append(error)
    datum_distance = max(
        seams["back" if name.startswith("back") else name].boundary.distance(Point(point))
        for name, point in anchors.items()
    )
    if datum_distance > .1:
        raise ValueError(f"An underarm datum misses its sewing contour by {datum_distance:.6f} mm.")
    section = measure_section(seams, anchors)
    if expected_section_mm is not None and abs(section - expected_section_mm) > SOLVER_TOLERANCE:
        raise ValueError(f"DXF control section is {section:.6f} mm, expected {expected_section_mm:.6f} mm.")
    return Validation(len(cuts), len(seams), min(distances), max(offset_errors), datum_distance, overlap, section)


def validated_export(pattern: Pattern, target: Path | None = None, expected_section_mm: float | None = None):
    content = encode(pattern)
    expected = pattern.section_mm if expected_section_mm is None else expected_section_mm
    measurement = validate(ezdxf.read(StringIO(content)), expected)
    if target is not None:
        target.write_text(content, encoding="utf-8", newline="")
        measurement = validate(ezdxf.readfile(target), expected)
    return measurement
