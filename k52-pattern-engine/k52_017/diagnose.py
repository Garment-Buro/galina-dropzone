import sys,json,collections
from pathlib import Path
import fitz,ezdxf,numpy as np
from shapely.geometry import Polygon,Point,LineString
out=Path(__file__).parent
pdf=fitz.open(sys.argv[1]); page=pdf[0]; paths=page.get_drawings(); f=25.4/72
pieces={e.dxf.layer[:-6]:Polygon(list(e.get_points('xy'))) for e in ezdxf.readfile(sys.argv[2]).modelspace() if e.dxf.layer.endswith('_clean')}
def xy(p):return (p.x*f,(page.rect.height-p.y)*f)
s=pieces['front'].buffer(-8,join_style=2).boundary
report={}
for i in [176,188]:
 a=[(xy(t[1]),xy(t[2])) for t in paths[i]['items'] if t[0]=='l']; pts=[a[0][0]]+[b for _,b in a]; ds=[s.distance(Point(p)) for p in pts]; report[i]={'vertices':len(pts),'over_0_1':sum(d>.1 for d in ds),'outliers':[{'index':j,'xy':p,'distance':d} for j,(p,d) in enumerate(zip(pts,ds)) if d>.1]}
print(json.dumps(report,indent=2)); (out/'outliers.json').write_text(json.dumps(report,indent=2))
for i in [176,188]:
 pts=[xy(t[1]) for t in paths[i]['items'] if t[0]=='l']; print(i,pts[18:23]); print('legs',Point(pts[19]).distance(Point(pts[20])),Point(pts[20]).distance(Point(pts[21])))
# Preserve all assigned straight segments as reference geometry, not production marks.
rows=json.loads(Path(sys.argv[3]).read_text()); assigned=[r for r in rows if r['piece'] in pieces]; counts=collections.Counter(r['piece'] for r in assigned)
for delta in [-50,0,50]:
 doc=ezdxf.readfile(out.parent/'k52_015'/f'K52_{delta:+d}.dxf'); m=doc.modelspace(); maxmove=0
 for r in assigned:
  n=r['piece']; a=np.array([r['a'],r['b']]); pts=[a[0],a[1]]
  if n in ('front','back'):
   sign=1 if n=='front' else -1; y=np.array(pieces[n].buffer(-8,join_style=2).exterior.coords)[:,1]*sign; lo,hi=min(y),max(y); start,end=lo+.6*(hi-lo),lo+.85*(hi-lo); u,v=a; pts=[u]+[u+t*(v-u) for t in sorted((z-sign*u[1])/(sign*(v[1]-u[1])) for z in (start,end) if min(sign*u[1],sign*v[1])<z<max(sign*u[1],sign*v[1]))]+[v]; pts=np.array(pts); pts[:,1]+=sign*delta*np.clip((sign*pts[:,1]-start)/(end-start),0,1)
  m.add_lwpolyline(pts,dxfattribs={'layer':n+'_REF_'+r['color']+'_'+r['style']})
 dest=out/f'K52_{delta:+d}_reference.dxf';doc.saveas(dest); check=ezdxf.readfile(dest); assert len(list(check.modelspace()))==12+len(assigned)
print(counts); (out/'transfer.json').write_text(json.dumps({'assigned_segments':len(assigned),'unassigned_segments':len(rows)-len(assigned),'by_piece':counts,'variants':3,'excluded_quadratics':12,'reference_only':True},indent=2))
