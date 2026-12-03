package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/prism-trade/backend/internal/ai"
	"github.com/prism-trade/backend/internal/api"
	"github.com/prism-trade/backend/internal/config"
	"github.com/prism-trade/backend/internal/crypto"
	"github.com/prism-trade/backend/internal/db"
	"github.com/prism-trade/backend/internal/engine"
	"github.com/prism-trade/backend/internal/exchange"
	"github.com/prism-trade/backend/internal/risk"
)

func main() {
	log.SetFlags(log.LstdFlags | log.Lshortfile)
	cfg := config.Load()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	vault := crypto.NewVault(cfg.MasterEncryptionKey)
	repo, err := db.ConnectAndMigrate(ctx, cfg.DatabaseURL, vault)
	if err != nil {
		log.Fatalf("[fatal] database initialization failed: %v", err)
	}
	defer repo.Close()

	exMgr := exchange.NewManager()
	exMgr.RefreshMarketData(ctx)

	if err := repo.SeedInitialData(ctx, cfg, exMgr.GetPrice); err != nil {
		log.Printf("[warn] seed initial data warning: %v", err)
	}
	if err := repo.EnsureHFTStrategiesSeeded(ctx); err != nil {
		log.Printf("[warn] seed HFT/Macro strategies warning: %v", err)
	}

	riskEng := risk.NewEngine(repo)
	aiClient := ai.NewLLMClient()
	wsHub := api.NewWSHub()
	authMgr := api.NewAuthManager(cfg.JWTSecret)

	coord := engine.NewCoordinator(repo, exMgr, riskEng, aiClient, wsHub)
	coord.StartBackgroundWorkers(ctx, cfg)

	apiServer := api.NewServer(repo, coord, authMgr, wsHub)
	httpSrv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           apiServer.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("[prism-trade] Golang Quantitative Engine listening on :%s", cfg.Port)
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[fatal] http server error: %v", err)
		}
	}()

	<-ctx.Done()
	log.Printf("[prism-trade] shutting down gracefully...")
	shutCtx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(shutCtx)
}
