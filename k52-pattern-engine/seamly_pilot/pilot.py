import argparse, math, xml.etree.ElementTree as ET
from pathlib import Path
import ezdxf

def generate(w,h,out):
    if not all(math.isfinite(x) and x>0 for x in (w,h)): raise ValueError('positive finite dimensions required')
    doc=ezdxf.new('R2010'); doc.units=4
    doc.modelspace().add_lwpolyline([(0,0),(w,0),(w,h),(0,h)],close=True)
    doc.saveas(out)

def validate(path,w,h):
    doc=ezdxf.readfile(path); assert doc.units==4
    entities=list(doc.modelspace()); assert len(entities)==1 and entities[0].dxftype()=='LWPOLYLINE'
    p=entities[0]; assert p.closed
    pts=list(p.get_points('xy')); assert len(pts)==4
    x,y=zip(*pts); width=max(x)-min(x); height=max(y)-min(y)
    area=abs(sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(pts,pts[1:]+pts[:1])))/2
    perimeter=sum(math.dist(a,b) for a,b in zip(pts,pts[1:]+pts[:1]))
    assert len(set(pts))==4 and set(pts)=={(a,b) for a in (min(x),max(x)) for b in (min(y),max(y))}
    assert all(abs(a[0]-b[0])<1e-8 or abs(a[1]-b[1])<1e-8 for a,b in zip(pts,pts[1:]+pts[:1]))
    assert all(math.isclose(a,b,abs_tol=1e-6) for a,b in [(width,w),(height,h),(area,w*h),(perimeter,2*(w+h))])
    return dict(width_mm=width,height_mm=height,area_mm2=area,perimeter_mm=perimeter,closed=True)

def patch_template(source,destination,values):
    tree=ET.parse(source)
    for name,value in values.items():
        matches=[e for e in tree.iter('variable') if e.get('name')==name and 'formula' in e.attrib]
        if len(matches)!=1: raise ValueError(f'Expected exactly one variable {name}')
        matches[0].set('formula',str(value))
    tree.write(destination,encoding='utf-8',xml_declaration=True)

if __name__=='__main__':
    import json
    out=Path(__file__).parent
    results={}
    for h in (700,750,835):
        p=out/f'rectangle_600x{h}.dxf'; generate(600,h,p); results[p.name]=validate(p,600,h)
    try: validate(out/'rectangle_600x750.dxf',600,700)
    except AssertionError: results['negative_test']='PASS: incorrect expected length rejected'
    else: raise RuntimeError('negative test failed')
    (out/'results.json').write_text(json.dumps(results,indent=2)); print(json.dumps(results,indent=2))
