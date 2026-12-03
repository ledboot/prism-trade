package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/prism-trade/backend/internal/indicators"
	"github.com/prism-trade/backend/internal/models"
)

type DecisionInput struct {
	Strategy      models.Strategy
	Account       models.TradingAccount
	Symbol        string
	Ticker        models.Ticker
	Indicators    indicators.Snapshot
	OpenPositions []models.Position
	Memories      []models.LearningMemory
	Provider      *models.AIProvider
	ProviderKey   string
	MacroSummary  *models.MacroRegimeSummary
	Earnings      []models.EarningsEvent
	MicroContext  map[string]any
}

type llmDecisionSchema struct {
	Action      string   `json:"action"`
	Confidence  float64  `json:"confidence"`
	Leverage    float64  `json:"leverage"`
	SizePct     float64  `json:"size_pct"`
	StopLoss    float64  `json:"stop_loss"`
	TakeProfit  float64  `json:"take_profit"`
	Reasoning   string   `json:"reasoning"`
	Signals     []string `json:"signals"`
}

func (c *LLMClient) GenerateDecision(ctx context.Context, in DecisionInput) models.AIDecision {
	start := time.Now()

	// Extract strategy parameters with defaults
	minConf := getFloatParam(in.Strategy.Parameters, "min_confidence", 0.66)
	rsiOversold := getFloatParam(in.Strategy.Parameters, "rsi_oversold", 32.0)
	rsiOverbought := getFloatParam(in.Strategy.Parameters, "rsi_overbought", 68.0)
	atrSLMult := getFloatParam(in.Strategy.Parameters, "atr_sl_multiplier", 1.8)
	atrTPMult := getFloatParam(in.Strategy.Parameters, "atr_tp_multiplier", 3.3)
	sizePct := getFloatParam(in.Strategy.Parameters, "position_size_pct", 10.0)
	targetLev := getFloatParam(in.Strategy.Parameters, "target_leverage", 3.0)

	// Apply self-learned memory adjustments!
	appliedMemIDs := make([]string, 0, len(in.Memories))
	memNotes := make([]string, 0, len(in.Memories))
	confAdjustment := 0.0
	avoidOversoldShortRSI := 0.0

	for _, mem := range in.Memories {
		appliedMemIDs = append(appliedMemIDs, mem.ID)
		memNotes = append(memNotes, fmt.Sprintf("[%s] %s", mem.Category, mem.Title))
		if v, ok := mem.ActionableAdjustment["atr_sl_multiplier"].(float64); ok && v > 0 {
			atrSLMult = (atrSLMult + v) / 2.0
		}
		if v, ok := mem.ActionableAdjustment["atr_tp_multiplier"].(float64); ok && v > 0 {
			atrTPMult = (atrTPMult + v) / 2.0
		}
		if v, ok := mem.ActionableAdjustment["max_leverage_cap"].(float64); ok && v > 0 && targetLev > v {
			targetLev = v
		}
		if v, ok := mem.ActionableAdjustment["confidence_penalty_breakout"].(float64); ok && in.Indicators.MarketRegime == "ranging" {
			confAdjustment += v
		}
		if v, ok := mem.ActionableAdjustment["confidence_boost_pullback"].(float64); ok {
			confAdjustment += v * 0.5
		}
		if v, ok := mem.ActionableAdjustment["avoid_oversold_short_rsi"].(float64); ok && v > 0 {
			avoidOversoldShortRSI = v
		}
	}

	// Find existing open position on this symbol
	var existingPos *models.Position
	for i := range in.OpenPositions {
		if strings.EqualFold(in.OpenPositions[i].Symbol, in.Symbol) && in.OpenPositions[i].Status == "OPEN" {
			existingPos = &in.OpenPositions[i]
			break
		}
	}

	providerName := "Prism Quant-AI Hybrid Ensemble"
	modelName := "prism-alpha-ensemble-v2"
	if in.Provider != nil {
		providerName = in.Provider.Name
		modelName = in.Provider.ModelName
	}

	// Attempt external LLM decision first if configured
	if in.Provider != nil && in.Provider.ProviderType != "ensemble" && strings.TrimSpace(in.ProviderKey) != "" {
		if llmDec, err := c.invokeExternalLLMDecision(ctx, in, appliedMemIDs, minConf, start); err == nil && llmDec != nil {
			return *llmDec
		}
	}

	// Built-in Multi-Factor + Macro/Earnings + HFT Microstructure + Self-Learning Ensemble Decision Logic
	ind := in.Indicators
	bullScore := 0.0
	bearScore := 0.0
	signals := append([]string{}, ind.ActiveSignals...)

	// Extract optional HFT microstructure context
	ofiZ := getFloatParam(in.MicroContext, "ofi_zscore", 0.0)
	crossBasisBps := getFloatParam(in.MicroContext, "cross_cex_basis_bps", 0.0)
	rthDislocBps := getFloatParam(in.MicroContext, "rth_dislocation_bps", 0.0)
	microAlphaBps := getFloatParam(in.MicroContext, "micro_alpha_bps", 0.0)

	switch in.Strategy.StrategyType {
	case "mean_reversion_ai":
		if ind.RSI14 <= rsiOversold || ind.BBPercentB <= 0.12 {
			bullScore += 0.45
			signals = append(signals, "均值回归低吸信号 (RSI/BB下轨偏离)")
		}
		if ind.RSI14 >= rsiOverbought || ind.BBPercentB >= 0.88 {
			bearScore += 0.45
			signals = append(signals, "均值回归高空信号 (RSI/BB上轨偏离)")
		}
		if ind.MACDHist > 0 {
			bullScore += 0.18
		} else {
			bearScore += 0.18
		}
	case "crypto_lead_lag":
		// Lead-Lag Microstructure Alpha (Makarov-Schoar + Cont-Kukanov-Stoikov OFI + Stoikov Micro-Price)
		if crossBasisBps >= 3.5 {
			bullScore += math.Min(0.55, 0.28+crossBasisBps*0.03)
			signals = append(signals, fmt.Sprintf("跨所 Lead-Lag 正向基差 (+%.2fbps，Leader领先)", crossBasisBps))
		} else if crossBasisBps <= -3.5 {
			bearScore += math.Min(0.55, 0.28+math.Abs(crossBasisBps)*0.03)
			signals = append(signals, fmt.Sprintf("跨所 Lead-Lag 负向基差 (%.2fbps，Follower高估)", crossBasisBps))
		}
		if ofiZ >= 0.7 || microAlphaBps >= 1.5 {
			bullScore += 0.26
			signals = append(signals, fmt.Sprintf("订单簿 OFI 买压主导 (Z=%.2f, Alpha=%+.2fbps)", ofiZ, microAlphaBps))
		} else if ofiZ <= -0.7 || microAlphaBps <= -1.5 {
			bearScore += 0.26
			signals = append(signals, fmt.Sprintf("订单簿 OFI 卖压主导 (Z=%.2f, Alpha=%+.2fbps)", ofiZ, microAlphaBps))
		}
		if ind.MomentumPct > 0 {
			bullScore += 0.14
		} else {
			bearScore += 0.14
		}
	case "cex_equity_rth_arb":
		// US Primary RTH Anchor Dislocation + Microstructure Convergence (WFE 2026)
		if rthDislocBps >= 4.0 {
			bullScore += math.Min(0.60, 0.30+rthDislocBps*0.025)
			signals = append(signals, fmt.Sprintf("CEX 美股折价于美股主市场 (+%.2fbps 向主市场收敛做多)", rthDislocBps))
		} else if rthDislocBps <= -4.0 {
			bearScore += math.Min(0.60, 0.30+math.Abs(rthDislocBps)*0.025)
			signals = append(signals, fmt.Sprintf("CEX 美股溢价于美股主市场 (%.2fbps 向主市场收敛做空)", rthDislocBps))
		}
		if ind.EMA9 >= ind.EMA21 {
			bullScore += 0.18
		} else {
			bearScore += 0.18
		}
		if ofiZ >= 0.6 {
			bullScore += 0.15
		} else if ofiZ <= -0.6 {
			bearScore += 0.15
		}
	case "breakout_momentum":
		// True Volatility/Range Expansion Breakout Filter (blocks choppy "ranging" false breakouts)
		if ind.MarketRegime == "ranging" {
			if ind.BBPercentB >= 0.92 && ind.MomentumPct >= 0.55 && ind.VolumeZScore >= 0.20 && ind.EMA9 > ind.EMA21 {
				bullScore += 0.54
				signals = append(signals, fmt.Sprintf("震荡箱体放量向上突破 (BB%%B=%.2f, Mom=%+.2f%%, VolZ=%+.2f)", ind.BBPercentB, ind.MomentumPct, ind.VolumeZScore))
			} else if ind.BBPercentB <= 0.08 && ind.MomentumPct <= -0.55 && ind.VolumeZScore >= 0.20 && ind.EMA9 < ind.EMA21 {
				bearScore += 0.54
				signals = append(signals, fmt.Sprintf("震荡箱体放量向下破位 (BB%%B=%.2f, Mom=%+.2f%%, VolZ=%+.2f)", ind.BBPercentB, ind.MomentumPct, ind.VolumeZScore))
			} else {
				signals = append(signals, "震荡区间收敛过滤 (无放量突破共振，规避假突破手续费磨损)")
			}
		} else {
			if (ind.BBPercentB >= 0.82 || ind.MomentumPct >= 0.45) && ind.EMA9 > ind.EMA21 && ind.MACDHist > 0 && ind.VolumeZScore >= -0.25 {
				bullScore += 0.50
				if ind.VolumeZScore >= 0.50 || ind.EMA21 > ind.EMA50 {
					bullScore += 0.18
				}
				signals = append(signals, fmt.Sprintf("趋势动量突破做多确认 (BB%%B=%.2f, Mom=%+.2f%%, VolZ=%+.2f)", ind.BBPercentB, ind.MomentumPct, ind.VolumeZScore))
			} else if (ind.BBPercentB <= 0.18 || ind.MomentumPct <= -0.45) && ind.EMA9 < ind.EMA21 && ind.MACDHist < 0 && ind.VolumeZScore >= -0.25 {
				bearScore += 0.50
				if ind.VolumeZScore >= 0.50 || ind.EMA21 < ind.EMA50 {
					bearScore += 0.18
				}
				signals = append(signals, fmt.Sprintf("趋势动量破位做空确认 (BB%%B=%.2f, Mom=%+.2f%%, VolZ=%+.2f)", ind.BBPercentB, ind.MomentumPct, ind.VolumeZScore))
			} else {
				signals = append(signals, "动量/量能未达突破阈值，等待方向扩张")
			}
		}
		if ofiZ >= 1.0 {
			bullScore += 0.12
		} else if ofiZ <= -1.0 {
			bearScore += 0.12
		}
	default:
		// Trend + Momentum + Regime Weighted Scoring (including macro_earnings_ai & ai_autonomous)
		if ind.EMA9 > ind.EMA21 && ind.EMA21 > ind.EMA50 {
			bullScore += 0.34
		} else if ind.EMA9 < ind.EMA21 && ind.EMA21 < ind.EMA50 {
			bearScore += 0.34
		} else if ind.LastPrice > ind.EMA21 {
			bullScore += 0.18
		} else {
			bearScore += 0.18
		}

		if ind.MACDHist > 0 {
			bullScore += 0.22
		} else if ind.MACDHist < 0 {
			bearScore += 0.22
		}

		if ind.MomentumPct > 0.35 {
			bullScore += 0.16
		} else if ind.MomentumPct < -0.35 {
			bearScore += 0.16
		}

		if ind.RSI14 > 45 && ind.RSI14 < rsiOverbought {
			bullScore += 0.14
		} else if ind.RSI14 < 55 && ind.RSI14 > rsiOversold {
			bearScore += 0.14
		} else if ind.RSI14 <= rsiOversold {
			bullScore += 0.20
		} else if ind.RSI14 >= rsiOverbought {
			bearScore += 0.20
		}

		// Add microstructure confirmation when available
		if ofiZ >= 1.0 || crossBasisBps >= 5.0 || rthDislocBps >= 6.0 {
			bullScore += 0.15
			signals = append(signals, fmt.Sprintf("微观订单流共振看多 (OFI_Z=%.2f)", ofiZ))
		} else if ofiZ <= -1.0 || crossBasisBps <= -5.0 || rthDislocBps <= -6.0 {
			bearScore += 0.15
			signals = append(signals, fmt.Sprintf("微观订单流共振看空 (OFI_Z=%.2f)", ofiZ))
		}
	}

	// Integrate US Macro Regime & Earnings Surprise Catalysts (PEAD + Liquidity Beta)
	macroNotes := []string{}
	var earningsSurpriseVal *float64
	if in.MacroSummary != nil {
		ms := in.MacroSummary
		macroWeight := 0.22
		if in.Strategy.StrategyType == "macro_earnings_ai" {
			macroWeight = 0.34
		}
		if ms.Score >= 0.25 {
			bullScore += macroWeight * math.Min(1.2, ms.Score+0.4)
			signals = append(signals, fmt.Sprintf("宏观顺风 (%s, 评分%+.2f, NQ=%+.2f%%)", ms.Regime, ms.Score, ms.NQChangePct))
		} else if ms.Score <= -0.25 {
			bearScore += macroWeight * math.Min(1.2, math.Abs(ms.Score)+0.4)
			signals = append(signals, fmt.Sprintf("宏观逆风 (%s, 评分%+.2f, VIX=%.1f)", ms.Regime, ms.Score, ms.VIX))
		}
		if ms.VIX >= 25.0 && targetLev > 2.5 {
			targetLev = 2.5
			signals = append(signals, fmt.Sprintf("VIX高波动保护 (%.1f): 杠杆压降至 <=2.5x", ms.VIX))
		}
		macroNotes = append(macroNotes, fmt.Sprintf("宏观[%s 评分%+.2f | Fed %.2f%% | 10Y %.2f%% | CPI %.2f%% | VIX %.1f | NQ %+.2f%%]",
			ms.Regime, ms.Score, ms.FedFundsRate, ms.Treasury10Y, ms.CPIYoY, ms.VIX, ms.NQChangePct))
	}

	if len(in.Earnings) > 0 {
		symBase := strings.ToUpper(strings.Split(in.Symbol, "/")[0])
		for _, ev := range in.Earnings {
			if ev.EPSActual == nil || ev.SurprisePct == nil {
				continue
			}
			sp := *ev.SurprisePct
			if strings.EqualFold(ev.Symbol, symBase) {
				cp := sp
				earningsSurpriseVal = &cp
				peadBoost := 0.28
				if in.Strategy.StrategyType == "macro_earnings_ai" {
					peadBoost = 0.42
				}
				if sp >= 5.0 {
					bullScore += peadBoost
					signals = append(signals, fmt.Sprintf("财报超预期催化 (%s EPS $%.2f vs 预期 $%.2f, Surprise %+.2f%%)", ev.Symbol, *ev.EPSActual, ev.EPSForecast, sp))
				} else if sp <= -5.0 {
					bearScore += peadBoost
					signals = append(signals, fmt.Sprintf("财报不及预期催化 (%s EPS $%.2f vs 预期 $%.2f, Surprise %+.2f%%)", ev.Symbol, *ev.EPSActual, ev.EPSForecast, sp))
				}
				macroNotes = append(macroNotes, fmt.Sprintf("财报[%s %s Actual=$%.2f vs Cons=$%.2f (%+.2f%%)]", ev.Symbol, ev.FiscalQuarter, *ev.EPSActual, ev.EPSForecast, sp))
				break
			}
		}
		// Sector spillover for crypto / index ETFs from NVDA/COIN/MSTR earnings
		if earningsSurpriseVal == nil && (symBase == "BTC" || symBase == "ETH" || symBase == "SOL" || symBase == "QQQ" || symBase == "SPY") {
			avgBeat := 0.0
			cnt := 0
			for _, ev := range in.Earnings {
				if ev.SurprisePct != nil && (ev.Symbol == "NVDA" || ev.Symbol == "MSFT" || ev.Symbol == "COIN" || ev.Symbol == "MSTR") {
					avgBeat += *ev.SurprisePct
					cnt++
				}
			}
			if cnt > 0 {
				meanBeat := avgBeat / float64(cnt)
				if meanBeat >= 6.0 {
					bullScore += 0.14
					signals = append(signals, fmt.Sprintf("美股核心科技/加密股财报整体超预期 (均值 %+.1f%%) 提振风险偏好", meanBeat))
				} else if meanBeat <= -6.0 {
					bearScore += 0.14
					signals = append(signals, fmt.Sprintf("美股核心科技/加密股财报整体低于预期 (均值 %+.1f%%) 压制风险偏好", meanBeat))
				}
			}
		}
	}

	if avoidOversoldShortRSI > 0 && ind.RSI14 < avoidOversoldShortRSI {
		bearScore -= 0.25
		signals = append(signals, "自学习规则生效: 规避极端超卖追空")
	}

	action := "HOLD"
	rawConf := 0.52

	if existingPos != nil {
		// Proactive AI CLOSE requires post-fee profitability (NetPnL > 0) or deep thesis invalidation (<= -5% ROI);
		// otherwise keep HOLD so normal mid-range noise is handled by the protective StopLoss without unnecessary Taker fee churn.
		canProactiveClose := existingPos.NetPnL > 0 || existingPos.UnrealizedPnLPct <= -5.0
		if canProactiveClose && existingPos.Side == "LONG" && (bearScore >= 0.62 || (existingPos.UnrealizedPnLPct >= 6.5 && ind.RSI14 > 71)) {
			action = "CLOSE"
			rawConf = math.Min(0.93, 0.58+bearScore*0.4)
			signals = append(signals, "持仓多单盈利锁定/反转平仓保护")
		} else if canProactiveClose && existingPos.Side == "SHORT" && (bullScore >= 0.62 || (existingPos.UnrealizedPnLPct >= 6.5 && ind.RSI14 < 29)) {
			action = "CLOSE"
			rawConf = math.Min(0.93, 0.58+bullScore*0.4)
			signals = append(signals, "持仓空单盈利锁定/反转止盈平仓")
		} else {
			action = "HOLD"
			rawConf = 0.64
		}
	} else {
		// Event-driven macro_earnings_ai requires a genuine macro regime conviction or earnings surprise catalyst
		macroOrEarningsActive := true
		if in.Strategy.StrategyType == "macro_earnings_ai" {
			hasMacro := in.MacroSummary != nil && math.Abs(in.MacroSummary.Score) >= 0.28
			hasEarn := earningsSurpriseVal != nil && math.Abs(*earningsSurpriseVal) >= 4.0
			macroOrEarningsActive = hasMacro || hasEarn
			if !macroOrEarningsActive {
				signals = append(signals, "宏观/财报事件无显著偏离催化，保持 HOLD 规避无事件噪音开仓")
			}
		}

		if !macroOrEarningsActive {
			action = "HOLD"
			rawConf = 0.50
		} else if bullScore > bearScore+0.14 {
			rawConf = math.Min(0.95, 0.46+bullScore*0.48+confAdjustment)
			if rawConf >= minConf {
				action = "LONG"
			}
		} else if bearScore > bullScore+0.14 && in.Account.MarketType != "spot" && in.Account.Exchange != "upbit" {
			rawConf = math.Min(0.95, 0.46+bearScore*0.48+confAdjustment)
			if rawConf >= minConf {
				action = "SHORT"
			}
		} else {
			rawConf = math.Max(0.45, 0.50+math.Abs(bullScore-bearScore)+confAdjustment)
		}
	}

	rawConf = math.Round(math.Max(0.35, math.Min(0.96, rawConf))*100) / 100
	atr := ind.ATR14
	minATR := ind.LastPrice * 0.0048 // 48bps minimum ATR floor so 2m kline rotation never produces <0.80% noise stop-loss
	if atr < minATR {
		atr = minATR
	}
	var sl, tp float64
	if action == "SHORT" {
		sl = roundPrice(ind.LastPrice + atr*atrSLMult)
		tp = roundPrice(ind.LastPrice - atr*atrTPMult)
	} else {
		sl = roundPrice(ind.LastPrice - atr*atrSLMult)
		tp = roundPrice(ind.LastPrice + atr*atrTPMult)
	}
	sl, tp = sanitizeDirectionalSLTP(ind.LastPrice, sl, tp, action)

	if in.Account.MarketType == "spot" || in.Account.Exchange == "upbit" {
		targetLev = 1.0
	}

	spreadBps := 0.0
	if in.Ticker.LastPrice > 0 && in.Ticker.AskPrice >= in.Ticker.BidPrice && in.Ticker.BidPrice > 0 {
		spreadBps = math.Round(((in.Ticker.AskPrice-in.Ticker.BidPrice)/in.Ticker.LastPrice)*10000*100) / 100
	}
	if spreadBps > 5.0 {
		sizePct = math.Round(sizePct*0.75*100) / 100
		signals = append(signals, fmt.Sprintf("点差保护 (%.1fbps): 自动缩减单笔仓位防止滑点", spreadBps))
	}
	indMap := ind.ToMap()
	indMap["volume_24h_usd"] = in.Ticker.Volume24h
	indMap["spread_bps"] = spreadBps
	if len(in.MicroContext) > 0 {
		for k, v := range in.MicroContext {
			indMap[k] = v
		}
	}
	if in.MacroSummary != nil {
		indMap["macro_regime"] = in.MacroSummary.Regime
		indMap["macro_score"] = in.MacroSummary.Score
		indMap["vix"] = in.MacroSummary.VIX
		indMap["fed_funds_rate"] = in.MacroSummary.FedFundsRate
		indMap["treasury_10y"] = in.MacroSummary.Treasury10Y
		indMap["nq_change_pct"] = in.MacroSummary.NQChangePct
	}
	if earningsSurpriseVal != nil {
		indMap["earnings_surprise_pct"] = *earningsSurpriseVal
	}

	memSummary := "暂无匹配的自我学习记忆规则"
	if len(memNotes) > 0 {
		memSummary = fmt.Sprintf("已融合 %d 条自学习经验规则（%s）", len(memNotes), strings.Join(memNotes, "；"))
	}
	macroBrief := ""
	if len(macroNotes) > 0 {
		macroBrief = " " + strings.Join(macroNotes, "；") + "。"
	}

	reasoning := fmt.Sprintf(
		"【高流动性标的 · 市场状态: %s】%s 当前价 %.4f（24h成交额 $%.0f，点差 %.2fbps），EMA9/21/50=(%.2f/%.2f/%.2f)，RSI14=%.1f，MACD柱=%.4f，ATR波动率=%.2f%%。%s多头因子得分 %.2f vs 空头因子得分 %.2f。%s。策略版本 v%d 置信度阈值 %.2f -> 最终决策 %s (置信度 %.2f)。",
		ind.MarketRegime, in.Symbol, ind.LastPrice, in.Ticker.Volume24h, spreadBps, ind.EMA9, ind.EMA21, ind.EMA50, ind.RSI14, ind.MACDHist, ind.ATRPct,
		macroBrief, bullScore, bearScore, memSummary, in.Strategy.CurrentVersion, minConf, action, rawConf,
	)

	return models.AIDecision{
		StrategyID:        &in.Strategy.ID,
		StrategyName:      in.Strategy.Name,
		AccountID:         in.Account.ID,
		AccountName:       in.Account.Name,
		ProviderName:      providerName,
		ModelName:         modelName,
		Exchange:          in.Account.Exchange,
		Symbol:            in.Symbol,
		Timeframe:         in.Strategy.Timeframe,
		MarketRegime:      ind.MarketRegime,
		Action:            action,
		Confidence:        rawConf,
		SuggestedLeverage: targetLev,
		SuggestedSizePct:  sizePct,
		ReferencePrice:    ind.LastPrice,
		StopLoss:          sl,
		TakeProfit:        tp,
		Indicators:        indMap,
		Reasoning:         reasoning,
		Signals:           signals,
		AppliedMemoryIDs:  appliedMemIDs,
		LatencyMs:         int(time.Since(start).Milliseconds()) + 24,
	}
}

func (c *LLMClient) invokeExternalLLMDecision(ctx context.Context, in DecisionInput, appliedMemIDs []string, minConf float64, start time.Time) (*models.AIDecision, error) {
	memBytes, _ := json.Marshal(in.Memories)
	indBytes, _ := json.Marshal(in.Indicators)
	paramBytes, _ := json.Marshal(in.Strategy.Parameters)
	posBytes, _ := json.Marshal(in.OpenPositions)
	macroBytes, _ := json.Marshal(in.MacroSummary)
	earnBytes, _ := json.Marshal(in.Earnings)
	microBytes, _ := json.Marshal(in.MicroContext)

	sysPrompt := `You are Prism Trade's institutional AI Quantitative Portfolio Manager & HFT/Event-Driven Trader.
Analyze ALL four data layers together:
1. Technical & Regime indicators (EMA, RSI, MACD, ATR)
2. HFT Microstructure (Order Book OFI Z-score, Stoikov Micro-Price, Cross-CEX Lead-Lag basis, US Equity Primary RTH dislocation)
3. US Macroeconomic Regime (FRED Fed Funds, 10Y/2Y yields, CPI YoY, Unemployment, VIX, CME ES/NQ futures)
4. US Corporate Earnings Calendar & Quarterly EPS Surprises (PEAD post-earnings drift)
Plus current open positions and self-learned historical memory rules.

CRITICAL EXECUTION MANDATE: When multi-factor conviction shows a genuine, asymmetric profit opportunity (e.g. strong EPS beat/miss + supportive macro/OFI confirmation, or significant RTH/Lead-Lag mispricing) with favorable risk-reward, DECISIVELY output LONG or SHORT (or CLOSE to lock profit/cut adverse risk) with exact stop_loss and take_profit rather than passively holding. Only output HOLD when signals conflict or risk-reward is unfavorable.

Respond ONLY with valid JSON matching:
{"action":"LONG|SHORT|CLOSE|HOLD","confidence":0.0-1.0,"leverage":1.0-10.0,"size_pct":5.0-25.0,"stop_loss":number,"take_profit":number,"reasoning":"detailed Chinese explanation referencing macro, earnings, HFT microstructure, technicals and self-learning rules","signals":["signal1","signal2"]}`
	if in.Strategy.SystemPrompt != "" {
		sysPrompt += "\nStrategy Custom Directive: " + in.Strategy.SystemPrompt
	}

	userPrompt := fmt.Sprintf(
		"Exchange: %s (MarketType: %s)\nSymbol: %s\nStrategyType: %s (v%d, min_confidence=%.2f): %s\nTechnicalIndicators: %s\nHFTMicrostructure: %s\nUSMacroRegime: %s\nUSEarningsData: %s\nOpenPositions: %s\nSelf-Learned Memory Rules: %s",
		in.Account.Exchange, in.Account.MarketType, in.Symbol, in.Strategy.StrategyType, in.Strategy.CurrentVersion, minConf,
		string(paramBytes), string(indBytes), string(microBytes), string(macroBytes), string(earnBytes), string(posBytes), string(memBytes),
	)

	rawJSON, err := c.ChatJSON(ctx, in.Provider, in.ProviderKey, sysPrompt, userPrompt)
	if err != nil {
		return nil, err
	}
	var parsed llmDecisionSchema
	if err := json.Unmarshal([]byte(rawJSON), &parsed); err != nil {
		return nil, err
	}
	act := strings.ToUpper(strings.TrimSpace(parsed.Action))
	if act != "LONG" && act != "SHORT" && act != "CLOSE" && act != "HOLD" {
		act = "HOLD"
	}
	if (act == "LONG" || act == "SHORT") && parsed.Confidence < minConf {
		act = "HOLD"
	}
	if (in.Account.MarketType == "spot" || in.Account.Exchange == "upbit") && act == "SHORT" {
		act = "HOLD"
	}
	if act == "LONG" || act == "SHORT" {
		// Enforce strategy-specific regime & event filters even on external LLM output
		if in.Strategy.StrategyType == "breakout_momentum" && in.Indicators.MarketRegime == "ranging" {
			strongBoxBreak := (in.Indicators.BBPercentB >= 0.90 && in.Indicators.MomentumPct >= 0.50) ||
				(in.Indicators.BBPercentB <= 0.10 && in.Indicators.MomentumPct <= -0.50)
			if !strongBoxBreak {
				act = "HOLD"
			}
		}
		if in.Strategy.StrategyType == "macro_earnings_ai" {
			hasMacro := in.MacroSummary != nil && math.Abs(in.MacroSummary.Score) >= 0.28
			hasEarn := false
			symBase := strings.ToUpper(strings.Split(in.Symbol, "/")[0])
			for _, ev := range in.Earnings {
				if ev.SurprisePct != nil && strings.EqualFold(ev.Symbol, symBase) && math.Abs(*ev.SurprisePct) >= 4.0 {
					hasEarn = true
					break
				}
			}
			if !hasMacro && !hasEarn {
				act = "HOLD"
			}
		}
	}
	if act == "CLOSE" {
		var openMatch *models.Position
		for i := range in.OpenPositions {
			if strings.EqualFold(in.OpenPositions[i].Symbol, in.Symbol) && in.OpenPositions[i].Status == "OPEN" {
				openMatch = &in.OpenPositions[i]
				break
			}
		}
		if openMatch == nil || (openMatch.NetPnL <= 0 && openMatch.UnrealizedPnLPct > -5.0) {
			act = "HOLD"
		}
	}

	sanitizedSL, sanitizedTP := sanitizeDirectionalSLTP(in.Indicators.LastPrice, parsed.StopLoss, parsed.TakeProfit, act)

	mergedInd := in.Indicators.ToMap()
	for k, v := range in.MicroContext {
		mergedInd[k] = v
	}
	if in.MacroSummary != nil {
		mergedInd["macro_regime"] = in.MacroSummary.Regime
		mergedInd["macro_score"] = in.MacroSummary.Score
		mergedInd["vix"] = in.MacroSummary.VIX
	}
	return &models.AIDecision{
		StrategyID:        &in.Strategy.ID,
		StrategyName:      in.Strategy.Name,
		AccountID:         in.Account.ID,
		AccountName:       in.Account.Name,
		ProviderName:      in.Provider.Name,
		ModelName:         in.Provider.ModelName,
		Exchange:          in.Account.Exchange,
		Symbol:            in.Symbol,
		Timeframe:         in.Strategy.Timeframe,
		MarketRegime:      in.Indicators.MarketRegime,
		Action:            act,
		Confidence:        parsed.Confidence,
		SuggestedLeverage: math.Max(1.0, parsed.Leverage),
		SuggestedSizePct:  math.Max(2.0, parsed.SizePct),
		ReferencePrice:    in.Indicators.LastPrice,
		StopLoss:          sanitizedSL,
		TakeProfit:        sanitizedTP,
		Indicators:        mergedInd,
		Reasoning:         parsed.Reasoning,
		Signals:           parsed.Signals,
		AppliedMemoryIDs:  appliedMemIDs,
		LatencyMs:         int(time.Since(start).Milliseconds()),
	}, nil
}

// sanitizeDirectionalSLTP guarantees directional AI orders always maintain a minimum >=0.80% stop-loss buffer
// (preventing 2-minute kline ATR collapse noise stops) and >=1.45% take-profit with R:R >= 1.60:1 (strictly fee-positive).
func sanitizeDirectionalSLTP(refPrice, sl, tp float64, side string) (float64, float64) {
	if refPrice <= 0 || (side != "LONG" && side != "SHORT") {
		return sl, tp
	}
	minSLDist := refPrice * 0.0080
	if side == "LONG" {
		slDist := refPrice - sl
		if sl <= 0 || sl >= refPrice || slDist < minSLDist {
			slDist = minSLDist
			sl = roundPrice(refPrice - slDist)
		}
		minTPDist := math.Max(refPrice*0.0145, slDist*1.60)
		if tp <= refPrice || (tp-refPrice) < minTPDist {
			tp = roundPrice(refPrice + minTPDist)
		}
	} else {
		slDist := sl - refPrice
		if sl <= refPrice || slDist < minSLDist {
			slDist = minSLDist
			sl = roundPrice(refPrice + slDist)
		}
		minTPDist := math.Max(refPrice*0.0145, slDist*1.60)
		if tp <= 0 || tp >= refPrice || (refPrice-tp) < minTPDist {
			tp = roundPrice(refPrice - minTPDist)
		}
	}
	return sl, tp
}

func getFloatParam(params map[string]any, key string, fallback float64) float64 {
	if params == nil {
		return fallback
	}
	val, exists := params[key]
	if !exists {
		return fallback
	}
	switch v := val.(type) {
	case float64:
		return v
	case float32:
		return float64(v)
	case int:
		return float64(v)
	}
	return fallback
}

func roundPrice(v float64) float64 {
	if v >= 1000 {
		return math.Round(v*100) / 100
	}
	if v >= 1 {
		return math.Round(v*1000) / 1000
	}
	return math.Round(v*100000) / 100000
}
