package events

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/prism-trade/backend/internal/ai"
	"github.com/prism-trade/backend/internal/models"
)

// EvaluateCatalystTransition implements the Elastic Event State Machine so both
// early releases/leaks and delayed releases are handled without fixed cutoff blindspots.
func EvaluateCatalystTransition(c models.ScheduledCatalyst, now time.Time) (nextState string, changed bool) {
	preArm := c.PreArmMinutes
	if preArm <= 0 {
		preArm = 30
	}
	grace := c.GraceMinutes
	if grace <= 0 {
		grace = 20
	}

	switch c.State {
	case "SCHEDULED":
		if !now.Before(c.ScheduledAt.Add(-15 * time.Second)) {
			if now.After(c.ScheduledAt.Add(time.Duration(grace) * time.Minute)) {
				return "EXPIRED", true
			}
			return "BURST_WAITING", true
		}
		if !now.Before(c.ScheduledAt.Add(-time.Duration(preArm) * time.Minute)) {
			return "ARMED", true
		}
	case "ARMED":
		if now.After(c.ScheduledAt.Add(time.Duration(grace) * time.Minute)) {
			return "EXPIRED", true
		}
		if !now.Before(c.ScheduledAt.Add(-15 * time.Second)) {
			return "BURST_WAITING", true
		}
	case "BURST_WAITING":
		// Elastic Waiting Window: stays active across delayed releases until grace_minutes expires!
		if now.After(c.ScheduledAt.Add(time.Duration(grace) * time.Minute)) {
			return "EXPIRED", true
		}
	case "TRIGGERED":
		if c.TriggeredAt != nil && now.Sub(*c.TriggeredAt) >= 90*time.Second {
			return "POST_EVENT_AI", true
		}
	case "POST_EVENT_AI":
		if c.TriggeredAt != nil && now.Sub(*c.TriggeredAt) >= 15*time.Minute {
			return "COMPLETED", true
		}
	}
	return c.State, false
}

// MatchNewsToCatalyst matches an incoming real-time free news/8-K/webhook event against active
// or imminent catalysts (even up to 2 hours ahead in case of an early leak!).
func MatchNewsToCatalyst(ev models.LiveNewsEvent, catalysts []models.ScheduledCatalyst, now time.Time) *models.ScheduledCatalyst {
	upperText := strings.ToUpper(ev.Title + " " + ev.Summary)
	for i := range catalysts {
		c := catalysts[i]
		if c.State == "COMPLETED" || c.State == "EXPIRED" || c.State == "TRIGGERED" || c.State == "POST_EVENT_AI" {
			continue
		}
		// Allow early leak match up to 2 hours before scheduled release, and up to grace window after
		if now.Before(c.ScheduledAt.Add(-2 * time.Hour)) {
			continue
		}
		if now.After(c.ScheduledAt.Add(time.Duration(c.GraceMinutes+15) * time.Minute)) {
			continue
		}

		// Direct keyword overlap on catalyst title (e.g., CPI, NFP, ISM, JOLTS, FOMC, NVDA, TSLA)
		if titleMatchesNews(c.Title, c.Category, c.Symbols, upperText, ev.Symbols) {
			cp := c
			return &cp
		}
	}
	return nil
}

func titleMatchesNews(catTitle, category string, catSymbols []string, upperNews string, newsSymbols []string) bool {
	upperCat := strings.ToUpper(catTitle)
	if category == "earnings" {
		for _, sym := range catSymbols {
			base := strings.Split(strings.ToUpper(sym), "/")[0]
			if base == "QQQ" || base == "SPY" {
				continue
			}
			for _, ns := range newsSymbols {
				if strings.EqualFold(ns, sym) {
					if strings.Contains(upperNews, "8-K") || strings.Contains(upperNews, "EARNINGS") ||
						strings.Contains(upperNews, "EPS") || strings.Contains(upperNews, "REVENUE") ||
						strings.Contains(upperNews, "QUARTER") || strings.Contains(upperNews, "GUIDANCE") {
						return true
					}
				}
			}
		}
		return false
	}

	// Macro keyword matching
	macroTokens := []string{"CPI", "PCE", "FOMC", "NON-FARM", "PAYROLL", "UNEMPLOYMENT", "JOLTS", "ISM MANUFACTURING", "ISM SERVICES", "PMI", "GDP", "RETAIL SALES", "POWELL", "HOURLY EARNINGS"}
	for _, tok := range macroTokens {
		if strings.Contains(upperCat, tok) && strings.Contains(upperNews, tok) {
			return true
		}
	}
	return false
}

// GeneratePreArmedPlaybook uses the configured external LLM (or deterministic quant builder fallback)
// at T-30m / T-45m to produce a zero-latency conditional execution playbook ahead of data release.
func GeneratePreArmedPlaybook(
	ctx context.Context,
	aiClient *ai.LLMClient,
	prov *models.AIProvider,
	provKey string,
	cat models.ScheduledCatalyst,
	macroSum models.MacroRegimeSummary,
) models.EventPlaybook {
	basePB := buildDeterministicPlaybook(cat, macroSum)

	if aiClient == nil || prov == nil || prov.ProviderType == "ensemble" || strings.TrimSpace(provKey) == "" {
		return basePB
	}

	sysPrompt := `You are Prism Trade's Event-Driven Macro & Earnings Quant Strategist.
Generate a deterministic Pre-Armed Execution Playbook BEFORE a scheduled macro/earnings release so the execution engine can fire in milliseconds upon data arrival or early-leak market shock without waiting for LLM latency.
Respond ONLY with valid JSON matching:
{"summary_cn":"简明中文作战剧本说明","inverted_metric":boolean,"bullish_condition":"中文做多触发条件","bearish_condition":"中文做空触发条件","bullish_action":"LONG|HOLD","bearish_action":"SHORT|HOLD","suggested_leverage":1.0-4.0,"suggested_size_pct":5.0-15.0,"stop_loss_pct":0.8-3.0,"take_profit_pct":1.5-6.0,"trailing_stop_pct":0.8-2.0,"mm_spread_multiplier":1.5-3.0,"shock_ret_threshold_pct":0.35-1.5,"ofi_z_threshold":1.8-3.5,"surprise_min_pct":1.0-6.0}`

	userPrompt := fmt.Sprintf(
		"Event: %s (Category=%s, Impact=%s)\nScheduledAt: %s\nForecast: %s | Previous: %s\nSymbols: %v\nCurrent Macro Regime: %s (score=%.2f, VIX=%.2f, Fed=%.2f%%, 10Y=%.2f%%, NQ=%+.2f%%)",
		cat.Title, cat.Category, cat.Impact, cat.ScheduledAt.Format(time.RFC3339),
		cat.ForecastStr, cat.PreviousStr, cat.Symbols,
		macroSum.Regime, macroSum.Score, macroSum.VIX, macroSum.FedFundsRate, macroSum.Treasury10Y, macroSum.NQChangePct,
	)

	llmCtx, cancel := context.WithTimeout(ctx, 18*time.Second)
	defer cancel()
	rawJSON, err := aiClient.ChatJSON(llmCtx, prov, provKey, sysPrompt, userPrompt)
	if err != nil {
		return basePB
	}
	var parsed models.EventPlaybook
	if err := json.Unmarshal([]byte(rawJSON), &parsed); err != nil || parsed.SummaryCN == "" {
		return basePB
	}
	// Sanitize guardrails
	if parsed.BullishAction != "LONG" && parsed.BullishAction != "HOLD" {
		parsed.BullishAction = basePB.BullishAction
	}
	if parsed.BearishAction != "SHORT" && parsed.BearishAction != "HOLD" {
		parsed.BearishAction = basePB.BearishAction
	}
	parsed.PreferredSymbols = cat.Symbols
	parsed.SuggestedLeverage = clamp(parsed.SuggestedLeverage, 1.0, 4.0, basePB.SuggestedLeverage)
	parsed.SuggestedSizePct = clamp(parsed.SuggestedSizePct, 4.0, 15.0, basePB.SuggestedSizePct)
	parsed.StopLossPct = clamp(parsed.StopLossPct, 0.7, 3.5, basePB.StopLossPct)
	parsed.TakeProfitPct = clamp(parsed.TakeProfitPct, 1.4, 7.0, basePB.TakeProfitPct)
	parsed.TrailingStopPct = clamp(parsed.TrailingStopPct, 0.6, 2.5, basePB.TrailingStopPct)
	parsed.MMSpreadMultiplier = clamp(parsed.MMSpreadMultiplier, 1.4, 3.5, basePB.MMSpreadMultiplier)
	parsed.ShockRetThresholdPct = clamp(parsed.ShockRetThresholdPct, 0.35, 1.8, basePB.ShockRetThresholdPct)
	parsed.OFIZThreshold = clamp(parsed.OFIZThreshold, 1.6, 3.5, basePB.OFIZThreshold)
	parsed.SurpriseMinPct = clamp(parsed.SurpriseMinPct, 1.0, 8.0, basePB.SurpriseMinPct)
	parsed.ModelName = prov.ModelName
	parsed.GeneratedAt = time.Now()
	return parsed
}

func buildDeterministicPlaybook(cat models.ScheduledCatalyst, macroSum models.MacroRegimeSummary) models.EventPlaybook {
	inverted := IsInvertedMacroIndicator(cat.Title)
	lev := 3.0
	if macroSum.VIX >= 24.0 || cat.Impact == "High" {
		lev = 2.5
	}
	mmMult := 1.8
	if cat.Impact == "High" || cat.Category == "earnings" {
		mmMult = 2.2
	}
	shockThresh := 0.55
	surpriseMin := 2.0
	if cat.Category == "earnings" {
		shockThresh = 0.85
		surpriseMin = 4.0
	}

	fcText := cat.ForecastStr
	if fcText == "" {
		fcText = "市场一致预期"
	}

	var bullCond, bearCond string
	if inverted {
		bullCond = fmt.Sprintf("实际值低于预期 (%s) >= %.1f%%（通胀/失业降温，利多风险资产），或盘口向上放量突破 >= +%.2f%% 且 OFI_Z >= +2.2", fcText, surpriseMin, shockThresh)
		bearCond = fmt.Sprintf("实际值高于预期 (%s) >= %.1f%%（紧缩升温，利空估值），或盘口向下放量跌破 <= -%.2f%% 且 OFI_Z <= -2.2", fcText, surpriseMin, shockThresh)
	} else {
		bullCond = fmt.Sprintf("实际值高于预期 (%s) >= %.1f%%（业绩/景气超预期），或盘口向上放量突破 >= +%.2f%% 且 OFI_Z >= +2.2", fcText, surpriseMin, shockThresh)
		bearCond = fmt.Sprintf("实际值低于预期 (%s) >= %.1f%%（业绩/景气不及预期），或盘口向下放量跌破 <= -%.2f%% 且 OFI_Z <= -2.2", fcText, surpriseMin, shockThresh)
	}

	summary := fmt.Sprintf(
		"【战前预演剧本已就绪】目标事件「%s」，影响级别 %s，弹性守候窗 +%d 分钟（防提前泄露与延迟公布）。战前自动将相关标的 HFT 做市价差拉宽 %.1fx 防止被知情单扫穿；一旦 Webhook/SEC 8-K/Tree News 送达实际值或盘口出现 >= %.2f%% 脉冲 + OFI 共振，毫秒级执行预设单并挂 %.1f%% 移动止损，90 秒后二次唤醒 AI 确认 PEAD 趋势或反手。",
		cat.Title, cat.Impact, cat.GraceMinutes, mmMult, shockThresh, 1.2,
	)

	return models.EventPlaybook{
		SummaryCN:            summary,
		InvertedMetric:       inverted,
		BullishCondition:     bullCond,
		BearishCondition:     bearCond,
		BullishAction:        "LONG",
		BearishAction:        "SHORT",
		PreferredSymbols:     append([]string(nil), cat.Symbols...),
		SuggestedLeverage:    lev,
		SuggestedSizePct:     8.0,
		StopLossPct:          1.6,
		TakeProfitPct:        3.6,
		TrailingStopPct:      1.2,
		MMSpreadMultiplier:   mmMult,
		ShockRetThresholdPct: shockThresh,
		OFIZThreshold:        2.2,
		SurpriseMinPct:       surpriseMin,
		ModelName:            "prism-event-playbook-v1",
		GeneratedAt:          time.Now(),
	}
}

// ==================== EARLY-LEAK & MARKET SHOCK DETECTOR ====================

type priceSample struct {
	price float64
	ts    time.Time
}

type ShockDetector struct {
	mu          sync.Mutex
	history     map[string][]priceSample
	lastShockAt map[string]time.Time
}

func NewShockDetector() *ShockDetector {
	return &ShockDetector{
		history:     make(map[string][]priceSample),
		lastShockAt: make(map[string]time.Time),
	}
}

// ObserveAndCheck records a live price sample and checks whether a compound microstructure shock
// (rapid 30s price jump + strong Leader OFI or spread blowout) occurred — catching early leaks
// and unscheduled black swans with 0ms news lag.
func (d *ShockDetector) ObserveAndCheck(symbol string, midPrice, ofiZ, spreadBps, retThreshPct, ofiThresh float64) (shocked bool, side string, movePct float64, detail string) {
	if midPrice <= 0 {
		return false, "HOLD", 0, ""
	}
	sym := strings.ToUpper(strings.TrimSpace(symbol))
	now := time.Now()

	d.mu.Lock()
	defer d.mu.Unlock()

	hist := append(d.history[sym], priceSample{price: midPrice, ts: now})
	// Retain last 90 seconds of samples
	cutoff := now.Add(-90 * time.Second)
	trimIdx := 0
	for trimIdx < len(hist) && hist[trimIdx].ts.Before(cutoff) {
		trimIdx++
	}
	hist = hist[trimIdx:]
	d.history[sym] = hist

	if len(hist) < 2 {
		return false, "HOLD", 0, ""
	}
	// Reference price ~20-45 seconds ago (earliest available within window)
	ref := hist[0]
	if ref.price <= 0 || now.Sub(ref.ts) < 6*time.Second {
		return false, "HOLD", 0, ""
	}
	movePct = ((midPrice - ref.price) / ref.price) * 100.0
	if retThreshPct <= 0 {
		retThreshPct = 0.60
	}
	if ofiThresh <= 0 {
		ofiThresh = 2.2
	}

	absMove := math.Abs(movePct)
	ofiConfirmed := math.Abs(ofiZ) >= ofiThresh && ((movePct > 0 && ofiZ > 0) || (movePct < 0 && ofiZ < 0))
	extremeMove := absMove >= retThreshPct*1.65

	if absMove >= retThreshPct && (ofiConfirmed || extremeMove) {
		if last, ok := d.lastShockAt[sym]; ok && now.Sub(last) < 3*time.Minute {
			return false, "HOLD", movePct, ""
		}
		d.lastShockAt[sym] = now
		side = "LONG"
		if movePct < 0 {
			side = "SHORT"
		}
		detail = fmt.Sprintf("盘口异动触发: %s 在 %ds 内急动 %+.2f%% ($%.4f -> $%.4f), Leader OFI_Z=%+.2f, 点差 %.2fbps",
			sym, int(now.Sub(ref.ts).Seconds()), movePct, ref.price, midPrice, ofiZ, spreadBps)
		return true, side, math.Round(movePct*100) / 100, detail
	}
	return false, "HOLD", math.Round(movePct*100) / 100, ""
}

func clamp(v, lo, hi, fallback float64) float64 {
	if v <= 0 || math.IsNaN(v) {
		return fallback
	}
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return math.Round(v*100) / 100
}
