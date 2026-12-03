# 后端测试

所有 Go 测试都集中在这个目录，统一使用 `package tests`。

- `go test ./...`（在 `apps/api` 下执行）会自动包含本目录；`make test` 无需改动。
- 各文件通过点导入（`. "baby-records/api/internal/xxx"`）引入被测包，因此原有未加包名前缀的调用大多保持不变。
- Go 的跨包规则不允许访问未导出的标识符。被测试用到的内部函数/类型由对应包里的 `export.go` 以类型别名、变量或常量转发；涉及未导出字段的结构体已把这些字段改为大写（`photoFormat.Ext`、`feedingInterval.Start/Minutes`、`nightSleep.Start/End`、`Worker.Enabled`）。这些转发只暴露入口，不改变业务逻辑。
- 新增测试请直接在本目录建 `*_test.go`，不要再放回 `internal/` 各包中。
