package tests

import (
	. "baby-records/api/internal/handler"

	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"baby-records/api/internal/model"
)

// TestEstimateBreastfeedAmount 测试亲喂量估算：按月龄分档的每分钟毫升数，含负值归零与单次封顶。
func TestEstimateBreastfeedAmount(t *testing.T) {
	cases := []struct {
		minutes int
		ageDays int
		want    float64
	}{
		{0, 60, 0},
		{-10, 60, 0},    // 负时长按 0 处理
		{10, 3, 15},     // 初乳期：1.5 ml/min
		{20, 20, 60},    // 7–30 天：3 ml/min
		{20, 60, 80},    // 1–3 月龄：4 ml/min
		{20, 120, 100},  // 3–6 月龄：5 ml/min
		{20, 300, 90},   // 6–12 月龄：4.5 ml/min
		{20, 400, 70},   // 一岁以上：3.5 ml/min
		{200, 400, 240}, // 单次喂养封顶
	}
	for _, tc := range cases {
		if got := EstimateBreastfeedAmount(tc.minutes, tc.ageDays); got != tc.want {
			t.Fatalf("EstimateBreastfeedAmount(%d min, %d days) = %v, want %v",
				tc.minutes, tc.ageDays, got, tc.want)
		}
	}
}

// TestReportsBreastfeedEstimateToggle 测试估算开关：默认无奶量，开启后按分钟与月龄估算并进入各项统计。
func TestReportsBreastfeedEstimateToggle(t *testing.T) {
	api, db := newReportTestAPI(t)

	now := time.Now().In(time.UTC)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	// 60 天月龄按 4 ml/min 估算，20 分钟即 80 ml。
	birth := today.AddDate(0, 0, -60).Format("2006-01-02")
	if err := db.Model(&model.Child{}).Where("id = ?", "child-1").
		Update("birth_date", birth).Error; err != nil {
		t.Fatalf("update child birth date: %v", err)
	}

	start := today.Add(10 * time.Hour)
	end := start.Add(20 * time.Minute)
	seedEntry(t, db, model.Entry{
		Kind:      model.KindFeeding,
		StartedAt: start,
		EndedAt:   &end,
		Data:      model.JSONMap{"type": "breast milk", "method": "both breasts"},
	})
	prevStart := start.AddDate(0, 0, -1)
	prevEnd := prevStart.Add(20 * time.Minute)
	seedEntry(t, db, model.Entry{
		Kind:      model.KindFeeding,
		StartedAt: prevStart,
		EndedAt:   &prevEnd,
		Data:      model.JSONMap{"type": "breast milk", "method": "both breasts"},
	})

	router := gin.New()
	router.GET("/reports", api.Reports)
	date := today.Format("2006-01-02")

	decode := func() ReportsResponse {
		t.Helper()
		rec := doRequest(router, http.MethodGet, "/reports?child_id=child-1&from="+date+"&to="+date, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var body ReportsResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("decode reports: %v", err)
		}
		return body
	}

	// 默认关闭估算：亲喂没有实测奶量。
	body := decode()
	if body.Feeding.Amount != 0 || body.Feeding.EstimatedAmount != 0 {
		t.Fatalf("feeding without prediction = %+v, want no amount", body.Feeding)
	}

	if err := db.Create(&model.Setting{Key: SettingBreastfeedPrediction, Value: "true"}).Error; err != nil {
		t.Fatalf("enable prediction: %v", err)
	}

	body = decode()
	if body.Feeding.Amount != 80 || body.Feeding.EstimatedAmount != 80 || body.Feeding.EstimatedCount != 1 {
		t.Fatalf("feeding with prediction = %+v, want 80 ml estimated", body.Feeding)
	}
	if body.Feeding.AmountCount != 1 || body.Feeding.AvgAmount != 80 {
		t.Fatalf("amount count/average = %d/%v, want 1/80", body.Feeding.AmountCount, body.Feeding.AvgAmount)
	}
	if len(body.Daily) != 1 || body.Daily[0].FeedingAmount != 80 || body.Daily[0].FeedingEstimatedAmount != 80 {
		t.Fatalf("daily = %+v, want today 80 ml with 80 estimated", body.Daily)
	}
	if len(body.Compare.PreviousDaily) != 1 || body.Compare.PreviousDaily[0].FeedingAmount != 80 {
		t.Fatalf("previous daily = %+v, want yesterday 80 ml", body.Compare.PreviousDaily)
	}
	if len(body.Compare.CurrentHours) != 24 || body.Compare.CurrentHours[10].FeedingAmount != 80 {
		t.Fatalf("current hour 10 = %+v, want 80 ml", body.Compare.CurrentHours)
	}
	if len(body.Compare.PreviousHours) != 24 || body.Compare.PreviousHours[10].FeedingAmount != 80 {
		t.Fatalf("previous hour 10 = %+v, want 80 ml", body.Compare.PreviousHours)
	}
}

// TestSummaryBreastfeedEstimate 测试摘要在开启估算后展示当日亲喂估算奶量与设置项。
func TestSummaryBreastfeedEstimate(t *testing.T) {
	api, db := newReportTestAPI(t)

	now := time.Now().In(time.UTC)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	birth := today.AddDate(0, 0, -60).Format("2006-01-02")
	if err := db.Model(&model.Child{}).Where("id = ?", "child-1").
		Update("birth_date", birth).Error; err != nil {
		t.Fatalf("update child birth date: %v", err)
	}
	if err := db.Create(&model.Setting{Key: SettingBreastfeedPrediction, Value: "true"}).Error; err != nil {
		t.Fatalf("enable prediction: %v", err)
	}

	start := today.Add(9 * time.Hour)
	end := start.Add(20 * time.Minute)
	seedEntry(t, db, model.Entry{
		Kind:      model.KindFeeding,
		StartedAt: start,
		EndedAt:   &end,
		Data:      model.JSONMap{"type": "breast milk", "method": "left breast"},
	})

	router := gin.New()
	router.GET("/summary", api.Summary)
	rec := doRequest(router, http.MethodGet, "/summary", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body struct {
		Today struct {
			FeedingAmount          float64 `json:"feeding_amount"`
			FeedingEstimatedAmount float64 `json:"feeding_estimated_amount"`
		} `json:"today"`
		Settings FamilySettings `json:"settings"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode summary: %v", err)
	}
	if body.Today.FeedingAmount != 80 || body.Today.FeedingEstimatedAmount != 80 {
		t.Fatalf("today feeding = %+v, want 80 ml estimated", body.Today)
	}
	if !body.Settings.BreastfeedPrediction {
		t.Fatalf("settings = %+v, want prediction enabled", body.Settings)
	}
}

// TestUpdateSettings 测试设置项更新：开启、关闭与空请求被拒。
func TestUpdateSettings(t *testing.T) {
	api, db := newReportTestAPI(t)

	router := gin.New()
	router.GET("/settings", api.Settings)
	router.PATCH("/settings", api.UpdateSettings)

	rec := doRequest(router, http.MethodPatch, "/settings", `{"breastfeed_prediction":true}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("enable status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var body struct {
		Settings FamilySettings `json:"settings"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode settings: %v", err)
	}
	if !body.Settings.BreastfeedPrediction {
		t.Fatalf("settings = %+v, want enabled", body.Settings)
	}
	var saved model.Setting
	if err := db.First(&saved, "key = ?", SettingBreastfeedPrediction).Error; err != nil {
		t.Fatalf("read saved setting: %v", err)
	}
	if saved.Value != "true" {
		t.Fatalf("saved value = %q, want true", saved.Value)
	}

	rec = doRequest(router, http.MethodPatch, "/settings", `{"breastfeed_prediction":false}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("disable status = %d, body = %s", rec.Code, rec.Body.String())
	}
	rec = doRequest(router, http.MethodGet, "/settings", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("get settings status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode settings: %v", err)
	}
	if body.Settings.BreastfeedPrediction {
		t.Fatalf("settings after disable = %+v, want disabled", body.Settings)
	}

	rec = doRequest(router, http.MethodPatch, "/settings", `{}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("empty update status = %d, want 400", rec.Code)
	}
}
