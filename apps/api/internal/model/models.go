package model

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// location 是计算 local_date 使用的家庭时区。
var location = time.Local

// SetLocation 设置计算 local_date 使用的家庭时区；传入 nil 时忽略。
func SetLocation(loc *time.Location) {
	if loc != nil {
		location = loc
	}
}

// Location 返回当前用于计算 local_date 的时区。
func Location() *time.Location {
	return location
}

// User 是家庭成员账号。
type User struct {
	ID           string `gorm:"primaryKey;type:text" json:"id"`
	Username     string `gorm:"uniqueIndex;type:text;not null" json:"username"`
	PasswordHash string `gorm:"type:text;not null" json:"-"`
	Name         string `gorm:"type:text" json:"name"`
	Role         string `gorm:"type:text;not null;default:owner" json:"role"`
	// AlbumAccess 是按成员单独开关的相册权限；管理员始终可以查看。
	AlbumAccess     bool       `gorm:"type:boolean;not null;default:false" json:"album_access"`
	AccessExpiresAt *time.Time `json:"access_expires_at"`
	CreatedAt       time.Time  `json:"created_at"`
	UpdatedAt       time.Time  `json:"updated_at"`
}

const (
	// RoleOwner 是家庭管理员。
	RoleOwner = "owner"
	// RoleCaregiver 是可以记录照护数据的照护者。
	RoleCaregiver = "caregiver"
	// RoleViewer 是只读成员。
	RoleViewer = "viewer"
)

// ValidRole 判断角色是否属于支持的家庭角色。
func ValidRole(role string) bool {
	switch role {
	case RoleOwner, RoleCaregiver, RoleViewer:
		return true
	default:
		return false
	}
}

// CanViewAlbum 报告成员是否可打开相册。
// owner 始终有权限，避免家庭把自己锁在照片之外。
func (u *User) CanViewAlbum() bool {
	return u.Role == RoleOwner || u.AlbumAccess
}

// Expired 报告成员访问有效期是否已结束。
func (u *User) Expired(now time.Time) bool {
	return u.AccessExpiresAt != nil && u.AccessExpiresAt.Before(now)
}

// BeforeCreate 在创建用户前补全 ID 和默认角色。
func (u *User) BeforeCreate(tx *gorm.DB) error {
	if u.ID == "" {
		u.ID = uuid.NewString()
	}
	if u.Role == "" {
		u.Role = "owner"
	}
	return nil
}

// Child 是宝宝档案。
type Child struct {
	ID         string    `gorm:"primaryKey;type:text" json:"id"`
	Name       string    `gorm:"type:text;not null" json:"name"`
	Sex        string    `gorm:"type:text;not null;default:''" json:"sex"` // male / female / 空字符串表示未填写
	BirthDate  string    `gorm:"type:text;not null" json:"birth_date"`
	BirthTime  *string   `gorm:"type:text" json:"birth_time"`
	DueDate    *string   `gorm:"type:text" json:"due_date"`
	AvatarPath string    `gorm:"type:text" json:"avatar_path"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

// BeforeCreate 在创建宝宝前补全 ID。
func (c *Child) BeforeCreate(tx *gorm.DB) error {
	if c.ID == "" {
		c.ID = uuid.NewString()
	}
	return nil
}

const (
	// KindFeeding 表示喂奶/进食。
	KindFeeding = "feeding"
	// KindDiaper 表示尿布。
	KindDiaper = "diaper"
	// KindSleep 表示睡眠。
	KindSleep = "sleep"
	// KindTummyTime 表示趴卧/抬头。
	KindTummyTime = "tummy_time"
	// KindPumping 表示泵奶。
	KindPumping = "pumping"
	// KindMedication 表示用药。
	KindMedication = "medication"
	// KindNote 表示随手记录。
	KindNote = "note"
	// KindMeasurement 表示身体测量。
	KindMeasurement = "measurement"
	// KindBath 表示洗澡。
	KindBath = "bath"
)

// Entry 是一条照护记录；raw_text 与 AIConfidence 不对外输出。
type Entry struct {
	ID           string         `gorm:"primaryKey;type:text" json:"id"`
	ChildID      string         `gorm:"type:text;not null;index" json:"child_id"`
	Kind         string         `gorm:"type:text;not null;index" json:"kind"`
	StartedAt    time.Time      `gorm:"not null;index" json:"started_at"`
	EndedAt      *time.Time     `json:"ended_at"`
	LocalDate    string         `gorm:"type:text;not null;index" json:"local_date"`
	Amount       *float64       `json:"amount"`
	Unit         string         `gorm:"type:text" json:"unit"`
	Data         JSONMap        `gorm:"type:text;not null;default:'{}'" json:"data"`
	Note         string         `gorm:"type:text;not null;default:''" json:"note"`
	Source       string         `gorm:"type:text;not null;default:web" json:"source"`
	RawText      string         `gorm:"type:text" json:"-"`
	AIConfidence *float64       `json:"-"`
	CreatedBy    string         `gorm:"type:text;not null" json:"created_by"`
	CreatedAt    time.Time      `json:"created_at"`
	UpdatedAt    time.Time      `json:"updated_at"`
	DeletedAt    gorm.DeletedAt `gorm:"index" json:"-"`
}

// BeforeCreate 在创建记录前补全 ID 和来源。
func (e *Entry) BeforeCreate(tx *gorm.DB) error {
	if e.ID == "" {
		e.ID = uuid.NewString()
	}
	if e.Source == "" {
		e.Source = "web"
	}
	return nil
}

// BeforeSave 统一把时间存为 UTC，并按家庭时区计算 local_date。
func (e *Entry) BeforeSave(tx *gorm.DB) error {
	if !e.StartedAt.IsZero() {
		// SQLite 没有原生时间类型。统一以 UTC 存储，
		// 这样即使客户端带本地偏移，按文本排序（例如“最新记录”查询）也正确。
		e.StartedAt = e.StartedAt.UTC()
		if e.EndedAt != nil {
			end := e.EndedAt.UTC()
			e.EndedAt = &end
		}
		e.LocalDate = e.StartedAt.In(location).Format("2006-01-02")
	}
	return nil
}

const (
	// TimerStatusRunning 表示计时中。
	TimerStatusRunning = "running"
	// TimerStatusPaused 表示已暂停。
	TimerStatusPaused = "paused"
	// TimerStatusStopped 表示已停止。
	TimerStatusStopped = "stopped"
)

// Photo 是相册照片记录，文件路径相对上传目录保存。
type Photo struct {
	ID        string    `gorm:"primaryKey;type:text" json:"id"`
	ChildID   string    `gorm:"type:text;not null;index" json:"child_id"`
	TakenAt   time.Time `gorm:"not null;index" json:"taken_at"`
	LocalDate string    `gorm:"type:text;not null;index" json:"local_date"`
	// Path / ThumbPath 相对上传目录保存，例如 photos/2026/10/29/<id>.jpg。
	Path      string    `gorm:"type:text;not null" json:"-"`
	ThumbPath string    `gorm:"type:text" json:"-"`
	Width     int       `json:"width"`
	Height    int       `json:"height"`
	SizeBytes int64     `json:"size_bytes"`
	Note      string    `gorm:"type:text;not null;default:''" json:"note"`
	CreatedBy string    `gorm:"type:text;not null" json:"created_by"`
	CreatedAt time.Time `json:"created_at"`
}

// BeforeCreate 在创建照片记录前补全 ID。
func (p *Photo) BeforeCreate(tx *gorm.DB) error {
	if p.ID == "" {
		p.ID = uuid.NewString()
	}
	return nil
}

// BeforeSave 统一把拍摄时间存为 UTC，并按家庭时区计算 local_date。
func (p *Photo) BeforeSave(tx *gorm.DB) error {
	if !p.TakenAt.IsZero() {
		p.TakenAt = p.TakenAt.UTC()
		p.LocalDate = p.TakenAt.In(location).Format("2006-01-02")
	}
	return nil
}

// Timer 是计时器；ElapsedSeconds 为已累计时长（不含运行中的增量）。
type Timer struct {
	ID               string     `gorm:"primaryKey;type:text" json:"id"`
	ChildID          string     `gorm:"type:text;not null;index" json:"child_id"`
	Kind             string     `gorm:"type:text;not null" json:"kind"`
	Status           string     `gorm:"type:text;not null;index" json:"status"`
	StartedAt        time.Time  `json:"started_at"`
	PausedAt         *time.Time `json:"paused_at"`
	ElapsedSeconds   int64      `json:"elapsed_seconds"`
	Note             string     `gorm:"type:text;not null;default:''" json:"note"`
	ConvertedEntryID *string    `gorm:"type:text" json:"converted_entry_id"`
	CreatedBy        string     `gorm:"type:text;not null" json:"created_by"`
	CreatedAt        time.Time  `json:"created_at"`
	UpdatedAt        time.Time  `json:"updated_at"`
}

// BeforeCreate 在创建计时器前补全 ID 和默认状态。
func (t *Timer) BeforeCreate(tx *gorm.DB) error {
	if t.ID == "" {
		t.ID = uuid.NewString()
	}
	if t.Status == "" {
		t.Status = TimerStatusRunning
	}
	return nil
}

// CurrentElapsed 返回累计时长；运行中且未暂停时再加上从 StartedAt 到现在的时间。
func (t *Timer) CurrentElapsed(now time.Time) int64 {
	elapsed := t.ElapsedSeconds
	if t.Status == TimerStatusRunning && !t.StartedAt.IsZero() {
		if t.PausedAt == nil {
			elapsed += int64(now.Sub(t.StartedAt).Seconds())
		}
	}
	return elapsed
}
