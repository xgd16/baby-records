package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

var (
	// ErrInvalidToken 表示 token 格式或签名非法。
	ErrInvalidToken = errors.New("invalid token")
	// ErrExpiredToken 表示 token 已过期。
	ErrExpiredToken = errors.New("token expired")
)

// Claims 是 token 载荷：用户 ID、角色和过期时间（Unix 秒）。
type Claims struct {
	Sub  string `json:"sub"`
	Role string `json:"role"`
	Exp  int64  `json:"exp"`
}

// IssueToken 生成“载荷.签名”形式的 token，有效期由 ttl 指定。
func IssueToken(secret, userID, role string, ttl time.Duration) (string, error) {
	payload, err := json.Marshal(Claims{
		Sub:  userID,
		Role: role,
		Exp:  time.Now().Add(ttl).Unix(),
	})
	if err != nil {
		return "", err
	}
	encoded := base64.RawURLEncoding.EncodeToString(payload)
	return encoded + "." + sign(secret, encoded), nil
}

// ParseToken 校验签名与过期时间后解析出 Claims。
func ParseToken(secret, token string) (*Claims, error) {
	// 自研轻量格式：payload.signature，不依赖 JWT 库。
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return nil, ErrInvalidToken
	}
	// 用常量时间比较签名，避免时序侧信道。
	if !hmac.Equal([]byte(sign(secret, parts[0])), []byte(parts[1])) {
		return nil, ErrInvalidToken
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return nil, ErrInvalidToken
	}
	var claims Claims
	if err := json.Unmarshal(payload, &claims); err != nil {
		return nil, ErrInvalidToken
	}
	if claims.Sub == "" {
		return nil, ErrInvalidToken
	}
	if time.Now().Unix() >= claims.Exp {
		return nil, ErrExpiredToken
	}
	return &claims, nil
}

// sign 用 HMAC-SHA256 对 Base64URL 载荷签名，签名同样以 Base64URL 编码。
func sign(secret, payload string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(payload))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}
