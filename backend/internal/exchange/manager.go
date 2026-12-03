package exchange

import (
	"context"
	"fmt"
	"math"
	"math/rand"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/prism-trade/backend/internal/microstructure"
	"github.com/prism-trade/backend/internal/models"
)

// DefaultTrackedSymbols strictly includes Tier-1 high-liquidity major crypto assets.
var DefaultTrackedSymbols = []string{
	"BTC/USDT",
	"ETH/USDT",
	"SOL/USDT",
	"BNB/USDT",
}

var baselinePrices = map[string]float64{
	"BTC/USDT": 59420.0,
	"ETH/USDT": 1660.0,
	"SOL/USDT": 72.20,
	"BNB/USDT": 554.0,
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
	mu         sync.RWMutex
	httpClient *http.Client
	adapters   map[string]Adapter
	tickers    map[string]models.Ticker            // key: exchange:symbol
	klines     map[string][]models.Kline           // key: exchange:symbol
	orderBooks map[string]models.OrderBookSnapshot // key: exchange:symbol
	micro      *microstructure.Engine
	rng        *rand.Rand
}

func NewManager() *Manager {
	m := &Manager{
		httpClient: newHTTPClient(),
		adapters: map[string]Adapter{
			"binance": NewBinanceAdapter(),
			"okx":     NewOKXAdapter(),
			"upbit":   NewUpbitAdapter(),
			"gate":    NewGateAdapter(),
			"bybit":   NewBybitAdapter(),
			"bitget":  NewBitgetAdapter(),
		},
		tickers:    make(map[string]models.Ticker),
		klines:     make(map[string][]models.Kline),
		orderBooks: make(map[string]models.OrderBookSnapshot),
		micro:      microstructure.NewEngine(),
		rng:        rand.New(rand.NewSource(time.Now().UnixNano())),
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
	allSymbols := AllTrackedSymbols()
	for _, ex := range models.SupportedExchanges {
		basis := exchangeBasisBps[ex] / 10000.0
		for _, sym := range allSymbols {
			isEq := IsUSEquitySymbol(sym)
			if isEq && ex == "upbit" {
				continue
			}
			basePx := baselinePrices[sym]
			if basePx <= 0 {
				basePx = EquityBaselinePrices[sym]
			}
			if basePx <= 0 {
				basePx = 100.0
			}
			basePx = basePx * (1.0 + basis)
			series := make([]models.Kline, 80)
			px := basePx * 0.985
			for i := 0; i < 80; i++ {
				drift := 0.0003 + math.Sin(float64(i)*0.22)*0.0018 + (m.rng.Float64()-0.48)*0.0028
				open := px
				closePx := math.Max(open*(1.0+drift), 0.0001)
				high := math.Max(open, closePx) * (1.0 + m.rng.Float64()*0.0022)
				low := math.Min(open, closePx) * (1.0 - m.rng.Float64()*0.0022)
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
			bid := roundPx(sym, last*0.99985)
			ask := roundPx(sym, last*1.00015)
			assetClass := AssetClassForSymbol(sym)
			initFR := m.syntheticFundingRateLocked(ex, sym)
			m.tickers[k] = models.Ticker{
				Exchange:    ex,
				Symbol:      sym,
				AssetClass:  assetClass,
				LastPrice:   last,
				BidPrice:    bid,
				AskPrice:    ask,
				Change24h:   math.Round(chg*100) / 100,
				High24h:     roundPx(sym, last*1.022),
				Low24h:      roundPx(sym, last*0.978),
				Volume24h:   math.Round((basePx*42000)*100) / 100,
				FundingRate: initFR,
				Source:      "simulated",
				UpdatedAt:   now,
			}
			synOB := buildSyntheticOrderBook(ex, sym, assetClass, bid, ask, now)
			synOB.FundingRate = initFR
			m.orderBooks[k] = m.micro.EnrichOrderBook(synOB)
		}
	}
}

func buildSyntheticOrderBook(ex, sym, assetClass string, bid, ask float64, now time.Time) models.OrderBookSnapshot {
	if bid <= 0 || ask <= 0 || ask < bid {
		mid := math.Max(bid, ask)
		if mid <= 0 {
			mid = 100.0
		}
		bid = roundPx(sym, mid*0.9999)
		ask = roundPx(sym, mid*1.0001)
	}
	step := math.Max((ask-bid)*0.5, bid*0.0001)
	baseQty := 25000.0 / math.Max(bid, 1.0)
	bids := make([]models.OrderBookLevel, 5)
	asks := make([]models.OrderBookLevel, 5)
	for i := 0; i < 5; i++ {
		bids[i] = models.OrderBookLevel{
			Price:    roundPx(sym, bid-float64(i)*step),
			Quantity: math.Round(baseQty*(1.0+float64(i)*0.45)*1000) / 1000,
		}
		asks[i] = models.OrderBookLevel{
			Price:    roundPx(sym, ask+float64(i)*step),
			Quantity: math.Round(baseQty*(1.0+float64(i)*0.45)*1000) / 1000,
		}
	}
	return models.OrderBookSnapshot{
		Exchange:   ex,
		Symbol:     sym,
		AssetClass: assetClass,
		Bids:       bids,
		Asks:       asks,
		Source:     "simulated",
		UpdatedAt:  now,
	}
}

func (m *Manager) GetAdapter(exchange string) (Adapter, bool) {
	ad, ok := m.adapters[strings.ToLower(exchange)]
	return ad, ok
}

func (m *Manager) RefreshMarketData(ctx context.Context) {
	// Poll primary reference tickers concurrently across exchanges (Crypto + CEX US Equities)
	type fetchJob struct {
		ex   string
		sym  string
		isEq bool
	}
	jobs := []fetchJob{
		// Tier-1 Crypto across 6 CEXs
		{"binance", "BTC/USDT", false}, {"binance", "ETH/USDT", false}, {"binance", "SOL/USDT", false}, {"binance", "BNB/USDT", false},
		{"okx", "BTC/USDT", false}, {"okx", "ETH/USDT", false}, {"okx", "SOL/USDT", false}, {"okx", "BNB/USDT", false},
		{"upbit", "BTC/USDT", false}, {"upbit", "ETH/USDT", false},
		{"gate", "BTC/USDT", false}, {"gate", "ETH/USDT", false}, {"gate", "SOL/USDT", false}, {"gate", "BNB/USDT", false},
		{"bybit", "BTC/USDT", false}, {"bybit", "ETH/USDT", false}, {"bybit", "SOL/USDT", false}, {"bybit", "BNB/USDT", false},
		{"bitget", "BTC/USDT", false}, {"bitget", "ETH/USDT", false}, {"bitget", "SOL/USDT", false}, {"bitget", "BNB/USDT", false},
	}
	// Tier-1 CEX US Equities (Stock Perps on Binance/OKX/Bitget/Gate + xStocks on Bybit)
	equityExchanges := []string{"binance", "okx", "bitget", "gate", "bybit"}
	for _, ex := range equityExchanges {
		for _, sym := range DefaultStockSymbols {
			jobs = append(jobs, fetchJob{ex: ex, sym: sym, isEq: true})
		}
	}

	var wg sync.WaitGroup
	sem := make(chan struct{}, 20)
	liveResults := make(chan models.Ticker, len(jobs))

	for _, job := range jobs {
		ad, ok := m.adapters[job.ex]
		if !ok {
			continue
		}
		wg.Add(1)
		go func(j fetchJob, a Adapter) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			subCtx, cancel := context.WithTimeout(ctx, 2800*time.Millisecond)
			defer cancel()
			var (
				tk  *models.Ticker
				err error
			)
			if j.isEq {
				tk, err = m.FetchEquityTicker(subCtx, j.ex, j.sym)
			} else {
				tk, err = a.FetchPublicTicker(subCtx, j.sym)
				if tk != nil {
					tk.AssetClass = "crypto"
				}
			}
			if err == nil && tk != nil && tk.LastPrice > 0 {
				liveResults <- *tk
			}
		}(job, ad)
	}
	wg.Wait()
	close(liveResults)

	m.mu.Lock()
	refSymbolPrice := map[string]float64{}
	liveUpdatedKeys := map[string]bool{}
	for tk := range liveResults {
		k := keyFor(tk.Exchange, tk.Symbol)
		tk.LastPrice = roundPx(tk.Symbol, tk.LastPrice)
		if tk.AssetClass == "" {
			tk.AssetClass = AssetClassForSymbol(tk.Symbol)
		}
		if tk.BidPrice <= 0 {
			tk.BidPrice = roundPx(tk.Symbol, tk.LastPrice*0.9999)
		}
		if tk.AskPrice <= 0 {
			tk.AskPrice = roundPx(tk.Symbol, tk.LastPrice*1.0001)
		}
		m.tickers[k] = tk
		m.appendPriceToKlinesLocked(k, tk.Symbol, tk.LastPrice)
		liveUpdatedKeys[k] = true
		if tk.Exchange == "binance" || refSymbolPrice[tk.Symbol] == 0 {
			refSymbolPrice[tk.Symbol] = tk.LastPrice
		}
	}

	// Update remaining pairs smoothly (anchored to live reference price if available)
	now := time.Now()
	allSymbols := AllTrackedSymbols()
	for _, ex := range models.SupportedExchanges {
		basis := exchangeBasisBps[ex] / 10000.0
		for _, sym := range allSymbols {
			isEq := IsUSEquitySymbol(sym)
			if isEq && ex == "upbit" {
				continue
			}
			k := keyFor(ex, sym)
			if liveUpdatedKeys[k] {
				continue
			}
			curr := m.tickers[k]
			noise := (m.rng.Float64() - 0.492) * 0.0018
			var nextPx float64
			source := curr.Source
			if refPx, hasRef := refSymbolPrice[sym]; hasRef && refPx > 0 {
				nextPx = refPx * (1.0 + basis + noise*0.25)
				source = "cross-cex-anchored"
			} else {
				base := curr.LastPrice
				if base <= 0 {
					base = baselinePrices[sym]
					if base <= 0 {
						base = EquityBaselinePrices[sym]
					}
				}
				nextPx = base * (1.0 + noise)
				if source == "" {
					source = "simulated"
				}
			}
			nextPx = roundPx(sym, nextPx)
			curr.Exchange = ex
			curr.Symbol = sym
			curr.AssetClass = AssetClassForSymbol(sym)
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
	m.mu.Unlock()
}

// RefreshOrderBooks polls live L2 depth books for HFT Lead-Lag (Crypto) and CEX Equity RTH venues
// and enriches each snapshot with Stoikov Micro-Price and Cont-Kukanov-Stoikov OFI.
func (m *Manager) RefreshOrderBooks(ctx context.Context) {
	type obJob struct {
		ex  string
		sym string
	}
	jobs := []obJob{}
	cryptoExchanges := []string{"binance", "okx", "bybit", "bitget", "gate"}
	for _, ex := range cryptoExchanges {
		for _, sym := range DefaultTrackedSymbols {
			jobs = append(jobs, obJob{ex: ex, sym: sym})
		}
	}
	jobs = append(jobs, obJob{ex: "upbit", sym: "BTC/USDT"}, obJob{ex: "upbit", sym: "ETH/USDT"})

	// Core US Equities on Binance/OKX/Bitget/Gate/Bybit
	equityExchanges := []string{"binance", "okx", "bitget", "gate", "bybit"}
	coreEquities := []string{"NVDA/USDT", "TSLA/USDT", "AAPL/USDT", "MSFT/USDT", "COIN/USDT", "MSTR/USDT", "QQQ/USDT", "SPY/USDT"}
	for _, ex := range equityExchanges {
		for _, sym := range coreEquities {
			jobs = append(jobs, obJob{ex: ex, sym: sym})
		}
	}

	var wg sync.WaitGroup
	sem := make(chan struct{}, 20)
	results := make(chan models.OrderBookSnapshot, len(jobs))

	for _, job := range jobs {
		wg.Add(1)
		go func(j obJob) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			subCtx, cancel := context.WithTimeout(ctx, 3500*time.Millisecond)
			defer cancel()
			ob, err := m.FetchOrderBook(subCtx, j.ex, j.sym, 5)
			if err == nil && ob != nil && len(ob.Bids) > 0 && len(ob.Asks) > 0 {
				results <- *ob
			}
		}(job)
	}
	wg.Wait()
	close(results)

	m.mu.Lock()
	defer m.mu.Unlock()

	liveUpdated := map[string]bool{}
	for ob := range results {
		enriched := m.micro.EnrichOrderBook(ob)
		k := keyFor(enriched.Exchange, enriched.Symbol)
		// Preserve prior live funding rate if a secondary funding sub-call transiently returned 0 on a perp venue
		if prevOB, hadPrev := m.orderBooks[k]; hadPrev && enriched.FundingRate == 0 && !IsSpotVenueForSymbol(enriched.Exchange, enriched.Symbol) && prevOB.FundingRate != 0 {
			enriched.FundingRate = prevOB.FundingRate
		}
		m.orderBooks[k] = enriched
		liveUpdated[k] = true

		// Keep ticker L1 bid/ask/funding/index synchronized with live L2 order book!
		if tk, exists := m.tickers[k]; exists {
			tk.BidPrice = enriched.Bids[0].Price
			tk.AskPrice = enriched.Asks[0].Price
			if enriched.MidPrice > 0 {
				tk.LastPrice = enriched.MidPrice
			}
			if IsSpotVenueForSymbol(enriched.Exchange, enriched.Symbol) {
				tk.FundingRate = 0
			} else if enriched.FundingRate != 0 {
				tk.FundingRate = enriched.FundingRate
			}
			if enriched.IndexPrice > 0 {
				tk.IndexPrice = enriched.IndexPrice
			}
			tk.Source = "live"
			tk.UpdatedAt = enriched.UpdatedAt
			m.tickers[k] = tk
		}
	}

	// Ensure non-live pairs keep an up-to-date anchored synthetic order book
	now := time.Now()
	for k, tk := range m.tickers {
		if liveUpdated[k] {
			continue
		}
		if _, hasOB := m.orderBooks[k]; !hasOB || now.Sub(m.orderBooks[k].UpdatedAt) > 25*time.Second {
			syn := buildSyntheticOrderBook(tk.Exchange, tk.Symbol, AssetClassForSymbol(tk.Symbol), tk.BidPrice, tk.AskPrice, now)
			syn.FundingRate = m.syntheticFundingRateLocked(tk.Exchange, tk.Symbol)
			syn.IndexPrice = tk.IndexPrice
			m.orderBooks[k] = m.micro.EnrichOrderBook(syn)
		}
	}
}

func (m *Manager) GetOrderBook(exchange, symbol string) models.OrderBookSnapshot {
	k := keyFor(exchange, symbol)
	m.mu.RLock()
	ob, ok := m.orderBooks[k]
	m.mu.RUnlock()
	if ok && len(ob.Bids) > 0 && len(ob.Asks) > 0 {
		return ob
	}
	tk := m.GetTicker(exchange, symbol)
	return m.micro.EnrichOrderBook(buildSyntheticOrderBook(tk.Exchange, tk.Symbol, AssetClassForSymbol(tk.Symbol), tk.BidPrice, tk.AskPrice, time.Now()))
}

func (m *Manager) GetAllOrderBooks(assetClass string) []models.OrderBookSnapshot {
	m.mu.RLock()
	defer m.mu.RUnlock()
	out := make([]models.OrderBookSnapshot, 0, len(m.orderBooks))
	for _, ex := range models.SupportedExchanges {
		for _, sym := range AllTrackedSymbols() {
			if assetClass != "" && assetClass != "all" && AssetClassForSymbol(sym) != assetClass {
				continue
			}
			if ob, ok := m.orderBooks[keyFor(ex, sym)]; ok {
				out = append(out, ob)
			}
		}
	}
	return out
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
	if base, exists := EquityBaselinePrices[norm]; exists {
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
		Exchange:   strings.ToLower(exchange),
		Symbol:     normalizeSymbol(symbol),
		AssetClass: AssetClassForSymbol(symbol),
		LastPrice:  px,
		BidPrice:   px * 0.9999,
		AskPrice:   px * 1.0001,
		Source:     "simulated",
		UpdatedAt:  time.Now(),
	}
}

var simulatedFundingOffset = map[string]float64{
	"binance": 0.000010,
	"okx":     0.000055,
	"gate":    0.000085,
	"bybit":   -0.000015,
	"bitget":  -0.000028,
	"upbit":   0.0,
}

func (m *Manager) syntheticFundingRateLocked(exchange, symbol string) float64 {
	ex := strings.ToLower(strings.TrimSpace(exchange))
	norm := normalizeSymbol(symbol)
	if IsSpotVenueForSymbol(ex, norm) {
		return 0
	}
	baseRate := 0.000085
	if binOB, ok := m.orderBooks[keyFor("binance", norm)]; ok && binOB.FundingRate != 0 {
		baseRate = binOB.FundingRate
	} else if binTK, ok := m.tickers[keyFor("binance", norm)]; ok && binTK.FundingRate != 0 {
		baseRate = binTK.FundingRate
	}
	return baseRate + simulatedFundingOffset[ex]
}

func (m *Manager) GetFundingRate(exchange, symbol string) float64 {
	ex := strings.ToLower(strings.TrimSpace(exchange))
	norm := normalizeSymbol(symbol)
	if IsSpotVenueForSymbol(ex, norm) {
		return 0
	}

	m.mu.RLock()
	defer m.mu.RUnlock()
	k := keyFor(ex, norm)
	if ob, hasOB := m.orderBooks[k]; hasOB && ob.FundingRate != 0 {
		return ob.FundingRate
	}
	if tk, hasTK := m.tickers[k]; hasTK && tk.FundingRate != 0 {
		return tk.FundingRate
	}
	return m.syntheticFundingRateLocked(ex, norm)
}

func (m *Manager) IsFundingRateLive(exchange, symbol string) bool {
	ex := strings.ToLower(strings.TrimSpace(exchange))
	norm := normalizeSymbol(symbol)
	if IsSpotVenueForSymbol(ex, norm) {
		return true
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	k := keyFor(ex, norm)
	if ob, hasOB := m.orderBooks[k]; hasOB && ob.Source == "live" && ob.FundingRate != 0 {
		return true
	}
	if tk, hasTK := m.tickers[k]; hasTK && tk.Source == "live" && tk.FundingRate != 0 {
		return true
	}
	return false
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
		for _, sym := range AllTrackedSymbols() {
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
	return m.ExecuteOrderWithMode(ctx, acc, creds, symbol, side, qty, "MARKET", 0)
}

func (m *Manager) ExecuteOrderWithMode(ctx context.Context, acc *models.TradingAccount, creds *models.DecryptedCredentials, symbol, side string, qty float64, orderType string, limitPrice float64) (*ExecutionResult, error) {
	tk := m.GetTicker(acc.Exchange, symbol)
	_, quote := splitSymbol(symbol)
	normOrderType := strings.ToUpper(strings.TrimSpace(orderType))
	if normOrderType == "" {
		normOrderType = "MARKET"
	}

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
			feeRate := 0.0004
			if normOrderType == "LIMIT_MAKER" || normOrderType == "MAKER" {
				feeRate = 0.0001
			}
			res.Fee = math.Round(res.FillPrice*qty*feeRate*100) / 100
		}
		return res, nil
	}

	isMaker := normOrderType == "LIMIT_MAKER" || normOrderType == "MAKER" || normOrderType == "LIMIT"
	isShort := strings.ToUpper(side) == "SHORT" || strings.ToUpper(side) == "SELL"

	var fillPx, slippageBps, feeRate float64
	if isMaker {
		// Passive Maker Quote Execution (Avellaneda-Stoikov / Cartea-Jaimungal): rests on passive side, lower fee, 0 bps crossing slippage
		if limitPrice > 0 {
			fillPx = limitPrice
		} else if isShort {
			fillPx = tk.AskPrice
		} else {
			fillPx = tk.BidPrice
		}
		slippageBps = 0.0
		feeRate = 0.0001 // 1 bps VIP Maker fee
	} else {
		// Aggressive Taker Execution: crosses Bid/Ask + realistic impact slippage
		slippageFactor := 0.00015 // 1.5 bps
		if isShort {
			fillPx = tk.BidPrice * (1.0 - slippageFactor)
		} else {
			fillPx = tk.AskPrice * (1.0 + slippageFactor)
		}
		slippageBps = 1.5
		feeRate = 0.0004 // 4 bps Taker fee
	}
	if fillPx <= 0 {
		fillPx = tk.LastPrice
	}
	fillPx = roundPx(symbol, fillPx)
	fee := math.Round(fillPx*qty*feeRate*100) / 100

	modeTag := "paper"
	if isMaker {
		modeTag = "paper_maker"
	}
	return &ExecutionResult{
		ExchangeOrderID: fmt.Sprintf("paper-%s-%s", acc.Exchange, uuid.NewString()[:8]),
		FillPrice:       fillPx,
		FilledQty:       qty,
		Fee:             fee,
		FeeAsset:        quote,
		SlippageBps:     slippageBps,
		Mode:            modeTag,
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
