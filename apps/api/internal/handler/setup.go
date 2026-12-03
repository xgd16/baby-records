package handler

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"baby-records/api/internal/auth"
	"baby-records/api/internal/model"
)

// errSetupCompleted 表示实例已初始化过，不能重复执行 Setup。
var errSetupCompleted = errors.New("setup already completed")

// setupRequest 是首次初始化请求，同时创建管理员账号和第一个宝宝。
type setupRequest struct {
	Username  string  `json:"username" binding:"required"`
	Password  string  `json:"password" binding:"required"`
	Name      string  `json:"name"`
	ChildName string  `json:"child_name" binding:"required"`
	ChildSex  string  `json:"child_sex"`
	BirthDate string  `json:"birth_date" binding:"required"`
	BirthTime *string `json:"birth_time"`
	DueDate   *string `json:"due_date"`
}

// SetupStatus 告知客户端本实例是否已初始化。全新部署没有任何用户，因此也没有默认账号。
func (a *API) SetupStatus(c *gin.Context) {
	var users int64
	if err := a.db.Model(&model.User{}).Count(&users).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取初始化状态失败")
		return
	}
	c.JSON(http.StatusOK, gin.H{"needs_setup": users == 0})
}

// Setup 在单个事务中创建首位 owner 和第一个宝宝，仅在用户表为空时可用。
func (a *API) Setup(c *gin.Context) {
	var req setupRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请填写账号和宝宝资料")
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
	childName := strings.TrimSpace(req.ChildName)
	if childName == "" {
		fail(c, http.StatusBadRequest, "宝宝名字不能为空")
		return
	}
	if _, err := time.Parse("2006-01-02", req.BirthDate); err != nil {
		fail(c, http.StatusBadRequest, "出生日期格式应为 YYYY-MM-DD")
		return
	}
	if req.BirthTime != nil && *req.BirthTime != "" {
		if _, err := time.Parse("15:04", *req.BirthTime); err != nil {
			fail(c, http.StatusBadRequest, "出生时间格式应为 HH:MM")
			return
		}
	}
	if req.DueDate != nil && *req.DueDate != "" {
		if _, err := time.Parse("2006-01-02", *req.DueDate); err != nil {
			fail(c, http.StatusBadRequest, "预产期格式应为 YYYY-MM-DD")
			return
		}
	}
	if !validSex(req.ChildSex) {
		fail(c, http.StatusBadRequest, "性别只能是 male 或 female")
		return
	}

	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = username
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		fail(c, http.StatusInternalServerError, "创建账号失败")
		return
	}

	var user model.User
	var child model.Child
	err = a.db.Transaction(func(tx *gorm.DB) error {
		var users int64
		if err := tx.Model(&model.User{}).Count(&users).Error; err != nil {
			return err
		}
		// 事务内再次检查，避免并发请求重复初始化。
		if users > 0 {
			return errSetupCompleted
		}

		user = model.User{
			Username:     username,
			PasswordHash: hash,
			Name:         name,
			Role:         model.RoleOwner,
			AlbumAccess:  true,
		}
		if err := tx.Create(&user).Error; err != nil {
			return err
		}

		child = model.Child{
			Name:      childName,
			Sex:       req.ChildSex,
			BirthDate: req.BirthDate,
			BirthTime: req.BirthTime,
			DueDate:   req.DueDate,
		}
		return tx.Create(&child).Error
	})
	if errors.Is(err, errSetupCompleted) {
		fail(c, http.StatusConflict, "已经初始化过了，请直接登录")
		return
	}
	if err != nil {
		fail(c, http.StatusInternalServerError, "初始化失败，请重试")
		return
	}

	token, err := auth.IssueToken(a.cfg.Secret, user.ID, user.Role, a.cfg.TokenTTL)
	if err != nil {
		fail(c, http.StatusInternalServerError, "登录失败")
		return
	}
	c.JSON(http.StatusCreated, gin.H{
		"token": token,
		"user":  toUserDTO(&user),
		"child": child,
	})
}
