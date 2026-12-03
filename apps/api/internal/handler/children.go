package handler

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"baby-records/api/internal/model"
)

// childRequest 是创建宝宝档案的请求。
type childRequest struct {
	Name       string  `json:"name" binding:"required"`
	Sex        string  `json:"sex"`
	BirthDate  string  `json:"birth_date" binding:"required"`
	BirthTime  *string `json:"birth_time"`
	DueDate    *string `json:"due_date"`
	AvatarPath string  `json:"avatar_path"`
}

// childUpdateRequest 是更新宝宝档案的请求；指针字段区分“未传”和“传空”。
type childUpdateRequest struct {
	Name      *string `json:"name"`
	Sex       *string `json:"sex"`
	BirthDate *string `json:"birth_date"`
	BirthTime *string `json:"birth_time"`
	DueDate   *string `json:"due_date"`
}

// validSex 校验性别取值：留空、male 或 female。
func validSex(sex string) bool {
	return sex == "" || sex == "male" || sex == "female"
}

// ListChildren 按创建顺序列出全部宝宝档案。
func (a *API) ListChildren(c *gin.Context) {
	var children []model.Child
	if err := a.db.Order("created_at asc").Find(&children).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取宝宝档案失败")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": children})
}

// GetChild 按 id 返回单个宝宝档案。
func (a *API) GetChild(c *gin.Context) {
	var child model.Child
	if err := a.db.First(&child, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "宝宝不存在")
		return
	}
	c.JSON(http.StatusOK, gin.H{"child": child})
}

// CreateChild 校验日期与性别格式后创建宝宝档案。
func (a *API) CreateChild(c *gin.Context) {
	var req childRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请填写宝宝名字和出生日期")
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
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
	if !validSex(req.Sex) {
		fail(c, http.StatusBadRequest, "性别只能是 male 或 female")
		return
	}
	child := model.Child{
		Name:       name,
		Sex:        req.Sex,
		BirthDate:  req.BirthDate,
		BirthTime:  req.BirthTime,
		DueDate:    req.DueDate,
		AvatarPath: req.AvatarPath,
	}
	if err := a.db.Create(&child).Error; err != nil {
		fail(c, http.StatusInternalServerError, "创建宝宝档案失败")
		return
	}
	c.JSON(http.StatusCreated, gin.H{"child": child})
}

// UpdateChild 只更新显式传入的字段；出生时间和预产期传空字符串表示清空。
func (a *API) UpdateChild(c *gin.Context) {
	var child model.Child
	if err := a.db.First(&child, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "宝宝不存在")
		return
	}
	var req childUpdateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "档案格式不正确")
		return
	}
	if req.Name != nil {
		name := strings.TrimSpace(*req.Name)
		if name == "" {
			fail(c, http.StatusBadRequest, "宝宝名字不能为空")
			return
		}
		child.Name = name
	}
	if req.Sex != nil {
		if !validSex(*req.Sex) {
			fail(c, http.StatusBadRequest, "性别只能是 male 或 female")
			return
		}
		child.Sex = *req.Sex
	}
	if req.BirthDate != nil {
		if _, err := time.Parse("2006-01-02", *req.BirthDate); err != nil {
			fail(c, http.StatusBadRequest, "出生日期格式应为 YYYY-MM-DD")
			return
		}
		child.BirthDate = *req.BirthDate
	}
	if req.BirthTime != nil {
		if *req.BirthTime != "" {
			if _, err := time.Parse("15:04", *req.BirthTime); err != nil {
				fail(c, http.StatusBadRequest, "出生时间格式应为 HH:MM")
				return
			}
			child.BirthTime = req.BirthTime
		} else {
			child.BirthTime = nil
		}
	}
	if req.DueDate != nil {
		if *req.DueDate != "" {
			if _, err := time.Parse("2006-01-02", *req.DueDate); err != nil {
				fail(c, http.StatusBadRequest, "预产期格式应为 YYYY-MM-DD")
				return
			}
			child.DueDate = req.DueDate
		} else {
			child.DueDate = nil
		}
	}
	if err := a.db.Save(&child).Error; err != nil {
		fail(c, http.StatusInternalServerError, "保存宝宝档案失败")
		return
	}
	c.JSON(http.StatusOK, gin.H{"child": child})
}
