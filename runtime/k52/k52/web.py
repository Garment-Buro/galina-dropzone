"""Loopback service for the experimental K52 constructor."""

import argparse
from functools import lru_cache
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import StringIO
import json
import os
import re
from urllib.parse import parse_qs, urlsplit

import ezdxf
from shapely.affinity import rotate
from shapely.geometry import Polygon

from .dxf import encode, validate
from .model import BODY_LIMIT, BODY_PIECES, SLEEVE_LIMIT, Engine, Parameters
from .source import Source, SLEEVE_PATHS
from .qa_bicep import BICEP_LIMIT, BICEP_STATION_MM, experimental_bicep, section
from .seams import SeamDiagnosticError, build_seam_graph
from .qa_hem import HEM_PROBE_LIMIT, QA_MM, experimental_hem, reopened_hem


REVISION = "K52-034-035"
ROWS = (
    ("front_left", "front_right", "back"),
    ("sleeve1", "sleeve2", "pocket_unchanged"),
    ("hood_1_unchanged", "hood_2_unchanged"),
    ("waistband", "cuff_1_unchanged", "cuff_2_unchanged"),
)
LABELS = {
    "front_left": "Полочка 1", "front_right": "Полочка 2", "back": "Спинка",
    "sleeve1": "Рукав 1", "sleeve2": "Рукав 2", "pocket_unchanged": "Карман",
    "hood_1_unchanged": "Капюшон 1", "hood_2_unchanged": "Капюшон 2",
    "waistband": "Пояс", "cuff_1_unchanged": "Манжета 1", "cuff_2_unchanged": "Манжета 2",
}
ANGLES = {"front_left": 180, "front_right": 180, "sleeve1": 180, "pocket_unchanged": 90}
MARGIN = 42
GUTTER = 52
FLAT_WIDTH_LIMIT = 45
SLEEVES = ("sleeve1", "sleeve2")
LIMITS = {"lengthMm": int(BODY_LIMIT), "widthMm": FLAT_WIDTH_LIMIT, "sleeveMm": int(SLEEVE_LIMIT)}


def oriented(shape, name):
    return rotate(shape, ANGLES[name], origin=(0, 0)) if name in ANGLES else shape


def path_data(shape, offset_x, offset_y):
    return "M" + "L".join(f"{x + offset_x:.3f},{offset_y - y:.3f}" for x, y in shape.exterior.coords[:-1]) + "Z"


class Preview:
    def __init__(self, engine: Engine, allow_bicep: bool = False, allow_hem: bool = False):
        self.engine = engine
        self.allow_bicep = allow_bicep
        self.allow_hem = allow_hem
        self.limits = {**LIMITS}
        if allow_bicep: self.limits["bicepMm"] = BICEP_LIMIT
        if allow_hem: self.limits["hemMm"] = HEM_PROBE_LIMIT
        self.base = engine.generate(Parameters())
        self.slots = {}
        y = MARGIN
        all_width = 0
        for index, row in enumerate(ROWS):
            x = MARGIN
            row_height = 0
            for name in row:
                xmin, ymin, xmax, ymax = oriented(self.base.cut[name], name).bounds
                self.slots[name] = (x, y)
                width_guard = FLAT_WIDTH_LIMIT if name in (*BODY_PIECES, *SLEEVES, "waistband") else 0
                x += xmax - xmin + GUTTER + width_guard
                row_height = max(row_height, ymax - ymin)
            width = x - GUTTER + MARGIN
            start_y = y - MARGIN
            y += row_height + MARGIN * 2 + (BODY_LIMIT if index == 0 else SLEEVE_LIMIT if index == 1 else 0)
            all_width = max(all_width, width)
            if index == 0:
                self.body_view = (0, 0, round(width), round(y - MARGIN))
            if index == 1:
                self.sleeve_view = (0, round(start_y), round(self.slots["pocket_unchanged"][0]), round(y - MARGIN - start_y))
        self.all_view = (0, 0, round(all_width), round(y - MARGIN))

    @lru_cache(maxsize=32)
    def bicep_case(self, length: int, width: int, sleeve: int, bicep: int):
        if not self.allow_bicep:
            raise ValueError("The engineering bicep axis is disabled.")
        base, _ = self.pattern(length, width, sleeve)
        changed, records = experimental_bicep(base, bicep)
        if any(not edge.get("within_diagnostic_tolerance", True) for edge in build_seam_graph(self.engine.source, changed)["edges"]):
            raise SeamDiagnosticError("One of the geometric seam pairs exceeds the diagnostic tolerance.")
        exported = ezdxf.read(StringIO(encode(changed)))
        validate(exported, changed.section_mm)
        for record in records:
            name = record["piece"]
            [archived] = exported.modelspace().query(f'LWPOLYLINE[layer=="{name}_seam"]')
            shape = Polygon(list(archived.get_points("xy")))
            station = record["station_cad_y_mm"] - changed.cut[name].bounds[1]
            record["dxf_width_mm"] = section(shape,station).length
            if abs(record["dxf_width_mm"] - record["target_width_mm"]) > .001:
                raise ValueError(f"{name}: DXF bicep width differs from the accepted trial.")
        return changed, records

    @lru_cache(maxsize=24)
    def hem_case(self,length:int,width:int,sleeve:int,bicep:int,hem:int):
        if not self.allow_hem:
            raise ValueError("The engineering hem axis is disabled.")
        base,_=self.pattern(length,width,sleeve,bicep)
        changed,metrics=experimental_hem(base,hem)
        if any(not edge.get("within_diagnostic_tolerance",True) for edge in build_seam_graph(self.engine.source,changed)["edges"]):
            raise SeamDiagnosticError("A geometric seam pair exceeds the diagnostic tolerance.")
        doc=ezdxf.read(StringIO(encode(changed)))
        validate(doc,base.section_mm)
        before,_=reopened_hem(base,ezdxf.read(StringIO(encode(base))))
        checked,junction=reopened_hem(changed,doc)
        if abs(checked-before-hem)>QA_MM:
            raise ValueError("The reopened DXF does not reproduce the requested hem width.")
        [belt]=doc.modelspace().query('LWPOLYLINE[layer=="waistband_seam"]')
        xs=[x for x,_ in belt.get_points("xy")]
        if abs((max(xs)-min(xs))-metrics["waistband_sewing_span_mm"])>.001:
            raise ValueError("The reopened waistband span differs from the accepted digital value.")
        return changed,{**metrics,"dxf_hem_mm":checked,"dxf_hem_change_mm":checked-before,"dxf_junction_distance_mm":junction}

    @lru_cache(maxsize=48)
    def pattern(self, length: int, width: int = 0, sleeve: int = 0, bicep: int = 0, hem: int = 0):
        # Width in the editor is half the sewn control section of the garment.
        parameters = self.engine.resolve(self.base.section_mm + 2 * width, length, sleeve) if width else Parameters(
            body_delta_mm=length, sleeve_delta_mm=sleeve,
        )
        pattern = self.engine.generate(parameters) if (length or width or sleeve) else self.base
        digest = sha256(f"{REVISION}:{length}:{width}:{sleeve}".encode("ascii"))
        if bicep:
            pattern, _ = self.bicep_case(length, width, sleeve, bicep)
            digest.update(f":qa-bicep-v1:{bicep}".encode("ascii"))
        if hem:
            pattern,_=self.hem_case(length,width,sleeve,bicep,hem)
            digest.update(f":qa-hem-v1:{hem}".encode("ascii"))
        for contours in (pattern.cut, pattern.seam):
            for name, contour in sorted(contours.items()):
                digest.update(name.encode("ascii"))
                digest.update(contour.wkb)
        return pattern, digest.hexdigest()

    def sleeve_projection(self, pattern, bicep_records):
        records = {record["piece"]: record["warp"] for record in bicep_records}
        projected = {}
        for index, (_, cap_id, _, cuff_id) in enumerate(SLEEVE_PATHS):
            name = f"sleeve{index + 1}"
            fit = pattern.sleeve_fits[name]
            cap = self.engine.source.paths[cap_id].points
            cuff = self.engine.source.paths[cuff_id].points
            direction = 1 if cuff[:, 1].mean() > cap[:, 1].mean() else -1
            x_direction = -direction
            xmin, ymin, xmax, ymax = self.engine.sleeves[index].bounds
            x0 = min(x_direction * xmin, x_direction * xmax)
            y0 = min(direction * ymin, direction * ymax)
            underarm = float(direction * (cap[0, 1] + cap[-1, 1]) / 2)
            apex = float(min(direction * cap[:, 1]))
            low, high = fit.adjusted_y_bounds
            length_origin = min(direction * low, direction * high) - y0
            span = high - low
            projected[name] = {
                "capUnderarmMm": underarm - y0,
                "capDepthMm": underarm - apex,
                "capHeightFactor": fit.cap_height_factor,
                "capShiftMm": x_direction * fit.cap_shift_mm,
                "lengthStartMm": length_origin + .55 * span,
                "lengthEndMm": length_origin + .85 * span,
            }
            if name in records:
                warp = records[name]
                projected[name]["bicep"] = {
                    "centerMm": x_direction * warp["center_x"] - x0,
                    "startMm": warp["start"] - y0,
                    "stationMm": warp["station"] - y0,
                    "endMm": warp["end"] - y0,
                    "factor": warp["factor"],
                }
        return projected

    def payload(self, pattern, calculation_id, bicep: int = 0, hem: int = 0):
        length = int(pattern.parameters.body_delta_mm)
        width = round((pattern.section_mm - self.base.section_mm) / 2)
        sleeve = int(pattern.parameters.sleeve_delta_mm)
        bicep_records = self.bicep_case(length, width, sleeve, bicep)[1] if bicep else []
        pieces = []
        for name, (x, y) in self.slots.items():
            cut = oriented(pattern.cut[name], name)
            xmin, _, xmax, ymax = cut.bounds
            seam = pattern.seam.get(name)
            base_cut = None
            if not pattern.cut[name].equals_exact(self.base.cut[name], .0001):
                reference = oriented(self.base.cut[name], name)
                base_cut = path_data(reference, x - reference.bounds[0], y + reference.bounds[3])
            pieces.append({
                "id": name,
                "label": LABELS[name],
                "body": name in BODY_PIECES,
                "sleeve": name in SLEEVES,
                "cut": path_data(cut, x - xmin, y + ymax),
                "seam": path_data(oriented(seam, name), x - xmin, y + ymax) if seam is not None else None,
                "baseCut": base_cut,
                "labelX": round(x + (xmax - xmin) / 2, 3),
                "labelY": y - 13,
            })
        return {
            "revision": REVISION,
            "calculationId": calculation_id,
            "bodyDeltaMm": pattern.parameters.body_delta_mm,
            "dimensions": {
                "lengthMm": length,
                "widthMm": width,
                "sleeveMm": sleeve,
                **({"bicepMm": bicep} if bicep else {}),
                **({"hemMm": hem} if hem else {}),
            },
            "limits": self.limits,
            "release": False,
            "sleeveProjection": self.sleeve_projection(pattern, bicep_records),
            **({"bicepAudit": {"mode": "qa-2d-only", "stationMm": BICEP_STATION_MM,
                "sleeves": [{key:value for key,value in record.items() if key != "warp"} for record in bicep_records]}} if bicep else {}),
            **({"hemAudit": self.hem_case(length, width, sleeve, bicep, hem)[1]} if hem else {}),
            "bodyView": self.body_view,
            "sleeveView": self.sleeve_view,
            "allView": self.all_view,
            "pieces": pieces,
        }


class RequestHandler(BaseHTTPRequestHandler):
    # A local user input sample sends several read-only previews in quick succession.
    def log_request(self, code="-", size="-"):
        if str(code).startswith("5"):
            super().log_request(code, size)

    def reply(self, http_status, content, mime_type, filename=None):
        try:
            self.send_response(http_status)
            self.send_header("Content-Type", mime_type)
            self.send_header("Content-Length", str(len(content)))
            self.send_header("Cache-Control", "no-store")
            if filename:
                self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
            self.end_headers()
            self.wfile.write(content)
        except ConnectionError:
            # The browser can cancel an obsolete slider request while we are calculating.
            return

    def reply_json(self, http_status, data):
        self.reply(http_status, json.dumps(data, ensure_ascii=False, allow_nan=False).encode(), "application/json; charset=utf-8")

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path != "/pattern":
            self.reply_json(404, {"error": "Маршрут не найден."})
            return
        preview = self.server.preview
        try:
            args = parse_qs(url.query, strict_parsing=True, keep_blank_values=True, max_num_fields=len(preview.limits)+2)
            if set(args) - {*preview.limits, "format", "calculationId"} or any(len(values) != 1 for values in args.values()):
                raise ValueError
            dimensions = {}
            for name, limit in preview.limits.items():
                value = args.get(name, ["0"])[0]
                if not re.fullmatch(r"-?\d{1,2}", value, flags=re.ASCII) or abs(int(value)) > limit:
                    raise ValueError
                dimensions[name] = int(value)
            format_name = args.get("format", ["json"])[0]
            if format_name not in ("json", "dxf"):
                raise ValueError
        except ValueError:
            self.reply_json(400, {"error": "Допустимые изменения: корпус ±5 см, ширина ±4,5 см, рукав ±4 см."})
            return

        length=dimensions["lengthMm"]
        width=dimensions["widthMm"]
        sleeve=dimensions["sleeveMm"]
        bicep=dimensions.get("bicepMm",0)
        hem=dimensions.get("hemMm",0)
        try:
            pattern, calculation_id = preview.pattern(length,width,sleeve,bicep,hem)
            if format_name == "json":
                self.reply_json(200, preview.payload(pattern, calculation_id, bicep, hem))
                return
            if args.get("calculationId") != [calculation_id]:
                self.reply_json(409, {"error": "Расчёт обновился. Обновите лекала перед скачиванием."})
                return
            content = encode(pattern)
            validate(ezdxf.read(StringIO(content)), pattern.section_mm)
        except SeamDiagnosticError as error:
            self.log_error("K52: %s", error)
            self.reply_json(422, {"issue": {"code": "seam"}})
            return
        except ValueError as error:
            self.log_error("K52: %s", error)
            self.reply_json(422, {"error": "Для этого значения не удалось проверить лекала."})
            return
        suffix = f"-width{width:+d}mm-sleeve{sleeve:+d}mm" if width or sleeve else ""
        bicep_suffix = f"-bicep{bicep:+d}mm" if bicep else ""
        hem_suffix=f"-hem{hem:+d}mm" if hem else ""
        self.reply(200, content.encode(), "application/dxf", f"K52-TEST-length{length:+d}mm{suffix}{bicep_suffix}{hem_suffix}.dxf")


def main():
    parser = argparse.ArgumentParser(description="Serve experimental K52 pattern geometry on loopback.")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), RequestHandler) as server:
        server.preview = Preview(Engine(Source.load()), allow_bicep=os.environ.get("K52_QA_BICEP") == "1",
                                 allow_hem=os.environ.get("K52_QA_HEM") == "1")
        print(f"K52 preview listening at http://127.0.0.1:{server.server_port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
