package model

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
)

// JSONMap 把小型 JSON 对象存进 TEXT 列。
// SQLite 有 JSON 函数但没有原生 JSON 类型，这样可保持模型可移植。
type JSONMap map[string]any

// Value 实现 driver.Valuer，把 JSONMap 序列化为 JSON 文本。
func (m JSONMap) Value() (driver.Value, error) {
	if m == nil {
		return "{}", nil
	}
	b, err := json.Marshal(m)
	if err != nil {
		return nil, err
	}
	return string(b), nil
}

// Scan 实现 sql.Scanner，从 TEXT/BLOB/NULL 反序列化 JSONMap。
func (m *JSONMap) Scan(v any) error {
	var b []byte
	switch x := v.(type) {
	case nil:
		b = []byte("{}")
	case []byte:
		b = x
	case string:
		b = []byte(x)
	default:
		return fmt.Errorf("JSONMap: unsupported type %T", v)
	}
	return json.Unmarshal(b, m)
}
