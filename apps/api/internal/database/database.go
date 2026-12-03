package database

import (
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"baby-records/api/internal/auth"
	"baby-records/api/internal/config"
	"baby-records/api/internal/model"
)

// Open 创建数据目录并打开 SQLite，配置 WAL、外键与单写连接。
func Open(cfg *config.Config) (*gorm.DB, error) {
	if err := os.MkdirAll(filepath.Dir(cfg.DBPath), 0o755); err != nil {
		return nil, fmt.Errorf("create db dir: %w", err)
	}
	if err := os.MkdirAll(cfg.UploadDir, 0o755); err != nil {
		return nil, fmt.Errorf("create upload dir: %w", err)
	}

	// WAL 提升并发读；busy_timeout 降低设备上的 SQLITE_BUSY；外键默认开启。
	dsn := "file:" + cfg.DBPath +
		"?_pragma=journal_mode(WAL)" +
		"&_pragma=busy_timeout(5000)" +
		"&_pragma=foreign_keys(1)" +
		"&_pragma=synchronous(NORMAL)"

	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{
		NowFunc:        func() time.Time { return time.Now().UTC() },
		TranslateError: true,
		Logger:         logger.Default.LogMode(logger.Warn),
	})
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}

	sqlDB, err := db.DB()
	if err != nil {
		return nil, fmt.Errorf("get sql db: %w", err)
	}
	// 单写连接避免在手机级设备上出现 SQLITE_BUSY。
	// 一个家庭不需要更高的写并发。
	sqlDB.SetMaxOpenConns(1)
	sqlDB.SetMaxIdleConns(1)
	sqlDB.SetConnMaxLifetime(0)
	if err := sqlDB.Ping(); err != nil {
		return nil, fmt.Errorf("ping sqlite: %w", err)
	}
	return db, nil
}

// Migrate 执行迁移：补历史列、自动建表并创建部分索引。
func Migrate(db *gorm.DB) error {
	// 相册权限是后加的字段。老库里的账号和邀请码都按“原先都能看相册”处理，
	// 新加字段默认关闭；必须在 AutoMigrate 之前补列，否则旧数据会变成无权。
	if err := addLegacyAlbumColumn(db, &model.User{}, "users"); err != nil {
		return err
	}
	if err := addLegacyAlbumColumn(db, &model.Invite{}, "invites"); err != nil {
		return err
	}
	if err := db.AutoMigrate(&model.User{}, &model.Child{}, &model.Entry{}, &model.Timer{}, &model.Invite{}, &model.Photo{}, &model.Setting{}); err != nil {
		return fmt.Errorf("automigrate: %w", err)
	}
	// AutoMigrate 不会创建部分索引/表达式索引，这里手动补建。
	for _, stmt := range []string{
		`CREATE INDEX IF NOT EXISTS idx_entries_child_date
		   ON entries(child_id, local_date, started_at DESC)
		   WHERE deleted_at IS NULL`,
		`CREATE INDEX IF NOT EXISTS idx_entries_kind_date
		   ON entries(kind, local_date)
		   WHERE deleted_at IS NULL`,
		`CREATE INDEX IF NOT EXISTS idx_timers_child_status
		   ON timers(child_id, status)`,
		`CREATE INDEX IF NOT EXISTS idx_photos_child_taken
		   ON photos(child_id, taken_at DESC)`,
	} {
		if err := db.Exec(stmt).Error; err != nil {
			return fmt.Errorf("create index: %w", err)
		}
	}
	return nil
}

// addLegacyAlbumColumn 为老库补 album_access 列，默认 1（原先都有相册权限）。
func addLegacyAlbumColumn(db *gorm.DB, dst any, table string) error {
	if !db.Migrator().HasTable(dst) || db.Migrator().HasColumn(dst, "album_access") {
		return nil
	}
	if err := db.Exec("ALTER TABLE " + table + " ADD COLUMN album_access numeric NOT NULL DEFAULT 1").Error; err != nil {
		return fmt.Errorf("add %s.album_access: %w", table, err)
	}
	return nil
}

// Seed 在空库中写入演示账号、宝宝和示例记录；已有数据时跳过。
func Seed(db *gorm.DB, cfg *config.Config) error {
	var users int64
	if err := db.Model(&model.User{}).Count(&users).Error; err != nil {
		return err
	}

	// 无账号时创建管理员；已有账号时按用户名查找，找不到则取最早创建的。
	var owner model.User
	if users == 0 {
		hash, err := auth.HashPassword(cfg.AdminPassword)
		if err != nil {
			return err
		}
		owner = model.User{
			Username:     cfg.AdminUser,
			PasswordHash: hash,
			Name:         "管理员",
			Role:         "owner",
			AlbumAccess:  true,
		}
		if err := db.Create(&owner).Error; err != nil {
			return err
		}
		slog.Info("seeded owner user", "username", cfg.AdminUser)
	} else {
		if err := db.Where("username = ?", cfg.AdminUser).First(&owner).Error; err != nil {
			if err := db.Order("created_at asc").First(&owner).Error; err != nil {
				return err
			}
		}
	}

	// 已有宝宝记录则不重复播种。
	var children int64
	if err := db.Model(&model.Child{}).Count(&children).Error; err != nil {
		return err
	}
	if children > 0 {
		return nil
	}

	now := time.Now().In(model.Location())
	birth := now.AddDate(0, -4, 0)
	child := model.Child{
		Name:      "小满",
		Sex:       "female",
		BirthDate: birth.Format("2006-01-02"),
	}
	if err := db.Create(&child).Error; err != nil {
		return err
	}
	slog.Info("seeded demo child", "name", child.Name)

	amount := func(v float64) *float64 { return &v }
	mk := func(kind string, start time.Time, end *time.Time, data model.JSONMap, note string) model.Entry {
		return model.Entry{
			ChildID:   child.ID,
			Kind:      kind,
			StartedAt: start,
			EndedAt:   end,
			Data:      data,
			Note:      note,
			Source:    "seed",
			CreatedBy: owner.ID,
		}
	}
	end := func(t time.Time) *time.Time { return &t }

	entries := []model.Entry{
		mk(model.KindFeeding, now.Add(-2*time.Hour), end(now.Add(-105*time.Minute)), model.JSONMap{
			"type": "formula", "method": "bottle", "amount": 90, "unit": "ml",
		}, ""),
		mk(model.KindDiaper, now.Add(-1*time.Hour), nil, model.JSONMap{
			"wet": true, "solid": false, "color": "yellow",
		}, ""),
		mk(model.KindSleep, now.Add(-5*time.Hour), end(now.Add(-3*time.Hour)), model.JSONMap{
			"nap": true,
		}, ""),
		mk(model.KindTummyTime, now.Add(-40*time.Minute), end(now.Add(-25*time.Minute)), model.JSONMap{
			"milestone": "抬头 30 秒",
		}, ""),
		mk(model.KindNote, now.Add(-30*time.Minute), nil, model.JSONMap{}, "今天第一次笑出声"),
	}
	// 喂奶量同时写入结构化列，便于统计查询。
	entries[0].Amount = amount(90)
	entries[0].Unit = "ml"

	for i := range entries {
		if err := db.Create(&entries[i]).Error; err != nil {
			return err
		}
	}
	slog.Info("seeded demo entries", "count", len(entries))

	// 写入若干接近 WHO 参考值的测量数据，让生长曲线有内容。
	// 时间以出生日期为基准，保证月龄与 WHO 表对齐。
	atAge := func(ageDays int) time.Time {
		return birth.AddDate(0, 0, ageDays)
	}
	measure := func(ageDays int, kind string, value float64, unit string) model.Entry {
		e := model.Entry{
			ChildID:   child.ID,
			Kind:      model.KindMeasurement,
			StartedAt: atAge(ageDays),
			Amount:    &value,
			Unit:      unit,
			Data:      model.JSONMap{"measurement": kind},
			Source:    "seed",
			CreatedBy: owner.ID,
		}
		return e
	}
	measurements := []model.Entry{
		measure(0, "weight", 3.2, "kg"),
		measure(0, "height", 49.1, "cm"),
		measure(0, "head_circumference", 33.9, "cm"),
		measure(30, "weight", 4.3, "kg"),
		measure(30, "height", 54.7, "cm"),
		measure(60, "weight", 5.2, "kg"),
		measure(60, "height", 58.4, "cm"),
		measure(60, "head_circumference", 39.1, "cm"),
		measure(90, "weight", 5.9, "kg"),
		measure(90, "height", 61.4, "cm"),
		measure(118, "weight", 6.5, "kg"),
		measure(118, "height", 63.9, "cm"),
		measure(118, "head_circumference", 41.6, "cm"),
	}
	for i := range measurements {
		if err := db.Create(&measurements[i]).Error; err != nil {
			return err
		}
	}
	slog.Info("seeded demo measurements", "count", len(measurements))
	return nil
}
