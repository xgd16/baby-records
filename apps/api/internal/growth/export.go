package growth

// 测试套件统一放在 apps/api/tests，跨包无法直接访问未导出的标识符。
// InvNorm 转发未导出的 invNorm，供跨包测试使用。
var InvNorm = invNorm
