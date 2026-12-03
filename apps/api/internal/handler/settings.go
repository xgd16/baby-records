package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// familySettings 是返回给前端的家庭级开关。
type familySettings struct {
	BreastfeedPrediction bool `json:"breastfeed_prediction"`
}

// currentFamilySettings 汇总当前的家庭设置。
func (a *API) currentFamilySettings() familySettings {
	return familySettings{
		BreastfeedPrediction: a.breastfeedingPredictionEnabled(),
	}
}

// Settings 把所有登录成员可见的家庭开关下发给记录界面，保证与报表口径一致。
func (a *API) Settings(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"settings": a.currentFamilySettings()})
}

// updateSettingsRequest 是更新家庭设置的请求。
type updateSettingsRequest struct {
	BreastfeedPrediction *bool `json:"breastfeed_prediction"`
}

// UpdateSettings 供 owner 和 caregiver 修改设置。关闭估算不会改动已保存的数据，
// 只是后续的汇总/报表不再叠加估算值。
func (a *API) UpdateSettings(c *gin.Context) {
	var req updateSettingsRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.BreastfeedPrediction == nil {
		fail(c, http.StatusBadRequest, "没有需要保存的设置")
		return
	}
	value := "false"
	if *req.BreastfeedPrediction {
		value = "true"
	}
	if err := a.saveSetting(settingBreastfeedPrediction, value); err != nil {
		fail(c, http.StatusInternalServerError, "保存设置失败")
		return
	}
	c.JSON(http.StatusOK, gin.H{"settings": a.currentFamilySettings()})
}
