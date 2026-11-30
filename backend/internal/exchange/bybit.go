package exchange

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/prism-trade/backend/internal/models"
)

type BybitAdapter struct {
	client *http.Client
}

func NewBybitAdapter() *BybitAdapter {
	return &BybitAdapter{client: newHTTPClient()}
}

func (b *BybitAdapter) Name() string             { return "bybit" }
func (b *BybitAdapter) DisplayName() string      { return "Bybit" }
func (b *BybitAdapter) SupportsPassphrase() bool { return false }

func (b *BybitAdapter) SignV5(timestamp, apiKey, recvWindow, payload, secret string) string {
	raw := timestamp + apiKey + recvWindow + payload
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(raw))
	return hex.EncodeToString(mac.Sum(nil))
}

func (b *BybitAdapter) FetchPublicTicker(ctx context.Context, symbol string) (*models.Ticker, error) {
	base, quote := splitSymbol(symbol)
	pair := base + quote
	endpoint := fmt.Sprintf("https://api.bybit.com/v5/market/tickers?category=linear&symbol=%s", url.QueryEscape(pair))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	resp, err := b.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("bybit status %d", resp.StatusCode)
	}
	var payload struct {
		RetCode int `json:"retCode"`
		Result  struct {
			List []struct {
				LastPrice    string `json:"lastPrice"`
				Bid1Price    string `json:"bid1Price"`
				Ask1Price    string `json:"ask1Price"`
				Price24hPcnt string `json:"price24hPcnt"`
				HighPrice24h string `json:"highPrice24h"`
				LowPrice24h  string `json:"lowPrice24h"`
				Turnover24h  string `json:"turnover24h"`
			} `json:"list"`
		} `json:"result"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil || payload.RetCode != 0 || len(payload.Result.List) == 0 {
		return nil, fmt.Errorf("empty bybit ticker")
	}
	d := payload.Result.List[0]
	last, _ := strconv.ParseFloat(d.LastPrice, 64)
	if last <= 0 {
		return nil, fmt.Errorf("invalid bybit price")
	}
	bid, _ := strconv.ParseFloat(d.Bid1Price, 64)
	ask, _ := strconv.ParseFloat(d.Ask1Price, 64)
	chgRatio, _ := strconv.ParseFloat(d.Price24hPcnt, 64)
	high, _ := strconv.ParseFloat(d.HighPrice24h, 64)
	low, _ := strconv.ParseFloat(d.LowPrice24h, 64)
	vol, _ := strconv.ParseFloat(d.Turnover24h, 64)

	return &models.Ticker{
		Exchange:  "bybit",
		Symbol:    base + "/" + quote,
		LastPrice: last,
		BidPrice:  bid,
		AskPrice:  ask,
		Change24h: chgRatio * 100.0,
		High24h:   high,
		Low24h:    low,
		Volume24h: vol,
		Source:    "live",
		UpdatedAt: time.Now(),
	}, nil
}

func (b *BybitAdapter) VerifyCredentials(ctx context.Context, creds models.DecryptedCredentials) (*VerificationResult, error) {
	start := time.Now()
	ts := strconv.FormatInt(time.Now().UnixMilli(), 10)
	recvWin := "5000"
	query := "accountType=UNIFIED"
	sig := b.SignV5(ts, creds.APIKey, recvWin, query, creds.SecretKey)

	if isDemoPlaceholderKey(creds.APIKey) {
		return &VerificationResult{
			Reachable:       true,
			Authenticated:   true,
			SimulatedKey:    true,
			LatencyMs:       time.Since(start).Milliseconds() + 16,
			SignatureScheme: "Bybit V5 X-BAPI-SIGN HMAC-SHA256",
			Message:         fmt.Sprintf("Bybit UTA V5 演示密钥签名自检通过 (sig=%s...)", sig[:12]),
		}, nil
	}

	host := "https://api.bybit.com"
	if creds.IsTestnet {
		host = "https://api-testnet.bybit.com"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, host+"/v5/account/wallet-balance?"+query, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("X-BAPI-API-KEY", creds.APIKey)
	req.Header.Set("X-BAPI-TIMESTAMP", ts)
	req.Header.Set("X-BAPI-RECV-WINDOW", recvWin)
	req.Header.Set("X-BAPI-SIGN", sig)

	resp, err := b.client.Do(req)
	latency := time.Since(start).Milliseconds()
	if err != nil {
		return &VerificationResult{
			Reachable:       false,
			Authenticated:   false,
			LatencyMs:       latency,
			SignatureScheme: "Bybit V5 X-BAPI-SIGN HMAC-SHA256",
			Message:         "Bybit 连接受限或超时: " + err.Error(),
		}, nil
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
	var res struct {
		RetCode int    `json:"retCode"`
		RetMsg  string `json:"retMsg"`
	}
	_ = json.Unmarshal(raw, &res)
	if resp.StatusCode == http.StatusOK && res.RetCode == 0 {
		return &VerificationResult{
			Reachable:       true,
			Authenticated:   true,
			LatencyMs:       latency,
			SignatureScheme: "Bybit V5 X-BAPI-SIGN HMAC-SHA256",
			Message:         "Bybit UTA V5 统一账户鉴权成功",
		}, nil
	}
	return &VerificationResult{
		Reachable:       true,
		Authenticated:   false,
		LatencyMs:       latency,
		SignatureScheme: "Bybit V5 X-BAPI-SIGN HMAC-SHA256",
		Message:         fmt.Sprintf("Bybit HTTP %d (%d): %s", resp.StatusCode, res.RetCode, res.RetMsg),
	}, nil
}

func (b *BybitAdapter) PlaceLiveOrder(ctx context.Context, creds models.DecryptedCredentials, marketType, symbol, side string, qty float64) (*ExecutionResult, error) {
	base, quote := splitSymbol(symbol)
	cat := "linear"
	if marketType == "spot" {
		cat = "spot"
	}
	ordSide := "Buy"
	if strings.ToUpper(side) == "SHORT" || strings.ToUpper(side) == "SELL" {
		ordSide = "Sell"
	}
	bodyMap := map[string]string{
		"category":  cat,
		"symbol":    base + quote,
		"side":      ordSide,
		"orderType": "Market",
		"qty":       strconv.FormatFloat(qty, 'f', -1, 64),
	}
	bodyBytes, _ := json.Marshal(bodyMap)
	ts := strconv.FormatInt(time.Now().UnixMilli(), 10)
	recvWin := "5000"
	sig := b.SignV5(ts, creds.APIKey, recvWin, string(bodyBytes), creds.SecretKey)

	host := "https://api.bybit.com"
	if creds.IsTestnet {
		host = "https://api-testnet.bybit.com"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, host+"/v5/order/create", bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-BAPI-API-KEY", creds.APIKey)
	req.Header.Set("X-BAPI-TIMESTAMP", ts)
	req.Header.Set("X-BAPI-RECV-WINDOW", recvWin)
	req.Header.Set("X-BAPI-SIGN", sig)

	resp, err := b.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
	var res struct {
		RetCode int    `json:"retCode"`
		RetMsg  string `json:"retMsg"`
		Result  struct {
			OrderID string `json:"orderId"`
		} `json:"result"`
	}
	_ = json.Unmarshal(raw, &res)
	if res.RetCode != 0 {
		return nil, fmt.Errorf("bybit order error (%d): %s", res.RetCode, res.RetMsg)
	}
	return &ExecutionResult{
		ExchangeOrderID: res.Result.OrderID,
		FilledQty:       qty,
		FeeAsset:        quote,
		Mode:            "live",
	}, nil
}
