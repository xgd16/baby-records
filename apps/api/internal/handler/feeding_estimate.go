package handler

import (
	"math"
	"time"

	"baby-records/api/internal/model"
)

// settingBreastfeedPrediction 是家庭级开关，控制报表是否按时长估算亲喂奶量。
const settingBreastfeedPrediction = "breastfeed_prediction"

// breastfeedRateForAge 按日龄返回近似的泌乳速度（ml/分钟）。
// 亲喂宝宝单次约摄入 100–130 ml；月龄小的宝宝吃得更久更慢，3–6 个月时效率最高。
// 数值刻意偏保守，只用于趋势对比，不用于医疗或喂养决策。
func breastfeedRateForAge(ageDays int) float64 {
	switch {
	case ageDays < 7:
		return 1.5
	case ageDays < 30:
		return 3
	case ageDays < 90:
		return 4
	case ageDays < 180:
		return 5
	case ageDays < 365:
		return 4.5
	default:
		return 3.5
	}
}

// estimateBreastfeedAmount 把亲喂时长换算为近似奶量。
// 单次上限 240 ml，避免忘记关计时器导致每日总量失真。
func estimateBreastfeedAmount(minutes, ageDays int) float64 {
	if minutes <= 0 || ageDays < 0 {
		return 0
	}
	amount := float64(minutes) * breastfeedRateForAge(ageDays)
	if amount > 240 {
		amount = 240
	}
	return math.Round(amount)
}

// isDirectBreastEntry 判断记录是否为直接亲喂（含接乳/吸吮），而非瓶喂挤出的母乳。
func isDirectBreastEntry(e model.Entry) bool {
	if e.Kind != model.KindFeeding || e.Data == nil {
		return false
	}
	if feedType, _ := e.Data["type"].(string); feedType != "" && feedType != "breast milk" {
		return false
	}
	method, _ := e.Data["method"].(string)
	switch method {
	case "left breast", "right breast", "both breasts":
		return true
	default:
		return false
	}
}

// ageDaysAt 按家庭时区和档案中的出生日期计算宝宝在指定时刻的日龄（整天）。
func ageDaysAt(child model.Child, at time.Time, loc *time.Location) int {
	birth, err := time.ParseInLocation("2006-01-02", child.BirthDate, loc)
	if err != nil {
		return 0
	}
	local := at.In(loc)
	day := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc)
	days := int(day.Sub(birth).Hours() / 24)
	if days < 0 {
		return 0
	}
	return days
}

// feedingAmounts 返回单条喂养记录的总奶量，以及其中按时长估算的部分。
// 显式填写的奶量优先，避免把实测奶量重复计入。
func feedingAmounts(e model.Entry, child model.Child, loc *time.Location, predict bool) (total, estimated float64) {
	measured := amountOf(e) + formulaAmountOf(e) + breastMilkSupplementAmountOf(e)
	if predict && isDirectBreastEntry(e) && amountOf(e) == 0 {
		minutes := durationMinutes(e)
		if minutes > 0 {
			estimated = estimateBreastfeedAmount(minutes, ageDaysAt(child, e.StartedAt, loc))
		}
	}
	return measured + estimated, estimated
}

// settingBool 读取布尔设置，兼容 "true" 和 "1" 两种取值。
func (a *API) settingBool(key string) bool {
	var setting model.Setting
	if err := a.db.First(&setting, "key = ?", key).Error; err != nil {
		return false
	}
	return setting.Value == "true" || setting.Value == "1"
}

// saveSetting 保存一条家庭设置。
func (a *API) saveSetting(key, value string) error {
	return a.db.Save(&model.Setting{Key: key, Value: value}).Error
}

// breastfeedingPredictionEnabled 判断亲喂奶量估算是否已开启。
func (a *API) breastfeedingPredictionEnabled() bool {
	return a.settingBool(settingBreastfeedPrediction)
}
