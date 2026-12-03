package config

import (
	"os"
	"strconv"
	"time"
)

type Config struct {
	Port                     string
	DatabaseURL              string
	JWTSecret                string
	MasterEncryptionKey      string
	AdminUsername            string
	AdminPassword            string
	AdminEmail               string
	MarketTickInterval       time.Duration
	StrategyDecisionInterval time.Duration
	ReplayLearningInterval   time.Duration
	SeedDemoData             bool
	DefaultAIProvider        string
	OpenAIAPIKey             string
	OpenAIBaseURL            string
	OpenAIModel              string
	EventWebhookToken        string
	AlpacaAPIKey             string
	AlpacaAPISecret          string
}

func Load() *Config {
	return &Config{
		Port:                     getEnv("BACKEND_PORT", "8080"),
		DatabaseURL:              getEnv("DATABASE_URL", "postgres://prism:prism_quant_secret_2026@localhost:5432/prism_trade?sslmode=disable"),
		JWTSecret:                getEnv("JWT_SECRET", "prism-trade-jwt-signing-secret-change-in-production-2026"),
		MasterEncryptionKey:      getEnv("MASTER_ENCRYPTION_KEY", "prism-trade-aes256-master-vault-key-2026"),
		AdminUsername:            getEnv("ADMIN_USERNAME", "admin"),
		AdminPassword:            getEnv("ADMIN_PASSWORD", "prism2026!"),
		AdminEmail:               getEnv("ADMIN_EMAIL", "admin@prismtrade.io"),
		MarketTickInterval:       time.Duration(getEnvInt("MARKET_TICK_INTERVAL_SEC", 8)) * time.Second,
		StrategyDecisionInterval: time.Duration(getEnvInt("STRATEGY_DECISION_INTERVAL_SEC", 45)) * time.Second,
		ReplayLearningInterval:   time.Duration(getEnvInt("REPLAY_LEARNING_INTERVAL_SEC", 90)) * time.Second,
		SeedDemoData:             getEnvBool("SEED_DEMO_DATA", true),
		DefaultAIProvider:        getEnv("DEFAULT_AI_PROVIDER", "ensemble"),
		OpenAIAPIKey:             getEnv("OPENAI_API_KEY", ""),
		OpenAIBaseURL:            getEnv("OPENAI_BASE_URL", "https://api.openai.com/v1"),
		OpenAIModel:              getEnv("OPENAI_MODEL", "gpt-4o-mini"),
		EventWebhookToken:        getEnv("EVENT_WEBHOOK_TOKEN", "prism-free-webhook-2026"),
		AlpacaAPIKey:             getEnv("ALPACA_API_KEY", ""),
		AlpacaAPISecret:          getEnv("ALPACA_API_SECRET", ""),
	}
}

func getEnv(key, fallback string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	if val := os.Getenv(key); val != "" {
		if parsed, err := strconv.Atoi(val); err == nil && parsed > 0 {
			return parsed
		}
	}
	return fallback
}

func getEnvBool(key string, fallback bool) bool {
	if val := os.Getenv(key); val != "" {
		if parsed, err := strconv.ParseBool(val); err == nil {
			return parsed
		}
	}
	return fallback
}
