package risk

import (
	"testing"

	"github.com/prism-trade/backend/internal/models"
)

func TestPureCheckBlocksExcessivePositionAndDrawdown(t *testing.T) {
	acc := models.TradingAccount{
		ID:              "acc-1",
		Exchange:        "binance",
		MarketType:      "futures",
		Status:          "active",
		BalanceUSD:      10000,
		AvailableMargin: 10000,
		HighWaterMark:   10000,
	}
	rc := models.AccountRiskConfig{
		MaxLeverage:          5.0,
		MaxPositionPct:       20.0,
		MaxPositionNotional:  5000.0,
		MaxTotalExposurePct:  80.0,
		MaxOpenPositions:     4,
		DailyLossLimitPct:    5.0,
		DailyLossLimitUSD:    500.0,
		MaxDrawdownPct:       10.0,
		DefaultStopLossPct:   2.0,
		DefaultTakeProfitPct: 4.0,
	}

	// 1. Valid order with leverage clamping (8x -> 5x) and automatic SL/TP generation
	okRes := PureCheck(acc, rc, models.OrderRequest{
		Symbol:      "BTC/USDT",
		Side:        "LONG",
		Leverage:    8.0,
		NotionalUSD: 4000.0,
	}, 95000.0)
	if !okRes.Approved {
		t.Fatalf("expected order approved, got blocked: %s", okRes.Reason)
	}
	if okRes.AdjustedLeverage != 5.0 {
		t.Fatalf("expected leverage clamped to 5.0, got %.1f", okRes.AdjustedLeverage)
	}
	if okRes.StopLoss <= 0 || okRes.TakeProfit <= 95000 {
		t.Fatalf("expected auto SL/TP set properly, got SL=%.2f TP=%.2f", okRes.StopLoss, okRes.TakeProfit)
	}

	// 2. Exceeds MaxPositionNotional
	bigRes := PureCheck(acc, rc, models.OrderRequest{
		Symbol:      "BTC/USDT",
		Side:        "LONG",
		Leverage:    3.0,
		NotionalUSD: 9000.0,
	}, 95000.0)
	if bigRes.Approved || bigRes.RuleCode != "MAX_POSITION_NOTIONAL" {
		t.Fatalf("expected MAX_POSITION_NOTIONAL rejection, got %+v", bigRes)
	}

	// 3. Drawdown breach
	accDD := acc
	accDD.DrawdownPct = 11.5
	ddRes := PureCheck(accDD, rc, models.OrderRequest{
		Symbol:      "ETH/USDT",
		Side:        "LONG",
		Leverage:    2.0,
		NotionalUSD: 1000.0,
	}, 3200.0)
	if ddRes.Approved || ddRes.RuleCode != "MAX_DRAWDOWN_BREACH" {
		t.Fatalf("expected MAX_DRAWDOWN_BREACH, got %+v", ddRes)
	}

	// 4. Liquidity whitelist & 24h volume / spread checks
	rcWhitelist := rc
	rcWhitelist.AllowedSymbols = []string{"BTC/USDT", "ETH/USDT", "SOL/USDT", "BNB/USDT"}
	blockedAlt := PureCheck(acc, rcWhitelist, models.OrderRequest{
		Symbol:      "SHIB/USDT",
		Side:        "LONG",
		Leverage:    2.0,
		NotionalUSD: 1000.0,
	}, 0.00002)
	if blockedAlt.Approved || blockedAlt.RuleCode != "SYMBOL_NOT_WHITELISTED" {
		t.Fatalf("expected low-liquidity non-whitelisted symbol rejected, got %+v", blockedAlt)
	}

	liqOK, code, _ := CheckTickerLiquidity(acc, models.Ticker{
		Exchange:  "binance",
		Symbol:    "ILLIQ/USDT",
		LastPrice: 1.0,
		BidPrice:  0.995,
		AskPrice:  1.005, // 100 bps spread
		Volume24h: 200000,
		Source:    "live",
	})
	if liqOK || code != "LIQUIDITY_SPREAD_TOO_WIDE" {
		t.Fatalf("expected wide spread rejected, got ok=%v code=%s", liqOK, code)
	}

	// 5. Fee-losing micro Take-Profit / noise Stop-Loss are clamped to fee-safe minimums
	tightRes := PureCheck(acc, rc, models.OrderRequest{
		Symbol:      "AAPL/USDT",
		Side:        "SHORT",
		Leverage:    3.0,
		NotionalUSD: 2000.0,
		StopLoss:    351.60, // 0.028% (< 0.35% floor)
		TakeProfit:  351.35, // 0.042% (< 0.28% fee-safe floor)
	}, 351.50)
	if !tightRes.Approved {
		t.Fatalf("expected tightRes approved with clamped SL/TP, got %+v", tightRes)
	}
	if tightRes.TakeProfit > 351.50*(1.0-0.00279) {
		t.Fatalf("expected SHORT TakeProfit widened beyond 28bps fee floor, got %.4f", tightRes.TakeProfit)
	}
	if tightRes.StopLoss < 351.50*(1.0+0.00349) {
		t.Fatalf("expected SHORT StopLoss widened beyond 35bps noise floor, got %.4f", tightRes.StopLoss)
	}
}
