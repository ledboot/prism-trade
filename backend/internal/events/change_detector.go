package events

import (
	"fmt"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/prism-trade/backend/internal/models"
)

// ChangeTrigger represents a concrete, non-idle data or market-session event
// that warrants immediately waking up the Macro / Earnings AI engine.
type ChangeTrigger struct {
	Key        string    `json:"key"`
	Source     string    `json:"source"` // "earnings_diff" | "macro_diff" | "rth_open"
	Title      string    `json:"title"`
	Summary    string    `json:"summary"`
	Symbols    []string  `json:"symbols"`
	Sentiment  string    `json:"sentiment"` // "bullish" | "bearish" | "neutral"
	Urgency    string    `json:"urgency"`   // "critical" | "high"
	DetectedAt time.Time `json:"detected_at"`
}

// MacroEarningsChangeDetector tracks baseline snapshots of US macro indicators,
// Nasdaq earnings actuals, and US equity RTH session transitions so the AI engine
// NEVER polls idly on a fixed timer and ONLY wakes up when real data changes.
type MacroEarningsChangeDetector struct {
	mu           sync.Mutex
	initialized  bool
	lastRegime   string
	lastVIX      float64
	lastNQ       float64
	lastFed      float64
	lastCPI      float64
	lastUnrate   float64
	lastSession  string
	seenEarnings map[string]float64 // "SYMBOL|REPORT_DATE" -> last EPSActual
	cooldowns    map[string]time.Time
}

func NewMacroEarningsChangeDetector() *MacroEarningsChangeDetector {
	return &MacroEarningsChangeDetector{
		seenEarnings: make(map[string]float64),
		cooldowns:    make(map[string]time.Time),
	}
}

// ObserveSnapshot compares fresh macro & earnings snapshots against the previous state.
// First call seeds baselines without firing stale triggers.
func (d *MacroEarningsChangeDetector) ObserveSnapshot(
	now time.Time,
	macroSum models.MacroRegimeSummary,
	earnings []models.EarningsEvent,
	session string,
) []ChangeTrigger {
	d.mu.Lock()
	defer d.mu.Unlock()

	if !d.initialized {
		d.initialized = true
		d.lastRegime = macroSum.Regime
		d.lastVIX = macroSum.VIX
		d.lastNQ = macroSum.NQPrice
		d.lastFed = macroSum.FedFundsRate
		d.lastCPI = macroSum.CPIYoY
		d.lastUnrate = macroSum.UnemploymentRate
		d.lastSession = session
		for _, e := range earnings {
			if e.EPSActual != nil {
				d.seenEarnings[e.Symbol+"|"+e.ReportDate] = *e.EPSActual
			}
		}
		return nil
	}

	var triggers []ChangeTrigger

	// 1. Detect newly printed or revised Earnings Actuals (targeted single-symbol wake)
	for _, e := range earnings {
		if e.EPSActual == nil {
			continue
		}
		k := e.Symbol + "|" + e.ReportDate
		prevVal, seen := d.seenEarnings[k]
		if seen && math.Abs(*e.EPSActual-prevVal) < 0.02 {
			continue
		}
		d.seenEarnings[k] = *e.EPSActual

		if !d.allowLocked("earn|"+k, now, 15*time.Minute) {
			continue
		}

		sent := "neutral"
		surpText := "已公布"
		if e.SurprisePct != nil {
			surpText = fmt.Sprintf("预期差 %+.1f%%", *e.SurprisePct)
			if *e.SurprisePct >= 2.0 {
				sent = "bullish"
			} else if *e.SurprisePct <= -2.0 {
				sent = "bearish"
			}
		} else if e.EPSForecast != 0 {
			if *e.EPSActual > e.EPSForecast {
				sent = "bullish"
			} else if *e.EPSActual < e.EPSForecast {
				sent = "bearish"
			}
		}

		syms := resolveEarningsSymbols(e)
		triggers = append(triggers, ChangeTrigger{
			Key:    "earn|" + k,
			Source: "earnings_diff",
			Title:  fmt.Sprintf("[财报实际值落地] %s EPS 实际 $%.2f vs 预期 $%.2f（%s）", e.Symbol, *e.EPSActual, e.EPSForecast, surpText),
			Summary: fmt.Sprintf("%s (%s %s) 财报实际 EPS 已落地，精准唤醒单标的 AI 研判与自动风控执行。",
				e.CompanyName, e.FiscalQuarter, e.ReportTime),
			Symbols:    syms,
			Sentiment:  sent,
			Urgency:    "critical",
			DetectedAt: now,
		})
	}

	// 2. Detect Macro Regime switch, FRED release update, or VIX / NQ sudden jump
	macroReasons := []string{}
	macroSent := "neutral"

	if macroSum.Regime != "" && d.lastRegime != "" && macroSum.Regime != d.lastRegime {
		macroReasons = append(macroReasons, fmt.Sprintf("宏观体制切换 %s → %s", d.lastRegime, macroSum.Regime))
		if macroSum.Regime == "risk_on" || macroSum.Regime == "goldilocks" {
			macroSent = "bullish"
		} else if macroSum.Regime == "high_vol_stress" || macroSum.Regime == "hawkish_tightening" {
			macroSent = "bearish"
		}
	}
	if d.lastVIX > 0 && macroSum.VIX > 0 {
		dv := macroSum.VIX - d.lastVIX
		if math.Abs(dv) >= 1.5 || (d.lastVIX < 25.0 && macroSum.VIX >= 25.0) {
			macroReasons = append(macroReasons, fmt.Sprintf("VIX 突变 %.2f → %.2f (%+.2f)", d.lastVIX, macroSum.VIX, dv))
			if dv > 0 {
				macroSent = "bearish"
			} else {
				macroSent = "bullish"
			}
		}
	}
	if d.lastNQ > 0 && macroSum.NQPrice > 0 {
		nqPct := (macroSum.NQPrice - d.lastNQ) / d.lastNQ * 100.0
		if math.Abs(nqPct) >= 0.80 {
			macroReasons = append(macroReasons, fmt.Sprintf("CME 纳指期货 NQ=F 波动 %+.2f%% (%.1f → %.1f)", nqPct, d.lastNQ, macroSum.NQPrice))
			if nqPct > 0 {
				macroSent = "bullish"
			} else {
				macroSent = "bearish"
			}
		}
	}
	if d.lastCPI > 0 && macroSum.CPIYoY > 0 && math.Abs(macroSum.CPIYoY-d.lastCPI) >= 0.05 {
		macroReasons = append(macroReasons, fmt.Sprintf("FRED CPI 同比更新 %.2f%% → %.2f%%", d.lastCPI, macroSum.CPIYoY))
		if macroSum.CPIYoY < d.lastCPI {
			macroSent = "bullish"
		} else {
			macroSent = "bearish"
		}
	}
	if d.lastUnrate > 0 && macroSum.UnemploymentRate > 0 && math.Abs(macroSum.UnemploymentRate-d.lastUnrate) >= 0.05 {
		macroReasons = append(macroReasons, fmt.Sprintf("FRED 失业率更新 %.2f%% → %.2f%%", d.lastUnrate, macroSum.UnemploymentRate))
	}
	if d.lastFed > 0 && macroSum.FedFundsRate > 0 && math.Abs(macroSum.FedFundsRate-d.lastFed) >= 0.05 {
		macroReasons = append(macroReasons, fmt.Sprintf("美联储有效利率更新 %.2f%% → %.2f%%", d.lastFed, macroSum.FedFundsRate))
		if macroSum.FedFundsRate < d.lastFed {
			macroSent = "bullish"
		} else {
			macroSent = "bearish"
		}
	}

	if len(macroReasons) > 0 && d.allowLocked("macro|shift", now, 12*time.Minute) {
		triggers = append(triggers, ChangeTrigger{
			Key:        "macro|shift",
			Source:     "macro_diff",
			Title:      "[宏观数据/波动率突变] " + strings.Join(macroReasons, " · "),
			Summary:    "检测到 FRED 官方宏观指标、VIX 或 CME 纳指期货发生显著变动，自动唤醒宏观 AI 交易决策。",
			Symbols:    []string{"BTC/USDT", "ETH/USDT", "NVDA/USDT", "QQQ/USDT"},
			Sentiment:  macroSent,
			Urgency:    "critical",
			DetectedAt: now,
		})
	}

	// Update baseline metrics
	if macroSum.Regime != "" {
		d.lastRegime = macroSum.Regime
	}
	if macroSum.VIX > 0 {
		d.lastVIX = macroSum.VIX
	}
	if macroSum.NQPrice > 0 {
		d.lastNQ = macroSum.NQPrice
	}
	if macroSum.FedFundsRate > 0 {
		d.lastFed = macroSum.FedFundsRate
	}
	if macroSum.CPIYoY > 0 {
		d.lastCPI = macroSum.CPIYoY
	}
	if macroSum.UnemploymentRate > 0 {
		d.lastUnrate = macroSum.UnemploymentRate
	}

	// 3. Also evaluate US session transition if observed here
	if t := d.observeSessionLocked(now, session); t != nil {
		triggers = append(triggers, *t)
	}

	return triggers
}

// ObserveSession checks for exact US cash market RTH open transitions (09:30 ET).
// Safe to call on the 2-second sniper heartbeat for sub-2s RTH open detection.
func (d *MacroEarningsChangeDetector) ObserveSession(now time.Time, session string) *ChangeTrigger {
	d.mu.Lock()
	defer d.mu.Unlock()
	if !d.initialized {
		d.lastSession = session
		return nil
	}
	return d.observeSessionLocked(now, session)
}

func (d *MacroEarningsChangeDetector) observeSessionLocked(now time.Time, session string) *ChangeTrigger {
	if session == "" {
		return nil
	}
	prev := d.lastSession
	d.lastSession = session
	if prev != "" && prev != "RTH" && session == "RTH" {
		if d.allowLocked("session|rth_open", now, 6*time.Hour) {
			return &ChangeTrigger{
				Key:        "session|rth_open",
				Source:     "rth_open",
				Title:      "[美股 RTH 开盘事件] 09:30 ET 现货开盘，触发隔夜财报与宏观跳空 AI 评估",
				Summary:    fmt.Sprintf("美股市场状态由 %s 切换为 RTH 正常交易时段，自动执行一次开盘机会评估。", prev),
				Symbols:    []string{"NVDA/USDT", "TSLA/USDT", "AAPL/USDT", "MSFT/USDT", "COIN/USDT", "MSTR/USDT"},
				Sentiment:  "neutral",
				Urgency:    "high",
				DetectedAt: now,
			}
		}
	}
	return nil
}

func (d *MacroEarningsChangeDetector) allowLocked(key string, now time.Time, cd time.Duration) bool {
	if last, ok := d.cooldowns[key]; ok && now.Sub(last) < cd {
		return false
	}
	d.cooldowns[key] = now
	return true
}

func resolveEarningsSymbols(e models.EarningsEvent) []string {
	if e.CEXSymbol != "" && isDirectCEXEquity(e.Symbol) {
		return []string{e.CEXSymbol}
	}
	return []string{"QQQ/USDT", "NVDA/USDT"}
}

func isDirectCEXEquity(ticker string) bool {
	switch strings.ToUpper(strings.TrimSpace(ticker)) {
	case "NVDA", "TSLA", "AAPL", "MSFT", "COIN", "MSTR", "QQQ", "SPY":
		return true
	default:
		return false
	}
}
