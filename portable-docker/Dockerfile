# syntax=docker/dockerfile:1
# Exact multi-platform manifest digests, verified for linux/amd64 and linux/arm64.
FROM node:22.16.0-bookworm-slim@sha256:048ed02c5fd52e86fda6fbd2f6a76cf0d4492fd6c6fee9e2c463ed5108da0e34 AS node-runtime
FROM python:3.13.5-bookworm@sha256:6c6b3c2deae72b980c4323738be824884c9a2e17588c93db82612f8a3072be88

COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=node-runtime /usr/local/lib/node_modules/ /usr/local/lib/node_modules/
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && node --version && python --version

WORKDIR /app
COPY engine/requirements-runtime.txt /tmp/engine-requirements.txt
COPY requirements-segmentation.txt /tmp/segmentation-requirements.txt
RUN python -m venv /opt/k52-engine \
 && /opt/k52-engine/bin/python -m pip install --no-cache-dir --only-binary=:all: --no-deps -r /tmp/engine-requirements.txt \
 && /opt/k52-engine/bin/python -m pip check \
 && python -m venv /opt/k52-segmentation \
 && /opt/k52-segmentation/bin/python -m pip install --no-cache-dir --only-binary=:all: --no-deps -r /tmp/segmentation-requirements.txt \
 && /opt/k52-segmentation/bin/python -m pip check \
 && /opt/k52-segmentation/bin/python -c "import onnxruntime, PIL; assert onnxruntime.__version__=='1.23.2' and PIL.__version__=='12.0.0'"
COPY web/package.json web/package-lock.json /app/web/
RUN cd /app/web && npm ci --no-audit --no-fund
COPY web/ /app/web/
COPY engine/ /app/engine/
COPY run.cjs VERSION.txt /app/
RUN echo "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8  /app/engine/models/u2netp.onnx" | sha256sum -c - \
 && node /app/run.cjs --check \
 && useradd --create-home --uid 10001 garment \
 && chown -R garment:garment /app
USER garment
ENV GB_DOCKER=1 GB_PUBLIC_PORT=33673 K52_PORTABLE_PYTHON=/opt/k52-engine/bin/python \
    K52_QA_SEGMENT_PYTHON=/opt/k52-segmentation/bin/python K52_QA_SEGMENT_MODEL=/app/engine/models/u2netp.onnx \
    PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 NEXT_TELEMETRY_DISABLED=1
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=12s --start-period=60s --retries=8 \
  CMD node -e "Promise.all([fetch('http://127.0.0.1:8080/gb-home'),fetch('http://127.0.0.1:8080/api/k52/pattern?lengthMm=0')]).then(async ([h,p])=>{if(!h.ok||!p.ok||(await p.json()).release!==false)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node","/app/run.cjs"]
