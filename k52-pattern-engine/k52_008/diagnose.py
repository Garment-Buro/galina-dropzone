import sys,json,ezdxf
from pathlib import Path
from shapely.geometry import Polygon,LineString
from shapely.ops import unary_union,polygonize
from shapely.validation import explain_validity
src=Path(sys.argv[1]); out=Path(__file__).parent
old=ezdxf.readfile(src); doc=ezdxf.new();doc.units=old.units;m=doc.modelspace();rows=[]
def lines(g):
 if g.geom_type=='LineString': yield g
 elif hasattr(g,'geoms'):
  for x in g.geoms: yield from lines(x)
for e in old.modelspace():
 n=e.dxf.layer;a=[tuple(x) for x in e.get_points('xy')]; l=LineString(a+[a[0]]); raw=Polygon(a);u=unary_union(l); ps=list(polygonize(u));assert len(ps)==1; p=ps[0];assert p.is_valid and not p.interiors
 residual=u.difference(p.boundary)
 for suffix in ['raw','clean','residual']:doc.layers.new(n+'_'+suffix)
 m.add_lwpolyline(a,close=True,dxfattribs={'layer':n+'_raw'});m.add_lwpolyline(list(p.exterior.coords)[:-1],close=True,dxfattribs={'layer':n+'_clean'})
 for r in lines(residual):m.add_lwpolyline(list(r.coords),dxfattribs={'layer':n+'_residual'})
 rows.append(dict(piece=n,original_issue=explain_validity(raw),valid=p.is_valid,area_delta_mm2=p.area-raw.area,perimeter_removed_mm=l.length-p.length,max_deviation_mm=l.hausdorff_distance(p.boundary),residual_length_mm=residual.length))
doc.saveas(out/'diagnostic.dxf'); reread=ezdxf.readfile(out/'diagnostic.dxf');assert sum(e.dxf.layer.endswith('_clean') and Polygon(list(e.get_points('xy'))).is_valid for e in reread.modelspace())==10
(out/'results.json').write_text(json.dumps(rows,indent=2));print(json.dumps(rows,indent=2))
