package photoconvert

// 测试套件统一放在 apps/api/tests，跨包无法直接访问未导出的标识符。
// LooksLikeAVIF 转发未导出的 looksLikeAVIF，供跨包测试使用。
var LooksLikeAVIF = looksLikeAVIF
