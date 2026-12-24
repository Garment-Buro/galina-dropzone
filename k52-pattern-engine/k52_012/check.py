import json,sys,collections
from shapely.geometry import LineString
from shapely.ops import unary_union,linemerge
from pathlib import Path
rows=json.load(open(sys.argv[1]))['candidates']; groups=collections.defaultdict(list)
for r in rows: groups[(r['piece'],r['path'],round(r['offset']))].append(LineString([r['a'],r['b']]))
result={}
for (piece,path,offset),lines in groups.items():
 u=unary_union(lines); m=u if u.geom_type=='LineString' else linemerge(u); parts=[m] if m.geom_type=='LineString' else list(m.geoms)
 result.setdefault(piece,{})[path]={'offset':offset,'length':u.length,'components':len(parts),'bounds':list(u.bounds)}
for p in ['front','back','sleeve_1','hood_1']:
 print(p, result[p])
Path(__file__).with_name('results.json').write_text(json.dumps(result,indent=2))
