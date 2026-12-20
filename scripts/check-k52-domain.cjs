/* Offline parity. Uses current source, not a second numeric config or a production service. */
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const {createRequire}=require("node:module");
const ts=require("typescript");
const registry=require("./k52-domain-registry.json");
const app=path.resolve(__dirname,"..");
const engine=path.resolve(app,"..","k52-pattern-engine");
const python=process.env.K52_CONTRACT_PYTHON || path.join(engine,".venv",process.platform==="win32"?"Scripts":"bin",process.platform==="win32"?"python.exe":"python");
const filename=path.join(app,"lib","gb-constructor","k52-dimensions.ts");
const cjs=ts.transpileModule(fs.readFileSync(filename,"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText;
const mod={exports:{}};
new Function("require","module","exports",cjs)(createRequire(filename),mod,mod.exports);
const { k52AxisNames,isK52QaAxis,k52Axes,k52QaAxes,k52DimensionsSchema,k52SelectionSchema,
    baseK52Dimensions,sameK52Dimensions,k52PatternQuery,k52FileName }=mod.exports;
const probe=`
import sys,json
from itertools import product
from io import StringIO
from pathlib import Path
import ezdxf
import numpy as np
from shapely import affinity
from shapely.geometry import Polygon
from k52.dxf import encode
from k52.source import Source
from k52.model import Engine,CONTROL_DROP,BODY_PIECES,SLEEVE_PATHS
from k52.web import Preview,REVISION
from k52.qa_bicep import BICEP_STATION_MM
from k52.qa_hem import hem_half
s=Source.load()
e=Engine(s)
normal=Preview(e)
qa=Preview(e,True,True)
def mode(p,axes):
    pattern,cid=p.pattern(*axes)
    out=p.payload(pattern,cid,*axes[3:])
    return {k:out.get(k) for k in ("calculationId","dimensions","limits","release","bicepAudit","hemAudit")}
def y_span(p,k):
    lo,hi=p.seam[k].bounds[1::2]
    return hi-lo
hist=json.loads(sys.argv[1])
zero=qa.pattern(0,0,0)[0]
body=qa.pattern(5,0,0)[0]
width=qa.pattern(0,5,0)[0]
sleeve=qa.pattern(0,0,5)[0]
bicep=qa.pattern(0,0,0,5)[0]
hem=qa.pattern(0,0,0,0,5)[0]
def sleeve_shift(i):
    _,cap,_,cuff=SLEEVE_PATHS[i]
    sign=np.sign(zero.lines[cuff][:,1].mean()-zero.lines[cap][:,1].mean())
    return float(sign*(sleeve.lines[cuff][0,1]-zero.lines[cuff][0,1]))
def scaled_unit(value):
    return min(1.0, max(0.0, value))
def sleeve_uv(points, profile, length):
    projected=[]
    for x,y in points:
        depth=max(profile['capUnderarmMm']-y,0)
        x+=profile['capShiftMm']*scaled_unit(depth/profile['capDepthMm'])
        y-=profile['capHeightFactor']*depth
        y+=length*scaled_unit((y-profile['lengthStartMm'])/(profile['lengthEndMm']-profile['lengthStartMm']))
        if warp:=profile.get('bicep'):
            t=scaled_unit(min((y-warp['startMm'])/(warp['stationMm']-warp['startMm']),
                (warp['endMm']-y)/(warp['endMm']-warp['stationMm'])))
            x+=(x-warp['centerMm'])*warp['factor']*t*t*(3-2*t)
        projected.append((x,y))
    return Polygon(projected)
def centered(shape):
    left,top,right,_=shape.bounds
    return affinity.translate(shape,xoff=-(left+right)/2,yoff=-top)
panels=json.loads(Path(sys.argv[2]).read_text(encoding='utf-8'))
cases=[(*axes,0,0) for axes in product((-50,0,50),(-45,0,45),(-40,0,40))]
cases.extend((20,width,length,bicep,20) for width,length,bicep in product((-45,45),(-40,40),(-20,20)))
sleeve_errors=[]
for axes in cases:
    pattern,cid=qa.pattern(*axes)
    profile=qa.payload(pattern,cid,*axes[3:])['sleeveProjection']
    dxf=ezdxf.read(StringIO(encode(pattern)))
    for uv,name,sign in [('Sleeve_1','sleeve2',1),('Sleeve_2','sleeve1',-1)]:
        [line]=dxf.modelspace().query('LWPOLYLINE[layer=="%s_seam"]' % name)
        cad=affinity.scale(Polygon(list(line.get_points('xy'))),xfact=sign,yfact=-sign,origin=(0,0))
        projected=sleeve_uv(panels[uv]['outline'],profile[name],axes[2])
        sleeve_errors.append(centered(cad).boundary.hausdorff_distance(centered(projected).boundary))
print(json.dumps(dict(revision=REVISION,normal=mode(normal,(0,0,0,0,0)),qa_zero=mode(qa,(0,0,0,0,0)),
  qa=mode(qa,(0,0,0,5,5)),history=[qa.pattern(*a)[1] for a in hist],
  sleeveAlignment=dict(cases=len(cases), contours=len(sleeve_errors), maxMm=max(sleeve_errors)), stations=dict(
  chest_drop_mm=CONTROL_DROP,bicep_drop_mm=BICEP_STATION_MM,body_y_span_delta=[y_span(body,k)-y_span(zero,k) for k in BODY_PIECES],
  chest_half_section_delta=(width.section_mm-zero.section_mm)/2,
  cuff_y_deltas=[sleeve_shift(i) for i in range(2)],
  bicep_dxf_deltas=[r["dxf_width_mm"]-r["baseline_width_mm"] for r in qa.bicep_case(0,0,0,5)[1]],
  hem_candidate_delta=hem_half(hem.lines)-hem_half(zero.lines),
  hem_dxf_delta=qa.hem_case(0,0,0,0,5)[1]["dxf_hem_change_mm"]))))
`;
const uvAsset=path.join(app,"public","gb-constructor","k52-preview","panels.json");
const py=spawnSync(python,["-c",probe,JSON.stringify(registry.historicalFixture.cases.map(x=>x.axesMm)),uvAsset],{
    cwd:engine,env:{...process.env,PYTHONDONTWRITEBYTECODE:"1"},encoding:"utf8",timeout:60_000,
});
if(py.error || py.status!==0) throw new Error("Cannot read Python source contract: "+(py.error||py.stderr));
const actual=JSON.parse(py.stdout);
const close=(v,n,tol=.001)=>assert(Math.abs(v-n)<=tol,`Bad numerical datum ${v} expected ${n}`);
const limits=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,v.limit]));
assert.equal(registry.contractVersion,1);
assert.equal(registry.release,false);
assert.equal(actual.revision,registry.historicalFixture.revision);
assert.deepEqual(actual.history,registry.historicalFixture.cases.map(x=>x.calculationId),"Historical calculation changed; check source/WKB/revision, do not silently re-pin.");
for(const [mode,entries] of [[false,k52Axes],[true,k52QaAxes]]) {
    const key=mode?"qa":"public";
    const view=mode?actual.qa:actual.normal;
    assert.deepEqual(k52AxisNames(mode),registry.axisOrder[key]);
    assert.deepEqual(Object.keys(view.limits),registry.axisOrder[key]);
    assert.deepEqual(limits(entries),view.limits);
    assert.equal(view.release,false);
    for(const [axis,limit] of Object.entries(view.limits)) {
        assert.equal(typeof registry.axisSemantics[axis].id,"string");
        assert.equal(registry.axisSemantics[axis].surface,isK52QaAxis(axis)?"qa-2d-dxf-only":"ordinary-preview");
        for(const v of [-limit,0,limit])assert(k52DimensionsSchema.safeParse({...baseK52Dimensions,[axis]:v}).success);
        for(const v of [-limit-1,limit+1,.5,"1"])assert(!k52DimensionsSchema.safeParse({...baseK52Dimensions,[axis]:v}).success);
    }
}
const zeros={...baseK52Dimensions,bicepMm:0,hemMm:0};
assert.deepEqual(actual.normal.dimensions,baseK52Dimensions);
assert.deepEqual(actual.qa_zero.dimensions,baseK52Dimensions);
assert.equal(actual.qa_zero.calculationId,actual.normal.calculationId);
assert.equal(actual.normal.bicepAudit,null);assert.equal(actual.normal.hemAudit,null);
assert.equal(actual.qa.bicepAudit.mode,"qa-2d-only"); assert.equal(actual.qa.hemAudit.mode,"qa-only");
assert(sameK52Dimensions(baseK52Dimensions,zeros));
assert.equal(k52PatternQuery(zeros).toString(),"lengthMm=0");
assert.equal(k52FileName(zeros),k52FileName(baseK52Dimensions));
const old={dimensions:{lengthMm:20,widthMm:0,sleeveMm:0},calculationId:registry.historicalFixture.oldSavedId};
assert.deepEqual(k52SelectionSchema.parse(old),old);
assert(!k52SelectionSchema.safeParse({...old,calculationId:"bad"}).success);
assert.equal(new Set(registry.research.map(x=>x.id)).size,4);
for(const row of registry.research) {
    assert.equal(row.status,"not-released");
    assert(!Object.hasOwn(k52QaAxes,row.id));
    assert(!k52DimensionsSchema.safeParse({...baseK52Dimensions,[row.id]:5}).success);
}
const m=actual.stations;
assert.equal(m.chest_drop_mm,50);assert.equal(m.bicep_drop_mm,50);
for(const v of [...m.body_y_span_delta,m.chest_half_section_delta,...m.cuff_y_deltas,...m.bicep_dxf_deltas,m.hem_candidate_delta,m.hem_dxf_delta])close(v,5);
assert.equal(actual.sleeveAlignment.contours,70);
assert(actual.sleeveAlignment.maxMm < .25, "Sleeve print coordinates no longer agree with the archived CAD contours.");
console.log(JSON.stringify({contract:registry.contractVersion, engine:actual.revision, public:actual.normal.limits, qa:actual.qa.limits, research:registry.research.length,
    baselineId:actual.normal.calculationId, stations:m, sleeveAlignment:actual.sleeveAlignment, release:false},null,2));
