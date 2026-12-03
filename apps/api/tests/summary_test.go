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

// TestSummaryIncludesFeedingPrediction 测试摘要返回按固定 150 分钟间隔推算的下次喂养预测。
func TestSummaryIncludesFeedingPrediction(t *testing.T) {
	api, db := newReportTestAPI(t)

	now := time.Now().In(time.UTC)
	// 造 5 次等间隔喂养，使间隔中位数稳定为 150 分钟。
	for i := 5; i >= 1; i-- {
		seedEntry(t, db, model.Entry{
			Kind:      model.KindFeeding,
			StartedAt: now.Add(-time.Duration(i) * 150 * time.Minute),
			Data:      model.JSONMap{"type": "formula", "method": "bottle"},
		})
	}

	router := gin.New()
	router.GET("/summary", api.Summary)
	rec := doRequest(router, http.MethodGet, "/summary", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body struct {
		Prediction *FeedingPrediction `json:"feeding_prediction"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode summary: %v", err)
	}
	if body.Prediction == nil {
		t.Fatal("feeding_prediction = nil, want an estimate")
	}
	if body.Prediction.ExpectedIntervalMinutes != 150 {
		t.Fatalf("expected_interval_minutes = %d, want 150",
			body.Prediction.ExpectedIntervalMinutes)
	}
	// 至少 4 个间隔样本才足以推算。
	if body.Prediction.SampleSize < 4 {
		t.Fatalf("sample_size = %d, want at least 4", body.Prediction.SampleSize)
	}
}

// TestSummaryIncludesMedicationOptions 测试摘要按药品名与剂量聚合用药选项并统计次数。
func TestSummaryIncludesMedicationOptions(t *testing.T) {
	api, db := newReportTestAPI(t)

	now := time.Now().In(time.UTC)
	one, two := 1.0, 2.0
	// 两次「维生素Ad 1 片」应聚合为 count=2；无名称的记录应被忽略。
	for i := 0; i < 2; i++ {
		seedEntry(t, db, model.Entry{
			Kind:      model.KindMedication,
			StartedAt: now.Add(-time.Duration(i+1) * time.Hour),
			Amount:    &one,
			Unit:      "tablets",
			Data:      model.JSONMap{"name": "维生素Ad"},
		})
	}
	seedEntry(t, db, model.Entry{
		Kind:      model.KindMedication,
		StartedAt: now.Add(-30 * time.Minute),
		Amount:    &two,
		Unit:      "tablets",
		Data:      model.JSONMap{"name": "维生素D"},
	})
	seedEntry(t, db, model.Entry{
		Kind:      model.KindMedication,
		StartedAt: now.Add(-15 * time.Minute),
		Amount:    &one,
		Unit:      "tablets",
		Data:      model.JSONMap{},
	})

	router := gin.New()
	router.GET("/summary", api.Summary)
	rec := doRequest(router, http.MethodGet, "/summary", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body struct {
		Medications []MedicationOption `json:"medications"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode summary: %v", err)
	}
	if len(body.Medications) != 2 {
		t.Fatalf("medications = %+v, want 2 options", body.Medications)
	}
	first := body.Medications[0]
	if first.Name != "维生素Ad" || first.Amount != 1 || first.Unit != "tablets" || first.Count != 2 {
		t.Fatalf("first medication = %+v, want 维生素Ad 1 tablets x2", first)
	}
	if body.Medications[1].Name != "维生素D" || body.Medications[1].Count != 1 {
		t.Fatalf("second medication = %+v, want 维生素D x1", body.Medications[1])
	}
}

// TestSummaryIncludesBathCountAndLast 测试当日洗澡次数、喂养量，以及各类记录的最近一条。
func TestSummaryIncludesBathCountAndLast(t *testing.T) {
	api, db := newReportTestAPI(t)

	now := time.Now().In(time.UTC)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	latest := seedEntry(t, db, model.Entry{
		Kind:      model.KindBath,
		StartedAt: today.Add(9 * time.Hour),
		Data:      model.JSONMap{"type": "tub", "water_temp": 38},
	})
	seedEntry(t, db, model.Entry{
		Kind:      model.KindBath,
		StartedAt: today.Add(8 * time.Hour),
		Data:      model.JSONMap{"type": "shower"},
	})
	// 昨天的洗澡记录不应计入当日次数。
	seedEntry(t, db, model.Entry{
		Kind:      model.KindBath,
		StartedAt: today.AddDate(0, 0, -1).Add(9 * time.Hour),
		Data:      model.JSONMap{"type": "tub"},
	})
	seedEntry(t, db, model.Entry{
		Kind:      model.KindFeeding,
		StartedAt: today.Add(10 * time.Hour),
		Data: model.JSONMap{
			"type":           "breast milk",
			"method":         "both breasts",
			"formula_amount": 60.0,
			"formula_unit":   "ml",
		},
	})
	solidDiaper := seedEntry(t, db, model.Entry{
		Kind:      model.KindDiaper,
		StartedAt: today.Add(6 * time.Hour),
		Data:      model.JSONMap{"wet": true, "solid": true},
	})
	wetDiaper := seedEntry(t, db, model.Entry{
		Kind:      model.KindDiaper,
		StartedAt: today.Add(7 * time.Hour),
		Data:      model.JSONMap{"wet": true, "solid": false},
	})

	router := gin.New()
	router.GET("/summary", api.Summary)
	rec := doRequest(router, http.MethodGet, "/summary", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body struct {
		Today struct {
			BathCount     int     `json:"bath_count"`
			FeedingAmount float64 `json:"feeding_amount"`
		} `json:"today"`
		Last map[string]*model.Entry `json:"last"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode summary: %v", err)
	}
	if body.Today.BathCount != 2 {
		t.Fatalf("today bath_count = %d, want 2", body.Today.BathCount)
	}
	if body.Today.FeedingAmount != 60 {
		t.Fatalf("today feeding_amount = %v, want 60", body.Today.FeedingAmount)
	}
	if body.Last["bath"] == nil || body.Last["bath"].ID != latest.ID {
		t.Fatalf("last bath = %+v, want %s", body.Last["bath"], latest.ID)
	}
	// diaper 与 poop 分别取最近一次尿布、最近一次含大便的尿布。
	if body.Last["diaper"] == nil || body.Last["diaper"].ID != wetDiaper.ID {
		t.Fatalf("last diaper = %+v, want latest wet diaper %s", body.Last["diaper"], wetDiaper.ID)
	}
	if body.Last["poop"] == nil || body.Last["poop"].ID != solidDiaper.ID {
		t.Fatalf("last poop = %+v, want solid diaper %s", body.Last["poop"], solidDiaper.ID)
	}
}
