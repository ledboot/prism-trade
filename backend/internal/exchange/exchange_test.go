package exchange

import (
	"context"
	"testing"

	"github.com/prism-trade/backend/internal/models"
)

func TestAllSixExchangesRegisteredAndSigning(t *testing.T) {
	mgr := NewManager()

	expected := []string{"binance", "okx", "upbit", "gate", "bybit", "bitget"}
	for _, ex := range expected {
		ad, ok := mgr.GetAdapter(ex)
		if !ok {
			t.Fatalf("missing adapter for %s", ex)
		}
		res, err := ad.VerifyCredentials(context.Background(), models.DecryptedCredentials{
			Exchange:   ex,
			APIKey:     ex + "_demo_1234567890",
			SecretKey:  "secret_key_for_unit_test_123456",
			Passphrase: "demo_passphrase",
			IsTestnet:  true,
		})
		if err != nil {
			t.Fatalf("verify %s failed: %v", ex, err)
		}
		if !res.Authenticated {
			t.Fatalf("expected demo verification authenticated for %s, got %+v", ex, res)
		}

		klines := mgr.GetKlines(ex, "BTC/USDT")
		if len(klines) < 50 {
			t.Fatalf("expected >=50 klines for %s BTC/USDT, got %d", ex, len(klines))
		}
	}
}
