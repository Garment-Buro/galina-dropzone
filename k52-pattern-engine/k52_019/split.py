import ezdxf,json
from pathlib import Path
from shapely.geometry import Polygon,LineString
from shapely.ops import split
from shapely.affinity import scale,translate
root=Path(__file__).resolve().parent; rows=[]
for d in [-50,0,50]:
 src=ezdxf.readfile(root.parent/'k52_015'/f'K52_{d:+d}.dxf'); doc=ezdxf.new();doc.units=4;m=doc.modelspace(); polys={e.dxf.layer:Polygon(list(e.get_points('xy'))) for e in src.modelspace()}; x=390.2710103352864
 p=polys['front_seam']; line=LineString([(x,-100),(x,1000)]); halves=sorted(split(p,line).geoms,key=lambda g:g.centroid.x);assert len(halves)==2
 def add(n,g):m.add_lwpolyline(list(g.exterior.coords)[:-1],close=True,dxfattribs={'layer':n})
 for i,h in enumerate(halves):
  # separate for inspection, not marker layout
  h=translate(h,xoff=(-30 if i==0 else 30));add(f'front_{i}_seam',h);add(f'front_{i}_cut',h.buffer(8,join_style=2))
 w=polys['waistband_unchanged']; ws=w.buffer(-8,join_style=2);add('waistband_seam_hypothesis',ws);add('waistband_cut',w)
 for n,g in polys.items():
  if not n.startswith('front_') and n!='waistband_unchanged':add(n,g)
 dest=root/f'K52_{d:+d}.dxf';doc.saveas(dest); ents=list(ezdxf.readfile(dest).modelspace());assert all(e.closed and Polygon(list(e.get_points('xy'))).is_valid for e in ents)
 rows.append(dict(delta=d,entities=len(ents),split_area_error=abs(sum(h.area for h in halves)-p.area),center_seam_length=p.intersection(line).length,mirror_hausdorff=halves[0].boundary.hausdorff_distance(scale(halves[1],xfact=-1,yfact=1,origin=(x,0)).boundary),waistband_seam_bounds=ws.bounds,waistband_cut_unchanged=True))
(root/'report.json').write_text(json.dumps(rows,indent=2));print(rows)
