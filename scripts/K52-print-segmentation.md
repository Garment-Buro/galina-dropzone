# K52 local print QA: background segmentation

Uniform borders use the existing connected-color algorithm; complex backgrounds use U2NETP via ONNX Runtime CPU. The model receives a bounded 960 px PNG and returns a grayscale mask, not a regenerated graphic. The original source is unchanged. Production DTF rasterization is separate.

Windows isolated setup: create a Python venv under LOCALAPPDATA/Collaba-K52-QA-segmentation/venv. Install onnxruntime==1.23.2, numpy==2.3.5, Pillow==12.0.0. Download u2netp.onnx to LOCALAPPDATA/Collaba-K52-QA-segmentation from https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx. Expected MD5: 8e83ca70e441ab06c318d82300c84806. The model is U-2-NetP from https://github.com/xuebinqin/U-2-Net (Apache-2.0); ONNX conversion distributed by rembg. The inference process checks the model checksum.

The QA launcher detects these local files; the stateless endpoint is disabled otherwise and outside demo checkout. The private LAN gateway allows a bounded authenticated PNG mask POST; no admin, payment or order requests. Images never leave the local machine and are not stored by the endpoint. Small U2NETP identifies salient foreground, not arbitrary instances, and needs benchmarking on actual prints before production use.

Run scripts/k52-print-editor-check.cjs against the authorized LAN URL to test model output, color adjustment, gesture, history, and cancellation.
