package config

import (
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/joho/godotenv"
)

// Config 保存服务运行配置，由环境变量（含 .env 文件）加载。
type Config struct {
	Env           string
	Addr          string
	DBPath        string
	UploadDir     string
	WebDir        string
	Secret        string
	SeedDemo      bool
	Timezone      string
	AdminUser     string
	AdminPassword string
	TokenTTL      time.Duration
	PhotoAVIF     bool

	// 可选 HTTPS 监听。局域网 HTTP 不是安全上下文，手机不会注册
	// Service Worker，也就无法离线打开；配置证书后会同时监听 HTTPS。
	// TLSCert / TLSKey 留空时，首次启动会在 TLSDir 自动生成随机 CA 与证书。
	TLSAddr       string
	TLSCert       string
	TLSKey        string
	TLSCACert     string
	TLSDir        string
	TLSExtraHosts []string

	DeepSeekAPIKey  string
	DeepSeekBaseURL string
	DeepSeekModel   string
}

// Load 读取 .env 与环境变量，未设置时使用开发默认值。
func Load() *Config {
	_ = godotenv.Load()
	return &Config{
		Env:           env("APP_ENV", "development"),
		Addr:          env("APP_ADDR", ":8080"),
		DBPath:        env("APP_DB", "data/app.db"),
		UploadDir:     env("APP_UPLOAD_DIR", "data/uploads"),
		WebDir:        env("APP_WEB_DIR", ""),
		Secret:        env("APP_SECRET", "dev-secret-change-me"),
		SeedDemo:      envBool("APP_SEED_DEMO", true),
		Timezone:      env("APP_TIMEZONE", "Asia/Shanghai"),
		AdminUser:     env("APP_ADMIN_USER", "admin"),
		AdminPassword: env("APP_ADMIN_PASSWORD", "admin123"),
		TokenTTL:      envDuration("APP_TOKEN_TTL", 30*24*time.Hour),
		PhotoAVIF:     envBool("APP_PHOTO_AVIF", true),

		TLSAddr:       env("APP_TLS_ADDR", ""),
		TLSCert:       env("APP_TLS_CERT", ""),
		TLSKey:        env("APP_TLS_KEY", ""),
		TLSCACert:     env("APP_TLS_CA", ""),
		TLSDir:        env("APP_TLS_DIR", "data/tls"),
		TLSExtraHosts: envList("APP_TLS_HOSTS"),

		DeepSeekAPIKey:  env("DEEPSEEK_API_KEY", ""),
		DeepSeekBaseURL: env("DEEPSEEK_BASE_URL", "https://api.deepseek.com"),
		DeepSeekModel:   env("DEEPSEEK_MODEL", "deepseek-chat"),
	}
}

// env 读取环境变量，为空时返回默认值。
func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

// envBool 读取布尔环境变量，解析失败时返回默认值。
func envBool(key string, fallback bool) bool {
	v := os.Getenv(key)
	if v == "" {
		return fallback
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return fallback
	}
	return b
}

// envList 读取逗号或空白分隔的列表，例如 APP_TLS_HOSTS=baby.local,10.0.0.5。
func envList(key string) []string {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return nil
	}
	return strings.FieldsFunc(v, func(r rune) bool {
		return r == ',' || r == ' ' || r == '\t' || r == '\n'
	})
}

// envDuration 读取时长环境变量（如 720h），解析失败时返回默认值。
func envDuration(key string, fallback time.Duration) time.Duration {
	v := os.Getenv(key)
	if v == "" {
		return fallback
	}
	d, err := time.ParseDuration(v)
	if err != nil {
		return fallback
	}
	return d
}
