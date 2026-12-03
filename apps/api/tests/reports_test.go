package tests

import (
	. "baby-records/api/internal/handler"

	"encoding/json"
	"net/http"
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

// TestClockMeanWrapsMidnight 测试跨午夜时刻的环形均值（23:30 与 00:30 平均为 00:00）。
func TestClockMeanWrapsMidnight(t *testing.T) {
	cases := []struct {
		values []int
		want   string
	}{
		{[]int{23*60 + 30, 30}, "00:00"},
		{[]int{21 * 60, 22 * 60}, "21:30"},
		{[]int{7*60 + 10}, "07:10"},
		{nil, ""},
	}
	for _, tc := range cases {
		if got := ClockMean(tc.values); got != tc.want {
			t.Fatalf("ClockMean(%v) = %q, want %q", tc.values, got, tc.want)
		}
	}
}

// TestIntervalBucketKey 测试间隔分桶的边界值（45/60/119/120/239/240 分钟）。
func TestIntervalBucketKey(t *testing.T) {
	cases := map[int]string{
		45:  "<1h",
		60:  "1-2h",
		119: "1-2h",
		120: "2-3h",
		239: "3-4h",
		240: "4h+",
		600: "4h+",
	}
	for minutes, want := range cases {
		if got := IntervalBucketKey(minutes); got != want {
			t.Fatalf("IntervalBucketKey(%d) = %q, want %q", minutes, got, want)
		}
	}
}

// TestCountNightWakings 测试短间隔计为一次夜醒，长间隔视为新的一夜。
func TestCountNightWakings(t *testing.T) {
	base := time.Date(2026, 10, 29, 20, 0, 0, 0, time.UTC)
	// 相隔 1 小时的两段睡眠算作同一夜，夜间醒来 1 次。
	spans := []NightSleep{
		{Start: base, End: base.Add(4 * time.Hour)},
		{Start: base.Add(5 * time.Hour), End: base.Add(7 * time.Hour)},
	}
	if got := CountNightWakings(spans); got != 1 {
		t.Fatalf("CountNightWakings = %d, want 1", got)
	}
	// 间隔 4 小时则视为新的一夜，不再计为夜醒。
	spans[1] = NightSleep{Start: base.Add(8 * time.Hour), End: base.Add(10 * time.Hour)}
	if got := CountNightWakings(spans); got != 0 {
		t.Fatalf("CountNightWakings = %d, want 0", got)
	}
}

// newReportTestAPI 创建报表测试环境：SQLite 临时库、UTC 时区，并预置孩子与 owner 用户。
func newReportTestAPI(t *testing.T) (*API, *gorm.DB) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	model.SetLocation(time.UTC)
	t.Cleanup(func() { model.SetLocation(time.Local) })

	db, err := gorm.Open(
		sqlite.Open(filepath.Join(t.TempDir(), "reports.db")),
		&gorm.Config{NowFunc: func() time.Time { return time.Now().UTC() }},
	)
	if err != nil {
		t.Fatalf("open test db: %v", err)
	}
	if err := db.AutoMigrate(&model.Child{}, &model.Entry{}, &model.User{}, &model.Setting{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	if err := db.Create(&model.Child{
		ID:        "child-1",
		Name:      "小满",
		Sex:       "female",
		BirthDate: "2026-06-01",
	}).Error; err != nil {
		t.Fatalf("seed child: %v", err)
	}
	if err := db.Create(&model.User{
		ID:           "user-1",
		Username:     "mama",
		PasswordHash: "x",
		Name:         "妈妈",
		Role:         model.RoleOwner,
	}).Error; err != nil {
		t.Fatalf("seed user: %v", err)
	}
	return New(db, &config.Config{}, time.UTC, nil, nil), db
}

// TestReportsAddsNightAndAverageStats 测试报表聚合：喂养、夜间喂养、平均值、睡眠、尿布与对比数据。
func TestReportsAddsNightAndAverageStats(t *testing.T) {
	api, db := newReportTestAPI(t)

	now := time.Now().In(time.UTC)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)

	feed := func(at time.Time, amount float64) {
		seedEntry(t, db, model.Entry{
			Kind:      model.KindFeeding,
			StartedAt: at,
			Amount:    &amount,
			Unit:      "ml",
			Data:      model.JSONMap{"type": "formula", "method": "bottle"},
		})
	}
	feed(today.Add(10*time.Hour), 100)
	feed(today.Add(15*time.Hour), 90)
	feed(today.Add(22*time.Hour+30*time.Minute), 80)

	seedEntry(t, db, model.Entry{
		Kind:      model.KindDiaper,
		StartedAt: today.Add(9 * time.Hour),
		Data:      model.JSONMap{"wet": true, "solid": true, "color": "yellow"},
	})

	// 夜间睡眠从前一天 20:00 跨到当天 02:00。
	nightStart := today.Add(-4 * time.Hour)
	nightEnd := today.Add(2 * time.Hour)
	seedEntry(t, db, model.Entry{
		Kind:      model.KindSleep,
		StartedAt: nightStart,
		EndedAt:   &nightEnd,
		Data:      model.JSONMap{"nap": false},
	})
	secondStart := today.Add(3 * time.Hour)
	secondEnd := today.Add(5 * time.Hour)
	seedEntry(t, db, model.Entry{
		Kind:      model.KindSleep,
		StartedAt: secondStart,
		EndedAt:   &secondEnd,
		Data:      model.JSONMap{"nap": false},
	})
	napStart := today.Add(13 * time.Hour)
	napEnd := today.Add(14 * time.Hour)
	seedEntry(t, db, model.Entry{
		Kind:      model.KindSleep,
		StartedAt: napStart,
		EndedAt:   &napEnd,
		Data:      model.JSONMap{"nap": true},
	})

	tummyStart := today.Add(15 * time.Hour)
	tummyEnd := today.Add(15*time.Hour + 20*time.Minute)
	seedEntry(t, db, model.Entry{
		Kind:      model.KindTummyTime,
		StartedAt: tummyStart,
		EndedAt:   &tummyEnd,
	})

	pump := 120.0
	seedEntry(t, db, model.Entry{
		Kind:      model.KindPumping,
		StartedAt: today.Add(16 * time.Hour),
		Amount:    &pump,
		Unit:      "ml",
	})

	seedEntry(t, db, model.Entry{
		Kind:      model.KindMedication,
		StartedAt: today.Add(18 * time.Hour),
		Data:      model.JSONMap{"name": "维生素 D"},
	})

	router := gin.New()
	router.GET("/reports", api.Reports)
	rec := doRequest(router, http.MethodGet, "/reports?days=7", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body ReportsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode reports: %v (%s)", err, rec.Body.String())
	}

	if body.Feeding.Count != 3 || body.Feeding.Amount != 270 {
		t.Fatalf("feeding = %d 次 / %v ml, want 3 / 270", body.Feeding.Count, body.Feeding.Amount)
	}
	if body.Feeding.NightCount != 1 || body.Feeding.NightAmount != 80 {
		t.Fatalf("night feeding = %d 次 / %v ml, want 1 / 80", body.Feeding.NightCount, body.Feeding.NightAmount)
	}
	if body.Feeding.AmountCount != 3 || body.Feeding.AvgAmount != 90 {
		t.Fatalf("avg amount = %v over %d, want 90 over 3", body.Feeding.AvgAmount, body.Feeding.AmountCount)
	}
	if len(body.Feeding.ByType) != 1 {
		t.Fatalf("by_type = %+v, want one type", body.Feeding.ByType)
	}
	if item := body.Feeding.ByType[0]; item.Key != "formula" || item.Count != 3 || item.Amount != 270 || item.Unit != "ml" {
		t.Fatalf("formula by_type = %+v, want 3 times / 270 ml", item)
	}
	if body.Feeding.ByInterval[len(body.Feeding.ByInterval)-1].Count != 2 {
		t.Fatalf("4h+ intervals = %d, want 2", body.Feeding.ByInterval[len(body.Feeding.ByInterval)-1].Count)
	}

	if body.Diaper.Count != 1 || body.Diaper.Wet != 1 || body.Diaper.Solid != 1 || body.Diaper.Both != 1 {
		t.Fatalf("diaper = %+v, want one wet+solid diaper", body.Diaper)
	}
	if body.Sleep.TotalMinutes != 540 || body.Sleep.NightMinutes != 480 {
		t.Fatalf("sleep total/night = %d/%d, want 540/480", body.Sleep.TotalMinutes, body.Sleep.NightMinutes)
	}
	if body.Sleep.NapMinutes != 60 {
		t.Fatalf("nap minutes = %d, want 60", body.Sleep.NapMinutes)
	}
	if body.Sleep.LongestNightMinutes != 360 {
		t.Fatalf("longest night = %d, want 360", body.Sleep.LongestNightMinutes)
	}
	if body.Sleep.Nights != 1 || body.Sleep.NightWakings != 1 {
		t.Fatalf("nights/wakings = %d/%d, want 1/1", body.Sleep.Nights, body.Sleep.NightWakings)
	}
	if body.Sleep.AvgBedtime != "23:30" || body.Sleep.AvgWake != "03:30" {
		t.Fatalf("bedtime/wake = %q/%q, want 23:30/03:30", body.Sleep.AvgBedtime, body.Sleep.AvgWake)
	}

	if body.Tummy.LongestMinutes != 20 || body.Tummy.ByHour[15] != 1 {
		t.Fatalf("tummy longest/hour = %d/%d, want 20/1", body.Tummy.LongestMinutes, body.Tummy.ByHour[15])
	}
	if body.Pumping.ByHour[16] != 1 {
		t.Fatalf("pumping hour 16 = %d, want 1", body.Pumping.ByHour[16])
	}
	if body.Medication.Count != 1 || len(body.Medication.Items) != 1 {
		t.Fatalf("medication = %+v, want one item", body.Medication)
	}

	if body.Recorders.Total != 10 || len(body.Recorders.Items) != 1 {
		t.Fatalf("recorders = %+v, want 10 entries from one member", body.Recorders)
	}
	if body.Recorders.Items[0].Name != "妈妈" {
		t.Fatalf("recorder name = %q, want 妈妈", body.Recorders.Items[0].Name)
	}
	if body.Compare.Days != 7 || len(body.Compare.Items) != 7 {
		t.Fatalf("compare = %+v, want 7 days / 7 metrics", body.Compare)
	}
	// 无上期数据时不应给出变化率。
	if body.Compare.Items[0].Change != nil {
		t.Fatalf("compare change with no previous data = %v, want nil", *body.Compare.Items[0].Change)
	}

	last := body.Daily[len(body.Daily)-1]
	if last.Date != today.Format("2006-01-02") {
		t.Fatalf("last day = %s, want %s", last.Date, today.Format("2006-01-02"))
	}
	if last.DiaperCount != 1 {
		t.Fatalf("daily diaper_count = %d, want 1", last.DiaperCount)
	}
	if last.MedicationCount != 1 {
		t.Fatalf("daily medication_count = %d, want 1", last.MedicationCount)
	}
}

// TestReportsFeedingTypeBreakdownWithUnits 测试按类型拆分喂养统计并保留各自单位（ml/g）。
func TestReportsFeedingTypeBreakdownWithUnits(t *testing.T) {
	api, db := newReportTestAPI(t)

	now := time.Now().In(time.UTC)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	add := func(kind, unit string, amount float64, hour int) {
		seedEntry(t, db, model.Entry{
			Kind:      model.KindFeeding,
			StartedAt: today.Add(time.Duration(hour) * time.Hour),
			Amount:    &amount,
			Unit:      unit,
			Data:      model.JSONMap{"type": kind},
		})
	}
	add("breast milk", "ml", 120, 8)
	add("breast milk", "ml", 80, 11)
	add("formula", "ml", 90, 14)
	add("solid food", "g", 30, 17)

	router := gin.New()
	router.GET("/reports", api.Reports)
	rec := doRequest(router, http.MethodGet, "/reports?child_id=child-1&days=1", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body ReportsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode reports: %v", err)
	}
	want := map[string]struct {
		count  int
		amount float64
		unit   string
	}{
		"breast milk": {2, 200, "ml"},
		"formula":     {1, 90, "ml"},
		"solid food":  {1, 30, "g"},
	}
	if len(body.Feeding.ByType) != len(want) {
		t.Fatalf("by_type = %+v, want %d types", body.Feeding.ByType, len(want))
	}
	for _, item := range body.Feeding.ByType {
		expected, ok := want[item.Key]
		if !ok {
			t.Fatalf("unexpected type %q in %+v", item.Key, body.Feeding.ByType)
		}
		if item.Count != expected.count || item.Amount != expected.amount || item.Unit != expected.unit {
			t.Fatalf("%s = %d times / %v %s, want %d / %v %s",
				item.Key, item.Count, item.Amount, item.Unit,
				expected.count, expected.amount, expected.unit)
		}
	}
}

// TestReportsBathCountAndComparison 测试洗澡次数与同比：今天 2 次、昨天 1 次，增长 100%。
func TestReportsBathCountAndComparison(t *testing.T) {
	api, db := newReportTestAPI(t)

	now := time.Now().In(time.UTC)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	seedEntry(t, db, model.Entry{
		Kind:      model.KindBath,
		StartedAt: today.Add(8 * time.Hour),
		Data:      model.JSONMap{"type": "tub", "water_temp": 38},
	})
	seedEntry(t, db, model.Entry{
		Kind:      model.KindBath,
		StartedAt: today.Add(19 * time.Hour),
		Data:      model.JSONMap{"type": "shower"},
	})
	// 昨天的洗澡记录用于同比对比。
	seedEntry(t, db, model.Entry{
		Kind:      model.KindBath,
		StartedAt: today.AddDate(0, 0, -1).Add(9 * time.Hour),
		Data:      model.JSONMap{"type": "tub"},
	})

	router := gin.New()
	router.GET("/reports", api.Reports)
	rec := doRequest(router, http.MethodGet, "/reports?child_id=child-1&days=1", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body ReportsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode reports: %v", err)
	}
	if len(body.Daily) != 1 || body.Daily[0].BathCount != 2 {
		t.Fatalf("daily = %+v, want 2 baths today", body.Daily)
	}
	bath := ComparisonMetric{}
	for _, item := range body.Compare.Items {
		if item.Key == "bath_count" {
			bath = item
		}
	}
	if bath.Current != 2 || bath.Previous != 1 || bath.Change == nil || *bath.Change != 100 {
		t.Fatalf("bath compare = %+v, want 2 vs 1 (+100%%)", bath)
	}
}

// TestReportsMixedFeedingSplitsBreastAndFormula 测试混合喂养拆为亲喂（无奶量）与配方奶（60 ml）两项。
func TestReportsMixedFeedingSplitsBreastAndFormula(t *testing.T) {
	api, db := newReportTestAPI(t)

	now := time.Now().In(time.UTC)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	start := today.Add(10 * time.Hour)
	end := start.Add(15 * time.Minute)
	seedEntry(t, db, model.Entry{
		Kind:      model.KindFeeding,
		StartedAt: start,
		EndedAt:   &end,
		Data: model.JSONMap{
			"type":           "breast milk",
			"method":         "both breasts",
			"formula_amount": 60.0,
			"formula_unit":   "ml",
		},
	})

	router := gin.New()
	router.GET("/reports", api.Reports)
	rec := doRequest(router, http.MethodGet, "/reports?child_id=child-1&days=1", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body ReportsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode reports: %v", err)
	}
	if body.Feeding.Count != 1 || body.Feeding.Amount != 60 || body.Feeding.AmountCount != 1 {
		t.Fatalf("feeding = %+v, want 1 session / 60 ml", body.Feeding)
	}
	if len(body.Daily) != 1 || body.Daily[0].FeedingCount != 1 || body.Daily[0].FeedingAmount != 60 {
		t.Fatalf("daily = %+v, want 1 session / 60 ml", body.Daily)
	}
	byType := map[string]ReportCounter{}
	for _, item := range body.Feeding.ByType {
		byType[item.Key] = item
	}
	if milk := byType["breast milk"]; milk.Count != 1 || milk.Amount != 0 {
		t.Fatalf("breast milk by_type = %+v, want 1 session / no volume", milk)
	}
	if formula := byType["formula"]; formula.Count != 1 || formula.Amount != 60 || formula.Unit != "ml" {
		t.Fatalf("formula by_type = %+v, want 1 part / 60 ml", formula)
	}
}

// TestReportsMixedFeedingSplitsBreastAndExpressedMilk 测试瓶喂母乳计入母乳类型，不出现配方奶类型。
func TestReportsMixedFeedingSplitsBreastAndExpressedMilk(t *testing.T) {
	api, db := newReportTestAPI(t)

	now := time.Now().In(time.UTC)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	start := today.Add(11 * time.Hour)
	end := start.Add(20 * time.Minute)
	seedEntry(t, db, model.Entry{
		Kind:      model.KindFeeding,
		StartedAt: start,
		EndedAt:   &end,
		Data: model.JSONMap{
			"type":               "breast milk",
			"method":             "both breasts",
			"breast_milk_amount": 60.0,
			"breast_milk_unit":   "ml",
		},
	})

	router := gin.New()
	router.GET("/reports", api.Reports)
	rec := doRequest(router, http.MethodGet, "/reports?child_id=child-1&days=1", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body ReportsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode reports: %v", err)
	}
	if body.Feeding.Count != 1 || body.Feeding.Amount != 60 || body.Feeding.AmountCount != 1 {
		t.Fatalf("feeding = %+v, want 1 session / 60 ml", body.Feeding)
	}
	byType := map[string]ReportCounter{}
	for _, item := range body.Feeding.ByType {
		byType[item.Key] = item
	}
	if milk := byType["breast milk"]; milk.Count != 1 || milk.Amount != 60 || milk.Unit != "ml" {
		t.Fatalf("breast milk by_type = %+v, want 1 session / 60 ml", milk)
	}
	if _, ok := byType["formula"]; ok {
		t.Fatalf("formula should not appear for expressed milk: %+v", body.Feeding.ByType)
	}
}

// TestReportsCustomRangeAndComparison 测试自定义区间与上一周期对比，并校验反向区间被拒绝。
func TestReportsCustomRangeAndComparison(t *testing.T) {
	api, db := newReportTestAPI(t)

	now := time.Now().In(time.UTC)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	feed := func(at time.Time, amount float64) {
		seedEntry(t, db, model.Entry{
			Kind:      model.KindFeeding,
			StartedAt: at,
			Amount:    &amount,
			Unit:      "ml",
			Data:      model.JSONMap{"type": "formula"},
		})
	}
	// 当前 2 天窗口：1 次 100 ml 喂养。
	feed(today.AddDate(0, 0, -1).Add(10*time.Hour), 100)
	seedEntry(t, db, model.Entry{
		Kind:      model.KindDiaper,
		StartedAt: today.AddDate(0, 0, -1).Add(9 * time.Hour),
		Data:      model.JSONMap{"wet": true},
	})
	// 上一个 2 天窗口：2 次共 200 ml 喂养，无尿布记录。
	feed(today.AddDate(0, 0, -3).Add(10*time.Hour), 80)
	feed(today.AddDate(0, 0, -2).Add(10*time.Hour), 120)

	from := today.AddDate(0, 0, -1).Format("2006-01-02")
	to := today.Format("2006-01-02")
	router := gin.New()
	router.GET("/reports", api.Reports)
	rec := doRequest(router, http.MethodGet, "/reports?child_id=child-1&from="+from+"&to="+to, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var body ReportsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode reports: %v", err)
	}
	if body.Range.Days != 2 || body.Range.From != from || body.Range.To != to {
		t.Fatalf("range = %+v, want 2 days %s..%s", body.Range, from, to)
	}
	if body.Compare.From != today.AddDate(0, 0, -3).Format("2006-01-02") ||
		body.Compare.To != today.AddDate(0, 0, -2).Format("2006-01-02") {
		t.Fatalf("compare range = %+v", body.Compare)
	}
	if len(body.Compare.PreviousDaily) != 2 {
		t.Fatalf("previous daily = %+v, want 2 days", body.Compare.PreviousDaily)
	}
	previousAmount := 0.0
	for _, day := range body.Compare.PreviousDaily {
		previousAmount += day.FeedingAmount
	}
	if previousAmount != 200 {
		t.Fatalf("previous daily amount = %v, want 200", previousAmount)
	}
	changes := map[string]ComparisonMetric{}
	for _, item := range body.Compare.Items {
		changes[item.Key] = item
	}
	feeding := changes["feeding_count"]
	// 当前 1 次对比上期 2 次，变化率为 -50%。
	if feeding.Current != 1 || feeding.Previous != 2 || feeding.Change == nil || *feeding.Change != -50 {
		t.Fatalf("feeding compare = %+v, want 1 vs 2 (-50%%)", feeding)
	}
	diaper := changes["diaper_count"]
	// 上期为 0 时不计算变化率。
	if diaper.Current != 1 || diaper.Previous != 0 || diaper.Change != nil {
		t.Fatalf("diaper compare = %+v, want 1 vs 0 (no change)", diaper)
	}

	bad := doRequest(router, http.MethodGet,
		"/reports?child_id=child-1&from="+to+"&to="+from, "")
	if bad.Code != http.StatusBadRequest {
		t.Fatalf("reversed range status = %d, want 400", bad.Code)
	}
}

// TestReportsSingleDayRange 测试单日区间只统计当天记录，对比区间为前一天。
func TestReportsSingleDayRange(t *testing.T) {
	api, db := newReportTestAPI(t)

	now := time.Now().In(time.UTC)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	feed := func(at time.Time) {
		amount := 90.0
		seedEntry(t, db, model.Entry{
			Kind:      model.KindFeeding,
			StartedAt: at,
			Amount:    &amount,
			Unit:      "ml",
			Data:      model.JSONMap{"type": "formula"},
		})
	}
	feed(today.Add(9 * time.Hour))
	feed(today.AddDate(0, 0, -1).Add(9 * time.Hour))

	date := today.Format("2006-01-02")
	router := gin.New()
	router.GET("/reports", api.Reports)
	rec := doRequest(router, http.MethodGet, "/reports?child_id=child-1&from="+date+"&to="+date, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body ReportsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode reports: %v", err)
	}
	if body.Range.Days != 1 || body.Range.From != date || body.Range.To != date {
		t.Fatalf("range = %+v, want one day %s", body.Range, date)
	}
	if len(body.Daily) != 1 || body.Daily[0].Date != date {
		t.Fatalf("daily = %+v, want only %s", body.Daily, date)
	}
	if body.Feeding.Count != 1 || body.Feeding.Amount != 90 {
		t.Fatalf("feeding = %+v, want one 90 ml feed", body.Feeding)
	}
	if body.Compare.From != today.AddDate(0, 0, -1).Format("2006-01-02") ||
		body.Compare.To != today.AddDate(0, 0, -1).Format("2006-01-02") {
		t.Fatalf("compare range = %+v", body.Compare)
	}
	if len(body.Compare.CurrentHours) != 24 || body.Compare.CurrentHours[9].FeedingAmount != 90 {
		t.Fatalf("current hours = %+v, want 90 ml at 9:00", body.Compare.CurrentHours)
	}
	if len(body.Compare.PreviousHours) != 24 || body.Compare.PreviousHours[9].FeedingAmount != 90 {
		t.Fatalf("previous hours = %+v, want 90 ml at 9:00", body.Compare.PreviousHours)
	}
	if len(body.Compare.PreviousDaily) != 1 || body.Compare.PreviousDaily[0].FeedingAmount != 90 {
		t.Fatalf("previous daily = %+v, want 90 ml yesterday", body.Compare.PreviousDaily)
	}
}

// TestReportsWithNoEntriesReturnsArrays 测试无记录时各数组字段返回空数组而非 null。
func TestReportsWithNoEntriesReturnsArrays(t *testing.T) {
	api, _ := newReportTestAPI(t)

	router := gin.New()
	router.GET("/reports", api.Reports)
	rec := doRequest(router, http.MethodGet, "/reports?days=7", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var body struct {
		Recorders struct {
			Items []RecorderItem `json:"items"`
		} `json:"recorders"`
		Compare struct {
			Items []ComparisonMetric `json:"items"`
		} `json:"compare"`
		Medication struct {
			Items []MedicationItem `json:"items"`
		} `json:"medication"`
		Daily []ReportDay `json:"daily"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode reports: %v", err)
	}
	if body.Recorders.Items == nil {
		t.Fatalf("recorders.items is null; want []")
	}
	if len(body.Recorders.Items) != 0 {
		t.Fatalf("recorders.items = %+v, want empty", body.Recorders.Items)
	}
	if body.Medication.Items == nil {
		t.Fatalf("medication.items is null; want []")
	}
	if len(body.Compare.Items) != 7 {
		t.Fatalf("compare items = %d, want 7", len(body.Compare.Items))
	}
	if len(body.Daily) != 7 {
		t.Fatalf("daily = %d, want 7", len(body.Daily))
	}
}

// TestReportsCSVExport 测试 CSV 导出的类型、下载头、UTF-8 BOM 与表头内容。
func TestReportsCSVExport(t *testing.T) {
	api, _ := newReportTestAPI(t)

	router := gin.New()
	router.GET("/reports/export", api.ReportCSV)
	rec := doRequest(router, http.MethodGet, "/reports/export?days=7", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if contentType := rec.Header().Get("Content-Type"); !strings.HasPrefix(contentType, "text/csv") {
		t.Fatalf("content type = %q, want text/csv", contentType)
	}
	if disposition := rec.Header().Get("Content-Disposition"); !strings.Contains(disposition, "attachment") {
		t.Fatalf("content disposition = %q", disposition)
	}
	body := rec.Body.String()
	if !strings.HasPrefix(body, "\xEF\xBB\xBF") {
		t.Fatalf("csv should start with UTF-8 BOM")
	}
	for _, want := range []string{"小芽统计报表", "喂养次数", "日期,喂养次数"} {
		if !strings.Contains(body, want) {
			t.Fatalf("csv missing %q:\n%s", want, body)
		}
	}
}
