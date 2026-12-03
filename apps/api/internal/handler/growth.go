package handler

import (
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"baby-records/api/internal/growth"
	"baby-records/api/internal/model"
)

// growthMetrics 列出可对应 WHO 指标的测量类型（entry.data.measurement）。
var growthMetrics = []struct {
	metric string
	unit   string
}{
	{growth.MetricWeight, "kg"},
	{growth.MetricHeight, "cm"},
	{growth.MetricHeadCircumference, "cm"},
}

// curvePercentiles 是生长曲线使用的百分位。
var curvePercentiles = []float64{3, 15, 50, 85, 97}

// growthPoint 是单个测量点，含按日龄计算的 Z 值和百分位。
type growthPoint struct {
	Date       string   `json:"date"`
	AgeDays    int      `json:"age_days"`
	Value      float64  `json:"value"`
	Z          *float64 `json:"z"`
	Percentile *float64 `json:"percentile"`
	EntryID    string   `json:"entry_id"`
}

// growthMetricResponse 是单个指标的测量结果（数据点、最新值和参考曲线）。
type growthMetricResponse struct {
	Metric string                         `json:"metric"`
	Unit   string                         `json:"unit"`
	Latest *growthPoint                   `json:"latest"`
	Points []growthPoint                  `json:"points"`
	Curves map[string][]growth.CurvePoint `json:"curves"`
}

// growthResponse 是生长曲线的整体响应。
type growthResponse struct {
	Child          model.Child            `json:"child"`
	SexMissing     bool                   `json:"sex_missing"`
	Corrected      bool                   `json:"corrected"`
	CorrectionDays int                    `json:"correction_days"`
	Metrics        []growthMetricResponse `json:"metrics"`
}

// parseBirthDate 按 YYYY-MM-DD 解析日期。
func parseBirthDate(value string) (time.Time, bool) {
	t, err := time.Parse("2006-01-02", value)
	if err != nil {
		return time.Time{}, false
	}
	return t, true
}

// daysBetween 返回两个日期相差的整天数。
func daysBetween(from, to time.Time) int {
	return int(to.Sub(from).Hours() / 24)
}

// correctionDays 根据出生日期与预产期的差值计算早产矫正天数，计算日龄时需要减去它。
func correctionDays(child model.Child) int {
	if child.DueDate == nil || *child.DueDate == "" {
		return 0
	}
	birth, ok1 := parseBirthDate(child.BirthDate)
	due, ok2 := parseBirthDate(*child.DueDate)
	if !ok1 || !ok2 || !due.After(birth) {
		return 0
	}
	return daysBetween(birth, due)
}

// Growth 返回宝宝的生长曲线；支持用 child_id 指定宝宝，用 corrected 控制早产矫正。
func (a *API) Growth(c *gin.Context) {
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

	birth, ok := parseBirthDate(child.BirthDate)
	if !ok {
		fail(c, http.StatusBadRequest, "宝宝档案里的出生日期格式不正确")
		return
	}

	// corrected=auto（默认）只对早产儿应用矫正；true/false 强制开启或关闭。
	corrected := false
	if corr := correctionDays(child); corr > 0 {
		switch c.Query("corrected") {
		case "false":
			corrected = false
		case "true", "auto", "":
			corrected = true
		default:
			corrected = true
		}
	}
	correction := 0
	if corrected {
		correction = correctionDays(child)
	}

	var entries []model.Entry
	if err := a.db.Where("child_id = ? AND kind = ?", child.ID, model.KindMeasurement).
		Order("started_at asc").Find(&entries).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取测量记录失败")
		return
	}

	sex := child.Sex
	if sex != "male" && sex != "female" {
		sex = "male" // 性别未知时参考表按男孩数据回退
	}

	resp := growthResponse{
		Child:          child,
		SexMissing:     child.Sex != "male" && child.Sex != "female",
		Corrected:      corrected,
		CorrectionDays: correction,
	}

	for _, spec := range growthMetrics {
		metric := spec.metric
		points := make([]growthPoint, 0, len(entries))

		for _, e := range entries {
			if e.Amount == nil || *e.Amount <= 0 || e.Data == nil {
				continue
			}
			if kind, _ := e.Data["measurement"].(string); kind != metric {
				continue
			}
			value := *e.Amount
			// 归一化混杂的单位；快捷记录表单使用 kg/cm。
			switch e.Unit {
			case "g":
				value /= 1000
			case "oz":
				value *= 0.0283495
			case "in":
				value *= 2.54
			}

			date := e.StartedAt.In(model.Location())
			ageDays := daysBetween(birth, date)
			if corrected {
				ageDays -= correction
				if ageDays < 0 {
					ageDays = 0
				}
			}

			point := growthPoint{
				Date:    date.Format("2006-01-02"),
				AgeDays: ageDays,
				Value:   math.Round(value*100) / 100,
				EntryID: e.ID,
			}
			if z, ok := growth.ZScore(metric, sex, ageDays, value); ok {
				p := growth.Percentile(z)
				if p < 0.1 {
					p = 0.1
				}
				if p > 99.9 {
					p = 99.9
				}
				point.Z = &z
				point.Percentile = &p
			}
			points = append(points, point)
		}

		mc := growthMetricResponse{
			Metric: metric,
			Unit:   spec.unit,
			Points: points,
			Curves: map[string][]growth.CurvePoint{},
		}
		if len(points) > 0 {
			latest := points[len(points)-1]
			mc.Latest = &latest
		}
		for _, p := range curvePercentiles {
			key := "p" + strconv.FormatFloat(p, 'f', 0, 64)
			mc.Curves[key] = growth.Curve(metric, sex, p)
		}
		resp.Metrics = append(resp.Metrics, mc)
	}

	c.JSON(http.StatusOK, resp)
}
