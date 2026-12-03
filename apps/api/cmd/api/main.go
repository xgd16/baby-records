package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
	_ "time/tzdata"

	"baby-records/api/internal/ai"
	"baby-records/api/internal/config"
	"baby-records/api/internal/database"
	"baby-records/api/internal/model"
	"baby-records/api/internal/photoconvert"
	"baby-records/api/internal/router"
	"baby-records/api/internal/tlsgen"
)

// main 启动服务：加载配置、初始化数据库与照片转码 worker，并在退出时优雅关闭。
func main() {
	cfg := config.Load()

	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	loc, err := time.LoadLocation(cfg.Timezone)
	if err != nil {
		slog.Error("load timezone", "timezone", cfg.Timezone, "error", err)
		os.Exit(1)
	}
	model.SetLocation(loc)

	// 开发默认密钥只适合本地；对外暴露前必须设置 APP_SECRET。
	if cfg.Secret == "dev-secret-change-me" {
		slog.Warn("using development APP_SECRET; set APP_SECRET before exposing the service")
	}

	aiClient := ai.NewClient(cfg.DeepSeekAPIKey, cfg.DeepSeekBaseURL, cfg.DeepSeekModel)
	if aiClient.Enabled() {
		slog.Info("deepseek enabled", "model", cfg.DeepSeekModel)
	} else {
		slog.Info("deepseek not configured; using local rule parser")
	}

	db, err := database.Open(cfg)
	if err != nil {
		slog.Error("open database", "error", err)
		os.Exit(1)
	}
	if err := database.Migrate(db); err != nil {
		slog.Error("migrate database", "error", err)
		os.Exit(1)
	}
	if cfg.SeedDemo {
		if err := database.Seed(db, cfg); err != nil {
			slog.Error("seed database", "error", err)
			os.Exit(1)
		}
	}

	photoWorker := photoconvert.New(db, cfg.UploadDir, cfg.PhotoAVIF)
	photoWorker.Start()

	// 局域网 HTTPS：未显式提供证书时，首次启动自动生成一套随机 CA 与服务器证书。
	// 证书存放在数据目录，每个部署都不同；IP 变化时用同一 CA 重签服务器证书。
	if cfg.TLSAddr != "" && (cfg.TLSCert == "" || cfg.TLSKey == "") {
		certs, err := tlsgen.Ensure(cfg.TLSDir, cfg.TLSExtraHosts)
		if err != nil {
			slog.Error("prepare local TLS certificates", "dir", cfg.TLSDir, "error", err)
			os.Exit(1)
		}
		cfg.TLSCert, cfg.TLSKey, cfg.TLSCACert = certs.ServerCert, certs.ServerKey, certs.CACert
		slog.Info("local TLS certificates ready", "dir", cfg.TLSDir, "ca", certs.CACert)
	}

	handler := router.New(cfg, db, loc, aiClient, photoWorker)
	newServer := func(addr string) *http.Server {
		return &http.Server{
			Addr:              addr,
			Handler:           handler,
			ReadHeaderTimeout: 5 * time.Second,
		}
	}

	srv := newServer(cfg.Addr)
	go func() {
		slog.Info("api listening", "addr", cfg.Addr, "db", cfg.DBPath, "timezone", cfg.Timezone)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("http server", "error", err)
			os.Exit(1)
		}
	}()

	// 第二个监听器：给手机 PWA 提供 HTTPS 安全上下文。
	var tlsSrv *http.Server
	if cfg.TLSAddr != "" && cfg.TLSCert != "" && cfg.TLSKey != "" {
		tlsSrv = newServer(cfg.TLSAddr)
		go func() {
			slog.Info("https listening", "addr", cfg.TLSAddr)
			if err := tlsSrv.ListenAndServeTLS(cfg.TLSCert, cfg.TLSKey); err != nil && !errors.Is(err, http.ErrServerClosed) {
				slog.Error("https server", "error", err)
			}
		}()
	} else if cfg.TLSAddr != "" {
		slog.Warn("APP_TLS_ADDR set but APP_TLS_CERT / APP_TLS_KEY missing; https disabled")
	}

	// 收到 SIGINT/SIGTERM 后，依次关闭 HTTP/HTTPS 服务、照片 worker 与数据库连接。
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	<-ctx.Done()

	slog.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		slog.Error("shutdown", "error", err)
	}
	if tlsSrv != nil {
		if err := tlsSrv.Shutdown(shutdownCtx); err != nil {
			slog.Error("shutdown https", "error", err)
		}
	}
	photoWorker.Close()
	if sqlDB, err := db.DB(); err == nil {
		_ = sqlDB.Close()
	}
}
