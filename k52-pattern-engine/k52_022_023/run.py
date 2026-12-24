import glob,math,json,csv,ezdxf,fitz,numpy as np
from pathlib import Path
from shapely.geometry import Polygon,LineString
from shapely.ops import split
from shapely.affinity import translate
from scipy.optimize import brentq
R=Path(__file__).parent; B=R.parent
pdf=fitz.open(glob.glob(str(B/'*.pdf'))[0]); p=pdf[0]; paths=p.get_drawings(); f=25.4/72
xy=lambda a:(a.x*f,(p.rect.height-a.y)*f)
def path(i):
 a=[(xy(t[1]),xy(t[2])) for t in paths[i]['items'] if t[0]=='l']; clean=[]
 for q in [a[0][0]]+[b for _,b in a]:
  if len(clean)>=2 and math.dist(clean[-2],q)<.001 and 2<math.dist(clean[-1],q)<10:clean.pop()
  else:clean.append(q)
 return np.array(clean)
ps={e.dxf.layer:Polygon(list(e.get_points('xy'))) for e in ezdxf.readfile(B/'k52_015/K52_+0.dxf').modelspace()}
# front top at low y, back top at high y. Smooth lateral displacement, zero at shoulder/neck.
def body(a,n,w,d):
 a=np.array(a).copy(); s=ps[n+'_seam']; x0,y0,x1,y1=s.bounds; sign=1 if n=='front' else -1; t=(a[:,1]-y0)/(y1-y0) if sign==1 else (y1-a[:,1])/(y1-y0); z=np.clip((t-.12)/.35,0,1); z=z*z*(3-2*z); a[:,0]+=w/4*np.sign(a[:,0]-(x0+x1)/2)*z; a[:,1]+=sign*d*np.clip((t-.6)/.25,0,1);return a
# sleeve cap at low y for sleeve1; determine sleeve2 orientation by comparing reflected geometry
cap=path(315); s1=ps['sleeve_1_unchanged'].buffer(-8,join_style=2); s2=ps['sleeve_2_unchanged'].buffer(-8,join_style=2)
print('sleeves',s1.bounds,s2.bounds)
# adjust cap height relative to underarm level, taper to zero below cap; cuff unchanged
base=cap[:,1].max(); low=cap[:,1].min(); span=base-low
# inspect orientation separately
print('cap',low,base,cap[0],cap[-1])
def sleeve(a,k,offset=0):
 a=np.array(a).copy(); a[:,1]-=k*np.maximum(base+offset-a[:,1],0);return a
rows=[]; exports=[]
for w in range(-100,101,10):
 for d in [-50,0,50]:
  b={n:Polygon(body(ps[n+'_seam'].exterior.coords,n,w,d)) for n in ['front','back']}; L=[LineString(body(path(i),n,w,d)).length for n,i in [('front',176),('front',188),('back',256),('back',260)]]; targets=[L[0]+L[2],L[1]+L[3]]; target=sum(targets)/2
  k=brentq(lambda k:LineString(sleeve(cap,k)).length-target,-.8,1.5); sl=[Polygon(sleeve(s.exterior.coords,k,s.bounds[1]-s1.bounds[1])) for s in [s1,s2]]
  sides=[LineString(body(path(i),n,w,d)).length for n,i in [('front',177),('front',189),('back',255),('back',259)]]; side=max(abs(sides[0]-sides[2]),abs(sides[1]-sides[3])); err=max(abs(LineString(sleeve(cap,k)).length-t) for t in targets); valid=all(g.is_valid and g.buffer(8,join_style=2).geom_type=='Polygon' for g in list(b.values())+sl); rows.append(dict(width=w,length=d,unchanged_cap_error=max(abs(LineString(cap).length-t) for t in targets),adjusted_cap_error=err,cap_height_change=k*span,side_error=side,valid=valid,pass_1mm=valid and max(side,err)<=1))
  if w in [-100,0,100]:
   doc=ezdxf.new();doc.units=4;m=doc.modelspace(); cursor=0
   for n,g in list(b.items())+[(f'sleeve{i+1}',g) for i,g in enumerate(sl)]:
    c=g.buffer(8,join_style=2); dx=cursor-c.bounds[0];dy=-c.bounds[1]
    for tag,h in [('seam',g),('cut',c)]:m.add_lwpolyline(list(translate(h,dx,dy).exterior.coords)[:-1],close=True,dxfattribs={'layer':n+'_'+tag})
    cursor+=c.bounds[2]-c.bounds[0]+30
   dest=R/f'W{w:+d}_L{d:+d}.dxf';doc.saveas(dest); assert all(e.closed and Polygon(list(e.get_points('xy'))).is_valid for e in ezdxf.readfile(dest).modelspace());exports.append(dest.name)
with open(R/'tests.csv','w') as f:wr=csv.DictWriter(f,fieldnames=rows[0]);wr.writeheader();wr.writerows(rows)
summary=dict(cases=len(rows),valid=sum(r['valid'] for r in rows),passed=sum(r['pass_1mm'] for r in rows),max_cap_error=max(r['adjusted_cap_error'] for r in rows),max_side_error=max(r['side_error'] for r in rows),examples=[r for r in rows if r['length']==0 and r['width'] in [-100,0,100]],exports=exports);(R/'report.json').write_text(json.dumps(summary,indent=2));print(summary)
