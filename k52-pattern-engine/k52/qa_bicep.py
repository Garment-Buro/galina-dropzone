from dataclasses import replace

import numpy as np
from shapely.geometry import LineString, Point, Polygon

from .model import ALLOWANCE, SLEEVE_PATHS, insert_breaks, sound

BICEP_LIMIT = 20
BICEP_STATION_MM = 50

def section(poly, y):
    lo, _, hi, _ = poly.bounds
    crossing = poly.intersection(LineString([(lo - 5, y), (hi + 5, y)]))
    if crossing.geom_type != "LineString" or crossing.length <= 1:
        raise ValueError("The engineering bicep station does not cut one sleeve span.")
    return crossing

def experimental_bicep(base,delta):
    if not np.isfinite(delta) or abs(delta)>BICEP_LIMIT: raise ValueError('Offline probe only: finite target within +/-20 mm.')
    seams, cuts, lines=(dict(base.seam),dict(base.cut),dict(base.lines))
    records=[]
    for i,(side_a,cap,side_b,cuff) in enumerate(SLEEVE_PATHS,1):
        key=f'sleeve{i}'
        s=base.seam[key]
        cap_points=base.lines[cap]
        cuff_points=base.lines[cuff]
        direction=1 if cuff_points[:,1].mean()>cap_points[:,1].mean() else -1
        start=max(direction*cap_points[0,1],direction*cap_points[-1,1],max(direction*cap_points[:,1]))
        end=float(np.min(direction*cuff_points[:,1]))
        station=float(start+BICEP_STATION_MM)
        if not start<station<end: raise ValueError('Sample cannot use the chosen bicep station.')
        sample=section(s,direction*station)
        width=sample.length
        center=sample.centroid.x
        multiplier=delta/width
        checkpoints=np.unique(np.r_[np.linspace(start,station,6),np.linspace(station,end,18)])*direction
        def warp(points):
            values=insert_breaks(np.asarray(points),list(checkpoints))
            height=direction*values[:,1]
            t=np.clip(np.minimum((height-start)/(station-start),(end-height)/(end-station)),0,1)
            w=t*t*(3-2*t)
            values[:,0]+=(values[:,0]-center)*w*multiplier
            return values
        seams[key]=sound(Polygon(warp(s.exterior.coords)),key)
        cuts[key]=sound(seams[key].buffer(ALLOWANCE,join_style='mitre'),key)
        for side in [side_a,side_b]:
            lines[side]=warp(base.lines[side])
        # Do not let unchanged reference paths mask unintended boundary movement:
        # the source cap/cuff trace must keep the same residual relative to the generated seam.
        unchanged=[]
        for path in (cap,cuff):
            unchanged.append(max(abs(seams[key].boundary.distance(Point(*p)) -
                s.boundary.distance(Point(*p))) for p in base.lines[path]))
        actual=section(seams[key],direction*station).length
        records.append({'piece':key,'station_mm_from_cap_underarm':BICEP_STATION_MM,'baseline_width_mm':width,
            'station_cad_y_mm':direction*station,'target_width_mm':width+delta,'actual_width_mm':actual,'target_residual_mm':actual-width-delta,
            'max_cap_cuff_boundary_distance_change_mm':max(unchanged),
            'underarm_length_difference_mm':abs(LineString(lines[side_a]).length-LineString(lines[side_b]).length),
            'warp':{'center_x':center,'start':float(start),'station':station,'end':end,'factor':multiplier}})
    return replace(base,seam=seams,cut=cuts,lines=lines),records
