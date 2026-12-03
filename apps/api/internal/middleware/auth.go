package middleware

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"baby-records/api/internal/auth"
	"baby-records/api/internal/model"
)

// UserKey 是 gin.Context 中存放当前用户的键。
const UserKey = "current_user"

// Auth 从 Authorization 头读取 Bearer token 并校验登录状态。
func Auth(db *gorm.DB, secret string) gin.HandlerFunc {
	return authWithQuery(db, secret, false)
}

// AuthQuery 额外接受 ?token=，让 <img> 标签能加载受保护的图片。
// 只应挂在只读的图片路由上。
func AuthQuery(db *gorm.DB, secret string) gin.HandlerFunc {
	return authWithQuery(db, secret, true)
}

// authWithQuery 实现认证逻辑；allowQuery 控制是否允许从查询参数取 token。
func authWithQuery(db *gorm.DB, secret string, allowQuery bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		// 优先读 Authorization: Bearer；必要时回退到 ?token=。
		token := ""
		header := c.GetHeader("Authorization")
		if strings.HasPrefix(header, "Bearer ") {
			token = strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
		}
		if token == "" && allowQuery {
			token = strings.TrimSpace(c.Query("token"))
		}
		if token == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "未登录"})
			return
		}
		claims, err := auth.ParseToken(secret, token)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "登录已过期，请重新登录"})
			return
		}
		var user model.User
		if err := db.First(&user, "id = ?", claims.Sub).Error; err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "用户不存在"})
			return
		}
		if user.Expired(time.Now()) {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "访问已到期，请联系家庭管理员"})
			return
		}
		c.Set(UserKey, &user)
		c.Next()
	}
}

// CurrentUser 从 gin.Context 取出当前登录用户，未认证时返回 nil。
func CurrentUser(c *gin.Context) *model.User {
	v, ok := c.Get(UserKey)
	if !ok {
		return nil
	}
	u, _ := v.(*model.User)
	return u
}
