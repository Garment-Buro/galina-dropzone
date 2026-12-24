import sys,json,ezdxf,numpy as np
from pathlib import Path
from shapely.geometry import Polygon
import matplotlib.pyplot as plt
src=Path(sys.argv[1]); out=Path(__file__).parent
pieces={e.dxf.layer[:-6]:np.array(list(e.get_points('xy'))) for e in ezdxf.readfile(src).modelspace() if e.dxf.layer.endswith('_clean')}
rows=[]; fig,axs=plt.subplots(1,2,figsize=(10,6))
for delta in [-50,0,50]:
 doc=ezdxf.new();doc.units=4;m=doc.modelspace()
 for n,a in pieces.items():
  b=a.copy()
  if n in ('front','back'):
   sign=1 if n=='front' else -1; t=sign*a[:,1]; lo,hi=np.min(t),np.max(t); start=lo+0.60*(hi-lo); end=lo+0.85*(hi-lo)
   w=np.clip((t-start)/(end-start),0,1); b[:,1]+=sign*delta*w
   assert np.array_equal(a[w==0],b[w==0]); assert np.allclose(b[w==1,1]-a[w==1,1],sign*delta)
   ax=axs[0 if n=='front' else 1]; c=np.vstack([b,b[0]]);ax.plot(c[:,0],c[:,1],label=f'{delta:+} mm');ax.set_title(n);ax.set_aspect('equal');ax.legend()
  assert Polygon(b).is_valid
  doc.layers.new(n);m.add_lwpolyline(b,close=True,dxfattribs={'layer':n})
 path=out/f'K52_{delta:+d}.dxf';doc.saveas(path)
 for e in ezdxf.readfile(path).modelspace():
  n=e.dxf.layer;a=pieces[n];b=np.array(list(e.get_points('xy')));assert Polygon(b).is_valid and e.closed; assert np.allclose(a[:,0],b[:,0]); change=np.ptp(b[:,1])-np.ptp(a[:,1]);assert abs(change-(delta if n in ('front','back') else 0))<1e-6
  rows.append(dict(delta=delta,piece=n,height_change_mm=float(change),width_change_mm=float(np.ptp(b[:,0])-np.ptp(a[:,0])),area_mm2=Polygon(b).area,valid=True))
fig.tight_layout();fig.savefig(out/'comparison.png',dpi=150);(out/'results.json').write_text(json.dumps(rows,indent=2));print(len(rows),'checks passed')
