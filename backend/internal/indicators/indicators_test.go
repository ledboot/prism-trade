package indicators

import (
	"testing"
	"time"

	"github.com/prism-trade/backend/internal/models"
)

func TestComputeTrendingUp(t *testing.T) {
	klines := make([]models.Kline, 60)
	base := 90000.0
	now := time.Now()
	for i := 0; i < 60; i++ {
		c := base + float64(i)*120.0
		klines[i] = models.Kline{
			OpenTime:  now.Add(time.Duration(i-60) * time.Minute),
			Open:      c - 50,
			High:      c + 80,
			Low:       c - 90,
			Close:     c,
			Volume:    100 + float64(i)*3,
			CloseTime: now.Add(time.Duration(i-59) * time.Minute),
		}
	}
	snap := Compute(klines)
	if snap.RSI14 <= 60 {
		t.Fatalf("expected strong RSI > 60 in steady uptrend, got %.2f", snap.RSI14)
	}
	if snap.EMA9 <= snap.EMA21 || snap.EMA21 <= snap.EMA50 {
		t.Fatalf("expected bullish EMA alignment, got EMA9=%.2f EMA21=%.2f EMA50=%.2f", snap.EMA9, snap.EMA21, snap.EMA50)
	}
	if snap.MarketRegime != "trending_up" {
		t.Fatalf("expected trending_up regime, got %s", snap.MarketRegime)
	}
}
