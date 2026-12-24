"""QA-only independent width at the K52 hem; not production-authorized geometry."""
from dataclasses import replace
from itertools import product
import math

import numpy as np
from shapely import affinity
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import nearest_points

from .model import ALLOWANCE, CONTROL_DROP, ZIP_CENTER, sound

HEM_PROBE_LIMIT=20
ZIP_POCKET_PATHS=(180,182,184,191,193,195,196,197)
FRONT_SIDES=(177,189)
BACK_SIDES=(255,259)
# Evaluating only the inherited nominal ease. Not a new recommendation for stretch or production.
INHERITED_BELT_RATIO=.75
QA_MM=.05

def span(points):
    return abs(float(points[-1,0]-points[0,0]))

def hem_half(section_lines):
    return .5 * (span(section_lines[178])+span(section_lines[258]))

def length(points):
    return LineString(points).length

def densify(points, step=4):
    result=[]
    for a,b in zip(points[:-1],points[1:]):
        n=max(1,math.ceil(float(np.linalg.norm(b-a))/step))
        result.extend(a+(b-a)*t/n for t in range(n))
    result.append(points[-1])
    return np.asarray(result)

def experimental_hem(base, delta):
    if not math.isfinite(delta) or abs(delta)>HEM_PROBE_LIMIT:
        raise ValueError("Hem width QA probe must be finite and within ±20 mm.")
    front,back=(base.lines[k] for k in (178,258))
    for edge in (front,back):
        if abs(edge[0,1]-edge[-1,1])>.03:
            raise ValueError("The two source hem endpoints do not agree on the transverse station.")
    # Verify the named source hem is the edge joining the two actual source side-seam ends.
    for edge,sides in ((front,FRONT_SIDES),(back,BACK_SIDES)):
        actual=sorted([edge[0],edge[-1]],key=lambda point:point[0])
        candidates=[(a,b) for a,b in product((base.lines[sides[0]][0],base.lines[sides[0]][-1]),
                                            (base.lines[sides[1]][0],base.lines[sides[1]][-1]))]
        fit=min(max(np.linalg.norm(a-b) for a,b in zip(actual,sorted(pair,key=lambda point:point[0]))) for pair in candidates)
        if fit>QA_MM: raise ValueError("Hem endpoints are not traceably paired to the side seams.")
    front_chest=max(base.anchors[name][1] for name in ("front_left","front_right"))+CONTROL_DROP
    back_chest=sum(base.anchors[name][1] for name in ("back_left","back_right"))/2-CONTROL_DROP
    # Keep the entire identified zipper/pocket guard band fixed, including one nominal seam allowance.
    guard=max(np.max(np.abs(base.lines[i][:,0]-ZIP_CENTER)) for i in ZIP_POCKET_PATHS)+ALLOWANCE
    def transform_factory(edge,cx,chest_y,guard_x):
        left,right=sorted([edge[0,0],edge[-1,0]])
        y=(edge[0,1]+edge[-1,1])/2
        span_to_hem=abs(y-chest_y)
        half=(cx-left,right-cx)
        if min(half)<=guard_x+20 or span_to_hem<100: raise ValueError("Not enough lower-body room outside the source pocket/zipper guard.")
        def warp(points,subdivide=True):
            pts=densify(np.asarray(points)) if subdivide else np.array(points,dtype=float,copy=True)
            side=pts[:,0]-cx
            ratio=(pts[:,1]-chest_y)/(y-chest_y)
            t=np.clip((ratio-.20)/.80,0,1)
            h=np.where(side<0,half[0],half[1])
            v=np.clip((np.abs(side)-guard_x)/(h-guard_x),0,1)
            pts[:,0]+=np.sign(side)*delta/2*(t*t*(3-2*t))*(v*v*(3-2*v))
            return pts
        return warp
    front_warp=transform_factory(front,ZIP_CENTER,front_chest,guard)
    back_cx=(back[0,0]+back[-1,0])/2
    back_warp=transform_factory(back,back_cx,back_chest,guard)
    seams=dict(base.seam)
    cuts=dict(base.cut)
    lines=dict(base.lines)
    for name in ("front_left","front_right","back"):
        warp=back_warp if name=="back" else front_warp
        seams[name]=sound(Polygon(warp(base.seam[name].exterior.coords)),name)
    # Do not change any reference path not in the lower-body construction.
    for i in (*FRONT_SIDES,178): lines[i]=front_warp(base.lines[i])
    for i in (*BACK_SIDES,258): lines[i]=back_warp(base.lines[i])
    # Independently check the full zipper & pocket source marks, not only the zero-width centerline.
    max_marks=max(float(np.max(np.linalg.norm(front_warp(base.lines[i],False)-base.lines[i],axis=1))) for i in ZIP_POCKET_PATHS)
    if max_marks>.0001: raise ValueError("The digital hem move displaced the protected marks.")
    # Check that the modeled central zipper geometry stays unchanged (including the zipper dip).
    clip=box(ZIP_CENTER-20, -1e5, ZIP_CENTER+20, 1e5)
    zip_invariant=max(base.seam[name].boundary.intersection(clip).hausdorff_distance(seams[name].boundary.intersection(clip))
                      for name in ("front_left","front_right"))
    if zip_invariant>.0001: raise ValueError("The center/zipper opening geometry changed.")
    # Use the inherited geometric ease coefficient without making a claim about stretch recovery.
    attached=length(lines[178])+length(lines[258])
    belt_length=INHERITED_BELT_RATIO*attached
    bx,by,BX,BY=base.seam["waistband"].bounds
    seams["waistband"]=sound(affinity.scale(base.seam["waistband"],xfact=belt_length/(BX-bx),yfact=1),"waistband")
    for name in ("front_left","front_right","back","waistband"):
        cuts[name]=sound(seams[name].buffer(ALLOWANCE,join_style="mitre"), name)
    changed=replace(base,seam=seams,cut=cuts,lines=lines,belt_length_mm=belt_length)
    if abs(changed.section_mm-base.section_mm)>.001:
        raise ValueError("The independent chest station moved.")
    if abs(hem_half(lines)-hem_half(base.lines)-delta)>.001:
        raise ValueError("The flat hem endpoint measurement did not reach its target.")
    side_res={f"{a}:{b}":length(lines[a])-length(lines[b]) for a,b in ((177,255),(189,259))}
    if max(map(abs,side_res.values()))>1.0: raise ValueError("Paired sides go outside the inherited 1 mm CAD diagnostic tolerance.")
    # Hold the paired side-seam residual to the preceding model's value, not just ±1mm.
    side_change={f"{a}:{b}":(length(lines[a])-length(lines[b]))-(length(base.lines[a])-length(base.lines[b]))
                 for a,b in ((177,255),(189,259))}
    if max(map(abs,side_change.values()))>QA_MM:
        raise ValueError("The lower warp disturbed the existing paired side-seam residual.")
    return changed,{"mode":"qa-only","half_width_mm":hem_half(lines),"target_mm":hem_half(base.lines)+delta,
        "chest_control_drift_mm":changed.section_mm-base.section_mm,"protected_marks_drift_mm":max_marks,"zip_guard_drift_mm":zip_invariant,
        "pocket_zip_protection_mm":guard,"sewn_hem_arc_mm":attached,"waistband_sewing_span_mm":belt_length,"inherited_belt_ratio":INHERITED_BELT_RATIO,
        "side_pair_residuals_mm":side_res,"side_residual_change_mm":side_change}

def reopened_hem(pattern, doc):
    cuts,seams,_=pattern.packed()
    source=pattern.lines
    pairs=(("front_right",source[178][0]),("front_left",source[178][-1]),
           ("back",source[258][0]),("back",source[258][-1]))
    coords,residuals=[],[]
    for name,point in pairs:
        origin=np.asarray(cuts[name].bounds[:2])-np.asarray(pattern.cut[name].bounds[:2])
        [entity]=doc.modelspace().query(f'LWPOLYLINE[layer=="{name}_seam"]')
        contour=Polygon(list(entity.get_points('xy'))).boundary
        expected=Point(np.asarray(point)+origin)
        measured=nearest_points(expected,contour)[1]
        residuals.append(measured.distance(expected))
        coords.append(measured.x-origin[0])
    if max(residuals)>QA_MM:
        raise ValueError("Archived DXF side/hem junction deviates from its source landmark.")
    return .5*(abs(coords[0]-coords[1])+abs(coords[2]-coords[3])),max(residuals)
