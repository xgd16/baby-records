package handler

import (
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"baby-records/api/internal/auth"
	"baby-records/api/internal/middleware"
	"baby-records/api/internal/model"
)

// usernamePattern 限定用户名由 3–20 位小写字母、数字和下划线组成。
var usernamePattern = regexp.MustCompile(`^[a-z0-9_]{3,20}$`)

// validateUsername 校验用户名格式，返回错误文案，空串表示通过。
func validateUsername(username string) string {
	if !usernamePattern.MatchString(username) {
		return "用户名用 3–20 位小写字母、数字或下划线"
	}
	return ""
}

// validatePassword 校验密码长度（按字符计），返回错误文案。
func validatePassword(password string) string {
	if len([]rune(password)) < 6 {
		return "密码至少 6 位"
	}
	return ""
}

// loginRequest 是登录请求。
type loginRequest struct {
	Username string `json:"username" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// Login 校验账号密码并签发 token。
func (a *API) Login(c *gin.Context) {
	var req loginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请输入用户名和密码")
		return
	}
	var user model.User
	if err := a.db.Where("username = ?", req.Username).First(&user).Error; err != nil {
		fail(c, http.StatusUnauthorized, "用户名或密码不正确")
		return
	}
	if !auth.CheckPassword(user.PasswordHash, req.Password) {
		fail(c, http.StatusUnauthorized, "用户名或密码不正确")
		return
	}
	if user.Expired(time.Now()) {
		fail(c, http.StatusForbidden, "访问已到期，请联系家庭管理员")
		return
	}
	token, err := auth.IssueToken(a.cfg.Secret, user.ID, user.Role, a.cfg.TokenTTL)
	if err != nil {
		fail(c, http.StatusInternalServerError, "登录失败")
		return
	}
	c.JSON(http.StatusOK, gin.H{"token": token, "user": toUserDTO(&user)})
}

// acceptInviteRequest 是接受邀请并创建账号的请求。
type acceptInviteRequest struct {
	Code     string `json:"code" binding:"required"`
	Username string `json:"username" binding:"required"`
	Name     string `json:"name"`
	Password string `json:"password" binding:"required"`
}

// AcceptInvite 用邀请码创建成员账号并登录，账号创建与邀请码核销在同一事务中完成。
func (a *API) AcceptInvite(c *gin.Context) {
	var req acceptInviteRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请填写邀请码、用户名和密码")
		return
	}
	code := strings.ToUpper(strings.TrimSpace(req.Code))
	username := strings.ToLower(strings.TrimSpace(req.Username))
	if msg := validateUsername(username); msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	if msg := validatePassword(req.Password); msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}

	var invite model.Invite
	if err := a.db.Where("code = ?", code).First(&invite).Error; err != nil {
		fail(c, http.StatusNotFound, "邀请码无效")
		return
	}
	if invite.UsedAt != nil {
		fail(c, http.StatusBadRequest, "邀请码已被使用")
		return
	}
	if invite.Expired(time.Now()) {
		fail(c, http.StatusBadRequest, "邀请码已过期")
		return
	}

	var existing int64
	if err := a.db.Model(&model.User{}).Where("username = ?", username).Count(&existing).Error; err != nil {
		fail(c, http.StatusInternalServerError, "检查用户名失败")
		return
	}
	if existing > 0 {
		fail(c, http.StatusConflict, "这个用户名已经被使用了")
		return
	}

	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		fail(c, http.StatusInternalServerError, "创建账号失败")
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = username
	}

	now := time.Now().UTC()
	user := model.User{
		Username:     username,
		PasswordHash: hash,
		Name:         name,
		Role:         invite.Role,
		AlbumAccess:  invite.GrantsAlbum(),
	}
	// 事务内同时创建账号并标记邀请码已使用，避免并发重复消费。
	if err := a.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&user).Error; err != nil {
			return err
		}
		invite.UsedBy = &user.ID
		invite.UsedAt = &now
		return tx.Save(&invite).Error
	}); err != nil {
		fail(c, http.StatusConflict, "这个用户名已经被使用了")
		return
	}

	token, err := auth.IssueToken(a.cfg.Secret, user.ID, user.Role, a.cfg.TokenTTL)
	if err != nil {
		fail(c, http.StatusInternalServerError, "登录失败")
		return
	}
	c.JSON(http.StatusCreated, gin.H{"token": token, "user": toUserDTO(&user)})
}

// Me 返回当前登录成员的信息。
func (a *API) Me(c *gin.Context) {
	user := middleware.CurrentUser(c)
	if user == nil {
		fail(c, http.StatusUnauthorized, "未登录")
		return
	}
	c.JSON(http.StatusOK, gin.H{"user": toUserDTO(user)})
}
