package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"baby-records/api/internal/model"
)

var (
	// ErrDisabled 表示未配置 API Key，DeepSeek 客户端不可用。
	ErrDisabled = errors.New("deepseek is not configured")
	// ErrInvalidResponse 表示模型返回的草稿无法解析或字段非法。
	ErrInvalidResponse = errors.New("deepseek returned an invalid draft")
)

// Client 调用 DeepSeek chat/completions 接口，把自然语言解析成记录草稿。
type Client struct {
	apiKey  string
	baseURL string
	model   string
	http    *http.Client
}

// NewClient 创建 DeepSeek 客户端；baseURL 和模型名留空时使用官方默认值。
func NewClient(apiKey, baseURL, modelName string) *Client {
	if baseURL == "" {
		baseURL = "https://api.deepseek.com"
	}
	if modelName == "" {
		modelName = "deepseek-chat"
	}
	return &Client{
		apiKey:  apiKey,
		baseURL: strings.TrimRight(baseURL, "/"),
		model:   modelName,
		http:    &http.Client{Timeout: 10 * time.Second},
	}
}

// Enabled 报告客户端是否已配置 API Key。
func (c *Client) Enabled() bool {
	return c != nil && c.apiKey != ""
}

// Parse 调用模型解析文本，并将返回结果规范化、校验后返回草稿。
func (c *Client) Parse(ctx context.Context, text, childID string, now time.Time) (Draft, error) {
	if !c.Enabled() {
		return Draft{}, ErrDisabled
	}

	body, err := json.Marshal(chatRequest{
		Model: c.model,
		Messages: []chatMessage{
			{Role: "system", Content: systemPrompt(now, childID)},
			{Role: "user", Content: text},
		},
		ResponseFormat: map[string]string{"type": "json_object"},
		Temperature:    0.1,
		MaxTokens:      800,
	})
	if err != nil {
		return Draft{}, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return Draft{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.apiKey)

	resp, err := c.http.Do(req)
	if err != nil {
		return Draft{}, fmt.Errorf("deepseek request: %w", err)
	}
	defer resp.Body.Close()

	// 限制响应体最大 1MB，避免异常响应占满内存。
	payload, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return Draft{}, fmt.Errorf("deepseek read: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return Draft{}, fmt.Errorf("deepseek status %d", resp.StatusCode)
	}

	var parsed chatResponse
	if err := json.Unmarshal(payload, &parsed); err != nil {
		return Draft{}, fmt.Errorf("deepseek decode: %w", err)
	}
	if len(parsed.Choices) == 0 {
		return Draft{}, ErrInvalidResponse
	}

	// 模型偶尔会用 Markdown 代码围栏包裹 JSON，先去掉围栏。
	content := stripCodeFence(parsed.Choices[0].Message.Content)
	var draft Draft
	if err := json.Unmarshal([]byte(content), &draft); err != nil {
		return Draft{}, fmt.Errorf("draft decode: %w", err)
	}
	if err := normalizeDraft(&draft, text, childID, now); err != nil {
		return Draft{}, err
	}

	slog.Info("deepseek parse",
		"prompt_tokens", parsed.Usage.PromptTokens,
		"completion_tokens", parsed.Usage.CompletionTokens,
		"intent", draft.Intent,
		"confidence", draft.Confidence,
	)
	return draft, nil
}

// chatMessage 是 chat/completions 接口的一条消息。
type chatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

// chatRequest 是 chat/completions 接口的请求体。
type chatRequest struct {
	Model          string            `json:"model"`
	Messages       []chatMessage     `json:"messages"`
	ResponseFormat map[string]string `json:"response_format,omitempty"`
	Temperature    float64           `json:"temperature"`
	MaxTokens      int               `json:"max_tokens"`
}

// chatResponse 只保留解析所需的 choices 与 token 用量字段。
type chatResponse struct {
	Choices []struct {
		Message chatMessage `json:"message"`
	} `json:"choices"`
	Usage struct {
		PromptTokens     int `json:"prompt_tokens"`
		CompletionTokens int `json:"completion_tokens"`
	} `json:"usage"`
}

// systemPrompt 构造系统提示词，规定 JSON 字段、相对时间规则与多意图处理。
func systemPrompt(now time.Time, childID string) string {
	return fmt.Sprintf(`你是「小芽」宝宝照护记录解析器。把用户的一句话解析成一个 JSON 对象。
只输出 JSON，不要输出 Markdown、解释或代码围栏。

当前时间：%s
家庭时区：%s
宝宝 ID：%s

JSON 字段：
- intent: feeding | diaper | sleep | tummy_time | pumping | medication | note | measurement | bath
- child_id: 固定为上面的宝宝 ID
- started_at: ISO8601，带时区
- ended_at: ISO8601 或 null
- amount: 数字或 null
- unit: ml | g | oz | kg | cm | °C | mg(毫克) | iu(国际单位) | tablets(片) | pills(颗) | capsules(粒) | drops(滴) | sticks(支) | sachets(袋) | spoons(勺) | ""
- data: 对象，按 intent 填写
- note: 字符串
- confidence: 0 到 1
- missing_fields: 字符串数组

data 约定：
- feeding: {"type":"breast milk|formula|fortified breast milk|solid food","method":"bottle|left breast|right breast|both breasts|parent fed|self fed","formula_amount":60,"formula_unit":"ml","breast_milk_amount":60,"breast_milk_unit":"ml"}
- diaper: {"wet":true/false,"solid":true/false,"color":"black|brown|gray|green|orange|red|white|yellow"}
- sleep: {"nap":true/false}
- tummy_time: {"milestone":"..."}
- medication: {"name":"..."}
- measurement: {"measurement":"weight|height|head_circumference|bmi|temperature"}
- bath: {"type":"tub|shower|sponge|hair","water_temp":38}

规则：
- 相对时间按当前时间计算，例如"刚才"=当前时间，"10分钟前"=当前时间减10分钟，"昨晚3点"=昨天03:00。
- 中文数字要转成阿拉伯数字。
- 如果是亲喂后又补了一瓶，intent 仍用 feeding，type 用 breast milk，method 用 left breast/right breast/both breasts，亲喂时长用 started_at 和 ended_at。补的是奶粉时量放 formula_amount/formula_unit；补的是瓶喂母乳时量放 breast_milk_amount/breast_milk_unit；不要把补充量放进 amount。
- 不确定的字段放进 missing_fields，不要猜。
- 多意图时只取最主要的一个；无法判断时用 note，note 写原文。
- 不要编造宝宝、药名或剂量。
- confidence 反映字段完整度。`, now.Format(time.RFC3339), now.Location().String(), childID)
}

// stripCodeFence 去掉模型输出外层的 Markdown 代码围栏。
func stripCodeFence(s string) string {
	s = strings.TrimSpace(s)
	if strings.HasPrefix(s, "```") {
		s = strings.TrimPrefix(s, "```json")
		s = strings.TrimPrefix(s, "```")
		s = strings.TrimSuffix(s, "```")
	}
	return strings.TrimSpace(s)
}

// normalizeDraft 校验并补全草稿：对齐宝宝 ID、时间、单位与缺失字段。
func normalizeDraft(d *Draft, text, childID string, now time.Time) error {
	if !validIntent(d.Intent) {
		return fmt.Errorf("%w: intent %q", ErrInvalidResponse, d.Intent)
	}
	d.ChildID = childID
	d.RawText = text
	if d.StartedAt.IsZero() {
		d.StartedAt = now
	}
	if d.EndedAt != nil && !d.EndedAt.After(d.StartedAt) {
		d.EndedAt = nil
	}
	if d.Data == nil {
		d.Data = map[string]any{}
	}
	if d.MissingFields == nil {
		d.MissingFields = []string{}
	}
	if d.Confidence <= 0 || d.Confidence > 1 {
		d.Confidence = 0.75
	}
	normalizeData(d)
	if d.Amount == nil {
		if v, ok := d.Data["amount"].(float64); ok {
			d.Amount = &v
		}
	}
	if d.Unit == "" {
		if v, ok := d.Data["unit"].(string); ok {
			d.Unit = v
		}
	}
	if d.Unit == "" {
		d.Unit = defaultUnit(d.Intent, d.Data)
	}
	if d.Intent == model.KindFeeding && d.Amount != nil {
		d.Data["amount"] = *d.Amount
		if d.Unit != "" {
			d.Data["unit"] = d.Unit
		}
	}
	if d.Intent == model.KindNote && d.Note == "" {
		d.Note = text
	}
	return nil
}

// validIntent 判断意图是否属于支持的记录类型。
func validIntent(intent string) bool {
	switch intent {
	case model.KindFeeding, model.KindDiaper, model.KindSleep, model.KindTummyTime,
		model.KindPumping, model.KindMedication, model.KindNote, model.KindMeasurement, model.KindBath:
		return true
	default:
		return false
	}
}

// defaultUnit 按意图和测量类型推断缺省单位。
func defaultUnit(intent string, data map[string]any) string {
	switch intent {
	case model.KindFeeding, model.KindPumping:
		return "ml"
	case model.KindMedication:
		return "mg"
	case model.KindMeasurement:
		switch data["measurement"] {
		case "weight":
			return "kg"
		case "height", "head_circumference":
			return "cm"
		case "temperature":
			return "°C"
		}
	}
	return ""
}

// normalizeData 把 data 中的中文枚举值映射为标准英文值。
func normalizeData(d *Draft) {
	if d.Data == nil {
		return
	}
	if v, ok := d.Data["type"].(string); ok {
		d.Data["type"] = mapValue(v, map[string]string{
			"母乳": "breast milk", "配方奶": "formula", "奶粉": "formula",
			"强化母乳": "fortified breast milk", "辅食": "solid food",
		})
	}
	if v, ok := d.Data["method"].(string); ok {
		d.Data["method"] = mapValue(v, map[string]string{
			"瓶喂": "bottle", "左侧": "left breast", "左乳": "left breast",
			"右侧": "right breast", "右乳": "right breast",
			"双侧": "both breasts", "两边": "both breasts",
			"他人喂": "parent fed", "自主进食": "self fed", "亲喂": "both breasts",
		})
	}
	if v, ok := d.Data["color"].(string); ok {
		d.Data["color"] = mapValue(v, map[string]string{
			"黑": "black", "棕": "brown", "灰": "gray", "绿": "green",
			"橙": "orange", "红": "red", "白": "white", "黄": "yellow",
		})
	}
	if v, ok := d.Data["measurement"].(string); ok {
		d.Data["measurement"] = mapValue(v, map[string]string{
			"体重": "weight", "身高": "height", "头围": "head_circumference",
			"体温": "temperature",
		})
	}
}

// mapValue 按映射表转换值，未命中时原样返回。
func mapValue(value string, mapping map[string]string) string {
	if mapped, ok := mapping[value]; ok {
		return mapped
	}
	return value
}
