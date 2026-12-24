import sys,json,ezdxf,numpy as np,matplotlib.pyplot as plt
from pathlib import Path
from shapely.geometry import Polygon
out=Path(__file__).parent
# manually nominated approximate anchors from simplified source outline; snap to actual vertices
anchors={'front':[(286.4,3.5),(494.1,3.5),(122.1,69.9),(658.4,69.9),(27.2,369.5),(753.4,369.5),(53.8,789.1),(726.7,789.1)],'back':[(1021,785.8),(1234.1,785.8),(859.4,720.5),(1395.7,720.5),(764.5,420.9),(1490.6,420.9),(790.8,2.8),(1464.2,2.8)],'sleeve_1':[(311.9,922.2),(944.1,922.2),(458.7,1445.4),(797.3,1445.4),(629,778.8)],'sleeve_2':[(863.6,1312.8),(1495.9,1312.8),(1010.4,789.6),(1349,789.6),(1168.6,1456)]}
names=['neck_L','neck_R','shoulder_L','shoulder_R','underarm_L','underarm_R','hem_L','hem_R']; sn=['underarm_L','underarm_R','wrist_L','wrist_R','cap_candidate']
fig,axs=plt.subplots(2,2,figsize=(12,12)); results={}
for e in ezdxf.readfile(sys.argv[1]).modelspace():
 n=e.dxf.layer.removesuffix('_clean')
 if not e.dxf.layer.endswith('_clean') or n not in anchors:continue
 a=np.array(list(e.get_points('xy'))); p=Polygon(a); assert p.is_valid
 ids=[int(np.argmin(np.linalg.norm(a-q,axis=1))) for q in anchors[n]]; assert len(set(ids))==len(ids)
 labels=names if n in ['front','back'] else sn
 def arc(i,j):
  b=np.vstack([a,a,a[:1]]); k=(j-i)%len(a); return float(np.linalg.norm(np.diff(b[i:i+k+1],axis=0),axis=1).sum())
 pairs=[(0,1,'neck'),(0,2,'shoulder_L'),(1,3,'shoulder_R'),(2,4,'armhole_L'),(3,5,'armhole_R'),(4,6,'side_L'),(5,7,'side_R'),(6,7,'hem')] if len(ids)==8 else [(0,1,'cap'),(0,2,'side_L'),(1,3,'side_R'),(2,3,'wrist')]
 lengths={k:min(arc(ids[i],ids[j]),arc(ids[j],ids[i])) for i,j,k in pairs}
 results[n]={'points':{k:a[i].tolist() for k,i in zip(labels,ids)},'cut_edge_lengths_mm':lengths}
 ax=axs.flat[list(anchors).index(n)]; b=np.vstack([a,a[0]]);ax.plot(b[:,0],b[:,1]);ax.scatter(a[ids,0],a[ids,1]);
 for k,i in zip(labels,ids):ax.annotate(k,a[i],xytext=(4,4),textcoords='offset points',fontsize=8)
 ax.set_title(n);ax.set_aspect('equal');ax.grid(alpha=.2)
fig.tight_layout();fig.savefig(out/'landmarks.png',dpi=150);(out/'landmarks.json').write_text(json.dumps(results,indent=2));print(json.dumps({k:v['cut_edge_lengths_mm'] for k,v in results.items()},indent=2))
