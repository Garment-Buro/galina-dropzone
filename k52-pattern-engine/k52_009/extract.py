import fitz,ezdxf,json,sys,collections
from shapely.geometry import Polygon,LineString
from pathlib import Path
pdf,dx=sys.argv[1:3];out=Path(__file__).parent
p=fitz.open(pdf)[0]; scale=25.4/72
old=ezdxf.readfile(dx); doc=ezdxf.new();doc.units=4;m=doc.modelspace(); polys={}
for e in old.modelspace():
 if e.dxf.layer.endswith('_clean'):
  n=e.dxf.layer[:-6]; a=list(e.get_points('xy'));polys[n]=Polygon(a);m.add_lwpolyline(a,close=True,dxfattribs={'layer':n+'_outline'})
rows=[]
for i,d in enumerate(p.get_drawings()):
 for j,it in enumerate(d['items']):
  if it[0]!='l':continue
  a,b=[(v.x*scale,(p.rect.height-v.y)*scale) for v in it[1:]];g=LineString([a,b]); hits=[n for n,poly in polys.items() if poly.buffer(.05).covers(g)]; n=hits[0] if len(hits)==1 else 'unassigned'; kind='dashed' if d['dashes']!='[] 0' else 'solid'; color='white' if d['color']==(1.,1.,1.) else 'black'; layer=n+'_'+kind+'_'+color;m.add_line(a,b,dxfattribs={'layer':layer});rows.append(dict(path=i,item=j,piece=n,style=kind,color=color,length_mm=g.length,a=a,b=b))
(out/'segments.json').write_text(json.dumps(rows,indent=1));doc.saveas(out/'line_inventory.dxf'); assert len(ezdxf.readfile(out/'line_inventory.dxf').modelspace())==len(rows)+10
print(collections.Counter(r['piece'] for r in rows));print(collections.Counter((r['piece'],r['style'],r['color']) for r in rows if r['style']=='dashed'));print('long front',[(r['path'],round(r['length_mm'],2),r['a'],r['b']) for r in rows if r['piece']=='front' and r['length_mm']>300]);
