package ai

// 测试套件统一放在 apps/api/tests，跨包无法直接访问未导出的标识符。
// 这里只做类型别名/变量转发，不改变任何业务实现。
type (
	// ChatMessage 转发未导出的 chatMessage，供跨包测试使用。
	ChatMessage = chatMessage
	// ChatResponse 转发未导出的 chatResponse，供跨包测试使用。
	ChatResponse = chatResponse
)
