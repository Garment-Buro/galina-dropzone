// Minimax flood: each pixel records the smallest color tolerance at which it
// becomes connected to the selected seed. Reuse this map for every slider value.
export function colorRangeMap(src: Uint8ClampedArray, w: number, h: number, start: number) {
    const n=w*h, costs=new Uint8Array(n).fill(255);
    const buckets=Array.from({length:101},()=>[] as number[]);
    const r=src[start*4],g=src[start*4+1],b=src[start*4+2];
    const distances=new Uint8Array(n);
    for(let i=0;i<n;i++){
        if(src[i*4+3]===0)continue;
        const dr=src[i*4]-r,dg=src[i*4+1]-g,db=src[i*4+2]-b;
        distances[i]=Math.min(100,Math.ceil(Math.sqrt(dr*dr+dg*dg+db*db)/4.42));
    }
    costs[start]=0;buckets[0].push(start);
    for(let level=0;level<=100;level++){
        const bucket=buckets[level];
        const visit=(i:number)=>{
            const cost=Math.max(level,distances[i]);
            if(cost>=costs[i])return;
            costs[i]=cost;buckets[cost].push(i);
        };
        while(bucket.length){
            const i=bucket.pop()!;if(costs[i]!==level)continue;
            const x=i%w;
            if(x>0)visit(i-1);if(x<w-1)visit(i+1);
            if(i>=w)visit(i-w);if(i<n-w)visit(i+w);
        }
    }
    return costs;
}
