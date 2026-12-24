import sys,json,csv,math
from pathlib import Path
import fitz,ezdxf,numpy as np
from shapely.geometry import Polygon,LineString
out=Path(__file__).parent
pdf=fitz.open(sys.argv[1]); paths=pdf[0].get_drawings(); f=25.4/72
pieces={e.dxf.layer[:-6]:Polygon(list(e.get_points('xy'))) for e in ezdxf.readfile(sys.argv[2]).modelspace() if e.dxf.layer.endswith('_clean')}
def path(i):
 lines=[(np.array([a.x,pdf[0].rect.height-a.y])*f,np.array([b.x,pdf[0].rect.height-b.y])*f) for t,a,b,*_ in paths[i]['items'] if t=='l']; assert all(np.linalg.norm(b-c)<.05 for (a,b),(c,d) in zip(lines,lines[1:])); return np.array([a for a,b in lines]+[lines[-1][1]])
def warp(a,sign,start,end,d):
 pts=[]
 for u,v in zip(a[:-1],a[1:]):
  pts.append(u); pts.extend(u+t*(v-u) for t in sorted((z-sign*u[1])/(sign*(v[1]-u[1])) for z in (start,end) if min(sign*u[1],sign*v[1])<z<max(sign*u[1],sign*v[1])))
 pts.append(a[-1]); b=np.array(pts); b[:,1]+=sign*d*np.clip((sign*b[:,1]-start)/(end-start),0,1); return b
cfg={}
for n,ids,sign in [('front',[177,189,124,186,176,188,185],1),('back',[255,259,253,257,256,260,254],-1)]:
 s=pieces[n].buffer(-8,join_style=2); a=np.array(s.exterior.coords); lo,hi=min(sign*a[:,1]),max(sign*a[:,1]); cfg[n]=(s,sign,lo+.6*(hi-lo),lo+.85*(hi-lo),ids)
rows=[]; offsets=[]
for d in range(-50,51):
 lengths={}; valid=True; upper=0; gap=0
 for n,(s,sign,start,end,ids) in cfg.items():
  seam=Polygon(warp(np.array(s.exterior.coords),sign,start,end,d)); cut=seam.buffer(8,join_style=2); valid &= seam.is_valid and cut.is_valid and cut.geom_type=='Polygon'; gap=max(gap,abs(seam.boundary.distance(cut.boundary)-8))
  for i in ids:
   a=path(i); b=warp(a,sign,start,end,d); lengths[i]=LineString(b).length
   if i not in ids[:2]: upper=max(upper,abs(lengths[i]-LineString(a).length))
   if d==0: offsets.append({'path':i,'max_distance_to_calculated_seam_mm':max(s.boundary.distance(__import__('shapely').geometry.Point(x)) for x in a)})
 rows.append(dict(delta_mm=d,side_pair_1_mm=abs(lengths[177]-lengths[255]),side_pair_2_mm=abs(lengths[189]-lengths[259]),front_side_mm=lengths[177],back_side_mm=lengths[255],upper_length_change_mm=upper,minimum_gap_error_mm=gap,valid=bool(valid)))
with open(out/'tests.csv','w') as f: w=csv.DictWriter(f,fieldnames=rows[0]);w.writeheader();w.writerows(rows)
summary={'cases':len(rows),'valid':sum(r['valid'] for r in rows),'max_side_difference_mm':max(max(r['side_pair_1_mm'],r['side_pair_2_mm']) for r in rows),'max_upper_length_change_mm':max(r['upper_length_change_mm'] for r in rows),'max_minimum_gap_error_mm':max(r['minimum_gap_error_mm'] for r in rows),'baseline_path_comparison':offsets,'examples':[rows[i] for i in (0,50,100)]};(out/'summary.json').write_text(json.dumps(summary,indent=2));print(json.dumps(summary,indent=2))
