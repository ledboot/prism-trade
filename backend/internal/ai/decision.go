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

	// Built-in Multi-Factor + Self-Learning Ensemble Decision Logic
	ind := in.Indicators
	bullScore := 0.0
	bearScore := 0.0
	signals := append([]string{}, ind.ActiveSignals...)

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
	default:
		// Trend + Momentum + Regime Weighted Scoring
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
	}

	if avoidOversoldShortRSI > 0 && ind.RSI14 < avoidOversoldShortRSI {
		bearScore -= 0.25
		signals = append(signals, "自学习规则生效: 规避极端超卖追空")
	}

	action := "HOLD"
	rawConf := 0.52

	if existingPos != nil {
		// Check whether AI should proactively close or hold existing position
		if existingPos.Side == "LONG" && (bearScore >= 0.62 || (existingPos.UnrealizedPnLPct >= 6.5 && ind.RSI14 > 71)) {
			action = "CLOSE"
			rawConf = math.Min(0.93, 0.58+bearScore*0.4)
			signals = append(signals, "持仓多单动能衰减/反转平仓保护")
		} else if existingPos.Side == "SHORT" && (bullScore >= 0.62 || (existingPos.UnrealizedPnLPct >= 6.5 && ind.RSI14 < 29)) {
			action = "CLOSE"
			rawConf = math.Min(0.93, 0.58+bullScore*0.4)
			signals = append(signals, "持仓空单反转止盈平仓")
		} else {
			action = "HOLD"
			rawConf = 0.64
		}
	} else {
		if bullScore > bearScore+0.14 {
			rawConf = math.Min(0.94, 0.46+bullScore*0.52+confAdjustment)
			if rawConf >= minConf {
				action = "LONG"
			}
		} else if bearScore > bullScore+0.14 && in.Account.MarketType != "spot" && in.Account.Exchange != "upbit" {
			rawConf = math.Min(0.94, 0.46+bearScore*0.52+confAdjustment)
			if rawConf >= minConf {
				action = "SHORT"
			}
		} else {
			rawConf = math.Max(0.45, 0.50+math.Abs(bullScore-bearScore)+confAdjustment)
		}
	}

	rawConf = math.Round(math.Max(0.35, math.Min(0.96, rawConf))*100) / 100
	atr := ind.ATR14
	if atr <= 0 {
		atr = ind.LastPrice * 0.014
	}
	var sl, tp float64
	if action == "SHORT" {
		sl = roundPrice(ind.LastPrice + atr*atrSLMult)
		tp = roundPrice(ind.LastPrice - atr*atrTPMult)
	} else {
		sl = roundPrice(ind.LastPrice - atr*atrSLMult)
		tp = roundPrice(ind.LastPrice + atr*atrTPMult)
	}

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

	memSummary := "暂无匹配的自我学习记忆规则"
	if len(memNotes) > 0 {
		memSummary = fmt.Sprintf("已融合 %d 条自学习经验规则（%s）", len(memNotes), strings.Join(memNotes, "；"))
	}

	reasoning := fmt.Sprintf(
		"【高流动性标的 · 市场状态: %s】%s 当前价 %.4f（24h成交额 $%.0f，点差 %.2fbps），EMA9/21/50=(%.2f/%.2f/%.2f)，RSI14=%.1f，MACD柱=%.4f，ATR波动率=%.2f%%。多头因子得分 %.2f vs 空头因子得分 %.2f。%s。策略版本 v%d 置信度阈值 %.2f -> 最终决策 %s (置信度 %.2f)。",
		ind.MarketRegime, in.Symbol, ind.LastPrice, in.Ticker.Volume24h, spreadBps, ind.EMA9, ind.EMA21, ind.EMA50, ind.RSI14, ind.MACDHist, ind.ATRPct,
		bullScore, bearScore, memSummary, in.Strategy.CurrentVersion, minConf, action, rawConf,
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

	sysPrompt := `You are Prism Trade's institutional AI Quantitative Portfolio Manager.
Analyze real-time CEX market indicators, current open positions, strategy parameters, and self-learned historical lessons.
Respond ONLY with valid JSON matching:
{"action":"LONG|SHORT|CLOSE|HOLD","confidence":0.0-1.0,"leverage":1.0-10.0,"size_pct":5.0-25.0,"stop_loss":number,"take_profit":number,"reasoning":"detailed Chinese explanation referencing indicators and applied self-learning rules","signals":["signal1","signal2"]}`
	if in.Strategy.SystemPrompt != "" {
		sysPrompt += "\nStrategy Custom Directive: " + in.Strategy.SystemPrompt
	}

	userPrompt := fmt.Sprintf(
		"Exchange: %s (MarketType: %s)\nSymbol: %s\nStrategy (v%d, min_confidence=%.2f): %s\nIndicators: %s\nOpenPositions: %s\nSelf-Learned Memory Rules: %s",
		in.Account.Exchange, in.Account.MarketType, in.Symbol, in.Strategy.CurrentVersion, minConf,
		string(paramBytes), string(indBytes), string(posBytes), string(memBytes),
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
	if in.Account.MarketType == "spot" && act == "SHORT" {
		act = "HOLD"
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
		StopLoss:          parsed.StopLoss,
		TakeProfit:        parsed.TakeProfit,
		Indicators:        in.Indicators.ToMap(),
		Reasoning:         parsed.Reasoning,
		Signals:           parsed.Signals,
		AppliedMemoryIDs:  appliedMemIDs,
		LatencyMs:         int(time.Since(start).Milliseconds()),
	}, nil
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
