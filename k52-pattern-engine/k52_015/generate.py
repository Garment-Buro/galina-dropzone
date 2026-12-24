import sys,json,ezdxf,numpy as np
from pathlib import Path
from shapely.geometry import Polygon,LineString
from shapely.ops import transform
out=Path(__file__).parent
pieces={e.dxf.layer[:-6]:Polygon(list(e.get_points('xy'))) for e in ezdxf.readfile(sys.argv[1]).modelspace() if e.dxf.layer.endswith('_clean')}
rows=[]
for delta in (-50,0,50):
 d=ezdxf.new();d.units=4;m=d.modelspace()
 for n,p in pieces.items():
  if n not in ('front','back'):
   m.add_lwpolyline(list(p.exterior.coords)[:-1],close=True,dxfattribs={'layer':n+'_unchanged'});continue
  s=p.buffer(-8,join_style=2);assert s.geom_type=='Polygon' and s.is_valid
  sign=1 if n=='front' else -1; a=np.array(s.exterior.coords);lo,hi=min(sign*a[:,1]),max(sign*a[:,1]);start=lo+.6*(hi-lo);end=lo+.85*(hi-lo)
  # insert transition crossings so piecewise affine mapping is exact on straight segments
  pts=[]
  for u,v in zip(a[:-1],a[1:]):
   pts.append(u);ts=sorted((z-sign*u[1])/(sign*(v[1]-u[1])) for z in (start,end) if min(sign*u[1],sign*v[1])<z<max(sign*u[1],sign*v[1]));pts.extend(u+t*(v-u) for t in ts)
  b=np.array(pts);b[:,1]+=sign*delta*np.clip((sign*b[:,1]-start)/(end-start),0,1)
  seam=Polygon(b);cut=seam.buffer(8,join_style=2);assert seam.is_valid and cut.is_valid
  for label,g in [('seam',seam),('cut',cut)]:m.add_lwpolyline(list(g.exterior.coords)[:-1],close=True,dxfattribs={'layer':n+'_'+label})
  rows.append(dict(delta=delta,piece=n,baseline_roundtrip_hausdorff_mm=p.boundary.hausdorff_distance(s.buffer(8,join_style=2).boundary),seam_height_change_mm=(seam.bounds[3]-seam.bounds[1])-(s.bounds[3]-s.bounds[1]),cut_height_change_mm=(cut.bounds[3]-cut.bounds[1])-(p.bounds[3]-p.bounds[1]),minimum_boundary_distance_mm=seam.boundary.distance(cut.boundary)))
 path=out/f'K52_{delta:+d}.dxf';d.saveas(path);es=list(ezdxf.readfile(path).modelspace());assert len(es)==12 and all(e.closed and Polygon(list(e.get_points('xy'))).is_valid for e in es)
(out/'results.json').write_text(json.dumps(rows,indent=2));print(json.dumps(rows,indent=2))
