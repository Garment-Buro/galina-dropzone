import {texturePixels,type PrintTexture} from "./print-textures";
self.onmessage=(event:MessageEvent<{width:number;height:number;preset:PrintTexture;amount:number}>)=>{
    const {width,height,preset,amount}=event.data;
    const pixels=texturePixels(width,height,preset,amount);
    self.postMessage(pixels.buffer,{transfer:[pixels.buffer]});
};
