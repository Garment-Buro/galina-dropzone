// For QA on a phone over a private HTTP LAN, randomUUID may not be exposed.
export function clientId():string {
    const c=globalThis.crypto;
    if(typeof c.randomUUID==="function")return c.randomUUID();
    const b=c.getRandomValues(new Uint8Array(16));
    b[6]=(b[6]&15)|64;
    b[8]=(b[8]&63)|128;
    const h=Array.from(b,v=>v.toString(16).padStart(2,"0")).join("");
    return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20);
}
