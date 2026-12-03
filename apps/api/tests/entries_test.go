package tests

import (
	. "baby-records/api/internal/handler"

	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"

	"baby-records/api/internal/config"
	"baby-records/api/internal/model"
)

// newEntryTestAPI 创建 entry 接口测试环境：SQLite 临时库、UTC 时区与 gin 测试模式。
func newEntryTestAPI(t *testing.T) (*API, *gorm.DB) {
	t.Helper()
	gin.SetMode(gin.TestMode)

	db, err := gorm.Open(
		sqlite.Open(filepath.Join(t.TempDir(), "entries.db")),
		&gorm.Config{NowFunc: func() time.Time { return time.Now().UTC() }},
	)
	if err != nil {
		t.Fatalf("open test db: %v", err)
	}
	if err := db.AutoMigrate(&model.Entry{}); err != nil {
		t.Fatalf("migrate entries: %v", err)
	}
	return New(db, &config.Config{}, time.UTC, nil, nil), db
}

// seedEntry 写入一条记录，未指定字段用默认值补齐，并返回落库后的记录。
func seedEntry(t *testing.T, db *gorm.DB, entry model.Entry) model.Entry {
	t.Helper()
	if entry.ChildID == "" {
		entry.ChildID = "child-1"
	}
	if entry.Kind == "" {
		entry.Kind = model.KindFeeding
	}
	if entry.StartedAt.IsZero() {
		entry.StartedAt = time.Now().UTC().Add(-time.Hour)
	}
	if entry.Data == nil {
		entry.Data = model.JSONMap{}
	}
	if entry.CreatedBy == "" {
		entry.CreatedBy = "user-1"
	}
	if err := db.Create(&entry).Error; err != nil {
		t.Fatalf("seed entry: %v", err)
	}
	return entry
}

// doRequest 向路由发出一次请求并返回响应记录；body 非空时自动设置 JSON 头。
func doRequest(router http.Handler, method, path, body string) *httptest.ResponseRecorder {
	var reader io.Reader
	if body != "" {
		reader = strings.NewReader(body)
	}
	req := httptest.NewRequest(method, path, reader)
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	return rec
}

// decodeEntry 从响应中解析出 entry 字段。
func decodeEntry(t *testing.T, rec *httptest.ResponseRecorder) model.Entry {
	t.Helper()
	var body struct {
		Entry model.Entry `json:"entry"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode entry: %v (%s)", err, rec.Body.String())
	}
	return body.Entry
}

// TestMeasurementError 测试测量值校验：拦截异常头围，放行合理数值与非测量类记录。
func TestMeasurementError(t *testing.T) {
	tests := []struct {
		name    string
		kind    string
		data    model.JSONMap
		amount  float64
		unit    string
		wantErr bool
	}{
		{
			name:    "impossible head circumference", // 9.3 cm 头围明显不合理
			kind:    model.KindMeasurement,
			data:    model.JSONMap{"measurement": "head_circumference"},
			amount:  9.3,
			unit:    "cm",
			wantErr: true,
		},
		{
			name:   "normal newborn head circumference",
			kind:   model.KindMeasurement,
			data:   model.JSONMap{"measurement": "head_circumference"},
			amount: 33.9,
			unit:   "cm",
		},
		{
			name:   "weight entered in grams",
			kind:   model.KindMeasurement,
			data:   model.JSONMap{"measurement": "weight"},
			amount: 3500,
			unit:   "g",
		},
		{
			name:   "feeding is not validated as measurement", // 非测量类记录不参与校验
			kind:   model.KindFeeding,
			data:   model.JSONMap{"type": "formula"},
			amount: 9.3,
			unit:   "ml",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			amount := tt.amount
			got := MeasurementError(tt.kind, tt.data, &amount, tt.unit)
			if (got != "") != tt.wantErr {
				t.Fatalf("MeasurementError() = %q, wantErr %v", got, tt.wantErr)
			}
		})
	}
}

// TestUpdateEntryClearsNullableFieldsAndBumpsUpdatedAt 测试显式传 null 可清空可空字段并刷新 updated_at。
func TestUpdateEntryClearsNullableFieldsAndBumpsUpdatedAt(t *testing.T) {
	api, db := newEntryTestAPI(t)
	amount := 90.0
	start := time.Now().UTC().Add(-90 * time.Minute)
	end := start.Add(15 * time.Minute)
	entry := seedEntry(t, db, model.Entry{
		Kind:      model.KindFeeding,
		StartedAt: start,
		EndedAt:   &end,
		Amount:    &amount,
		Unit:      "ml",
		Note:      "原始备注",
	})

	// 等待片刻，确保 updated_at 严格晚于创建时间。
	time.Sleep(10 * time.Millisecond)

	router := gin.New()
	router.PATCH("/entries/:id", api.UpdateEntry)
	rec := doRequest(
		router,
		http.MethodPatch,
		"/entries/"+entry.ID,
		`{"note":"改过的备注","ended_at":null,"amount":null}`,
	)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	updated := decodeEntry(t, rec)
	if updated.Note != "改过的备注" {
		t.Fatalf("note = %q", updated.Note)
	}
	if updated.EndedAt != nil {
		t.Fatalf("ended_at should be cleared, got %v", updated.EndedAt)
	}
	if updated.Amount != nil {
		t.Fatalf("amount should be cleared, got %v", *updated.Amount)
	}
	if !updated.UpdatedAt.After(entry.UpdatedAt) {
		t.Fatalf("updated_at = %v, want after %v", updated.UpdatedAt, entry.UpdatedAt)
	}
}

// TestUpdateEntryRejectsClearingRequiredEnd 测试睡眠记录不允许清空必填的结束时间，且校验失败不落库。
func TestUpdateEntryRejectsClearingRequiredEnd(t *testing.T) {
	api, db := newEntryTestAPI(t)
	start := time.Now().UTC().Add(-45 * time.Minute)
	end := start.Add(30 * time.Minute)
	entry := seedEntry(t, db, model.Entry{
		Kind:      model.KindSleep,
		StartedAt: start,
		EndedAt:   &end,
	})

	router := gin.New()
	router.PATCH("/entries/:id", api.UpdateEntry)
	rec := doRequest(
		router,
		http.MethodPatch,
		"/entries/"+entry.ID,
		`{"ended_at":null}`,
	)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400; body = %s", rec.Code, rec.Body.String())
	}

	var stored model.Entry
	if err := db.First(&stored, "id = ?", entry.ID).Error; err != nil {
		t.Fatal(err)
	}
	if stored.EndedAt == nil {
		t.Fatal("ended_at was cleared even though validation failed")
	}
}

// TestEntryTrashLifecycle 测试软删除、回收站查询、恢复、彻底删除与重复清除的完整生命周期。
func TestEntryTrashLifecycle(t *testing.T) {
	api, db := newEntryTestAPI(t)
	entry := seedEntry(t, db, model.Entry{
		Kind: model.KindNote,
		Note: "准备删除",
	})
	updatedBefore := entry.UpdatedAt

	router := gin.New()
	router.GET("/entries", api.ListEntries)
	router.GET("/entries/trash", api.ListTrashEntries)
	router.DELETE("/entries/:id", api.DeleteEntry)
	router.POST("/entries/:id/restore", api.RestoreEntry)
	router.DELETE("/entries/:id/purge", api.PurgeEntry)

	if rec := doRequest(router, http.MethodDelete, "/entries/"+entry.ID, ""); rec.Code != http.StatusNoContent {
		t.Fatalf("delete status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if err := db.First(&model.Entry{}, "id = ?", entry.ID).Error; !errors.Is(err, gorm.ErrRecordNotFound) {
		t.Fatalf("soft-deleted entry should be hidden from default queries, err = %v", err)
	}

	rec := doRequest(router, http.MethodGet, "/entries", "")
	var list struct {
		Items []model.Entry `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatalf("decode entries: %v", err)
	}
	if len(list.Items) != 0 {
		t.Fatalf("active entries = %d, want 0", len(list.Items))
	}

	rec = doRequest(router, http.MethodGet, "/entries/trash?child_id=child-1", "")
	var trash struct {
		Items []TrashedEntry `json:"items"`
		Total int64          `json:"total"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &trash); err != nil {
		t.Fatalf("decode trash: %v (%s)", err, rec.Body.String())
	}
	if trash.Total != 1 || len(trash.Items) != 1 {
		t.Fatalf("trash total = %d, items = %d, want 1", trash.Total, len(trash.Items))
	}
	if trash.Items[0].ID != entry.ID || trash.Items[0].Note != "准备删除" {
		t.Fatalf("unexpected trash item: %+v", trash.Items[0])
	}
	if trash.Items[0].DeletedAt.IsZero() {
		t.Fatal("trash item deleted_at is zero")
	}

	rec = doRequest(router, http.MethodPost, "/entries/"+entry.ID+"/restore", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("restore status = %d, body = %s", rec.Code, rec.Body.String())
	}
	restored := decodeEntry(t, rec)
	if restored.Note != "准备删除" {
		t.Fatalf("restored note = %q", restored.Note)
	}
	// 恢复操作不应改动原始的 updated_at。
	if !restored.UpdatedAt.Equal(updatedBefore) {
		t.Fatalf("restore should not change updated_at: %v != %v", restored.UpdatedAt, updatedBefore)
	}
	if err := db.First(&model.Entry{}, "id = ?", entry.ID).Error; err != nil {
		t.Fatalf("restored entry should be visible: %v", err)
	}

	if rec := doRequest(router, http.MethodDelete, "/entries/"+entry.ID, ""); rec.Code != http.StatusNoContent {
		t.Fatalf("second delete status = %d", rec.Code)
	}
	if rec := doRequest(router, http.MethodDelete, "/entries/"+entry.ID+"/purge", ""); rec.Code != http.StatusNoContent {
		t.Fatalf("purge status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if err := db.Unscoped().First(&model.Entry{}, "id = ?", entry.ID).Error; !errors.Is(err, gorm.ErrRecordNotFound) {
		t.Fatalf("entry should be permanently deleted, err = %v", err)
	}
	if rec := doRequest(router, http.MethodDelete, "/entries/"+entry.ID+"/purge", ""); rec.Code != http.StatusNotFound {
		t.Fatalf("second purge status = %d, want 404", rec.Code)
	}
}

// TestListTrashEntriesFiltersByChild 测试回收站列表按 child_id 过滤，只返回指定孩子的记录。
func TestListTrashEntriesFiltersByChild(t *testing.T) {
	api, db := newEntryTestAPI(t)
	first := seedEntry(t, db, model.Entry{ChildID: "child-1", Kind: model.KindNote, Note: "一号"})
	second := seedEntry(t, db, model.Entry{ChildID: "child-2", Kind: model.KindNote, Note: "二号"})
	for _, entry := range []model.Entry{first, second} {
		if err := db.Delete(&entry).Error; err != nil {
			t.Fatal(err)
		}
	}

	router := gin.New()
	router.GET("/entries/trash", api.ListTrashEntries)
	rec := doRequest(router, http.MethodGet, "/entries/trash?child_id=child-2", "")
	var trash struct {
		Items []TrashedEntry `json:"items"`
		Total int64          `json:"total"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &trash); err != nil {
		t.Fatalf("decode trash: %v", err)
	}
	if trash.Total != 1 || len(trash.Items) != 1 || trash.Items[0].ID != second.ID {
		t.Fatalf("unexpected trash result: %+v", trash)
	}
	if trash.Items[0].ChildID != "child-2" {
		t.Fatalf("child_id = %q", trash.Items[0].ChildID)
	}
}

// TestNullableUpdateFieldsDistinguishNullFromMissing 测试更新请求中「字段缺失」与「显式 null」的区分。
func TestNullableUpdateFieldsDistinguishNullFromMissing(t *testing.T) {
	var req EntryUpdateRequest
	if err := json.Unmarshal(
		[]byte(`{"note":"只改备注"}`),
		&req,
	); err != nil {
		t.Fatal(err)
	}
	if req.EndedAt.Set || req.Amount.Set {
		t.Fatal("missing fields should not be marked as set")
	}
	if err := json.Unmarshal(
		[]byte(`{"ended_at":null,"amount":null}`),
		&req,
	); err != nil {
		t.Fatal(err)
	}
	if !req.EndedAt.Set || req.EndedAt.Value != nil {
		t.Fatal("explicit null ended_at should be set and nil")
	}
	if !req.Amount.Set || req.Amount.Value != nil {
		t.Fatal("explicit null amount should be set and nil")
	}
}

// TestListEntriesSearch 测试搜索：备注、数值、类型（含大小写）与本地日期均可命中。
func TestListEntriesSearch(t *testing.T) {
	api, db := newEntryTestAPI(t)
	amount := 90.0
	seedEntry(t, db, model.Entry{
		Kind:      model.KindFeeding,
		StartedAt: time.Date(2026, 11, 23, 2, 0, 0, 0, time.UTC),
		LocalDate: "2026-11-23",
		Amount:    &amount,
		Unit:      "ml",
		Data:      model.JSONMap{"type": "formula", "method": "bottle"},
		Note:      "夜里加了一次",
	})
	seedEntry(t, db, model.Entry{
		Kind:      model.KindNote,
		StartedAt: time.Date(2026, 11, 24, 9, 0, 0, 0, time.UTC),
		LocalDate: "2026-11-24",
		Note:      "第一次笑出声",
	})

	router := gin.New()
	router.GET("/entries", api.ListEntries)

	cases := []struct {
		query string
		want  int
	}{
		{"第一次笑", 1},
		{"夜里", 1},
		{"90", 1},
		{"formula", 1},
		{"FORMULA", 1},    // 大小写不敏感
		{"2026-11-23", 1}, // 按本地日期检索
		{"不存在", 0},
	}
	for _, tc := range cases {
		rec := doRequest(router, http.MethodGet, "/entries?q="+url.QueryEscape(tc.query), "")
		if rec.Code != http.StatusOK {
			t.Fatalf("q=%q status = %d, body = %s", tc.query, rec.Code, rec.Body.String())
		}
		var body struct {
			Items []model.Entry `json:"items"`
			Total int64         `json:"total"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("q=%q decode: %v", tc.query, err)
		}
		if len(body.Items) != tc.want || int(body.Total) != tc.want {
			t.Fatalf("q=%q got %d items (total %d), want %d", tc.query, len(body.Items), body.Total, tc.want)
		}
	}
}
