// Package growth 计算 WHO 儿童生长标准的 z 分数与百分位。
//
// 内置的 LMS 表（internal/growth/data/who_lms.csv）来自 WHO 儿童生长标准
// （https://www.who.int/tools/child-growth-standards），由官方表格按天插值展开，
// 覆盖男孩和女孩的年龄别体重（wfa）、年龄别身长/身高（lhfa）和
// 年龄别头围（hcfa），范围为第 0 天到第 1856 天（5 岁）。
//
// LMS 方法：z = ((value/M)^L - 1) / (L*S)；当 L ≈ 0 时用 ln(value/M)/S。
// 百分位由正态分布 CDF 换算，曲线采样点由逆 CDF 得到。
package growth

import (
	"embed"
	"encoding/csv"
	"fmt"
	"math"
	"strconv"
	"sync"
)

// LMS 表随二进制一起打包，部署时无需额外数据文件。
//
//go:embed data/who_lms.csv
var dataFS embed.FS

const (
	// MetricWeight 表示年龄别体重。
	MetricWeight = "weight" // 单位 kg，指标 wfa
	// MetricHeight 表示年龄别身长/身高。
	MetricHeight = "height" // 单位 cm，指标 lhfa
	// MetricHeadCircumference 表示年龄别头围。
	MetricHeadCircumference = "head_circumference" // 单位 cm，指标 hcfa
)

var metricIndicator = map[string]string{
	MetricWeight:            "wfa",
	MetricHeight:            "lhfa",
	MetricHeadCircumference: "hcfa",
}

// MaxAgeDays 是 WHO 表覆盖的最后一天（5 岁减一天）。
const MaxAgeDays = 1856

// lmsRow 保存某指标、某性别在给定日龄的 L/M/S 参数。
type lmsRow struct {
	ageDays int
	l, m, s float64
}

var (
	loadOnce sync.Once
	tables   map[string][]lmsRow // 键为“指标:性别”
	loadErr  error
)

// load 一次性从嵌入的 CSV 读取 LMS 表，并按“指标:性别”分组。
func load() {
	loadOnce.Do(func() {
		tables = map[string][]lmsRow{}
		file, err := dataFS.Open("data/who_lms.csv")
		if err != nil {
			loadErr = fmt.Errorf("open lms data: %w", err)
			return
		}
		defer file.Close()

		reader := csv.NewReader(file)
		if _, err := reader.Read(); err != nil { // 跳过表头
			loadErr = fmt.Errorf("read lms header: %w", err)
			return
		}
		for {
			record, err := reader.Read()
			if err != nil {
				break
			}
			indicator, sex := record[0], record[1]
			age, _ := strconv.Atoi(record[2])
			l, _ := strconv.ParseFloat(record[3], 64)
			m, _ := strconv.ParseFloat(record[4], 64)
			s, _ := strconv.ParseFloat(record[5], 64)
			key := indicator + ":" + sex
			tables[key] = append(tables[key], lmsRow{ageDays: age, l: l, m: m, s: s})
		}
	})
}

// Supported 报告该测量指标是否有 WHO 参考表。
func Supported(metric string) bool {
	_, ok := metricIndicator[metric]
	return ok
}

// Metrics 返回支持的测量指标列表。
func Metrics() []string {
	return []string{MetricWeight, MetricHeight, MetricHeadCircumference}
}

// rowFor 取指定指标、性别和日龄的 LMS 行；性别非法时按男孩处理，超出范围回退到最后一天。
func rowFor(metric, sex string, ageDays int) (lmsRow, bool) {
	load()
	if loadErr != nil || ageDays < 0 || ageDays > MaxAgeDays {
		return lmsRow{}, false
	}
	if sex != "male" && sex != "female" {
		sex = "male"
	}
	rows, ok := tables[metricIndicator[metric]+":"+sex]
	if !ok || len(rows) == 0 {
		return lmsRow{}, false
	}
	// 表按天连续且从第 0 天开始，可直接用日龄索引，越界时回退到最后一天。
	if ageDays < len(rows) {
		return rows[ageDays], true
	}
	return rows[len(rows)-1], true
}

// ZScore 计算给定日龄和测量值的 WHO z 分数。
// 指标、性别或日龄越界，以及 value <= 0 时 ok 为 false。
func ZScore(metric, sex string, ageDays int, value float64) (z float64, ok bool) {
	if value <= 0 {
		return 0, false
	}
	row, found := rowFor(metric, sex, ageDays)
	if !found {
		return 0, false
	}
	if math.Abs(row.l) < 1e-8 {
		return math.Log(value/row.m) / row.s, true
	}
	return (math.Pow(value/row.m, row.l) - 1) / (row.l * row.s), true
}

// Percentile 把 z 分数换算成 0~100 的百分位。
func Percentile(z float64) float64 {
	return 100 * 0.5 * (1 + math.Erf(z/math.Sqrt2))
}

// ValueAt 用 LMS 逆变换求参考人群中指定百分位对应的测量值。
func ValueAt(metric, sex string, ageDays int, percentile float64) (float64, bool) {
	row, found := rowFor(metric, sex, ageDays)
	if !found {
		return 0, false
	}
	z := invNorm(percentile / 100)
	if math.Abs(row.l) < 1e-8 {
		return row.m * math.Exp(row.s*z), true
	}
	return row.m * math.Pow(1+row.l*row.s*z, 1/row.l), true
}

// CurvePoint 是百分位曲线上的一个采样点。
type CurvePoint struct {
	AgeDays int     `json:"age_days"`
	Value   float64 `json:"value"`
}

// Curve 在参考日龄范围内采样一条百分位曲线，采用自适应步长（第一年更密），
// 以控制返回数据量。
func Curve(metric, sex string, percentile float64) []CurvePoint {
	points := make([]CurvePoint, 0, 130)
	for age := 0; age <= MaxAgeDays; {
		if value, ok := ValueAt(metric, sex, age, percentile); ok {
			points = append(points, CurvePoint{AgeDays: age, Value: round2(value)})
		}
		switch {
		case age < 90:
			age += 7
		case age < 730:
			age += 14
		default:
			age += 30
		}
	}
	// 保证最后一个参考日也在曲线上。
	if value, ok := ValueAt(metric, sex, MaxAgeDays, percentile); ok {
		last := points[len(points)-1]
		if last.AgeDays != MaxAgeDays {
			points = append(points, CurvePoint{AgeDays: MaxAgeDays, Value: round2(value)})
		}
	}
	return points
}

// round2 保留两位小数。
func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

// invNorm 是 Beasley-Springer-Moro / Acklam 逆正态分布 CDF 近似，
// 精度约 1e-9，足以用于百分位展示。
func invNorm(p float64) float64 {
	if p <= 0 {
		return math.Inf(-1)
	}
	if p >= 1 {
		return math.Inf(1)
	}

	a := []float64{-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
		1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00}
	b := []float64{-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
		6.680131188771972e+01, -1.328068155288572e+01}
	c := []float64{-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
		-2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00}
	d := []float64{7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00,
		3.754408661907416e+00}

	const plow = 0.02425
	const phigh = 1 - plow

	// 分左尾、中段、右尾三段做有理函数近似。
	if p < plow {
		q := math.Sqrt(-2 * math.Log(p))
		return (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q + c[5]) /
			((((d[0]*q+d[1])*q+d[2])*q+d[3])*q + 1)
	}
	if p <= phigh {
		q := p - 0.5
		r := q * q
		return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r + a[5]) * q /
			(((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r + 1)
	}
	q := math.Sqrt(-2 * math.Log(1-p))
	return -(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q + c[5]) /
		((((d[0]*q+d[1])*q+d[2])*q+d[3])*q + 1)
}
