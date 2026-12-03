package exchange

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/prism-trade/backend/internal/models"
)

// DefaultStockSymbols represents Tier-1 US equity perpetuals / tokenized stocks actively traded on major CEXs.
var DefaultStockSymbols = []string{
	"NVDA/USDT",
	"TSLA/USDT",
	"AAPL/USDT",
	"MSFT/USDT",
	"COIN/USDT",
	"MSTR/USDT",
	"QQQ/USDT",
	"SPY/USDT",
}

var stockSymbolSet = map[string]bool{
	"NVDA": true,
	"TSLA": true,
	"AAPL": true,
	"MSFT": true,
	"COIN": true,
	"MSTR": true,
	"META": true,
	"AMZN": true,
	"QQQ":  true,
	"SPY":  true,
}

// EquityBaselinePrices provides realistic fallback anchors if all live venues temporarily fail.
var EquityBaselinePrices = map[string]float64{
	"NVDA/USDT": 152.80,
	"TSLA/USDT": 345.00,
	"AAPL/USDT": 236.00,
	"MSFT/USDT": 428.00,
	"COIN/USDT": 285.00,
	"MSTR/USDT": 365.00,
	"META/USDT": 595.00,
	"AMZN/USDT": 212.00,
	"QQQ/USDT":  518.00,
	"SPY/USDT":  604.00,
}

// AssetClassForSymbol returns "us_equity" for tokenized/perp US stocks on CEXs, otherwise "crypto".
func AssetClassForSymbol(symbol string) string {
	base, _ := splitSymbol(symbol)
	if stockSymbolSet[base] {
		return "us_equity"
	}
	return "crypto"
}

// IsUSEquitySymbol reports whether symbol is a CEX-listed US stock perpetual or xStock.
func IsUSEquitySymbol(symbol string) bool {
	return AssetClassForSymbol(symbol) == "us_equity"
}

// IsSpotVenueForSymbol reports whether (exchange, symbol) trades on a Spot market (0 funding rate, no native shorting).
func IsSpotVenueForSymbol(exchange, symbol string) bool {
	ex := strings.ToLower(strings.TrimSpace(exchange))
	if ex == "upbit" {
		return true
	}
	if ex == "bybit" && IsUSEquitySymbol(symbol) {
		return true
	}
	return false
}

// CanShortOnVenue reports whether the exchange supports native perpetual shorting for symbol.
func CanShortOnVenue(exchange, symbol string) bool {
	return !IsSpotVenueForSymbol(exchange, symbol)
}

// VenueSupportsSymbol reports whether symbol is actively listed/tracked on the given exchange.
func VenueSupportsSymbol(exchange, symbol string) bool {
	ex := strings.ToLower(strings.TrimSpace(exchange))
	if ex == "upbit" {
		base, _ := splitSymbol(symbol)
		return base == "BTC" || base == "ETH"
	}
	return true
}

// EquityBaseTicker extracts the US stock ticker (e.g. "NVDA/USDT" -> "NVDA").
func EquityBaseTicker(symbol string) string {
	base, _ := splitSymbol(symbol)
	return base
}

// AllTrackedSymbols returns the combined high-liquidity universe (Tier-1 Crypto + Tier-1 CEX US Equities).
func AllTrackedSymbols() []string {
	out := make([]string, 0, len(DefaultTrackedSymbols)+len(DefaultStockSymbols))
	out = append(out, DefaultTrackedSymbols...)
	out = append(out, DefaultStockSymbols...)
	return out
}

// FetchOrderBook fetches a live L2 order book (and funding/index metadata where supported) for any supported CEX.
func (m *Manager) FetchOrderBook(ctx context.Context, exchange, symbol string, limit int) (*models.OrderBookSnapshot, error) {
	if limit <= 0 || limit > 20 {
		limit = 5
	}
	ex := strings.ToLower(strings.TrimSpace(exchange))
	switch ex {
	case "binance":
		return fetchBinanceFuturesOrderBook(ctx, m.httpClient, symbol, limit)
	case "okx":
		return fetchOKXSwapOrderBook(ctx, m.httpClient, symbol, limit)
	case "bybit":
		return fetchBybitOrderBook(ctx, m.httpClient, symbol, limit)
	case "bitget":
		return fetchBitgetFuturesOrderBook(ctx, m.httpClient, symbol, limit)
	case "gate":
		return fetchGateFuturesOrderBook(ctx, m.httpClient, symbol, limit)
	case "upbit":
		if IsUSEquitySymbol(symbol) {
			return nil, fmt.Errorf("upbit does not list US equities")
		}
		return fetchUpbitOrderBook(ctx, m.httpClient, symbol)
	default:
		return nil, fmt.Errorf("unsupported exchange %s", exchange)
	}
}

// FetchEquityTicker fetches live 24h ticker for CEX-listed US equity perpetuals / xStocks.
func (m *Manager) FetchEquityTicker(ctx context.Context, exchange, symbol string) (*models.Ticker, error) {
	base, quote := splitSymbol(symbol)
	ex := strings.ToLower(exchange)
	switch ex {
	case "binance":
		pair := base + quote
		endpoint := fmt.Sprintf("https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=%s", url.QueryEscape(pair))
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return nil, err
		}
		resp, err := m.httpClient.Do(req)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("binance fapi ticker status %d", resp.StatusCode)
		}
		var p struct {
			LastPrice          string `json:"lastPrice"`
			PriceChangePercent string `json:"priceChangePercent"`
			HighPrice          string `json:"highPrice"`
			LowPrice           string `json:"lowPrice"`
			QuoteVolume        string `json:"quoteVolume"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&p); err != nil {
			return nil, err
		}
		last, _ := strconv.ParseFloat(p.LastPrice, 64)
		if last <= 0 {
			return nil, fmt.Errorf("invalid binance equity last price")
		}
		chg, _ := strconv.ParseFloat(p.PriceChangePercent, 64)
		hi, _ := strconv.ParseFloat(p.HighPrice, 64)
		lo, _ := strconv.ParseFloat(p.LowPrice, 64)
		vol, _ := strconv.ParseFloat(p.QuoteVolume, 64)
		return &models.Ticker{
			Exchange:   "binance",
			Symbol:     base + "/" + quote,
			AssetClass: "us_equity",
			LastPrice:  last,
			BidPrice:   roundPx(symbol, last*0.99995),
			AskPrice:   roundPx(symbol, last*1.00005),
			Change24h:  chg,
			High24h:    hi,
			Low24h:     lo,
			Volume24h:  vol,
			Source:     "live",
			UpdatedAt:  time.Now(),
		}, nil

	case "okx":
		instID := base + "-" + quote + "-SWAP"
		endpoint := fmt.Sprintf("https://www.okx.com/api/v5/market/ticker?instId=%s", url.QueryEscape(instID))
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return nil, err
		}
		resp, err := m.httpClient.Do(req)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("okx swap ticker status %d", resp.StatusCode)
		}
		var payload struct {
			Data []struct {
				Last    string `json:"last"`
				BidPx   string `json:"bidPx"`
				AskPx   string `json:"askPx"`
				Open24h string `json:"open24h"`
				High24h string `json:"high24h"`
				Low24h  string `json:"low24h"`
				VolCcy  string `json:"volCcy24h"`
			} `json:"data"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil || len(payload.Data) == 0 {
			return nil, fmt.Errorf("empty okx swap ticker")
		}
		d := payload.Data[0]
		last, _ := strconv.ParseFloat(d.Last, 64)
		if last <= 0 {
			return nil, fmt.Errorf("invalid okx equity last")
		}
		openPx, _ := strconv.ParseFloat(d.Open24h, 64)
		chg := 0.0
		if openPx > 0 {
			chg = ((last - openPx) / openPx) * 100.0
		}
		bid, _ := strconv.ParseFloat(d.BidPx, 64)
		ask, _ := strconv.ParseFloat(d.AskPx, 64)
		hi, _ := strconv.ParseFloat(d.High24h, 64)
		lo, _ := strconv.ParseFloat(d.Low24h, 64)
		volBase, _ := strconv.ParseFloat(d.VolCcy, 64)
		return &models.Ticker{
			Exchange:   "okx",
			Symbol:     base + "/" + quote,
			AssetClass: "us_equity",
			LastPrice:  last,
			BidPrice:   bid,
			AskPrice:   ask,
			Change24h:  chg,
			High24h:    hi,
			Low24h:     lo,
			Volume24h:  volBase * last,
			Source:     "live",
			UpdatedAt:  time.Now(),
		}, nil

	case "bitget":
		ad, ok := m.adapters["bitget"]
		if !ok {
			return nil, fmt.Errorf("bitget adapter missing")
		}
		tk, err := ad.FetchPublicTicker(ctx, symbol)
		if err != nil {
			return nil, err
		}
		tk.AssetClass = "us_equity"
		return tk, nil

	case "gate":
		contract := base + "_" + quote
		endpoint := fmt.Sprintf("https://api.gateio.ws/api/v4/futures/usdt/tickers?contract=%s", url.QueryEscape(contract))
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return nil, err
		}
		resp, err := m.httpClient.Do(req)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("gate futures ticker status %d", resp.StatusCode)
		}
		var data []struct {
			Last             string `json:"last"`
			HighestBid       string `json:"highest_bid"`
			LowestAsk        string `json:"lowest_ask"`
			ChangePercentage string `json:"change_percentage"`
			High24h          string `json:"high_24h"`
			Low24h           string `json:"low_24h"`
			Volume24hQuote   string `json:"volume_24h_quote"`
			FundingRateReal  string `json:"funding_rate"`
			FundingRate      string `json:"funding_rate_indicative"`
			IndexPrice       string `json:"index_price"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&data); err != nil || len(data) == 0 {
			return nil, fmt.Errorf("empty gate equity futures ticker")
		}
		d := data[0]
		last, _ := strconv.ParseFloat(d.Last, 64)
		if last <= 0 {
			return nil, fmt.Errorf("invalid gate equity last")
		}
		bid, _ := strconv.ParseFloat(d.HighestBid, 64)
		ask, _ := strconv.ParseFloat(d.LowestAsk, 64)
		chg, _ := strconv.ParseFloat(d.ChangePercentage, 64)
		hi, _ := strconv.ParseFloat(d.High24h, 64)
		lo, _ := strconv.ParseFloat(d.Low24h, 64)
		vol, _ := strconv.ParseFloat(d.Volume24hQuote, 64)
		frStr := d.FundingRateReal
		if frStr == "" {
			frStr = d.FundingRate
		}
		fr, _ := strconv.ParseFloat(frStr, 64)
		idxPx, _ := strconv.ParseFloat(d.IndexPrice, 64)
		return &models.Ticker{
			Exchange:    "gate",
			Symbol:      base + "/" + quote,
			AssetClass:  "us_equity",
			LastPrice:   last,
			BidPrice:    bid,
			AskPrice:    ask,
			Change24h:   chg,
			High24h:     hi,
			Low24h:      lo,
			Volume24h:   vol,
			FundingRate: fr,
			IndexPrice:  idxPx,
			Source:      "live",
			UpdatedAt:   time.Now(),
		}, nil

	case "bybit":
		// Bybit lists tokenized xStocks on Spot as <BASE>XUSDT (e.g. NVDAXUSDT, TSLAXUSDT, AAPLXUSDT, COINXUSDT)
		pair := base + "X" + quote
		endpoint := fmt.Sprintf("https://api.bybit.com/v5/market/tickers?category=spot&symbol=%s", url.QueryEscape(pair))
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return nil, err
		}
		resp, err := m.httpClient.Do(req)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("bybit xstock status %d", resp.StatusCode)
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
			return nil, fmt.Errorf("empty bybit xstock ticker")
		}
		d := payload.Result.List[0]
		last, _ := strconv.ParseFloat(d.LastPrice, 64)
		if last <= 0 {
			return nil, fmt.Errorf("invalid bybit xstock price")
		}
		bid, _ := strconv.ParseFloat(d.Bid1Price, 64)
		ask, _ := strconv.ParseFloat(d.Ask1Price, 64)
		chg, _ := strconv.ParseFloat(d.Price24hPcnt, 64)
		hi, _ := strconv.ParseFloat(d.HighPrice24h, 64)
		lo, _ := strconv.ParseFloat(d.LowPrice24h, 64)
		vol, _ := strconv.ParseFloat(d.Turnover24h, 64)
		return &models.Ticker{
			Exchange:   "bybit",
			Symbol:     base + "/" + quote,
			AssetClass: "us_equity",
			LastPrice:  last,
			BidPrice:   bid,
			AskPrice:   ask,
			Change24h:  chg * 100.0,
			High24h:    hi,
			Low24h:     lo,
			Volume24h:  vol,
			Source:     "live",
			UpdatedAt:  time.Now(),
		}, nil
	}
	return nil, fmt.Errorf("equity ticker not supported on %s", exchange)
}

func fetchBinanceFuturesOrderBook(ctx context.Context, client *http.Client, symbol string, limit int) (*models.OrderBookSnapshot, error) {
	base, quote := splitSymbol(symbol)
	pair := base + quote
	endpoint := fmt.Sprintf("https://fapi.binance.com/fapi/v1/depth?symbol=%s&limit=%d", url.QueryEscape(pair), limit)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("binance fapi depth status %d", resp.StatusCode)
	}
	var payload struct {
		Bids [][]string `json:"bids"`
		Asks [][]string `json:"asks"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, err
	}
	bids := parseStringLevels(payload.Bids)
	asks := parseStringLevels(payload.Asks)
	if len(bids) == 0 || len(asks) == 0 {
		return nil, fmt.Errorf("empty binance depth")
	}

	// Best-effort funding rate & index price from premiumIndex
	var fr, idxPx, markPx float64
	if premReq, pErr := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("https://fapi.binance.com/fapi/v1/premiumIndex?symbol=%s", url.QueryEscape(pair)), nil); pErr == nil {
		if premResp, dErr := client.Do(premReq); dErr == nil {
			defer premResp.Body.Close()
			if premResp.StatusCode == http.StatusOK {
				var prem struct {
					MarkPrice       string `json:"markPrice"`
					IndexPrice      string `json:"indexPrice"`
					LastFundingRate string `json:"lastFundingRate"`
				}
				if json.NewDecoder(premResp.Body).Decode(&prem) == nil {
					markPx, _ = strconv.ParseFloat(prem.MarkPrice, 64)
					idxPx, _ = strconv.ParseFloat(prem.IndexPrice, 64)
					fr, _ = strconv.ParseFloat(prem.LastFundingRate, 64)
				}
			}
		}
	}

	return &models.OrderBookSnapshot{
		Exchange:    "binance",
		Symbol:      base + "/" + quote,
		AssetClass:  AssetClassForSymbol(symbol),
		Bids:        bids,
		Asks:        asks,
		FundingRate: fr,
		IndexPrice:  idxPx,
		MarkPrice:   markPx,
		Source:      "live",
		UpdatedAt:   time.Now(),
	}, nil
}

func fetchOKXSwapOrderBook(ctx context.Context, client *http.Client, symbol string, limit int) (*models.OrderBookSnapshot, error) {
	base, quote := splitSymbol(symbol)
	instID := base + "-" + quote + "-SWAP"
	endpoint := fmt.Sprintf("https://www.okx.com/api/v5/market/books?instId=%s&sz=%d", url.QueryEscape(instID), limit)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("okx books status %d", resp.StatusCode)
	}
	var payload struct {
		Code string `json:"code"`
		Data []struct {
			Bids [][]string `json:"bids"`
			Asks [][]string `json:"asks"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil || payload.Code != "0" || len(payload.Data) == 0 {
		return nil, fmt.Errorf("empty okx books")
	}
	bids := parseStringLevels(payload.Data[0].Bids)
	asks := parseStringLevels(payload.Data[0].Asks)
	if len(bids) == 0 || len(asks) == 0 {
		return nil, fmt.Errorf("empty okx book levels")
	}

	var fr float64
	if frReq, frErr := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("https://www.okx.com/api/v5/public/funding-rate?instId=%s", url.QueryEscape(instID)), nil); frErr == nil {
		if frResp, dErr := client.Do(frReq); dErr == nil {
			defer frResp.Body.Close()
			if frResp.StatusCode == http.StatusOK {
				var frPayload struct {
					Code string `json:"code"`
					Data []struct {
						FundingRate string `json:"fundingRate"`
					} `json:"data"`
				}
				if json.NewDecoder(frResp.Body).Decode(&frPayload) == nil && frPayload.Code == "0" && len(frPayload.Data) > 0 {
					fr, _ = strconv.ParseFloat(frPayload.Data[0].FundingRate, 64)
				}
			}
		}
	}

	return &models.OrderBookSnapshot{
		Exchange:    "okx",
		Symbol:      base + "/" + quote,
		AssetClass:  AssetClassForSymbol(symbol),
		Bids:        bids,
		Asks:        asks,
		FundingRate: fr,
		Source:      "live",
		UpdatedAt:   time.Now(),
	}, nil
}

func fetchBybitOrderBook(ctx context.Context, client *http.Client, symbol string, limit int) (*models.OrderBookSnapshot, error) {
	base, quote := splitSymbol(symbol)
	cat := "linear"
	pair := base + quote
	if IsUSEquitySymbol(symbol) {
		cat = "spot"
		pair = base + "X" + quote
	}
	endpoint := fmt.Sprintf("https://api.bybit.com/v5/market/orderbook?category=%s&symbol=%s&limit=%d", cat, url.QueryEscape(pair), limit)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("bybit orderbook status %d", resp.StatusCode)
	}
	var payload struct {
		RetCode int `json:"retCode"`
		Result  struct {
			B [][]string `json:"b"`
			A [][]string `json:"a"`
		} `json:"result"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil || payload.RetCode != 0 {
		return nil, fmt.Errorf("empty bybit orderbook")
	}
	bids := parseStringLevels(payload.Result.B)
	asks := parseStringLevels(payload.Result.A)
	if len(bids) == 0 || len(asks) == 0 {
		return nil, fmt.Errorf("empty bybit levels")
	}

	var fr, idxPx, markPx float64
	if cat == "linear" {
		if tkReq, tErr := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("https://api.bybit.com/v5/market/tickers?category=linear&symbol=%s", url.QueryEscape(pair)), nil); tErr == nil {
			if tkResp, dErr := client.Do(tkReq); dErr == nil {
				defer tkResp.Body.Close()
				if tkResp.StatusCode == http.StatusOK {
					var tkPayload struct {
						RetCode int `json:"retCode"`
						Result  struct {
							List []struct {
								FundingRate string `json:"fundingRate"`
								IndexPrice  string `json:"indexPrice"`
								MarkPrice   string `json:"markPrice"`
							} `json:"list"`
						} `json:"result"`
					}
					if json.NewDecoder(tkResp.Body).Decode(&tkPayload) == nil && tkPayload.RetCode == 0 && len(tkPayload.Result.List) > 0 {
						fr, _ = strconv.ParseFloat(tkPayload.Result.List[0].FundingRate, 64)
						idxPx, _ = strconv.ParseFloat(tkPayload.Result.List[0].IndexPrice, 64)
						markPx, _ = strconv.ParseFloat(tkPayload.Result.List[0].MarkPrice, 64)
					}
				}
			}
		}
	}

	return &models.OrderBookSnapshot{
		Exchange:    "bybit",
		Symbol:      base + "/" + quote,
		AssetClass:  AssetClassForSymbol(symbol),
		Bids:        bids,
		Asks:        asks,
		FundingRate: fr,
		IndexPrice:  idxPx,
		MarkPrice:   markPx,
		Source:      "live",
		UpdatedAt:   time.Now(),
	}, nil
}

func fetchBitgetFuturesOrderBook(ctx context.Context, client *http.Client, symbol string, limit int) (*models.OrderBookSnapshot, error) {
	base, quote := splitSymbol(symbol)
	pair := base + quote
	endpoint := fmt.Sprintf("https://api.bitget.com/api/v2/mix/market/merge-depth?productType=USDT-FUTURES&symbol=%s&limit=%d", url.QueryEscape(pair), limit)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("bitget depth status %d", resp.StatusCode)
	}
	var payload struct {
		Code string `json:"code"`
		Data struct {
			Bids [][]any `json:"bids"`
			Asks [][]any `json:"asks"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil || payload.Code != "00000" {
		return nil, fmt.Errorf("empty bitget depth")
	}
	bids := parseAnyLevels(payload.Data.Bids)
	asks := parseAnyLevels(payload.Data.Asks)
	if len(bids) == 0 || len(asks) == 0 {
		return nil, fmt.Errorf("empty bitget depth levels")
	}

	var fr float64
	if frReq, frErr := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("https://api.bitget.com/api/v2/mix/market/current-fund-rate?symbol=%s&productType=USDT-FUTURES", url.QueryEscape(pair)), nil); frErr == nil {
		if frResp, dErr := client.Do(frReq); dErr == nil {
			defer frResp.Body.Close()
			if frResp.StatusCode == http.StatusOK {
				var frPayload struct {
					Code string `json:"code"`
					Data []struct {
						FundingRate string `json:"fundingRate"`
					} `json:"data"`
				}
				if json.NewDecoder(frResp.Body).Decode(&frPayload) == nil && frPayload.Code == "00000" && len(frPayload.Data) > 0 {
					fr, _ = strconv.ParseFloat(frPayload.Data[0].FundingRate, 64)
				}
			}
		}
	}

	return &models.OrderBookSnapshot{
		Exchange:    "bitget",
		Symbol:      base + "/" + quote,
		AssetClass:  AssetClassForSymbol(symbol),
		Bids:        bids,
		Asks:        asks,
		FundingRate: fr,
		Source:      "live",
		UpdatedAt:   time.Now(),
	}, nil
}

func fetchGateFuturesOrderBook(ctx context.Context, client *http.Client, symbol string, limit int) (*models.OrderBookSnapshot, error) {
	base, quote := splitSymbol(symbol)
	contract := base + "_" + quote
	endpoint := fmt.Sprintf("https://api.gateio.ws/api/v4/futures/usdt/order_book?contract=%s&limit=%d", url.QueryEscape(contract), limit)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("gate futures depth status %d", resp.StatusCode)
	}
	var payload struct {
		Bids []struct {
			P string  `json:"p"`
			S float64 `json:"s"`
		} `json:"bids"`
		Asks []struct {
			P string  `json:"p"`
			S float64 `json:"s"`
		} `json:"asks"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, err
	}
	bids := make([]models.OrderBookLevel, 0, len(payload.Bids))
	for _, b := range payload.Bids {
		px, _ := strconv.ParseFloat(b.P, 64)
		if px > 0 && b.S > 0 {
			bids = append(bids, models.OrderBookLevel{Price: px, Quantity: b.S})
		}
	}
	asks := make([]models.OrderBookLevel, 0, len(payload.Asks))
	for _, a := range payload.Asks {
		px, _ := strconv.ParseFloat(a.P, 64)
		if px > 0 && a.S > 0 {
			asks = append(asks, models.OrderBookLevel{Price: px, Quantity: a.S})
		}
	}
	if len(bids) == 0 || len(asks) == 0 {
		return nil, fmt.Errorf("empty gate depth levels")
	}

	var fr, idxPx, markPx float64
	if tkReq, tErr := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("https://api.gateio.ws/api/v4/futures/usdt/tickers?contract=%s", url.QueryEscape(contract)), nil); tErr == nil {
		if tkResp, dErr := client.Do(tkReq); dErr == nil {
			defer tkResp.Body.Close()
			if tkResp.StatusCode == http.StatusOK {
				var tkData []struct {
					FundingRate     string `json:"funding_rate"`
					FundingRateInd  string `json:"funding_rate_indicative"`
					IndexPrice      string `json:"index_price"`
					MarkPrice       string `json:"mark_price"`
				}
				if json.NewDecoder(tkResp.Body).Decode(&tkData) == nil && len(tkData) > 0 {
					frStr := tkData[0].FundingRate
					if frStr == "" {
						frStr = tkData[0].FundingRateInd
					}
					fr, _ = strconv.ParseFloat(frStr, 64)
					idxPx, _ = strconv.ParseFloat(tkData[0].IndexPrice, 64)
					markPx, _ = strconv.ParseFloat(tkData[0].MarkPrice, 64)
				}
			}
		}
	}

	return &models.OrderBookSnapshot{
		Exchange:    "gate",
		Symbol:      base + "/" + quote,
		AssetClass:  AssetClassForSymbol(symbol),
		Bids:        bids,
		Asks:        asks,
		FundingRate: fr,
		IndexPrice:  idxPx,
		MarkPrice:   markPx,
		Source:      "live",
		UpdatedAt:   time.Now(),
	}, nil
}

func fetchUpbitOrderBook(ctx context.Context, client *http.Client, symbol string) (*models.OrderBookSnapshot, error) {
	base, quote := splitSymbol(symbol)
	market := quote + "-" + base
	endpoint := fmt.Sprintf("https://api.upbit.com/v1/orderbook?markets=%s", url.QueryEscape(market))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("upbit orderbook status %d", resp.StatusCode)
	}
	var payload []struct {
		Units []struct {
			AskPrice float64 `json:"ask_price"`
			BidPrice float64 `json:"bid_price"`
			AskSize  float64 `json:"ask_size"`
			BidSize  float64 `json:"bid_size"`
		} `json:"orderbook_units"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil || len(payload) == 0 {
		return nil, fmt.Errorf("empty upbit orderbook")
	}
	bids := make([]models.OrderBookLevel, 0, 5)
	asks := make([]models.OrderBookLevel, 0, 5)
	for i, u := range payload[0].Units {
		if i >= 5 {
			break
		}
		if u.BidPrice > 0 && u.BidSize > 0 {
			bids = append(bids, models.OrderBookLevel{Price: u.BidPrice, Quantity: u.BidSize})
		}
		if u.AskPrice > 0 && u.AskSize > 0 {
			asks = append(asks, models.OrderBookLevel{Price: u.AskPrice, Quantity: u.AskSize})
		}
	}
	if len(bids) == 0 || len(asks) == 0 {
		return nil, fmt.Errorf("empty upbit levels")
	}
	return &models.OrderBookSnapshot{
		Exchange:   "upbit",
		Symbol:     base + "/" + quote,
		AssetClass: "crypto",
		Bids:       bids,
		Asks:       asks,
		Source:     "live",
		UpdatedAt:  time.Now(),
	}, nil
}

func parseStringLevels(raw [][]string) []models.OrderBookLevel {
	out := make([]models.OrderBookLevel, 0, len(raw))
	for _, lv := range raw {
		if len(lv) < 2 {
			continue
		}
		px, _ := strconv.ParseFloat(lv[0], 64)
		qty, _ := strconv.ParseFloat(lv[1], 64)
		if px > 0 && qty > 0 {
			out = append(out, models.OrderBookLevel{Price: px, Quantity: qty})
		}
	}
	return out
}

func parseAnyLevels(raw [][]any) []models.OrderBookLevel {
	out := make([]models.OrderBookLevel, 0, len(raw))
	for _, lv := range raw {
		if len(lv) < 2 {
			continue
		}
		px := anyToFloat(lv[0])
		qty := anyToFloat(lv[1])
		if px > 0 && qty > 0 {
			out = append(out, models.OrderBookLevel{Price: px, Quantity: qty})
		}
	}
	return out
}

func anyToFloat(v any) float64 {
	switch t := v.(type) {
	case float64:
		return t
	case string:
		f, _ := strconv.ParseFloat(t, 64)
		return f
	case int:
		return float64(t)
	case int64:
		return float64(t)
	}
	return 0
}
