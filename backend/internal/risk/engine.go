package risk

import (
	"context"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/prism-trade/backend/internal/models"
)

type ValidationResult struct {
	Approved         bool
	RuleCode         string
	Reason           string
	AdjustedLeverage float64
	NotionalUSD      float64
	Quantity         float64
	StopLoss         float64
	TakeProfit       float64
	TrailingStopPct  float64
	LiquidationPrice float64
	MarginRequired   float64
}

// PureCheck evaluates risk limits deterministically without DB side effects (used by both live trading and unit tests).
func PureCheck(acc models.TradingAccount, rc models.AccountRiskConfig, req models.OrderRequest, refPrice float64) ValidationResult {
	if refPrice <= 0 {
		return ValidationResult{Approved: false, RuleCode: "INVALID_PRICE", Reason: "Reference market price unavailable"}
	}
	if rc.TradingHalted || acc.Status == "halted" {
		reason := rc.HaltReason
		if reason == "" {
			reason = "账户处于风控熔断暂停状态"
		}
		return ValidationResult{Approved: false, RuleCode: "ACCOUNT_HALTED", Reason: reason}
	}
	if acc.Status == "paused" {
		return ValidationResult{Approved: false, RuleCode: "ACCOUNT_PAUSED", Reason: "账户已手动暂停交易"}
	}
	if rc.CooldownUntil != nil && time.Now().Before(*rc.CooldownUntil) {
		return ValidationResult{
			Approved: false,
			RuleCode: "LOSS_COOLDOWN",
			Reason:   fmt.Sprintf("连续亏损冷却期生效中，恢复时间: %s", rc.CooldownUntil.Format("15:04:05")),
		}
	}

	symUpper := strings.ToUpper(strings.TrimSpace(req.Symbol))
	for _, blocked := range rc.BlockedSymbols {
		if strings.EqualFold(strings.TrimSpace(blocked), symUpper) {
			return ValidationResult{Approved: false, RuleCode: "SYMBOL_BLOCKED", Reason: fmt.Sprintf("标的 %s 在风控黑名单中", symUpper)}
		}
	}
	if len(rc.AllowedSymbols) > 0 {
		allowed := false
		for _, a := range rc.AllowedSymbols {
			if strings.EqualFold(strings.TrimSpace(a), symUpper) {
				allowed = true
				break
			}
		}
		if !allowed {
			return ValidationResult{Approved: false, RuleCode: "SYMBOL_NOT_WHITELISTED", Reason: fmt.Sprintf("标的 %s 不在账户允许交易白名单内", symUpper)}
		}
	}

	equity := acc.BalanceUSD + acc.UnrealizedPnL
	if equity <= 0 {
		return ValidationResult{Approved: false, RuleCode: "ZERO_EQUITY", Reason: "账户净值不足"}
	}

	// Daily Loss Limit check
	maxDailyLossByPct := equity * (rc.DailyLossLimitPct / 100.0)
	if rc.DailyLossLimitUSD > 0 && acc.DailyPnL <= -rc.DailyLossLimitUSD {
		return ValidationResult{
			Approved: false,
			RuleCode: "DAILY_LOSS_USD_BREACH",
			Reason:   fmt.Sprintf("触发单日亏损金额熔断: 当日盈亏 $%.2f <= -$%.2f", acc.DailyPnL, rc.DailyLossLimitUSD),
		}
	}
	if rc.DailyLossLimitPct > 0 && acc.DailyPnL <= -maxDailyLossByPct {
		return ValidationResult{
			Approved: false,
			RuleCode: "DAILY_LOSS_PCT_BREACH",
			Reason:   fmt.Sprintf("触发单日亏损比例熔断: 当日亏损超过 %.2f%% ($%.2f)", rc.DailyLossLimitPct, maxDailyLossByPct),
		}
	}

	// Max Drawdown check
	if rc.MaxDrawdownPct > 0 && acc.DrawdownPct >= rc.MaxDrawdownPct {
		return ValidationResult{
			Approved: false,
			RuleCode: "MAX_DRAWDOWN_BREACH",
			Reason:   fmt.Sprintf("触发最大回撤熔断: 当前回撤 %.2f%% >= 上限 %.2f%%", acc.DrawdownPct, rc.MaxDrawdownPct),
		}
	}

	// Max Open Positions check
	if rc.MaxOpenPositions > 0 && rc.CurrentOpenPositions >= rc.MaxOpenPositions {
		return ValidationResult{
			Approved: false,
			RuleCode: "MAX_OPEN_POSITIONS",
			Reason:   fmt.Sprintf("当前持仓笔数 (%d) 已达账户风控上限 (%d)", rc.CurrentOpenPositions, rc.MaxOpenPositions),
		}
	}

	// Leverage normalization & cap
	lev := req.Leverage
	if lev <= 0 {
		lev = 1.0
	}
	if acc.MarketType == "spot" || acc.Exchange == "upbit" {
		lev = 1.0
	} else if rc.MaxLeverage > 0 && lev > rc.MaxLeverage {
		lev = rc.MaxLeverage
	}

	// Notional & Quantity calculation
	notional := req.NotionalUSD
	qty := req.Quantity
	if notional <= 0 && qty > 0 {
		notional = qty * refPrice
	} else if qty <= 0 && notional > 0 {
		qty = notional / refPrice
	} else if notional <= 0 && qty <= 0 {
		notional = equity * 0.10 * lev
		qty = notional / refPrice
	}

	// Single Position Cap (by Notional USD and by % of Equity * Leverage)
	if rc.MaxPositionNotional > 0 && notional > rc.MaxPositionNotional {
		return ValidationResult{
			Approved: false,
			RuleCode: "MAX_POSITION_NOTIONAL",
			Reason:   fmt.Sprintf("单笔名义价值 $%.2f 超过风控上限 $%.2f", notional, rc.MaxPositionNotional),
		}
	}
	maxMarginByPct := equity * (rc.MaxPositionPct / 100.0)
	marginRequired := notional / lev
	if rc.MaxPositionPct > 0 && marginRequired > maxMarginByPct*1.01 {
		return ValidationResult{
			Approved: false,
			RuleCode: "MAX_POSITION_PCT",
			Reason:   fmt.Sprintf("单笔保证金占比 (%.1f%%) 超过上限 (%.1f%%)", (marginRequired/equity)*100, rc.MaxPositionPct),
		}
	}

	// Total Exposure Check
	currentExposureUSD := (rc.CurrentExposurePct / 100.0) * equity
	newExposurePct := ((currentExposureUSD + notional) / equity) * 100.0
	if rc.MaxTotalExposurePct > 0 && newExposurePct > rc.MaxTotalExposurePct*lev {
		return ValidationResult{
			Approved: false,
			RuleCode: "MAX_TOTAL_EXPOSURE",
			Reason:   fmt.Sprintf("开仓后总敞口将超过风控阈值 (%.1f%%)", rc.MaxTotalExposurePct*lev),
		}
	}

	if marginRequired > acc.AvailableMargin {
		return ValidationResult{
			Approved: false,
			RuleCode: "INSUFFICIENT_MARGIN",
			Reason:   fmt.Sprintf("可用保证金不足: 需 $%.2f，当前可用 $%.2f", marginRequired, acc.AvailableMargin),
		}
	}

	// Mandatory SL / TP completion
	side := strings.ToUpper(req.Side)
	sl := req.StopLoss
	tp := req.TakeProfit
	slPct := rc.DefaultStopLossPct
	if slPct <= 0 {
		slPct = 2.5
	}
	tpPct := rc.DefaultTakeProfitPct
	if tpPct <= 0 {
		tpPct = 5.0
	}

	// Enforce fee-safe minimum SL/TP distances so Take-Profit NEVER results in a post-fee net loss
	// (2 * 4 bps Taker fee + 2 * 1.5 bps crossing slippage = ~11 bps round-trip cost -> min TP floor = 28 bps).
	minSLDist := refPrice * 0.0035
	minTPDist := refPrice * 0.0028

	var liqPx float64
	if side == "SHORT" {
		if sl <= 0 || sl <= refPrice {
			sl = refPrice * (1.0 + slPct/100.0)
		} else if sl-refPrice < minSLDist {
			sl = refPrice + minSLDist
		}
		if tp <= 0 || tp >= refPrice {
			tp = refPrice * (1.0 - tpPct/100.0)
		} else if refPrice-tp < minTPDist {
			tp = refPrice - minTPDist
		}
		if lev > 1 {
			liqPx = refPrice * (1.0 + (0.90 / lev))
		}
	} else {
		if sl <= 0 || sl >= refPrice {
			sl = refPrice * (1.0 - slPct/100.0)
		} else if refPrice-sl < minSLDist {
			sl = refPrice - minSLDist
		}
		if tp <= 0 || tp <= refPrice {
			tp = refPrice * (1.0 + tpPct/100.0)
		} else if tp-refPrice < minTPDist {
			tp = refPrice + minTPDist
		}
		if lev > 1 {
			liqPx = refPrice * (1.0 - (0.90 / lev))
		}
	}

	trailingStop := rc.TrailingStopPct
	if req.DisableTrailingStop {
		trailingStop = 0
	}

	return ValidationResult{
		Approved:         true,
		RuleCode:         "APPROVED",
		Reason:           "Pre-trade risk checks passed",
		AdjustedLeverage: lev,
		NotionalUSD:      math.Round(notional*100) / 100,
		Quantity:         math.Round(qty*1000000) / 1000000,
		StopLoss:         math.Round(sl*10000) / 10000,
		TakeProfit:       math.Round(tp*10000) / 10000,
		TrailingStopPct:  trailingStop,
		LiquidationPrice: math.Round(liqPx*10000) / 10000,
		MarginRequired:   math.Round(marginRequired*100) / 100,
	}
}

// CheckPositionExitTrigger checks whether an open position has reached SL, TP, or Liquidation at markPrice.
func CheckPositionExitTrigger(pos models.Position, markPrice float64) (shouldClose bool, reason string) {
	if pos.Status != "OPEN" || markPrice <= 0 {
		return false, ""
	}
	if pos.Side == "LONG" {
		if pos.LiquidationPrice > 0 && markPrice <= pos.LiquidationPrice {
			return true, fmt.Sprintf("风控强平保护触发 (Mark %.4f <= Liq %.4f)", markPrice, pos.LiquidationPrice)
		}
		if pos.StopLoss > 0 && markPrice <= pos.StopLoss {
			return true, fmt.Sprintf("止损/移动止损触发 (Mark %.4f <= SL %.4f)", markPrice, pos.StopLoss)
		}
		if pos.TakeProfit > 0 && markPrice >= pos.TakeProfit {
			return true, fmt.Sprintf("止盈目标触发 (Mark %.4f >= TP %.4f)", markPrice, pos.TakeProfit)
		}
	} else {
		if pos.LiquidationPrice > 0 && markPrice >= pos.LiquidationPrice {
			return true, fmt.Sprintf("风控强平保护触发 (Mark %.4f >= Liq %.4f)", markPrice, pos.LiquidationPrice)
		}
		if pos.StopLoss > 0 && markPrice >= pos.StopLoss {
			return true, fmt.Sprintf("止损/移动止损触发 (Mark %.4f >= SL %.4f)", markPrice, pos.StopLoss)
		}
		if pos.TakeProfit > 0 && markPrice <= pos.TakeProfit {
			return true, fmt.Sprintf("止盈目标触发 (Mark %.4f <= TP %.4f)", markPrice, pos.TakeProfit)
		}
	}
	return false, ""
}

// Engine wraps Repository to persist risk events and circuit breakers.
type Store interface {
	GetAccount(ctx context.Context, id string) (*models.TradingAccount, error)
	GetRiskConfig(ctx context.Context, accountID string) (*models.AccountRiskConfig, error)
	CreateRiskEvent(ctx context.Context, ev models.RiskEvent) (*models.RiskEvent, error)
	SetAccountHalted(ctx context.Context, accountID string, halted bool, reason string) error
}

type Engine struct {
	store Store
}

func NewEngine(store Store) *Engine {
	return &Engine{store: store}
}

// CheckTickerLiquidity enforces high-liquidity execution guardrails (spread bps & 24h quote turnover).
func CheckTickerLiquidity(acc models.TradingAccount, tk models.Ticker) (approved bool, ruleCode, reason string) {
	if tk.LastPrice <= 0 {
		return true, "", ""
	}
	maxSpreadBps := 15.0
	minVolUSD := 5000000.0
	if tk.AssetClass == "us_equity" {
		maxSpreadBps = 22.0
		minVolUSD = 200000.0
	}
	if tk.AskPrice > 0 && tk.BidPrice > 0 && tk.AskPrice >= tk.BidPrice {
		spreadBps := ((tk.AskPrice - tk.BidPrice) / tk.LastPrice) * 10000.0
		if spreadBps > maxSpreadBps {
			return false, "LIQUIDITY_SPREAD_TOO_WIDE", fmt.Sprintf("标的 %s 当前盘口点差过宽 (%.2f bps > %.0f bps)，流动性深度不足禁止开仓", tk.Symbol, spreadBps, maxSpreadBps)
		}
	}
	if tk.Source == "live" && acc.Exchange != "upbit" && tk.Volume24h > 0 && tk.Volume24h < minVolUSD {
		return false, "LOW_24H_LIQUIDITY", fmt.Sprintf("标的 %s 24h成交额 ($%.0f) 低于高流动性准入门槛 ($%.0f)", tk.Symbol, tk.Volume24h, minVolUSD)
	}
	return true, "", ""
}

func (e *Engine) ValidateOrderWithTicker(ctx context.Context, req models.OrderRequest, tk models.Ticker) (*ValidationResult, *models.TradingAccount, error) {
	acc, err := e.store.GetAccount(ctx, req.AccountID)
	if err != nil {
		return nil, nil, err
	}
	if liqOK, ruleCode, liqReason := CheckTickerLiquidity(*acc, tk); !liqOK {
		_, _ = e.store.CreateRiskEvent(ctx, models.RiskEvent{
			AccountID:   acc.ID,
			Exchange:    acc.Exchange,
			Symbol:      req.Symbol,
			RuleCode:    ruleCode,
			Severity:    "warning",
			ActionTaken: "order_blocked",
			Message:     liqReason,
			Details: map[string]any{
				"volume_24h": tk.Volume24h,
				"bid_price":  tk.BidPrice,
				"ask_price":  tk.AskPrice,
			},
		})
		return &ValidationResult{Approved: false, RuleCode: ruleCode, Reason: liqReason}, acc, nil
	}
	return e.ValidateOrder(ctx, req, tk.LastPrice)
}

func (e *Engine) ValidateOrder(ctx context.Context, req models.OrderRequest, refPrice float64) (*ValidationResult, *models.TradingAccount, error) {
	acc, err := e.store.GetAccount(ctx, req.AccountID)
	if err != nil {
		return nil, nil, err
	}
	rc, err := e.store.GetRiskConfig(ctx, req.AccountID)
	if err != nil {
		return nil, nil, err
	}

	res := PureCheck(*acc, *rc, req, refPrice)
	if !res.Approved {
		severity := "warning"
		action := "order_blocked"
		if strings.Contains(res.RuleCode, "BREACH") {
			severity = "critical"
			action = "account_halted"
			_ = e.store.SetAccountHalted(ctx, acc.ID, true, res.Reason)
		}
		_, _ = e.store.CreateRiskEvent(ctx, models.RiskEvent{
			AccountID:   acc.ID,
			Exchange:    acc.Exchange,
			Symbol:      req.Symbol,
			RuleCode:    res.RuleCode,
			Severity:    severity,
			ActionTaken: action,
			Message:     res.Reason,
			Details: map[string]any{
				"requested_notional": req.NotionalUSD,
				"requested_leverage": req.Leverage,
				"ref_price":          refPrice,
			},
		})
		return &res, acc, nil
	}

	if req.Leverage > rc.MaxLeverage && rc.MaxLeverage > 0 {
		_, _ = e.store.CreateRiskEvent(ctx, models.RiskEvent{
			AccountID:   acc.ID,
			Exchange:    acc.Exchange,
			Symbol:      req.Symbol,
			RuleCode:    "MAX_LEVERAGE_CLAMPED",
			Severity:    "info",
			ActionTaken: "alert",
			Message:     fmt.Sprintf("请求杠杆 %.1fx 高于上限，已自动压降至 %.1fx", req.Leverage, res.AdjustedLeverage),
			Details:     map[string]any{"requested": req.Leverage, "clamped": res.AdjustedLeverage},
			Resolved:    true,
		})
	}
	return &res, acc, nil
}
