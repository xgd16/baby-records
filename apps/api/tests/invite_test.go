package tests

import (
	. "baby-records/api/internal/model"

	"testing"
	"time"
)

// TestNewInviteCode 测试邀请码：长度固定、字符合法、排除易混淆字符，且 200 次生成不重复。
func TestNewInviteCode(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 200; i++ {
		code := NewInviteCode()
		if len(code) != 8 {
			t.Fatalf("code %q length = %d, want 8", code, len(code))
		}
		for _, ch := range code {
			if !containsRune(CodeAlphabet, ch) {
				t.Fatalf("code %q contains %q outside alphabet", code, ch)
			}
			if ch == '0' || ch == 'O' || ch == '1' || ch == 'I' {
				t.Fatalf("code %q contains ambiguous glyph %q", code, ch)
			}
		}
		if seen[code] {
			t.Fatalf("duplicate code %q in 200 draws", code)
		}
		seen[code] = true
	}
}

// containsRune 判断字符串 s 是否包含字符 r。
func containsRune(s string, r rune) bool {
	for _, ch := range s {
		if ch == r {
			return true
		}
	}
	return false
}

// TestInviteExpired 测试邀请过期判定：无期限永不过期，过去时间已过期，未来时间仍有效。
func TestInviteExpired(t *testing.T) {
	now := time.Now()
	past := now.Add(-time.Hour)
	future := now.Add(time.Hour)

	if (&Invite{}).Expired(now) {
		t.Error("invite without expiry should never expire")
	}
	if !(&Invite{ExpiresAt: &past}).Expired(now) {
		t.Error("past expiry should be expired")
	}
	if (&Invite{ExpiresAt: &future}).Expired(now) {
		t.Error("future expiry should be active")
	}
}

// TestUserExpired 测试成员访问期的过期判定，规则与邀请过期一致。
func TestUserExpired(t *testing.T) {
	now := time.Now()
	past := now.Add(-time.Minute)
	future := now.Add(time.Minute)

	if (&User{}).Expired(now) {
		t.Error("member without expiry should never expire")
	}
	if !(&User{AccessExpiresAt: &past}).Expired(now) {
		t.Error("past access window should be expired")
	}
	if (&User{AccessExpiresAt: &future}).Expired(now) {
		t.Error("future access window should be active")
	}
}

// TestValidRole 测试角色白名单：owner/caregiver/viewer 合法，空值与未知角色非法。
func TestValidRole(t *testing.T) {
	for _, role := range []string{RoleOwner, RoleCaregiver, RoleViewer} {
		if !ValidRole(role) {
			t.Errorf("%q should be valid", role)
		}
	}
	for _, role := range []string{"", "admin", "guest"} {
		if ValidRole(role) {
			t.Errorf("%q should be invalid", role)
		}
	}
}
