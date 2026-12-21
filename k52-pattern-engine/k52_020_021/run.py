import ezdxf,json,glob,fitz
from pathlib import Path
from shapely.geometry import Polygon,LineString,box
from shapely.affinity import translate,scale
from shapely.ops import split
R=Path(__file__).parent; B=R.parent; x=390.2710103352864
p=fitz.open(glob.glob(str(B/'*.pdf'))[0])[0]; paths=p.get_drawings(); f=25.4/72
xy=lambda a:(a.x*f,(p.rect.height-a.y)*f)
marks=[LineString([xy(t[1]),xy(t[2])]) for i in [180,182,184,191,193,195] for t in paths[i]['items'] if t[0]=='l']
def parts(d):return {e.dxf.layer:Polygon(list(e.get_points('xy'))) for e in ezdxf.readfile(B/'k52_015'/f'K52_{d:+d}.dxf').modelspace()}
rows=[]
for d in [-50,0,50]:
 ps=parts(d); front=ps['front_seam']; halves=sorted(split(front,LineString([(x,-100),(x,1000)])).geoms,key=lambda g:g.centroid.x); doc=ezdxf.new();doc.units=4;m=doc.modelspace(); cursor=0; cuts=[]; count=0
 def add(n,g,closed=True):m.add_lwpolyline(list(g.exterior.coords)[:-1] if closed else list(g.coords),close=closed,dxfattribs={'layer':n})
 def place(n,s,c,lines=[]):
  global cursor,count
  dx=cursor-c.bounds[0];dy=-c.bounds[1]; c=translate(c,dx,dy);add(n+'_cut',c);cuts.append(c)
  if s is not None:add(n+'_seam',translate(s,dx,dy))
  for l in lines:
   for g in ([l] if l.geom_type=='LineString' else getattr(l,'geoms',[])):
    if g.geom_type=='LineString' and g.length>1e-6:add(n+'_pocket_reference',translate(g,dx,dy),False);count+=1
  cursor=c.bounds[2]+30
 for i,h in enumerate(halves):place('front'+str(i),h,h.buffer(8,join_style=2),[translate(l,yoff=d).intersection(h) for l in marks])
 w=ps['waistband_unchanged'].buffer(-8,join_style=2);place('waistband_open',w,w.buffer(8,join_style=2))
 for n,g in ps.items():
  if n.startswith('front') or n.startswith('waistband') or n=='back_seam':continue
  place(n,ps['back_seam'] if n=='back_cut' else None,g)
 dest=R/f'020_{d:+d}.dxf';doc.saveas(dest); ents=list(ezdxf.readfile(dest).modelspace());assert all(Polygon(list(e.get_points('xy'))).is_valid for e in ents if e.closed);assert all(a.intersection(b).area==0 for i,a in enumerate(cuts) for b in cuts[i+1:]);rows.append(dict(delta=d,cut_pieces=len(cuts),reference_segments=count,entities=len(ents),waistband_seam_width=w.bounds[2]-w.bounds[0]))
# 021: width sensitivity only, deliberately reject unchanged sleeve when mismatch exceeds experimental 1 mm
seams=[]
for i in [176,188,256,260,315]:
 a=[(xy(t[1]),xy(t[2])) for t in paths[i]['items'] if t[0]=='l']; pts=[a[0][0]]+[b for _,b in a]; clean=[]
 import math
 for q in pts:
  if len(clean)>=2 and math.dist(clean[-2],q)<.001 and 2<math.dist(clean[-1],q)<10:clean.pop()
  else:clean.append(q)
 seams.append(LineString(clean))
width=[];ps=parts(0)
for delta in range(-100,101,10):
 factors=[1+delta/2/(ps[n].bounds[2]-ps[n].bounds[0]) for n in ['front_seam','back_seam']]; lens=[scale(g,xfact=factors[i//2],yfact=1).length for i,g in enumerate(seams[:4])]; mismatch=max(abs(lens[i]+lens[i+2]-seams[4].length) for i in [0,1]);width.append(dict(total_flat_width_delta=delta,front_factor=factors[0],back_factor=factors[1],max_armhole_mismatch=mismatch,pass_experimental_1mm=mismatch<=1))
(R/'report.json').write_text(json.dumps({'020':rows,'021':width},indent=2));print(rows);print(width)
