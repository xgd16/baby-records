package tests

import (
	. "baby-records/api/internal/ai"

	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"baby-records/api/internal/model"
)

// TestDeepSeekParse 测试 DeepSeek 解析响应，并校验鉴权头、字段归一化与 child_id 覆盖。
func TestDeepSeekParse(t *testing.T) {
	var auth string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth = r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "application/json")
		// 模型返回的 child_id 应被忽略，中文类型需归一化为英文。
		content := `{"intent":"feeding","child_id":"ignored","started_at":"2026-10-29T13:00:00+08:00","amount":90,"unit":"ml","data":{"type":"配方奶","method":"瓶喂"},"note":"","confidence":0.92,"missing_fields":[]}`
		var resp ChatResponse
		resp.Choices = append(resp.Choices, struct {
			Message ChatMessage `json:"message"`
		}{Message: ChatMessage{Role: "assistant", Content: content}})
		resp.Usage.PromptTokens = 100
		resp.Usage.CompletionTokens = 30
		_ = json.NewEncoder(w).Encode(resp)
	}))
	defer server.Close()

	client := NewClient("test-key", server.URL, "deepseek-chat")
	now := time.Date(2026, 10, 29, 13, 0, 0, 0, time.FixedZone("CST", 8*3600))
	draft, err := client.Parse(context.Background(), "刚喂了 90ml 配方奶", "child-1", now)
	if err != nil {
		t.Fatal(err)
	}
	if auth != "Bearer test-key" {
		t.Fatalf("authorization = %q", auth)
	}
	if draft.Intent != model.KindFeeding {
		t.Fatalf("intent = %q", draft.Intent)
	}
	if draft.ChildID != "child-1" {
		t.Fatalf("child_id = %q", draft.ChildID)
	}
	if draft.Amount == nil || *draft.Amount != 90 {
		t.Fatalf("amount = %v", draft.Amount)
	}
	if draft.Data["type"] != "formula" {
		t.Fatalf("type = %v, want formula", draft.Data["type"])
	}
	if draft.Data["method"] != "bottle" {
		t.Fatalf("method = %v, want bottle", draft.Data["method"])
	}
	if draft.MissingFields == nil {
		t.Fatal("missing_fields must not be nil")
	}
}

// TestDeepSeekInvalidIntentFallsBack 测试模型返回未知意图时按 ErrInvalidResponse 处理。
func TestDeepSeekInvalidIntentFallsBack(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		content := `{"intent":"unknown","started_at":"2026-10-29T13:00:00+08:00","data":{},"confidence":0.5,"missing_fields":[]}`
		var resp ChatResponse
		resp.Choices = append(resp.Choices, struct {
			Message ChatMessage `json:"message"`
		}{Message: ChatMessage{Role: "assistant", Content: content}})
		_ = json.NewEncoder(w).Encode(resp)
	}))
	defer server.Close()

	client := NewClient("test-key", server.URL, "deepseek-chat")
	now := time.Date(2026, 10, 29, 13, 0, 0, 0, time.FixedZone("CST", 8*3600))
	if _, err := client.Parse(context.Background(), "test", "child-1", now); !errors.Is(err, ErrInvalidResponse) {
		t.Fatalf("err = %v, want ErrInvalidResponse", err)
	}
}

// TestDeepSeekDisabled 测试未配置密钥时客户端禁用，直接返回 ErrDisabled。
func TestDeepSeekDisabled(t *testing.T) {
	client := NewClient("", "http://example.invalid", "deepseek-chat")
	if _, err := client.Parse(context.Background(), "test", "child-1", time.Now()); !errors.Is(err, ErrDisabled) {
		t.Fatalf("err = %v, want ErrDisabled", err)
	}
}
