#!/usr/bin/env bash
# 构建单个平台的发布包。
#
# 用法：./scripts/package-release.sh <version> <goos> <goarch>
# 例如：./scripts/package-release.sh 1.0.0 linux arm64
#
# 需要先构建前端：cd apps/web && npm run build
set -euo pipefail

VERSION="${1:?usage: $0 <version> <goos> <goarch>}"
GOOS="${2:?usage: $0 <version> <goos> <goarch>}"
GOARCH="${3:?usage: $0 <version> <goos> <goarch>}"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${OUT_DIR:-$ROOT/dist/release}"
NAME="baby-records_${VERSION}_${GOOS}_${GOARCH}"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
PKG="$STAGE/$NAME"

if [[ ! -f "$ROOT/apps/web/dist/index.html" ]]; then
  echo "缺少 apps/web/dist/index.html；请先执行 cd apps/web && npm run build" >&2
  exit 1
fi

mkdir -p "$PKG/web" "$PKG/deploy" "$OUT_DIR"

echo "==> 构建 $GOOS/$GOARCH"
(
  cd "$ROOT/apps/api"
  CGO_ENABLED=0 GOOS="$GOOS" GOARCH="$GOARCH" \
    go build -trimpath -ldflags="-s -w" -o "$PKG/baby-records" ./cmd/api
)
if [[ "$GOOS" == "windows" ]]; then
  mv "$PKG/baby-records" "$PKG/baby-records.exe"
fi

echo "==> 组装 $NAME"
cp -R "$ROOT/apps/web/dist/." "$PKG/web/"
cp "$ROOT/deploy/baby-records.release.env.example" "$PKG/.env.example"
cp "$ROOT/deploy/baby-records.release.service" "$PKG/deploy/baby-records.service"
cp "$ROOT/README.md" "$ROOT/README.en.md" "$ROOT/LICENSE" "$PKG/"
printf '%s\n' "$VERSION" > "$PKG/VERSION"

echo "==> 打包"
if [[ "$GOOS" == "windows" ]]; then
  (cd "$STAGE" && zip -qr "$OUT_DIR/$NAME.zip" "$NAME")
  echo "$OUT_DIR/$NAME.zip"
else
  tar -C "$STAGE" -czf "$OUT_DIR/$NAME.tar.gz" "$NAME"
  echo "$OUT_DIR/$NAME.tar.gz"
fi
