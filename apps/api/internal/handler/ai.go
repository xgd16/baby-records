package handler

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"baby-records/api/internal/ai"
	"baby-records/api/internal/model"
)

// aiParseRequest 是自然语言记录请求。
type aiParseRequest struct {
	Text    string `json:"text" binding:"required"`
	ChildID string `json:"child_id" binding:"required"`
}

// AIParse 调用 AI 把自然语言解析成记录草稿。
func (a *API) AIParse(c *gin.Context) {
	var req aiParseRequest
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Text) == "" {
		fail(c, http.StatusBadRequest, "先说一句要记什么")
		return
	}
	var child model.Child
	if err := a.db.First(&child, "id = ?", req.ChildID).Error; err != nil {
		fail(c, http.StatusBadRequest, "宝宝不存在")
		return
	}
	text := strings.TrimSpace(req.Text)
	now := time.Now().In(a.loc)

	ctx, cancel := context.WithTimeout(c.Request.Context(), 8*time.Second)
	defer cancel()
	draft, err := a.aiClient.Parse(ctx, text, req.ChildID, now)
	if err != nil {
		// 主动禁用 AI 不算异常；其余失败都要告警并回退到本地解析器。
		if !errors.Is(err, ai.ErrDisabled) {
			slog.Warn("deepseek parse failed, using local parser", "error", err)
		}
		draft = ai.Parse(text, req.ChildID, now)
	}
	c.JSON(http.StatusOK, gin.H{"draft": draft})
}
