package handler

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
)

// ReportCSV 导出与 Reports 相同的聚合报表：前面是汇总块，之后每天一行。
// UTF-8 BOM 避免 Excel 把中文显示成乱码。
func (a *API) ReportCSV(c *gin.Context) {
	resp, child, status, message := a.buildReports(c)
	if status != http.StatusOK {
		fail(c, status, message)
		return
	}

	var buf bytes.Buffer
	buf.WriteString("\xEF\xBB\xBF")
	writer := csv.NewWriter(&buf)

	bathTotal := 0
	for _, day := range resp.Daily {
		bathTotal += day.BathCount
	}

	rows := [][]string{
		{"小芽统计报表"},
		{"宝宝", child.Name},
		{"范围", resp.Range.From + " 至 " + resp.Range.To},
		{"天数", strconv.Itoa(resp.Range.Days)},
		{},
		{"汇总", "数值"},
		{"喂养次数", strconv.Itoa(resp.Feeding.Count)},
		{"喂养奶量(ml)", csvNumber(resp.Feeding.Amount)},
		{"其中亲喂估算(ml)", csvNumber(resp.Feeding.EstimatedAmount)},
		{"每次平均奶量(ml)", csvNumber(resp.Feeding.AvgAmount)},
		{"夜间喂养次数", strconv.Itoa(resp.Feeding.NightCount)},
		{"夜间喂养奶量(ml)", csvNumber(resp.Feeding.NightAmount)},
		{"睡眠(分钟)", strconv.Itoa(resp.Sleep.TotalMinutes)},
		{"夜间睡眠(分钟)", strconv.Itoa(resp.Sleep.NightMinutes)},
		{"小睡(分钟)", strconv.Itoa(resp.Sleep.NapMinutes)},
		{"尿布次数", strconv.Itoa(resp.Diaper.Count)},
		{"湿尿布", strconv.Itoa(resp.Diaper.Wet)},
		{"便便", strconv.Itoa(resp.Diaper.Solid)},
		{"趴趴(分钟)", strconv.Itoa(resp.Tummy.Minutes)},
		{"泵奶(ml)", csvNumber(resp.Pumping.Amount)},
		{"用药次数", strconv.Itoa(resp.Medication.Count)},
		{"洗澡次数", strconv.Itoa(bathTotal)},
		{},
		{
			"日期", "喂养次数", "喂养奶量(ml)", "其中亲喂估算(ml)", "尿布次数", "湿尿布", "便便",
			"睡眠(分钟)", "夜间睡眠(分钟)", "小睡(分钟)", "趴趴(分钟)", "泵奶(ml)", "用药(次)", "洗澡(次)",
		},
	}
	for _, day := range resp.Daily {
		rows = append(rows, []string{
			day.Date,
			strconv.Itoa(day.FeedingCount),
			csvNumber(day.FeedingAmount),
			csvNumber(day.FeedingEstimatedAmount),
			strconv.Itoa(day.DiaperCount),
			strconv.Itoa(day.DiaperWet),
			strconv.Itoa(day.DiaperSolid),
			strconv.Itoa(day.SleepMinutes),
			strconv.Itoa(day.NightMinutes),
			strconv.Itoa(day.NapMinutes),
			strconv.Itoa(day.TummyMinutes),
			csvNumber(day.PumpingAmount),
			strconv.Itoa(day.MedicationCount),
			strconv.Itoa(day.BathCount),
		})
	}

	writer.WriteAll(rows)
	writer.Flush()
	if err := writer.Error(); err != nil {
		fail(c, http.StatusInternalServerError, "生成 CSV 失败")
		return
	}

	filename := fmt.Sprintf("reports-%s-%s.csv", resp.Range.From, resp.Range.To)
	c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=\"%s\"", filename))
	c.Data(http.StatusOK, "text/csv; charset=utf-8", buf.Bytes())
}

// csvNumber 以最短形式输出数值，不保留无意义的小数尾零。
func csvNumber(value float64) string {
	return strconv.FormatFloat(value, 'f', -1, 64)
}
