"""Build the two side-seam maps from the shared edges of the K52 fitting."""

import json
import struct
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1] / "public" / "gb-constructor" / "k52-preview"
model = json.loads((ROOT / "fit-material.json").read_text(encoding="utf-8"))
buffer = (ROOT / "fit-material.bin").read_bytes()
vertices = model["vertices"]
positions = tuple(struct.iter_unpack("<3f", buffer[:vertices * 12]))
coordinates = tuple(struct.iter_unpack("<3f", (ROOT / "panel-uv.bin").read_bytes()))


def boundary(indices):
    edges = defaultdict(list)
    for a, b, c in zip(indices[::3], indices[1::3], indices[2::3]):
        for i, j, inside in ((a, b, c), (b, c, a), (c, a, b)):
            edges[tuple(sorted((i, j)))].append(inside)
    results = {}
    for (i, j), points in edges.items():
        if len(points) != 1:
            continue
        # A sewn edge has the same positions, even though its UVs are separate.
        pair = [tuple(round(p * 100000) for p in positions[index]) for index in (i, j)]
        if pair[1] < pair[0]:
            pair.reverse()
            i, j = j, i
        results[tuple(pair)] = i, j, points[0]
    return results


def side_chain(back, front):
    remaining = set(back.keys() & front.keys())
    connections = defaultdict(set)
    for a, b in remaining:
        connections[a].add((a, b))
        connections[b].add((a, b))
    chains = []
    while remaining:
        pending = [remaining.pop()]
        chain = []
        while pending:
            edge = pending.pop()
            chain.append(edge)
            for point in edge:
                for neighbor in connections[point] & remaining:
                    remaining.remove(neighbor)
                    pending.append(neighbor)
        chains.append(sorted(chain))

    def span(chain):
        y = [coordinates[index][1] for edge in chain for index in back[edge][:2]]
        return max(y) - min(y)

    chain = max(chains, key=span)
    if span(chain) < 280:
        raise ValueError("A continuous side seam was not found.")
    return chain


def mapping(target, source, chain):
    pairs = {}
    signs = []
    for edge in chain:
        a, b, inner = target[edge]
        c, d, outer = source[edge]
        pairs[a], pairs[b] = c, d

        def direction(i, j, p):
            x1, y1, _ = coordinates[i]
            x2, y2, _ = coordinates[j]
            x, y, _ = coordinates[p]
            # Compare the triangle's third point with the seam at that height.
            return (x - x1) * (y2 - y1) - (y - y1) * (x2 - x1), y2 - y1

        tc, ty = direction(a, b, inner)
        sc, sy = direction(c, d, outer)
        signs.append(1 if tc * ty * sc * sy < 0 else -1)
    points = sorted([
        [*coordinates[a][:2], *coordinates[b][:2]] for a, b in pairs.items()
    ], key=lambda point: point[1])
    # Omit the folded corner where the hem meets the side seam.
    bottom = max(point[1] for point in points)
    source_bottom = max(point[3] for point in points)
    points = [p for p in points if p[1] < bottom - 4 and p[3] < source_bottom - 4]
    if any(b[1] - a[1] < 0.001 or b[3] - a[3] < 0.001 for a, b in zip(points, points[1:])):
        raise ValueError("Side seam must have a unique correspondence at every height.")
    return {
        "target": int(coordinates[next(iter(pairs))][2]),
        "source": int(coordinates[next(iter(pairs.values()))][2]),
        "sign": 1 if sum(signs) > 0 else -1,
        "points": [[round(value, 4) for value in point] for point in points],
    }


panels = {}
offset = vertices * 24
for name, _, count, _ in model["groups"]:
    if name in ("Back", "Front_R", "Front_L"):
        panels[name] = boundary(struct.unpack_from(f"<{count}H", buffer, offset))
    offset += count * 2

maps = []
back = panels["Back"]
for front in (panels["Front_R"], panels["Front_L"]):
    chain = side_chain(back, front)
    maps.extend((mapping(back, front, chain), mapping(front, back, chain)))

(ROOT / "side-seams.json").write_text(json.dumps(maps, separators=(",", ":")), encoding="utf-8")
print("Matched side-seam point counts:", [len(item["points"]) for item in maps])
