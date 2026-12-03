package tests

import (
	. "baby-records/api/internal/handler"

	"encoding/json"
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"

	"baby-records/api/internal/config"
	"baby-records/api/internal/middleware"
	"baby-records/api/internal/model"
)

// newTimerTestAPI 创建 timer 接口测试环境：SQLite 临时库、UTC 时区与 gin 测试模式。
func newTimerTestAPI(t *testing.T) (*API, *gorm.DB) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	model.SetLocation(time.UTC)
	t.Cleanup(func() { model.SetLocation(time.Local) })

	db, err := gorm.Open(
		sqlite.Open(filepath.Join(t.TempDir(), "timers.db")),
		&gorm.Config{NowFunc: func() time.Time { return time.Now().UTC() }},
	)
	if err != nil {
		t.Fatalf("open test db: %v", err)
	}
	if err := db.AutoMigrate(&model.Child{}, &model.Timer{}, &model.Entry{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return New(db, &config.Config{}, time.UTC, nil, nil), db
}

// seedChild 写入一个测试用孩子记录。
func seedChild(t *testing.T, db *gorm.DB) {
	t.Helper()
	child := model.Child{ID: "child-1", Name: "小芽", BirthDate: "2026-01-01"}
	if err := db.Create(&child).Error; err != nil {
		t.Fatalf("seed child: %v", err)
	}
}

// actAs 返回中间件，将指定用户注入上下文以模拟登录态。
func actAs(user *model.User) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Set(middleware.UserKey, user)
	}
}

// TestCreateTimerUsesProvidedStartedAt 测试创建计时器时采用请求传入的开始时间，而非服务端当前时间。
func TestCreateTimerUsesProvidedStartedAt(t *testing.T) {
	api, db := newTimerTestAPI(t)
	seedChild(t, db)
	started := time.Now().UTC().Add(-90 * time.Minute).Truncate(time.Second)

	router := gin.New()
	router.Use(actAs(&model.User{ID: "user-1", Role: model.RoleOwner}))
	router.POST("/timers", api.CreateTimer)

	rec := doRequest(
		router,
		http.MethodPost,
		"/timers",
		`{"child_id":"child-1","kind":"sleep","started_at":"`+started.Format(time.RFC3339)+`"}`,
	)
	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body struct {
		Timer          model.Timer `json:"timer"`
		ElapsedSeconds int64       `json:"elapsed_seconds"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !body.Timer.StartedAt.Equal(started) {
		t.Fatalf("started_at = %v, want %v", body.Timer.StartedAt, started)
	}
	// 开始时间按秒截断，故允许约 1 分钟误差。
	if body.ElapsedSeconds < 90*60 || body.ElapsedSeconds > 91*60 {
		t.Fatalf("elapsed_seconds = %d, want about 90 minutes", body.ElapsedSeconds)
	}
}

// TestCreateTimerRejectsFutureStart 测试拒绝未来的开始时间。
func TestCreateTimerRejectsFutureStart(t *testing.T) {
	api, db := newTimerTestAPI(t)
	seedChild(t, db)
	future := time.Now().UTC().Add(time.Hour).Format(time.RFC3339)

	router := gin.New()
	router.Use(actAs(&model.User{ID: "user-1", Role: model.RoleOwner}))
	router.POST("/timers", api.CreateTimer)

	rec := doRequest(
		router,
		http.MethodPost,
		"/timers",
		`{"child_id":"child-1","kind":"sleep","started_at":"`+future+`"}`,
	)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400; body = %s", rec.Code, rec.Body.String())
	}
}

// TestStopTimerUsesProvidedEndTime 测试结束计时器时采用请求传入的实际结束时间，而非当前时间。
func TestStopTimerUsesProvidedEndTime(t *testing.T) {
	api, db := newTimerTestAPI(t)
	started := time.Now().UTC().Add(-2 * time.Hour).Truncate(time.Second)
	timer := model.Timer{
		ChildID:   "child-1",
		Kind:      model.KindSleep,
		Status:    model.TimerStatusRunning,
		StartedAt: started,
		CreatedBy: "user-1",
	}
	if err := db.Create(&timer).Error; err != nil {
		t.Fatal(err)
	}
	// 模拟两小时后才补记结束，但真实结束时间是开始后 80 分钟。
	ended := started.Add(80 * time.Minute)

	router := gin.New()
	router.Use(actAs(&model.User{ID: "user-1", Role: model.RoleOwner}))
	router.POST("/timers/:id/stop", api.StopTimer)

	rec := doRequest(
		router,
		http.MethodPost,
		"/timers/"+timer.ID+"/stop",
		`{"ended_at":"`+ended.Format(time.RFC3339)+`"}`,
	)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body struct {
		Timer model.Timer `json:"timer"`
		Entry model.Entry `json:"entry"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Timer.ElapsedSeconds != 80*60 {
		t.Fatalf("elapsed_seconds = %d, want %d", body.Timer.ElapsedSeconds, 80*60)
	}
	if !body.Entry.StartedAt.Equal(started) {
		t.Fatalf("entry started_at = %v, want %v", body.Entry.StartedAt, started)
	}
	if body.Entry.EndedAt == nil || !body.Entry.EndedAt.Equal(ended) {
		t.Fatalf("entry ended_at = %v, want %v", body.Entry.EndedAt, ended)
	}
	if body.Entry.Source != "timer" {
		t.Fatalf("entry source = %q, want timer", body.Entry.Source)
	}
}

// TestStopTimerDefaultsPausedTimerToPauseTime 测试结束已暂停的计时器时，默认以暂停时刻作为结束时间。
func TestStopTimerDefaultsPausedTimerToPauseTime(t *testing.T) {
	api, db := newTimerTestAPI(t)
	started := time.Now().UTC().Add(-2 * time.Hour).Truncate(time.Second)
	paused := started.Add(time.Hour)
	timer := model.Timer{
		ChildID:        "child-1",
		Kind:           model.KindSleep,
		Status:         model.TimerStatusPaused,
		StartedAt:      started,
		PausedAt:       &paused,
		ElapsedSeconds: 3600,
		CreatedBy:      "user-1",
	}
	if err := db.Create(&timer).Error; err != nil {
		t.Fatal(err)
	}

	router := gin.New()
	router.Use(actAs(&model.User{ID: "user-1", Role: model.RoleOwner}))
	router.POST("/timers/:id/stop", api.StopTimer)

	rec := doRequest(router, http.MethodPost, "/timers/"+timer.ID+"/stop", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body struct {
		Entry model.Entry `json:"entry"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !body.Entry.StartedAt.Equal(started) {
		t.Fatalf("entry started_at = %v, want %v", body.Entry.StartedAt, started)
	}
	if body.Entry.EndedAt == nil || !body.Entry.EndedAt.Equal(paused) {
		t.Fatalf("entry ended_at = %v, want pause time %v", body.Entry.EndedAt, paused)
	}
}

// TestStopTimerRejectsEndBeforeStart 测试拒绝早于开始时间的结束时间。
func TestStopTimerRejectsEndBeforeStart(t *testing.T) {
	api, db := newTimerTestAPI(t)
	started := time.Now().UTC().Add(-30 * time.Minute).Truncate(time.Second)
	timer := model.Timer{
		ChildID:   "child-1",
		Kind:      model.KindSleep,
		Status:    model.TimerStatusRunning,
		StartedAt: started,
		CreatedBy: "user-1",
	}
	if err := db.Create(&timer).Error; err != nil {
		t.Fatal(err)
	}

	router := gin.New()
	router.Use(actAs(&model.User{ID: "user-1", Role: model.RoleOwner}))
	router.POST("/timers/:id/stop", api.StopTimer)

	rec := doRequest(
		router,
		http.MethodPost,
		"/timers/"+timer.ID+"/stop",
		`{"ended_at":"`+started.Add(-time.Minute).Format(time.RFC3339)+`"}`, // 结束时间比开始时间早 1 分钟,
	)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400; body = %s", rec.Code, rec.Body.String())
	}
}
