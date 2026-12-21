import argparse
from dataclasses import asdict
import json
from pathlib import Path

from .audit import audit_handoff
from .dxf import validated_export
from .model import Engine, Parameters
from .qa import run_matrix
from .seams import build_seam_graph
from .source import Source


def write_report(path: Path, data: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description="K52. Engineering evaluation; production release is closed.")
    commands = parser.add_subparsers(dest="command", required=True)
    audit = commands.add_parser("audit", help="Audit the unchanged handoff through iteration 033.")
    audit.add_argument("--out", type=Path, default=Path("out/034-035-audit.json"))
    matrix = commands.add_parser("matrix", help="Run the full 343-case DXF round-trip matrix.")
    matrix.add_argument("--out", type=Path, default=Path("out/034-035-matrix.json"))
    generate = commands.add_parser("generate", help="Generate an experimental DXF and a seam graph.")
    width = generate.add_mutually_exclusive_group()
    width.add_argument("--section-mm", type=float)
    width.add_argument("--width-delta-mm", type=float, default=0.0)
    generate.add_argument("--body-delta-mm", type=float, default=0.0)
    generate.add_argument("--sleeve-delta-mm", type=float, default=0.0)
    generate.add_argument("--out", type=Path, default=Path("out/K52-experimental.dxf"))
    args = parser.parse_args()
    try:
        if args.command == "audit":
            report = audit_handoff()
            write_report(args.out, report)
            print(f"Verified {report['verified_manifest_files']} sources and read {report['dxf_inventory']['files']} DXFs.")
            return
        engine = Engine(Source.load())
        if args.command == "matrix":
            report = run_matrix(engine)
            write_report(args.out, report)
            print(json.dumps({key: value for key, value in report.items() if key != "details"}, indent=2))
            return
        target = args.section_mm
        parameters = engine.resolve(target, args.body_delta_mm, args.sleeve_delta_mm) if target is not None else Parameters(
            args.width_delta_mm, args.body_delta_mm, args.sleeve_delta_mm,
        )
        pattern = engine.generate(parameters)
        if args.out.suffix.lower() != ".dxf":
            raise ValueError("Please use a .dxf destination.")
        args.out.parent.mkdir(parents=True, exist_ok=True)
        check = validated_export(pattern, args.out, target)
        write_report(args.out.with_suffix(".json"), {
            "parameters": asdict(parameters), "validation": asdict(check),
            "seam_graph": build_seam_graph(engine.source, pattern),
        })
        print(f"Exported {check.cuts} pieces, control section {check.control_section_mm:.3f} mm, release=false.")
    except ValueError as error:
        parser.exit(2, f"{error}\n")


if __name__ == "__main__":
    main()
