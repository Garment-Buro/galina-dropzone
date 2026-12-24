"""K52 QA-only foreground mask via U2NETP. No storage or network access.
Model: xuebinqin/U-2-Net (Apache-2.0), ONNX from danielgatis/rembg v0.0.0.
The model receives a bounded preview and returns only a grayscale mask.
"""
import io, sys, hashlib
import numpy as np
from PIL import Image
import onnxruntime as ort

def main():
    model=sys.argv[1]
    with open(model,"rb") as f:
        if hashlib.md5(f.read()).hexdigest() != "8e83ca70e441ab06c318d82300c84806":
            raise ValueError("Unexpected model checksum")
    raw=sys.stdin.buffer.read(4*1024*1024+1)
    if len(raw)>4*1024*1024: raise ValueError("Image too large")
    img=Image.open(io.BytesIO(raw))
    if img.format!="PNG" or not(1<=img.width<=960 and 1<=img.height<=960):
        raise ValueError("Expected bounded PNG")
    size=img.size
    rgb=np.asarray(img.convert("RGB").resize((320,320),Image.Resampling.LANCZOS),dtype=np.float32)/255
    rgb=(rgb-np.array([.485,.456,.406],dtype=np.float32))/np.array([.229,.224,.225],dtype=np.float32)
    tensor=np.transpose(rgb,(2,0,1))[None,...].astype(np.float32)
    opt=ort.SessionOptions();opt.intra_op_num_threads=2;opt.inter_op_num_threads=1
    session=ort.InferenceSession(model,sess_options=opt,providers=["CPUExecutionProvider"])
    pred=session.run(None,{session.get_inputs()[0].name:tensor})[0].squeeze()
    lo,hi=float(pred.min()),float(pred.max())
    if not np.isfinite(pred).all() or hi-lo<.08: raise ValueError("No confident foreground")
    mask=np.uint8(np.clip((pred-lo)/(hi-lo),0,1)*255)
    output=Image.fromarray(mask).resize(size,Image.Resampling.LANCZOS)
    output.save(sys.stdout.buffer,format="PNG")
if __name__=="__main__": main()
