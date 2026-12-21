import json,sys,collections,statistics,ezdxf,fitz
from shapely.geometry import Polygon,LineString,Point
from pathlib import Path
out=Path(__file__).parent
pdf=fitz.open(sys.argv[1]); page=pdf[0]; scale=25.4/72
polys={e.dxf.layer[:-6]:Polygon(list(e.get_points('xy'))) for e in ezdxf.readfile(sys.argv[2]).modelspace() if e.dxf.layer.endswith('_clean')}
rows=[]
for i,d in enumerate(page.get_drawings()):
 for it in d['items']:
  if it[0]!='l':continue
  g=LineString([(p.x*scale,(page.rect.height-p.y)*scale) for p in it[1:]])
  if g.length<2:continue
  for n,p in polys.items():
   if not p.covers(g):continue
   ds=[p.boundary.distance(g.interpolate(t,normalized=True)) for t in (0,.25,.5,.75,1)]
   if min(ds)>=2 and max(ds)<=30 and max(ds)-min(ds)<=.5:
    rows.append(dict(piece=n,path=i,length=g.length,offset=statistics.mean(ds),a=list(g.coords[0]),b=list(g.coords[-1])))
summary={}
for n in polys:
 c=collections.Counter()
 for r in rows:
  if r['piece']==n:c[round(r['offset'])]+=r['length']
 summary[n]=dict(c.most_common(5))
(out/'audit.json').write_text(json.dumps({'candidates':rows,'length_by_rounded_offset_mm':summary},indent=2));print(json.dumps(summary,indent=2));print('candidates',len(rows))
