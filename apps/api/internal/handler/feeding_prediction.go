package handler

import (
	"math"
	"sort"
	"time"

	"baby-records/api/internal/model"
)

// 下次喂养预测刻意保持保守：只参考近期喂养的开始时间，历史样本不足时不给出结果。
// 界面只把它当作提示，不作为喂养时间表。
const (
	feedingPredictionDays      = 14
	feedingPredictionMinGap    = 10 // 分钟；更短的间隔视为重复记录或密集喂养
	feedingPredictionMaxGap    = 14 * 60
	feedingPredictionMinCount  = 3  // 间隔数，即至少四次喂养
	feedingPredictionMaxSample = 60 // 最近的间隔数，约覆盖 5–7 天
	predictionHourWindow       = 2  // 相近时段判定时使用的 ± 小时窗口
)

// feedingPrediction 是下次喂养预测的结果。
type feedingPrediction struct {
	NextAt                  string `json:"next_at"`
	EarliestAt              string `json:"earliest_at"`
	LatestAt                string `json:"latest_at"`
	ExpectedIntervalMinutes int    `json:"expected_interval_minutes"`
	SampleSize              int    `json:"sample_size"`
	Confidence              string `json:"confidence"`
}

// feedingInterval 表示一次喂养间隔及其开始时间。
type feedingInterval struct {
	Start   time.Time
	Minutes float64
}

// feedingPredictionFor 读取近期喂养记录并生成预测提示。
// 查询窗口比实际采样窗口略宽，即使某一周喂养较少也仍有上下文可参考。
func (a *API) feedingPredictionFor(childID string, now time.Time) *feedingPrediction {
	since := now.AddDate(0, 0, -feedingPredictionDays)
	var feeds []model.Entry
	if err := a.db.Select("started_at").
		Where("child_id = ? AND kind = ? AND started_at >= ? AND started_at <= ?",
			childID, model.KindFeeding, since, now).
		Order("started_at asc").
		Find(&feeds).Error; err != nil {
		return nil
	}
	times := make([]time.Time, 0, len(feeds))
	for _, entry := range feeds {
		times = append(times, entry.StartedAt)
	}
	return predictNextFeeding(times, now, a.loc)
}

// predictNextFeeding 根据相邻两次喂养的开始时间差预测下次喂养。
//
// 以下三点避免单条漏记毁掉整个预测：
//
//  1. 中心值取中位数而非平均数，单个双倍间隔不会拉偏结果。
//  2. 白天接近常见间隔整数倍的间隔会被折回（2.5 小时节奏下的 5 小时间隔按两个间隔处理）；
//     睡前附近开始的间隔保持不变，因为整夜长间隔是真实情况，不是漏记。
//  3. 优先采用开始时间相近的间隔，避免把夜间节奏混入下午的预测。
func predictNextFeeding(feedTimes []time.Time, now time.Time, loc *time.Location) *feedingPrediction {
	if loc == nil {
		loc = time.Local
	}
	if len(feedTimes) < feedingPredictionMinCount+1 {
		return nil
	}

	since := now.AddDate(0, 0, -feedingPredictionDays)
	times := make([]time.Time, 0, len(feedTimes))
	for _, at := range feedTimes {
		if at.After(now) || at.Before(since) {
			continue
		}
		times = append(times, at)
	}
	sort.Slice(times, func(i, j int) bool { return times[i].Before(times[j]) })
	if len(times) < feedingPredictionMinCount+1 {
		return nil
	}

	intervals := make([]feedingInterval, 0, len(times)-1)
	for i := 1; i < len(times); i++ {
		gap := times[i].Sub(times[i-1]).Minutes()
		if gap < feedingPredictionMinGap || gap > feedingPredictionMaxGap {
			continue
		}
		intervals = append(intervals, feedingInterval{Start: times[i-1], Minutes: gap})
	}
	if len(intervals) < feedingPredictionMinCount {
		return nil
	}
	if len(intervals) > feedingPredictionMaxSample {
		intervals = intervals[len(intervals)-feedingPredictionMaxSample:]
	}

	base := robustFeedingBase(intervals)
	if base <= 0 {
		return nil
	}

	adjusted := make([]feedingInterval, 0, len(intervals))
	for _, interval := range intervals {
		adjusted = append(adjusted, feedingInterval{
			Start:   interval.Start,
			Minutes: normalizeFeedingGap(interval, base, loc),
		})
	}
	center := medianIntervals(adjusted)
	if center <= 0 {
		return nil
	}

	last := times[len(times)-1]
	lastHour := last.In(loc).Hour()
	local := make([]feedingInterval, 0, len(adjusted))
	for _, interval := range adjusted {
		if circularHourDistance(interval.Start.In(loc).Hour(), lastHour) <= predictionHourWindow {
			local = append(local, interval)
		}
	}

	expected := center
	sample := adjusted
	if len(local) >= 6 {
		// 同一时段的历史样本足够多，直接采用其中位数。
		expected = medianIntervals(local)
		sample = local
	} else if len(local) >= 4 {
		// 同一时段样本较少时仍有参考价值，但保留部分全局节奏，
		// 避免某个异常的下午主导结果。
		expected = 0.75*medianIntervals(local) + 0.25*center
		sample = local
	}

	// 保护边界：预测间隔不短于 45 分钟；超过 12 小时基本说明历史记录不完整。
	expected = math.Max(45, math.Min(expected, 12*60))

	values := make([]float64, len(sample))
	for i, interval := range sample {
		values[i] = interval.Minutes
	}
	spread := 1.4826 * medianAbsoluteDeviation(values)
	spread = math.Max(spread, 15)
	spread = math.Min(spread, 45)
	if len(values) < 6 {
		// 样本少时适当扩大波动范围，不要假装很精确。
		spread = math.Max(spread, 20)
	}

	next := last.Add(time.Duration(math.Round(expected)) * time.Minute)
	earliest := next.Add(-time.Duration(math.Round(spread)) * time.Minute)
	latest := next.Add(time.Duration(math.Round(spread)) * time.Minute)

	confidence := "low"
	relativeSpread := spread / expected
	if len(values) >= 10 && relativeSpread <= 0.22 {
		confidence = "high"
	} else if len(values) >= 5 && relativeSpread <= 0.4 {
		confidence = "medium"
	}

	return &feedingPrediction{
		NextAt:                  next.In(loc).Format(time.RFC3339),
		EarliestAt:              earliest.In(loc).Format(time.RFC3339),
		LatestAt:                latest.In(loc).Format(time.RFC3339),
		ExpectedIntervalMinutes: int(math.Round(expected)),
		SampleSize:              len(values),
		Confidence:              confidence,
	}
}

// normalizeFeedingGap 把疑似漏记的间隔折回为单个间隔。
// 例如 2.5 小时节奏下的白天 5 小时间隔按 2.5 小时计。
func normalizeFeedingGap(interval feedingInterval, base float64, loc *time.Location) float64 {
	gap := interval.Minutes
	hour := interval.Start.In(loc).Hour()
	// 睡前附近开始的长间隔通常是真实睡眠，不做折回。
	if hour >= 19 || hour < 7 {
		return gap
	}
	if gap <= base*1.8 {
		return gap
	}
	multiple := math.Round(gap / base)
	if multiple < 2 {
		return gap
	}
	per := gap / multiple
	if per < base*0.85 || per > base*1.15 {
		return gap
	}
	return per
}

// circularHourDistance 计算两个小时数在 24 小时圆环上的最短距离。
func circularHourDistance(a, b int) int {
	distance := a - b
	if distance < 0 {
		distance = -distance
	}
	if distance > 12 {
		distance = 24 - distance
	}
	return distance
}

// medianIntervals 返回喂养间隔序列的中位数。
func medianIntervals(intervals []feedingInterval) float64 {
	values := make([]float64, len(intervals))
	for i, interval := range intervals {
		values[i] = interval.Minutes
	}
	return medianValues(values)
}

// robustFeedingBase 去掉最长的四分之一所占样本后取中位数。
// 漏记一次会产生双倍间隔，连续漏记会让普通中位数偏高；去掉长尾能让参考间隔贴近真实节奏。
func robustFeedingBase(intervals []feedingInterval) float64 {
	values := make([]float64, len(intervals))
	for i, interval := range intervals {
		values[i] = interval.Minutes
	}
	sort.Float64s(values)
	keep := len(values) - len(values)/4
	if keep < 3 {
		keep = len(values)
	}
	return medianValues(values[:keep])
}

// medianValues 返回浮点序列的中位数，空序列返回 0。
func medianValues(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	sorted := append([]float64(nil), values...)
	sort.Float64s(sorted)
	middle := len(sorted) / 2
	if len(sorted)%2 == 0 {
		return (sorted[middle-1] + sorted[middle]) / 2
	}
	return sorted[middle]
}

// medianAbsoluteDeviation 计算中位数绝对偏差，用于估计预测区间的宽度。
func medianAbsoluteDeviation(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	center := medianValues(values)
	deviations := make([]float64, len(values))
	for i, value := range values {
		deviations[i] = math.Abs(value - center)
	}
	return medianValues(deviations)
}
