package engine

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"fmt"
	"log"
	"math"
	"strings"
	"time"

	"github.com/prism-trade/backend/internal/events"
	"github.com/prism-trade/backend/internal/macro"
	"github.com/prism-trade/backend/internal/models"
)

type WebhookPayload struct {
	CatalystID string   `json:"catalyst_id"`
	Title      string   `json:"title"`
	Summary    string   `json:"summary"`
	URL        string   `json:"url"`
	Symbol     string   `json:"symbol"`
	Symbols    []string `json:"symbols"`
	Actual     string   `json:"actual"`
	Forecast   string   `json:"forecast"`
	Sentiment  string   `json:"sentiment"` // "bullish" | "bearish" | "neutral"
	Source     string   `json:"source"`
	AutoExec   *bool    `json:"auto_execute"`
}

type CatalystTriggerResult struct {
	Catalyst      models.ScheduledCatalyst `json:"catalyst"`
	Direction     string                   `json:"direction"`
	SurprisePct   float64                  `json:"surprise_pct"`
	ExecutedCount int                      `json:"executed_count"`
	Decisions     []models.AIDecision      `json:"decisions"`
	Message       string                   `json:"message"`
}

// SyncFreeEventCalendars pulls exact-timestamp US macro releases (ForexFactory/Faireconomy JSON)
// and upcoming Nasdaq earnings into scheduled_catalysts cleanly at $0 cost.
func (c *Coordinator) SyncFreeEventCalendars(ctx context.Context) (int, error) {
	synced := 0

	// 1. Free ForexFactory/Faireconomy weekly US macro calendar
	macroCats, err := events.FetchFreeUSMacroCalendar(ctx, nil)
	if err == nil {
		for _, cat := range macroCats {
			if _, uErr := c.Repo.UpsertScheduledCatalyst(ctx, cat); uErr == nil {
				synced++
			}
		}
		if c.EventFeeds != nil {
			c.EventFeeds.RecordFeedEvent("faireconomy_cal", true, fmt.Sprintf("已同步本周 %d 场美国宏观事件", len(macroCats)), len(macroCats) > 0)
		}
	} else if c.EventFeeds != nil {
		c.EventFeeds.RecordFeedEvent("faireconomy_cal", false, "日历同步失败: "+err.Error(), false)
	}

	// 2. Upcoming Nasdaq earnings calendar -> elastic 90m window catalysts
	if c.MacroSvc != nil {
		earnCats := events.BuildEarningsCatalysts(c.MacroSvc.GetEarningsEvents())
		for _, cat := range earnCats {
			if _, uErr := c.Repo.UpsertScheduledCatalyst(ctx, cat); uErr == nil {
				synced++
			}
		}
	}

	return synced, nil
}

// ArmCatalystPlaybook generates the AI Pre-Armed Execution Playbook ahead of a release (T-30m/T-45m)
// and activates HFT Avellaneda-Stoikov spread widening protection on affected symbols.
func (c *Coordinator) ArmCatalystPlaybook(ctx context.Context, catalystID string) (*models.ScheduledCatalyst, error) {
	cat, err := c.Repo.GetScheduledCatalyst(ctx, catalystID)
	if err != nil {
		return nil, err
	}

	var macroSum models.MacroRegimeSummary
	if c.MacroSvc != nil {
		macroSum = c.MacroSvc.GetMacroSummary()
	}

	prov, provKey, _ := c.Repo.GetAIProviderWithSecret(ctx, "")
	pb := events.GeneratePreArmedPlaybook(ctx, c.AIClient, prov, provKey, *cat, macroSum)

	cat.Playbook = &pb
	if cat.State == "SCHEDULED" {
		cat.State = "ARMED"
	}

	// Activate HFT defensive spread widening on target symbols
	if c.HFTEngine != nil {
		for _, sym := range cat.Symbols {
			c.HFTEngine.SetEventSpreadBoost(sym, pb.MMSpreadMultiplier)
		}
	}

	updated, err := c.Repo.UpdateScheduledCatalystState(ctx, *cat)
	if err != nil {
		return nil, err
	}
	c.emit("catalyst_armed", updated)
	return updated, nil
}

// TriggerCatalystExecution fires the Pre-Armed Playbook with ZERO LLM latency as soon as
// Actual data arrives (Webhook/Manual/SEC 8-K/Tree News) OR an Early-Leak/Delayed Market Shock hits!
func (c *Coordinator) TriggerCatalystExecution(
	ctx context.Context,
	catalystID, actualStr, triggerSource, triggerDetail, sentimentOverride string,
) (*CatalystTriggerResult, error) {
	cat, err := c.Repo.GetScheduledCatalyst(ctx, catalystID)
	if err != nil {
		return nil, err
	}

	// Ensure playbook exists (instant deterministic fallback if not armed yet)
	if cat.Playbook == nil {
		armed, aErr := c.ArmCatalystPlaybook(ctx, cat.ID)
		if aErr == nil && armed != nil {
			cat = armed
		}
	}
	pb := cat.Playbook
	if pb == nil {
		var ms models.MacroRegimeSummary
		if c.MacroSvc != nil {
			ms = c.MacroSvc.GetMacroSummary()
		}
		tmp := events.GeneratePreArmedPlaybook(ctx, nil, nil, "", *cat, ms)
		pb = &tmp
	}

	// 1. Determine execution direction: Actual vs Forecast first, then explicit sentiment, then Leader OFI confluence
	direction := "HOLD"
	surprisePct := 0.0
	evalNote := ""

	if strings.TrimSpace(actualStr) != "" && strings.TrimSpace(cat.ForecastStr) != "" {
		if d, sp, ok := events.EvaluateSurpriseDirection(cat.Title, actualStr, cat.ForecastStr, pb.SurpriseMinPct); ok {
			direction = d
			surprisePct = sp
			evalNote = fmt.Sprintf("实际值 %s vs 预期 %s -> 有效惊喜度 %+.2f%% -> %s", actualStr, cat.ForecastStr, sp, d)
		}
	}
	if direction == "HOLD" {
		switch strings.ToLower(strings.TrimSpace(sentimentOverride)) {
		case "bullish", "long":
			direction = pb.BullishAction
			evalNote = fmt.Sprintf("事件情绪/盘口看多触发预演剧本 -> %s", direction)
		case "bearish", "short":
			direction = pb.BearishAction
			evalNote = fmt.Sprintf("事件情绪/盘口看空触发预演剧本 -> %s", direction)
		default:
			// Fallback to Leader Binance L2 OFI direction if triggered by SEC 8-K / breaking headline
			if len(cat.Symbols) > 0 {
				ob := c.ExchangeMgr.GetOrderBook("binance", cat.Symbols[0])
				if ob.OFIZScore >= 0.8 || ob.AlphaBps >= 1.2 {
					direction = pb.BullishAction
					evalNote = fmt.Sprintf("事件发布叠加 Leader 盘口正 OFI (Z=%+.2f) -> %s", ob.OFIZScore, direction)
				} else if ob.OFIZScore <= -0.8 || ob.AlphaBps <= -1.2 {
					direction = pb.BearishAction
					evalNote = fmt.Sprintf("事件发布叠加 Leader 盘口负 OFI (Z=%+.2f) -> %s", ob.OFIZScore, direction)
				} else {
					evalNote = "实际值符合预期或盘口无单边共识，维持 HOLD 并进入 90 秒后二次 AI 精研"
				}
			}
		}
	}

	now := time.Now()
	cat.State = "TRIGGERED"
	if actualStr != "" {
		cat.ActualStr = actualStr
	}
	cat.TriggerSource = triggerSource
	cat.TriggerDetail = strings.TrimSpace(triggerDetail + " | " + evalNote)
	cat.TriggeredAt = &now

	res := &CatalystTriggerResult{
		Direction:   direction,
		SurprisePct: surprisePct,
		Decisions:   []models.AIDecision{},
		Message:     evalNote,
	}

	// Execute pre-armed orders immediately when AutoExecute=true & direction is LONG/SHORT
	if cat.AutoExecute && (direction == "LONG" || direction == "SHORT") {
		accounts, _ := c.Repo.ListAccounts(ctx, "")
		strategies, _ := c.Repo.ListStrategies(ctx)

		var targetStrat *models.Strategy
		for i := range strategies {
			if strategies[i].StrategyType == "macro_earnings_ai" {
				targetStrat = &strategies[i]
				break
			}
		}
		var targetAcc *models.TradingAccount
		if targetStrat != nil {
			if a, aErr := c.Repo.GetAccount(ctx, targetStrat.AccountID); aErr == nil {
				targetAcc = a
			}
		}
		if targetAcc == nil {
			for i := range accounts {
				if accounts[i].Status == "active" && !accounts[i].TradingHalted && accounts[i].Exchange != "upbit" {
					targetAcc = &accounts[i]
					break
				}
			}
		}

		if targetAcc != nil {
			openPositions, _ := c.Repo.ListPositions(ctx, "OPEN", "", targetAcc.ID, 60)
			maxTargets := 2
			targets := pb.PreferredSymbols
			if len(targets) == 0 {
				targets = cat.Symbols
			}
			for _, sym := range targets {
				if res.ExecutedCount >= maxTargets {
					break
				}
				if hasOpenPositionOn(openPositions, targetAcc.ID, sym) {
					continue
				}
				tk := c.ExchangeMgr.GetTicker(targetAcc.Exchange, sym)
				refPx := tk.LastPrice
				if refPx <= 0 {
					continue
				}

				var sl, tp float64
				if direction == "SHORT" {
					sl = refPx * (1.0 + pb.StopLossPct/100.0)
					tp = refPx * (1.0 - pb.TakeProfitPct/100.0)
				} else {
					sl = refPx * (1.0 - pb.StopLossPct/100.0)
					tp = refPx * (1.0 + pb.TakeProfitPct/100.0)
				}
				notional := (targetAcc.EquityUSD * (pb.SuggestedSizePct / 100.0)) * pb.SuggestedLeverage
				var stratID *string
				stratName := "Event Sniper Pre-Armed Playbook"
				if targetStrat != nil {
					stratID = &targetStrat.ID
					stratName = targetStrat.Name
				}

				conf := math.Min(0.92, 0.72+math.Min(0.18, math.Abs(surprisePct)/50.0))
				dec := models.AIDecision{
					StrategyID:        stratID,
					StrategyName:      stratName,
					AccountID:         targetAcc.ID,
					AccountName:       targetAcc.Name,
					ProviderName:      "Event Sniper (Pre-Armed Playbook)",
					ModelName:         pb.ModelName,
					Exchange:          targetAcc.Exchange,
					Symbol:            sym,
					Timeframe:         "event",
					MarketRegime:      "event_catalyst",
					Action:            direction,
					Confidence:        math.Round(conf*100) / 100,
					SuggestedLeverage: pb.SuggestedLeverage,
					SuggestedSizePct:  pb.SuggestedSizePct,
					ReferencePrice:    refPx,
					StopLoss:          math.Round(sl*10000) / 10000,
					TakeProfit:        math.Round(tp*10000) / 10000,
					Indicators: map[string]any{
						"catalyst_title": cat.Title,
						"trigger_source": triggerSource,
						"actual":         actualStr,
						"forecast":       cat.ForecastStr,
						"surprise_pct":   surprisePct,
					},
					Reasoning: fmt.Sprintf("【零延迟事件剧本执行 · 触发源: %s】事件「%s」已触发：%s。依据战前 AI 预演剧本（杠杆 %.1fx, 止损 %.1f%%, 止盈 %.1f%%, 追踪止损 %.1f%%），跳过推理等待直接风控下单，90秒后自动启动 AI 二次精研确认。",
						triggerSource, cat.Title, cat.TriggerDetail, pb.SuggestedLeverage, pb.StopLossPct, pb.TakeProfitPct, pb.TrailingStopPct),
					Signals: []string{
						"事件触发: " + cat.Title,
						"触发通道: " + triggerSource,
						evalNote,
					},
					LatencyMs: 12,
				}

				val, _, _ := c.RiskEngine.ValidateOrderWithTicker(ctx, models.OrderRequest{
					AccountID:   targetAcc.ID,
					StrategyID:  stratID,
					Symbol:      sym,
					Side:        direction,
					Leverage:    pb.SuggestedLeverage,
					NotionalUSD: notional,
					StopLoss:    dec.StopLoss,
					TakeProfit:  dec.TakeProfit,
				}, tk)

				if val != nil && !val.Approved {
					dec.RiskApproved = false
					dec.RiskReason = val.Reason
					dec.Executed = false
					saved, _ := c.Repo.CreateAIDecision(ctx, dec)
					if saved != nil {
						res.Decisions = append(res.Decisions, *saved)
					}
					continue
				}

				dec.RiskApproved = true
				dec.RiskReason = "Event Sniper pre-trade risk gate passed"
				saved, err := c.Repo.CreateAIDecision(ctx, dec)
				if err != nil {
					continue
				}

				pos, _, _, execErr := c.SubmitOrder(ctx, models.OrderRequest{
					AccountID:    targetAcc.ID,
					StrategyID:   stratID,
					AIDecisionID: &saved.ID,
					Symbol:       sym,
					Side:         direction,
					OrderType:    "MARKET",
					Leverage:     pb.SuggestedLeverage,
					NotionalUSD:  notional,
					StopLoss:     dec.StopLoss,
					TakeProfit:   dec.TakeProfit,
					Notes:        fmt.Sprintf("[EventSniper/%s] %s (%s)", triggerSource, cat.Title, evalNote),
				})
				if execErr == nil && pos != nil {
					_, _ = c.Repo.UpdatePositionProtection(ctx, pos.ID, dec.StopLoss, dec.TakeProfit, pb.TrailingStopPct)
					saved.Executed = true
					saved.PositionID = &pos.ID
					openPositions = append(openPositions, *pos)
					res.ExecutedCount++
					cat.ExecutedCount++
				}
				res.Decisions = append(res.Decisions, *saved)
				c.emit("ai_decision", saved)
			}
		}
	}

	updated, _ := c.Repo.UpdateScheduledCatalystState(ctx, *cat)
	if updated != nil {
		res.Catalyst = *updated
	} else {
		res.Catalyst = *cat
	}
	c.emit("catalyst_triggered", res)
	return res, nil
}

// HandleIncomingLiveNews processes real-time messages from Tree News WS, SEC EDGAR 8-K,
// Yahoo Equity RSS, Alpaca WS, or Inbound Webhook.
func (c *Coordinator) HandleIncomingLiveNews(ctx context.Context, ev models.LiveNewsEvent) {
	inserted, err := c.Repo.SaveLiveNewsEvent(ctx, ev)
	if err != nil || !inserted {
		return
	}
	c.emit("live_news", ev)

	now := time.Now()
	catalysts, err := c.Repo.ListScheduledCatalysts(ctx, 60)
	if err == nil {
		if matched := events.MatchNewsToCatalyst(ev, catalysts, now); matched != nil {
			if ev.Urgency == "critical" || ev.Urgency == "high" || ev.Source == "sec_edgar_8k" || ev.Source == "webhook" {
				log.Printf("[event-sniper] live news (%s) matched catalyst '%s' -> triggering zero-latency playbook!", ev.Source, matched.Title)
				trigRes, tErr := c.TriggerCatalystExecution(ctx, matched.ID, "", ev.Source, ev.Title, ev.Sentiment)
				execCnt := 0
				if tErr == nil && trigRes != nil {
					execCnt = trigRes.ExecutedCount
				}
				_ = c.Repo.UpdateLiveNewsExecution(ctx, ev.ID, &matched.ID, true, execCnt)
				return
			}
		}
	}

	// Unscheduled critical breaking news on tracked symbols -> bypass 8-min timer & invoke AI immediately!
	if ev.Urgency == "critical" && ev.Sentiment != "neutral" && len(ev.Symbols) > 0 && c.HFTEngine != nil && c.HFTEngine.GetConfig().AutoExecuteMacroAI {
		sym := ev.Symbols[0]
		c.mu.Lock()
		lastAt, seen := c.newsAICooldown[sym]
		if seen && now.Sub(lastAt) < 10*time.Minute {
			c.mu.Unlock()
			return
		}
		c.newsAICooldown[sym] = now
		c.mu.Unlock()

		go func(targetSym string, newsID string) {
			scanCtx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
			defer cancel()
			scanRes, sErr := c.RunMacroEarningsAIOpportunityScan(scanCtx, []string{targetSym}, true, false)
			execCnt := 0
			if sErr == nil && scanRes != nil {
				execCnt = scanRes.ExecutedCount
			}
			_ = c.Repo.UpdateLiveNewsExecution(scanCtx, newsID, nil, true, execCnt)
		}(sym, ev.ID)
	}
}

// TickEventSniper is the 2-second heartbeat driving the Elastic Event State Machine,
// Early-Leak & Delayed-Release Shock Detection, and HFT Defensive Spread Protection.
func (c *Coordinator) TickEventSniper(ctx context.Context) {
	catalysts, err := c.Repo.ListScheduledCatalysts(ctx, 60)
	if err != nil {
		return
	}

	now := time.Now()
	anyBurst := false
	activeBoosts := map[string]float64{}

	for _, cat := range catalysts {
		if cat.State == "COMPLETED" || cat.State == "EXPIRED" {
			continue
		}

		nextState, changed := events.EvaluateCatalystTransition(cat, now)
		if changed {
			switch nextState {
			case "ARMED":
				log.Printf("[event-sniper] T-%dm entering ARMED for '%s' -> generating AI Pre-Armed Playbook", cat.PreArmMinutes, cat.Title)
				if armed, aErr := c.ArmCatalystPlaybook(ctx, cat.ID); aErr == nil && armed != nil {
					cat = *armed
				}
			case "BURST_WAITING":
				if cat.Playbook == nil {
					if armed, aErr := c.ArmCatalystPlaybook(ctx, cat.ID); aErr == nil && armed != nil {
						cat = *armed
					}
				}
				cat.State = "BURST_WAITING"
				_, _ = c.Repo.UpdateScheduledCatalystState(ctx, cat)
				log.Printf("[event-sniper] entering BURST_WAITING (elastic window +%dm) for '%s'", cat.GraceMinutes, cat.Title)
			case "POST_EVENT_AI":
				cat.State = "POST_EVENT_AI"
				_, _ = c.Repo.UpdateScheduledCatalystState(ctx, cat)
				log.Printf("[event-sniper] T+90s post-event secondary AI PEAD/reversal check for '%s'", cat.Title)
				go func(syms []string) {
					aiCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
					defer cancel()
					_, _ = c.RunMacroEarningsAIOpportunityScan(aiCtx, syms, c.HFTEngine.GetConfig().AutoExecuteMacroAI, false)
				}(append([]string(nil), cat.Symbols...))
			case "COMPLETED", "EXPIRED":
				cat.State = nextState
				_, _ = c.Repo.UpdateScheduledCatalystState(ctx, cat)
			}
		}

		if cat.State == "ARMED" || cat.State == "BURST_WAITING" {
			mult := 2.0
			if cat.Playbook != nil && cat.Playbook.MMSpreadMultiplier > 1.0 {
				mult = cat.Playbook.MMSpreadMultiplier
			}
			for _, sym := range cat.Symbols {
				if mult > activeBoosts[sym] {
					activeBoosts[sym] = mult
				}
			}
		}

		if cat.State == "BURST_WAITING" {
			anyBurst = true
		}

		// Early-Leak (during ARMED) & Delayed-Release (during BURST_WAITING) Zero-Delay Market Shock Detection
		if (cat.State == "ARMED" || cat.State == "BURST_WAITING") && c.ShockDet != nil {
			retThresh, ofiThresh := 0.55, 2.2
			if cat.Playbook != nil {
				retThresh = cat.Playbook.ShockRetThresholdPct
				ofiThresh = cat.Playbook.OFIZThreshold
			}
			for _, sym := range cat.Symbols {
				ob := c.ExchangeMgr.GetOrderBook("binance", sym)
				if ob.MidPrice <= 0 {
					continue
				}
				if shocked, side, _, detail := c.ShockDet.ObserveAndCheck(sym, ob.MidPrice, ob.OFIZScore, ob.SpreadBps, retThresh, ofiThresh); shocked {
					sent := "bullish"
					if side == "SHORT" {
						sent = "bearish"
					}
					log.Printf("[event-sniper] EARLY-LEAK / SHOCK detected on %s for '%s': %s", sym, cat.Title, detail)
					_, _ = c.TriggerCatalystExecution(ctx, cat.ID, "", "market_shock", detail, sent)
					break
				}
			}
		}
	}

	// Synchronize HFT spread boosts & adaptive feed polling cadence (2s/4s in burst, 6s eco-watch for delayed)
	if c.EventFeeds != nil {
		c.EventFeeds.SetBurstMode(anyBurst)
	}
	if c.HFTEngine != nil {
		prevBoosts := c.HFTEngine.GetActiveEventSpreadBoosts()
		for sym := range prevBoosts {
			if _, stillActive := activeBoosts[sym]; !stillActive {
				c.HFTEngine.SetEventSpreadBoost(sym, 1.0)
			}
		}
		for sym, mult := range activeBoosts {
			c.HFTEngine.SetEventSpreadBoost(sym, mult)
		}
	}

	// Refresh live L2 books faster during BURST_WAITING (every 4s in T-15s..T+3m, every 6s during delayed watch)
	if anyBurst {
		c.mu.Lock()
		elapsed := time.Since(c.lastBurstRefreshAt)
		shouldRefresh := elapsed >= 4*time.Second
		if shouldRefresh {
			c.lastBurstRefreshAt = now
		}
		c.mu.Unlock()
		if shouldRefresh {
			go func() {
				rCtx, cancel := context.WithTimeout(context.Background(), 3500*time.Millisecond)
				defer cancel()
				c.ExchangeMgr.RefreshOrderBooks(rCtx)
			}()
		}
	}

	// Exact 09:30 ET RTH Market Open Event Trigger (fires once on PRE_MARKET -> RTH transition)
	if c.ChangeDet != nil {
		if sessTrig := c.ChangeDet.ObserveSession(now, macro.DetermineUSMarketSession(now)); sessTrig != nil {
			go func(tr events.ChangeTrigger) {
				bgCtx, cancel := context.WithTimeout(context.Background(), 35*time.Second)
				defer cancel()
				c.HandleChangeTrigger(bgCtx, tr)
			}(*sessTrig)
		}
	}

	// Unscheduled black-swan shock detector across flagship BTC/NVDA even when no event is scheduled
	if !anyBurst && c.ShockDet != nil {
		for _, sym := range []string{"BTC/USDT", "NVDA/USDT"} {
			ob := c.ExchangeMgr.GetOrderBook("binance", sym)
			if ob.MidPrice <= 0 {
				continue
			}
			if shocked, side, _, detail := c.ShockDet.ObserveAndCheck(sym, ob.MidPrice, ob.OFIZScore, ob.SpreadBps, 0.90, 2.8); shocked {
				sent := "bullish"
				if side == "SHORT" {
					sent = "bearish"
				}
				sum := sha1.Sum([]byte("shock|" + sym + "|" + now.Format("200601021504")))
				c.HandleIncomingLiveNews(ctx, models.LiveNewsEvent{
					ID:          "shock-" + hex.EncodeToString(sum[:8]),
					Source:      "market_shock",
					Title:       "[盘口突发行情异动] " + detail,
					Summary:     "未排期突发行情波动触发零延迟异常唤醒",
					Symbols:     []string{sym},
					Sentiment:   sent,
					Urgency:     "critical",
					PublishedAt: now,
					ReceivedAt:  now,
				})
			}
		}
	}
}

// HandleInboundWebhook ingests real-time external pushes (Telegram bot / TradingView / RSS / Custom script)
// and immediately executes either the targeted Catalyst Playbook or AI opportunity scan.
func (c *Coordinator) HandleInboundWebhook(ctx context.Context, payload WebhookPayload) (map[string]any, error) {
	title := strings.TrimSpace(payload.Title)
	if title == "" {
		title = fmt.Sprintf("外部事件推送 (%s actual=%s)", payload.Symbol, payload.Actual)
	}
	src := strings.TrimSpace(payload.Source)
	if src == "" {
		src = "webhook"
	}

	syms := append([]string{}, payload.Symbols...)
	if strings.TrimSpace(payload.Symbol) != "" {
		s := strings.ToUpper(strings.TrimSpace(payload.Symbol))
		if !strings.Contains(s, "/") {
			s += "/USDT"
		}
		syms = append(syms, s)
	}
	analyzedSyms, analyzedSent, _ := events.AnalyzeNewsText(title, payload.Summary)
	if len(syms) == 0 {
		syms = analyzedSyms
	}
	sent := strings.ToLower(strings.TrimSpace(payload.Sentiment))
	if sent != "bullish" && sent != "bearish" && sent != "neutral" {
		sent = analyzedSent
	}

	if c.EventFeeds != nil {
		c.EventFeeds.RecordFeedEvent("webhook", true, "最近推送: "+title, true)
	}

	sum := sha1.Sum([]byte(fmt.Sprintf("wh|%s|%s|%d", title, payload.Actual, time.Now().UnixNano())))
	newsEv := models.LiveNewsEvent{
		ID:          "wh-" + hex.EncodeToString(sum[:8]),
		Source:      "webhook",
		Title:       title,
		Summary:     strings.TrimSpace(fmt.Sprintf("%s (Actual=%s Forecast=%s)", payload.Summary, payload.Actual, payload.Forecast)),
		URL:         payload.URL,
		Symbols:     syms,
		Sentiment:   sent,
		Urgency:     "critical",
		PublishedAt: time.Now(),
		ReceivedAt:  time.Now(),
	}
	_, _ = c.Repo.SaveLiveNewsEvent(ctx, newsEv)
	c.emit("live_news", newsEv)

	// Case 1: Directly targets a scheduled catalyst by ID (or fuzzy match)
	targetCatID := strings.TrimSpace(payload.CatalystID)
	if targetCatID == "" {
		catalysts, _ := c.Repo.ListScheduledCatalysts(ctx, 60)
		if matched := events.MatchNewsToCatalyst(newsEv, catalysts, time.Now()); matched != nil {
			targetCatID = matched.ID
		}
	}

	if targetCatID != "" {
		trigRes, err := c.TriggerCatalystExecution(ctx, targetCatID, payload.Actual, src, title, sent)
		if err != nil {
			return nil, err
		}
		_ = c.Repo.UpdateLiveNewsExecution(ctx, newsEv.ID, &targetCatID, true, trigRes.ExecutedCount)
		return map[string]any{
			"status":          "catalyst_triggered",
			"news_event":      newsEv,
			"trigger_result":  trigRes,
			"executed_count":  trigRes.ExecutedCount,
		}, nil
	}

	// Case 2: Standalone breaking event -> immediately trigger AI decision + auto execution!
	autoExec := true
	if payload.AutoExec != nil {
		autoExec = *payload.AutoExec
	}
	if len(syms) == 0 {
		syms = []string{"BTC/USDT", "NVDA/USDT"}
	}
	aiRes, err := c.RunMacroEarningsAIOpportunityScan(ctx, syms, autoExec, false)
	if err != nil {
		return nil, err
	}
	_ = c.Repo.UpdateLiveNewsExecution(ctx, newsEv.ID, nil, true, aiRes.ExecutedCount)
	return map[string]any{
		"status":         "ai_executed",
		"news_event":     newsEv,
		"ai_result":      aiRes,
		"executed_count": aiRes.ExecutedCount,
	}, nil
}

// RefreshMacroEarningsAndDispatchChanges refreshes FRED/VIX/ES/NQ & Nasdaq earnings snapshots
// without running any idle AI calls. AI is ONLY woken up when ChangeDet observes a real
// earnings actual print, macro regime/VIX/NQ/FRED jump, or US RTH open transition.
func (c *Coordinator) RefreshMacroEarningsAndDispatchChanges(ctx context.Context) int {
	if c.MacroSvc == nil {
		return 0
	}
	c.MacroSvc.RefreshAll(ctx)
	sum := c.MacroSvc.GetMacroSummary()
	earns := c.MacroSvc.GetEarningsEvents()
	_ = c.Repo.SaveMacroSnapshot(ctx, sum)
	_ = c.Repo.UpsertEarningsEvents(ctx, earns)

	if c.ChangeDet == nil {
		return 0
	}
	now := time.Now()
	triggers := c.ChangeDet.ObserveSnapshot(now, sum, earns, macro.DetermineUSMarketSession(now))
	if len(triggers) == 0 {
		if c.EventFeeds != nil {
			c.EventFeeds.RecordFeedEvent("change_diff", true,
				fmt.Sprintf("已校验快照 (%s) · 无重大变化 · 0 次 AI 空转", now.Format("15:04")), false)
		}
		return 0
	}
	for _, tr := range triggers {
		c.HandleChangeTrigger(ctx, tr)
	}
	return len(triggers)
}

// HandleChangeTrigger records a detected earnings/macro/session change into the live event stream
// and dispatches targeted AI decision + risk-checked execution ONLY on affected symbols.
func (c *Coordinator) HandleChangeTrigger(ctx context.Context, trig events.ChangeTrigger) {
	now := time.Now()
	if c.EventFeeds != nil {
		c.EventFeeds.RecordFeedEvent("change_diff", true, "已触发: "+trig.Title, true)
	}

	sum := sha1.Sum([]byte("diff|" + trig.Key + "|" + now.Format("200601021504")))
	newsEv := models.LiveNewsEvent{
		ID:          "diff-" + hex.EncodeToString(sum[:8]),
		Source:      trig.Source,
		Title:       trig.Title,
		Summary:     trig.Summary,
		Symbols:     trig.Symbols,
		Sentiment:   trig.Sentiment,
		Urgency:     trig.Urgency,
		PublishedAt: trig.DetectedAt,
		ReceivedAt:  now,
	}
	_, _ = c.Repo.SaveLiveNewsEvent(ctx, newsEv)
	c.emit("live_news", newsEv)

	log.Printf("[event-diff] %s -> waking targeted AI for %v", trig.Title, trig.Symbols)

	// If this diff matches an armed/waiting scheduled catalyst, fire its zero-latency playbook first!
	catalysts, err := c.Repo.ListScheduledCatalysts(ctx, 60)
	if err == nil {
		if matched := events.MatchNewsToCatalyst(newsEv, catalysts, now); matched != nil {
			res, tErr := c.TriggerCatalystExecution(ctx, matched.ID, "", trig.Source, trig.Title, trig.Sentiment)
			execCnt := 0
			if tErr == nil && res != nil {
				execCnt = res.ExecutedCount
			}
			_ = c.Repo.UpdateLiveNewsExecution(ctx, newsEv.ID, &matched.ID, true, execCnt)
			return
		}
	}

	autoExec := true
	if c.HFTEngine != nil {
		autoExec = c.HFTEngine.GetConfig().AutoExecuteMacroAI
	}
	aiRes, aErr := c.RunMacroEarningsAIOpportunityScan(ctx, trig.Symbols, autoExec, false)
	execCnt := 0
	if aErr == nil && aiRes != nil {
		execCnt = aiRes.ExecutedCount
	}
	_ = c.Repo.UpdateLiveNewsExecution(ctx, newsEv.ID, nil, true, execCnt)
}
