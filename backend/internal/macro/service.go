package macro

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/prism-trade/backend/internal/models"
)

var TrackedUSEquityTickers = []string{
	"NVDA", "TSLA", "AAPL", "MSFT", "COIN", "MSTR", "QQQ", "SPY",
}

var companyNames = map[string]string{
	"NVDA": "NVIDIA Corporation",
	"TSLA": "Tesla, Inc.",
	"AAPL": "Apple Inc.",
	"MSFT": "Microsoft Corporation",
	"COIN": "Coinbase Global, Inc.",
	"MSTR": "Strategy (MicroStrategy)",
	"META": "Meta Platforms, Inc.",
	"AMZN": "Amazon.com, Inc.",
	"QQQ":  "Invesco QQQ Trust (Nasdaq-100)",
	"SPY":  "SPDR S&P 500 ETF Trust",
}

type fredSeriesSpec struct {
	ID       string
	Name     string
	Category string
	Unit     string
	Mode     string // "latest", "yoy_pct", "mom_diff"
}

var fredSpecs = []fredSeriesSpec{
	{ID: "DFF", Name: "联邦基金有效利率 (Fed Funds Rate)", Category: "rates", Unit: "%", Mode: "latest"},
	{ID: "DGS10", Name: "美国10年期国债收益率 (US 10Y)", Category: "rates", Unit: "%", Mode: "latest"},
	{ID: "DGS2", Name: "美国2年期国债收益率 (US 2Y)", Category: "rates", Unit: "%", Mode: "latest"},
	{ID: "T10Y2Y", Name: "美债10Y-2Y期限利差 (Yield Curve)", Category: "rates", Unit: "%", Mode: "latest"},
	{ID: "CPIAUCSL", Name: "美国CPI同比通胀率 (US CPI YoY)", Category: "inflation", Unit: "%", Mode: "yoy_pct"},
	{ID: "UNRATE", Name: "美国失业率 (Unemployment Rate)", Category: "labor", Unit: "%", Mode: "latest"},
	{ID: "PAYEMS", Name: "美国非农就业月度变动 (NFP MoM)", Category: "labor", Unit: "K", Mode: "mom_diff"},
}

type Service struct {
	mu           sync.RWMutex
	httpClient   *http.Client
	equityQuotes map[string]models.USEquityQuote // key: ticker e.g. "NVDA"
	macroSummary models.MacroRegimeSummary
	earnings     []models.EarningsEvent
	lastMacroAt  time.Time
}

func NewService() *Service {
	s := &Service{
		httpClient: &http.Client{
			Timeout: 7 * time.Second,
		},
		equityQuotes: make(map[string]models.USEquityQuote),
	}
	s.seedBaselineFallbacks()
	return s
}

func (s *Service) seedBaselineFallbacks() {
	now := time.Now()
	sess := DetermineUSMarketSession(now)
	defaults := map[string]float64{
		"NVDA": 152.55, "TSLA": 345.00, "AAPL": 236.00, "MSFT": 428.00,
		"COIN": 285.00, "MSTR": 365.00, "QQQ": 518.00, "SPY": 604.00,
	}
	for tk, px := range defaults {
		s.equityQuotes[tk] = models.USEquityQuote{
			Ticker:        tk,
			CEXSymbol:     tk + "/USDT",
			PrimaryPrice:  px,
			PreviousClose: px * 0.994,
			ChangePct:     0.60,
			SessionState:  sess,
			ExchangeName:  "NASDAQ/NYSE",
			Source:        "baseline",
			UpdatedAt:     now,
		}
	}
	s.macroSummary = models.MacroRegimeSummary{
		Regime:           "neutral",
		Score:            0.12,
		Headline:         "等待同步最新 FRED 美联储宏观数据与美股股指期货…",
		CryptoBias:       "中性偏多 (待实盘宏观刷新)",
		EquityBias:       "中性偏多 (待实盘宏观刷新)",
		VIX:              18.5,
		FedFundsRate:     3.88,
		Treasury10Y:      4.25,
		Treasury2Y:       3.95,
		YieldCurve10Y2Y:  0.30,
		CPIYoY:           2.60,
		UnemploymentRate: 4.10,
		Indicators:       []models.MacroIndicator{},
		UpdatedAt:        now,
	}
}

// DetermineUSMarketSession calculates exact US equity market session in America/New_York time.
func DetermineUSMarketSession(now time.Time) string {
	loc, err := time.LoadLocation("America/New_York")
	if err != nil {
		// Fallback EST (-5h) if tzdata is missing in minimal containers
		loc = time.FixedZone("EST", -5*3600)
	}
	et := now.In(loc)
	wd := et.Weekday()
	if wd == time.Saturday || wd == time.Sunday {
		return "OVERNIGHT_WEEKEND"
	}
	mins := et.Hour()*60 + et.Minute()
	switch {
	case mins >= 9*60+30 && mins < 16*60:
		return "RTH"
	case mins >= 4*60 && mins < 9*60+30:
		return "PRE_MARKET"
	case mins >= 16*60 && mins < 20*60:
		return "AFTER_HOURS"
	default:
		return "OVERNIGHT_WEEKEND"
	}
}

// RefreshAll updates US primary equity quotes, macro indicators (FRED + VIX + ES/NQ), and Nasdaq earnings.
func (s *Service) RefreshAll(ctx context.Context) {
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		s.RefreshUSEquities(ctx)
	}()
	go func() {
		defer wg.Done()
		s.RefreshMacroAndEarnings(ctx)
	}()
	wg.Wait()
}

// RefreshUSEquities polls live US primary quotes (NVDA/TSLA/AAPL/MSFT/COIN/MSTR/QQQ/SPY) + ES=F, NQ=F, ^VIX.
func (s *Service) RefreshUSEquities(ctx context.Context) {
	allTickers := append([]string{}, TrackedUSEquityTickers...)
	allTickers = append(allTickers, "ES=F", "NQ=F", "^VIX")

	type quoteRes struct {
		ticker string
		quote  *yahooChartResult
	}
	resCh := make(chan quoteRes, len(allTickers))
	var wg sync.WaitGroup
	for _, tk := range allTickers {
		wg.Add(1)
		go func(sym string) {
			defer wg.Done()
			subCtx, cancel := context.WithTimeout(ctx, 4500*time.Millisecond)
			defer cancel()
			q, err := s.fetchYahooChart(subCtx, sym)
			if err == nil && q != nil && q.Price > 0 {
				resCh <- quoteRes{ticker: sym, quote: q}
			}
		}(tk)
	}
	wg.Wait()
	close(resCh)

	now := time.Now()
	s.mu.Lock()
	defer s.mu.Unlock()

	var esPrice, esChg, nqPrice, nqChg, vixVal, vixPrev float64
	for item := range resCh {
		q := item.quote
		switch item.ticker {
		case "ES=F":
			esPrice = q.Price
			esChg = q.ChangePct
		case "NQ=F":
			nqPrice = q.Price
			nqChg = q.ChangePct
		case "^VIX":
			vixVal = q.Price
			vixPrev = q.PreviousClose
		default:
			sess := q.SessionState
			if sess == "" {
				sess = DetermineUSMarketSession(now)
			}
			s.equityQuotes[item.ticker] = models.USEquityQuote{
				Ticker:          item.ticker,
				CEXSymbol:       item.ticker + "/USDT",
				PrimaryPrice:    round4(q.Price),
				PreviousClose:   round4(q.PreviousClose),
				ChangePct:       round2(q.ChangePct),
				PreMarketPrice:  round4(q.PreMarketPrice),
				PostMarketPrice: round4(q.PostMarketPrice),
				SessionState:    sess,
				ExchangeName:    q.ExchangeName,
				Source:          "yahoo_live",
				UpdatedAt:       now,
			}
		}
	}

	if esPrice > 0 {
		s.macroSummary.ESPrice = round2(esPrice)
		s.macroSummary.ESChangePct = round2(esChg)
	}
	if nqPrice > 0 {
		s.macroSummary.NQPrice = round2(nqPrice)
		s.macroSummary.NQChangePct = round2(nqChg)
	}
	if vixVal > 0 {
		s.macroSummary.VIX = round2(vixVal)
		s.upsertMarketMacroIndicatorLocked("^VIX", "CBOE 恐慌波动率指数 (VIX)", "volatility", vixVal, vixPrev, "pts", "yahoo_live")
	}
	if esPrice > 0 {
		s.upsertMarketMacroIndicatorLocked("ES=F", "标普500 E-mini 期货 (CME ES)", "futures", esPrice, esPrice/(1.0+esChg/100.0), "pts", "yahoo_live")
	}
	if nqPrice > 0 {
		s.upsertMarketMacroIndicatorLocked("NQ=F", "纳斯达克100 E-mini 期货 (CME NQ)", "futures", nqPrice, nqPrice/(1.0+nqChg/100.0), "pts", "yahoo_live")
	}
	s.recomputeMacroRegimeLocked()
}

// RefreshMacroAndEarnings fetches official FRED macro time series and Nasdaq live earnings data.
func (s *Service) RefreshMacroAndEarnings(ctx context.Context) {
	var wg sync.WaitGroup

	// 1. Fetch FRED macro indicators concurrently
	macroCh := make(chan models.MacroIndicator, len(fredSpecs))
	for _, spec := range fredSpecs {
		wg.Add(1)
		go func(sp fredSeriesSpec) {
			defer wg.Done()
			subCtx, cancel := context.WithTimeout(ctx, 6*time.Second)
			defer cancel()
			ind, err := s.fetchFREDSeries(subCtx, sp)
			if err == nil && ind != nil {
				macroCh <- *ind
			}
		}(spec)
	}

	// 2. Fetch Nasdaq tracked US stock quarterly EPS actual vs consensus
	epsTrackers := []string{"NVDA", "TSLA", "AAPL", "MSFT", "COIN", "MSTR", "META", "AMZN"}
	earnCh := make(chan models.EarningsEvent, len(epsTrackers)+25)
	for _, tk := range epsTrackers {
		wg.Add(1)
		go func(sym string) {
			defer wg.Done()
			subCtx, cancel := context.WithTimeout(ctx, 6*time.Second)
			defer cancel()
			ev, err := s.fetchNasdaqCompanyEPS(subCtx, sym)
			if err == nil && ev != nil {
				earnCh <- *ev
			}
		}(tk)
	}

	// 3. Fetch Nasdaq daily earnings calendar for today & tomorrow
	now := time.Now()
	for d := 0; d < 2; d++ {
		dateStr := now.AddDate(0, 0, d).Format("2006-01-02")
		wg.Add(1)
		go func(dt string) {
			defer wg.Done()
			subCtx, cancel := context.WithTimeout(ctx, 6*time.Second)
			defer cancel()
			rows, err := s.fetchNasdaqCalendar(subCtx, dt)
			if err == nil {
				for _, ev := range rows {
					earnCh <- ev
				}
			}
		}(dateStr)
	}

	wg.Wait()
	close(macroCh)
	close(earnCh)

	s.mu.Lock()
	defer s.mu.Unlock()

	for ind := range macroCh {
		s.upsertMacroIndicatorLocked(ind)
		switch ind.SeriesID {
		case "DFF":
			s.macroSummary.FedFundsRate = ind.Value
		case "DGS10":
			s.macroSummary.Treasury10Y = ind.Value
		case "DGS2":
			s.macroSummary.Treasury2Y = ind.Value
		case "T10Y2Y":
			s.macroSummary.YieldCurve10Y2Y = ind.Value
		case "CPIAUCSL":
			s.macroSummary.CPIYoY = ind.Value
		case "UNRATE":
			s.macroSummary.UnemploymentRate = ind.Value
		}
	}

	// Merge and deduplicate earnings events (tracked EPS surprises first, then top calendar events)
	collected := []models.EarningsEvent{}
	seen := map[string]bool{}
	for ev := range earnCh {
		dedupKey := ev.Symbol + "|" + ev.ReportDate + "|" + ev.FiscalQuarter
		if seen[dedupKey] {
			continue
		}
		seen[dedupKey] = true
		collected = append(collected, ev)
	}
	if len(collected) > 0 {
		sort.Slice(collected, func(i, j int) bool {
			// Put tracked CEX equities with actual surprise at the top
			iHasActual := collected[i].EPSActual != nil
			jHasActual := collected[j].EPSActual != nil
			if iHasActual != jHasActual {
				return iHasActual
			}
			iTracked := collected[i].CEXSymbol != ""
			jTracked := collected[j].CEXSymbol != ""
			if iTracked != jTracked {
				return iTracked
			}
			return collected[i].Symbol < collected[j].Symbol
		})
		s.earnings = collected
	}

	s.lastMacroAt = time.Now()
	s.recomputeMacroRegimeLocked()
}

func (s *Service) upsertMarketMacroIndicatorLocked(id, name, cat string, val, prev float64, unit, source string) {
	chg := round2(val - prev)
	impact := "neutral"
	switch id {
	case "^VIX":
		if val >= 24 {
			impact = "bearish_risk"
		} else if val <= 16 {
			impact = "bullish_risk"
		}
	case "ES=F", "NQ=F":
		if prev > 0 {
			pct := ((val - prev) / prev) * 100.0
			if pct >= 0.35 {
				impact = "bullish_risk"
			} else if pct <= -0.35 {
				impact = "bearish_risk"
			}
		}
	}
	s.upsertMacroIndicatorLocked(models.MacroIndicator{
		SeriesID:        id,
		Name:            name,
		Category:        cat,
		Value:           round2(val),
		PreviousValue:   round2(prev),
		Change:          chg,
		Unit:            unit,
		ObservationDate: time.Now().Format("2006-01-02"),
		ImpactTag:       impact,
		Source:          source,
		UpdatedAt:       time.Now(),
	})
}

func (s *Service) upsertMacroIndicatorLocked(ind models.MacroIndicator) {
	for i := range s.macroSummary.Indicators {
		if s.macroSummary.Indicators[i].SeriesID == ind.SeriesID {
			s.macroSummary.Indicators[i] = ind
			return
		}
	}
	s.macroSummary.Indicators = append(s.macroSummary.Indicators, ind)
}

func (s *Service) recomputeMacroRegimeLocked() {
	score := 0.0
	m := &s.macroSummary

	// VIX regime contribution
	switch {
	case m.VIX >= 28:
		score -= 0.45
	case m.VIX >= 22:
		score -= 0.20
	case m.VIX > 0 && m.VIX <= 16:
		score += 0.25
	case m.VIX > 0 && m.VIX <= 20:
		score += 0.10
	}

	// ES / NQ futures live momentum contribution
	avgFutChg := (m.ESChangePct + m.NQChangePct) / 2.0
	if avgFutChg >= 0.8 {
		score += 0.35
	} else if avgFutChg >= 0.25 {
		score += 0.18
	} else if avgFutChg <= -0.8 {
		score -= 0.35
	} else if avgFutChg <= -0.25 {
		score -= 0.18
	}

	// Inflation & Rates contribution
	if m.CPIYoY > 0 {
		if m.CPIYoY <= 2.6 {
			score += 0.15
		} else if m.CPIYoY >= 3.4 {
			score -= 0.25
		}
	}
	if m.YieldCurve10Y2Y < -0.2 {
		score -= 0.12
	} else if m.YieldCurve10Y2Y > 0.1 {
		score += 0.08
	}
	if m.Treasury10Y >= 4.75 {
		score -= 0.15
	} else if m.Treasury10Y > 0 && m.Treasury10Y <= 4.1 {
		score += 0.12
	}

	score = math.Max(-1.0, math.Min(1.0, round2(score)))
	m.Score = score

	switch {
	case m.VIX >= 26:
		m.Regime = "high_vol_stress"
		m.Headline = fmt.Sprintf("高波动压力体制 (VIX=%.2f, NQ=%+.2f%%)：避险情绪抬头，降低杠杆并重点防备插针与流动性枯竭", m.VIX, m.NQChangePct)
		m.CryptoBias = "防御偏空 / 严控杠杆与止损"
		m.EquityBias = "高波动分化 / 优选强财报对冲弱股"
	case score >= 0.35:
		m.Regime = "risk_on"
		m.Headline = fmt.Sprintf("宏观 Risk-On 顺风体制 (评分 %+.2f, 联邦利率 %.2f%%, 10Y=%.2f%%, NQ=%+.2f%%)：风险资产流动性友好，优先做多强势科技股与主流加密", score, m.FedFundsRate, m.Treasury10Y, m.NQChangePct)
		m.CryptoBias = "积极偏多 (BTC/ETH/SOL + COIN/MSTR 弹性放大)"
		m.EquityBias = "积极偏多 (NVDA/QQQ/科技成长占优)"
	case score <= -0.30:
		m.Regime = "hawkish_tightening"
		m.Headline = fmt.Sprintf("紧缩/避险压制体制 (评分 %+.2f, 10Y=%.2f%%, CPI=%.2f%%, VIX=%.2f)：高利率或波动率压制估值，倾向逢高做空弱势标的与中性套利", score, m.Treasury10Y, m.CPIYoY, m.VIX)
		m.CryptoBias = "谨慎偏空 / 侧重跨所中性套利"
		m.EquityBias = "防御偏空 / 规避高估值裸多"
	default:
		m.Regime = "goldilocks"
		m.Headline = fmt.Sprintf("宏观温和均衡体制 (评分 %+.2f, Fed=%.2f%%, 10Y=%.2f%%, VIX=%.2f, NQ=%+.2f%%)：适合财报惊喜个股 Alpha 与盘中跨市场套利并行", score, m.FedFundsRate, m.Treasury10Y, m.VIX, m.NQChangePct)
		m.CryptoBias = "温和偏多 / 优先跨所 Lead-Lag + 趋势共振"
		m.EquityBias = "结构性行情 / 聚焦超预期财报标的 (PEAD)"
	}
	m.UpdatedAt = time.Now()
}

type yahooChartResult struct {
	Price           float64
	PreviousClose   float64
	ChangePct       float64
	PreMarketPrice  float64
	PostMarketPrice float64
	SessionState    string
	ExchangeName    string
}

func (s *Service) fetchYahooChart(ctx context.Context, symbol string) (*yahooChartResult, error) {
	endpoint := fmt.Sprintf("https://query1.finance.yahoo.com/v8/finance/chart/%s?interval=5m&range=1d&includePrePost=true", symbol)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("yahoo status %d", resp.StatusCode)
	}
	var payload struct {
		Chart struct {
			Result []struct {
				Meta struct {
					RegularMarketPrice   float64 `json:"regularMarketPrice"`
					PreviousClose        float64 `json:"previousClose"`
					ChartPreviousClose   float64 `json:"chartPreviousClose"`
					FullExchangeName     string  `json:"fullExchangeName"`
					ExchangeName         string  `json:"exchangeName"`
					CurrentTradingPeriod struct {
						Pre     struct{ Start, End int64 } `json:"pre"`
						Regular struct{ Start, End int64 } `json:"regular"`
						Post    struct{ Start, End int64 } `json:"post"`
					} `json:"currentTradingPeriod"`
				} `json:"meta"`
				Timestamp  []int64 `json:"timestamp"`
				Indicators struct {
					Quote []struct {
						Close []*float64 `json:"close"`
					} `json:"quote"`
				} `json:"indicators"`
			} `json:"result"`
		} `json:"chart"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil || len(payload.Chart.Result) == 0 {
		return nil, fmt.Errorf("empty yahoo chart for %s", symbol)
	}
	r := payload.Chart.Result[0]
	px := r.Meta.RegularMarketPrice
	prev := r.Meta.PreviousClose
	if prev <= 0 {
		prev = r.Meta.ChartPreviousClose
	}
	nowUnix := time.Now().Unix()
	tp := r.Meta.CurrentTradingPeriod
	sess := DetermineUSMarketSession(time.Now())
	if tp.Regular.Start > 0 && tp.Regular.End > 0 {
		switch {
		case nowUnix >= tp.Regular.Start && nowUnix <= tp.Regular.End:
			sess = "RTH"
		case tp.Pre.Start > 0 && nowUnix >= tp.Pre.Start && nowUnix < tp.Regular.Start:
			sess = "PRE_MARKET"
		case tp.Post.End > 0 && nowUnix > tp.Regular.End && nowUnix <= tp.Post.End:
			sess = "AFTER_HOURS"
		default:
			sess = "OVERNIGHT_WEEKEND"
		}
	}

	var latestExtended float64
	if len(r.Indicators.Quote) > 0 {
		closes := r.Indicators.Quote[0].Close
		for i := len(closes) - 1; i >= 0; i-- {
			if closes[i] != nil && *closes[i] > 0 {
				latestExtended = *closes[i]
				break
			}
		}
	}
	var prePx, postPx float64
	if sess == "PRE_MARKET" && latestExtended > 0 {
		prePx = latestExtended
	} else if sess == "AFTER_HOURS" && latestExtended > 0 {
		postPx = latestExtended
	}

	effectivePx := px
	if effectivePx <= 0 {
		effectivePx = latestExtended
	}
	chgPct := 0.0
	if prev > 0 && effectivePx > 0 {
		chgPct = ((effectivePx - prev) / prev) * 100.0
	}
	exName := r.Meta.FullExchangeName
	if exName == "" {
		exName = r.Meta.ExchangeName
	}
	return &yahooChartResult{
		Price:           effectivePx,
		PreviousClose:   prev,
		ChangePct:       chgPct,
		PreMarketPrice:  prePx,
		PostMarketPrice: postPx,
		SessionState:    sess,
		ExchangeName:    exName,
	}, nil
}

func (s *Service) fetchFREDSeries(ctx context.Context, spec fredSeriesSpec) (*models.MacroIndicator, error) {
	endpoint := fmt.Sprintf("https://fred.stlouisfed.org/graph/fredgraph.csv?id=%s", spec.ID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("fred %s status %d", spec.ID, resp.StatusCode)
	}
	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return nil, err
	}
	reader := csv.NewReader(strings.NewReader(string(bodyBytes)))
	records, err := reader.ReadAll()
	if err != nil || len(records) < 3 {
		return nil, fmt.Errorf("invalid fred csv for %s", spec.ID)
	}

	type obs struct {
		date string
		val  float64
	}
	valid := make([]obs, 0, len(records))
	for _, rec := range records[1:] {
		if len(rec) < 2 || rec[1] == "." || rec[1] == "" {
			continue
		}
		v, err := strconv.ParseFloat(strings.TrimSpace(rec[1]), 64)
		if err != nil || math.IsNaN(v) {
			continue
		}
		valid = append(valid, obs{date: strings.TrimSpace(rec[0]), val: v})
	}
	if len(valid) < 2 {
		return nil, fmt.Errorf("insufficient fred observations for %s", spec.ID)
	}

	last := valid[len(valid)-1]
	prev := valid[len(valid)-2]
	var value, prevVal float64

	switch spec.Mode {
	case "yoy_pct":
		if len(valid) >= 14 {
			yearAgo := valid[len(valid)-13].val
			prevYearAgo := valid[len(valid)-14].val
			if yearAgo > 0 {
				value = ((last.val - yearAgo) / yearAgo) * 100.0
			}
			if prevYearAgo > 0 {
				prevVal = ((prev.val - prevYearAgo) / prevYearAgo) * 100.0
			}
		} else {
			value = last.val
			prevVal = prev.val
		}
	case "mom_diff":
		value = last.val - prev.val
		if len(valid) >= 3 {
			prevVal = prev.val - valid[len(valid)-3].val
		}
	default:
		value = last.val
		prevVal = prev.val
	}

	chg := round2(value - prevVal)
	impact := "neutral"
	switch spec.ID {
	case "DGS10", "DGS2", "DFF":
		if chg < -0.05 {
			impact = "bullish_risk"
		} else if chg > 0.08 {
			impact = "bearish_risk"
		}
	case "CPIAUCSL":
		if value <= 2.6 || chg < -0.1 {
			impact = "bullish_risk"
		} else if value >= 3.3 || chg > 0.15 {
			impact = "bearish_risk"
		}
	case "T10Y2Y":
		if value < 0 {
			impact = "bearish_risk"
		} else if value > 0.15 {
			impact = "bullish_risk"
		}
	case "UNRATE":
		if chg >= 0.2 {
			impact = "bearish_risk"
		} else if value <= 4.2 {
			impact = "bullish_risk"
		}
	case "PAYEMS":
		if value >= 120 && value <= 260 {
			impact = "bullish_risk"
		} else if value < 50 {
			impact = "bearish_risk"
		}
	}

	return &models.MacroIndicator{
		SeriesID:        spec.ID,
		Name:            spec.Name,
		Category:        spec.Category,
		Value:           round2(value),
		PreviousValue:   round2(prevVal),
		Change:          chg,
		Unit:            spec.Unit,
		ObservationDate: last.date,
		ImpactTag:       impact,
		Source:          "FRED (Federal Reserve)",
		UpdatedAt:       time.Now(),
	}, nil
}

func (s *Service) fetchNasdaqCompanyEPS(ctx context.Context, ticker string) (*models.EarningsEvent, error) {
	endpoint := fmt.Sprintf("https://api.nasdaq.com/api/quote/%s/eps", strings.ToUpper(ticker))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("nasdaq eps %s status %d", ticker, resp.StatusCode)
	}
	var payload struct {
		Data struct {
			Symbol           string `json:"symbol"`
			EarningsPerShare []struct {
				Type      string  `json:"type"`
				Period    string  `json:"period"`
				Consensus float64 `json:"consensus"`
				Earnings  float64 `json:"earnings"`
			} `json:"earningsPerShare"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, err
	}

	// Pick the latest reported PreviousQuarter entry
	var latestReported *struct {
		Period    string
		Consensus float64
		Earnings  float64
	}
	for _, row := range payload.Data.EarningsPerShare {
		if strings.EqualFold(row.Type, "PreviousQuarter") && (row.Earnings != 0 || row.Consensus != 0) {
			latestReported = &struct {
				Period    string
				Consensus float64
				Earnings  float64
			}{Period: row.Period, Consensus: row.Consensus, Earnings: row.Earnings}
		}
	}
	if latestReported == nil {
		return nil, fmt.Errorf("no reported quarter for %s", ticker)
	}

	actual := round2(latestReported.Earnings)
	cons := round2(latestReported.Consensus)
	var surprisePct float64
	if math.Abs(cons) > 1e-6 {
		surprisePct = round2(((actual - cons) / math.Abs(cons)) * 100.0)
	}
	sentiment := classifyEarningsSentiment(surprisePct)
	symUpper := strings.ToUpper(ticker)
	name := companyNames[symUpper]
	if name == "" {
		name = symUpper
	}
	cexSym := symUpper + "/USDT"
	return &models.EarningsEvent{
		ID:            fmt.Sprintf("eps-%s-%s", symUpper, strings.ReplaceAll(latestReported.Period, " ", "-")),
		Symbol:        symUpper,
		CEXSymbol:     cexSym,
		CompanyName:   name,
		ReportDate:    latestReported.Period,
		ReportTime:    "REPORTED",
		FiscalQuarter: latestReported.Period,
		EPSForecast:   cons,
		EPSActual:     &actual,
		SurprisePct:   &surprisePct,
		Sentiment:     sentiment,
		Source:        "Nasdaq Official EPS",
		UpdatedAt:     time.Now(),
	}, nil
}

func (s *Service) fetchNasdaqCalendar(ctx context.Context, dateStr string) ([]models.EarningsEvent, error) {
	endpoint := fmt.Sprintf("https://api.nasdaq.com/api/calendar/earnings?date=%s", dateStr)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("nasdaq calendar %s status %d", dateStr, resp.StatusCode)
	}
	var payload struct {
		Data struct {
			Rows []struct {
				Symbol              string `json:"symbol"`
				Name                string `json:"name"`
				MarketCap           string `json:"marketCap"`
				FiscalQuarterEnding string `json:"fiscalQuarterEnding"`
				EPSForecast         string `json:"epsForecast"`
				NoOfEsts            string `json:"noOfEsts"`
				Time                string `json:"time"`
				LastYearEPS         string `json:"lastYearEPS"`
			} `json:"rows"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, err
	}
	out := make([]models.EarningsEvent, 0, 12)
	for _, r := range payload.Data.Rows {
		if len(out) >= 12 {
			break
		}
		sym := strings.ToUpper(strings.TrimSpace(r.Symbol))
		if sym == "" {
			continue
		}
		// Keep top market-cap or well-covered stocks (>= 3 analyst estimates or tracked ticker)
		nEst, _ := strconv.Atoi(strings.TrimSpace(r.NoOfEsts))
		_, isTracked := companyNames[sym]
		if !isTracked && nEst < 3 {
			continue
		}
		rt := "TNS"
		switch r.Time {
		case "time-pre-market":
			rt = "BMO"
		case "time-after-hours":
			rt = "AMC"
		}
		cexSym := ""
		if isTracked {
			cexSym = sym + "/USDT"
		}
		out = append(out, models.EarningsEvent{
			ID:            fmt.Sprintf("cal-%s-%s", sym, dateStr),
			Symbol:        sym,
			CEXSymbol:     cexSym,
			CompanyName:   r.Name,
			ReportDate:    dateStr,
			ReportTime:    rt,
			FiscalQuarter: r.FiscalQuarterEnding,
			EPSForecast:   parseDollarFloat(r.EPSForecast),
			LastYearEPS:   parseDollarFloat(r.LastYearEPS),
			MarketCapStr:  r.MarketCap,
			NumEstimates:  nEst,
			Sentiment:     "upcoming",
			Source:        "Nasdaq Earnings Calendar",
			UpdatedAt:     time.Now(),
		})
	}
	return out, nil
}

func classifyEarningsSentiment(surprisePct float64) string {
	switch {
	case surprisePct >= 8.0:
		return "strong_beat"
	case surprisePct >= 2.0:
		return "beat"
	case surprisePct <= -8.0:
		return "strong_miss"
	case surprisePct <= -2.0:
		return "miss"
	default:
		return "inline"
	}
}

func parseDollarFloat(s string) float64 {
	clean := strings.TrimSpace(s)
	clean = strings.ReplaceAll(clean, "$", "")
	clean = strings.ReplaceAll(clean, ",", "")
	if clean == "" || clean == "N/A" {
		return 0
	}
	// Handle accounting negative like "(0.15)"
	if strings.HasPrefix(clean, "(") && strings.HasSuffix(clean, ")") {
		clean = "-" + strings.TrimSuffix(strings.TrimPrefix(clean, "("), ")")
	}
	v, _ := strconv.ParseFloat(clean, 64)
	return round2(v)
}

func (s *Service) GetEquityQuote(cexSymbol string) (models.USEquityQuote, bool) {
	ticker := strings.ToUpper(strings.Split(strings.TrimSpace(cexSymbol), "/")[0])
	s.mu.RLock()
	defer s.mu.RUnlock()
	q, ok := s.equityQuotes[ticker]
	return q, ok
}

func (s *Service) GetAllEquityQuotes() []models.USEquityQuote {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]models.USEquityQuote, 0, len(TrackedUSEquityTickers))
	for _, tk := range TrackedUSEquityTickers {
		if q, ok := s.equityQuotes[tk]; ok {
			out = append(out, q)
		}
	}
	return out
}

func (s *Service) GetMacroSummary() models.MacroRegimeSummary {
	s.mu.RLock()
	defer s.mu.RUnlock()
	cp := s.macroSummary
	cp.Indicators = append([]models.MacroIndicator(nil), s.macroSummary.Indicators...)
	return cp
}

func (s *Service) GetEarningsEvents() []models.EarningsEvent {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return append([]models.EarningsEvent(nil), s.earnings...)
}

func (s *Service) GetEarningsForSymbol(cexSymbol string) []models.EarningsEvent {
	ticker := strings.ToUpper(strings.Split(strings.TrimSpace(cexSymbol), "/")[0])
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := []models.EarningsEvent{}
	for _, ev := range s.earnings {
		if strings.EqualFold(ev.Symbol, ticker) {
			out = append(out, ev)
		}
	}
	return out
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func round4(v float64) float64 {
	return math.Round(v*10000) / 10000
}
