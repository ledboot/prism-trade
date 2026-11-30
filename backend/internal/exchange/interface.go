package exchange

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/prism-trade/backend/internal/models"
)

type ExecutionResult struct {
	ExchangeOrderID string
	FillPrice       float64
	FilledQty       float64
	Fee             float64
	FeeAsset        string
	SlippageBps     float64
	Mode            string
}

type VerificationResult struct {
	Reachable       bool   `json:"reachable"`
	Authenticated   bool   `json:"authenticated"`
	SimulatedKey    bool   `json:"simulated_key"`
	LatencyMs       int64  `json:"latency_ms"`
	SignatureScheme string `json:"signature_scheme"`
	Message         string `json:"message"`
}

type Adapter interface {
	Name() string
	DisplayName() string
	SupportsPassphrase() bool
	FetchPublicTicker(ctx context.Context, symbol string) (*models.Ticker, error)
	VerifyCredentials(ctx context.Context, creds models.DecryptedCredentials) (*VerificationResult, error)
	PlaceLiveOrder(ctx context.Context, creds models.DecryptedCredentials, marketType, symbol, side string, qty float64) (*ExecutionResult, error)
}

func newHTTPClient() *http.Client {
	return &http.Client{
		Timeout: 4500 * time.Millisecond,
	}
}

func splitSymbol(symbol string) (base, quote string) {
	clean := strings.ToUpper(strings.TrimSpace(symbol))
	parts := strings.Split(clean, "/")
	if len(parts) == 2 {
		return parts[0], parts[1]
	}
	parts = strings.Split(clean, "-")
	if len(parts) == 2 {
		return parts[0], parts[1]
	}
	if strings.HasSuffix(clean, "USDT") {
		return strings.TrimSuffix(clean, "USDT"), "USDT"
	}
	return clean, "USDT"
}

func isDemoPlaceholderKey(apiKey string) bool {
	lower := strings.ToLower(apiKey)
	return strings.Contains(lower, "_demo_") || strings.Contains(lower, "_sim_") ||
		strings.HasPrefix(lower, "upbit_ak_") || strings.HasPrefix(lower, "gate_v4_") ||
		strings.HasPrefix(lower, "bybit_v5_") || strings.HasPrefix(lower, "bg_v2_")
}
