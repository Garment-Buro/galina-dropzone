import fitz,glob,math,json,ezdxf
from pathlib import Path
from shapely.geometry import LineString,Polygon
from shapely.ops import unary_union
out=Path(__file__).parent
p=fitz.open(glob.glob(str(out.parent/'*.pdf'))[0])[0]; paths=p.get_drawings(); f=25.4/72
def xy(a):return (a.x*f,(p.rect.height-a.y)*f)
def pts(i):
 a=[(xy(t[1]),xy(t[2])) for t in paths[i]['items'] if t[0]=='l'];return [a[0][0]]+[b for _,b in a]
def clean(a):
 b=[]; marks=[]
 for x in a:
  if len(b)>=2 and math.dist(b[-2],x)<.001 and 2<math.dist(b[-1],x)<10: marks.append(math.dist(b[-1],x));b.pop()
  else:b.append(x)
 return b,marks
r={}
for i in [176,188,256,260,315]:
 a=pts(i); b,m=clean(a);r[i]={'raw':LineString(a).length,'clean':LineString(b).length,'marks':m}
ids=[180,182,184,191,193,195]; pocket=unary_union([LineString(pts(i)) for i in ids]); print('pocket',pocket.bounds,pocket.length);print('center',pts(196),pts(197));print(r)
rows=[]
for d in [-50,0,50]:
 doc=ezdxf.readfile(out.parent/'k52_015'/f'K52_{d:+d}.dxf'); m=doc.modelspace(); print([(e.dxf.layer) for e in m][:4]); front=next(Polygon(list(e.get_points('xy'))) for e in m if e.dxf.layer=='front_cut');
 for i in ids:
  a=[(x,y+d) for x,y in pts(i)];m.add_lwpolyline(a,dxfattribs={'layer':'POCKET_HYPOTHESIS'})
 center=pts(196); a=[center[0],(center[-1][0],center[-1][1])]; a=sorted(a,key=lambda v:v[1]); x=a[0][0]; top=a[0][1]; bottom=max(y for _,y in front.exterior.coords); line=LineString([(x,top),(x,bottom)]);m.add_lwpolyline(list(line.coords),dxfattribs={'layer':'CENTER_CUT_HYPOTHESIS'}); dest=out/f'K52_{d:+d}_hypotheses.dxf';doc.saveas(dest);assert len(list(ezdxf.readfile(dest).modelspace()))==19
 rows.append({'delta':d,'center_span':line.length,'pocket_inside':all(front.covers(LineString([(x,y+d) for x,y in pts(i)])) for i in ids)})
(out/'report.json').write_text(json.dumps({'seams':r,'pocket_bounds':pocket.bounds,'pocket_length':pocket.length,'center_original':pts(196),'variants':rows},indent=2));print(rows)
