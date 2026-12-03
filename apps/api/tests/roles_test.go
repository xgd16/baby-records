package tests

import (
	. "baby-records/api/internal/middleware"

	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"

	"baby-records/api/internal/model"
)

// runWithUser 以指定用户身份运行中间件，返回响应状态码。
func runWithUser(user *model.User, handler gin.HandlerFunc) int {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodGet, "/", nil)
	c.Set(UserKey, user)
	handler(c)
	return recorder.Code
}

// runWithRole 以指定角色身份运行中间件。
func runWithRole(role string, handler gin.HandlerFunc) int {
	return runWithUser(&model.User{ID: "u1", Role: role}, handler)
}

// TestRequireRole 测试角色中间件：owner 可访问，caregiver 被拒绝。
func TestRequireRole(t *testing.T) {
	allow := RequireRole(model.RoleOwner)
	if code := runWithRole(model.RoleOwner, allow); code != http.StatusOK {
		t.Errorf("owner should pass, got %d", code)
	}
	if code := runWithRole(model.RoleCaregiver, allow); code != http.StatusForbidden {
		t.Errorf("caregiver should be forbidden, got %d", code)
	}
}

// TestRequireWrite 测试写权限中间件：viewer 禁止写入，caregiver 允许。
func TestRequireWrite(t *testing.T) {
	write := RequireWrite()
	if code := runWithRole(model.RoleViewer, write); code != http.StatusForbidden {
		t.Errorf("viewer should not write, got %d", code)
	}
	if code := runWithRole(model.RoleCaregiver, write); code != http.StatusOK {
		t.Errorf("caregiver should write, got %d", code)
	}
}

// TestRequireAlbum 测试相册权限：owner 始终可看，其余角色需显式授权。
func TestRequireAlbum(t *testing.T) {
	album := RequireAlbum()
	owner := &model.User{ID: "u1", Role: model.RoleOwner}
	if code := runWithUser(owner, album); code != http.StatusOK {
		t.Errorf("owner should always see album, got %d", code)
	}
	blocked := &model.User{ID: "u2", Role: model.RoleCaregiver, AlbumAccess: false}
	if code := runWithUser(blocked, album); code != http.StatusForbidden {
		t.Errorf("caregiver without album access should be forbidden, got %d", code)
	}
	allowed := &model.User{ID: "u3", Role: model.RoleViewer, AlbumAccess: true}
	if code := runWithUser(allowed, album); code != http.StatusOK {
		t.Errorf("viewer with album access should pass, got %d", code)
	}
}
