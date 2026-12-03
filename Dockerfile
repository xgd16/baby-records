# syntax=docker/dockerfile:1

# ---- 前端构建 ----
FROM node:22-alpine AS web
WORKDIR /src/apps/web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci
COPY apps/web/ ./
RUN npm run build

# ---- 后端构建（纯 Go，无 cgo）----
FROM golang:1.25-alpine AS api
WORKDIR /src/apps/api
COPY apps/api/go.mod apps/api/go.sum ./
RUN go mod download
COPY apps/api/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/baby-records ./cmd/api

# ---- 运行镜像 ----
FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata ffmpeg \
    && adduser -D -H -u 10001 -s /sbin/nologin app

WORKDIR /app
COPY --from=api /out/baby-records /app/baby-records
COPY --from=web /src/apps/web/dist /app/web

RUN mkdir -p /data && chown -R app:app /data /app
USER app

ENV APP_ENV=production \
    APP_ADDR=:8080 \
    APP_DB=/data/app.db \
    APP_UPLOAD_DIR=/data/uploads \
    APP_WEB_DIR=/app/web \
    APP_TLS_ADDR=:8443 \
    APP_TLS_DIR=/data/tls

EXPOSE 8080 8443
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1

ENTRYPOINT ["/app/baby-records"]
