from pathlib import Path
import ezdxf,json,re
from shapely.geometry import Polygon,LineString,Point
from shapely.affinity import translate
from itertools import combinations
R=Path(__file__).parent; B=R.parent/'k52_028_029'
def read(f): return {e.dxf.layer:Polygon(list(e.get_points('xy'))) for e in ezdxf.readfile(f).modelspace()}
def width(g,t):
 x,y,X,Y=g.bounds; h=y+t*(Y-y); return g.intersection(LineString([(x-1,h),(X+1,h)])).length
rows=[]; cal=[]
for f in sorted(B.glob('*.dxf')):
 w,l,s=map(int,re.findall(r'[WLS]([+-]\d+)',f.stem)); g=read(f); b=read(B/f'W{w:+d}_L{l:+d}_S+0.dxf'); cuts=[p for n,p in g.items() if n.endswith('_cut')]; overlaps=sum(a.intersection(c).area>1e-8 for a,c in combinations(cuts,2));
 for n in ['sleeve1','sleeve2']:
  p=g[n+'_seam']; q=b[n+'_seam']; c=g[n+'_cut']; x,y,X,Y=q.bounds; sign=1 if width(q,.95)<width(q,.05) else -1; end=Y if sign==1 else y; start=y if sign==1 else Y; capbox=Polygon([(x-1,start-sign),(X+1,start-sign),(X+1,start+sign*.4*(Y-y)),(x-1,start+sign*.4*(Y-y))]); cap=p.boundary.intersection(capbox).hausdorff_distance(q.boundary.intersection(capbox)); cuff=p.boundary.intersection(LineString([(x-1,end+sign*s),(X+1,end+sign*s)])).length; cuff0=q.boundary.intersection(LineString([(x-1,end),(X+1,end)])).length; rebuilt=p.buffer(8,join_style=2); rows.append(dict(file=f.name,sleeve=n,cap_zone_hausdorff=cap,cuff_extreme_length=cuff,cuff_delta=cuff-cuff0,perimeter_delta=p.length-q.length,cut_vs_rebuilt_hausdorff=c.boundary.hausdorff_distance(rebuilt.boundary),min_allowance=p.boundary.distance(c.boundary),overlaps=overlaps,release=False))
 if s==0:
  vals=[sum(width(g[n+'_seam'],t if n!='back' else 1-t) for n in ['front_left','front_right','back']) for t in [.5,.7,.95]];cal.append(dict(w=w,l=l,sections=vals))
# piecewise inverse for sampled level .7, independently by length; no extrapolation
for l in [-50,0,50]:
 a=sorted([r for r in cal if r['l']==l],key=lambda r:r['w']); base=a[1]['sections'][1]
 for r in a:r['delta70']=r['sections'][1]-base
(R/'audit.json').write_text(json.dumps(rows,indent=2));(R/'calibration.json').write_text(json.dumps(cal,indent=2));print('rows',len(rows));print({k:(min(r[k] for r in rows),max(r[k] for r in rows)) for k in ['cap_zone_hausdorff','cuff_delta','cut_vs_rebuilt_hausdorff','min_allowance','overlaps']});print(cal)
