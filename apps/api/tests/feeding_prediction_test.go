package tests

import (
	. "baby-records/api/internal/handler"

	"math"
	"testing"
	"time"
)

// feedTimes 从起始时间出发，按给定的分钟间隔依次生成喂养时间点。
func feedTimes(start time.Time, intervals ...int) []time.Time {
	times := []time.Time{start}
	cursor := start
	for _, minutes := range intervals {
		cursor = cursor.Add(time.Duration(minutes) * time.Minute)
		times = append(times, cursor)
	}
	return times
}

// TestPredictNextFeedingUsesMedianInterval 测试等间隔喂养时用间隔中位数推算下次时间。
func TestPredictNextFeedingUsesMedianInterval(t *testing.T) {
	loc := time.UTC
	last := time.Date(2026, 12, 3, 18, 0, 0, 0, loc)
	times := feedTimes(last.Add(-10*time.Hour), 150, 150, 150, 150)
	now := last.Add(30 * time.Minute)

	got := PredictNextFeeding(times, now, loc)
	if got == nil {
		t.Fatal("prediction = nil, want an estimate")
	}
	if got.ExpectedIntervalMinutes != 150 {
		t.Fatalf("interval = %d, want 150", got.ExpectedIntervalMinutes)
	}
	wantNext := last.Add(150 * time.Minute).Format(time.RFC3339)
	if got.NextAt != wantNext {
		t.Fatalf("next_at = %s, want %s", got.NextAt, wantNext)
	}
	// 5 次喂养对应 4 个间隔样本。
	if got.SampleSize != 4 {
		t.Fatalf("sample_size = %d, want 4", got.SampleSize)
	}
}

// TestPredictNextFeedingIgnoresOneMissedRecord 测试单次漏记（间隔翻倍）不应把推算间隔拉大。
func TestPredictNextFeedingIgnoresOneMissedRecord(t *testing.T) {
	loc := time.UTC
	// 00:00、02:30、05:00、[10:00，漏记了 07:30 那次]、12:30、15:00。
	times := feedTimes(
		time.Date(2026, 12, 3, 0, 0, 0, 0, loc),
		150, 150, 300, 150, 150,
	)
	now := time.Date(2026, 12, 3, 16, 0, 0, 0, loc)

	got := PredictNextFeeding(times, now, loc)
	if got == nil {
		t.Fatal("prediction = nil, want an estimate")
	}
	if math.Abs(float64(got.ExpectedIntervalMinutes-150)) > 10 {
		t.Fatalf("interval = %d, want about 150 (missed record should not inflate it)",
			got.ExpectedIntervalMinutes)
	}
}

// TestPredictNextFeedingPrefersTimeOfDayRhythm 测试按时段节奏推算，夜间 6 小时间隔不应被拆成两个 3 小时。
func TestPredictNextFeedingPrefersTimeOfDayRhythm(t *testing.T) {
	loc := time.UTC
	// 连续 7 天：08:00、11:00、14:00、17:00、20:00，随后是 02:00。
	// 睡前到夜间的间隔确实是 6 小时，不能被折叠成两个 3 小时间隔。
	var times []time.Time
	start := time.Date(2026, 11, 28, 8, 0, 0, 0, loc)
	for day := 0; day < 7; day++ {
		base := start.AddDate(0, 0, day)
		times = append(times,
			base,
			base.Add(3*time.Hour),
			base.Add(6*time.Hour),
			base.Add(9*time.Hour),
			base.Add(12*time.Hour),
			base.Add(18*time.Hour),
		)
	}
	now := time.Date(2026, 12, 4, 20, 30, 0, 0, loc)

	got := PredictNextFeeding(times, now, loc)
	if got == nil {
		t.Fatal("prediction = nil, want an estimate")
	}
	if got.ExpectedIntervalMinutes < 350 || got.ExpectedIntervalMinutes > 360 {
		t.Fatalf("interval = %d, want the overnight rhythm near 360",
			got.ExpectedIntervalMinutes)
	}
}

// TestPredictNextFeedingHandlesSeveralMissedRecords 测试两次漏记时仍能推算出约 150 分钟的间隔。
func TestPredictNextFeedingHandlesSeveralMissedRecords(t *testing.T) {
	loc := time.UTC
	// 10:00、12:30、[15:00 漏记]、17:30、[20:00 漏记]、22:30。
	times := feedTimes(
		time.Date(2026, 12, 3, 10, 0, 0, 0, loc),
		150, 300, 150, 300,
	)
	now := time.Date(2026, 12, 3, 23, 0, 0, 0, loc)

	got := PredictNextFeeding(times, now, loc)
	if got == nil {
		t.Fatal("prediction = nil, want an estimate")
	}
	if math.Abs(float64(got.ExpectedIntervalMinutes-150)) > 10 {
		t.Fatalf("interval = %d, want about 150 with two missed records",
			got.ExpectedIntervalMinutes)
	}
}

// TestPredictNextFeedingNeedsEnoughHistory 测试历史间隔不足（仅两个间隔）时不给出预测。
func TestPredictNextFeedingNeedsEnoughHistory(t *testing.T) {
	loc := time.UTC
	now := time.Date(2026, 12, 3, 16, 0, 0, 0, loc)
	times := feedTimes(now.Add(-4*time.Hour), 150, 150)

	if got := PredictNextFeeding(times, now, loc); got != nil {
		t.Fatalf("prediction = %+v, want nil with only two intervals", got)
	}
}

// TestPredictNextFeedingSkipsDuplicateAndAncientGaps 测试忽略过期与重复记录后间隔仍约为 150 分钟。
func TestPredictNextFeedingSkipsDuplicateAndAncientGaps(t *testing.T) {
	loc := time.UTC
	now := time.Date(2026, 12, 3, 20, 0, 0, 0, loc)
	times := []time.Time{
		now.AddDate(0, 0, -30), // 超出 14 天窗口
		now.Add(-8 * time.Hour),
		now.Add(-8*time.Hour + 2*time.Minute), // 重复记录 / 双击误触
		now.Add(-5*time.Hour - 30*time.Minute),
		now.Add(-3 * time.Hour),
		now.Add(-30 * time.Minute),
	}

	got := PredictNextFeeding(times, now, loc)
	if got == nil {
		t.Fatal("prediction = nil, want an estimate")
	}
	if got.ExpectedIntervalMinutes < 140 || got.ExpectedIntervalMinutes > 160 {
		t.Fatalf("interval = %d, want about 150", got.ExpectedIntervalMinutes)
	}
}

// TestNormalizeFeedingGapLeavesBedtimeAlone 测试夜间长间隔保持原样，白天翻倍间隔折半为基准值。
func TestNormalizeFeedingGapLeavesBedtimeAlone(t *testing.T) {
	loc := time.UTC
	base := 150.0
	night := FeedingInterval{
		Start:   time.Date(2026, 12, 2, 20, 0, 0, 0, loc),
		Minutes: 360,
	}
	if got := NormalizeFeedingGap(night, base, loc); got != 360 {
		t.Fatalf("night gap = %v, want 360", got)
	}

	day := FeedingInterval{
		Start:   time.Date(2026, 12, 3, 10, 0, 0, 0, loc),
		Minutes: 300,
	}
	if got := NormalizeFeedingGap(day, base, loc); got != 150 {
		t.Fatalf("daytime double gap = %v, want 150", got)
	}
}

// TestCircularHourDistance 测试跨午夜的小时环形距离（23 点与 1 点相距 2 小时）。
func TestCircularHourDistance(t *testing.T) {
	cases := []struct{ a, b, want int }{
		{23, 1, 2},
		{1, 23, 2},
		{12, 0, 12},
		{8, 8, 0},
	}
	for _, tc := range cases {
		if got := CircularHourDistance(tc.a, tc.b); got != tc.want {
			t.Fatalf("CircularHourDistance(%d, %d) = %d, want %d",
				tc.a, tc.b, got, tc.want)
		}
	}
}
