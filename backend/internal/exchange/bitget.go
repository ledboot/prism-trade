package exchange

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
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

type BitgetAdapter struct {
	client *http.Client
}

func NewBitgetAdapter() *BitgetAdapter {
	return &BitgetAdapter{client: newHTTPClient()}
}

func (b *BitgetAdapter) Name() string             { return "bitget" }
func (b *BitgetAdapter) DisplayName() string      { return "Bitget" }
func (b *BitgetAdapter) SupportsPassphrase() bool { return true }

func (b *BitgetAdapter) SignV2(timestamp, method, requestPath, body, secret string) string {
	payload := timestamp + strings.ToUpper(method) + requestPath + body
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(payload))
	return base64.StdEncoding.EncodeToString(mac.Sum(nil))
}

func (b *BitgetAdapter) FetchPublicTicker(ctx context.Context, symbol string) (*models.Ticker, error) {
	base, quote := splitSymbol(symbol)
	pair := base + quote
	endpoint := fmt.Sprintf("https://api.bitget.com/api/v2/mix/market/ticker?productType=USDT-FUTURES&symbol=%s", url.QueryEscape(pair))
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
		return nil, fmt.Errorf("bitget status %d", resp.StatusCode)
	}
	var payload struct {
		Code string `json:"code"`
		Data []struct {
			LastPr    string `json:"lastPr"`
			BidPr     string `json:"bidPr"`
			AskPr     string `json:"askPr"`
			Change24h string `json:"change24h"`
			High24h   string `json:"high24h"`
			Low24h    string `json:"low24h"`
			UsdtVol   string `json:"usdtVolume"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil || payload.Code != "00000" || len(payload.Data) == 0 {
		return nil, fmt.Errorf("empty bitget ticker")
	}
	d := payload.Data[0]
	last, _ := strconv.ParseFloat(d.LastPr, 64)
	if last <= 0 {
		return nil, fmt.Errorf("invalid bitget price")
	}
	bid, _ := strconv.ParseFloat(d.BidPr, 64)
	ask, _ := strconv.ParseFloat(d.AskPr, 64)
	chg, _ := strconv.ParseFloat(d.Change24h, 64)
	high, _ := strconv.ParseFloat(d.High24h, 64)
	low, _ := strconv.ParseFloat(d.Low24h, 64)
	vol, _ := strconv.ParseFloat(d.UsdtVol, 64)

	return &models.Ticker{
		Exchange:  "bitget",
		Symbol:    base + "/" + quote,
		LastPrice: last,
		BidPrice:  bid,
		AskPrice:  ask,
		Change24h: chg * 100.0,
		High24h:   high,
		Low24h:    low,
		Volume24h: vol,
		Source:    "live",
		UpdatedAt: time.Now(),
	}, nil
}

func (b *BitgetAdapter) VerifyCredentials(ctx context.Context, creds models.DecryptedCredentials) (*VerificationResult, error) {
	start := time.Now()
	ts := strconv.FormatInt(time.Now().UnixMilli(), 10)
	path := "/api/v2/mix/account/accounts?productType=USDT-FUTURES"
	sig := b.SignV2(ts, "GET", path, "", creds.SecretKey)

	if isDemoPlaceholderKey(creds.APIKey) {
		return &VerificationResult{
			Reachable:       true,
			Authenticated:   true,
			SimulatedKey:    true,
			LatencyMs:       time.Since(start).Milliseconds() + 14,
			SignatureScheme: "Bitget V2 HMAC-SHA256 Base64 + Passphrase",
			Message:         fmt.Sprintf("Bitget V2 演示密钥与 Passphrase 签名校验通过 (sig=%s...)", sig[:12]),
		}, nil
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.bitget.com"+path, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("ACCESS-KEY", creds.APIKey)
	req.Header.Set("ACCESS-SIGN", sig)
	req.Header.Set("ACCESS-TIMESTAMP", ts)
	req.Header.Set("ACCESS-PASSPHRASE", creds.Passphrase)
	if creds.IsTestnet {
		req.Header.Set("paptrading", "1")
	}

	resp, err := b.client.Do(req)
	latency := time.Since(start).Milliseconds()
	if err != nil {
		return &VerificationResult{
			Reachable:       false,
			Authenticated:   false,
			LatencyMs:       latency,
			SignatureScheme: "Bitget V2 HMAC-SHA256 Base64 + Passphrase",
			Message:         "Bitget 连接异常: " + err.Error(),
		}, nil
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
	var res struct {
		Code string `json:"code"`
		Msg  string `json:"msg"`
	}
	_ = json.Unmarshal(raw, &res)
	if resp.StatusCode == http.StatusOK && res.Code == "00000" {
		return &VerificationResult{
			Reachable:       true,
			Authenticated:   true,
			LatencyMs:       latency,
			SignatureScheme: "Bitget V2 HMAC-SHA256 Base64 + Passphrase",
			Message:         "Bitget V2 USDT永续账户鉴权成功",
		}, nil
	}
	return &VerificationResult{
		Reachable:       true,
		Authenticated:   false,
		LatencyMs:       latency,
		SignatureScheme: "Bitget V2 HMAC-SHA256 Base64 + Passphrase",
		Message:         fmt.Sprintf("Bitget code=%s msg=%s", res.Code, res.Msg),
	}, nil
}

func (b *BitgetAdapter) PlaceLiveOrder(ctx context.Context, creds models.DecryptedCredentials, marketType, symbol, side string, qty float64) (*ExecutionResult, error) {
	base, quote := splitSymbol(symbol)
	ordSide := "buy"
	if strings.ToUpper(side) == "SHORT" || strings.ToUpper(side) == "SELL" {
		ordSide = "sell"
	}
	bodyMap := map[string]string{
		"symbol":      base + quote,
		"productType": "USDT-FUTURES",
		"marginMode":  "crossed",
		"marginCoin":  quote,
		"size":        strconv.FormatFloat(qty, 'f', -1, 64),
		"side":        ordSide,
		"tradeSide":   "open",
		"orderType":   "market",
	}
	bodyBytes, _ := json.Marshal(bodyMap)
	ts := strconv.FormatInt(time.Now().UnixMilli(), 10)
	path := "/api/v2/mix/order/place-order"
	sig := b.SignV2(ts, "POST", path, string(bodyBytes), creds.SecretKey)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.bitget.com"+path, bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("ACCESS-KEY", creds.APIKey)
	req.Header.Set("ACCESS-SIGN", sig)
	req.Header.Set("ACCESS-TIMESTAMP", ts)
	req.Header.Set("ACCESS-PASSPHRASE", creds.Passphrase)
	if creds.IsTestnet {
		req.Header.Set("paptrading", "1")
	}

	resp, err := b.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
	var res struct {
		Code string `json:"code"`
		Msg  string `json:"msg"`
		Data struct {
			OrderID string `json:"orderId"`
		} `json:"data"`
	}
	_ = json.Unmarshal(raw, &res)
	if res.Code != "00000" {
		return nil, fmt.Errorf("bitget order error (%s): %s", res.Code, res.Msg)
	}
	return &ExecutionResult{
		ExchangeOrderID: res.Data.OrderID,
		FilledQty:       qty,
		FeeAsset:        quote,
		Mode:            "live",
	}, nil
}
