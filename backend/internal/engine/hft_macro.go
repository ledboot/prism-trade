package engine

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/prism-trade/backend/internal/ai"
	"github.com/prism-trade/backend/internal/exchange"
	"github.com/prism-trade/backend/internal/indicators"
	"github.com/prism-trade/backend/internal/macro"
	"github.com/prism-trade/backend/internal/models"
)

type HFTScanResult struct {
	LeadLagSignals          []models.LeadLagSignal         `json:"lead_lag_signals"`
	EquityRTHSignals        []models.LeadLagSignal         `json:"equity_rth_signals"`
	FundingArbOpportunities []models.FundingArbOpportunity `json:"funding_arb_opportunities"`
	FundingHedgePairs       []models.FundingHedgePair      `json:"funding_hedge_pairs"`
	ExecutedSignals         []models.LeadLagSignal         `json:"executed_signals"`
	ExecutedCount           int                            `json:"executed_count"`
	FundingPairsOpened      int                            `json:"funding_pairs_opened"`
	FundingPairsClosed      int                            `json:"funding_pairs_closed"`
	ClosedConverged         int                            `json:"closed_converged"`
	SessionState            string                         `json:"session_state"`
	ScannedAt               time.Time                      `json:"scanned_at"`
}

type MacroAIScanResult struct {
	MacroSummary   models.MacroRegimeSummary `json:"macro_summary"`
	EarningsCount  int                       `json:"earnings_count"`
	Decisions      []models.AIDecision       `json:"decisions"`
	ExecutedCount  int                       `json:"executed_count"`
	BlockedCount   int                       `json:"blocked_count"`
	ScannedSymbols []string                  `json:"scanned_symbols"`
	ScannedAt      time.Time                 `json:"scanned_at"`
}

// RunHFTScanAndExecute refreshes L2 order books & US primary quotes, evaluates Crypto Lead-Lag,
// CEX US Equity RTH, and Cross-Exchange Two-Leg Funding Arbitrage, executes risk-approved trades,
// and proactively exits converged / time-stopped HFT positions and narrowed funding-arb hedge pairs.
func (c *Coordinator) RunHFTScanAndExecute(ctx context.Context, mode string, execute bool, allowOffHoursSim bool) (*HFTScanResult, error) {
	if c.HFTEngine == nil {
		return nil, fmt.Errorf("HFT engine not initialized")
	}
	if mode == "" {
		mode = "all"
	}

	c.ExchangeMgr.RefreshOrderBooks(ctx)
	if (mode == "all" || mode == "equity_rth") && c.MacroSvc != nil {
		c.MacroSvc.RefreshUSEquities(ctx)
	}

	openPositions, _ := c.Repo.ListPositions(ctx, "OPEN", "", "", 300)
	accounts, _ := c.Repo.ListAccounts(ctx, "")
	strategies, _ := c.Repo.ListStrategies(ctx)

	stratByType := map[string]*models.Strategy{}
	for i := range strategies {
		s := strategies[i]
		if _, exists := stratByType[s.StrategyType]; !exists {
			stratByType[s.StrategyType] = &s
		}
	}

	cfg := c.HFTEngine.GetConfig()
	res := &HFTScanResult{
		SessionState: macro.DetermineUSMarketSession(time.Now()),
		ScannedAt:    time.Now(),
	}

	// 1. Proactively check two-leg funding-arb exits and single-leg HFT convergence / time-stop exits first
	res.FundingPairsClosed = c.checkFundingArbPairExits(ctx, openPositions, cfg)
	res.ClosedConverged = c.checkHFTConvergenceExits(ctx, openPositions, stratByType, cfg)

	if res.FundingPairsClosed > 0 || res.ClosedConverged > 0 {
		openPositions, _ = c.Repo.ListPositions(ctx, "OPEN", "", "", 300)
		accounts, _ = c.Repo.ListAccounts(ctx, "")
	}

	accByEx := map[string]models.TradingAccount{}
	for _, a := range accounts {
		if a.Status == "active" && !a.TradingHalted {
			if _, exists := accByEx[a.Exchange]; !exists {
				accByEx[a.Exchange] = a
			}
		}
	}

	// 2. Evaluate signals across all requested HFT & Funding-Arb engines
	var candidateSignals []models.LeadLagSignal
	if mode == "all" || mode == "lead_lag" {
		res.LeadLagSignals = c.HFTEngine.EvaluateCryptoLeadLag(c.ExchangeMgr, openPositions)
		if execute && (cfg.AutoExecuteLeadLag || mode == "lead_lag") {
			candidateSignals = append(candidateSignals, res.LeadLagSignals...)
		}
	}
	if (mode == "all" || mode == "equity_rth") && c.MacroSvc != nil {
		res.EquityRTHSignals = c.HFTEngine.EvaluateCEXEquityRTH(c.ExchangeMgr, c.MacroSvc, openPositions, allowOffHoursSim)
		if execute && (cfg.AutoExecuteEquityRTH || mode == "equity_rth") {
			candidateSignals = append(candidateSignals, res.EquityRTHSignals...)
		}
	}
	if mode == "all" || mode == "funding_arb" {
		res.FundingArbOpportunities = c.HFTEngine.EvaluateFundingRateArb(c.ExchangeMgr, openPositions)
	} else {
		res.FundingArbOpportunities = c.HFTEngine.GetLatestFundingArb()
	}

	// 3. Execute actionable Cross-Exchange Two-Leg Delta-Neutral Funding Arbitrage pairs
	if execute && (cfg.AutoExecuteFundingArb || mode == "funding_arb") {
		activeGroupCount := countOpenHedgeGroups(openPositions)
		maxActivePairs := 4
		maxNewPairsPerScan := 2
		var fundingStratID *string
		if st, ok := stratByType["funding_rate_arb"]; ok && st != nil {
			if st.Status != "running" && mode != "funding_arb" {
				activeGroupCount = maxActivePairs // skip auto-open when strategy paused
			}
			fundingStratID = &st.ID
		}

		for i := range res.FundingArbOpportunities {
			if res.FundingPairsOpened >= maxNewPairsPerScan || activeGroupCount >= maxActivePairs {
				break
			}
			opp := res.FundingArbOpportunities[i]
			if !opp.Actionable {
				continue
			}
			if !c.HFTEngine.CanExecute("funding_rate_arb", opp.ShortExchange+"_"+opp.LongExchange, opp.Symbol, 120*time.Second) {
				continue
			}
			pairPos, sig, err := c.executeFundingArbPair(ctx, opp, accByEx, fundingStratID, openPositions, cfg, false)
			if err != nil {
				continue
			}
			openPositions = append(openPositions, pairPos...)
			activeGroupCount++
			res.FundingPairsOpened++
			res.ExecutedCount += 2
			if sig != nil {
				res.ExecutedSignals = append(res.ExecutedSignals, *sig)
			}
			c.HFTEngine.MarkExecuted("funding_rate_arb", opp.ShortExchange+"_"+opp.LongExchange, opp.Symbol)
		}
		if res.FundingPairsOpened > 0 {
			res.FundingArbOpportunities = c.HFTEngine.EvaluateFundingRateArb(c.ExchangeMgr, openPositions)
		}
	}

	// 4. Execute single-leg HFT Lead-Lag / CEX Equity RTH opportunities
	maxExecPerScan := 3
	singleExec := 0
	for i := range candidateSignals {
		sig := candidateSignals[i]
		if sig.RecommendedSide == "HOLD" || (sig.ExecutionMode != "TAKER" && sig.ExecutionMode != "MAKER") {
			continue
		}
		if singleExec >= maxExecPerScan {
			break
		}
		acc, hasAcc := accByEx[sig.FollowerExchange]
		if !hasAcc {
			continue
		}
		if !c.HFTEngine.CanExecute(sig.EngineType, sig.FollowerExchange, sig.Symbol, 90*time.Second) {
			continue
		}
		if hasOpenPositionOn(openPositions, acc.ID, sig.Symbol) {
			continue
		}

		orderType := "MARKET"
		entryRef := sig.FollowerMid
		if sig.ExecutionMode == "MAKER" && sig.MakerQuote != nil {
			orderType = "LIMIT_MAKER"
			if sig.RecommendedSide == "LONG" {
				entryRef = sig.MakerQuote.BidPrice
			} else {
				entryRef = sig.MakerQuote.AskPrice
			}
		}

		targetMovePct := math.Max(0.0045, (math.Abs(sig.NetEdgeBps)*1.50)/10000.0)
		stopMovePct := math.Max(0.0055, targetMovePct*1.20)
		var sl, tp float64
		if sig.RecommendedSide == "SHORT" {
			sl = entryRef * (1.0 + stopMovePct)
			tp = entryRef * (1.0 - targetMovePct)
		} else {
			sl = entryRef * (1.0 - stopMovePct)
			tp = entryRef * (1.0 + targetMovePct)
		}

		notional := math.Min(cfg.MaxNotionalPerTradeUSD, acc.EquityUSD*0.10)
		if notional < 200 {
			notional = 200
		}
		lev := 3.0
		if acc.MarketType == "spot" || acc.Exchange == "upbit" {
			lev = 1.0
		}

		var stratID *string
		if st, ok := stratByType[sig.EngineType]; ok && st != nil {
			if st.Status != "running" && mode == "all" {
				continue
			}
			stratID = &st.ID
		}

		pos, tr, val, err := c.SubmitOrder(ctx, models.OrderRequest{
			AccountID:           acc.ID,
			StrategyID:          stratID,
			Symbol:              sig.Symbol,
			Side:                sig.RecommendedSide,
			OrderType:           orderType,
			Leverage:            lev,
			NotionalUSD:         math.Round(notional*100) / 100,
			StopLoss:            math.Round(sl*10000) / 10000,
			TakeProfit:          math.Round(tp*10000) / 10000,
			DisableTrailingStop: true,
			Notes:               fmt.Sprintf("[%s/%s] %s", sig.EngineType, sig.ExecutionMode, sig.Reason),
		})
		if err != nil {
			if val != nil && !val.Approved {
				sig.Reason = sig.Reason + " | 风控拦截: " + val.Reason
			}
			_, _ = c.Repo.CreateHFTSignal(ctx, sig)
			continue
		}

		sig.Executed = true
		sig.AccountID = &acc.ID
		if pos != nil {
			sig.PositionID = &pos.ID
			openPositions = append(openPositions, *pos)
		}
		if tr != nil {
			sig.TradeID = &tr.ID
		}
		saved, _ := c.Repo.CreateHFTSignal(ctx, sig)
		if saved != nil {
			sig = *saved
		}
		c.HFTEngine.MarkExecuted(sig.EngineType, sig.FollowerExchange, sig.Symbol)
		res.ExecutedSignals = append(res.ExecutedSignals, sig)
		res.ExecutedCount++
		singleExec++
		c.emit("hft_signal", sig)
	}

	if res.ExecutedCount == 0 && len(res.LeadLagSignals) > 0 && !execute {
		top := res.LeadLagSignals[0]
		if math.Abs(top.NetEdgeBps) >= 2.0 {
			_, _ = c.Repo.CreateHFTSignal(ctx, top)
		}
	}

	res.FundingHedgePairs, _ = c.BuildFundingHedgePairs(ctx)
	return res, nil
}

// executeFundingArbPair atomically validates and opens BOTH legs of a cross-exchange Delta-neutral funding rate arbitrage pair.
func (c *Coordinator) executeFundingArbPair(
	ctx context.Context,
	opp models.FundingArbOpportunity,
	accByEx map[string]models.TradingAccount,
	stratID *string,
	openPositions []models.Position,
	cfg models.HFTConfig,
	forceManual bool,
) ([]models.Position, *models.LeadLagSignal, error) {
	longAcc, hasLong := accByEx[opp.LongExchange]
	shortAcc, hasShort := accByEx[opp.ShortExchange]
	if !hasLong {
		return nil, nil, fmt.Errorf("未找到 %s 交易所的活跃交易账户", strings.ToUpper(opp.LongExchange))
	}
	if !hasShort {
		return nil, nil, fmt.Errorf("未找到 %s 交易所的活跃交易账户", strings.ToUpper(opp.ShortExchange))
	}
	if longAcc.ID == shortAcc.ID {
		return nil, nil, fmt.Errorf("跨所多空对冲需要两个不同交易所账户")
	}
	if !exchange.CanShortOnVenue(opp.ShortExchange, opp.Symbol) {
		return nil, nil, fmt.Errorf("%s 交易所不支持做空 %s", strings.ToUpper(opp.ShortExchange), opp.Symbol)
	}

	for _, p := range openPositions {
		if p.Status == "OPEN" && p.HedgeGroupID != nil && *p.HedgeGroupID != "" && strings.EqualFold(p.Symbol, opp.Symbol) {
			return nil, nil, fmt.Errorf("%s 已存在运行中的跨所多空对冲组，避免重复叠加", opp.Symbol)
		}
	}
	if !forceManual {
		if hasOpenPositionOn(openPositions, longAcc.ID, opp.Symbol) || hasOpenPositionOn(openPositions, shortAcc.ID, opp.Symbol) {
			return nil, nil, fmt.Errorf("目标账户已持有 %s 仓位", opp.Symbol)
		}
	}

	notional := math.Min(cfg.MaxNotionalPerTradeUSD, math.Min(longAcc.EquityUSD*0.09, shortAcc.EquityUSD*0.09))
	if notional < 250 {
		notional = 250
	}
	notional = math.Round(notional*100) / 100

	longLev := 2.0
	if longAcc.MarketType == "spot" || exchange.IsSpotVenueForSymbol(longAcc.Exchange, opp.Symbol) {
		longLev = 1.0
	}
	shortLev := 2.0

	longTK := c.ExchangeMgr.GetTicker(longAcc.Exchange, opp.Symbol)
	shortTK := c.ExchangeMgr.GetTicker(shortAcc.Exchange, opp.Symbol)
	if longTK.LastPrice <= 0 || shortTK.LastPrice <= 0 {
		return nil, nil, fmt.Errorf("%s 跨所实时价格不可用", opp.Symbol)
	}

	// Wide catastrophe-only protection (±18%, trailing stop disabled) so normal market swings never break the Delta hedge
	longSL := math.Round(longTK.LastPrice*0.82*10000) / 10000
	longTP := math.Round(longTK.LastPrice*1.18*10000) / 10000
	shortSL := math.Round(shortTK.LastPrice*1.18*10000) / 10000
	shortTP := math.Round(shortTK.LastPrice*0.82*10000) / 10000

	groupID := uuid.NewString()
	longReq := models.OrderRequest{
		AccountID:           longAcc.ID,
		StrategyID:          stratID,
		HedgeGroupID:        &groupID,
		HedgeLegRole:        "LONG_HEDGER",
		DisableTrailingStop: true,
		Symbol:              opp.Symbol,
		Side:                "LONG",
		OrderType:           "LIMIT_MAKER",
		Leverage:            longLev,
		NotionalUSD:         notional,
		StopLoss:            longSL,
		TakeProfit:          longTP,
		Notes:               fmt.Sprintf("[跨所套息·多头对冲腿] %s 做多 (%+.2fbps/8h) ⇄ 配对 %s 做空 (%+.2fbps/8h)，净差 %+.2fbps (APY %.1f%%)", strings.ToUpper(longAcc.Exchange), opp.LongRateBps, strings.ToUpper(shortAcc.Exchange), opp.ShortRateBps, opp.RateSpread8hBps, opp.AnnualizedAPY),
	}
	shortReq := models.OrderRequest{
		AccountID:           shortAcc.ID,
		StrategyID:          stratID,
		HedgeGroupID:        &groupID,
		HedgeLegRole:        "SHORT_RECEIVER",
		DisableTrailingStop: true,
		Symbol:              opp.Symbol,
		Side:                "SHORT",
		OrderType:           "LIMIT_MAKER",
		Leverage:            shortLev,
		NotionalUSD:         notional,
		StopLoss:            shortSL,
		TakeProfit:          shortTP,
		Notes:               fmt.Sprintf("[跨所套息·空头收息腿] %s 做空 (%+.2fbps/8h) ⇄ 配对 %s 做多 (%+.2fbps/8h)，净差 %+.2fbps (APY %.1f%%)", strings.ToUpper(shortAcc.Exchange), opp.ShortRateBps, strings.ToUpper(longAcc.Exchange), opp.LongRateBps, opp.RateSpread8hBps, opp.AnnualizedAPY),
	}

	// Pre-validate BOTH legs before executing either leg so we never leave a naked leg on risk rejection!
	valLong, _, errLong := c.RiskEngine.ValidateOrderWithTicker(ctx, longReq, longTK)
	if errLong != nil || valLong == nil || !valLong.Approved {
		reason := "多头对冲腿风控未通过"
		if valLong != nil && valLong.Reason != "" {
			reason = fmt.Sprintf("%s 多头腿风控拦截: %s", strings.ToUpper(longAcc.Exchange), valLong.Reason)
		}
		return nil, nil, fmt.Errorf("%s", reason)
	}
	valShort, _, errShort := c.RiskEngine.ValidateOrderWithTicker(ctx, shortReq, shortTK)
	if errShort != nil || valShort == nil || !valShort.Approved {
		reason := "空头收息腿风控未通过"
		if valShort != nil && valShort.Reason != "" {
			reason = fmt.Sprintf("%s 空头腿风控拦截: %s", strings.ToUpper(shortAcc.Exchange), valShort.Reason)
		}
		return nil, nil, fmt.Errorf("%s", reason)
	}

	// Execute Leg 1 (LONG Hedger)
	posLong, _, _, execErr1 := c.SubmitOrder(ctx, longReq)
	if execErr1 != nil || posLong == nil {
		return nil, nil, fmt.Errorf("多头腿 (%s) 下单失败: %v", strings.ToUpper(longAcc.Exchange), execErr1)
	}

	// Match exact quantity on Leg 2 (SHORT Receiver) for strict 0-Delta neutrality!
	shortReq.Quantity = posLong.Quantity
	shortReq.NotionalUSD = math.Round(posLong.Quantity*shortTK.LastPrice*100) / 100

	posShort, trShort, _, execErr2 := c.SubmitOrder(ctx, shortReq)
	if execErr2 != nil || posShort == nil {
		// Atomic rollback: immediately unwind Leg 1 so no unhedged leg ever remains!
		_, _, _ = c.closeSinglePositionByID(ctx, posLong.ID, "跨所双腿套利空头腿异常，自动回滚多头腿")
		return nil, nil, fmt.Errorf("空头腿 (%s) 下单失败，已自动回滚多头腿: %v", strings.ToUpper(shortAcc.Exchange), execErr2)
	}

	sig := models.LeadLagSignal{
		EngineType:        "funding_rate_arb",
		Symbol:            opp.Symbol,
		AssetClass:        opp.AssetClass,
		LeaderExchange:    opp.ShortExchange,
		FollowerExchange:  opp.LongExchange,
		LeaderMid:         opp.ShortPrice,
		LeaderMicroPrice:  opp.ShortPrice,
		FollowerMid:       opp.LongPrice,
		FollowerBid:       longTK.BidPrice,
		FollowerAsk:       longTK.AskPrice,
		RawBasisBps:       opp.EntryBasisBps,
		NetEdgeBps:        opp.RateSpread8hBps,
		FundingRateBps:    opp.RateSpread8hBps,
		SessionState:      opp.Structure,
		RecommendedSide:   "SHORT",
		ExecutionMode:     "MAKER",
		Executed:          true,
		AccountID:         &shortAcc.ID,
		PositionID:        &posShort.ID,
		ExpectedPnLBps:    opp.AnnualizedAPY,
		Reason:            opp.Reason,
	}
	if trShort != nil {
		sig.TradeID = &trShort.ID
	}
	savedSig, _ := c.Repo.CreateHFTSignal(ctx, sig)
	if savedSig != nil {
		sig = *savedSig
	}
	c.emit("hft_signal", sig)
	return []models.Position{*posLong, *posShort}, &sig, nil
}

// ExecuteSingleFundingArbSymbol manually opens a matched two-leg funding-rate arbitrage pair for a chosen symbol.
func (c *Coordinator) ExecuteSingleFundingArbSymbol(ctx context.Context, symbol string) (*models.FundingHedgePair, error) {
	if c.HFTEngine == nil {
		return nil, fmt.Errorf("HFT 引擎未初始化")
	}
	sym := strings.ToUpper(strings.TrimSpace(symbol))
	if sym == "" {
		return nil, fmt.Errorf("请指定套利交易对")
	}
	if !strings.Contains(sym, "/") {
		sym += "/USDT"
	}

	c.ExchangeMgr.RefreshOrderBooks(ctx)
	openPositions, _ := c.Repo.ListPositions(ctx, "OPEN", "", "", 300)
	opps := c.HFTEngine.EvaluateFundingRateArb(c.ExchangeMgr, openPositions)

	var targetOpp *models.FundingArbOpportunity
	for i := range opps {
		if strings.EqualFold(opps[i].Symbol, sym) {
			targetOpp = &opps[i]
			break
		}
	}
	if targetOpp == nil {
		return nil, fmt.Errorf("未找到 %s 的有效跨所多空配对通道", sym)
	}
	if targetOpp.RateSpread8hBps <= 0 {
		return nil, fmt.Errorf("%s 当前最优跨所费率差为 %.2fbps/8h（无正套息空间），已拦截开仓", sym, targetOpp.RateSpread8hBps)
	}

	accounts, _ := c.Repo.ListAccounts(ctx, "")
	accByEx := map[string]models.TradingAccount{}
	for _, a := range accounts {
		if a.Status == "active" && !a.TradingHalted {
			if _, exists := accByEx[a.Exchange]; !exists {
				accByEx[a.Exchange] = a
			}
		}
	}

	strategies, _ := c.Repo.ListStrategies(ctx)
	var stratID *string
	for i := range strategies {
		if strategies[i].StrategyType == "funding_rate_arb" {
			id := strategies[i].ID
			stratID = &id
			break
		}
	}

	cfg := c.HFTEngine.GetConfig()
	pairPos, _, err := c.executeFundingArbPair(ctx, *targetOpp, accByEx, stratID, openPositions, cfg, true)
	if err != nil {
		return nil, err
	}
	if len(pairPos) > 0 && pairPos[0].HedgeGroupID != nil {
		pairs, _ := c.BuildFundingHedgePairs(ctx)
		for i := range pairs {
			if pairs[i].HedgeGroupID == *pairPos[0].HedgeGroupID {
				return &pairs[i], nil
			}
		}
	}
	return nil, nil
}

// CloseFundingHedgePair synchronously closes both legs of a cross-exchange funding-arb hedge group
// using passive LIMIT_MAKER execution (1 bp fee, 0 crossing slippage) unless an emergency close is requested.
func (c *Coordinator) CloseFundingHedgePair(ctx context.Context, hedgeGroupID, reason string) (*models.FundingHedgePair, error) {
	groupID := strings.TrimSpace(hedgeGroupID)
	if groupID == "" {
		return nil, fmt.Errorf("对冲组 ID 不能为空")
	}
	legs, err := c.Repo.ListPositionsByHedgeGroup(ctx, groupID)
	if err != nil || len(legs) == 0 {
		return nil, fmt.Errorf("未找到对应的跨所对冲持仓组")
	}
	if reason == "" {
		reason = "手动触发跨所双腿同步平仓"
	}
	orderType := "LIMIT_MAKER"
	if strings.Contains(reason, "EMERGENCY") || strings.Contains(reason, "强平保护") {
		orderType = "MARKET"
	}
	closedAny := false
	for _, leg := range legs {
		if leg.Status == "OPEN" {
			if _, _, cErr := c.closeSinglePositionWithMode(ctx, leg.ID, reason, orderType); cErr == nil {
				closedAny = true
			}
		}
	}
	if c.HFTEngine != nil {
		c.HFTEngine.ClearPairSpread(groupID)
	}
	if !closedAny {
		return nil, fmt.Errorf("该跨所对冲组已处于平仓状态")
	}
	pairs, _ := c.BuildFundingHedgePairs(ctx)
	for i := range pairs {
		if pairs[i].HedgeGroupID == groupID {
			return &pairs[i], nil
		}
	}
	return nil, nil
}

// checkFundingArbPairExits monitors open hedge groups with EMA rate smoothing + Fee-Breakeven Guard
// so pairs are NEVER prematurely closed at a fee loss due to transient rate noise:
//  1. Sustained Rate Inversion: smoothed spread <= -0.35 bps/8h across >= 3 consecutive scans after >= 15m hold, OR
//  2. Profitable Convergence Exit: smoothed spread <= exit threshold AND combinedNetPnL > 0 (fees already recovered!), OR
//  3. Capital Recycling Timeout: held >= 12h AND smoothed spread <= 0.05 bps/8h, OR
//  4. Target Net ROE Hit: combinedNetPnL > 0 AND combinedNetPct >= targetPct, OR
//  5. Orphan Leg Safety Guard: partner leg closed unexpectedly.
func (c *Coordinator) checkFundingArbPairExits(ctx context.Context, openPositions []models.Position, cfg models.HFTConfig) int {
	byGroup := map[string][]models.Position{}
	for _, p := range openPositions {
		if p.Status == "OPEN" && p.HedgeGroupID != nil && *p.HedgeGroupID != "" {
			gid := *p.HedgeGroupID
			byGroup[gid] = append(byGroup[gid], p)
		}
	}
	if len(byGroup) == 0 {
		return 0
	}

	closedGroups := 0
	for gid, legs := range byGroup {
		if len(legs) == 1 {
			// Orphan safety guard: never allow a single unhedged leg to remain open
			_, _, _ = c.closeSinglePositionWithMode(ctx, legs[0].ID, "对冲组单腿保护：配对腿已平仓，自动同步平掉剩余单腿", "LIMIT_MAKER")
			if c.HFTEngine != nil {
				c.HFTEngine.ClearPairSpread(gid)
			}
			closedGroups++
			continue
		}

		var longLeg, shortLeg *models.Position
		for i := range legs {
			if legs[i].Side == "LONG" {
				longLeg = &legs[i]
			} else if legs[i].Side == "SHORT" {
				shortLeg = &legs[i]
			}
		}
		if longLeg == nil || shortLeg == nil {
			continue
		}

		longRateBps := c.ExchangeMgr.GetFundingRate(longLeg.Exchange, longLeg.Symbol) * 10000.0
		shortRateBps := c.ExchangeMgr.GetFundingRate(shortLeg.Exchange, shortLeg.Symbol) * 10000.0
		liveSpreadBps := shortRateBps - longRateBps

		emaSpreadBps := liveSpreadBps
		negStreak := 0
		if c.HFTEngine != nil {
			emaSpreadBps, negStreak = c.HFTEngine.ObservePairSpread(gid, liveSpreadBps)
		}

		combinedNetPnL := longLeg.NetPnL + shortLeg.NetPnL
		totalMargin := longLeg.MarginUsed + shortLeg.MarginUsed
		combinedNetPct := 0.0
		if totalMargin > 0 {
			combinedNetPct = (combinedNetPnL / totalMargin) * 100.0
		}
		age := time.Since(longLeg.OpenedAt)

		targetPct := cfg.FundingArbTargetPnlPct
		if targetPct <= 0 {
			targetPct = 0.55
		}

		var exitReason string
		if age >= 15*time.Minute && emaSpreadBps <= -0.35 && negStreak >= 3 {
			exitReason = fmt.Sprintf("跨所费率持续倒挂保护平仓 (EMA净费率差 %+.2fbps/8h 连续 %d 次确认倒挂)", emaSpreadBps, negStreak)
		} else if combinedNetPnL > 0 && combinedNetPct >= targetPct {
			exitReason = fmt.Sprintf("跨所套利组合扣费净收益达标止盈 (双腿净盈亏 %+.2f USD / %+.2f%%)", combinedNetPnL, combinedNetPct)
		} else if age >= 30*time.Minute && emaSpreadBps <= cfg.FundingArbExitSpreadBps && combinedNetPnL > 0 {
			exitReason = fmt.Sprintf("跨所费率收敛且已回本净盈平仓 (EMA净费率差 %+.2fbps <= %.2fbps, 净盈亏 %+.2f USD)", emaSpreadBps, cfg.FundingArbExitSpreadBps, combinedNetPnL)
		} else if age >= 12*time.Hour && emaSpreadBps <= 0.05 {
			exitReason = fmt.Sprintf("跨所费率长期归零释放资金平仓 (持仓 %.1fh, EMA净费率差 %+.2fbps)", age.Hours(), emaSpreadBps)
		}

		if exitReason != "" {
			if _, err := c.CloseFundingHedgePair(ctx, gid, exitReason); err == nil {
				closedGroups++
			}
		}
	}
	return closedGroups
}

func (c *Coordinator) checkHFTConvergenceExits(ctx context.Context, openPositions []models.Position, stratByType map[string]*models.Strategy, cfg models.HFTConfig) int {
	hftStratIDs := map[string]string{}
	for _, stType := range []string{"crypto_lead_lag", "cex_equity_rth_arb"} {
		if st, ok := stratByType[stType]; ok && st != nil {
			hftStratIDs[st.ID] = stType
		}
	}
	if len(hftStratIDs) == 0 {
		return 0
	}

	maxHoldMin := cfg.HFTMaxHoldMinutes
	if maxHoldMin <= 0 {
		maxHoldMin = 45
	}

	closed := 0
	for _, pos := range openPositions {
		if pos.Status != "OPEN" || pos.StrategyID == nil {
			continue
		}
		if pos.HedgeGroupID != nil && *pos.HedgeGroupID != "" {
			continue
		}
		stType, isHFT := hftStratIDs[*pos.StrategyID]
		if !isHFT {
			continue
		}
		age := time.Since(pos.OpenedAt)

		// 1. Fee- & slippage-inclusive net profit convergence take-profit:
		// Require >= max($0.85, 4.5bps of notional) net cushion at MarkPrice so MARKET close half-spread + 1.5bps slippage stays strictly profitable.
		minNetProfitUSD := math.Max(0.85, pos.NotionalUSD*0.00045)
		if pos.NetPnL >= minNetProfitUSD && (pos.NetPnLPct >= 0.75 || age >= 20*time.Minute) {
			reason := fmt.Sprintf("HFT %s 基差收敛扣费净止盈 (净盈亏 %+.2f USD / %+.2f%%, 持仓 %dm)", stType, pos.NetPnL, pos.NetPnLPct, int(age.Minutes()))
			if _, _, err := c.ClosePositionByID(ctx, pos.ID, reason); err == nil {
				closed++
			}
			continue
		}

		// 2. Maximum holding time-stop: prevent unconverged single-leg HFT trades from sitting for hours paying funding
		if age >= time.Duration(maxHoldMin)*time.Minute {
			reason := fmt.Sprintf("HFT %s 超时主动平仓保护 (持仓 %dm >= 上限 %dm，释放名义敞口与资金费损耗)", stType, int(age.Minutes()), maxHoldMin)
			if _, _, err := c.ClosePositionByID(ctx, pos.ID, reason); err == nil {
				closed++
			}
		}
	}
	return closed
}

// BuildFundingHedgePairs assembles active and historical two-leg funding-rate arbitrage hedge groups.
func (c *Coordinator) BuildFundingHedgePairs(ctx context.Context) ([]models.FundingHedgePair, error) {
	positions, err := c.Repo.ListHedgedPositions(ctx, 120)
	if err != nil {
		return []models.FundingHedgePair{}, err
	}
	if len(positions) == 0 {
		return []models.FundingHedgePair{}, nil
	}

	grouped := map[string][]models.Position{}
	order := []string{}
	for _, p := range positions {
		if p.HedgeGroupID == nil || *p.HedgeGroupID == "" {
			continue
		}
		gid := *p.HedgeGroupID
		if _, seen := grouped[gid]; !seen {
			order = append(order, gid)
		}
		grouped[gid] = append(grouped[gid], p)
	}

	out := make([]models.FundingHedgePair, 0, len(order))
	for _, gid := range order {
		legs := grouped[gid]
		var longLeg, shortLeg models.Position
		var hasLong, hasShort bool
		for _, leg := range legs {
			if leg.Side == "LONG" && !hasLong {
				longLeg = leg
				hasLong = true
			} else if leg.Side == "SHORT" && !hasShort {
				shortLeg = leg
				hasShort = true
			}
		}
		if !hasLong && !hasShort {
			continue
		}

		sym := longLeg.Symbol
		if sym == "" {
			sym = shortLeg.Symbol
		}
		status := "CLOSED"
		if (hasLong && longLeg.Status == "OPEN") && (hasShort && shortLeg.Status == "OPEN") {
			status = "OPEN"
		} else if (hasLong && longLeg.Status == "OPEN") || (hasShort && shortLeg.Status == "OPEN") {
			status = "PARTIAL"
		}

		structure := "PERP_PERP"
		if hasLong && (longLeg.MarketType == "spot" || exchange.IsSpotVenueForSymbol(longLeg.Exchange, sym)) {
			structure = "SPOT_PERP"
		}

		longRateBps := 0.0
		shortRateBps := 0.0
		if hasLong {
			longRateBps = math.Round(c.ExchangeMgr.GetFundingRate(longLeg.Exchange, sym)*10000*100) / 100
		}
		if hasShort {
			shortRateBps = math.Round(c.ExchangeMgr.GetFundingRate(shortLeg.Exchange, sym)*10000*100) / 100
		}
		spread8hBps := math.Round((shortRateBps-longRateBps)*100) / 100
		apy := math.Round((spread8hBps/10000.0)*3.0*365.0*100.0*100) / 100

		totalNotional := longLeg.NotionalUSD + shortLeg.NotionalUSD
		totalMargin := longLeg.MarginUsed + shortLeg.MarginUsed
		combinedGross := math.Round((longLeg.GrossPnL+shortLeg.GrossPnL)*100) / 100
		combinedFunding := math.Round((longLeg.FundingFee+shortLeg.FundingFee)*10000) / 10000

		longFees := longLeg.OpenFee + longLeg.CloseFee + longLeg.EstimatedCloseFee
		shortFees := shortLeg.OpenFee + shortLeg.CloseFee + shortLeg.EstimatedCloseFee
		combinedFees := math.Round((longFees+shortFees)*10000) / 10000

		combinedNet := math.Round((longLeg.NetPnL+shortLeg.NetPnL)*100) / 100
		combinedNetPct := 0.0
		if totalMargin > 0 {
			combinedNetPct = math.Round((combinedNet/totalMargin)*10000) / 100
		}

		openedAt := longLeg.OpenedAt
		if openedAt.IsZero() || (!shortLeg.OpenedAt.IsZero() && shortLeg.OpenedAt.Before(openedAt)) {
			openedAt = shortLeg.OpenedAt
		}
		var closedAt *time.Time
		if status == "CLOSED" {
			if longLeg.ClosedAt != nil {
				closedAt = longLeg.ClosedAt
			}
			if shortLeg.ClosedAt != nil && (closedAt == nil || shortLeg.ClosedAt.After(*closedAt)) {
				closedAt = shortLeg.ClosedAt
			}
		}
		holdSec := longLeg.HoldingSeconds
		if shortLeg.HoldingSeconds > holdSec {
			holdSec = shortLeg.HoldingSeconds
		}

		out = append(out, models.FundingHedgePair{
			HedgeGroupID:        gid,
			Symbol:              sym,
			AssetClass:          exchange.AssetClassForSymbol(sym),
			Structure:           structure,
			Status:              status,
			LongLeg:             longLeg,
			ShortLeg:            shortLeg,
			TotalNotionalUSD:    math.Round(totalNotional*100) / 100,
			TotalMarginUSD:      math.Round(totalMargin*100) / 100,
			CurrentLongRateBps:  longRateBps,
			CurrentShortRateBps: shortRateBps,
			CurrentSpread8hBps:  spread8hBps,
			CurrentAPY:          apy,
			CombinedGrossPnL:    combinedGross,
			CombinedFundingFee:  combinedFunding,
			CombinedTradingFees: combinedFees,
			CombinedNetPnL:      combinedNet,
			CombinedNetPnLPct:   combinedNetPct,
			HoldingSeconds:      holdSec,
			OpenedAt:            openedAt,
			ClosedAt:            closedAt,
		})
	}

	sort.SliceStable(out, func(i, j int) bool {
		iOpen := out[i].Status != "CLOSED"
		jOpen := out[j].Status != "CLOSED"
		if iOpen != jOpen {
			return iOpen
		}
		return out[i].OpenedAt.After(out[j].OpenedAt)
	})
	return out, nil
}

func countOpenHedgeGroups(positions []models.Position) int {
	groups := map[string]bool{}
	for _, p := range positions {
		if p.Status == "OPEN" && p.HedgeGroupID != nil && *p.HedgeGroupID != "" {
			groups[*p.HedgeGroupID] = true
		}
	}
	return len(groups)
}

// RunMacroEarningsAIOpportunityScan feeds live US Macro (FRED/VIX/ES/NQ) + Live Nasdaq Earnings
// + HFT Microstructure directly into the AI Decision Engine and AUTOMATICALLY executes every
// risk-approved profitable trade opportunity.
func (c *Coordinator) RunMacroEarningsAIOpportunityScan(ctx context.Context, symbols []string, autoExecute bool, refreshFirst bool) (*MacroAIScanResult, error) {
	if c.MacroSvc == nil {
		return nil, fmt.Errorf("macro service not initialized")
	}
	if refreshFirst {
		c.MacroSvc.RefreshAll(ctx)
		c.ExchangeMgr.RefreshOrderBooks(ctx)
		_ = c.Repo.SaveMacroSnapshot(ctx, c.MacroSvc.GetMacroSummary())
		_ = c.Repo.UpsertEarningsEvents(ctx, c.MacroSvc.GetEarningsEvents())
	}

	macroSum := c.MacroSvc.GetMacroSummary()
	earnings := c.MacroSvc.GetEarningsEvents()

	if len(symbols) == 0 {
		symbols = []string{"NVDA/USDT", "TSLA/USDT", "AAPL/USDT", "MSFT/USDT", "COIN/USDT", "MSTR/USDT", "BTC/USDT", "ETH/USDT"}
	}

	strategies, err := c.Repo.ListStrategies(ctx)
	if err != nil || len(strategies) == 0 {
		return nil, fmt.Errorf("no strategies available for macro AI scan")
	}
	var targetStrat *models.Strategy
	for i := range strategies {
		if strategies[i].StrategyType == "macro_earnings_ai" {
			targetStrat = &strategies[i]
			break
		}
	}
	if targetStrat == nil {
		targetStrat = &strategies[0]
	}

	acc, err := c.Repo.GetAccount(ctx, targetStrat.AccountID)
	if err != nil {
		return nil, err
	}

	var prov *models.AIProvider
	var provKey string
	if targetStrat.AIProviderID != nil && *targetStrat.AIProviderID != "" {
		prov, provKey, _ = c.Repo.GetAIProviderWithSecret(ctx, *targetStrat.AIProviderID)
	} else {
		prov, provKey, _ = c.Repo.GetAIProviderWithSecret(ctx, "")
	}

	out := &MacroAIScanResult{
		MacroSummary:   macroSum,
		EarningsCount:  len(earnings),
		Decisions:      make([]models.AIDecision, 0, len(symbols)),
		ScannedSymbols: symbols,
		ScannedAt:      time.Now(),
	}

	for _, sym := range symbols {
		sym = strings.ToUpper(strings.TrimSpace(sym))
		if sym == "" {
			continue
		}
		if !strings.Contains(sym, "/") {
			sym += "/USDT"
		}
		klines := c.ExchangeMgr.GetKlines(acc.Exchange, sym)
		indSnap := indicators.Compute(klines)
		tk := c.ExchangeMgr.GetTicker(acc.Exchange, sym)
		rawOpenPositions, _ := c.Repo.ListPositions(ctx, "OPEN", "", acc.ID, 50)
		openPositions := make([]models.Position, 0, len(rawOpenPositions))
		for _, op := range rawOpenPositions {
			if op.HedgeGroupID != nil && *op.HedgeGroupID != "" {
				continue
			}
			openPositions = append(openPositions, op)
		}
		memories, _ := c.Repo.RetrieveRelevantMemories(ctx, acc.Exchange, sym, indSnap.MarketRegime, 5)
		microCtx := map[string]any{}
		if c.HFTEngine != nil {
			microCtx = c.HFTEngine.LookupMicroContext(c.ExchangeMgr, c.MacroSvc, acc.Exchange, sym)
		}

		dec := c.AIClient.GenerateDecision(ctx, ai.DecisionInput{
			Strategy:      *targetStrat,
			Account:       *acc,
			Symbol:        sym,
			Ticker:        tk,
			Indicators:    indSnap,
			OpenPositions: openPositions,
			Memories:      memories,
			Provider:      prov,
			ProviderKey:   provKey,
			MacroSummary:  &macroSum,
			Earnings:      earnings,
			MicroContext:  microCtx,
		})

		_ = c.Repo.TouchStrategyRun(ctx, targetStrat.ID)

		switch dec.Action {
		case "LONG", "SHORT":
			notional := (acc.EquityUSD * (dec.SuggestedSizePct / 100.0)) * dec.SuggestedLeverage
			val, _, _ := c.RiskEngine.ValidateOrderWithTicker(ctx, models.OrderRequest{
				AccountID:   acc.ID,
				StrategyID:  &targetStrat.ID,
				Symbol:      sym,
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
				out.BlockedCount++
				saved, _ := c.Repo.CreateAIDecision(ctx, dec)
				if saved != nil {
					out.Decisions = append(out.Decisions, *saved)
					c.emit("ai_decision", saved)
				}
				continue
			}

			dec.RiskApproved = true
			dec.RiskReason = "Macro/Earnings AI pre-trade risk gate passed"
			saved, err := c.Repo.CreateAIDecision(ctx, dec)
			if err != nil {
				continue
			}
			if autoExecute {
				pos, _, _, execErr := c.SubmitOrder(ctx, models.OrderRequest{
					AccountID:    acc.ID,
					StrategyID:   &targetStrat.ID,
					AIDecisionID: &saved.ID,
					Symbol:       sym,
					Side:         dec.Action,
					OrderType:    "MARKET",
					Leverage:     dec.SuggestedLeverage,
					NotionalUSD:  notional,
					StopLoss:     dec.StopLoss,
					TakeProfit:   dec.TakeProfit,
					Notes:        fmt.Sprintf("Macro/Earnings AI Opportunity (%s, conf=%.2f, regime=%s)", sym, dec.Confidence, macroSum.Regime),
				})
				if execErr == nil && pos != nil {
					saved.Executed = true
					saved.PositionID = &pos.ID
					out.ExecutedCount++
				}
			}
			out.Decisions = append(out.Decisions, *saved)
			c.emit("ai_decision", saved)

		case "CLOSE":
			dec.RiskApproved = true
			dec.RiskReason = "Macro/Earnings AI proactive risk-reducing close"
			saved, err := c.Repo.CreateAIDecision(ctx, dec)
			if err != nil {
				continue
			}
			if autoExecute {
				for _, op := range openPositions {
					if op.HedgeGroupID != nil && *op.HedgeGroupID != "" {
						continue
					}
					if strings.EqualFold(op.Symbol, sym) {
						if op.NetPnL <= 0 && op.UnrealizedPnLPct > -5.0 {
							dec.RiskReason = fmt.Sprintf("Skipped premature underwater AI close (NetPnL=%+.2f USD, ROI=%+.2f%%); keeping protective SL", op.NetPnL, op.UnrealizedPnLPct)
							break
						}
						if closed, _, closeErr := c.ClosePositionByID(ctx, op.ID, "Macro/Earnings AI Proactive Exit"); closeErr == nil && closed != nil {
							saved.Executed = true
							saved.PositionID = &closed.ID
							out.ExecutedCount++
						}
						break
					}
				}
			}
			out.Decisions = append(out.Decisions, *saved)
			c.emit("ai_decision", saved)

		default:
			dec.RiskApproved = true
			dec.RiskReason = "No profitable edge above confidence threshold (HOLD)"
			saved, _ := c.Repo.CreateAIDecision(ctx, dec)
			if saved != nil {
				out.Decisions = append(out.Decisions, *saved)
				c.emit("ai_decision", saved)
			}
		}
	}

	c.emit("macro_ai_scan", map[string]any{
		"regime":         macroSum.Regime,
		"executed_count": out.ExecutedCount,
		"scanned_count":  len(out.Decisions),
		"timestamp":      out.ScannedAt,
	})
	return out, nil
}

func hasOpenPositionOn(positions []models.Position, accountID, symbol string) bool {
	for _, p := range positions {
		if p.Status == "OPEN" && p.AccountID == accountID && strings.EqualFold(p.Symbol, symbol) {
			return true
		}
	}
	return false
}
