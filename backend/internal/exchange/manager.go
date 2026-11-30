package exchange

import (
	"context"
	"fmt"
	"math"
	"math/rand"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/prism-trade/backend/internal/models"
)

var DefaultTrackedSymbols = []string{
	"BTC/USDT",
	"ETH/USDT",
	"SOL/USDT",
	"BNB/USDT",
	"XRP/USDT",
	"DOGE/USDT",
}

var baselinePrices = map[string]float64{
	"BTC/USDT":  58920.0,
	"ETH/USDT":  1636.0,
	"SOL/USDT":  70.95,
	"BNB/USDT":  595.0,
	"XRP/USDT":  1.38,
	"DOGE/USDT": 0.142,
}

var exchangeBasisBps = map[string]float64{
	"binance": 0.0,
	"okx":     1.5,
	"upbit":   8.5, // slight kimchi/spot premium
	"gate":    -1.2,
	"bybit":   0.8,
	"bitget":  -0.6,
}

type Manager struct {
	mu       sync.RWMutex
	adapters map[string]Adapter
	tickers  map[string]models.Ticker // key: exchange:symbol
	klines   map[string][]models.Kline
	rng      *rand.Rand
}

func NewManager() *Manager {
	m := &Manager{
		adapters: map[string]Adapter{
			"binance": NewBinanceAdapter(),
			"okx":     NewOKXAdapter(),
			"upbit":   NewUpbitAdapter(),
			"gate":    NewGateAdapter(),
			"bybit":   NewBybitAdapter(),
			"bitget":  NewBitgetAdapter(),
		},
		tickers: make(map[string]models.Ticker),
		klines:  make(map[string][]models.Kline),
		rng:     rand.New(rand.NewSource(time.Now().UnixNano())),
	}
	m.bootstrapInitialSeries()
	return m
}

func keyFor(exchange, symbol string) string {
	b, q := splitSymbol(symbol)
	return strings.ToLower(exchange) + ":" + b + "/" + q
}

func normalizeSymbol(symbol string) string {
	b, q := splitSymbol(symbol)
	return b + "/" + q
}

func (m *Manager) bootstrapInitialSeries() {
	now := time.Now()
	for _, ex := range models.SupportedExchanges {
		basis := exchangeBasisBps[ex] / 10000.0
		for _, sym := range DefaultTrackedSymbols {
			basePx := baselinePrices[sym] * (1.0 + basis)
			series := make([]models.Kline, 80)
			px := basePx * 0.982
			for i := 0; i < 80; i++ {
				drift := 0.00035 + math.Sin(float64(i)*0.22)*0.0022 + (m.rng.Float64()-0.48)*0.0035
				open := px
				closePx := math.Max(open*(1.0+drift), 0.0001)
				high := math.Max(open, closePx) * (1.0 + m.rng.Float64()*0.0028)
				low := math.Min(open, closePx) * (1.0 - m.rng.Float64()*0.0028)
				vol := (1200 + m.rng.Float64()*1800) * (1.0 + math.Abs(drift)*120)
				openTime := now.Add(-time.Duration(80-i) * 15 * time.Minute)
				series[i] = models.Kline{
					OpenTime:  openTime,
					Open:      roundPx(sym, open),
					High:      roundPx(sym, high),
					Low:       roundPx(sym, low),
					Close:     roundPx(sym, closePx),
					Volume:    math.Round(vol*100) / 100,
					CloseTime: openTime.Add(15 * time.Minute),
				}
				px = closePx
			}
			k := keyFor(ex, sym)
			m.klines[k] = series
			last := series[len(series)-1].Close
			chg := ((last - series[0].Open) / series[0].Open) * 100.0
			m.tickers[k] = models.Ticker{
				Exchange:  ex,
				Symbol:    sym,
				LastPrice: last,
				BidPrice:  roundPx(sym, last*0.99985),
				AskPrice:  roundPx(sym, last*1.00015),
				Change24h: math.Round(chg*100) / 100,
				High24h:   roundPx(sym, last*1.024),
				Low24h:    roundPx(sym, last*0.974),
				Volume24h: math.Round((basePx*42000)*100) / 100,
				Source:    "simulated",
				UpdatedAt: now,
			}
		}
	}
}

func (m *Manager) GetAdapter(exchange string) (Adapter, bool) {
	ad, ok := m.adapters[strings.ToLower(exchange)]
	return ad, ok
}

func (m *Manager) RefreshMarketData(ctx context.Context) {
	// Poll primary reference tickers concurrently across exchanges with short timeout
	type fetchJob struct {
		ex  string
		sym string
	}
	jobs := []fetchJob{
		{"binance", "BTC/USDT"}, {"binance", "ETH/USDT"}, {"binance", "SOL/USDT"}, {"binance", "BNB/USDT"}, {"binance", "XRP/USDT"}, {"binance", "DOGE/USDT"},
		{"okx", "BTC/USDT"}, {"okx", "ETH/USDT"}, {"okx", "SOL/USDT"}, {"okx", "XRP/USDT"}, {"okx", "DOGE/USDT"},
		{"upbit", "BTC/USDT"}, {"upbit", "ETH/USDT"},
		{"gate", "BTC/USDT"}, {"gate", "ETH/USDT"}, {"gate", "SOL/USDT"}, {"gate", "BNB/USDT"}, {"gate", "DOGE/USDT"},
		{"bybit", "BTC/USDT"}, {"bybit", "ETH/USDT"}, {"bybit", "SOL/USDT"},
		{"bitget", "BTC/USDT"}, {"bitget", "ETH/USDT"}, {"bitget", "BNB/USDT"},
	}

	var wg sync.WaitGroup
	liveResults := make(chan models.Ticker, len(jobs))

	for _, job := range jobs {
		ad, ok := m.adapters[job.ex]
		if !ok {
			continue
		}
		wg.Add(1)
		go func(a Adapter, sym string) {
			defer wg.Done()
			subCtx, cancel := context.WithTimeout(ctx, 2800*time.Millisecond)
			defer cancel()
			tk, err := a.FetchPublicTicker(subCtx, sym)
			if err == nil && tk != nil && tk.LastPrice > 0 {
				liveResults <- *tk
			}
		}(ad, job.sym)
	}
	wg.Wait()
	close(liveResults)

	m.mu.Lock()
	defer m.mu.Unlock()

	refSymbolPrice := map[string]float64{}
	liveUpdatedKeys := map[string]bool{}
	for tk := range liveResults {
		k := keyFor(tk.Exchange, tk.Symbol)
		tk.LastPrice = roundPx(tk.Symbol, tk.LastPrice)
		if tk.BidPrice <= 0 {
			tk.BidPrice = roundPx(tk.Symbol, tk.LastPrice*0.9999)
		}
		if tk.AskPrice <= 0 {
			tk.AskPrice = roundPx(tk.Symbol, tk.LastPrice*1.0001)
		}
		m.tickers[k] = tk
		m.appendPriceToKlinesLocked(k, tk.Symbol, tk.LastPrice)
		liveUpdatedKeys[k] = true
		refSymbolPrice[tk.Symbol] = tk.LastPrice
	}

	// Update remaining pairs smoothly (anchored to live reference price if available, or realistic micro-walk)
	now := time.Now()
	for _, ex := range models.SupportedExchanges {
		basis := exchangeBasisBps[ex] / 10000.0
		for _, sym := range DefaultTrackedSymbols {
			k := keyFor(ex, sym)
			if liveUpdatedKeys[k] {
				continue
			}
			curr := m.tickers[k]
			noise := (m.rng.Float64() - 0.492) * 0.0022
			var nextPx float64
			source := curr.Source
			if refPx, hasRef := refSymbolPrice[sym]; hasRef && refPx > 0 {
				nextPx = refPx * (1.0 + basis + noise*0.25)
				source = "cross-cex-anchored"
			} else {
				base := curr.LastPrice
				if base <= 0 {
					base = baselinePrices[sym]
				}
				nextPx = base * (1.0 + noise)
				if source == "" {
					source = "simulated"
				}
			}
			nextPx = roundPx(sym, nextPx)
			curr.LastPrice = nextPx
			curr.BidPrice = roundPx(sym, nextPx*0.99985)
			curr.AskPrice = roundPx(sym, nextPx*1.00015)
			if nextPx > curr.High24h {
				curr.High24h = nextPx
			}
			if curr.Low24h == 0 || nextPx < curr.Low24h {
				curr.Low24h = nextPx
			}
			series := m.klines[k]
			if len(series) > 0 && series[0].Open > 0 {
				curr.Change24h = math.Round(((nextPx-series[0].Open)/series[0].Open)*10000) / 100
			}
			curr.Source = source
			curr.UpdatedAt = now
			m.tickers[k] = curr
			m.appendPriceToKlinesLocked(k, sym, nextPx)
		}
	}
}

func (m *Manager) appendPriceToKlinesLocked(key, sym string, price float64) {
	series := m.klines[key]
	now := time.Now()
	if len(series) == 0 {
		series = []models.Kline{{
			OpenTime:  now.Add(-15 * time.Minute),
			Open:      price,
			High:      price,
			Low:       price,
			Close:     price,
			Volume:    1000,
			CloseTime: now,
		}}
		m.klines[key] = series
		return
	}
	lastIdx := len(series) - 1
	lastBar := series[lastIdx]
	// Re-anchor initial synthetic series if first live market price differs by >8%
	if lastBar.Close > 0 && math.Abs(price-lastBar.Close)/lastBar.Close > 0.08 {
		ratio := price / lastBar.Close
		for i := range series {
			series[i].Open = roundPx(sym, series[i].Open*ratio)
			series[i].High = roundPx(sym, series[i].High*ratio)
			series[i].Low = roundPx(sym, series[i].Low*ratio)
			series[i].Close = roundPx(sym, series[i].Close*ratio)
		}
		lastBar = series[lastIdx]
	}
	// Rotate a new bar every 2 minutes in live runtime so indicators dynamically evolve
	if now.Sub(lastBar.OpenTime) >= 2*time.Minute {
		newBar := models.Kline{
			OpenTime:  now,
			Open:      lastBar.Close,
			High:      math.Max(lastBar.Close, price),
			Low:       math.Min(lastBar.Close, price),
			Close:     price,
			Volume:    450 + m.rng.Float64()*850,
			CloseTime: now.Add(2 * time.Minute),
		}
		series = append(series, newBar)
		if len(series) > 100 {
			series = series[len(series)-100:]
		}
	} else {
		if price > lastBar.High {
			lastBar.High = price
		}
		if price < lastBar.Low || lastBar.Low == 0 {
			lastBar.Low = price
		}
		lastBar.Close = price
		lastBar.Volume = math.Round((lastBar.Volume+25+m.rng.Float64()*65)*100) / 100
		series[lastIdx] = lastBar
	}
	m.klines[key] = series
}

func (m *Manager) GetPrice(exchange, symbol string) float64 {
	m.mu.RLock()
	tk, ok := m.tickers[keyFor(exchange, symbol)]
	m.mu.RUnlock()
	if ok && tk.LastPrice > 0 {
		return tk.LastPrice
	}
	norm := normalizeSymbol(symbol)
	if base, exists := baselinePrices[norm]; exists {
		return base
	}
	return 100.0
}

func (m *Manager) GetTicker(exchange, symbol string) models.Ticker {
	m.mu.RLock()
	tk, ok := m.tickers[keyFor(exchange, symbol)]
	m.mu.RUnlock()
	if ok {
		return tk
	}
	px := m.GetPrice(exchange, symbol)
	return models.Ticker{
		Exchange:  strings.ToLower(exchange),
		Symbol:    normalizeSymbol(symbol),
		LastPrice: px,
		BidPrice:  px * 0.9999,
		AskPrice:  px * 1.0001,
		Source:    "simulated",
		UpdatedAt: time.Now(),
	}
}

func (m *Manager) GetAllTickers(exchangeFilter string) []models.Ticker {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := []models.Ticker{}
	exchanges := models.SupportedExchanges
	if exchangeFilter != "" && exchangeFilter != "all" {
		exchanges = []string{strings.ToLower(exchangeFilter)}
	}
	for _, ex := range exchanges {
		for _, sym := range DefaultTrackedSymbols {
			if tk, ok := m.tickers[keyFor(ex, sym)]; ok {
				out = append(out, tk)
			}
		}
	}
	return out
}

func (m *Manager) GetKlines(exchange, symbol string) []models.Kline {
	m.mu.RLock()
	series, ok := m.klines[keyFor(exchange, symbol)]
	if ok {
		cp := make([]models.Kline, len(series))
		copy(cp, series)
		m.mu.RUnlock()
		return cp
	}
	m.mu.RUnlock()

	// Synthesize series on the fly for custom symbols
	px := m.GetPrice(exchange, symbol)
	now := time.Now()
	custom := make([]models.Kline, 60)
	cur := px * 0.985
	for i := 0; i < 60; i++ {
		next := cur * (1.0 + math.Sin(float64(i)*0.3)*0.0025 + 0.00025)
		custom[i] = models.Kline{
			OpenTime:  now.Add(-time.Duration(60-i) * 15 * time.Minute),
			Open:      cur,
			High:      math.Max(cur, next) * 1.002,
			Low:       math.Min(cur, next) * 0.998,
			Close:     next,
			Volume:    1000,
			CloseTime: now.Add(-time.Duration(59-i) * 15 * time.Minute),
		}
		cur = next
	}
	return custom
}

func (m *Manager) ExecuteOrder(ctx context.Context, acc *models.TradingAccount, creds *models.DecryptedCredentials, symbol, side string, qty float64) (*ExecutionResult, error) {
	tk := m.GetTicker(acc.Exchange, symbol)
	_, quote := splitSymbol(symbol)

	// If account is configured for Live/Testnet and has real non-demo API credentials, route to exchange adapter
	if (acc.Mode == "live" || acc.Mode == "testnet") && creds != nil && creds.APIKey != "" && !isDemoPlaceholderKey(creds.APIKey) {
		ad, ok := m.GetAdapter(acc.Exchange)
		if !ok {
			return nil, fmt.Errorf("unsupported exchange %s", acc.Exchange)
		}
		res, err := ad.PlaceLiveOrder(ctx, *creds, acc.MarketType, symbol, side, qty)
		if err != nil {
			return nil, err
		}
		if res.FillPrice <= 0 {
			res.FillPrice = tk.LastPrice
		}
		if res.Fee <= 0 {
			res.Fee = math.Round(res.FillPrice*qty*0.0004*100) / 100
		}
		return res, nil
	}

	// Paper / Simulated Broker execution anchored to live market Bid/Ask + realistic slippage
	slippageFactor := 0.00015 // 1.5 bps
	fillPx := tk.AskPrice
	if strings.ToUpper(side) == "SHORT" || strings.ToUpper(side) == "SELL" {
		fillPx = tk.BidPrice * (1.0 - slippageFactor)
	} else {
		fillPx = tk.AskPrice * (1.0 + slippageFactor)
	}
	if fillPx <= 0 {
		fillPx = tk.LastPrice
	}
	fillPx = roundPx(symbol, fillPx)
	fee := math.Round(fillPx*qty*0.0004*100) / 100

	return &ExecutionResult{
		ExchangeOrderID: fmt.Sprintf("paper-%s-%s", acc.Exchange, uuid.NewString()[:8]),
		FillPrice:       fillPx,
		FilledQty:       qty,
		Fee:             fee,
		FeeAsset:        quote,
		SlippageBps:     1.5,
		Mode:            "paper",
	}, nil
}

func roundPx(symbol string, v float64) float64 {
	if v >= 1000 {
		return math.Round(v*100) / 100
	}
	if v >= 1 {
		return math.Round(v*1000) / 1000
	}
	return math.Round(v*100000) / 100000
}
