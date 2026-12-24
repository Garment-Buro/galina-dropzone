from dataclasses import dataclass
from math import isfinite

import numpy as np
from scipy.optimize import brentq, root
from shapely.affinity import scale, translate
from shapely.geometry import LineString, Polygon
from shapely.ops import split

from .source import BODY_PATHS, SLEEVE_PATHS, Source


WIDTH_LIMIT = 100.0
BODY_LIMIT = 50.0
SLEEVE_LIMIT = 40.0
ALLOWANCE = 8.0
CONTROL_DROP = 50.0
ZIP_CENTER = 390.2710103352864
ASSEMBLY_CANDIDATE_TOLERANCE = 1.0
SOLVER_TOLERANCE = .001

# These are positions in the source drawing, without inferring the wearer's left or right.
UNDERARM_PATHS = {
    "front_right": (176, 177),
    "front_left": (188, 189),
    "back_right": (256, 255),
    "back_left": (260, 259),
}
BODY_PIECES = ("front_left", "front_right", "back")
SEAM_PIECES = (*BODY_PIECES, "sleeve1", "sleeve2", "waistband")
FIXED_PIECES = ("cuff_1_unchanged", "cuff_2_unchanged", "hood_1_unchanged", "hood_2_unchanged", "pocket_unchanged")


def bounded(label: str, value: float, limit: float) -> None:
    if not isfinite(value) or abs(value) > limit:
        raise ValueError(f"{label} must be finite and between {-limit:g} and {limit:g} mm.")


@dataclass(frozen=True)
class Parameters:
    width_delta_mm: float = 0.0
    body_delta_mm: float = 0.0
    sleeve_delta_mm: float = 0.0

    def __post_init__(self):
        bounded("Width delta", self.width_delta_mm, WIDTH_LIMIT)
        bounded("Body length delta", self.body_delta_mm, BODY_LIMIT)
        bounded("Sleeve length delta", self.sleeve_delta_mm, SLEEVE_LIMIT)


@dataclass(frozen=True)
class SleeveFit:
    cap_height_factor: float
    cap_shift_mm: float
    adjusted_y_bounds: tuple[float, float]


@dataclass(frozen=True)
class Pattern:
    parameters: Parameters
    seam: dict[str, Polygon]
    cut: dict[str, Polygon]
    anchors: dict[str, tuple[float, float]]
    lines: dict[int, np.ndarray]
    cap_splits: tuple[int, int]
    cap_front_first: tuple[bool, bool]
    belt_length_mm: float
    sleeve_fits: dict[str, SleeveFit]

    @property
    def section_mm(self):
        return measure_section(self.seam, self.anchors)

    def packed(self):
        translations = {}
        cursor = 0.0
        for name, contour in self.cut.items():
            xmin, ymin, xmax, _ = contour.bounds
            translations[name] = cursor - xmin, -ymin
            cursor += xmax - xmin + 30.0
        cut = {name: translate(poly, *translations[name]) for name, poly in self.cut.items()}
        seam = {name: translate(poly, *translations[name]) for name, poly in self.seam.items()}
        anchors = {}
        for name, point in self.anchors.items():
            shift = translations["back" if name.startswith("back") else name]
            anchors[name] = tuple(np.asarray(point) + shift)
        return cut, seam, anchors


def measure_section(seams: dict[str, Polygon], anchors: dict[str, tuple[float, float]]) -> float:
    stations = {
        "front_left": anchors["front_left"][1] + CONTROL_DROP,
        "front_right": anchors["front_right"][1] + CONTROL_DROP,
        "back": (anchors["back_left"][1] + anchors["back_right"][1]) / 2 - CONTROL_DROP,
    }
    widths = []
    for name, ordinate in stations.items():
        shape = seams[name]
        lo, _, hi, _ = shape.bounds
        section = shape.intersection(LineString([(lo - 1, ordinate), (hi + 1, ordinate)]))
        if section.geom_type != "LineString" or section.length <= 0:
            raise ValueError(f"Control station does not cut one continuous span in {name}.")
        widths.append(section.length)
    return sum(widths)


def sound(shape, label: str) -> Polygon:
    if shape.geom_type != "Polygon" or not shape.is_valid or shape.area <= 0 or shape.interiors:
        raise ValueError(f"Invalid contour for {label}.")
    return shape


def body_warp(points, baseline: Polygon, front: bool, parameters: Parameters, *, split_breaks: bool = True):
    a = np.array(points, dtype=float, copy=True)
    xmin, ymin, xmax, ymax = baseline.bounds
    sign = 1 if front else -1
    top = ymin if front else ymax
    span = ymax - ymin
    if split_breaks:
        a = insert_breaks(a, [top + sign * span * level for level in (.12, .47, .60, .85)])
    level = sign * (a[:, 1] - top) / span
    weight = np.clip((level - .12) / .35, 0, 1)
    weight = weight * weight * (3 - 2 * weight)
    a[:, 0] += parameters.width_delta_mm / 2 * (a[:, 0] - (xmin + xmax) / 2) / (xmax - xmin) * weight
    a[:, 1] += sign * parameters.body_delta_mm * np.clip((level - .60) / .25, 0, 1)
    return a


def insert_breaks(points: np.ndarray, ordinates: list[float]) -> np.ndarray:
    segments = []
    for start, end in zip(points[:-1], points[1:]):
        segments.append(start)
        between = [y for y in ordinates if min(start[1], end[1]) < y < max(start[1], end[1])]
        for y in sorted(between, reverse=start[1] > end[1]):
            fraction = (y - start[1]) / (end[1] - start[1])
            segments.append(start + fraction * (end - start))
    return np.asarray([*segments, points[-1]])


def cap_warp(points, cap: np.ndarray, height_factor: float, apex_shift: float):
    result = np.array(points, dtype=float, copy=True)
    sign = 1 if cap[0, 1] > cap[:, 1].min() + 1 else -1
    underarm = (cap[0, 1] + cap[-1, 1]) / 2
    apex = cap[np.argmin(sign * cap[:, 1]), 1]
    depth = np.maximum(sign * (underarm - result[:, 1]), 0)
    result[:, 0] += apex_shift * np.clip(depth / (sign * (underarm - apex)), 0, 1)
    result[:, 1] -= sign * height_factor * depth
    return result


def sleeve_warp(points, cap_adjusted: Polygon, cuff_direction: int, delta: float, *, split_breaks: bool = True):
    result = np.array(points, dtype=float, copy=True)
    _, ymin, _, ymax = cap_adjusted.bounds
    start = ymin if cuff_direction == 1 else ymax
    span = ymax - ymin
    if split_breaks:
        result = insert_breaks(result, [start + cuff_direction * span * level for level in (.55, .85)])
    level = cuff_direction * (result[:, 1] - start) / span
    result[:, 1] += cuff_direction * delta * np.clip((level - .55) / .30, 0, 1)
    return result


class Engine:
    def __init__(self, source: Source):
        self.source = source
        self.underarms = {}
        for name, (armhole_id, side_id) in UNDERARM_PATHS.items():
            armhole = source.paths[armhole_id].points
            side = source.paths[side_id].points
            distance, anchor = min(
                ((np.linalg.norm(a - b), tuple(b)) for a in (armhole[0], armhole[-1]) for b in (side[0], side[-1])),
                key=lambda pair: pair[0],
            )
            if distance > .05:
                raise ValueError(f"Cannot locate the underarm junction for {name}.")
            self.underarms[name] = anchor
        self.sleeves = tuple(
            sound(source.base[f"sleeve_{index}_unchanged"].buffer(-ALLOWANCE, join_style="mitre"), f"sleeve{index}")
            for index in (1, 2)
        )
        self.belt = sound(source.base["waistband_unchanged"].buffer(-ALLOWANCE, join_style="mitre"), "waistband")

    def _body_warp(self, points, name: str, parameters: Parameters):
        return body_warp(points, self.source.base[f"{name}_seam"], name == "front", parameters)

    def torso(self, parameters: Parameters):
        front = sound(Polygon(self._body_warp(self.source.base["front_seam"].exterior.coords, "front", parameters)), "front")
        back = sound(Polygon(self._body_warp(self.source.base["back_seam"].exterior.coords, "back", parameters)), "back")
        _, low, _, high = front.bounds
        halves = sorted(split(front, LineString([(ZIP_CENTER, low - 1), (ZIP_CENTER, high + 1)])).geoms, key=lambda g: g.centroid.x)
        if len(halves) != 2 or abs(sum(g.area for g in halves) - front.area) > SOLVER_TOLERANCE:
            raise ValueError("Splitting the front at the source zipper line did not produce two complete halves.")
        parts = {"front_left": halves[0], "front_right": halves[1], "back": back}
        anchors = {
            name: tuple(self._body_warp([point], "front" if name.startswith("front") else "back", parameters)[0])
            for name, point in self.underarms.items()
        }
        return parts, anchors

    def section_for(self, width_delta_mm: float, body_delta_mm: float = 0.0) -> float:
        return measure_section(*self.torso(Parameters(width_delta_mm, body_delta_mm)))

    def limits(self, body_delta_mm: float = 0.0) -> tuple[float, float]:
        stations = [self.section_for(width, body_delta_mm) for width in np.linspace(-WIDTH_LIMIT, WIDTH_LIMIT, 9)]
        if any(start >= end for start, end in zip(stations, stations[1:])):
            raise ValueError("Width calibration is not strictly increasing.")
        return stations[0], stations[-1]

    def resolve(self, section_mm: float, body_delta_mm: float = 0.0, sleeve_delta_mm: float = 0.0) -> Parameters:
        Parameters(0.0, body_delta_mm, sleeve_delta_mm)
        lo, hi = self.limits(body_delta_mm)
        if not isfinite(section_mm) or not lo <= section_mm <= hi:
            raise ValueError(f"Target control section must be within {lo:.6f}–{hi:.6f} mm. No extrapolation.")
        width = brentq(lambda value: self.section_for(value, body_delta_mm) - section_mm, -WIDTH_LIMIT, WIDTH_LIMIT, xtol=1e-8)
        parameters = Parameters(width, body_delta_mm, sleeve_delta_mm)
        if abs(self.section_for(width, body_delta_mm) - section_mm) > SOLVER_TOLERANCE:
            raise ValueError("Width calibration residual exceeds the numerical tolerance.")
        return parameters

    def generate(self, parameters: Parameters) -> Pattern:
        seams, anchors = self.torso(parameters)
        lines = {i: self._body_warp(self.source.paths[i].points, name, parameters) for name, ids in BODY_PATHS.items() for i in ids}
        splits = []
        front_first = []
        sleeve_fits = {}
        for index, ids in enumerate(SLEEVE_PATHS):
            long_a, cap_id, long_b, cuff_id = ids
            cap = self.source.paths[cap_id].points
            apex = int(np.argmax(abs(cap[:, 1] - cap[0, 1])))
            halves = cap[:apex+1], cap[apex:]
            original_lengths = [LineString(half).length for half in halves]
            front_is_first = original_lengths[0] > original_lengths[1]
            front = 176 + 12 * index
            back = 256 + 4 * index
            pair = (front, back) if front_is_first else (back, front)
            targets = [
                original + LineString(lines[body_id]).length - LineString(self.source.paths[body_id].points).length
                for original, body_id in zip(original_lengths, pair)
            ]

            def residual(correction):
                return [LineString(cap_warp(half, cap, *correction)).length - target for half, target in zip(halves, targets)]

            fitted = root(residual, [0.0, 0.0])
            if not np.isfinite(fitted.x).all() or max(map(abs, residual(fitted.x))) > SOLVER_TOLERANCE:
                raise ValueError(f"Could not fit the two halves of sleeve {index + 1}.")
            name = f"sleeve{index + 1}"
            sleeve = sound(Polygon(cap_warp(self.sleeves[index].exterior.coords, cap, *fitted.x)), name)
            _, minimum_y, _, maximum_y = sleeve.bounds
            sleeve_fits[name] = SleeveFit(float(fitted.x[0]), float(fitted.x[1]), (minimum_y, maximum_y))
            cuff = self.source.paths[cuff_id].points
            direction = 1 if np.mean(cuff[:, 1]) > np.mean(cap[:, 1]) else -1
            seams[name] = sound(Polygon(sleeve_warp(sleeve.exterior.coords, sleeve, direction, parameters.sleeve_delta_mm)), name)
            for path_id in (long_a, cap_id, long_b, cuff_id):
                adjusted = cap_warp(self.source.paths[path_id].points, cap, *fitted.x)
                lines[path_id] = sleeve_warp(adjusted, sleeve, direction, parameters.sleeve_delta_mm, split_breaks=path_id != cap_id)
            splits.append(apex)
            front_first.append(front_is_first)

        hem = LineString(lines[178]).length + LineString(lines[258]).length
        belt_length = .75 * hem
        belt_width = self.belt.bounds[2] - self.belt.bounds[0]
        seams["waistband"] = sound(scale(self.belt, xfact=belt_length / belt_width, yfact=1), "waistband")
        cuts = {name: sound(seam.buffer(ALLOWANCE, join_style="mitre"), name) for name, seam in seams.items()}
        cuts.update({name: self.source.base[name] for name in FIXED_PIECES})
        return Pattern(parameters, seams, cuts, anchors, lines, tuple(splits), tuple(front_first), belt_length, sleeve_fits)
