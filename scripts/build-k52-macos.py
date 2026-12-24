"""Rebuild the portable K52 macOS preview from tracked web inputs.
Uses the previously verified portable release as the launcher/engine template.
No local databases, secrets, dependency trees, or Git history are included.
"""
from io import BytesIO
from pathlib import Path, PurePosixPath
import hashlib, json, os, subprocess, sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT=Path(__file__).resolve().parents[1]
P="K52-macOS/"
OLD=ROOT/"releases/K52-macOS.zip"
OUT=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else OLD.with_name("K52-macOS-next.zip")
def git(*args):
    return subprocess.check_output(["git","-c","safe.directory="+ROOT.as_posix(),"-C",str(ROOT),*args])
def entry(z,name,data,mode=0o644):
    i=ZipInfo(P+name);i.create_system=3;i.external_attr=(0o100000|mode)<<16;i.compress_type=ZIP_DEFLATED
    z.writestr(i,data)
def safe(name):
    parts=PurePosixPath(name).parts
    return not any(x in (".git","node_modules",".venv",".next",".data","__pycache__") or x.startswith(".env") or x.lower().endswith((".sqlite",".db",".pem",".key")) for x in parts)

assert OUT!=OLD,"Use a separate output before replacing the verified archive."
commit=git("rev-parse","HEAD").decode().strip()
with ZipFile(BytesIO(git("show","0c97cb8:releases/K52-macOS.zip"))) as old:
    roots=sorted({x.filename[len(P+"web/"):].split("/")[0] for x in old.infolist() if x.filename.startswith(P+"web/") and not x.is_dir()})
    webzip=git("archive","--format=zip",commit,*roots)
    version=old.read(P+"VERSION.txt").decode()
    engine=next(x for x in version.splitlines() if x.startswith("Engine:"))
    run=old.read(P+"run.cjs").decode().replace("\r\n","\n")
    run=run.replace('"/constructor?mode=partner&productId=6&preview=k52"','"/constructor?mode=partner&productId=6&preview=k52&chooseBlank=1"')
    if 'K52_PORTABLE_UPDATED' not in run:
        run=run.replace('if (process.argv.includes("--check")) {','if (process.argv.includes("--check")) {\n        // K52_PORTABLE_UPDATED\n        for (const input of ["web/components/gb-constructor/K52PrintEditor.tsx", "web/lib/gb-constructor/pattern-renderer/distress-texture.ts", "web/public/gb-constructor/k52-preview/wear-fade.png", "web/app/api/k52/print-mask/route.ts"]) {\n            if (!fs.statSync(path.join(root, input)).size) throw new Error("Missing current editor: " + input);\n        }')
    start=old.read(P+"Start-K52.command").decode().replace("\r\n","\n")
    helper=r'''
# Optional foreground segmentation. Model downloads only once; no prints leave this Mac.
if ! "$PY" -c 'import onnxruntime, PIL; assert onnxruntime.__version__=="1.23.2" and PIL.__version__=="12.0.0"' 2>/dev/null; then
  echo "Установка инструмента удаления сложного фона..."
  "$PY" -m pip install onnxruntime==1.23.2 Pillow==12.0.0 || echo "Автоматическое выделение объекта недоступно; ручное удаление фона работает."
fi
MODEL="$ROOT/engine/models/u2netp.onnx"
verify_model() {
  "$PY" -c 'import hashlib,sys,pathlib; p=pathlib.Path(sys.argv[1]); sys.exit(0 if p.is_file() and hashlib.sha256(p.read_bytes()).hexdigest()=="309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8" else 1)' "$1"
}
if "$PY" -c 'import onnxruntime, PIL' 2>/dev/null; then
  if ! verify_model "$MODEL"; then
    mkdir -p "$ROOT/engine/models"
    echo "Загрузка модели удаления фона (один раз, 4.6 МБ)..."
    if /usr/bin/curl --fail --location --connect-timeout 15 --max-time 120 --output "$MODEL.download" 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx' && verify_model "$MODEL.download"; then
      mv "$MODEL.download" "$MODEL"
    else
      echo "Не удалось загрузить проверенную модель; ручное удаление фона доступно."
    fi
  fi
  if verify_model "$MODEL"; then
    export K52_QA_SEGMENT_PYTHON="$PY"
    export K52_QA_SEGMENT_MODEL="$MODEL"
  fi
fi
'''
    if 'Optional foreground segmentation.' not in start: start=start.replace('export K52_PORTABLE_PYTHON="$PY"',helper+'\nexport K52_PORTABLE_PYTHON="$PY"')
    doc=old.read(P+"README-MAC.md").decode().replace("\r\n","\n")
    doc=doc.replace('тот же веб-конструктор из коммита 6f38f55','актуальный веб-конструктор из коммита '+commit[:7]).replace('предыдущую переносимую версию веб-конструктора из коммита 6f38f55','актуальный веб-конструктор из коммита '+commit[:7])
    doc=doc.replace('## Что доступно','## Что доступно\n\n- Новый выбор основы, каталог и размещение, редактор принта (удаление фона, обрезка, текстуры), комплектация и три текстурные кисти дистресса.\n- На первом запуске дополнительно устанавливаются ONNX Runtime и Pillow и скачивается проверенная модель U2NETP (4,6 МБ). При недоступности загрузки остальной конструктор и ручные инструменты продолжают работать. Обработка принтов локальная; изображения не отправляются на серверы. Для автоматического выделения нужен macOS 13+ (Intel или Apple Silicon).\n')
    doc=doc.replace('Исходный конструктор проверен в Edge на мобильных разрешениях 320, 390 и 430 px.','Новый конструктор проверен в Edge на мобильных разрешениях 320 и 390 px.')
    with ZipFile(OUT,"w",compression=ZIP_DEFLATED,compresslevel=6) as result:
        entry(result,"Start-K52.command",start.encode(),0o755)
        entry(result,"run.cjs",run.encode())
        entry(result,"README-MAC.md",doc.encode())
        entry(result,"VERSION.txt",f"Web: {commit}\n{engine}\n".encode())
        for item in old.infolist():
            if item.filename.startswith(P+"engine/") and not item.is_dir():
                name=item.filename[len(P):]
                assert safe(name),name
                entry(result,name,old.read(item),(item.external_attr>>16)&0o777 or 0o644)
        with ZipFile(BytesIO(webzip)) as src:
            for i in src.infolist():
                if i.is_dir(): continue
                assert safe(i.filename),i.filename
                entry(result,"web/"+i.filename,src.read(i),(i.external_attr>>16)&0o777 or 0o644)
        entry(result,"engine/model-source.txt",b"U2NETP (U-2-Net, xuebinqin/U-2-Net), ONNX via danielgatis/rembg v0.0.0. Model is downloaded on first launch and verified by SHA-256. No model or user image is sent from the Mac.\nhttps://github.com/xuebinqin/U-2-Net\nhttps://github.com/danielgatis/rembg\n")
with ZipFile(OUT) as z:
    assert z.testzip() is None
    assert len(set(z.namelist()))==len(z.namelist())
    assert z.getinfo(P+"Start-K52.command").external_attr>>16==0o100755
    assert b"\r" not in z.read(P+"Start-K52.command")
    assert b"chooseBlank=1" in z.read(P+"run.cjs")
    assert z.read(P+"VERSION.txt").decode().startswith("Web: "+commit)
    for name in z.namelist(): assert safe(name),name
    print(json.dumps({"zip":str(OUT),"files":len(z.namelist()),"bytes":OUT.stat().st_size,"source":commit,"sha256":hashlib.sha256(OUT.read_bytes()).hexdigest()}))
