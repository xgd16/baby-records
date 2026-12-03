package tests

import (
	. "baby-records/api/internal/auth"

	"testing"
	"time"
)

// TestTokenRoundTrip 测试 token 签发与解析可往返还原用户身份与角色。
func TestTokenRoundTrip(t *testing.T) {
	token, err := IssueToken("secret", "user-1", "owner", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	claims, err := ParseToken("secret", token)
	if err != nil {
		t.Fatal(err)
	}
	if claims.Sub != "user-1" || claims.Role != "owner" {
		t.Fatalf("unexpected claims: %+v", claims)
	}
}

// TestTokenRejectsTampering 测试用错误密钥解析 token 会失败。
func TestTokenRejectsTampering(t *testing.T) {
	token, err := IssueToken("secret", "user-1", "owner", time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ParseToken("other-secret", token); err == nil {
		t.Fatal("expected invalid token")
	}
}

// TestTokenRejectsExpired 测试已过期 token 返回 ErrExpiredToken。
func TestTokenRejectsExpired(t *testing.T) {
	token, err := IssueToken("secret", "user-1", "owner", -time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ParseToken("secret", token); err != ErrExpiredToken {
		t.Fatalf("expected expired token, got %v", err)
	}
}
