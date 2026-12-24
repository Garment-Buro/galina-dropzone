import { colorRangeMap } from "./color-range";
self.onmessage=(event:MessageEvent<{pixels:ArrayBuffer;width:number;height:number;seed:number}>)=>{
    const {pixels,width,height,seed}=event.data;
    const map=colorRangeMap(new Uint8ClampedArray(pixels),width,height,seed);
    self.postMessage(map.buffer,{transfer:[map.buffer]});
};
