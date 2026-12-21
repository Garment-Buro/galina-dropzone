import fitz,glob,json,math,sys
from pathlib import Path
p=fitz.open(sys.argv[1])[0]; paths=p.get_drawings(); r=json.load(open(sys.argv[2])); f=25.4/72
out={}
for i in [177,189,315,551,605,196]:
 lines=[(a,b) for t,a,b,*rest in paths[i]['items'] if t=='l']; out[str(i)]={'full_length_mm':sum(abs(b-a)*f for a,b in lines),'segments':len(lines),'gaps_mm':[abs(b-c)*f for (a,b),(c,d) in zip(lines,lines[1:]) if abs(b-c)*f>0.05]}
get=lambda p,k:r[p][str(k)]['length']
c=get('cuff_1',250)/get('sleeve_1',369); w=get('waistband',546)/(get('front',178)+get('back',next(k for k,v in r['back'].items() if abs(v['length']-660.02)<.1)))
result={'paths':out,'cuff_ratio':c,'waistband_ratio':w,'status':'candidate only; sewing semantics and scale unconfirmed'}
Path(__file__).with_name('spec.json').write_text(json.dumps(result,indent=2)); print(json.dumps(result,indent=2))
