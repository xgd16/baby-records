package model

import (
	"crypto/rand"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// Invite 让家庭成员通过短码加入，无需邮件流程。
// 自建部署不需要发邮件；管理员直接分享邀请码（消息、二维码或纸条）。
type Invite struct {
	ID   string `gorm:"primaryKey;type:text" json:"id"`
	Code string `gorm:"uniqueIndex;type:text;not null" json:"code"`
	Role string `gorm:"type:text;not null;default:caregiver" json:"role"`
	// AlbumAccess 会被带入通过该邀请码创建的账号。
	AlbumAccess bool       `gorm:"type:boolean;not null;default:false" json:"album_access"`
	Note        string     `gorm:"type:text;not null;default:''" json:"note"`
	CreatedBy   string     `gorm:"type:text;not null" json:"created_by"`
	ExpiresAt   *time.Time `json:"expires_at"`
	UsedBy      *string    `gorm:"type:text" json:"used_by"`
	UsedAt      *time.Time `json:"used_at"`
	CreatedAt   time.Time  `json:"created_at"`
}

// BeforeCreate 在创建记录前补全 ID、邀请码和默认角色。
func (i *Invite) BeforeCreate(tx *gorm.DB) error {
	if i.ID == "" {
		i.ID = uuid.NewString()
	}
	if i.Code == "" {
		i.Code = NewInviteCode()
	}
	if i.Role == "" {
		i.Role = RoleCaregiver
	}
	return nil
}

// GrantsAlbum 报告受邀账号是否可以查看相册。
func (i *Invite) GrantsAlbum() bool {
	return i.Role == RoleOwner || i.AlbumAccess
}

// Expired 报告邀请码是否已过期。
func (i *Invite) Expired(now time.Time) bool {
	return i.ExpiresAt != nil && i.ExpiresAt.Before(now)
}

// codeAlphabet 去掉了易混淆的 0/O 和 1/I。
const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

// NewInviteCode 生成 8 位邀请码，剔除易混淆字符（无 0/O、1/I），
// 便于口头转述或抄写。
func NewInviteCode() string {
	buf := make([]byte, 8)
	if _, err := rand.Read(buf); err != nil {
		// 随机数不可用时退回 UUID 前 8 位。
		return uuid.NewString()[:8]
	}
	out := make([]byte, len(buf))
	for idx, b := range buf {
		out[idx] = codeAlphabet[int(b)%len(codeAlphabet)]
	}
	return string(out)
}
