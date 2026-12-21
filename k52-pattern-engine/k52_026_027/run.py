from pathlib import Path
R=Path(__file__).parent; B=R.parent
# reuse definitions only, not prior test loop
src=(B/'k52_022_023/run.py').read_text(); exec(src[src.index('import glob'):src.index('rows=[]; exports=[]')].replace('R=Path(__file__).parent; B=R.parent',''))
old_body=body
def body(a,n,w,d):
 a=np.array(a).copy(); x0,y0,x1,y1=ps[n+'_seam'].bounds; sign=1 if n=='front' else -1; t=(a[:,1]-y0)/(y1-y0) if sign==1 else (y1-a[:,1])/(y1-y0); z=np.clip((t-.12)/.35,0,1); z=z*z*(3-2*z); a[:,0]+=w/2*(a[:,0]-(x0+x1)/2)/(x1-x0)*z; a[:,1]+=sign*d*np.clip((t-.6)/.25,0,1); return a
from shapely.affinity import scale
from shapely.geometry import box
from shapely.ops import split
# audit actual sleeve orientation and notch positions
for i in [315,429]:
 a=path(i); print(i,a[0],a[-1],a[:,1].min(),a[:,1].max(),a[np.argmin(a[:,1])],a[np.argmax(a[:,1])])
for i in [124,186,185,253,257,254]:
 n='front' if i<200 else 'back'; a=path(i); print(i,LineString(a).length,LineString(body(a,n,100,0)).length)
# Each sleeve has opposite vertical orientation. Fit halves separately, with apex shared by horizontal redistribution.
from scipy.optimize import root
caps=[path(315),path(429)]; sleeves=[s1,s2]; rows=[]; exports=[]
def adjust(a,c,k,h):
 a=np.array(a).copy(); sign=1 if c[0,1]>c[:,1].min()+1 else -1; base=(c[0,1]+c[-1,1])/2; apex=c[np.argmin(sign*c[:,1])]; depth=np.maximum(sign*(base-a[:,1]),0); span=sign*(base-apex[1]); a[:,0]+=h*np.clip(depth/span,0,1);a[:,1]-=sign*k*depth;return a
for w in range(-100,101,10):
 for d in [-50,0,50]:
  b={n:Polygon(body(ps[n+'_seam'].exterior.coords,n,w,d)) for n in ['front','back']}; L=[LineString(body(path(i),n,w,d)).length for n,i in [('front',176),('front',188),('back',256),('back',260)]]; sl=[]; errors=[]; params=[]
  for idx,c in enumerate(caps):
   j=np.argmax(abs(c[:,1]-c[0,1])); halves=[c[:j+1],c[j:]]; orig=[LineString(a).length for a in halves]; target=[L[idx],L[idx+2]] if orig[0]>orig[1] else [L[idx+2],L[idx]] # tentative mapping by baseline lengths
   target=[o+t-b for o,t,b in zip(orig,target,([LineString(path(i)).length for i in ([176+12*idx,256+4*idx] if orig[0]>orig[1] else [256+4*idx,176+12*idx])]))]
   fun=lambda z:[LineString(adjust(a,c,*z)).length-t for a,t in zip(halves,target)]
   sol=root(fun,[0,0]); assert sol.success or max(map(abs,fun(sol.x)))<.001
   sl.append(Polygon(adjust(sleeves[idx].exterior.coords,c,*sol.x)));errors.extend(map(abs,fun(sol.x)));params.append(sol.x.tolist())
  upper=max(abs(LineString(body(path(i),n,w,d)).length-LineString(path(i)).length) for n,i in [('front',124),('front',186),('front',185),('back',253),('back',257),('back',254)])
  hem=sum(LineString(body(path(i),n,w,d)).length for n,i in [('front',178),('back',258)]); belt=ps['waistband_unchanged'].buffer(-8,join_style=2); belt=scale(belt,xfact=.75*hem/(belt.bounds[2]-belt.bounds[0]),yfact=1)
  x=390.2710103352864; halves=sorted(split(b['front'],LineString([(x,-100),(x,1000)])).geoms,key=lambda g:g.centroid.x); assert len(halves)==2
  pieces=[('front_left',halves[0]),('front_right',halves[1]),('back',b['back']),('sleeve1',sl[0]),('sleeve2',sl[1]),('waistband',belt)]; unchanged=[(n,g) for n,g in ps.items() if n.endswith('_unchanged') and not n.startswith(('sleeve','waistband'))]; cuts=[(n,g.buffer(8,join_style=2)) for n,g in pieces]+unchanged; valid=all(g.is_valid and g.geom_type=='Polygon' for n,g in cuts); rows.append(dict(release=False,release_reason="mounting notch correspondence and physical fit unverified",width=w,length=d,half_error=max(errors),upper_error=upper,belt_length=.75*hem,valid=valid,params=params))
  if w in [-100,0,100]:
   doc=ezdxf.new();doc.units=4;m=doc.modelspace();cursor=0; placed=[]
   for n,g in cuts:
    dx=cursor-g.bounds[0];dy=-g.bounds[1]; cg=translate(g,dx,dy);placed.append(cg);m.add_lwpolyline(list(cg.exterior.coords)[:-1],close=True,dxfattribs={'layer':n+'_cut'});cursor=cg.bounds[2]+30
    if n in dict(pieces):m.add_lwpolyline(list(translate(dict(pieces)[n],dx,dy).exterior.coords)[:-1],close=True,dxfattribs={'layer':n+'_seam'})
   dest=R/f'W{w:+d}_L{d:+d}.dxf';doc.saveas(dest);assert all(e.closed and Polygon(list(e.get_points('xy'))).is_valid for e in ezdxf.readfile(dest).modelspace());assert all(a.intersection(b).area==0 for i,a in enumerate(placed) for b in placed[i+1:]);exports.append(dest.name)
(R/'report.json').write_text(json.dumps(dict(rows=rows,exports=exports),indent=2));print('RESULT',len(rows),sum(r['valid'] for r in rows),max(r['half_error'] for r in rows),max(r['upper_error'] for r in rows),len(cuts),[(r['width'],r['belt_length']) for r in rows if r['length']==0 and r['width'] in [-100,0,100]])
