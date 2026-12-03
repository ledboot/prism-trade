package hft

import (
	"testing"

	"github.com/prism-trade/backend/internal/exchange"
	"github.com/prism-trade/backend/internal/macro"
	"github.com/prism-trade/backend/internal/models"
)

func TestEvaluateCryptoLeadLagAndCEXEquityRTH(t *testing.T) {
	exMgr := exchange.NewManager()
	macroSvc := macro.NewService()
	hftEng := NewEngine()

	// 1. Crypto Lead-Lag evaluation produces structured signals across followers
	llSignals := hftEng.EvaluateCryptoLeadLag(exMgr, nil)
	if len(llSignals) == 0 {
		t.Fatalf("expected non-empty crypto lead-lag signals")
	}
	for _, s := range llSignals {
		if s.EngineType != "crypto_lead_lag" || s.MakerQuote == nil {
			t.Fatalf("expected valid lead-lag signal with MakerQuote, got %+v", s)
		}
		if s.MakerQuote.BidPrice >= s.MakerQuote.AskPrice {
			t.Fatalf("expected valid bid < ask on maker quote, got %+v", s.MakerQuote)
		}
	}

	// 2. CEX Equity RTH evaluation produces signals with valid session guardrails
	eqSignals := hftEng.EvaluateCEXEquityRTH(exMgr, macroSvc, []models.Position{
		{
			Exchange:    "binance",
			Symbol:      "NVDA/USDT",
			Side:        "LONG",
			NotionalUSD: 3000,
			Status:      "OPEN",
		},
	}, true)
	if len(eqSignals) == 0 {
		t.Fatalf("expected non-empty CEX equity RTH signals")
	}
	for _, s := range eqSignals {
		if s.EngineType != "cex_equity_rth_arb" || s.AssetClass != "us_equity" {
			t.Fatalf("unexpected equity signal metadata: %+v", s)
		}
		if s.MakerQuote == nil || s.MakerQuote.BidPrice >= s.MakerQuote.AskPrice {
			t.Fatalf("expected valid maker quote for equity signal, got %+v", s.MakerQuote)
		}
	}

	// 3. Cross-Exchange Funding Rate Arbitrage evaluation produces valid two-leg Delta-neutral pairs
	fundingOpps := hftEng.EvaluateFundingRateArb(exMgr, nil)
	if len(fundingOpps) == 0 {
		t.Fatalf("expected non-empty funding rate arb opportunities")
	}
	for _, opp := range fundingOpps {
		if opp.LongExchange == opp.ShortExchange {
			t.Fatalf("expected distinct exchanges for long/short pair on %s, got %s", opp.Symbol, opp.LongExchange)
		}
		if !exchange.CanShortOnVenue(opp.ShortExchange, opp.Symbol) {
			t.Fatalf("short venue %s cannot short %s", opp.ShortExchange, opp.Symbol)
		}
		if opp.RateSpread8hBps <= 0 {
			t.Fatalf("expected positive optimal rate spread on %s, got %.2f bps", opp.Symbol, opp.RateSpread8hBps)
		}
	}
}
