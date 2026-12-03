package handler

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"baby-records/api/internal/middleware"
	"baby-records/api/internal/model"
)

// exportUser 是成员信息的只读导出视图。密码哈希不会导出，导入文件也不能覆盖账号。
type exportUser struct {
	ID          string `json:"id"`
	Username    string `json:"username"`
	Name        string `json:"name"`
	Role        string `json:"role"`
	AlbumAccess bool   `json:"album_access"`
}

// exportPayload 是备份文件的顶层结构。
type exportPayload struct {
	App        string        `json:"app"`
	Version    int           `json:"version"`
	ExportedAt time.Time     `json:"exported_at"`
	Children   []model.Child `json:"children"`
	Entries    []model.Entry `json:"entries"`
	Users      []exportUser  `json:"users"`
}

// Export 导出宝宝、记录和成员信息；成员仅导出引用信息，文件名带本地时间戳。
func (a *API) Export(c *gin.Context) {
	var children []model.Child
	var entries []model.Entry
	var users []model.User
	if err := a.db.Order("created_at asc").Find(&children).Error; err != nil {
		fail(c, http.StatusInternalServerError, "导出宝宝档案失败")
		return
	}
	if err := a.db.Order("started_at asc").Find(&entries).Error; err != nil {
		fail(c, http.StatusInternalServerError, "导出记录失败")
		return
	}
	if err := a.db.Order("created_at asc").Find(&users).Error; err != nil {
		fail(c, http.StatusInternalServerError, "导出成员失败")
		return
	}
	refs := make([]exportUser, 0, len(users))
	for _, u := range users {
		refs = append(refs, exportUser{ID: u.ID, Username: u.Username, Name: u.Name, Role: u.Role, AlbumAccess: u.CanViewAlbum()})
	}

	payload := exportPayload{
		App:        "baby-records",
		Version:    1,
		ExportedAt: time.Now().UTC(),
		Children:   children,
		Entries:    entries,
		Users:      refs,
	}

	filename := "baby-records-" + time.Now().In(a.loc).Format("20060102-150405") + ".json"
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	c.JSON(http.StatusOK, payload)
}

// importRequest 是导入请求，Mode 为 merge 或 replace。
type importRequest struct {
	Mode string        `json:"mode"`
	Data exportPayload `json:"data"`
}

// importResult 汇总导入过程中新建/更新与跳过的条目数。
type importResult struct {
	Children int `json:"children"`
	Entries  int `json:"entries"`
	Skipped  int `json:"skipped"`
}

// validateImportedChild 校验备份中宝宝档案的关键字段。
func validateImportedChild(c model.Child) bool {
	if strings.TrimSpace(c.Name) == "" {
		return false
	}
	if _, err := time.Parse("2006-01-02", c.BirthDate); err != nil {
		return false
	}
	return true
}

// Import 在单个事务内导入备份；replace 模式会先清空记录、计时器和宝宝档案。
func (a *API) Import(c *gin.Context) {
	current := middleware.CurrentUser(c)
	if current == nil {
		fail(c, http.StatusUnauthorized, "未登录")
		return
	}
	// 限制请求体为 64 MiB，避免超大备份耗尽内存。
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 64<<20)

	var req importRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "导入文件格式不正确")
		return
	}
	if req.Data.App != "" && req.Data.App != "baby-records" {
		fail(c, http.StatusBadRequest, "这不是小芽导出的备份文件")
		return
	}
	if req.Data.Version > 1 {
		fail(c, http.StatusBadRequest, "备份文件版本过高，请升级小芽")
		return
	}
	mode := req.Mode
	if mode == "" {
		mode = "merge"
	}
	if mode != "merge" && mode != "replace" {
		fail(c, http.StatusBadRequest, "导入模式只能是 merge 或 replace")
		return
	}
	if mode == "replace" {
		if req.Data.Children == nil {
			fail(c, http.StatusBadRequest, "替换导入需要包含宝宝档案")
			return
		}
	}

	result := importResult{}
	err := a.db.Transaction(func(tx *gorm.DB) error {
		if mode == "replace" {
			for _, stmt := range []string{"DELETE FROM entries", "DELETE FROM timers", "DELETE FROM children"} {
				if err := tx.Exec(stmt).Error; err != nil {
					return err
				}
			}
		}

		childIDs := map[string]bool{}
		for _, child := range req.Data.Children {
			if !validateImportedChild(child) {
				result.Skipped++
				continue
			}
			var existing model.Child
			err := tx.First(&existing, "id = ?", child.ID).Error
			if errors.Is(err, gorm.ErrRecordNotFound) {
				if err := tx.Create(&child).Error; err != nil {
					return err
				}
			} else if err != nil {
				return err
			} else {
				if err := tx.Model(&existing).Updates(map[string]any{
					"name":        child.Name,
					"sex":         child.Sex,
					"birth_date":  child.BirthDate,
					"birth_time":  child.BirthTime,
					"due_date":    child.DueDate,
					"avatar_path": child.AvatarPath,
				}).Error; err != nil {
					return err
				}
			}
			childIDs[child.ID] = true
			result.Children++
		}

		var known []model.Child
		if err := tx.Find(&known).Error; err != nil {
			return err
		}
		for _, child := range known {
			childIDs[child.ID] = true
		}

		for _, entry := range req.Data.Entries {
			if entry.ChildID == "" || !validKinds[entry.Kind] || entry.StartedAt.IsZero() || !childIDs[entry.ChildID] {
				result.Skipped++
				continue
			}
			if entry.Amount != nil && *entry.Amount < 0 {
				result.Skipped++
				continue
			}
			if entry.Data == nil {
				entry.Data = model.JSONMap{}
			}
			if entry.Source == "" {
				entry.Source = "import"
			}
			if entry.CreatedBy == "" {
				entry.CreatedBy = current.ID
			}

			var existing model.Entry
			err := tx.First(&existing, "id = ?", entry.ID).Error
			if errors.Is(err, gorm.ErrRecordNotFound) {
				if err := tx.Create(&entry).Error; err != nil {
					return err
				}
			} else if err != nil {
				return err
			} else {
				existing.ChildID = entry.ChildID
				existing.Kind = entry.Kind
				existing.StartedAt = entry.StartedAt
				existing.EndedAt = entry.EndedAt
				existing.Amount = entry.Amount
				existing.Unit = entry.Unit
				existing.Data = entry.Data
				existing.Note = entry.Note
				existing.Source = entry.Source
				existing.CreatedBy = entry.CreatedBy
				if err := tx.Save(&existing).Error; err != nil {
					return err
				}
			}
			result.Entries++
		}
		return nil
	})
	if err != nil {
		fail(c, http.StatusInternalServerError, "导入失败，数据已回滚")
		return
	}
	c.JSON(http.StatusOK, gin.H{"result": result})
}

// Backup 用 VACUUM INTO 生成一致的 SQLite 快照并提供下载。
// 旧快照会被清理，避免反复备份占满磁盘。
func (a *API) Backup(c *gin.Context) {
	dir := filepath.Join(filepath.Dir(a.cfg.DBPath), "backups")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		fail(c, http.StatusInternalServerError, "创建备份目录失败")
		return
	}
	name := "baby-" + time.Now().In(a.loc).Format("20060102-150405") + ".db"
	path := filepath.Join(dir, name)
	escaped := strings.ReplaceAll(path, "'", "''")
	if err := a.db.Exec("VACUUM INTO '" + escaped + "'").Error; err != nil {
		fail(c, http.StatusInternalServerError, "生成备份失败")
		return
	}

	if files, err := filepath.Glob(filepath.Join(dir, "baby-*.db")); err == nil && len(files) > 5 {
		sort.Strings(files)
		for _, old := range files[:len(files)-5] {
			_ = os.Remove(old)
		}
	}

	c.FileAttachment(path, name)
}
