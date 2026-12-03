package handler

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"baby-records/api/internal/auth"
	"baby-records/api/internal/middleware"
	"baby-records/api/internal/model"
)

// memberDTO 是成员列表返回给前端的视图。
type memberDTO struct {
	ID              string     `json:"id"`
	Username        string     `json:"username"`
	Name            string     `json:"name"`
	Role            string     `json:"role"`
	AlbumAccess     bool       `json:"album_access"`
	AccessExpiresAt *time.Time `json:"access_expires_at"`
	CreatedAt       time.Time  `json:"created_at"`
	IsSelf          bool       `json:"is_self"`
}

// inviteDTO 是邀请码的返回视图。
type inviteDTO struct {
	ID          string     `json:"id"`
	Code        string     `json:"code"`
	Role        string     `json:"role"`
	AlbumAccess bool       `json:"album_access"`
	Note        string     `json:"note"`
	ExpiresAt   *time.Time `json:"expires_at"`
	UsedAt      *time.Time `json:"used_at"`
	CreatedAt   time.Time  `json:"created_at"`
	Status      string     `json:"status"` // 状态取值：active / expired / used
}

// toMemberDTO 把用户模型转换为成员视图，并标记是否为当前登录者。
func toMemberDTO(u *model.User, selfID string) memberDTO {
	return memberDTO{
		ID:              u.ID,
		Username:        u.Username,
		Name:            u.Name,
		Role:            u.Role,
		AlbumAccess:     u.CanViewAlbum(),
		AccessExpiresAt: u.AccessExpiresAt,
		CreatedAt:       u.CreatedAt,
		IsSelf:          u.ID == selfID,
	}
}

// toInviteDTO 把邀请模型转换为视图，并根据是否使用、是否过期计算状态。
func toInviteDTO(i *model.Invite, now time.Time) inviteDTO {
	status := "active"
	if i.UsedAt != nil {
		status = "used"
	} else if i.Expired(now) {
		status = "expired"
	}
	return inviteDTO{
		ID:          i.ID,
		Code:        i.Code,
		Role:        i.Role,
		AlbumAccess: i.GrantsAlbum(),
		Note:        i.Note,
		ExpiresAt:   i.ExpiresAt,
		UsedAt:      i.UsedAt,
		CreatedAt:   i.CreatedAt,
		Status:      status,
	}
}

// ListFamily 返回家庭成员和尚未使用的邀请码。
func (a *API) ListFamily(c *gin.Context) {
	user := middleware.CurrentUser(c)
	if user == nil {
		fail(c, http.StatusUnauthorized, "未登录")
		return
	}

	var users []model.User
	if err := a.db.Order("created_at asc").Find(&users).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取家庭成员失败")
		return
	}
	members := make([]memberDTO, 0, len(users))
	for i := range users {
		members = append(members, toMemberDTO(&users[i], user.ID))
	}

	now := time.Now()
	var invites []model.Invite
	if err := a.db.Where("used_at IS NULL").Order("created_at desc").Find(&invites).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取邀请记录失败")
		return
	}
	inviteItems := make([]inviteDTO, 0, len(invites))
	for i := range invites {
		inviteItems = append(inviteItems, toInviteDTO(&invites[i], now))
	}

	c.JSON(http.StatusOK, gin.H{
		"members": members,
		"invites": inviteItems,
	})
}

// memberCreateRequest 是创建成员的请求。
type memberCreateRequest struct {
	Username        string     `json:"username" binding:"required"`
	Name            string     `json:"name"`
	Password        string     `json:"password" binding:"required"`
	Role            string     `json:"role"`
	AlbumAccess     *bool      `json:"album_access"`
	AccessExpiresAt *time.Time `json:"access_expires_at"`
}

// CreateMember 创建家庭成员；默认不开放相册，owner 始终开放。
func (a *API) CreateMember(c *gin.Context) {
	user := middleware.CurrentUser(c)
	if user == nil {
		fail(c, http.StatusUnauthorized, "未登录")
		return
	}
	var req memberCreateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请填写用户名、密码和角色")
		return
	}
	username := strings.ToLower(strings.TrimSpace(req.Username))
	if msg := validateUsername(username); msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	if msg := validatePassword(req.Password); msg != "" {
		fail(c, http.StatusBadRequest, msg)
		return
	}
	role := req.Role
	if role == "" {
		role = model.RoleCaregiver
	}
	if !model.ValidRole(role) {
		fail(c, http.StatusBadRequest, "角色只能是 owner、caregiver 或 viewer")
		return
	}
	if req.AccessExpiresAt != nil && req.AccessExpiresAt.Before(time.Now()) {
		fail(c, http.StatusBadRequest, "访问到期时间需要晚于现在")
		return
	}
	// 默认不开放相册；管理员始终保留权限。
	albumAccess := false
	if req.AlbumAccess != nil {
		albumAccess = *req.AlbumAccess
	}
	if role == model.RoleOwner {
		albumAccess = true
	}

	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		fail(c, http.StatusInternalServerError, "创建成员失败")
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = username
	}
	member := model.User{
		Username:        username,
		PasswordHash:    hash,
		Name:            name,
		Role:            role,
		AlbumAccess:     albumAccess,
		AccessExpiresAt: req.AccessExpiresAt,
	}
	if err := a.db.Create(&member).Error; err != nil {
		fail(c, http.StatusConflict, "这个用户名已经被使用了")
		return
	}
	c.JSON(http.StatusCreated, gin.H{"member": toMemberDTO(&member, user.ID)})
}

// memberUpdateRequest 是更新成员的请求；ClearExpiry 用于清空到期时间。
type memberUpdateRequest struct {
	Name            *string    `json:"name"`
	Password        *string    `json:"password"`
	Role            *string    `json:"role"`
	AlbumAccess     *bool      `json:"album_access"`
	AccessExpiresAt *time.Time `json:"access_expires_at"`
	ClearExpiry     bool       `json:"clear_expiry"`
}

// UpdateMember 更新成员信息，限制修改自身角色并确保至少保留一位 owner。
func (a *API) UpdateMember(c *gin.Context) {
	current := middleware.CurrentUser(c)
	if current == nil {
		fail(c, http.StatusUnauthorized, "未登录")
		return
	}
	var member model.User
	if err := a.db.First(&member, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "成员不存在")
		return
	}
	var req memberUpdateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "成员信息格式不正确")
		return
	}

	isSelf := member.ID == current.ID
	if req.Name != nil {
		name := strings.TrimSpace(*req.Name)
		if name == "" {
			fail(c, http.StatusBadRequest, "名字不能为空")
			return
		}
		member.Name = name
	}
	if req.Password != nil && *req.Password != "" {
		if msg := validatePassword(*req.Password); msg != "" {
			fail(c, http.StatusBadRequest, msg)
			return
		}
		hash, err := auth.HashPassword(*req.Password)
		if err != nil {
			fail(c, http.StatusInternalServerError, "重置密码失败")
			return
		}
		member.PasswordHash = hash
	}
	if req.Role != nil && *req.Role != member.Role {
		if isSelf {
			fail(c, http.StatusBadRequest, "不能修改自己的角色")
			return
		}
		if !model.ValidRole(*req.Role) {
			fail(c, http.StatusBadRequest, "角色只能是 owner、caregiver 或 viewer")
			return
		}
		if member.Role == model.RoleOwner {
			var owners int64
			if err := a.db.Model(&model.User{}).Where("role = ?", model.RoleOwner).Count(&owners).Error; err != nil {
				fail(c, http.StatusInternalServerError, "检查管理员失败")
				return
			}
			if owners <= 1 {
				fail(c, http.StatusBadRequest, "至少要保留一位管理员")
				return
			}
		}
		member.Role = *req.Role
	}
	if member.Role == model.RoleOwner {
		// 管理员始终能看相册，避免把全家锁在相册外面。
		member.AlbumAccess = true
	} else if req.AlbumAccess != nil {
		member.AlbumAccess = *req.AlbumAccess
	}
	if req.ClearExpiry {
		member.AccessExpiresAt = nil
	} else if req.AccessExpiresAt != nil {
		if req.AccessExpiresAt.Before(time.Now()) {
			fail(c, http.StatusBadRequest, "访问到期时间需要晚于现在")
			return
		}
		member.AccessExpiresAt = req.AccessExpiresAt
	}

	if err := a.db.Save(&member).Error; err != nil {
		fail(c, http.StatusInternalServerError, "保存成员失败")
		return
	}
	c.JSON(http.StatusOK, gin.H{"member": toMemberDTO(&member, current.ID)})
}

// DeleteMember 移除成员，禁止移除自己或最后一位 owner。
func (a *API) DeleteMember(c *gin.Context) {
	current := middleware.CurrentUser(c)
	if current == nil {
		fail(c, http.StatusUnauthorized, "未登录")
		return
	}
	var member model.User
	if err := a.db.First(&member, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "成员不存在")
		return
	}
	if member.ID == current.ID {
		fail(c, http.StatusBadRequest, "不能移除自己")
		return
	}
	if member.Role == model.RoleOwner {
		var owners int64
		if err := a.db.Model(&model.User{}).Where("role = ?", model.RoleOwner).Count(&owners).Error; err != nil {
			fail(c, http.StatusInternalServerError, "检查管理员失败")
			return
		}
		if owners <= 1 {
			fail(c, http.StatusBadRequest, "至少要保留一位管理员")
			return
		}
	}
	if err := a.db.Delete(&member).Error; err != nil {
		fail(c, http.StatusInternalServerError, "移除成员失败")
		return
	}
	c.Status(http.StatusNoContent)
}

// inviteCreateRequest 是创建邀请码的请求。
type inviteCreateRequest struct {
	Role          string `json:"role"`
	AlbumAccess   *bool  `json:"album_access"`
	Note          string `json:"note"`
	ExpiresInDays *int   `json:"expires_in_days"`
}

// CreateInvite 生成邀请码，可设置角色、相册权限和有效天数。
func (a *API) CreateInvite(c *gin.Context) {
	user := middleware.CurrentUser(c)
	if user == nil {
		fail(c, http.StatusUnauthorized, "未登录")
		return
	}
	var req inviteCreateRequest
	_ = c.ShouldBindJSON(&req)
	role := req.Role
	if role == "" {
		role = model.RoleCaregiver
	}
	if !model.ValidRole(role) {
		fail(c, http.StatusBadRequest, "角色只能是 owner、caregiver 或 viewer")
		return
	}

	// 邀请默认不含相册权限，创建时显式勾选才开放。
	albumAccess := false
	if req.AlbumAccess != nil {
		albumAccess = *req.AlbumAccess
	}
	if role == model.RoleOwner {
		albumAccess = true
	}

	invite := model.Invite{
		Role:        role,
		AlbumAccess: albumAccess,
		Note:        strings.TrimSpace(req.Note),
		CreatedBy:   user.ID,
	}
	if req.ExpiresInDays != nil && *req.ExpiresInDays > 0 {
		expires := time.Now().UTC().AddDate(0, 0, *req.ExpiresInDays)
		invite.ExpiresAt = &expires
	}
	if err := a.db.Create(&invite).Error; err != nil {
		fail(c, http.StatusInternalServerError, "生成邀请码失败")
		return
	}
	c.JSON(http.StatusCreated, gin.H{"invite": toInviteDTO(&invite, time.Now())})
}

// DeleteInvite 撤销尚未使用的邀请码。
func (a *API) DeleteInvite(c *gin.Context) {
	var invite model.Invite
	if err := a.db.First(&invite, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "邀请不存在")
		return
	}
	if invite.UsedAt != nil {
		fail(c, http.StatusBadRequest, "邀请码已被使用，不能撤销")
		return
	}
	if err := a.db.Delete(&invite).Error; err != nil {
		fail(c, http.StatusInternalServerError, "撤销邀请失败")
		return
	}
	c.Status(http.StatusNoContent)
}
