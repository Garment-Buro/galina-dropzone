from pathlib import Path
import ezdxf,json,re
from shapely.geometry import Polygon,LineString
from itertools import combinations
R=Path(__file__).parent; B=R.parent/'k52_028_029'
def read(f):return {e.dxf.layer:Polygon(list(e.get_points('xy'))) for e in ezdxf.readfile(f).modelspace()}
rows=[]
for f in sorted(B.glob('*.dxf')):
 w,l,s=map(int,re.findall(r'[WLS]([+-]\d+)',f.stem)); g=read(f); doc=ezdxf.readfile(f)
 for e in doc.modelspace():
  n=e.dxf.layer
  if n in ['sleeve1_cut','sleeve2_cut']:
   p=g[n.replace('_cut','_seam')].buffer(8,join_style=2);assert p.is_valid and not p.interiors;e.set_points(list(p.exterior.coords)[:-1],format='xy');e.closed=True
 dest=R/f.name;doc.saveas(dest); a=read(dest);cuts=[p for n,p in a.items() if n.endswith('_cut')];assert all(p.is_valid for p in a.values()); overlap=sum(p.intersection(q).area>1e-8 for p,q in combinations(cuts,2))
 b=read(B/f'W{w:+d}_L+0_S+0.dxf'); widths=[]
 for n in ['front_left','front_right','back']:
  p=a[n+'_seam'];q=b[n+'_seam'];x,y,X,Y=p.bounds;_,by,_,bY=q.bounds; sign=-1 if n=='back' else 1
  # fixed distance from upper bounding extremum, not anatomical landmark
  h=(y if sign==1 else Y)+sign*300
  widths.append(p.intersection(LineString([(x-1,h),(X+1,h)])).length)
 for n in ['sleeve1','sleeve2']:
  p=a[n+'_seam'];c=a[n+'_cut'];assert p.equals(g[n+'_seam']);rows.append(dict(file=f.name,sleeve=n,min_allowance=p.boundary.distance(c.boundary),offset_error=c.boundary.hausdorff_distance(p.buffer(8,join_style=2).boundary),overlaps=overlap,fixed_section=sum(widths),w=w,l=l,s=s,release=False))
(R/'report.json').write_text(json.dumps(rows,indent=2));print(len(rows),min(r['min_allowance'] for r in rows),max(r['offset_error'] for r in rows),max(r['overlaps'] for r in rows));print([(r['w'],r['l'],r['fixed_section']) for r in rows if r['s']==0 and r['sleeve']=='sleeve1'])
