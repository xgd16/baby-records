package handler

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"baby-records/api/internal/middleware"
	"baby-records/api/internal/model"
)

// timerRequest 是创建计时器的请求。
type timerRequest struct {
	ChildID string `json:"child_id" binding:"required"`
	Kind    string `json:"kind" binding:"required"`
	// StartedAt 可选，用来补记「其实已经睡了」的时间；为空表示现在开始。
	StartedAt *time.Time `json:"started_at"`
	Note      string     `json:"note"`
}

// timerStopRequest 是结束计时器并生成记录时附带的数据。
type timerStopRequest struct {
	EndedAt time.Time     `json:"ended_at"`
	Amount  *float64      `json:"amount"`
	Unit    string        `json:"unit"`
	Data    model.JSONMap `json:"data"`
	Note    string        `json:"note"`
}

// validTimerKind 判断该记录类型是否支持计时器。
func validTimerKind(kind string) bool {
	switch kind {
	case model.KindFeeding, model.KindSleep, model.KindTummyTime, model.KindPumping:
		return true
	default:
		return false
	}
}

// ListTimers 列出运行中和已暂停的计时器，并附带已计时秒数。
func (a *API) ListTimers(c *gin.Context) {
	childID := c.Query("child_id")
	q := a.db.Model(&model.Timer{}).Where("status IN ?", []string{model.TimerStatusRunning, model.TimerStatusPaused})
	if childID != "" {
		q = q.Where("child_id = ?", childID)
	}

	var timers []model.Timer
	if err := q.Order("created_at asc").Find(&timers).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取计时器失败")
		return
	}

	now := time.Now().UTC()
	items := make([]gin.H, 0, len(timers))
	for _, t := range timers {
		item := gin.H{
			"timer":           t,
			"elapsed_seconds": t.CurrentElapsed(now),
		}
		items = append(items, item)
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// CreateTimer 为宝宝创建计时器；同一宝宝同时只能有一个运行中或暂停的计时器。
func (a *API) CreateTimer(c *gin.Context) {
	user := middleware.CurrentUser(c)
	if user == nil {
		fail(c, http.StatusUnauthorized, "未登录")
		return
	}
	var req timerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请填写计时器信息")
		return
	}
	if !validTimerKind(req.Kind) {
		fail(c, http.StatusBadRequest, "该类型暂不支持计时器")
		return
	}
	var child model.Child
	if err := a.db.First(&child, "id = ?", req.ChildID).Error; err != nil {
		fail(c, http.StatusBadRequest, "宝宝不存在")
		return
	}

	var active int64
	if err := a.db.Model(&model.Timer{}).Where("child_id = ? AND status IN ?", req.ChildID, []string{model.TimerStatusRunning, model.TimerStatusPaused}).Count(&active).Error; err != nil {
		fail(c, http.StatusInternalServerError, "检查计时器失败")
		return
	}
	if active > 0 {
		fail(c, http.StatusBadRequest, "当前宝宝已有进行中的计时器")
		return
	}

	now := time.Now().UTC()
	startedAt := now
	if req.StartedAt != nil && !req.StartedAt.IsZero() {
		startedAt = req.StartedAt.UTC()
		if startedAt.After(now.Add(5 * time.Minute)) {
			fail(c, http.StatusBadRequest, "开始时间不能在未来")
			return
		}
		if now.Sub(startedAt) > 24*time.Hour {
			fail(c, http.StatusBadRequest, "最多只能补记 24 小时内的计时")
			return
		}
	}
	timer := model.Timer{
		ChildID:   req.ChildID,
		Kind:      req.Kind,
		Status:    model.TimerStatusRunning,
		StartedAt: startedAt,
		Note:      req.Note,
		CreatedBy: user.ID,
	}
	if err := a.db.Create(&timer).Error; err != nil {
		fail(c, http.StatusInternalServerError, "创建计时器失败")
		return
	}
	c.JSON(http.StatusCreated, gin.H{"timer": timer, "elapsed_seconds": timer.CurrentElapsed(time.Now().UTC())})
}

// PauseTimer 暂停计时器，并把已流逝时间累加到 ElapsedSeconds。
func (a *API) PauseTimer(c *gin.Context) {
	var timer model.Timer
	if err := a.db.First(&timer, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "计时器不存在")
		return
	}
	if timer.Status != model.TimerStatusRunning {
		fail(c, http.StatusBadRequest, "只能暂停正在进行的计时器")
		return
	}
	now := time.Now().UTC()
	timer.ElapsedSeconds += int64(now.Sub(timer.StartedAt).Seconds())
	if timer.ElapsedSeconds < 0 {
		timer.ElapsedSeconds = 0
	}
	pause := now
	timer.PausedAt = &pause
	timer.Status = model.TimerStatusPaused
	if err := a.db.Save(&timer).Error; err != nil {
		fail(c, http.StatusInternalServerError, "暂停计时器失败")
		return
	}
	c.JSON(http.StatusOK, gin.H{"timer": timer, "elapsed_seconds": timer.CurrentElapsed(time.Now().UTC())})
}

// ResumeTimer 继续已暂停的计时器，重新开始一个新的计时段。
func (a *API) ResumeTimer(c *gin.Context) {
	var timer model.Timer
	if err := a.db.First(&timer, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "计时器不存在")
		return
	}
	if timer.Status != model.TimerStatusPaused {
		fail(c, http.StatusBadRequest, "只能继续已暂停的计时器")
		return
	}
	now := time.Now().UTC()
	timer.StartedAt = now
	timer.PausedAt = nil
	timer.Status = model.TimerStatusRunning
	if err := a.db.Save(&timer).Error; err != nil {
		fail(c, http.StatusInternalServerError, "继续计时器失败")
		return
	}
	c.JSON(http.StatusOK, gin.H{"timer": timer, "elapsed_seconds": timer.CurrentElapsed(time.Now().UTC())})
}

// StopTimer 结束计时器，并在事务中把它转换成一条记录。
func (a *API) StopTimer(c *gin.Context) {
	user := middleware.CurrentUser(c)
	if user == nil {
		fail(c, http.StatusUnauthorized, "未登录")
		return
	}
	var timer model.Timer
	if err := a.db.First(&timer, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "计时器不存在")
		return
	}
	if timer.Status == model.TimerStatusStopped {
		fail(c, http.StatusBadRequest, "计时器已结束")
		return
	}
	if timer.ConvertedEntryID != nil {
		fail(c, http.StatusBadRequest, "计时器已转成记录")
		return
	}

	var req timerStopRequest
	_ = c.ShouldBindJSON(&req)

	now := time.Now().UTC()
	endedAt := now
	if !req.EndedAt.IsZero() {
		endedAt = req.EndedAt.UTC()
	} else if timer.Status == model.TimerStatusPaused && timer.PausedAt != nil {
		// 暂停本身就代表「这一刻结束了」，默认按暂停时间收尾。
		endedAt = *timer.PausedAt
	}
	if endedAt.After(now.Add(5 * time.Minute)) {
		fail(c, http.StatusBadRequest, "结束时间不能在未来")
		return
	}

	// 忘记点结束时，实际结束时间可能早于现在。这里按用户选择的时间计算时长，
	// 而不是先算到现在再把开始时间整体平移。
	reference := timer.StartedAt
	if timer.Status == model.TimerStatusPaused && timer.PausedAt != nil {
		reference = *timer.PausedAt
	}
	if endedAt.Before(reference) {
		fail(c, http.StatusBadRequest, "结束时间必须晚于开始时间")
		return
	}

	if timer.Status == model.TimerStatusRunning && timer.PausedAt == nil {
		timer.ElapsedSeconds += int64(endedAt.Sub(timer.StartedAt).Seconds())
	}
	if timer.ElapsedSeconds < 1 {
		// 秒级截断可能把「立刻结束」算成 0，补 1 秒保证记录合法。
		timer.ElapsedSeconds = 1
	}
	timer.Status = model.TimerStatusStopped
	timer.PausedAt = nil

	startedAt := endedAt.Add(-time.Duration(timer.ElapsedSeconds) * time.Second)

	data := req.Data
	if data == nil {
		data = model.JSONMap{}
	}
	if timer.Kind == model.KindSleep {
		if _, ok := data["nap"]; !ok {
			data["nap"] = startedAt.In(model.Location()).Hour() < 18
		}
	}

	note := req.Note
	if note == "" {
		note = timer.Note
	}

	var entry model.Entry
	err := a.db.Transaction(func(tx *gorm.DB) error {
		entry = model.Entry{
			ChildID:   timer.ChildID,
			Kind:      timer.Kind,
			StartedAt: startedAt,
			EndedAt:   &endedAt,
			Amount:    req.Amount,
			Unit:      req.Unit,
			Data:      data,
			Note:      note,
			Source:    "timer",
			CreatedBy: user.ID,
		}
		if entry.Unit == "" && (timer.Kind == model.KindFeeding || timer.Kind == model.KindPumping) {
			entry.Unit = "ml"
		}
		if msg := validateEntry(entry.Kind, entry.StartedAt, entry.EndedAt); msg != "" {
			return &httpError{status: http.StatusBadRequest, msg: msg}
		}
		if err := tx.Create(&entry).Error; err != nil {
			return err
		}
		timer.ConvertedEntryID = &entry.ID
		if err := tx.Save(&timer).Error; err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		if he, ok := err.(*httpError); ok {
			fail(c, he.status, he.msg)
			return
		}
		fail(c, http.StatusInternalServerError, "保存计时器记录失败")
		return
	}

	c.JSON(http.StatusOK, gin.H{"timer": timer, "entry": entry, "elapsed_seconds": timer.CurrentElapsed(time.Now().UTC())})
}

// DiscardTimer 放弃尚未结束的计时器，不生成记录。
func (a *API) DiscardTimer(c *gin.Context) {
	var timer model.Timer
	if err := a.db.First(&timer, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "计时器不存在")
		return
	}
	if timer.Status == model.TimerStatusStopped {
		fail(c, http.StatusBadRequest, "计时器已结束")
		return
	}
	if err := a.db.Delete(&timer).Error; err != nil {
		fail(c, http.StatusInternalServerError, "放弃计时器失败")
		return
	}
	c.Status(http.StatusNoContent)
}

// httpError 在事务内部携带校验失败的 HTTP 状态码返回。
type httpError struct {
	status int
	msg    string
}

// Error 返回错误文案。
func (e *httpError) Error() string {
	return e.msg
}
