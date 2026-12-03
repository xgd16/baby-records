package middleware

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"baby-records/api/internal/model"
)

// RequireRole 要求登录用户具有给定角色之一，否则中止请求。
func RequireRole(roles ...string) gin.HandlerFunc {
	allowed := make(map[string]bool, len(roles))
	for _, role := range roles {
		allowed[role] = true
	}
	return func(c *gin.Context) {
		user := CurrentUser(c)
		if user == nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "未登录"})
			return
		}
		if !allowed[user.Role] {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "当前角色没有此操作权限"})
			return
		}
		c.Next()
	}
}

// RequireWrite 允许 owner 和 caregiver 修改记录。
func RequireWrite() gin.HandlerFunc {
	return RequireRole(model.RoleOwner, model.RoleCaregiver)
}

// RequireAlbum 拦截相册权限被关闭的成员。
// owner 始终放行；它与 RequireWrite 分开，因为 caregiver 可以继续记录，
// 但相册保持私密。
func RequireAlbum() gin.HandlerFunc {
	return func(c *gin.Context) {
		user := CurrentUser(c)
		if user == nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "未登录"})
			return
		}
		if !user.CanViewAlbum() {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "当前账号没有相册权限"})
			return
		}
		c.Next()
	}
}

// RequireOwner 仅允许家庭管理员访问。
func RequireOwner() gin.HandlerFunc {
	return RequireRole(model.RoleOwner)
}
