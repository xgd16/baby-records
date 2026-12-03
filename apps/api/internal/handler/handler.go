package handler

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"baby-records/api/internal/ai"
	"baby-records/api/internal/config"
	"baby-records/api/internal/model"
)

// PhotoConverter 把已保存的照片排入后台 AVIF 转换队列。
type PhotoConverter interface {
	Enqueue(id string)
}

// API 聚合 handler 依赖：数据库、配置、时区、AI 客户端和照片转换器。
type API struct {
	db             *gorm.DB
	cfg            *config.Config
	loc            *time.Location
	aiClient       *ai.Client
	photoConverter PhotoConverter
}

// New 创建 API 实例。
func New(db *gorm.DB, cfg *config.Config, loc *time.Location, aiClient *ai.Client, photoConverter PhotoConverter) *API {
	return &API{
		db:             db,
		cfg:            cfg,
		loc:            loc,
		aiClient:       aiClient,
		photoConverter: photoConverter,
	}
}

// fail 返回 JSON 格式的错误响应并终止后续处理。
func fail(c *gin.Context, status int, msg string) {
	c.AbortWithStatusJSON(status, gin.H{"error": msg})
}

// Health 是健康检查接口。
func (a *API) Health(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"status": "ok",
		"time":   time.Now().UTC().Format(time.RFC3339),
	})
}

// userDTO 是登录与初始化接口返回的用户视图。
type userDTO struct {
	ID              string     `json:"id"`
	Username        string     `json:"username"`
	Name            string     `json:"name"`
	Role            string     `json:"role"`
	AlbumAccess     bool       `json:"album_access"`
	AccessExpiresAt *time.Time `json:"access_expires_at"`
}

// toUserDTO 把用户模型转换为登录响应所需的用户视图。
func toUserDTO(u *model.User) userDTO {
	return userDTO{
		ID:              u.ID,
		Username:        u.Username,
		Name:            u.Name,
		Role:            u.Role,
		AlbumAccess:     u.CanViewAlbum(),
		AccessExpiresAt: u.AccessExpiresAt,
	}
}
