package handler

import "strings"

// searchNeedle 规范化用户搜索词，以适配 SQLite instr() 匹配。
// instr() 把 % 和 _ 当作普通字符，因此不需要 LIKE 转义。
func searchNeedle(raw string) string {
	q := strings.TrimSpace(raw)
	if runes := []rune(q); len(runes) > 80 {
		q = string(runes[:80])
	}
	return strings.ToLower(q)
}
