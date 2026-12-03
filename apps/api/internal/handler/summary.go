package handler

import (
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"baby-records/api/internal/model"
)

// todayStats 是当天的记录汇总。
type todayStats struct {
	Date                   string  `json:"date"`
	FeedingCount           int     `json:"feeding_count"`
	FeedingAmount          float64 `json:"feeding_amount"`
	FeedingEstimatedAmount float64 `json:"feeding_estimated_amount"`
	DiaperCount            int     `json:"diaper_count"`
	SleepMinutes           int     `json:"sleep_minutes"`
	NapCount               int     `json:"nap_count"`
	TummyMinutes           int     `json:"tummy_minutes"`
	BathCount              int     `json:"bath_count"`
}

// medicationOption 是快捷用药选项，含名称、剂量、单位和使用次数。
type medicationOption struct {
	Name   string    `json:"name"`
	Amount float64   `json:"amount"`
	Unit   string    `json:"unit"`
	Count  int       `json:"count"`
	LastAt time.Time `json:"last_at"`
}

// summaryResponse 是首页概览的响应。
type summaryResponse struct {
	Child             model.Child             `json:"child"`
	Last              map[string]*model.Entry `json:"last"`
	Today             todayStats              `json:"today"`
	Recent            []model.Entry           `json:"recent"`
	Settings          familySettings          `json:"settings"`
	Medications       []medicationOption      `json:"medications"`
	FeedingPrediction *feedingPrediction      `json:"feeding_prediction,omitempty"`
}

// Summary 返回首页概览：当天统计、各类最近记录、最近条目、设置、用药选项和喂养预测。
func (a *API) Summary(c *gin.Context) {
	var child model.Child
	var err error
	if childID := c.Query("child_id"); childID != "" {
		err = a.db.First(&child, "id = ?", childID).Error
	} else {
		err = a.db.Order("created_at asc").First(&child).Error
	}
	if err != nil {
		fail(c, http.StatusNotFound, "请先添加宝宝")
		return
	}

	now := time.Now().In(a.loc)
	today := now.Format("2006-01-02")
	var entries []model.Entry
	if err := a.db.Where("child_id = ? AND local_date = ?", child.ID, today).
		Order("started_at asc").Find(&entries).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取今日记录失败")
		return
	}

	stats := todayStats{Date: today}
	settings := a.currentFamilySettings()
	predictBreastfeed := settings.BreastfeedPrediction
	for _, e := range entries {
		switch e.Kind {
		case model.KindFeeding:
			amount, estimated := feedingAmounts(e, child, a.loc, predictBreastfeed)
			stats.FeedingCount++
			stats.FeedingAmount += amount
			stats.FeedingEstimatedAmount += estimated
		case model.KindDiaper:
			stats.DiaperCount++
		case model.KindSleep:
			stats.SleepMinutes += durationMinutes(e)
			if e.Data != nil {
				if nap, ok := e.Data["nap"].(bool); ok && nap {
					stats.NapCount++
				}
			}
		case model.KindTummyTime:
			stats.TummyMinutes += durationMinutes(e)
		case model.KindBath:
			stats.BathCount++
		}
	}
	stats.FeedingAmount = round1(stats.FeedingAmount)
	stats.FeedingEstimatedAmount = round1(stats.FeedingEstimatedAmount)

	last := map[string]*model.Entry{}
	for _, kind := range []string{
		model.KindFeeding, model.KindDiaper, model.KindSleep, model.KindTummyTime, model.KindBath,
	} {
		var e model.Entry
		if err := a.db.Where("child_id = ? AND kind = ?", child.ID, kind).
			Order("started_at desc").First(&e).Error; err == nil {
			last[kind] = &e
		}
	}

	// 单独的「上次便便」：只找 solid=true 的尿布，最近一次湿尿布不会覆盖它。
	var poop model.Entry
	if err := a.db.Where(
		`child_id = ? AND kind = ? AND (instr(data, '"solid":true') > 0 OR instr(data, '"solid": true') > 0)`,
		child.ID, model.KindDiaper,
	).Order("started_at desc").First(&poop).Error; err == nil {
		last["poop"] = &poop
	}

	var recent []model.Entry
	if err := a.db.Where("child_id = ?", child.ID).
		Order("started_at desc").Limit(6).Find(&recent).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取最近记录失败")
		return
	}

	c.JSON(http.StatusOK, summaryResponse{
		Child:             child,
		Last:              last,
		Today:             stats,
		Recent:            recent,
		Settings:          settings,
		Medications:       a.medicationOptions(child.ID),
		FeedingPrediction: a.feedingPredictionFor(child.ID, now),
	})
}

// medicationOptions 从真实记录中生成快捷用药选项：保存过的「名称/剂量/单位」组合下次可直接选择。
// 在 Go 中分组而不依赖 SQL JSON1，是因为纯 Go SQLite 驱动不一定编译了 JSON1。
func (a *API) medicationOptions(childID string) []medicationOption {
	var entries []model.Entry
	if err := a.db.Select("data", "amount", "unit", "started_at").
		Where("child_id = ? AND kind = ?", childID, model.KindMedication).
		Order("started_at desc").
		Limit(500).
		Find(&entries).Error; err != nil {
		return []medicationOption{}
	}

	type optionKey struct {
		name   string
		amount float64
		unit   string
	}
	byKey := map[optionKey]*medicationOption{}
	for _, entry := range entries {
		name := ""
		if entry.Data != nil {
			name, _ = entry.Data["name"].(string)
		}
		name = strings.TrimSpace(name)
		if name == "" {
			continue
		}
		amount := 0.0
		if entry.Amount != nil {
			amount = *entry.Amount
		}
		key := optionKey{name: name, amount: amount, unit: entry.Unit}
		if item, ok := byKey[key]; ok {
			item.Count++
			if entry.StartedAt.After(item.LastAt) {
				item.LastAt = entry.StartedAt
			}
		} else {
			byKey[key] = &medicationOption{
				Name:   name,
				Amount: amount,
				Unit:   entry.Unit,
				Count:  1,
				LastAt: entry.StartedAt,
			}
		}
	}

	options := make([]medicationOption, 0, len(byKey))
	for _, item := range byKey {
		options = append(options, *item)
	}
	sort.Slice(options, func(i, j int) bool {
		if options[i].Count != options[j].Count {
			return options[i].Count > options[j].Count
		}
		if !options[i].LastAt.Equal(options[j].LastAt) {
			return options[i].LastAt.After(options[j].LastAt)
		}
		return options[i].Name < options[j].Name
	})
	if len(options) > 30 {
		options = options[:30]
	}
	return options
}

// amountOf 优先取记录的 amount 字段，缺省时再读 data.amount。
func amountOf(e model.Entry) float64 {
	if e.Amount != nil {
		return *e.Amount
	}
	if e.Data != nil {
		if v, ok := e.Data["amount"].(float64); ok {
			return v
		}
	}
	return 0
}

// formulaAmountOf 返回亲喂记录里额外记录的配方奶奶量。
// 它存放在 data 中，使亲喂部分的顶层 amount 可以留空。
func formulaAmountOf(e model.Entry) float64 {
	if e.Kind != model.KindFeeding || e.Data == nil {
		return 0
	}
	if v, ok := e.Data["formula_amount"].(float64); ok {
		return v
	}
	return 0
}

// breastMilkSupplementAmountOf 返回亲喂之后瓶喂的挤出母乳量。
func breastMilkSupplementAmountOf(e model.Entry) float64 {
	if e.Kind != model.KindFeeding || e.Data == nil {
		return 0
	}
	if v, ok := e.Data["breast_milk_amount"].(float64); ok {
		return v
	}
	return 0
}

// durationMinutes 返回记录时长（分钟），缺少结束时间或时间倒挂时返回 0。
func durationMinutes(e model.Entry) int {
	if e.EndedAt == nil {
		return 0
	}
	m := int(e.EndedAt.Sub(e.StartedAt).Minutes())
	if m < 0 {
		return 0
	}
	return m
}
