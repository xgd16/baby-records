package ai

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"

	"baby-records/api/internal/model"
)

// Draft 是从一句话解析出的记录草稿，供 AI 草稿确认流程使用。
type Draft struct {
	Intent        string         `json:"intent"`
	ChildID       string         `json:"child_id"`
	StartedAt     time.Time      `json:"started_at"`
	EndedAt       *time.Time     `json:"ended_at"`
	Amount        *float64       `json:"amount"`
	Unit          string         `json:"unit"`
	Data          map[string]any `json:"data"`
	Note          string         `json:"note"`
	Confidence    float64        `json:"confidence"`
	MissingFields []string       `json:"missing_fields"`
	RawText       string         `json:"raw_text"`
}

var (
	// amountRe 匹配数值加单位。
	amountRe = regexp.MustCompile(`(?i)([0-9]+(?:\.[0-9]+)?)\s*(ml|毫升|oz|kg|公斤|g|克|iu|国际单位|tablets|片|pills|颗|capsules|粒|drops|滴|sticks|支|sachets|袋|spoons|勺)`)
	// durationRe 匹配时长。
	durationRe = regexp.MustCompile(`(?i)([0-9]+(?:\.[0-9]+)?)\s*(个小时|小时|分钟|分)`)
	// waterTempRe 匹配水温。
	waterTempRe = regexp.MustCompile(`(?i)([0-9]+(?:\.[0-9]+)?)\s*(?:度|°c|℃)`)
)

// Parse 是确定性的兜底解析器，只处理常见中文说法。
// 配置 DeepSeek 后由模型处理长尾输入，但离线时本解析器仍能保持功能可用。
func Parse(text, childID string, now time.Time) Draft {
	raw := strings.TrimSpace(text)
	normalized := normalize(raw)
	draft := Draft{
		ChildID:       childID,
		StartedAt:     now,
		Data:          map[string]any{},
		Note:          "",
		Confidence:    0.55,
		MissingFields: []string{},
		RawText:       raw,
	}

	lower := strings.ToLower(normalized)
	amount, unit := parseAmount(lower)
	duration := parseDuration(lower)
	mixedFeeding := false

	// 按关键字顺序匹配意图，先命中的类型优先。
	switch {
	case containsAny(lower, "药", "维生素", "布洛芬", "对乙酰氨基酚"):
		draft.Intent = model.KindMedication
		name := ""
		for _, candidate := range []string{"维生素AD", "维生素 AD", "维生素D", "维生素 D", "维D", "维 D", "布洛芬", "对乙酰氨基酚"} {
			if strings.Contains(lower, strings.ToLower(candidate)) {
				name = candidate
				break
			}
		}
		if name != "" {
			draft.Data["name"] = name
		} else {
			draft.MissingFields = append(draft.MissingFields, "药名")
		}
		draft.Amount = amount
		if unit == "" {
			unit = "mg"
		}
		draft.Unit = unit
		draft.Confidence = 0.82

	case containsAny(lower, "泵奶", "吸奶", "挤奶"):
		draft.Intent = model.KindPumping
		draft.Amount = amount
		draft.Unit = unit
		if duration > 0 {
			draft.EndedAt = timePtr(now)
			draft.StartedAt = now.Add(-duration)
		}
		draft.Confidence = 0.84

	case containsAny(lower, "体重", "身高", "头围", "体温", "bmi"):
		draft.Intent = model.KindMeasurement
		kind, defaultUnit := measurementFromText(lower)
		draft.Data["measurement"] = kind
		draft.Amount = amount
		if unit == "" {
			unit = defaultUnit
		}
		draft.Unit = unit
		if amount == nil {
			draft.MissingFields = append(draft.MissingFields, "数值")
		}
		draft.Confidence = 0.85

	case containsAny(lower, "尿布", "尿了", "换尿", "便便", "拉臭", "臭臭"):
		draft.Intent = model.KindDiaper
		wet := containsAny(lower, "湿", "尿")
		solid := containsAny(lower, "便", "臭", "拉")
		if !wet && !solid {
			wet = true
		}
		draft.Data["wet"] = wet
		draft.Data["solid"] = solid
		if color := diaperColor(lower); color != "" {
			draft.Data["color"] = color
		}
		draft.Confidence = 0.86

	case containsAny(lower, "洗澡", "洗了澡", "沐浴", "盆浴", "淋浴", "擦浴", "洗头", "冲澡"):
		draft.Intent = model.KindBath
		bathType := ""
		switch {
		case containsAny(lower, "洗头"):
			bathType = "hair"
		case containsAny(lower, "擦浴", "擦身"):
			bathType = "sponge"
		case containsAny(lower, "淋浴", "冲澡"):
			bathType = "shower"
		case containsAny(lower, "盆浴", "泡澡"):
			bathType = "tub"
		}
		if bathType != "" {
			draft.Data["type"] = bathType
		}
		if temp := parseWaterTemp(lower); temp != nil {
			draft.Data["water_temp"] = *temp
		}
		if duration > 0 {
			draft.EndedAt = timePtr(now)
			draft.StartedAt = now.Add(-duration)
		}
		draft.Confidence = 0.86

	case containsAny(lower, "趴", "抬头"):
		draft.Intent = model.KindTummyTime
		if duration > 0 {
			draft.EndedAt = timePtr(now)
			draft.StartedAt = now.Add(-duration)
		} else {
			draft.MissingFields = append(draft.MissingFields, "结束时间")
		}
		if strings.Contains(lower, "抬头") {
			draft.Data["milestone"] = "抬头"
		}
		draft.Confidence = 0.83

	case containsAny(lower, "睡", "小睡", "午睡", "夜醒", "醒来"):
		draft.Intent = model.KindSleep
		draft.Data["nap"] = containsAny(lower, "小睡", "午睡", "白天", "nap")
		if duration > 0 {
			draft.EndedAt = timePtr(now)
			draft.StartedAt = now.Add(-duration)
		} else {
			draft.MissingFields = append(draft.MissingFields, "结束时间")
		}
		draft.Confidence = 0.84

	case containsAny(lower, "喂", "奶", "ml", "毫升", "配方", "母乳", "亲喂", "瓶喂", "辅食"):
		draft.Intent = model.KindFeeding
		directBreast := containsAny(lower, "亲喂") ||
			(duration > 0 && containsAny(lower, "母乳", "左侧", "左边", "右侧", "右边", "双侧", "两边"))
		formulaPart := containsAny(lower, "奶粉", "配方")
		bottlePart := containsAny(lower, "瓶喂", "奶瓶")
		if directBreast && (formulaPart || bottlePart) {
			// 亲喂后再补一瓶：一条记录里同时保存亲喂时长和补充量。
			draft.Data["type"] = "breast milk"
			method := "both breasts"
			switch {
			case containsAny(lower, "左侧", "左边"):
				method = "left breast"
			case containsAny(lower, "右侧", "右边"):
				method = "right breast"
			}
			draft.Data["method"] = method
			if amount != nil && (unit == "" || unit == "ml") {
				if formulaPart {
					draft.Data["formula_amount"] = *amount
					draft.Data["formula_unit"] = "ml"
				} else {
					draft.Data["breast_milk_amount"] = *amount
					draft.Data["breast_milk_unit"] = "ml"
				}
			}
			if duration > 0 {
				draft.EndedAt = timePtr(now)
				draft.StartedAt = now.Add(-duration)
			}
			draft.Confidence = 0.88
			mixedFeeding = true
			break
		}

		draft.Amount = amount
		draft.Unit = unit

		feedType := ""
		switch {
		case containsAny(lower, "强化"):
			feedType = "fortified breast milk"
		case containsAny(lower, "配方", "奶粉"):
			feedType = "formula"
		case containsAny(lower, "辅食", "米糊", "粥"):
			feedType = "solid food"
		case containsAny(lower, "母乳", "亲喂", "左边", "右边", "左侧", "右侧", "双侧"):
			feedType = "breast milk"
		}
		if feedType == "" {
			draft.MissingFields = append(draft.MissingFields, "类型")
		} else {
			draft.Data["type"] = feedType
		}

		feedMethod := ""
		switch {
		case containsAny(lower, "他人喂", "别人喂"):
			feedMethod = "parent fed"
		case containsAny(lower, "自主", "自己吃"):
			feedMethod = "self fed"
		case feedType == "formula" || feedType == "fortified breast milk":
			feedMethod = "bottle"
		case feedType == "solid food":
			feedMethod = "parent fed"
		case containsAny(lower, "瓶", "奶瓶"):
			feedMethod = "bottle"
		case containsAny(lower, "左侧", "左边"):
			feedMethod = "left breast"
		case containsAny(lower, "右侧", "右边"):
			feedMethod = "right breast"
		case containsAny(lower, "双侧", "两边"):
			feedMethod = "both breasts"
		case containsAny(lower, "亲喂"):
			feedMethod = "both breasts"
		case amount != nil:
			feedMethod = "bottle"
		}
		if feedMethod == "" {
			draft.MissingFields = append(draft.MissingFields, "方式")
		} else {
			draft.Data["method"] = feedMethod
		}

		if duration > 0 {
			draft.EndedAt = timePtr(now)
			draft.StartedAt = now.Add(-duration)
		}
		if amount != nil {
			draft.Data["amount"] = *amount
			draft.Data["unit"] = draft.Unit
		}
		draft.Confidence = 0.9

	default:
		draft.Intent = model.KindNote
		draft.Note = raw
		draft.Confidence = 0.5
	}

	// 混合喂养时单位已写入 data，这里不再覆盖。
	if !mixedFeeding && draft.Unit == "" {
		draft.Unit = unit
	}
	// 每缺一个字段扣 0.05 分，但保证置信度不低于 0.3。
	if draft.Confidence-float64(len(draft.MissingFields))*0.05 > 0.3 {
		draft.Confidence -= float64(len(draft.MissingFields)) * 0.05
	}
	draft.Confidence = math.Round(draft.Confidence*100) / 100
	if draft.Intent == model.KindNote && draft.Note == "" {
		draft.Note = raw
	}
	return draft
}

// normalize 把全角数字和标点转成半角，便于后续关键字匹配。
func normalize(text string) string {
	replacer := strings.NewReplacer(
		"０", "0", "１", "1", "２", "2", "３", "3", "４", "4",
		"５", "5", "６", "6", "７", "7", "８", "8", "９", "9",
		"．", ".", "：", ":", "，", ",", "。", ".",
	)
	return replacer.Replace(text)
}

// parseAmount 提取第一个“数值+单位”，并把中文单位归一化成英文缩写。
func parseAmount(text string) (*float64, string) {
	match := amountRe.FindStringSubmatch(text)
	if len(match) != 3 {
		return nil, ""
	}
	value, err := strconv.ParseFloat(match[1], 64)
	if err != nil {
		return nil, ""
	}
	unit := match[2]
	switch unit {
	case "毫升":
		unit = "ml"
	case "公斤":
		unit = "kg"
	case "克":
		unit = "g"
	case "国际单位":
		unit = "iu"
	case "片":
		unit = "tablets"
	case "颗":
		unit = "pills"
	case "粒":
		unit = "capsules"
	case "滴":
		unit = "drops"
	case "支":
		unit = "sticks"
	case "袋":
		unit = "sachets"
	case "勺":
		unit = "spoons"
	}
	return &value, unit
}

// parseWaterTemp 只接受合理的宝宝洗澡水温（30~45 度），
// 避免句子里随意出现的“38度”被当成洗澡读数。
func parseWaterTemp(text string) *float64 {
	match := waterTempRe.FindStringSubmatch(text)
	if len(match) != 2 {
		return nil
	}
	value, err := strconv.ParseFloat(match[1], 64)
	if err != nil || value < 30 || value > 45 {
		return nil
	}
	return &value
}

// parseDuration 解析时长：先处理“半小时/一个半小时”，再匹配分钟或小时。
func parseDuration(text string) time.Duration {
	compact := strings.ReplaceAll(text, " ", "")
	if strings.Contains(compact, "半小时") {
		if strings.Contains(compact, "一个半小时") || strings.Contains(compact, "1个半小时") {
			return 90 * time.Minute
		}
		return 30 * time.Minute
	}
	match := durationRe.FindStringSubmatch(compact)
	if len(match) != 3 {
		return 0
	}
	value, err := strconv.ParseFloat(match[1], 64)
	if err != nil {
		return 0
	}
	unit := match[2]
	if unit == "小时" || unit == "个小时" || unit == "h" {
		return time.Duration(value * float64(time.Hour))
	}
	return time.Duration(value * float64(time.Minute))
}

// measurementFromText 根据关键字判断测量类型及其默认单位。
func measurementFromText(text string) (string, string) {
	switch {
	case strings.Contains(text, "体重"):
		return "weight", "kg"
	case strings.Contains(text, "身高"):
		return "height", "cm"
	case strings.Contains(text, "头围"):
		return "head_circumference", "cm"
	case strings.Contains(text, "体温"):
		return "temperature", "°C"
	case strings.Contains(text, "bmi"):
		return "bmi", ""
	default:
		return "weight", "kg"
	}
}

// diaperColor 提取尿布颜色；map 遍历无序，但一句话通常只含一种颜色。
func diaperColor(text string) string {
	colors := map[string]string{
		"黄": "yellow", "绿": "green", "棕": "brown", "黑": "black",
		"红": "red", "橙": "orange", "白": "white", "灰": "gray",
	}
	for keyword, color := range colors {
		if strings.Contains(text, keyword) {
			return color
		}
	}
	return ""
}

// containsAny 判断文本是否包含任一关键字。
func containsAny(text string, keywords ...string) bool {
	for _, keyword := range keywords {
		if strings.Contains(text, keyword) {
			return true
		}
	}
	return false
}

// timePtr 返回时间的指针，便于构造可空的结束时间。
func timePtr(t time.Time) *time.Time {
	return &t
}

// String 返回“意图 置信度”的简短描述。
func (d Draft) String() string {
	return fmt.Sprintf("%s %.0f%%", d.Intent, d.Confidence*100)
}
