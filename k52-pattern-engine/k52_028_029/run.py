from pathlib import Path
import ezdxf,json,csv
from shapely.geometry import Polygon,LineString
from shapely.affinity import translate
R=Path(__file__).parent; B=R.parent/'k52_026_027'
rows=[]; exports=[]
def width(g,t):
 x,y,X,Y=g.bounds; h=y+t*(Y-y); return g.intersection(LineString([(x-1,h),(X+1,h)])).length
for f in sorted(B.glob('*.dxf')):
 doc=ezdxf.readfile(f); m=doc.modelspace(); gs={e.dxf.layer:Polygon(list(e.get_points('xy'))) for e in m};
 # laid-out pieces have lost original orientation only by translation; front neckline is at low y, back at high y
 measures={str(t):sum(width(gs[n+'_seam'],t if n!='back' else 1-t) for n in ['front_left','front_right','back']) for t in [.5,.7,.95]}
 for delta in [-40,0,40]:
  out=ezdxf.readfile(f); om=out.modelspace(); checks=[]
  for n,sign in [('sleeve1',1),('sleeve2',-1)]:
   # determine cuff end by narrower horizontal section, independently for each sleeve
   g=gs[n+'_seam']; x,y,X,Y=g.bounds; sign=1 if width(g,.95)<width(g,.05) else -1
   def warp(p):
    a,b=p; t=(b-y)/(Y-y) if sign==1 else (Y-b)/(Y-y); return (a,b+sign*delta*max(0,min(1,(t-.55)/.30)))
   for e in list(om):
    if e.dxf.layer in [n+'_cut',n+'_seam']:
     pts=[warp(p) for p in e.get_points('xy')]; e.set_points(pts,format='xy'); assert Polygon(pts).is_valid
   new=next(Polygon(list(e.get_points('xy'))) for e in om if e.dxf.layer==n+'_seam'); checks.append(dict(sleeve=n,cuff_direction=sign,span_delta=new.bounds[3]-new.bounds[1]-(Y-y),valid=new.is_valid))
  dest=R/(f.stem+f'_S{delta:+d}.dxf');out.saveas(dest); assert all(Polygon(list(e.get_points('xy'))).is_valid for e in ezdxf.readfile(dest).modelspace());exports.append(dest.name);rows.append(dict(base=f.stem,sleeve_delta=delta,sections=measures,checks=checks,release=False))
(R/'report.json').write_text(json.dumps(rows,indent=2));print(len(rows),max(abs(c['span_delta']-r['sleeve_delta']) for r in rows for c in r['checks']));print([(r['base'],r['sections'],r['checks']) for r in rows if r['sleeve_delta']==0 and '_L+0' in r['base']])
