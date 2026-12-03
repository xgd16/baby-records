package handler

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"baby-records/api/internal/middleware"
	"baby-records/api/internal/model"
)

// validKinds 是所有允许的记录类型。
var validKinds = map[string]bool{
	model.KindFeeding:     true,
	model.KindDiaper:      true,
	model.KindSleep:       true,
	model.KindTummyTime:   true,
	model.KindPumping:     true,
	model.KindMedication:  true,
	model.KindNote:        true,
	model.KindMeasurement: true,
	model.KindBath:        true,
}

// requireEnd 列出必须填写结束时间的记录类型。
var requireEnd = map[string]bool{
	model.KindSleep:     true,
	model.KindTummyTime: true,
	model.KindPumping:   true,
}

// entryRequest 是新建记录的请求。
type entryRequest struct {
	ChildID   string        `json:"child_id" binding:"required"`
	Kind      string        `json:"kind" binding:"required"`
	StartedAt time.Time     `json:"started_at" binding:"required"`
	EndedAt   *time.Time    `json:"ended_at"`
	Amount    *float64      `json:"amount"`
	Unit      string        `json:"unit"`
	Data      model.JSONMap `json:"data"`
	Note      string        `json:"note"`
	Source    string        `json:"source"`
}

// nullableTime 与 nullableFloat 用来区分“字段没传”和“字段明确传了 null”。
// 修改记录时若要把结束时间或数量清空，需要后者。
type nullableTime struct {
	Set   bool
	Value *time.Time
}

// UnmarshalJSON 记录字段是否出现；null 解析为 nil，其余按时间解析。
func (n *nullableTime) UnmarshalJSON(data []byte) error {
	n.Set = true
	if string(data) == "null" {
		n.Value = nil
		return nil
	}
	var value time.Time
	if err := json.Unmarshal(data, &value); err != nil {
		return err
	}
	n.Value = &value
	return nil
}

// nullableFloat 与 nullableTime 类似，用于区分未传和显式传 null。
type nullableFloat struct {
	Set   bool
	Value *float64
}

// UnmarshalJSON 记录字段是否出现；null 解析为 nil，其余按浮点数解析。
func (n *nullableFloat) UnmarshalJSON(data []byte) error {
	n.Set = true
	if string(data) == "null" {
		n.Value = nil
		return nil
	}
	var value float64
	if err := json.Unmarshal(data, &value); err != nil {
		return err
	}
	n.Value = &value
	return nil
}

// entryUpdateRequest 是更新记录的请求，指针字段表示是否显式传入。
type entryUpdateRequest struct {
	StartedAt *time.Time     `json:"started_at"`
	EndedAt   nullableTime   `json:"ended_at"`
	Amount    nullableFloat  `json:"amount"`
	Unit      *string        `json:"unit"`
	Data      *model.JSONMap `json:"data"`
	Note      *string        `json:"note"`
}

// validateEntry 校验记录类型、时间范围和结束时间，返回错误文案。
func validateEntry(kind string, start time.Time, end *time.Time) string {
	if !validKinds[kind] {
		return "不支持的记录类型"
	}
	if start.IsZero() {
		return "请选择开始时间"
	}
	if start.After(time.Now().Add(5 * time.Minute)) {
		return "开始时间不能在未来"
	}
	if requireEnd[kind] && end == nil {
		return "请选择结束时间"
	}
	if end != nil {
		if !end.After(start) {
			return "结束时间必须晚于开始时间"
		}
		if end.Sub(start) > 24*time.Hour {
			return "单条记录不能超过 24 小时"
		}
	}
	return ""
}

// measurementRange 定义测量的物理合理区间与提示文案。
type measurementRange struct {
	min, max float64
	label    string
	hint     string
}

// 只拦截物理上明显不可能的值（手误、单位错），不判断胖瘦。
var measurementRanges = map[string]measurementRange{
	"weight":             {0.2, 50, "体重", "新生儿一般在 2–4.5 kg"},
	"height":             {20, 160, "身高", "新生儿一般在 45–55 cm"},
	"head_circumference": {15, 65, "头围", "新生儿一般在 31–38 cm"},
	"bmi":                {5, 40, "BMI", ""},
	"temperature":        {30, 45, "体温", "一般在 35–42 °C"},
}

// measurementError 只拦截明显不可能的测量值（手误或单位错误），不判断胖瘦。
func measurementError(kind string, data model.JSONMap, amount *float64, unit string) string {
	if kind != model.KindMeasurement || amount == nil {
		return ""
	}
	measurement, _ := data["measurement"].(string)
	limit, ok := measurementRanges[measurement]
	if !ok {
		return ""
	}
	value := *amount
	switch unit {
	case "g":
		value /= 1000
	case "oz":
		value *= 0.0283495
	case "in":
		value *= 2.54
	}
	if value >= limit.min && value <= limit.max {
		return ""
	}
	hint := ""
	if limit.hint != "" {
		hint = "，" + limit.hint
	}
	valueText := fmt.Sprintf("%s %.1f", limit.label, *amount)
	if unit != "" {
		valueText += " " + unit
	}
	return fmt.Sprintf("%s 看起来不太对%s。请确认数值和单位。", valueText, hint)
}

// ListEntries 按条件分页列出记录，支持宝宝、类型、日期、关键词和时间范围筛选。
func (a *API) ListEntries(c *gin.Context) {
	q := a.db.Model(&model.Entry{})
	if childID := c.Query("child_id"); childID != "" {
		q = q.Where("child_id = ?", childID)
	}
	if kind := c.Query("kind"); kind != "" {
		q = q.Where("kind = ?", kind)
	}
	if date := c.Query("date"); date != "" {
		q = q.Where("local_date = ?", date)
	}
	if needle := searchNeedle(c.Query("q")); needle != "" {
		q = q.Where(
			"instr(lower(note), ?) > 0 OR instr(lower(data), ?) > 0 OR instr(lower(kind), ?) > 0 OR instr(local_date, ?) > 0 OR instr(CAST(amount AS TEXT), ?) > 0",
			needle, needle, needle, needle, needle,
		)
	}
	if from := c.Query("from"); from != "" {
		t, err := time.Parse(time.RFC3339, from)
		if err != nil {
			fail(c, http.StatusBadRequest, "from 需要 RFC3339 时间")
			return
		}
		q = q.Where("started_at >= ?", t.UTC())
	}
	if to := c.Query("to"); to != "" {
		t, err := time.Parse(time.RFC3339, to)
		if err != nil {
			fail(c, http.StatusBadRequest, "to 需要 RFC3339 时间")
			return
		}
		q = q.Where("started_at <= ?", t.UTC())
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取记录失败")
		return
	}

	limit := 50
	if raw := c.Query("limit"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v > 0 && v <= 200 {
			limit = v
		}
	}
	offset := 0
	if raw := c.Query("offset"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v >= 0 {
			offset = v
		}
	}

	var entries []model.Entry
	if err := q.Order("started_at desc").Limit(limit).Offset(offset).Find(&entries).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取记录失败")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"items":  entries,
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}

// GetEntry 按 id 返回单条记录。
func (a *API) GetEntry(c *gin.Context) {
	var entry model.Entry
	if err := a.db.First(&entry, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "记录不存在")
		return
	}
	c.JSON(http.StatusOK, gin.H{"entry": entry})
}

// CreateEntry 校验后新建记录，来源缺省为 web。
func (a *API) CreateEntry(c *gin.Context) {
	user := middleware.CurrentUser(c)
	if user == nil {
		fail(c, http.StatusUnauthorized, "未登录")
		return
	}
	var req entryRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "记录格式不正确")
		return
	}
	if msg := validateEntry(req.Kind, req.StartedAt, req.EndedAt); msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	if msg := measurementError(req.Kind, req.Data, req.Amount, req.Unit); msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	var child model.Child
	if err := a.db.First(&child, "id = ?", req.ChildID).Error; err != nil {
		fail(c, http.StatusBadRequest, "宝宝不存在")
		return
	}
	data := req.Data
	if data == nil {
		data = model.JSONMap{}
	}
	entry := model.Entry{
		ChildID:   req.ChildID,
		Kind:      req.Kind,
		StartedAt: req.StartedAt,
		EndedAt:   req.EndedAt,
		Amount:    req.Amount,
		Unit:      req.Unit,
		Data:      data,
		Note:      req.Note,
		Source:    req.Source,
		CreatedBy: user.ID,
	}
	if entry.Source == "" {
		entry.Source = "web"
	}
	if err := a.db.Create(&entry).Error; err != nil {
		fail(c, http.StatusInternalServerError, "保存记录失败")
		return
	}
	c.JSON(http.StatusCreated, gin.H{"entry": entry})
}

// UpdateEntry 只更新显式传入的字段；结束时间和数量可以显式清空。
func (a *API) UpdateEntry(c *gin.Context) {
	var entry model.Entry
	if err := a.db.First(&entry, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "记录不存在")
		return
	}
	var req entryUpdateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "记录格式不正确")
		return
	}
	measurementChanged := req.Amount.Set || req.Data != nil || req.Unit != nil
	if req.StartedAt != nil {
		entry.StartedAt = *req.StartedAt
	}
	if req.EndedAt.Set {
		entry.EndedAt = req.EndedAt.Value
	}
	if req.Amount.Set {
		entry.Amount = req.Amount.Value
	}
	if req.Unit != nil {
		entry.Unit = *req.Unit
	}
	if req.Data != nil {
		entry.Data = *req.Data
	}
	if req.Note != nil {
		entry.Note = *req.Note
	}
	if msg := validateEntry(entry.Kind, entry.StartedAt, entry.EndedAt); msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	if measurementChanged {
		if msg := measurementError(entry.Kind, entry.Data, entry.Amount, entry.Unit); msg != "" {
			fail(c, http.StatusBadRequest, msg)
			return
		}
	}
	if err := a.db.Save(&entry).Error; err != nil {
		fail(c, http.StatusInternalServerError, "保存记录失败")
		return
	}
	c.JSON(http.StatusOK, gin.H{"entry": entry})
}

// DeleteEntry 软删除一条记录。
func (a *API) DeleteEntry(c *gin.Context) {
	var entry model.Entry
	if err := a.db.First(&entry, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "记录不存在")
		return
	}
	if err := a.db.Delete(&entry).Error; err != nil {
		fail(c, http.StatusInternalServerError, "删除记录失败")
		return
	}
	c.Status(http.StatusNoContent)
}

// trashedEntry 在记录基础上附带软删除时间。
type trashedEntry struct {
	model.Entry
	DeletedAt time.Time `json:"deleted_at"`
}

// ListTrashEntries 只返回软删除的记录。默认查询会自动过滤 deleted_at，
// 所以这里必须显式 Unscoped。
func (a *API) ListTrashEntries(c *gin.Context) {
	q := a.db.Unscoped().Model(&model.Entry{}).Where("deleted_at IS NOT NULL")
	if childID := c.Query("child_id"); childID != "" {
		q = q.Where("child_id = ?", childID)
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取回收站失败")
		return
	}

	limit := 50
	if raw := c.Query("limit"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v > 0 && v <= 200 {
			limit = v
		}
	}
	offset := 0
	if raw := c.Query("offset"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v >= 0 {
			offset = v
		}
	}

	var entries []model.Entry
	if err := q.Order("deleted_at desc").Limit(limit).Offset(offset).Find(&entries).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取回收站失败")
		return
	}

	items := make([]trashedEntry, 0, len(entries))
	for _, entry := range entries {
		items = append(items, trashedEntry{
			Entry:     entry,
			DeletedAt: entry.DeletedAt.Time,
		})
	}
	c.JSON(http.StatusOK, gin.H{
		"items":  items,
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}

// RestoreEntry 恢复软删除记录，不把它当成一次内容修改。
func (a *API) RestoreEntry(c *gin.Context) {
	var entry model.Entry
	if err := a.db.Unscoped().
		Where("id = ? AND deleted_at IS NOT NULL", c.Param("id")).
		First(&entry).Error; err != nil {
		fail(c, http.StatusNotFound, "回收站里没有这条记录")
		return
	}
	// UpdateColumn 不触发 UpdatedAt，恢复记录不应被算成一次内容修改。
	if err := a.db.Unscoped().Model(&model.Entry{}).
		Where("id = ?", entry.ID).
		UpdateColumn("deleted_at", nil).Error; err != nil {
		fail(c, http.StatusInternalServerError, "恢复记录失败")
		return
	}
	if err := a.db.First(&entry, "id = ?", entry.ID).Error; err != nil {
		fail(c, http.StatusInternalServerError, "恢复记录失败")
		return
	}
	c.JSON(http.StatusOK, gin.H{"entry": entry})
}

// PurgeEntry 从回收站彻底删除一条记录。
func (a *API) PurgeEntry(c *gin.Context) {
	result := a.db.Unscoped().
		Where("id = ? AND deleted_at IS NOT NULL", c.Param("id")).
		Delete(&model.Entry{})
	if result.Error != nil {
		fail(c, http.StatusInternalServerError, "彻底删除失败")
		return
	}
	if result.RowsAffected == 0 {
		fail(c, http.StatusNotFound, "回收站里没有这条记录")
		return
	}
	c.Status(http.StatusNoContent)
}
