# Build the pinned MinIO community server from its published Go module.
FROM golang:1.26-alpine AS builder
RUN CGO_ENABLED=0 go install -trimpath -ldflags="-s -w" github.com/minio/minio@v0.0.0-20251015172955-9e49d5e7a648

FROM alpine:3.23
COPY --from=builder /go/bin/minio /usr/local/bin/minio
RUN adduser -D -u 1001 minio && mkdir /data && chown minio /data
USER minio
ENTRYPOINT ["minio", "server", "/data", "--address", ":9000"]
