package microstructure

import (
	"testing"

	"github.com/prism-trade/backend/internal/models"
)

func TestStoikovMicroPriceAndContOFI(t *testing.T) {
	eng := NewEngine()

	// Snapshot 1: balanced book around 100.00
	s1 := eng.EnrichOrderBook(models.OrderBookSnapshot{
		Exchange: "binance",
		Symbol:   "NVDA/USDT",
		Bids: []models.OrderBookLevel{
			{Price: 100.00, Quantity: 10},
			{Price: 99.99, Quantity: 20},
		},
		Asks: []models.OrderBookLevel{
			{Price: 100.02, Quantity: 10},
			{Price: 100.03, Quantity: 20},
		},
	})
	if s1.MidPrice != 100.01 || s1.MicroPrice != 100.01 {
		t.Fatalf("expected balanced mid=micro=100.01, got mid=%.4f micro=%.4f", s1.MidPrice, s1.MicroPrice)
	}

	// Snapshot 2: heavy bid surge + best bid steps up to 100.01, ask shrinks -> positive OFI & micro-price skewed toward ask
	s2 := eng.EnrichOrderBook(models.OrderBookSnapshot{
		Exchange: "binance",
		Symbol:   "NVDA/USDT",
		Bids: []models.OrderBookLevel{
			{Price: 100.01, Quantity: 90},
			{Price: 100.00, Quantity: 40},
		},
		Asks: []models.OrderBookLevel{
			{Price: 100.02, Quantity: 10},
			{Price: 100.03, Quantity: 15},
		},
	})
	if s2.MicroPrice <= s2.MidPrice {
		t.Fatalf("expected micro-price > mid-price under heavy bid imbalance, got micro=%.4f mid=%.4f", s2.MicroPrice, s2.MidPrice)
	}
	if s2.OFI <= 0 {
		t.Fatalf("expected positive Cont-Kukanov-Stoikov OFI on bid step-up, got %.4f", s2.OFI)
	}
	if s2.AlphaBps <= 0 {
		t.Fatalf("expected positive alpha_bps, got %.2f", s2.AlphaBps)
	}
}

func TestAvellanedaStoikovOptimalQuoteInventoryAndAlphaSkew(t *testing.T) {
	// Heavy long inventory -> reservation price must shift below fair price to offload inventory
	qLong := ComputeOptimalQuote(QuoteParams{
		FairPrice:         150.0,
		VolatilityBps:     12.0,
		InventoryUSD:      6000.0,
		MaxInventoryUSD:   8000.0,
		AlphaSkewBps:      0.0,
		RiskAversionGamma: 0.2,
		OrderBookKappa:    1.5,
		SessionMultiplier: 1.0,
		Mode:              "RTH_ANCHORED",
	})
	if qLong.ReservationPrice >= 150.0 {
		t.Fatalf("expected reservation price < fair price when heavily long, got %.4f", qLong.ReservationPrice)
	}
	if qLong.BidPrice >= qLong.AskPrice {
		t.Fatalf("expected bid < ask, got bid=%.4f ask=%.4f", qLong.BidPrice, qLong.AskPrice)
	}

	// Weekend multiplier widens half-spread substantially vs RTH
	qWeekend := ComputeOptimalQuote(QuoteParams{
		FairPrice:         150.0,
		VolatilityBps:     12.0,
		InventoryUSD:      0.0,
		MaxInventoryUSD:   8000.0,
		AlphaSkewBps:      0.0,
		RiskAversionGamma: 0.2,
		OrderBookKappa:    1.5,
		SessionMultiplier: 3.0,
		Mode:              "WEEKEND_INVENTORY_ONLY",
	})
	if qWeekend.HalfSpreadBps <= qLong.HalfSpreadBps {
		t.Fatalf("expected weekend half-spread > RTH half-spread, got weekend=%.2f rth=%.2f", qWeekend.HalfSpreadBps, qLong.HalfSpreadBps)
	}
}
