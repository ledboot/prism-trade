package engine

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/prism-trade/backend/internal/ai"
	"github.com/prism-trade/backend/internal/config"
	"github.com/prism-trade/backend/internal/db"
	"github.com/prism-trade/backend/internal/events"
	"github.com/prism-trade/backend/internal/exchange"
	"github.com/prism-trade/backend/internal/hft"
	"github.com/prism-trade/backend/internal/indicators"
	"github.com/prism-trade/backend/internal/macro"
	"github.com/prism-trade/backend/internal/models"
	"github.com/prism-trade/backend/internal/risk"
)

type Broadcaster interface {
	Broadcast(event string, data any)
}

type Coordinator struct {
	Repo         *db.Repository
	ExchangeMgr  *exchange.Manager
	RiskEngine   *risk.Engine
	AIClient     *ai.LLMClient
	Hub          Broadcaster
	MacroSvc     *macro.Service
	HFTEngine    *hft.Engine
	EventFeeds   *events.FeedHub
	ShockDet     *events.ShockDetector
	ChangeDet    *events.MacroEarningsChangeDetector
	WebhookToken string

	mu                 sync.Mutex
	symCursor          int
	newsAICooldown     map[string]time.Time
	lastBurstRefreshAt time.Time
}

func NewCoordinator(repo *db.Repository, exMgr *exchange.Manager, riskEng *risk.Engine, aiClient *ai.LLMClient, hub Broadcaster) *Coordinator {
	return &Coordinator{
		Repo:           repo,
		ExchangeMgr:    exMgr,
		RiskEngine:     riskEng,
		AIClient:       aiClient,
		Hub:            hub,
		MacroSvc:       macro.NewService(),
		HFTEngine:      hft.NewEngine(),
		ShockDet:       events.NewShockDetector(),
		ChangeDet:      events.NewMacroEarningsChangeDetector(),
		WebhookToken:   "prism-free-webhook-2026",
		newsAICooldown: make(map[string]time.Time),
	}
}

func (c *Coordinator) emit(event string, data any) {
	if c.Hub != nil {
		c.Hub.Broadcast(event, data)
	}
}

func (c *Coordinator) SubmitOrder(ctx context.Context, req models.OrderRequest) (*models.Position, *models.Trade, *risk.ValidationResult, error) {
	acc, err := c.Repo.GetAccount(ctx, req.AccountID)
	if err != nil {
		return nil, nil, nil, fmt.Errorf("account not found: %w", err)
	}
	if req.Symbol == "" {
		req.Symbol = "BTC/USDT"
	}
	req.Side = strings.ToUpper(strings.TrimSpace(req.Side))
	if req.Side != "LONG" && req.Side != "SHORT" {
		req.Side = "LONG"
	}

	tk := c.ExchangeMgr.GetTicker(acc.Exchange, req.Symbol)
	val, _, err := c.RiskEngine.ValidateOrderWithTicker(ctx, req, tk)
	if err != nil {
		return nil, nil, nil, err
	}
	if !val.Approved {
		c.emit("risk_alert", map[string]any{
			"account_id": acc.ID,
			"symbol":     req.Symbol,
			"rule_code":  val.RuleCode,
			"reason":     val.Reason,
		})
		return nil, nil, val, errors.New(val.Reason)
	}

	creds, _ := c.Repo.GetActiveAccountCredentials(ctx, acc.ID)
	execSide := "BUY"
	posAction := "OPEN_LONG"
	if req.Side == "SHORT" {
		execSide = "SELL"
		posAction = "OPEN_SHORT"
	}

	orderType := strings.ToUpper(strings.TrimSpace(req.OrderType))
	if orderType == "" {
		orderType = "MARKET"
	}
	execRes, err := c.ExchangeMgr.ExecuteOrderWithMode(ctx, acc, creds, req.Symbol, execSide, val.Quantity, orderType, 0)
	if err != nil {
		return nil, nil, val, fmt.Errorf("exchange execution failed: %w", err)
	}

	notional := execRes.FillPrice * execRes.FilledQty
	margin := notional / val.AdjustedLeverage
	notes := req.Notes
	if notes == "" {
		notes = "Quantitative Order Execution"
	}

	pos, tr, err := c.Repo.CreatePositionAndTrade(ctx, models.Position{
		AccountID:        acc.ID,
		StrategyID:       req.StrategyID,
		AIDecisionID:     req.AIDecisionID,
		HedgeGroupID:     req.HedgeGroupID,
		HedgeLegRole:     req.HedgeLegRole,
		Exchange:         acc.Exchange,
		Symbol:           req.Symbol,
		MarketType:       acc.MarketType,
		Side:             req.Side,
		Leverage:         val.AdjustedLeverage,
		Quantity:         execRes.FilledQty,
		EntryPrice:       execRes.FillPrice,
		MarkPrice:        execRes.FillPrice,
		LiquidationPrice: val.LiquidationPrice,
		MarginUsed:       margin,
		NotionalUSD:      notional,
		OpenFee:          execRes.Fee,
		FeesPaid:         execRes.Fee,
		StopLoss:         val.StopLoss,
		TakeProfit:       val.TakeProfit,
		TrailingStopPct:  val.TrailingStopPct,
	}, models.Trade{
		AccountID:       acc.ID,
		StrategyID:      req.StrategyID,
		AIDecisionID:    req.AIDecisionID,
		Exchange:        acc.Exchange,
		ExchangeOrderID: execRes.ExchangeOrderID,
		Symbol:          req.Symbol,
		MarketType:      acc.MarketType,
		Side:            execSide,
		PositionAction:  posAction,
		OrderType:       orderType,
		Quantity:        execRes.FilledQty,
		Price:           execRes.FillPrice,
		NotionalUSD:     notional,
		Fee:             execRes.Fee,
		FeeAsset:        execRes.FeeAsset,
		SlippageBps:     execRes.SlippageBps,
		Mode:            execRes.Mode,
		Notes:           notes,
	})
	if err != nil {
		return nil, nil, val, err
	}

	c.emit("position_opened", pos)
	return pos, tr, val, nil
}

func (c *Coordinator) closeSinglePositionByID(ctx context.Context, posID, reason string) (*models.Position, *models.Trade, error) {
	return c.closeSinglePositionWithMode(ctx, posID, reason, "")
}

func (c *Coordinator) closeSinglePositionWithMode(ctx context.Context, posID, reason, orderType string) (*models.Position, *models.Trade, error) {
	pos, err := c.Repo.GetPosition(ctx, posID)
	if err != nil {
		return nil, nil, err
	}
	if pos.Status != "OPEN" {
		return pos, nil, errors.New("position is already closed")
	}
	acc, err := c.Repo.GetAccount(ctx, pos.AccountID)
	if err != nil {
		return nil, nil, err
	}

	if orderType == "" {
		// Non-emergency unwind of a Delta-neutral funding-arb hedge leg uses passive Maker execution (1 bp, 0 crossing slippage)
		isEmergency := strings.Contains(reason, "EMERGENCY_KILL_SWITCH") || strings.Contains(reason, "强平保护")
		if pos.HedgeGroupID != nil && *pos.HedgeGroupID != "" && !isEmergency {
			orderType = "LIMIT_MAKER"
		} else {
			orderType = "MARKET"
		}
	}

	closeSide := "SELL"
	if pos.Side == "SHORT" {
		closeSide = "BUY"
	}
	creds, _ := c.Repo.GetActiveAccountCredentials(ctx, acc.ID)
	execRes, err := c.ExchangeMgr.ExecuteOrderWithMode(ctx, acc, creds, pos.Symbol, closeSide, pos.Quantity, orderType, 0)
	if err != nil {
		// Fallback to mark price close if live connectivity errors during protective exit
		px := c.ExchangeMgr.GetPrice(pos.Exchange, pos.Symbol)
		feeRate := 0.0004
		modeStr := acc.Mode
		if orderType == "LIMIT_MAKER" {
			feeRate = 0.0001
			modeStr = "paper_maker"
		}
		execRes = &exchange.ExecutionResult{
			ExchangeOrderID: "protective-close-" + pos.ID[:8],
			FillPrice:       px,
			FilledQty:       pos.Quantity,
			Fee:             math.Round(px*pos.Quantity*feeRate*100) / 100,
			FeeAsset:        "USDT",
			Mode:            modeStr,
		}
	}
	if reason == "" {
		reason = "Manual Close via Console"
	}

	fundingRate := c.ExchangeMgr.GetFundingRate(pos.Exchange, pos.Symbol)
	closedPos, tr, err := c.Repo.ClosePositionWithFunding(ctx, pos.ID, execRes.FillPrice, execRes.Fee, fundingRate, reason, execRes.ExchangeOrderID, execRes.Mode)
	if err != nil {
		return nil, nil, err
	}
	c.emit("position_closed", closedPos)
	return closedPos, tr, nil
}

func (c *Coordinator) ClosePositionByID(ctx context.Context, posID, reason string) (*models.Position, *models.Trade, error) {
	closedPos, tr, err := c.closeSinglePositionWithMode(ctx, posID, reason, "")
	if err != nil {
		return closedPos, tr, err
	}
	// Delta-Neutral Hedge Guard: if this position belongs to a cross-exchange hedge pair,
	// synchronously close any remaining OPEN partner leg so no orphan directional leg ever remains.
	if closedPos != nil && closedPos.HedgeGroupID != nil && *closedPos.HedgeGroupID != "" {
		siblings, sErr := c.Repo.ListPositionsByHedgeGroup(ctx, *closedPos.HedgeGroupID)
		if sErr == nil {
			for _, sib := range siblings {
				if sib.ID != closedPos.ID && sib.Status == "OPEN" {
					_, _, _ = c.closeSinglePositionWithMode(ctx, sib.ID, fmt.Sprintf("跨所对冲组联动同步平仓 (%s)", reason), "")
				}
			}
		}
	}
	return closedPos, tr, nil
}

func (c *Coordinator) EmergencyKillSwitch(ctx context.Context, accountID, reason string) (int, error) {
	if reason == "" {
		reason = "操作员触发紧急风控熔断与一键清仓"
	}
	targetAccounts := []models.TradingAccount{}
	if accountID == "" || accountID == "all" {
		list, err := c.Repo.ListAccounts(ctx, "")
		if err != nil {
			return 0, err
		}
		targetAccounts = list
	} else {
		acc, err := c.Repo.GetAccount(ctx, accountID)
		if err != nil {
			return 0, err
		}
		targetAccounts = append(targetAccounts, *acc)
	}

	closedCount := 0
	for _, acc := range targetAccounts {
		_ = c.Repo.SetAccountHalted(ctx, acc.ID, true, reason)
		openPositions, _ := c.Repo.ListPositions(ctx, "OPEN", "", acc.ID, 100)
		for _, pos := range openPositions {
			if _, _, err := c.ClosePositionByID(ctx, pos.ID, "EMERGENCY_KILL_SWITCH: "+reason); err == nil {
				closedCount++
			}
		}
		_, _ = c.Repo.CreateRiskEvent(ctx, models.RiskEvent{
			AccountID:   acc.ID,
			Exchange:    acc.Exchange,
			Symbol:      "ALL",
			RuleCode:    "EMERGENCY_KILL_SWITCH",
			Severity:    "critical",
			ActionTaken: "account_halted",
			Message:     fmt.Sprintf("%s（已强制平仓 %d 笔持仓）", reason, len(openPositions)),
			Details:     map[string]any{"closed_positions": len(openPositions)},
		})
	}
	c.emit("kill_switch", map[string]any{"account_id": accountID, "closed_positions": closedCount, "reason": reason})
	return closedCount, nil
}

func (c *Coordinator) RunStrategyDecisionCycle(ctx context.Context, strategyID, symbolOverride string) (*models.AIDecision, error) {
	strat, err := c.Repo.GetStrategy(ctx, strategyID)
	if err != nil {
		return nil, err
	}
	acc, err := c.Repo.GetAccount(ctx, strat.AccountID)
	if err != nil {
		return nil, err
	}

	symbol := symbolOverride
	if symbol == "" {
		if len(strat.Symbols) == 0 {
			symbol = "BTC/USDT"
		} else {
			c.mu.Lock()
			symbol = strat.Symbols[c.symCursor%len(strat.Symbols)]
			c.symCursor++
			c.mu.Unlock()
		}
	}

	klines := c.ExchangeMgr.GetKlines(acc.Exchange, symbol)
	indSnap := indicators.Compute(klines)
	tk := c.ExchangeMgr.GetTicker(acc.Exchange, symbol)
	rawOpenPositions, _ := c.Repo.ListPositions(ctx, "OPEN", "", acc.ID, 50)
	// Isolate Delta-neutral cross-exchange hedge legs so directional AI strategies never mistake them for naked positions or close them
	openPositions := make([]models.Position, 0, len(rawOpenPositions))
	for _, op := range rawOpenPositions {
		if op.HedgeGroupID != nil && *op.HedgeGroupID != "" {
			continue
		}
		if op.StrategyID != nil && *op.StrategyID != "" && *op.StrategyID != strat.ID {
			continue
		}
		openPositions = append(openPositions, op)
	}
	memories, _ := c.Repo.RetrieveRelevantMemories(ctx, acc.Exchange, symbol, indSnap.MarketRegime, 5)

	var prov *models.AIProvider
	var provKey string
	if strat.AIProviderID != nil && *strat.AIProviderID != "" {
		prov, provKey, _ = c.Repo.GetAIProviderWithSecret(ctx, *strat.AIProviderID)
	} else {
		prov, provKey, _ = c.Repo.GetAIProviderWithSecret(ctx, "")
	}

	var macroPtr *models.MacroRegimeSummary
	var earningsList []models.EarningsEvent
	var microCtx map[string]any
	if c.MacroSvc != nil {
		ms := c.MacroSvc.GetMacroSummary()
		macroPtr = &ms
		earningsList = c.MacroSvc.GetEarningsEvents()
	}
	if c.HFTEngine != nil && c.MacroSvc != nil {
		microCtx = c.HFTEngine.LookupMicroContext(c.ExchangeMgr, c.MacroSvc, acc.Exchange, symbol)
	}

	dec := c.AIClient.GenerateDecision(ctx, ai.DecisionInput{
		Strategy:      *strat,
		Account:       *acc,
		Symbol:        symbol,
		Ticker:        tk,
		Indicators:    indSnap,
		OpenPositions: openPositions,
		Memories:      memories,
		Provider:      prov,
		ProviderKey:   provKey,
		MacroSummary:  macroPtr,
		Earnings:      earningsList,
		MicroContext:  microCtx,
	})

	_ = c.Repo.TouchStrategyRun(ctx, strat.ID)

	switch dec.Action {
	case "LONG", "SHORT":
		notional := (acc.EquityUSD * (dec.SuggestedSizePct / 100.0)) * dec.SuggestedLeverage
		val, _, _ := c.RiskEngine.ValidateOrderWithTicker(ctx, models.OrderRequest{
			AccountID:   acc.ID,
			StrategyID:  &strat.ID,
			Symbol:      symbol,
			Side:        dec.Action,
			Leverage:    dec.SuggestedLeverage,
			NotionalUSD: notional,
			StopLoss:    dec.StopLoss,
			TakeProfit:  dec.TakeProfit,
		}, tk)

		if val != nil && !val.Approved {
			dec.RiskApproved = false
			dec.RiskReason = val.Reason
			dec.Executed = false
			saved, err := c.Repo.CreateAIDecision(ctx, dec)
			if err == nil {
				c.emit("ai_decision", saved)
			}
			return saved, err
		}

		dec.RiskApproved = true
		dec.RiskReason = "Pre-trade risk gate passed"
		saved, err := c.Repo.CreateAIDecision(ctx, dec)
		if err != nil {
			return nil, err
		}

		_, _, _, execErr := c.SubmitOrder(ctx, models.OrderRequest{
			AccountID:    acc.ID,
			StrategyID:   &strat.ID,
			AIDecisionID: &saved.ID,
			Symbol:       symbol,
			Side:         dec.Action,
			Leverage:     dec.SuggestedLeverage,
			NotionalUSD:  notional,
			StopLoss:     dec.StopLoss,
			TakeProfit:   dec.TakeProfit,
			Notes:        fmt.Sprintf("AI Decision (%s v%d, conf=%.2f)", strat.Name, strat.CurrentVersion, dec.Confidence),
		})
		if execErr == nil {
			saved.Executed = true
		}
		c.emit("ai_decision", saved)
		return saved, nil

	case "CLOSE":
		dec.RiskApproved = true
		dec.RiskReason = "Risk-reducing position close approved"
		saved, err := c.Repo.CreateAIDecision(ctx, dec)
		if err != nil {
			return nil, err
		}
		for _, op := range openPositions {
			if op.HedgeGroupID != nil && *op.HedgeGroupID != "" {
				continue
			}
			if strings.EqualFold(op.Symbol, symbol) {
				// Guard against premature fee-losing cuts in mid-range noise: only proactively close when locking in post-fee profit or cutting deep tail loss
				if op.NetPnL <= 0 && op.UnrealizedPnLPct > -5.0 {
					dec.RiskReason = fmt.Sprintf("持仓未达止损且尚未覆盖手续费 (NetPnL $%.2f)，保留硬件止损/止盈单继续跟踪", op.NetPnL)
					break
				}
				if closed, _, closeErr := c.ClosePositionByID(ctx, op.ID, "AI Decision Proactive Exit"); closeErr == nil && closed != nil {
					saved.Executed = true
					saved.PositionID = &closed.ID
				}
				break
			}
		}
		c.emit("ai_decision", saved)
		return saved, nil

	default:
		dec.RiskApproved = true
		dec.RiskReason = "No order execution required (HOLD)"
		saved, err := c.Repo.CreateAIDecision(ctx, dec)
		if err == nil {
			c.emit("ai_decision", saved)
		}
		return saved, err
	}
}

func (c *Coordinator) RunReplayCycle(ctx context.Context, strategyID string, positionIDs []string, triggerType string) (*models.ReplayReport, error) {
	if triggerType == "" {
		triggerType = "scheduled"
	}

	var targetPositions []models.Position
	scope := "strategy_batch"

	if len(positionIDs) > 0 {
		scope = "position"
		for _, pid := range positionIDs {
			if p, err := c.Repo.GetPosition(ctx, pid); err == nil && p != nil {
				targetPositions = append(targetPositions, *p)
			}
		}
	} else {
		unreplayed, _ := c.Repo.ListUnreplayedClosedPositions(ctx, strategyID, 20)
		targetPositions = unreplayed
	}

	// For manual review when all closed positions were already replayed, analyze recent closed + active positions
	if len(targetPositions) == 0 && triggerType == "manual" {
		scope = "periodic_review"
		recentClosed, _ := c.Repo.ListPositions(ctx, "CLOSED", "", "", 8)
		openPos, _ := c.Repo.ListPositions(ctx, "OPEN", "", "", 5)
		for _, p := range recentClosed {
			if strategyID == "" || (p.StrategyID != nil && *p.StrategyID == strategyID) {
				targetPositions = append(targetPositions, p)
			}
		}
		for _, p := range openPos {
			if strategyID == "" || (p.StrategyID != nil && *p.StrategyID == strategyID) {
				targetPositions = append(targetPositions, p)
			}
		}
	}

	if len(targetPositions) == 0 {
		return nil, nil
	}

	// Reinforce previously applied self-learning memories based on realized outcome!
	for _, pos := range targetPositions {
		if pos.Status == "CLOSED" && !pos.Replayed {
			_ = c.Repo.ReinforceMemoriesFromPosition(ctx, pos)
		}
	}

	var strat *models.Strategy
	if strategyID != "" {
		strat, _ = c.Repo.GetStrategy(ctx, strategyID)
	} else if targetPositions[0].StrategyID != nil {
		strat, _ = c.Repo.GetStrategy(ctx, *targetPositions[0].StrategyID)
	}

	prov, provKey, _ := c.Repo.GetAIProviderWithSecret(ctx, "")
	if strat != nil && strat.AIProviderID != nil && *strat.AIProviderID != "" {
		prov, provKey, _ = c.Repo.GetAIProviderWithSecret(ctx, *strat.AIProviderID)
	}

	syn := c.AIClient.SynthesizeReplayAndEvolution(ctx, ai.ReplaySynthesisInput{
		Scope:       scope,
		TriggerType: triggerType,
		Strategy:    strat,
		Positions:   targetPositions,
		Provider:    prov,
		ProviderKey: provKey,
	})

	savedReport, err := c.Repo.CreateReplayReport(ctx, syn.Report)
	if err != nil {
		return nil, err
	}

	// Deduplicate against existing active memory titles and store new self-learned memories
	existingMems, _ := c.Repo.ListLearningMemories(ctx, "", 50)
	existingTitles := map[string]bool{}
	for _, em := range existingMems {
		existingTitles[em.Title] = true
	}
	createdLessons := 0
	for _, nm := range syn.NewMemories {
		nm.SourceReplayID = &savedReport.ID
		if existingTitles[nm.Title] {
			nm.Title = fmt.Sprintf("%s (%s)", nm.Title, time.Now().Format("01-02 15:04"))
		}
		if _, err := c.Repo.CreateLearningMemory(ctx, nm); err == nil {
			createdLessons++
		}
	}

	// Auto-evolve strategy parameters & system prompt if enabled!
	if strat != nil && strat.AutoEvolve && len(syn.NewParams) > 0 {
		sv, err := c.Repo.EvolveStrategyVersion(ctx, strat.ID, syn.NewParams, syn.PromptPatch, &savedReport.ID, syn.EvolveNote, "ai_self_learning")
		if err == nil && sv != nil {
			savedReport.EvolvedStrategyVersion = sv.Version
			_, _ = c.Repo.Pool.Exec(ctx, `UPDATE replay_reports SET evolved_strategy_version = $2, lessons_extracted = $3 WHERE id = $1::uuid`,
				savedReport.ID, sv.Version, createdLessons)
		}
	}

	c.emit("replay_completed", savedReport)
	return savedReport, nil
}

func (c *Coordinator) TickMarketAndRisk(ctx context.Context) {
	c.ExchangeMgr.RefreshMarketData(ctx)

	openPositions, err := c.Repo.ListPositions(ctx, "OPEN", "", "", 300)
	if err != nil {
		return
	}

	touchedAccounts := map[string]bool{}
	for _, pos := range openPositions {
		markPx := c.ExchangeMgr.GetPrice(pos.Exchange, pos.Symbol)
		if markPx <= 0 {
			continue
		}
		fundingRate := c.ExchangeMgr.GetFundingRate(pos.Exchange, pos.Symbol)
		updated, err := c.Repo.UpdatePositionMarkPriceWithFunding(ctx, pos, markPx, fundingRate)
		if err == nil && updated != nil {
			pos = *updated
		}
		touchedAccounts[pos.AccountID] = true

		if shouldClose, exitReason := risk.CheckPositionExitTrigger(pos, markPx); shouldClose {
			if closed, _, closeErr := c.ClosePositionByID(ctx, pos.ID, exitReason); closeErr == nil && closed != nil {
				_, _ = c.Repo.CreateRiskEvent(ctx, models.RiskEvent{
					AccountID:   pos.AccountID,
					Exchange:    pos.Exchange,
					Symbol:      pos.Symbol,
					RuleCode:    "AUTO_PROTECTIVE_EXIT",
					Severity:    "info",
					ActionTaken: "position_closed",
					Message:     exitReason,
					Details:     map[string]any{"position_id": pos.ID, "realized_pnl": closed.RealizedPnL},
					Resolved:    true,
				})
			}
		}
	}

	for accID := range touchedAccounts {
		_ = c.Repo.RecalculateAccountMargins(ctx, accID)
	}
	_ = c.Repo.RecordPortfolioSnapshot(ctx)

	c.emit("market_tick", map[string]any{
		"tickers":   c.ExchangeMgr.GetAllTickers(""),
		"timestamp": time.Now(),
	})
}

func (c *Coordinator) StartBackgroundWorkers(ctx context.Context, cfg *config.Config) {
	if cfg != nil && cfg.EventWebhookToken != "" {
		c.WebhookToken = cfg.EventWebhookToken
	}

	// Initialize Free Real-Time Push Feeds (Tree News WS + SEC EDGAR 8-K + Yahoo RSS + Optional Alpaca WS)
	alpKey, alpSec := "", ""
	if cfg != nil {
		alpKey, alpSec = cfg.AlpacaAPIKey, cfg.AlpacaAPISecret
	}
	c.EventFeeds = events.NewFeedHub(alpKey, alpSec, func(ev models.LiveNewsEvent) {
		c.HandleIncomingLiveNews(ctx, ev)
	})
	c.EventFeeds.Start(ctx)

	// Perform an initial live market, L2 order book, US equity, macro, earnings & calendar refresh right after boot
	go func() {
		c.TickMarketAndRisk(ctx)
		if c.ExchangeMgr != nil {
			c.ExchangeMgr.RefreshOrderBooks(ctx)
		}
		if c.MacroSvc != nil {
			c.MacroSvc.RefreshAll(ctx)
			sum := c.MacroSvc.GetMacroSummary()
			earns := c.MacroSvc.GetEarningsEvents()
			_ = c.Repo.SaveMacroSnapshot(ctx, sum)
			_ = c.Repo.UpsertEarningsEvents(ctx, earns)
			if c.ChangeDet != nil {
				// Seed baseline snapshot so startup never fires stale earnings/macro triggers
				c.ChangeDet.ObserveSnapshot(time.Now(), sum, earns, macro.DetermineUSMarketSession(time.Now()))
			}
		}
		_, _ = c.SyncFreeEventCalendars(ctx)
	}()

	// 1. Market Tick + Mark-to-Market + SL/TP Risk Loop
	go func() {
		ticker := time.NewTicker(cfg.MarketTickInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				c.TickMarketAndRisk(ctx)
			}
		}
	}()

	// 2. Autonomous AI Strategy Decision Loop
	go func() {
		ticker := time.NewTicker(cfg.StrategyDecisionInterval)
		defer ticker.Stop()
		var stratIdx int
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				strategies, err := c.Repo.ListStrategies(ctx)
				if err != nil || len(strategies) == 0 {
					continue
				}
				running := []models.Strategy{}
				for _, s := range strategies {
					if s.Status != "running" || !s.AIEnabled {
						continue
					}
					// Exclude dedicated HFT microstructure, cross-CEX funding arb, and event-driven macro/earnings strategies
					// so this timer loop never places slow single-leg directional orders on top of their specialized engines!
					switch s.StrategyType {
					case "crypto_lead_lag", "cex_equity_rth_arb", "funding_rate_arb", "macro_earnings_ai":
						continue
					}
					running = append(running, s)
				}
				if len(running) == 0 {
					continue
				}
				chosen := running[stratIdx%len(running)]
				stratIdx++
				if _, err := c.RunStrategyDecisionCycle(ctx, chosen.ID, ""); err != nil {
					log.Printf("[ai-scheduler] decision cycle warning (%s): %v", chosen.Name, err)
				}
			}
		}
	}()

	// 3. Periodic Position Replay & Continuous Self-Learning Loop
	go func() {
		ticker := time.NewTicker(cfg.ReplayLearningInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				rep, err := c.RunReplayCycle(ctx, "", nil, "scheduled")
				if err != nil {
					log.Printf("[replay-worker] replay warning: %v", err)
				} else if rep != nil {
					log.Printf("[replay-worker] auto-replayed %d positions -> grade %s, extracted %d lessons",
						rep.TradesCount, rep.OverallGrade, rep.LessonsExtracted)
				}
			}
		}
	}()

	// 4. HFT L2 Order Book + Crypto Lead-Lag + CEX US Equity RTH Loop
	go func() {
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if c.HFTEngine == nil {
					continue
				}
				hftCfg := c.HFTEngine.GetConfig()
				autoAny := hftCfg.AutoExecuteLeadLag || hftCfg.AutoExecuteEquityRTH || hftCfg.AutoExecuteFundingArb
				res, err := c.RunHFTScanAndExecute(ctx, "all", autoAny, hftCfg.AllowOffHoursEquitySim)
				if err != nil {
					log.Printf("[hft-worker] scan warning: %v", err)
				} else if res != nil && (res.ExecutedCount > 0 || res.FundingPairsOpened > 0 || res.ClosedConverged > 0 || res.FundingPairsClosed > 0) {
					log.Printf("[hft-worker] HFT tick: single-exec=%d, funding-pairs-opened=%d, converged-closed=%d, funding-pairs-closed=%d",
						res.ExecutedCount, res.FundingPairsOpened, res.ClosedConverged, res.FundingPairsClosed)
				}
			}
		}
	}()

	// 5. Event-Driven Macro & Earnings Data Sync (ZERO idle AI polling! Only wakes AI when
	//    a real Earnings Actual lands, Macro Regime/VIX/NQ/FRED shifts, or RTH market opens)
	go func() {
		for {
			wait := 15 * time.Minute
			if c.EventFeeds != nil && c.EventFeeds.IsBurstMode() {
				wait = 2 * time.Minute
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(wait):
				c.RefreshMacroEarningsAndDispatchChanges(ctx)
			}
		}
	}()

	// 6. Elastic Event-Driven Catalyst Sniper Loop (2s precision heartbeat — handles early leaks & delayed releases!)
	go func() {
		ticker := time.NewTicker(2 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				c.TickEventSniper(ctx)
			}
		}
	}()

	// 7. Hourly Free US Macro & Earnings Calendar Sync (ForexFactory + Nasdaq)
	go func() {
		ticker := time.NewTicker(60 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if cnt, err := c.SyncFreeEventCalendars(ctx); err == nil && cnt > 0 {
					log.Printf("[event-calendar] synced %d scheduled macro/earnings catalysts", cnt)
				}
			}
		}
	}()
}
