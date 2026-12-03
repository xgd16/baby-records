package model

import "time"

// Setting 是家庭级偏好设置的键值存储。
// 不放进 Entry 以免污染记录数据，也便于新增偏好而无需破坏性迁移。
type Setting struct {
	Key       string    `gorm:"primaryKey;type:text" json:"key"`
	Value     string    `gorm:"type:text;not null;default:''" json:"value"`
	UpdatedAt time.Time `json:"updated_at"`
}
