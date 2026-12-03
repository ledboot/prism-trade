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

func TestAIMacroEarningsAndHFTDecisionTrigger(t *testing.T) {
	client := NewLLMClient()
	klines := make([]models.Kline, 60)
	now := time.Now()
	for i := 0; i < 60; i++ {
		c := 150.0 + float64(i)*0.08
		klines[i] = models.Kline{
			OpenTime:  now.Add(time.Duration(i-60) * time.Minute),
			Open:      c - 0.1,
			High:      c + 0.25,
			Low:       c - 0.2,
			Close:     c,
			Volume:    2000,
			CloseTime: now.Add(time.Duration(i-59) * time.Minute),
		}
	}
	ind := indicators.Compute(klines)

	actual := 2.68
	surprise := 8.50
	dec := client.GenerateDecision(context.Background(), DecisionInput{
		Strategy: models.Strategy{
			ID:             "strat-macro",
			Name:           "US Macro & Earnings AI",
			StrategyType:   "macro_earnings_ai",
			CurrentVersion: 1,
			Timeframe:      "15m",
			Parameters: map[string]any{
				"min_confidence":  0.65,
				"target_leverage": 4.0,
			},
		},
		Account: models.TradingAccount{
			ID:         "acc-bn",
			Name:       "Binance Futures",
			Exchange:   "binance",
			MarketType: "futures",
		},
		Symbol:     "NVDA/USDT",
		Indicators: ind,
		MacroSummary: &models.MacroRegimeSummary{
			Regime:       "risk_on",
			Score:        0.55,
			VIX:          16.2,
			FedFundsRate: 3.88,
			Treasury10Y:  4.10,
			NQChangePct:  1.15,
		},
		Earnings: []models.EarningsEvent{
			{
				Symbol:        "NVDA",
				CEXSymbol:     "NVDA/USDT",
				FiscalQuarter: "Oct 2026",
				EPSForecast:   2.47,
				EPSActual:     &actual,
				SurprisePct:   &surprise,
				Sentiment:     "strong_beat",
			},
		},
		MicroContext: map[string]any{
			"ofi_zscore":          1.8,
			"rth_dislocation_bps": 9.5,
		},
	})

	if dec.Action != "LONG" {
		t.Fatalf("expected LONG on NVDA strong earnings beat + risk-on macro + positive OFI, got %s (conf=%.2f)", dec.Action, dec.Confidence)
	}
	if dec.Confidence < 0.75 {
		t.Fatalf("expected high confidence >= 0.75, got %.2f", dec.Confidence)
	}
	if _, ok := dec.Indicators["earnings_surprise_pct"]; !ok {
		t.Fatalf("expected earnings_surprise_pct recorded in decision indicators")
	}
	// Verify SL/TP floors prevent sub-0.8% noise stop-loss even when klines have tiny 0.25 ATR
	if dec.ReferencePrice-dec.StopLoss < dec.ReferencePrice*0.0079 {
		t.Fatalf("expected directional SL >= 0.80%% from refPrice=%.2f, got SL=%.4f", dec.ReferencePrice, dec.StopLoss)
	}
	if dec.TakeProfit-dec.ReferencePrice < dec.ReferencePrice*0.0140 {
		t.Fatalf("expected directional TP >= 1.45%% from refPrice=%.2f, got TP=%.4f", dec.ReferencePrice, dec.TakeProfit)
	}

	// Verify macro_earnings_ai outputs HOLD when there is NO macro conviction or earnings surprise
	noCatDec := client.GenerateDecision(context.Background(), DecisionInput{
		Strategy: models.Strategy{
			ID:             "strat-macro",
			Name:           "US Macro & Earnings AI",
			StrategyType:   "macro_earnings_ai",
			CurrentVersion: 1,
			Timeframe:      "15m",
			Parameters:     map[string]any{"min_confidence": 0.65},
		},
		Account: models.TradingAccount{
			ID: "acc-bn", Exchange: "binance", MarketType: "futures",
		},
		Symbol:     "NVDA/USDT",
		Indicators: ind,
		MacroSummary: &models.MacroRegimeSummary{
			Regime: "neutral",
			Score:  0.05,
			VIX:    18.0,
		},
	})
	if noCatDec.Action != "HOLD" {
		t.Fatalf("expected HOLD for macro_earnings_ai without macro/earnings catalyst, got %s", noCatDec.Action)
	}

	// Verify sanitizeDirectionalSLTP fixes inverted/fee-losing SL & TP
	slFix, tpFix := sanitizeDirectionalSLTP(351.50, 351.70, 351.35, "SHORT")
	if slFix <= 351.50*1.0079 || tpFix >= 351.50*0.9860 {
		t.Fatalf("expected sanitizeDirectionalSLTP to widen fee-losing SHORT SL/TP, got SL=%.3f TP=%.3f", slFix, tpFix)
	}
}
