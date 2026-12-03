package router

import (
	"net/http"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"baby-records/api/internal/ai"
	"baby-records/api/internal/config"
	"baby-records/api/internal/handler"
	"baby-records/api/internal/middleware"
)

// New 组装 gin 路由：全局中间件、公开接口、鉴权接口与静态站点托管。
func New(cfg *config.Config, db *gorm.DB, loc *time.Location, aiClient *ai.Client, photoConverter handler.PhotoConverter) *gin.Engine {
	if cfg.Env == "production" {
		gin.SetMode(gin.ReleaseMode)
	}
	r := gin.New()
	r.Use(gin.Recovery(), middleware.RequestID(), middleware.Logger(), middleware.CORS())
	r.SetTrustedProxies(nil)
	r.MaxMultipartMemory = 8 << 20

	api := handler.New(db, cfg, loc, aiClient, photoConverter)

	r.GET("/healthz", api.Health)

	// 手机安装本地根证书用。HTTP / HTTPS 都能下载，未登录也可访问。
	if cfg.TLSCACert != "" {
		serveCA := func(c *gin.Context) {
			c.Header("Content-Type", "application/x-x509-ca-cert")
			c.Header("Content-Disposition", `inline; filename="baby-records-ca.crt"`)
			c.Header("Cache-Control", "no-store")
			c.File(cfg.TLSCACert)
		}
		r.GET("/ca.crt", serveCA)
		r.HEAD("/ca.crt", serveCA)
	}

	v1 := r.Group("/api/v1")
	v1.GET("/auth/setup", api.SetupStatus)
	v1.POST("/auth/setup", api.Setup)
	v1.POST("/auth/login", api.Login)
	v1.POST("/auth/accept-invite", api.AcceptInvite)

	protected := v1.Group("")
	protected.Use(middleware.Auth(db, cfg.Secret))
	{
		protected.GET("/me", api.Me)

		// 家庭管理：仅管理员。
		protected.GET("/family", middleware.RequireOwner(), api.ListFamily)
		protected.POST("/family/members", middleware.RequireOwner(), api.CreateMember)
		protected.PATCH("/family/members/:id", middleware.RequireOwner(), api.UpdateMember)
		protected.DELETE("/family/members/:id", middleware.RequireOwner(), api.DeleteMember)
		protected.POST("/family/invites", middleware.RequireOwner(), api.CreateInvite)
		protected.DELETE("/family/invites/:id", middleware.RequireOwner(), api.DeleteInvite)

		protected.GET("/children", api.ListChildren)
		protected.POST("/children", middleware.RequireWrite(), api.CreateChild)
		protected.GET("/children/:id", api.GetChild)
		protected.PATCH("/children/:id", middleware.RequireWrite(), api.UpdateChild)

		protected.GET("/entries", api.ListEntries)
		protected.GET("/entries/trash", middleware.RequireWrite(), api.ListTrashEntries)
		protected.POST("/entries", middleware.RequireWrite(), api.CreateEntry)
		protected.GET("/entries/:id", api.GetEntry)
		protected.PATCH("/entries/:id", middleware.RequireWrite(), api.UpdateEntry)
		protected.DELETE("/entries/:id", middleware.RequireWrite(), api.DeleteEntry)
		protected.POST("/entries/:id/restore", middleware.RequireWrite(), api.RestoreEntry)
		protected.DELETE("/entries/:id/purge", middleware.RequireWrite(), api.PurgeEntry)

		protected.GET("/summary", api.Summary)
		protected.GET("/settings", api.Settings)
		protected.PATCH("/settings", middleware.RequireWrite(), api.UpdateSettings)
		protected.POST("/ai/parse", middleware.RequireWrite(), api.AIParse)
		protected.GET("/growth", api.Growth)
		protected.GET("/reports", api.Reports)
		protected.GET("/reports/export", api.ReportCSV)

		protected.GET("/timers", api.ListTimers)
		protected.POST("/timers", middleware.RequireWrite(), api.CreateTimer)
		protected.POST("/timers/:id/pause", middleware.RequireWrite(), api.PauseTimer)
		protected.POST("/timers/:id/resume", middleware.RequireWrite(), api.ResumeTimer)
		protected.POST("/timers/:id/stop", middleware.RequireWrite(), api.StopTimer)
		protected.DELETE("/timers/:id", middleware.RequireWrite(), api.DiscardTimer)

		protected.GET("/photos", middleware.RequireAlbum(), api.ListPhotos)
		protected.POST("/photos", middleware.RequireWrite(), middleware.RequireAlbum(), api.CreatePhoto)
		protected.POST("/photos/batch-delete", middleware.RequireWrite(), middleware.RequireAlbum(), api.DeletePhotos)
		protected.DELETE("/photos/:id", middleware.RequireWrite(), middleware.RequireAlbum(), api.DeletePhoto)

		// 照片文件允许 ?token=，方便 <img> 直接加载；只读。
		v1.GET("/photos/:id/file", middleware.AuthQuery(db, cfg.Secret), middleware.RequireAlbum(), api.PhotoFile)

		// 数据导入导出：仅管理员。
		protected.GET("/export", middleware.RequireOwner(), api.Export)
		protected.POST("/import", middleware.RequireOwner(), api.Import)
		protected.GET("/backup", middleware.RequireOwner(), api.Backup)
	}

	if cfg.WebDir != "" {
		// 静态导出的前端由同一个进程托管，前端和 API 同源。
		webRoot := cfg.WebDir
		webFS := http.Dir(webRoot)
		r.NoRoute(func(c *gin.Context) {
			if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
				c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
				return
			}
			clean := path.Clean(c.Request.URL.Path)
			if clean == "/api" || strings.HasPrefix(clean, "/api/") {
				c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
				return
			}
			if clean == "/sw.js" {
				c.Header("Cache-Control", "no-cache")
			} else if clean == "/manifest.webmanifest" {
				c.Header("Cache-Control", "no-cache")
				// Go 的 mime 表在部分系统上没有 .webmanifest，会回退成
				// text/plain；显式声明，保证浏览器按 manifest 解析。
				c.Header("Content-Type", "application/manifest+json; charset=utf-8")
			} else if strings.HasPrefix(clean, "/assets/") ||
				strings.HasPrefix(clean, "/_next/static/") {
				c.Header("Cache-Control", "public, max-age=31536000, immutable")
			} else if strings.HasPrefix(clean, "/avif/") {
				// AVIF 编码器（3.3MB wasm）按周缓存，重新 vendor 后最多一周生效。
				c.Header("Cache-Control", "public, max-age=604800")
			} else if clean == "/" || strings.HasSuffix(clean, ".html") {
				// 发版后不要让浏览器继续用旧 HTML，否则会指向已删除的构建资源。
				c.Header("Cache-Control", "no-cache")
			}
			// Emscripten 会检查 MIME；显式声明，避免 instantiateStreaming 回落。
			if strings.HasSuffix(clean, ".wasm") {
				c.Header("Content-Type", "application/wasm")
			}
			if f, err := webFS.Open(clean); err == nil {
				defer f.Close()
				if info, err := f.Stat(); err == nil && !info.IsDir() {
					c.File(filepath.Join(webRoot, filepath.FromSlash(clean)))
					return
				}
			}
			// 静态文件未命中时回退到 index.html，由前端路由处理。
			c.File(filepath.Join(webRoot, "index.html"))
		})
		return r
	}

	r.NoRoute(func(c *gin.Context) {
		c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
	})
	return r
}
