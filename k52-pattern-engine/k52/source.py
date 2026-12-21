from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path

import ezdxf
import numpy as np
import pymupdf
from shapely.geometry import LineString, Polygon


ROOT = Path(__file__).resolve().parents[1]
MM_PER_PT = 25.4 / 72

BODY_PATHS = {
    "front": (124, 176, 177, 178, 185, 186, 188, 189, 196, 197, 180, 182, 184, 191, 193, 195),
    "back": (253, 254, 255, 256, 257, 258, 259, 260),
}
SLEEVE_PATHS = ((314, 315, 368, 369), (428, 429, 491, 492))
REFERENCE_PATHS = (249, 250, 251, 263, 373, 423, 424, 425, 496, 546, 547, 548, 551, 605, 669, 673, 611, 613, 672)


@dataclass(frozen=True)
class Stroke:
    anchor: tuple[float, float]
    tip: tuple[float, float]
    length_mm: float


@dataclass(frozen=True)
class PathEvidence:
    points: np.ndarray
    raw_length_mm: float
    strokes: tuple[Stroke, ...]


@dataclass(frozen=True)
class Source:
    pdf: Path
    paths: dict[int, PathEvidence]
    base: dict[str, Polygon]

    @classmethod
    def load(cls, root: Path = ROOT):
        files = list(root.glob("*.pdf"))
        if len(files) != 1:
            raise ValueError(f"Expected one GRAFIS PDF in {root}, found {len(files)}.")
        with pymupdf.open(files[0]) as doc:
            if len(doc) != 1:
                raise ValueError("This K52 release expects the single-sheet GRAFIS export.")
            page = doc[0]
            drawings = page.get_drawings()
            wanted = set(REFERENCE_PATHS).union(*BODY_PATHS.values(), *SLEEVE_PATHS)
            paths = {i: read_path(drawings[i], page.rect.height) for i in sorted(wanted)}
        baseline = read_polygons(root / "k52_015" / "K52_+0.dxf")
        return cls(files[0], paths, baseline)


def read_path(drawing: dict, height_pt: float) -> PathEvidence:
    def xy(point):
        return point.x * MM_PER_PT, (height_pt - point.y) * MM_PER_PT

    if not drawing["items"] or any(item[0] != "l" for item in drawing["items"]):
        raise ValueError("Expected a sequence of straight PDF segments.")
    segments = [(xy(start), xy(end)) for _, start, end in drawing["items"]]
    for (_, end), (start, _) in zip(segments, segments[1:]):
        if np.linalg.norm(np.subtract(start, end)) > .05:
            raise ValueError("A source path is discontinuous.")
    raw = [segments[0][0], *(end for _, end in segments)]
    clean = []
    strokes = []
    for point in raw:
        if len(clean) >= 2 and np.linalg.norm(np.subtract(point, clean[-2])) < .001:
            length = float(np.linalg.norm(np.subtract(clean[-1], point)))
            if 2 < length < 10:
                strokes.append(Stroke(clean[-2], clean[-1], length))
                clean.pop()
                continue
        clean.append(point)
    if len(clean) < 2:
        raise ValueError("The PDF path was reduced to a point.")
    return PathEvidence(np.asarray(clean), LineString(raw).length, tuple(strokes))


def read_polygons(path: Path, suffix: str | None = None) -> dict[str, Polygon]:
    document = ezdxf.readfile(path)
    if document.units != 4:
        raise ValueError(f"{path.name}: expected DXF $INSUNITS=4 (mm).")
    result = {}
    for entity in document.modelspace():
        name = entity.dxf.layer
        if suffix and not name.endswith(suffix):
            continue
        if name in result or entity.dxftype() != "LWPOLYLINE" or not entity.closed or entity.has_arc:
            raise ValueError(f"{path.name}: invalid or repeated contour {name}.")
        coordinates = np.asarray(list(entity.get_points("xy")))
        if len(coordinates) < 3 or not np.isfinite(coordinates).all():
            raise ValueError(f"{path.name}: invalid coordinates for {name}.")
        polygon = Polygon(coordinates)
        if not polygon.is_valid or polygon.area <= 0 or polygon.interiors:
            raise ValueError(f"{path.name}: invalid polygon {name}.")
        result[name] = polygon
    return result


def verify_manifest(root: Path = ROOT) -> int:
    manifest = json.loads((root / "MANIFEST.json").read_text(encoding="utf-8"))
    for entry in manifest:
        file = root / entry["path"]
        content = file.read_bytes()
        if len(content) != entry["bytes"] or sha256(content).hexdigest() != entry["sha256"]:
            raise ValueError(f"Imported file differs from handoff manifest: {entry['path']}.")
    return len(manifest)
