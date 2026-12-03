package tests

import (
	. "baby-records/api/internal/ai"

	"testing"
	"time"

	"baby-records/api/internal/model"
)

// TestParseFeeding 测试配方奶文本解析出意图、奶量、单位与奶瓶喂养方式。
func TestParseFeeding(t *testing.T) {
	now := time.Date(2026, 10, 29, 13, 0, 0, 0, time.FixedZone("CST", 8*3600))
	draft := Parse("刚喂了 90ml 配方奶，右边", "child-1", now)

	if draft.Intent != model.KindFeeding {
		t.Fatalf("intent = %q, want feeding", draft.Intent)
	}
	if draft.Amount == nil || *draft.Amount != 90 {
		t.Fatalf("amount = %v, want 90", draft.Amount)
	}
	if draft.Unit != "ml" {
		t.Fatalf("unit = %q, want ml", draft.Unit)
	}
	if draft.Data["type"] != "formula" {
		t.Fatalf("type = %v, want formula", draft.Data["type"])
	}
	if draft.Data["method"] != "bottle" {
		t.Fatalf("method = %v, want bottle", draft.Data["method"])
	}
	if draft.EndedAt != nil {
		t.Fatalf("ended_at = %v, want nil", draft.EndedAt)
	}
	// missing_fields 应为空数组而非 null。
	if draft.MissingFields == nil {
		t.Fatal("missing_fields must be an empty array, not null")
	}
}

// TestParseMedicationCountUnits 测试用药文本中的剂量单位（片/粒/颗）与药品名解析。
func TestParseMedicationCountUnits(t *testing.T) {
	now := time.Date(2026, 12, 3, 12, 0, 0, 0, time.FixedZone("CST", 8*3600))
	cases := []struct {
		text string
		unit string
		name string
	}{
		{"维生素AD 1片", "tablets", "维生素AD"},
		{"吃了一粒维生素D 2粒", "capsules", "维生素D"},
		{"药 3颗", "pills", ""},
	}
	for _, tc := range cases {
		draft := Parse(tc.text, "child-1", now)
		if draft.Intent != model.KindMedication {
			t.Fatalf("%q: intent = %q, want medication", tc.text, draft.Intent)
		}
		if draft.Unit != tc.unit {
			t.Fatalf("%q: unit = %q, want %q", tc.text, draft.Unit, tc.unit)
		}
		if tc.name != "" && draft.Data["name"] != tc.name {
			t.Fatalf("%q: name = %v, want %q", tc.text, draft.Data["name"], tc.name)
		}
	}
}

// TestParseSleepHalfHour 测试「一个半小时」解析为 90 分钟。
func TestParseSleepHalfHour(t *testing.T) {
	now := time.Date(2026, 10, 29, 13, 0, 0, 0, time.FixedZone("CST", 8*3600))
	draft := Parse("睡了 1 个半小时", "child-1", now)

	if draft.Intent != model.KindSleep {
		t.Fatalf("intent = %q, want sleep", draft.Intent)
	}
	if draft.EndedAt == nil || !draft.EndedAt.Equal(now) {
		t.Fatalf("ended_at = %v, want %v", draft.EndedAt, now)
	}
	if got := draft.EndedAt.Sub(draft.StartedAt); got != 90*time.Minute {
		t.Fatalf("duration = %v, want 90m", got)
	}
	if len(draft.MissingFields) != 0 {
		t.Fatalf("missing_fields = %v, want empty", draft.MissingFields)
	}
}

// TestParseDiaper 测试尿布文本解析出干湿、是否含大便与颜色。
func TestParseDiaper(t *testing.T) {
	now := time.Date(2026, 10, 29, 13, 0, 0, 0, time.FixedZone("CST", 8*3600))
	draft := Parse("换了尿布，湿的，黄色", "child-1", now)

	if draft.Intent != model.KindDiaper {
		t.Fatalf("intent = %q, want diaper", draft.Intent)
	}
	if draft.Data["wet"] != true {
		t.Fatalf("wet = %v, want true", draft.Data["wet"])
	}
	if draft.Data["solid"] != false {
		t.Fatalf("solid = %v, want false", draft.Data["solid"])
	}
	if draft.Data["color"] != "yellow" {
		t.Fatalf("color = %v, want yellow", draft.Data["color"])
	}
}

// TestParseTummyTime 测试趴卧时长与里程碑解析。
func TestParseTummyTime(t *testing.T) {
	now := time.Date(2026, 10, 29, 13, 0, 0, 0, time.FixedZone("CST", 8*3600))
	draft := Parse("趴了 15 分钟，抬头", "child-1", now)

	if draft.Intent != model.KindTummyTime {
		t.Fatalf("intent = %q, want tummy_time", draft.Intent)
	}
	if draft.EndedAt == nil || draft.EndedAt.Sub(draft.StartedAt) != 15*time.Minute {
		t.Fatalf("duration = %v, want 15m", draft.EndedAt)
	}
	if draft.Data["milestone"] != "抬头" {
		t.Fatalf("milestone = %v, want 抬头", draft.Data["milestone"])
	}
}

// TestParseMixedFeeding 测试亲喂加配方奶：亲喂时长与配方奶量分别归入不同字段。
func TestParseMixedFeeding(t *testing.T) {
	now := time.Date(2026, 10, 29, 20, 0, 0, 0, time.FixedZone("CST", 8*3600))
	draft := Parse("亲喂 15 分钟，又喝了 60ml 奶粉", "child-1", now)

	if draft.Intent != model.KindFeeding {
		t.Fatalf("intent = %q, want feeding", draft.Intent)
	}
	if draft.Data["type"] != "breast milk" {
		t.Fatalf("type = %v, want breast milk", draft.Data["type"])
	}
	if draft.Data["method"] != "both breasts" {
		t.Fatalf("method = %v, want both breasts", draft.Data["method"])
	}
	if draft.Data["formula_amount"] != 60.0 || draft.Data["formula_unit"] != "ml" {
		t.Fatalf("formula = %v %v, want 60 ml", draft.Data["formula_amount"], draft.Data["formula_unit"])
	}
	if draft.Amount != nil {
		t.Fatalf("amount = %v, want nil for the breastfed part", draft.Amount)
	}
	if draft.EndedAt == nil || draft.EndedAt.Sub(draft.StartedAt) != 15*time.Minute {
		t.Fatalf("duration = %v, want 15m", draft.EndedAt)
	}
}

// TestParseMixedFeedingWithExpressedMilk 测试瓶喂母乳单独记录，且不误算为配方奶。
func TestParseMixedFeedingWithExpressedMilk(t *testing.T) {
	now := time.Date(2026, 10, 29, 20, 0, 0, 0, time.FixedZone("CST", 8*3600))
	draft := Parse("亲喂 15 分钟，又瓶喂了 60ml 母乳", "child-1", now)

	if draft.Intent != model.KindFeeding {
		t.Fatalf("intent = %q, want feeding", draft.Intent)
	}
	if draft.Data["type"] != "breast milk" || draft.Data["method"] != "both breasts" {
		t.Fatalf("type/method = %v/%v", draft.Data["type"], draft.Data["method"])
	}
	if draft.Data["breast_milk_amount"] != 60.0 || draft.Data["breast_milk_unit"] != "ml" {
		t.Fatalf("breast milk supplement = %v %v, want 60 ml",
			draft.Data["breast_milk_amount"], draft.Data["breast_milk_unit"])
	}
	if draft.Data["formula_amount"] != nil {
		t.Fatalf("formula_amount = %v, want nil", draft.Data["formula_amount"])
	}
	if draft.EndedAt == nil || draft.EndedAt.Sub(draft.StartedAt) != 15*time.Minute {
		t.Fatalf("duration = %v, want 15m", draft.EndedAt)
	}
}

// TestParseBath 测试洗澡文本解析出盆浴、水温与时长。
func TestParseBath(t *testing.T) {
	now := time.Date(2026, 10, 29, 20, 0, 0, 0, time.FixedZone("CST", 8*3600))
	draft := Parse("刚洗了澡，盆浴，水温 38 度，洗了 15 分钟", "child-1", now)

	if draft.Intent != model.KindBath {
		t.Fatalf("intent = %q, want bath", draft.Intent)
	}
	if draft.Data["type"] != "tub" {
		t.Fatalf("type = %v, want tub", draft.Data["type"])
	}
	if draft.Data["water_temp"] != 38.0 {
		t.Fatalf("water_temp = %v, want 38", draft.Data["water_temp"])
	}
	if draft.EndedAt == nil || draft.EndedAt.Sub(draft.StartedAt) != 15*time.Minute {
		t.Fatalf("duration = %v, want 15m", draft.EndedAt)
	}
}

// TestParseNoteFallback 测试无法识别的记录回退为备注类型并保留原文。
func TestParseNoteFallback(t *testing.T) {
	now := time.Date(2026, 10, 29, 13, 0, 0, 0, time.FixedZone("CST", 8*3600))
	draft := Parse("今天第一次笑出声", "child-1", now)

	if draft.Intent != model.KindNote {
		t.Fatalf("intent = %q, want note", draft.Intent)
	}
	if draft.Note != "今天第一次笑出声" {
		t.Fatalf("note = %q", draft.Note)
	}
	// missing_fields 应为空数组而非 null。
	if draft.MissingFields == nil {
		t.Fatal("missing_fields must be an empty array, not null")
	}
}
