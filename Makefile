# 目标声明：这些都是伪目标，不对应同名文件
.PHONY: dev dev-api dev-web preview build build-local test lint clean

# 同时启动后端与前端开发服务，Ctrl+C 时一起退出
dev:
	@trap 'kill 0' INT TERM; \
	(cd apps/api && go run ./cmd/api) & \
	(cd apps/web && npm run dev) & \
	wait

# 只启动后端（默认监听 :8080）
dev-api:
	cd apps/api && go run ./cmd/api

# 只启动前端开发服务器（:3001）
dev-web:
	cd apps/web && npm run dev

# 构建后本地预览 PWA；需先让 API 跑在 :8080
preview:
	cd apps/web && npm run build
	@echo "PWA 预览：先确保 API 在 :8080，再打开 http://localhost:3001"
	cd apps/web && npm run preview

# 部署用构建：交叉编译 linux/arm64 的纯静态后端二进制
build:
	cd apps/web && npm run build
	cd apps/api && CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -ldflags="-s -w" -o dist/baby-records ./cmd/api

# 本机构建：按当前系统架构编译，便于本地验证
build-local:
	cd apps/web && npm run build
	cd apps/api && go build -trimpath -o dist/baby-records ./cmd/api

# 测试：后端测试统一在 apps/api/tests，前端只做类型检查
test:
	cd apps/api && go test ./...
	cd apps/web && npx tsc --noEmit

# 静态检查：后端 go vet，前端 oxlint
lint:
	cd apps/api && go vet ./...
	cd apps/web && npm run lint

# 清理构建产物与本地数据库（会丢数据，慎用）
clean:
	rm -rf apps/api/dist apps/api/data apps/web/dist
