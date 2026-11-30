package ai

import (
	"context"
	"testing"
	"time"

	"github.com/prism-trade/backend/internal/indicators"
	"github.com/prism-trade/backend/internal/models"
)

func TestAIDecisionAndSelfLearningReplayLoop(t *testing.T) {
	client := NewLLMClient()

	klines := make([]models.Kline, 60)
	now := time.Now()
	for i := 0; i < 60; i++ {
		c := 3000.0 + float64(i)*12.0
		klines[i] = models.Kline{
			OpenTime:  now.Add(time.Duration(i-60) * time.Minute),
			Open:      c - 5,
			High:      c + 10,
			Low:       c - 8,
			Close:     c,
			Volume:    1500,
			CloseTime: now.Add(time.Duration(i-59) * time.Minute),
		}
	}
	ind := indicators.Compute(klines)

	mem := models.LearningMemory{
		ID:       "mem-1",
		Category: "risk_control",
		Title:    "Limit leverage to 2.5x",
		ActionableAdjustment: map[string]any{
			"max_leverage_cap": 2.5,
		},
	}

	strat := models.Strategy{
		ID:             "strat-1",
		Name:           "Test AI Strategy",
		StrategyType:   "trend_ai_hybrid",
		CurrentVersion: 1,
		Timeframe:      "15m",
		Parameters: map[string]any{
			"min_confidence":  0.60,
			"target_leverage": 4.0,
		},
	}
	acc := models.TradingAccount{
		ID:         "acc-1",
		Name:       "Binance Test",
		Exchange:   "binance",
		MarketType: "futures",
	}

	dec := client.GenerateDecision(context.Background(), DecisionInput{
		Strategy:   strat,
		Account:    acc,
		Symbol:     "ETH/USDT",
		Indicators: ind,
		Memories:   []models.LearningMemory{mem},
	})

	if dec.SuggestedLeverage != 2.5 {
		t.Fatalf("expected self-learned memory to cap leverage to 2.5, got %.2f", dec.SuggestedLeverage)
	}
	if len(dec.AppliedMemoryIDs) != 1 || dec.AppliedMemoryIDs[0] != "mem-1" {
		t.Fatalf("expected memory ID tracked on decision, got %+v", dec.AppliedMemoryIDs)
	}

	// Now synthesize replay on two closed positions
	out := client.SynthesizeReplayAndEvolution(context.Background(), ReplaySynthesisInput{
		Scope:       "strategy_batch",
		TriggerType: "manual",
		Strategy:    &strat,
		Positions: []models.Position{
			{
				ID:             "pos-1",
				AccountID:      "acc-1",
				Exchange:       "binance",
				Symbol:         "ETH/USDT",
				Side:           "LONG",
				RealizedPnL:    145.0,
				RealizedPnLPct: 2.1,
				MFEPct:         7.4, // high MFE vs 2.1% realized -> triggers exit optimization lesson!
				MAEPct:         1.1,
				Status:         "CLOSED",
			},
			{
				ID:             "pos-2",
				AccountID:      "acc-1",
				Exchange:       "binance",
				Symbol:         "BTC/USDT",
				Side:           "LONG",
				RealizedPnL:    -65.0,
				RealizedPnLPct: -2.2,
				MFEPct:         0.8,
				MAEPct:         4.2,
				Status:         "CLOSED",
			},
		},
	})

	if out.Report.TradesCount != 2 {
		t.Fatalf("expected 2 trades analyzed, got %d", out.Report.TradesCount)
	}
	if len(out.NewMemories) == 0 {
		t.Fatalf("expected self-learning lessons extracted from replay")
	}
}
