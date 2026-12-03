#!/usr/bin/env bash
# 把「小芽」部署到 pmOS 设备：静态前端 + Go API 单端口。
#
# 用法：
#   SSHPASS='设备 root 密码' ./deploy/deploy-pmos.sh
#   HOST=root@<设备IP> APP_PORT=8095 SSHPASS=... ./deploy/deploy-pmos.sh
#
# 设备地址等私有参数建议写进 deploy/local.env（参考 deploy/local.env.example），
# 该文件已被 .gitignore 忽略。
#
# 默认部署一个空实例：没有账号、没有宝宝、没有示例记录。
# 首次访问会显示初始化页，由你创建管理员和宝宝档案。
# 如果想带上本地演示库：SEED_FROM_LOCAL=1（仅用于演示）。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# 读取本机私有配置（真实设备 IP / 主机名 / 可选 SSHPASS）。
LOCAL_ENV="$ROOT/deploy/local.env"
if [[ -f "$LOCAL_ENV" ]]; then
  # shellcheck disable=SC1090
  . "$LOCAL_ENV"
fi

HOST="${HOST:-}"
if [[ -z "$HOST" ]]; then
  echo "缺少 HOST：请用 HOST=root@<设备IP> 运行，或写入 deploy/local.env（参考 deploy/local.env.example）。" >&2
  exit 1
fi
APP_PORT="${APP_PORT:-8095}"
REMOTE_DIR="${REMOTE_DIR:-/home/user/code/baby-records}"
SEED_FROM_LOCAL="${SEED_FROM_LOCAL:-0}"
TLS_ADDR="${TLS_ADDR:-:8443}"
TLS_HOSTS="${TLS_HOSTS:-}"

if [[ -n "${SSHPASS:-}" ]]; then
  SSH=(sshpass -p "$SSHPASS" ssh -o StrictHostKeyChecking=accept-new)
  SCP=(sshpass -p "$SSHPASS" scp -o StrictHostKeyChecking=accept-new)
else
  SSH=(ssh)
  SCP=(scp)
fi

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

echo "==> 构建前端（Vite）"
(
  cd "$ROOT/apps/web"
  npm run build
)

echo "==> 构建后端（linux/arm64）"
(
  cd "$ROOT/apps/api"
  CGO_ENABLED=0 GOOS=linux GOARCH=arm64 \
    go build -trimpath -ldflags="-s -w" -o dist/baby-records ./cmd/api
)

echo "==> 准备部署包"
mkdir -p "$STAGE/web"
cp "$ROOT/apps/api/dist/baby-records" "$STAGE/baby-records"
cp -R "$ROOT/apps/web/dist/." "$STAGE/web/"
sed "s#/home/user/code/baby-records#$REMOTE_DIR#g" \
  "$ROOT/deploy/baby-records.service" > "$STAGE/baby-records.service"

echo "==> 上传到 $HOST:$REMOTE_DIR"
"${SSH[@]}" "$HOST" "mkdir -p '$REMOTE_DIR/data' && chmod 700 '$REMOTE_DIR/data'"
FILES=(baby-records web baby-records.service)
tar -C "$STAGE" -czf - "${FILES[@]}" \
  | "${SSH[@]}" "$HOST" "tar -xzf - -C '$REMOTE_DIR'"

if ! "${SSH[@]}" "$HOST" "test -f '$REMOTE_DIR/baby-records.env'"; then
  echo "==> 写入环境变量（首次）"
  SECRET="$(openssl rand -hex 32)"
  cat > "$STAGE/baby-records.env" <<EOF
APP_ENV=production
APP_ADDR=:$APP_PORT
APP_DB=$REMOTE_DIR/data/app.db
APP_UPLOAD_DIR=$REMOTE_DIR/data/uploads
APP_WEB_DIR=$REMOTE_DIR/web
APP_TIMEZONE=Asia/Shanghai
APP_SECRET=$SECRET
APP_SEED_DEMO=false
APP_TOKEN_TTL=720h
APP_PHOTO_AVIF=true
APP_TLS_ADDR=$TLS_ADDR
APP_TLS_DIR=$REMOTE_DIR/data/tls
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-chat
EOF
  "${SCP[@]}" "$STAGE/baby-records.env" "$HOST:$REMOTE_DIR/baby-records.env"
  "${SSH[@]}" "$HOST" "chmod 600 '$REMOTE_DIR/baby-records.env'"
fi

echo "==> 配置 HTTPS（首次启动自动生成随机证书）"
"${SSH[@]}" "$HOST" "sh -s" <<EOF
set -e
ENVFILE='$REMOTE_DIR/baby-records.env'
touch "\$ENVFILE"
sed -i '/^APP_TLS_/d' "\$ENVFILE"
printf '%s\n' \
  'APP_TLS_ADDR=$TLS_ADDR' \
  'APP_TLS_DIR=$REMOTE_DIR/data/tls' >> "\$ENVFILE"
chmod 600 "\$ENVFILE"
EOF
if [[ -n "$TLS_HOSTS" ]]; then
  "${SSH[@]}" "$HOST" "printf '%s\n' 'APP_TLS_HOSTS=$TLS_HOSTS' >> '$REMOTE_DIR/baby-records.env'"
fi

if [[ "$SEED_FROM_LOCAL" == "1" ]] && [[ -f "$ROOT/apps/api/data/app.db" ]]; then
  if ! "${SSH[@]}" "$HOST" "test -s '$REMOTE_DIR/data/app.db'"; then
    echo "==> 首次部署：带上本地数据库"
    sqlite3 "$ROOT/apps/api/data/app.db" ".backup '$STAGE/app.db'"
    "${SCP[@]}" "$STAGE/app.db" "$HOST:$REMOTE_DIR/data/app.db"
    "${SSH[@]}" "$HOST" "chmod 600 '$REMOTE_DIR/data/app.db'"
  fi
fi

echo "==> 安装 systemd 服务"
"${SSH[@]}" "$HOST" "
  sh -c 'set -e
  install -Dm644 '$REMOTE_DIR/baby-records.service' /etc/systemd/system/baby-records.service
  systemctl daemon-reload
  systemctl enable baby-records >/dev/null 2>&1 || true
  systemctl restart baby-records
  sleep 1'
  systemctl --no-pager --lines=0 status baby-records | head -6
"

echo "==> 健康检查"
"${SSH[@]}" "$HOST" "bash -s" <<EOF
set -e
for i in \$(seq 1 30); do
  if curl -fsS -o /dev/null http://127.0.0.1:$APP_PORT/; then
    break
  fi
  if [ "\$i" -eq 30 ]; then
    echo "device  http   启动超时" >&2
    systemctl --no-pager --lines=20 status baby-records >&2 || true
    exit 1
  fi
  sleep 1
done
curl -fsS -o /dev/null -w 'device  http   %{http_code}\n' http://127.0.0.1:$APP_PORT/
curl -fsS http://127.0.0.1:$APP_PORT/healthz
echo
EOF
TLS_PORT="${TLS_ADDR##*:}"
CA="$REMOTE_DIR/data/tls/ca.crt"
echo "==> 检查 HTTPS（自动生成证书）"
if ! "${SSH[@]}" "$HOST" "curl -fsS --cacert '$CA' -o /dev/null -w 'device  https  %{http_code}\n' https://127.0.0.1:$TLS_PORT/ && curl -fsS --cacert '$CA' https://127.0.0.1:$TLS_PORT/healthz"; then
  echo "device  https  启动失败" >&2
  "${SSH[@]}" "$HOST" "systemctl --no-pager --lines=30 status baby-records" >&2 || true
  exit 1
fi
echo
echo "完成：http://${HOST#*@}:$APP_PORT"
echo "HTTPS：https://${HOST#*@}:$TLS_PORT"
echo "根证书：http://${HOST#*@}:$APP_PORT/ca.crt（手机安装后即可离线打开）"
