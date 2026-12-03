package handler

import (
	"fmt"
	"math"
	"net/http"
	"sort"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"baby-records/api/internal/model"
)

// reportRange 描述统计的时间范围和天数。
type reportRange struct {
	From string `json:"from"`
	To   string `json:"to"`
	Days int    `json:"days"`
}

// reportDay 是单日的各项统计汇总。
type reportDay struct {
	Date                   string  `json:"date"`
	FeedingCount           int     `json:"feeding_count"`
	FeedingAmount          float64 `json:"feeding_amount"`
	FeedingEstimatedAmount float64 `json:"feeding_estimated_amount"`
	DiaperCount            int     `json:"diaper_count"`
	DiaperWet              int     `json:"diaper_wet"`
	DiaperSolid            int     `json:"diaper_solid"`
	SleepMinutes           int     `json:"sleep_minutes"`
	NightMinutes           int     `json:"night_minutes"`
	NapMinutes             int     `json:"nap_minutes"`
	NapCount               int     `json:"nap_count"`
	TummyMinutes           int     `json:"tummy_minutes"`
	PumpingAmount          float64 `json:"pumping_amount"`
	MedicationCount        int     `json:"medication_count"`
	BathCount              int     `json:"bath_count"`
}

// reportHour 用于单日对比曲线。所有指标按事件开始的小时归桶，因此小时汇总与每日总数一致。
type reportHour struct {
	Hour          int     `json:"hour"`
	FeedingCount  int     `json:"feeding_count"`
	FeedingAmount float64 `json:"feeding_amount"`
	DiaperCount   int     `json:"diaper_count"`
	SleepMinutes  int     `json:"sleep_minutes"`
	TummyMinutes  int     `json:"tummy_minutes"`
	PumpingAmount float64 `json:"pumping_amount"`
}

// reportCounter 是按某个维度（类型、方式等）分组的计数与奶量。
type reportCounter struct {
	Key    string  `json:"key"`
	Count  int     `json:"count"`
	Amount float64 `json:"amount,omitempty"`
	// Unit 只对喂养类型有意义，用该类型下出现最多的单位（ml / g / oz）。
	Unit string `json:"unit,omitempty"`
}

// feedingReport 是喂养统计汇总。
type feedingReport struct {
	Count                 int             `json:"count"`
	Amount                float64         `json:"amount"`
	EstimatedAmount       float64         `json:"estimated_amount"`
	EstimatedCount        int             `json:"estimated_count"`
	AmountCount           int             `json:"amount_count"`
	AvgAmount             float64         `json:"avg_amount"`
	AvgCountPerDay        float64         `json:"avg_count_per_day"`
	AvgAmountPerDay       float64         `json:"avg_amount_per_day"`
	AvgIntervalMinutes    int             `json:"avg_interval_minutes"`
	MedianIntervalMinutes int             `json:"median_interval_minutes"`
	NightCount            int             `json:"night_count"`
	NightAmount           float64         `json:"night_amount"`
	NightAvgCount         float64         `json:"night_avg_count"`
	TimedCount            int             `json:"timed_count"`
	AvgMinutes            int             `json:"avg_minutes"`
	ByType                []reportCounter `json:"by_type"`
	ByMethod              []reportCounter `json:"by_method"`
	ByHour                []int           `json:"by_hour"`
	ByInterval            []reportCounter `json:"by_interval"`
}

// sleepReport 是睡眠统计汇总。
type sleepReport struct {
	TotalMinutes        int    `json:"total_minutes"`
	AvgMinutesPerDay    int    `json:"avg_minutes_per_day"`
	LongestMinutes      int    `json:"longest_minutes"`
	LongestNightMinutes int    `json:"longest_night_minutes"`
	NapCount            int    `json:"nap_count"`
	NapMinutes          int    `json:"nap_minutes"`
	AvgNapMinutes       int    `json:"avg_nap_minutes"`
	NightMinutes        int    `json:"night_minutes"`
	Nights              int    `json:"nights"`
	NightWakings        int    `json:"night_wakings"`
	AvgBedtime          string `json:"avg_bedtime"`
	AvgWake             string `json:"avg_wake"`
	ByHour              []int  `json:"by_hour"`
}

// diaperReport 是尿布统计汇总。
type diaperReport struct {
	Count   int             `json:"count"`
	Wet     int             `json:"wet"`
	Solid   int             `json:"solid"`
	Both    int             `json:"both"`
	ByColor []reportCounter `json:"by_color"`
}

// tummyReport 是趴趴统计汇总。
type tummyReport struct {
	Sessions       int   `json:"sessions"`
	Minutes        int   `json:"minutes"`
	AvgMinutes     int   `json:"avg_minutes"`
	LongestMinutes int   `json:"longest_minutes"`
	ByHour         []int `json:"by_hour"`
}

// pumpingReport 是泵奶统计汇总。
type pumpingReport struct {
	Sessions  int     `json:"sessions"`
	Amount    float64 `json:"amount"`
	AvgAmount float64 `json:"avg_amount"`
	ByHour    []int   `json:"by_hour"`
}

// medicationItem 是某种药品的用药次数与最近用药时间。
type medicationItem struct {
	Name   string     `json:"name"`
	Count  int        `json:"count"`
	LastAt *time.Time `json:"last_at"`
}

// medicationReport 是用药统计汇总。
type medicationReport struct {
	Count int              `json:"count"`
	Items []medicationItem `json:"items"`
}

// recorderItem 是某位成员的记录条数。
type recorderItem struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Count int    `json:"count"`
}

// recorderReport 是按记录人聚合的统计。
type recorderReport struct {
	Total int            `json:"total"`
	Items []recorderItem `json:"items"`
}

// comparisonMetric 是单个指标与上一周期的对比。
type comparisonMetric struct {
	Key      string   `json:"key"`
	Current  float64  `json:"current"`
	Previous float64  `json:"previous"`
	Change   *float64 `json:"change"`
}

// comparisonReport 是与紧邻的前一等长周期的对比结果。
type comparisonReport struct {
	From          string             `json:"from"`
	To            string             `json:"to"`
	Days          int                `json:"days"`
	Items         []comparisonMetric `json:"items"`
	PreviousDaily []reportDay        `json:"previous_daily"`
	// 仅在单日窗口下发 CurrentHours / PreviousHours；多日窗口的按天序列只有一个点，画不出曲线。
	CurrentHours  []reportHour `json:"current_hours,omitempty"`
	PreviousHours []reportHour `json:"previous_hours,omitempty"`
}

// reportsResponse 是统计接口的整体响应。
type reportsResponse struct {
	Range      reportRange      `json:"range"`
	Daily      []reportDay      `json:"daily"`
	Feeding    feedingReport    `json:"feeding"`
	Sleep      sleepReport      `json:"sleep"`
	Diaper     diaperReport     `json:"diaper"`
	Tummy      tummyReport      `json:"tummy"`
	Pumping    pumpingReport    `json:"pumping"`
	Medication medicationReport `json:"medication"`
	Recorders  recorderReport   `json:"recorders"`
	Compare    comparisonReport `json:"compare"`
}

// round1 把数值四舍五入到一位小数。
func round1(v float64) float64 {
	return math.Round(v*10) / 10
}

// isNightHour 判断小时是否落在夜间喂养统计窗口（22:00–05:59）。
func isNightHour(hour int) bool {
	return hour >= 22 || hour < 6
}

// clockMean 把时刻当作角度求平均，避免跨午夜的时间（如 23:30 与 00:30）
// 被算成毫无意义的正午。
func clockMean(values []int) string {
	if len(values) == 0 {
		return ""
	}
	var sin, cos float64
	for _, value := range values {
		angle := 2 * math.Pi * float64(value) / (24 * 60)
		sin += math.Sin(angle)
		cos += math.Cos(angle)
	}
	angle := math.Atan2(sin, cos)
	if angle < 0 {
		angle += 2 * math.Pi
	}
	minutes := int(math.Round(angle*24*60/(2*math.Pi))) % (24 * 60)
	return fmt.Sprintf("%02d:%02d", minutes/60, minutes%60)
}

// nightSleep 表示一段夜间睡眠。
type nightSleep struct {
	Start time.Time
	End   time.Time
}

// nightKey 把午夜后开始的睡眠归到前一晚，使被夜醒打断的一夜仍算作同一晚。
func nightKey(local time.Time) string {
	if local.Hour() < 12 {
		local = local.AddDate(0, 0, -1)
	}
	return local.Format("2006-01-02")
}

// countNightWakings 把距上一段结束两小时内开始的夜睡视为一次夜醒，而非新的一夜。
func countNightWakings(spans []nightSleep) int {
	if len(spans) < 2 {
		return 0
	}
	sorted := append([]nightSleep(nil), spans...)
	sort.Slice(sorted, func(i, j int) bool {
		return sorted[i].Start.Before(sorted[j].Start)
	})
	wakings := 0
	for i := 1; i < len(sorted); i++ {
		gap := sorted[i].Start.Sub(sorted[i-1].End)
		if gap < 0 || gap > 2*time.Hour {
			continue
		}
		hour := sorted[i].Start.Hour()
		if hour >= 18 || hour < 9 {
			wakings++
		}
	}
	return wakings
}

// intervalBuckets 定义喂养间隔的分桶边界（分钟）。
var intervalBuckets = []struct {
	key string
	max int
}{
	{"<1h", 60},
	{"1-2h", 120},
	{"2-3h", 180},
	{"3-4h", 240},
	{"4h+", 1 << 30},
}

// intervalBucketKey 返回喂养间隔所属的分桶。
func intervalBucketKey(minutes int) string {
	for _, bucket := range intervalBuckets {
		if minutes < bucket.max {
			return bucket.key
		}
	}
	return intervalBuckets[len(intervalBuckets)-1].key
}

// sortedCounters 按次数降序生成分组计数，次数相同时按 key 升序。
func sortedCounters(counts map[string]int, amounts map[string]float64) []reportCounter {
	items := make([]reportCounter, 0, len(counts))
	for key, count := range counts {
		items = append(items, reportCounter{Key: key, Count: count, Amount: math.Round(amounts[key]*10) / 10})
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Count == items[j].Count {
			return items[i].Key < items[j].Key
		}
		return items[i].Count > items[j].Count
	})
	return items
}

// dominantUnit 返回某类喂养中出现次数最多的单位。
func dominantUnit(counts map[string]int) string {
	best, bestCount := "", -1
	for unit, count := range counts {
		if count > bestCount || (count == bestCount && unit < best) {
			best, bestCount = unit, count
		}
	}
	return best
}

// reportWindow 是解析后的统计时间窗口。
type reportWindow struct {
	Start time.Time
	End   time.Time
	From  string
	To    string
	Days  int
}

// parseReportWindow 接受 ?days=7 或显式的 ?from=&to=（按家庭时区），最长 366 天。
func (a *API) parseReportWindow(c *gin.Context) (reportWindow, int, string) {
	now := time.Now().In(a.loc)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, a.loc)

	fromRaw, toRaw := c.Query("from"), c.Query("to")
	if fromRaw != "" || toRaw != "" {
		if fromRaw == "" || toRaw == "" {
			return reportWindow{}, http.StatusBadRequest, "自定义范围需要同时提供开始和结束日期"
		}
		start, err := time.ParseInLocation("2006-01-02", fromRaw, a.loc)
		if err != nil {
			return reportWindow{}, http.StatusBadRequest, "开始日期格式应为 YYYY-MM-DD"
		}
		end, err := time.ParseInLocation("2006-01-02", toRaw, a.loc)
		if err != nil {
			return reportWindow{}, http.StatusBadRequest, "结束日期格式应为 YYYY-MM-DD"
		}
		if end.Before(start) {
			return reportWindow{}, http.StatusBadRequest, "结束日期不能早于开始日期"
		}
		days := 0
		for day := start; !day.After(end); day = day.AddDate(0, 0, 1) {
			days++
			if days > 366 {
				return reportWindow{}, http.StatusBadRequest, "一次最多统计 366 天"
			}
		}
		return reportWindow{
			Start: start,
			End:   end,
			From:  start.Format("2006-01-02"),
			To:    end.Format("2006-01-02"),
			Days:  days,
		}, http.StatusOK, ""
	}

	days := 7
	if raw := c.Query("days"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v >= 1 && v <= 365 {
			days = v
		}
	}
	return reportWindow{
		Start: today.AddDate(0, 0, -(days - 1)),
		End:   today,
		From:  today.AddDate(0, 0, -(days - 1)).Format("2006-01-02"),
		To:    today.Format("2006-01-02"),
		Days:  days,
	}, http.StatusOK, ""
}

// Reports 返回聚合统计报表。
func (a *API) Reports(c *gin.Context) {
	resp, _, status, message := a.buildReports(c)
	if status != http.StatusOK {
		fail(c, status, message)
		return
	}
	c.JSON(http.StatusOK, resp)
}

// buildReports 生成统计响应，同时返回宝宝信息和错误状态，供 CSV 接口复用。
func (a *API) buildReports(c *gin.Context) (*reportsResponse, *model.Child, int, string) {
	var child model.Child
	var err error
	if childID := c.Query("child_id"); childID != "" {
		err = a.db.First(&child, "id = ?", childID).Error
	} else {
		err = a.db.Order("created_at asc").First(&child).Error
	}
	if err != nil {
		return nil, nil, http.StatusNotFound, "请先添加宝宝"
	}

	window, status, message := a.parseReportWindow(c)
	if status != http.StatusOK {
		return nil, nil, status, message
	}
	start, days := window.Start, window.Days
	from, to := window.From, window.To

	var entries []model.Entry
	if err := a.db.Where("child_id = ? AND local_date >= ? AND local_date <= ?", child.ID, from, to).
		Order("started_at asc").Find(&entries).Error; err != nil {
		return nil, nil, http.StatusInternalServerError, "读取报表数据失败"
	}

	daily := make([]reportDay, days)
	index := make(map[string]int, days)
	for i := 0; i < days; i++ {
		date := start.AddDate(0, 0, i)
		daily[i] = reportDay{Date: date.Format("2006-01-02")}
		index[daily[i].Date] = i
	}

	resp := reportsResponse{
		Range: reportRange{From: from, To: to, Days: days},
		Daily: daily,
	}
	resp.Feeding.ByHour = make([]int, 24)
	resp.Sleep.ByHour = make([]int, 24)
	resp.Tummy.ByHour = make([]int, 24)
	resp.Pumping.ByHour = make([]int, 24)

	predictBreastfeed := a.breastfeedingPredictionEnabled()
	currentHours := make([]reportHour, 24)
	for hour := range currentHours {
		currentHours[hour] = reportHour{Hour: hour}
	}

	feedingTimes := make([]time.Time, 0, len(entries))
	timedTotal := 0
	bathTotal := 0
	intervalCounts := map[string]int{}
	recorderCounts := map[string]int{}
	var nightSleeps []nightSleep
	var bedtimeMinutes, wakeMinutes []int
	nightDates := map[string]bool{}
	typeCounts := map[string]int{}
	typeAmounts := map[string]float64{}
	typeUnits := map[string]map[string]int{}
	methodCounts := map[string]int{}
	methodAmounts := map[string]float64{}
	colorCounts := map[string]int{}
	medications := map[string]*medicationItem{}

	for _, e := range entries {
		dayIdx, ok := index[e.LocalDate]
		if !ok {
			continue
		}
		day := &daily[dayIdx]
		hour := e.StartedAt.In(a.loc).Hour()
		amount := amountOf(e)
		recorderCounts[e.CreatedBy]++

		switch e.Kind {
		case model.KindFeeding:
			formulaAmount := formulaAmountOf(e)
			breastMilkAmount := breastMilkSupplementAmountOf(e)
			totalAmount, estimatedAmount := feedingAmounts(e, child, a.loc, predictBreastfeed)
			day.FeedingCount++
			day.FeedingAmount += totalAmount
			day.FeedingEstimatedAmount += estimatedAmount
			resp.Feeding.Count++
			resp.Feeding.Amount += totalAmount
			resp.Feeding.EstimatedAmount += estimatedAmount
			resp.Feeding.ByHour[hour]++
			// 单日窗口额外累计逐小时数据，供对比曲线使用。
			if days == 1 {
				currentHours[hour].FeedingCount++
				currentHours[hour].FeedingAmount += totalAmount
			}
			feedingTimes = append(feedingTimes, e.StartedAt)
			if totalAmount > 0 {
				resp.Feeding.AmountCount++
			}
			if estimatedAmount > 0 {
				resp.Feeding.EstimatedCount++
			}
			if isNightHour(hour) {
				resp.Feeding.NightCount++
				resp.Feeding.NightAmount += totalAmount
			}
			if minutes := durationMinutes(e); minutes > 0 {
				resp.Feeding.TimedCount++
				timedTotal += minutes
			}

			kind := "未填写"
			if v, ok := e.Data["type"].(string); ok && v != "" {
				kind = v
			}
			typeCounts[kind]++
			typeAmounts[kind] += amount + estimatedAmount
			if e.Unit != "" {
				if typeUnits[kind] == nil {
					typeUnits[kind] = map[string]int{}
				}
				typeUnits[kind][e.Unit]++
			}
			if estimatedAmount > 0 {
				if typeUnits[kind] == nil {
					typeUnits[kind] = map[string]int{}
				}
				typeUnits[kind]["ml"]++
			}
			// 亲喂记录里也可能附带瓶喂：配方奶单独算一类，挤出的母乳仍归入母乳行。
			if formulaAmount > 0 && kind != "formula" {
				typeCounts["formula"]++
				typeAmounts["formula"] += formulaAmount
				if typeUnits["formula"] == nil {
					typeUnits["formula"] = map[string]int{}
				}
				typeUnits["formula"]["ml"]++
			}
			if breastMilkAmount > 0 {
				typeAmounts["breast milk"] += breastMilkAmount
				if typeUnits["breast milk"] == nil {
					typeUnits["breast milk"] = map[string]int{}
				}
				typeUnits["breast milk"]["ml"]++
			}
			method := "未填写"
			if v, ok := e.Data["method"].(string); ok && v != "" {
				method = v
			}
			methodCounts[method]++
			methodAmounts[method] += amount + estimatedAmount
		case model.KindDiaper:
			day.DiaperCount++
			resp.Diaper.Count++
			if days == 1 {
				currentHours[hour].DiaperCount++
			}
			wet, _ := e.Data["wet"].(bool)
			solid, _ := e.Data["solid"].(bool)
			if wet {
				day.DiaperWet++
				resp.Diaper.Wet++
			}
			if solid {
				day.DiaperSolid++
				resp.Diaper.Solid++
			}
			if wet && solid {
				resp.Diaper.Both++
			}
			if color, ok := e.Data["color"].(string); ok && color != "" {
				colorCounts[color]++
			}
		case model.KindSleep:
			minutes := durationMinutes(e)
			day.SleepMinutes += minutes
			resp.Sleep.TotalMinutes += minutes
			if minutes > resp.Sleep.LongestMinutes {
				resp.Sleep.LongestMinutes = minutes
			}
			nap, _ := e.Data["nap"].(bool)
			if nap {
				day.NapCount++
				day.NapMinutes += minutes
				resp.Sleep.NapCount++
				resp.Sleep.NapMinutes += minutes
			} else {
				day.NightMinutes += minutes
				resp.Sleep.NightMinutes += minutes
				if minutes > resp.Sleep.LongestNightMinutes {
					resp.Sleep.LongestNightMinutes = minutes
				}
				localStart := e.StartedAt.In(a.loc)
				nightDates[nightKey(localStart)] = true
				bedtimeMinutes = append(bedtimeMinutes, localStart.Hour()*60+localStart.Minute())
				if e.EndedAt != nil {
					localEnd := e.EndedAt.In(a.loc)
					wakeMinutes = append(wakeMinutes, localEnd.Hour()*60+localEnd.Minute())
					nightSleeps = append(nightSleeps, nightSleep{Start: localStart, End: localEnd})
				}
			}
			resp.Sleep.ByHour[hour]++
			if days == 1 {
				currentHours[hour].SleepMinutes += minutes
			}
		case model.KindTummyTime:
			minutes := durationMinutes(e)
			day.TummyMinutes += minutes
			resp.Tummy.Sessions++
			resp.Tummy.Minutes += minutes
			resp.Tummy.ByHour[hour]++
			if days == 1 {
				currentHours[hour].TummyMinutes += minutes
			}
			if minutes > resp.Tummy.LongestMinutes {
				resp.Tummy.LongestMinutes = minutes
			}
		case model.KindPumping:
			day.PumpingAmount += amount
			resp.Pumping.Sessions++
			resp.Pumping.Amount += amount
			resp.Pumping.ByHour[hour]++
			if days == 1 {
				currentHours[hour].PumpingAmount += amount
			}
		case model.KindMedication:
			day.MedicationCount++
			name := "未命名"
			if v, ok := e.Data["name"].(string); ok && v != "" {
				name = v
			}
			if item, ok := medications[name]; ok {
				item.Count++
				at := e.StartedAt
				if item.LastAt == nil || at.After(*item.LastAt) {
					item.LastAt = &at
				}
			} else {
				at := e.StartedAt
				medications[name] = &medicationItem{Name: name, Count: 1, LastAt: &at}
			}
			resp.Medication.Count++
		case model.KindBath:
			day.BathCount++
			bathTotal++
		}
	}

	for i := range daily {
		daily[i].FeedingAmount = math.Round(daily[i].FeedingAmount*10) / 10
		daily[i].FeedingEstimatedAmount = math.Round(daily[i].FeedingEstimatedAmount*10) / 10
		daily[i].PumpingAmount = math.Round(daily[i].PumpingAmount*10) / 10
	}
	if days == 1 {
		for i := range currentHours {
			currentHours[i].FeedingAmount = round1(currentHours[i].FeedingAmount)
			currentHours[i].PumpingAmount = round1(currentHours[i].PumpingAmount)
		}
	}

	resp.Feeding.Amount = round1(resp.Feeding.Amount)
	resp.Feeding.EstimatedAmount = round1(resp.Feeding.EstimatedAmount)
	resp.Feeding.NightAmount = round1(resp.Feeding.NightAmount)
	resp.Feeding.ByType = sortedCounters(typeCounts, typeAmounts)
	for i := range resp.Feeding.ByType {
		item := &resp.Feeding.ByType[i]
		if units := typeUnits[item.Key]; len(units) > 0 {
			item.Unit = dominantUnit(units)
		}
	}
	resp.Feeding.ByMethod = sortedCounters(methodCounts, methodAmounts)
	resp.Diaper.ByColor = sortedCounters(colorCounts, nil)

	if resp.Feeding.AmountCount > 0 {
		resp.Feeding.AvgAmount = round1(resp.Feeding.Amount / float64(resp.Feeding.AmountCount))
	}
	if resp.Feeding.TimedCount > 0 {
		resp.Feeding.AvgMinutes = timedTotal / resp.Feeding.TimedCount
	}
	if days > 0 {
		resp.Feeding.AvgCountPerDay = round1(float64(resp.Feeding.Count) / float64(days))
		resp.Feeding.AvgAmountPerDay = round1(resp.Feeding.Amount / float64(days))
		resp.Feeding.NightAvgCount = round1(float64(resp.Feeding.NightCount) / float64(days))
	}

	// 只统计 12 小时内的正数间隔，长时间断档不参与均值计算。
	if len(feedingTimes) > 1 {
		gaps := make([]int, 0, len(feedingTimes)-1)
		total := 0
		for i := 1; i < len(feedingTimes); i++ {
			minutes := int(feedingTimes[i].Sub(feedingTimes[i-1]).Minutes())
			if minutes > 0 && minutes <= 12*60 {
				gaps = append(gaps, minutes)
				total += minutes
				intervalCounts[intervalBucketKey(minutes)]++
			}
		}
		if len(gaps) > 0 {
			resp.Feeding.AvgIntervalMinutes = total / len(gaps)
			sorted := append([]int(nil), gaps...)
			sort.Ints(sorted)
			mid := len(sorted) / 2
			if len(sorted)%2 == 0 {
				resp.Feeding.MedianIntervalMinutes = (sorted[mid-1] + sorted[mid]) / 2
			} else {
				resp.Feeding.MedianIntervalMinutes = sorted[mid]
			}
		}
	}

	resp.Feeding.ByInterval = make([]reportCounter, 0, len(intervalBuckets))
	for _, bucket := range intervalBuckets {
		resp.Feeding.ByInterval = append(resp.Feeding.ByInterval, reportCounter{
			Key:   bucket.key,
			Count: intervalCounts[bucket.key],
		})
	}

	if days > 0 {
		resp.Sleep.AvgMinutesPerDay = resp.Sleep.TotalMinutes / days
	}
	if resp.Sleep.NapCount > 0 {
		resp.Sleep.AvgNapMinutes = resp.Sleep.NapMinutes / resp.Sleep.NapCount
	}
	resp.Sleep.Nights = len(nightDates)
	resp.Sleep.NightWakings = countNightWakings(nightSleeps)
	resp.Sleep.AvgBedtime = clockMean(bedtimeMinutes)
	resp.Sleep.AvgWake = clockMean(wakeMinutes)
	if resp.Tummy.Sessions > 0 {
		resp.Tummy.AvgMinutes = resp.Tummy.Minutes / resp.Tummy.Sessions
	}
	if resp.Pumping.Sessions > 0 {
		resp.Pumping.Amount = math.Round(resp.Pumping.Amount*10) / 10
		resp.Pumping.AvgAmount = math.Round(resp.Pumping.Amount/float64(resp.Pumping.Sessions)*10) / 10
	}

	resp.Medication.Items = make([]medicationItem, 0, len(medications))
	for _, item := range medications {
		resp.Medication.Items = append(resp.Medication.Items, *item)
	}
	sort.Slice(resp.Medication.Items, func(i, j int) bool {
		if resp.Medication.Items[i].Count == resp.Medication.Items[j].Count {
			return resp.Medication.Items[i].Name < resp.Medication.Items[j].Name
		}
		return resp.Medication.Items[i].Count > resp.Medication.Items[j].Count
	})

	// 按记录人聚合统计，并从成员表补全姓名。
	// Items 保持非 nil 切片，空区间才会序列化为 [] 而不是 null。
	resp.Recorders.Total = len(entries)
	resp.Recorders.Items = make([]recorderItem, 0, len(recorderCounts))
	recorderIDs := make([]string, 0, len(recorderCounts))
	for id := range recorderCounts {
		recorderIDs = append(recorderIDs, id)
	}
	names := map[string]string{}
	if len(recorderIDs) > 0 {
		var users []model.User
		if err := a.db.Select("id", "name", "username").
			Where("id IN ?", recorderIDs).Find(&users).Error; err != nil {
			return nil, nil, http.StatusInternalServerError, "读取成员信息失败"
		}
		for _, user := range users {
			name := user.Name
			if name == "" {
				name = user.Username
			}
			names[user.ID] = name
		}
	}
	for id, count := range recorderCounts {
		name := names[id]
		if name == "" {
			name = "已移除成员"
		}
		resp.Recorders.Items = append(resp.Recorders.Items, recorderItem{
			ID:    id,
			Name:  name,
			Count: count,
		})
	}
	sort.Slice(resp.Recorders.Items, func(i, j int) bool {
		if resp.Recorders.Items[i].Count == resp.Recorders.Items[j].Count {
			return resp.Recorders.Items[i].Name < resp.Recorders.Items[j].Name
		}
		return resp.Recorders.Items[i].Count > resp.Recorders.Items[j].Count
	})

	// 与紧邻的前一等长周期做对比。
	prevEnd := window.Start.AddDate(0, 0, -1)
	prevStart := prevEnd.AddDate(0, 0, -(window.Days - 1))
	prevDaily := make([]reportDay, window.Days)
	prevIndex := make(map[string]int, window.Days)
	for i := 0; i < window.Days; i++ {
		date := prevStart.AddDate(0, 0, i)
		prevDaily[i] = reportDay{Date: date.Format("2006-01-02")}
		prevIndex[prevDaily[i].Date] = i
	}
	prevHours := make([]reportHour, 24)
	for hour := range prevHours {
		prevHours[hour] = reportHour{Hour: hour}
	}
	resp.Compare = comparisonReport{
		From:          prevStart.Format("2006-01-02"),
		To:            prevEnd.Format("2006-01-02"),
		Days:          window.Days,
		PreviousDaily: prevDaily,
	}
	if days == 1 {
		resp.Compare.CurrentHours = currentHours
		resp.Compare.PreviousHours = prevHours
	}
	var prevEntries []model.Entry
	if err := a.db.Where("child_id = ? AND local_date >= ? AND local_date <= ?", child.ID,
		resp.Compare.From, resp.Compare.To).Find(&prevEntries).Error; err != nil {
		return nil, nil, http.StatusInternalServerError, "读取对比数据失败"
	}
	prevTotals := map[string]float64{}
	for _, e := range prevEntries {
		dayIdx, ok := prevIndex[e.LocalDate]
		if !ok {
			continue
		}
		day := &prevDaily[dayIdx]
		hour := e.StartedAt.In(a.loc).Hour()
		amount := amountOf(e)
		switch e.Kind {
		case model.KindFeeding:
			totalAmount, estimatedAmount := feedingAmounts(e, child, a.loc, predictBreastfeed)
			day.FeedingCount++
			day.FeedingAmount += totalAmount
			day.FeedingEstimatedAmount += estimatedAmount
			prevTotals["feeding_count"]++
			prevTotals["feeding_amount"] += totalAmount
			if days == 1 {
				prevHours[hour].FeedingCount++
				prevHours[hour].FeedingAmount += totalAmount
			}
		case model.KindDiaper:
			day.DiaperCount++
			wet, _ := e.Data["wet"].(bool)
			solid, _ := e.Data["solid"].(bool)
			if wet {
				day.DiaperWet++
			}
			if solid {
				day.DiaperSolid++
			}
			prevTotals["diaper_count"]++
			if days == 1 {
				prevHours[hour].DiaperCount++
			}
		case model.KindSleep:
			minutes := durationMinutes(e)
			day.SleepMinutes += minutes
			if nap, _ := e.Data["nap"].(bool); nap {
				day.NapCount++
				day.NapMinutes += minutes
			} else {
				day.NightMinutes += minutes
			}
			prevTotals["sleep_minutes"] += float64(minutes)
			if days == 1 {
				prevHours[hour].SleepMinutes += minutes
			}
		case model.KindTummyTime:
			minutes := durationMinutes(e)
			day.TummyMinutes += minutes
			prevTotals["tummy_minutes"] += float64(minutes)
			if days == 1 {
				prevHours[hour].TummyMinutes += minutes
			}
		case model.KindPumping:
			day.PumpingAmount += amount
			prevTotals["pumping_amount"] += amount
			if days == 1 {
				prevHours[hour].PumpingAmount += amount
			}
		case model.KindMedication:
			day.MedicationCount++
		case model.KindBath:
			day.BathCount++
			prevTotals["bath_count"]++
		}
	}
	for i := range prevDaily {
		prevDaily[i].FeedingAmount = round1(prevDaily[i].FeedingAmount)
		prevDaily[i].FeedingEstimatedAmount = round1(prevDaily[i].FeedingEstimatedAmount)
		prevDaily[i].PumpingAmount = round1(prevDaily[i].PumpingAmount)
	}
	if days == 1 {
		for i := range prevHours {
			prevHours[i].FeedingAmount = round1(prevHours[i].FeedingAmount)
			prevHours[i].PumpingAmount = round1(prevHours[i].PumpingAmount)
		}
	}
	resp.Compare.PreviousDaily = prevDaily
	currentTotals := map[string]float64{
		"feeding_count":  float64(resp.Feeding.Count),
		"feeding_amount": resp.Feeding.Amount,
		"diaper_count":   float64(resp.Diaper.Count),
		"sleep_minutes":  float64(resp.Sleep.TotalMinutes),
		"tummy_minutes":  float64(resp.Tummy.Minutes),
		"pumping_amount": resp.Pumping.Amount,
		"bath_count":     float64(bathTotal),
	}
	for _, key := range []string{
		"feeding_count", "feeding_amount", "sleep_minutes",
		"diaper_count", "tummy_minutes", "pumping_amount", "bath_count",
	} {
		current := round1(currentTotals[key])
		previous := round1(prevTotals[key])
		item := comparisonMetric{Key: key, Current: current, Previous: previous}
		if previous > 0 {
			change := round1((current - previous) / previous * 100)
			item.Change = &change
		}
		resp.Compare.Items = append(resp.Compare.Items, item)
	}

	return &resp, &child, http.StatusOK, ""
}
