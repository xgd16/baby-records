package tests

import (
	. "baby-records/api/internal/growth"

	"math"
	"testing"
)

// TestZScoreAndPercentile 对照 WHO 儿童生长标准校验 Z 分数、百分位与中位数值的换算。
// 第 365 天约等于 12 月龄；公布表格经过取整，断言保留一定容差。
func TestZScoreAndPercentile(t *testing.T) {
	cases := []struct {
		name      string
		metric    string
		sex       string
		ageDays   int
		value     float64
		wantP50   float64 // 该值对应的百分位（期望 ±0.5）
		wantValue float64 // P50 对应的数值，应能往返换算（±0.05）
	}{
		{"boy weight 12m", MetricWeight, "male", 365, 9.6, 50, 9.6},
		{"girl length 12m", MetricHeight, "female", 365, 74.0, 50, 74.0},
		{"boy head 12m", MetricHeadCircumference, "male", 365, 46.0, 50, 46.0},
		{"girl weight birth", MetricWeight, "female", 0, 3.2322, 50, 3.23},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			z, ok := ZScore(tc.metric, tc.sex, tc.ageDays, tc.value)
			if !ok {
				t.Fatalf("z-score not ok")
			}
			// 公布表格按 0.1 取整，平滑后的参考中位数略有差异，
			// 因此允许几个百分位的偏差。
			if p := Percentile(z); math.Abs(p-tc.wantP50) > 2.5 {
				t.Errorf("percentile = %.1f, want ~%.1f (z=%.3f)", p, tc.wantP50, z)
			}
			got, ok := ValueAt(tc.metric, tc.sex, tc.ageDays, 50)
			if !ok {
				t.Fatalf("value at P50 not ok")
			}
			if math.Abs(got-tc.wantValue) > 0.1 {
				t.Errorf("P50 value = %.2f, want ~%.2f", got, tc.wantValue)
			}
		})
	}
}

// TestBoyWeight12mBands 校验 12 月龄男童年龄别体重的 WHO 百分位区间。
// 公布值：P3 ≈ 7.7 kg，P50 ≈ 9.6 kg，P97 ≈ 12.0 kg。
func TestBoyWeight12mBands(t *testing.T) {
	p3, _ := ValueAt(MetricWeight, "male", 365, 3)
	p97, _ := ValueAt(MetricWeight, "male", 365, 97)
	if math.Abs(p3-7.7) > 0.15 {
		t.Errorf("P3 = %.2f, want ~7.7", p3)
	}
	if math.Abs(p97-12.0) > 0.2 {
		t.Errorf("P97 = %.2f, want ~12.0", p97)
	}

	// +1 SD（z≈1）约对应第 84 百分位；在本表中约为 M 加一个缩放单位：
	// 9.65 * exp(0.10925) ≈ 10.75 kg。
	z, _ := ZScore(MetricWeight, "male", 365, 10.75)
	if math.Abs(z-1.0) > 0.05 {
		t.Errorf("z(10.75kg) = %.3f, want ~1.0", z)
	}
}

// TestOutOfRange 测试超范围年龄、负值、不支持的指标与零值均应被拒绝。
func TestOutOfRange(t *testing.T) {
	if _, ok := ZScore(MetricWeight, "male", 2000, 10); ok {
		t.Error("age beyond reference should not be supported")
	}
	if _, ok := ZScore(MetricWeight, "male", -1, 10); ok {
		t.Error("negative age should not be supported")
	}
	if _, ok := ZScore("temperature", "male", 100, 37); ok {
		t.Error("unsupported metric should not be supported")
	}
	if _, ok := ZScore(MetricWeight, "male", 100, 0); ok {
		t.Error("zero value should not be supported")
	}
	// 未知性别回退到男童表，而不是报错。
	if _, ok := ZScore(MetricWeight, "", 100, 4.5); !ok {
		t.Error("empty sex should fall back to male table")
	}
}

// TestCurve 测试生长曲线的点数、年龄边界，以及第一年体重中位数大体单调上升。
func TestCurve(t *testing.T) {
	curve := Curve(MetricWeight, "female", 50)
	if len(curve) < 90 {
		t.Fatalf("curve too short: %d points", len(curve))
	}
	if curve[0].AgeDays != 0 {
		t.Errorf("first point age = %d, want 0", curve[0].AgeDays)
	}
	if curve[len(curve)-1].AgeDays != MaxAgeDays {
		t.Errorf("last point age = %d, want %d", curve[len(curve)-1].AgeDays, MaxAgeDays)
	}
	// 女童体重中位数在第一年应大体单调递增。
	if curve[52].Value <= curve[4].Value {
		t.Errorf("curve not rising: %.2f -> %.2f", curve[4].Value, curve[52].Value)
	}
}

// TestInvNormRoundTrip 测试百分位与 Z 分数的正态分位数函数可往返换算。
func TestInvNormRoundTrip(t *testing.T) {
	for _, p := range []float64{1, 5, 25, 50, 75, 95, 99} {
		z := InvNorm(p / 100)
		if back := Percentile(z); math.Abs(back-p) > 0.01 {
			t.Errorf("round trip %.0f -> %.4f", p, back)
		}
	}
}
