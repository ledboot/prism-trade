package db

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"time"

	"golang.org/x/crypto/bcrypt"

	"github.com/prism-trade/backend/internal/config"
	"github.com/prism-trade/backend/internal/models"
)

func (r *Repository) SeedInitialData(ctx context.Context, cfg *config.Config, priceFn func(exchange, symbol string) float64) error {
	// 1. Ensure Admin User exists
	var userCount int
	if err := r.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM users`).Scan(&userCount); err != nil {
		return err
	}
	if userCount == 0 {
		hash, err := bcrypt.GenerateFromPassword([]byte(cfg.AdminPassword), bcrypt.DefaultCost)
		if err != nil {
			return err
		}
		if _, err := r.CreateUser(ctx, cfg.AdminUsername, cfg.AdminEmail, string(hash), "admin"); err != nil {
			return err
		}
		log.Printf("[seed] created default admin user '%s'", cfg.AdminUsername)
	}

	// 2. Ensure Default AI Providers exist
	var providerCount int
	_ = r.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM ai_providers`).Scan(&providerCount)
	var defaultProviderID string
	if providerCount == 0 {
		openAIDefault := cfg.OpenAIAPIKey != ""
		ens, err := r.UpsertAIProvider(ctx, models.AIProvider{
			Name:         "Prism Quant-AI Hybrid Ensemble",
			ProviderType: "ensemble",
			BaseURL:      "internal://quant-ensemble-v2",
			ModelName:    "prism-alpha-ensemble-v2",
			Temperature:  0.15,
			MaxTokens:    2048,
			IsDefault:    !openAIDefault,
			Enabled:      true,
		}, "")
		if err == nil {
			defaultProviderID = ens.ID
		}

		openAIProvider, err := r.UpsertAIProvider(ctx, models.AIProvider{
			Name:         "OpenAI / DeepSeek Compatible LLM",
			ProviderType: "openai",
			BaseURL:      cfg.OpenAIBaseURL,
			ModelName:    cfg.OpenAIModel,
			Temperature:  0.2,
			MaxTokens:    2048,
			IsDefault:    openAIDefault,
			Enabled:      openAIDefault,
		}, cfg.OpenAIAPIKey)
		if err == nil && openAIDefault {
			defaultProviderID = openAIProvider.ID
		}
	} else {
		p, _, err := r.GetAIProviderWithSecret(ctx, "")
		if err == nil {
			defaultProviderID = p.ID
		}
	}

	if !cfg.SeedDemoData {
		return nil
	}

	var accCount int
	_ = r.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM trading_accounts`).Scan(&accCount)
	if accCount > 0 {
		return nil
	}

	log.Printf("[seed] bootstrapping initial multi-exchange accounts, strategies, trades, replays & self-learning memories...")

	// 3. Create 6 Exchange Accounts (Binance, OKX, Upbit, Gate, Bybit, Bitget)
	seedAccounts := []struct {
		Name       string
		Exchange   string
		MarketType string
		Currency   string
		Capital    float64
		Notes      string
		KeyLabel   string
		SampleKey  string
		SampleSec  string
		Passphrase string
	}{
		{"Binance USDⓈ-M Alpha 主账户", "binance", "futures", "USDT", 50000, "主力合约趋势与AI自适应账户", "Binance Perp Trading Key", "bn_demo_89f2a71c44e9b012a981", "bn_sec_991a72b83c74d56e12f3a890", ""},
		{"OKX 统一交易组合账户", "okx", "unified", "USDT", 40000, "OKX V5 统一保证金多币种量化", "OKX V5 Simulated Key", "okx_sim_45c8d91e23f091ab7721", "okx_sec_882c19d74e55a1209f83b112", "prism_okx_pass"},
		{"Upbit 现货主流币动量账户", "upbit", "spot", "USDT", 25000, "Upbit 现货高流动性波段捕获", "Upbit OpenAPI Spot Key", "upbit_ak_771d82e93a40c1182f90", "upbit_sk_552e19a83c74b0019d82e110", ""},
		{"Gate.io 永续合约网格/反转账户", "gate", "futures", "USDT", 20000, "Gate APIv4 中小市值与主流均值回归", "Gate Futures v4 Key", "gate_v4_319a82c74e11b902f741", "gate_sec_618b92d03e44c712a903f118", ""},
		{"Bybit UTA 趋势突破账户", "bybit", "unified", "USDT", 35000, "Bybit V5 统一账户突破动量策略", "Bybit UTA V5 Key", "bybit_v5_662f91a04c83d712e905", "bybit_sec_441d82c93a10f823b771c902", ""},
		{"Bitget 混合AI衍生品账户", "bitget", "futures", "USDT", 25000, "Bitget V2 USDT永续AI协同决策账户", "Bitget Mix V2 Key", "bg_v2_910e82a73c41d902f663", "bg_sec_773a19d82e40b119c823a015", "prism_bg_pass"},
	}

	accByEx := map[string]*models.TradingAccount{}
	for _, sa := range seedAccounts {
		acc, err := r.CreateAccount(ctx, models.TradingAccount{
			Name:           sa.Name,
			Exchange:       sa.Exchange,
			MarketType:     sa.MarketType,
			Mode:           "paper",
			Status:         "active",
			BaseCurrency:   sa.Currency,
			InitialCapital: sa.Capital,
			Notes:          sa.Notes,
		})
		if err != nil {
			return fmt.Errorf("seed account %s: %w", sa.Exchange, err)
		}
		accByEx[sa.Exchange] = acc
		_, _ = r.CreateAPIKey(ctx, acc.ID, sa.Exchange, sa.KeyLabel, sa.SampleKey, sa.SampleSec, sa.Passphrase, "0.0.0.0/0", []string{"read", "spot", "futures"}, true)
	}

	// 4. Create Initial Self-Learning Memories
	seedMemories := []models.LearningMemory{
		{
			Category:             "regime_adaptation",
			Exchange:             "ALL",
			Symbol:               "BTC/USDT",
			MarketRegime:         "ranging",
			StrategyType:         "ai_autonomous",
			Title:                "震荡区间降低追涨突破权重，收紧止盈目标",
			RuleContent:          "当布林带带宽低于2.2%且ADX无明显趋势（market_regime=ranging）时，避免在区间上沿做多突破；优先等待RSI<34回踩支撑或将止盈倍数从3.4x ATR下调至2.2x ATR。",
			ActionableAdjustment: map[string]any{"confidence_penalty_breakout": -0.10, "atr_tp_multiplier": 2.2},
			ConfidenceScore:      0.88,
			EffectivenessScore:   0.84,
			Status:               "high_priority",
			Pinned:               true,
		},
		{
			Category:             "exit_optimization",
			Exchange:             "binance",
			Symbol:               "ETH/USDT",
			MarketRegime:         "trending_up",
			StrategyType:         "trend_ai_hybrid",
			Title:                "多头强趋势启用1.4%移动止损锁住MFE浮盈",
			RuleContent:          "历史回放发现ETH永续在MFE超过+4.5%后若无移动止损易发生利润回吐；当浮盈超过1.5x ATR时自动激活1.4%追踪止损。",
			ActionableAdjustment: map[string]any{"trailing_stop_pct": 1.4, "min_mfe_trigger": 3.0},
			ConfidenceScore:      0.85,
			EffectivenessScore:   0.79,
			Status:               "high_priority",
			Pinned:               false,
		},
		{
			Category:             "risk_control",
			Exchange:             "ALL",
			Symbol:               "SOL/USDT",
			MarketRegime:         "high_volatility",
			StrategyType:         "ALL",
			Title:                "高波动行情自动降杠杆至3x以内并放宽止损防扫损",
			RuleContent:          "在高波动状态（ATR/Price > 1.8%）下，SOL容易出现上下插针触发窄止损；单笔杠杆上限压降至3x，ATR止损乘数提高至2.1x。",
			ActionableAdjustment: map[string]any{"max_leverage_cap": 3.0, "atr_sl_multiplier": 2.1},
			ConfidenceScore:      0.82,
			EffectivenessScore:   0.76,
			Status:               "active",
			Pinned:               false,
		},
		{
			Category:             "entry_timing",
			Exchange:             "okx",
			Symbol:               "ALL",
			MarketRegime:         "trending_down",
			StrategyType:         "ai_autonomous",
			Title:                "空头趋势反弹至EMA21受阻再入场做空，禁止RSI<25追空",
			RuleContent:          "回放显示RSI低于25时直接市价追空的MAE均值高达3.8%；等待价格回抽EMA21附近且MACD柱状图二次放大时入场胜率提升19%。",
			ActionableAdjustment: map[string]any{"avoid_oversold_short_rsi": 25.0, "confidence_boost_pullback": 0.08},
			ConfidenceScore:      0.80,
			EffectivenessScore:   0.74,
			Status:               "active",
			Pinned:               false,
		},
	}

	memIDs := []string{}
	for _, m := range seedMemories {
		created, err := r.CreateLearningMemory(ctx, m)
		if err == nil {
			memIDs = append(memIDs, created.ID)
			_, _ = r.Pool.Exec(ctx, `
				UPDATE learning_memories SET times_applied = 9, win_count = 7, loss_count = 2, cumulative_pnl_impact = 1480.50 WHERE id = $1::uuid
			`, created.ID)
		}
	}

	// 5. Create Strategies across Exchanges
	var provPtr *string
	if defaultProviderID != "" {
		provPtr = &defaultProviderID
	}

	strat1, _ := r.CreateStrategy(ctx, models.Strategy{
		Name:              "Binance Alpha 趋势+AI自适应策略",
		Description:       "融合EMA/MACD/RSI多因子信号与AI记忆库增强决策，针对BTC/ETH/SOL永续合约进行趋势跟踪与动态止盈。",
		AccountID:         accByEx["binance"].ID,
		Symbols:           []string{"BTC/USDT", "ETH/USDT", "SOL/USDT"},
		Timeframe:         "15m",
		StrategyType:      "trend_ai_hybrid",
		AIEnabled:         true,
		AIProviderID:      provPtr,
		ReplayIntervalMin: 20,
		AutoEvolve:        true,
		Status:            "running",
		SystemPrompt:      "优先顺应EMA21/EMA50主趋势，结合自我学习经验库规避震荡假突破，严格控制风险收益比>=1.8。",
		Parameters: map[string]any{
			"min_confidence":      0.66,
			"rsi_oversold":        30.0,
			"rsi_overbought":      70.0,
			"atr_sl_multiplier":   1.6,
			"atr_tp_multiplier":   3.2,
			"position_size_pct":   12.0,
			"target_leverage":     4.0,
			"regime_trend_weight": 0.65,
		},
	})

	strat2, _ := r.CreateStrategy(ctx, models.Strategy{
		Name:              "OKX 全天候AI自主多空策略",
		Description:       "基于市场状态识别（趋势/震荡/高波动）聚焦BTC/ETH/SOL高流动性标的的AI自主决策与自动复盘进化。",
		AccountID:         accByEx["okx"].ID,
		Symbols:           []string{"BTC/USDT", "ETH/USDT", "SOL/USDT"},
		Timeframe:         "15m",
		StrategyType:      "ai_autonomous",
		AIEnabled:         true,
		AIProviderID:      provPtr,
		ReplayIntervalMin: 30,
		AutoEvolve:        true,
		Status:            "running",
		SystemPrompt:      "仅交易高流动性深度主流币（BTC/ETH/SOL），根据波动率与盘口点差动态调整仓位。",
	})

	strat3, _ := r.CreateStrategy(ctx, models.Strategy{
		Name:              "Bybit 动量突破+波动率过滤AI策略",
		Description:       "捕捉BTC/ETH/SOL大成交量趋势突破行情，结合AI复盘优化移动止损参数。",
		AccountID:         accByEx["bybit"].ID,
		Symbols:           []string{"BTC/USDT", "ETH/USDT", "SOL/USDT"},
		Timeframe:         "15m",
		StrategyType:      "breakout_momentum",
		AIEnabled:         true,
		AIProviderID:      provPtr,
		ReplayIntervalMin: 30,
		AutoEvolve:        true,
		Status:            "running",
	})

	strat4, _ := r.CreateStrategy(ctx, models.Strategy{
		Name:              "Gate & Bitget 均值回归AI协同策略",
		Description:       "针对布林带极值偏离与成交量衰竭信号的均值回归交易。",
		AccountID:         accByEx["bitget"].ID,
		Symbols:           []string{"ETH/USDT", "BNB/USDT"},
		Timeframe:         "15m",
		StrategyType:      "mean_reversion_ai",
		AIEnabled:         true,
		AIProviderID:      provPtr,
		ReplayIntervalMin: 45,
		AutoEvolve:        true,
		Status:            "running",
	})

	// Evolve strat1 to v2 so version diff timeline is immediately visible
	if strat1 != nil {
		_, _ = r.EvolveStrategyVersion(ctx, strat1.ID, map[string]any{
			"min_confidence":      0.70,
			"rsi_oversold":        32.0,
			"rsi_overbought":      68.0,
			"atr_sl_multiplier":   1.85,
			"atr_tp_multiplier":   3.50,
			"position_size_pct":   12.0,
			"target_leverage":     3.5,
			"regime_trend_weight": 0.72,
		}, "【自学习规则v2】震荡行情提高置信度门槛至0.70，高波动标的杠杆限制<=3.5x。", nil,
			"基于前序12笔仓位回放：收窄假突破损耗并将ATR止损乘数由1.60上调至1.85，减少插针扫损。", "ai_self_learning")
	}

	// 6. Seed Closed Historical Positions & Trades across all 6 Exchanges (anchored to live CEX prices)
	now := time.Now()
	type histTradeSeed struct {
		ex          string
		strat       *models.Strategy
		symbol      string
		side        string
		lev         float64
		notionalUSD float64
		retPct      float64
		daysAgo     int
		reason      string
		replayed    bool
	}

	histSeeds := []histTradeSeed{
		{"binance", strat1, "BTC/USDT", "LONG", 4, 8000, 0.025, 11, "Take-Profit Hit (+2.50%)", true},
		{"okx", strat2, "ETH/USDT", "LONG", 3, 6000, 0.042, 10, "AI Trailing Stop Profit Lock", true},
		{"upbit", nil, "BTC/USDT", "LONG", 1, 4500, 0.024, 9, "Spot Swing Target Reached", true},
		{"gate", strat4, "SOL/USDT", "SHORT", 3, 4200, 0.038, 8, "Mean Reversion Target Hit", true},
		{"bybit", strat3, "SOL/USDT", "LONG", 4, 5000, -0.019, 7, "Stop-Loss Triggered (-1.90%)", true},
		{"bitget", strat4, "ETH/USDT", "SHORT", 3, 5400, 0.027, 6, "AI Regime Reversal Exit", true},
		{"binance", strat1, "SOL/USDT", "LONG", 3, 6000, 0.058, 5, "Take-Profit Hit (+5.80%)", true},
		{"okx", strat2, "BTC/USDT", "SHORT", 3, 6000, -0.009, 4, "Protective Stop-Loss (-0.90%)", true},
		{"bybit", strat3, "BTC/USDT", "LONG", 4, 8500, 0.029, 3, "Breakout Momentum TP", true},
		{"gate", strat4, "ETH/USDT", "LONG", 3, 5200, 0.031, 2, "Bollinger Midline + Upper TP", false},
		{"bitget", strat4, "BNB/USDT", "LONG", 3, 4800, 0.028, 1, "AI Signal Profit Take", false},
		{"binance", strat1, "ETH/USDT", "LONG", 4, 6500, 0.034, 0, "AI Dynamic Take-Profit", false},
	}

	replayedPosIDs := []string{}
	for i, hs := range histSeeds {
		acc := accByEx[hs.ex]
		refPx := priceFn(hs.ex, hs.symbol)
		if refPx <= 0 {
			refPx = 100.0
		}
		entryPx := math.Round(refPx*0.985*10000) / 10000
		exitPx := entryPx * (1.0 + hs.retPct)
		if hs.side == "SHORT" {
			exitPx = entryPx * (1.0 - hs.retPct)
		}
		exitPx = math.Round(exitPx*10000) / 10000
		qty := math.Round((hs.notionalUSD/entryPx)*10000) / 10000

		var stratID *string
		if hs.strat != nil {
			stratID = &hs.strat.ID
		}
		openTime := now.Add(-time.Duration(hs.daysAgo*24+6) * time.Hour)
		closeTime := openTime.Add(5 * time.Hour)

		dec, _ := r.CreateAIDecision(ctx, models.AIDecision{
			StrategyID:        stratID,
			AccountID:         acc.ID,
			ProviderName:      "Prism Quant-AI Hybrid Ensemble",
			ModelName:         "prism-alpha-ensemble-v2",
			Exchange:          hs.ex,
			Symbol:            hs.symbol,
			Timeframe:         "15m",
			MarketRegime:      "trending_up",
			Action:            hs.side,
			Confidence:        0.74 + float64(i%4)*0.04,
			SuggestedLeverage: hs.lev,
			SuggestedSizePct:  10.0,
			ReferencePrice:    entryPx,
			StopLoss:          math.Round(entryPx*0.978*10000) / 10000,
			TakeProfit:        math.Round(entryPx*1.045*10000) / 10000,
			Indicators: map[string]any{
				"rsi_14":  46.5 + float64(i),
				"macd":    18.4,
				"ema_21":  math.Round(entryPx*0.996*100) / 100,
				"ema_50":  math.Round(entryPx*0.989*100) / 100,
				"atr_pct": 1.35,
			},
			Reasoning:        fmt.Sprintf("多周期趋势共振与量价动量确认，结合%d条自我学习经验规则过滤假信号，风控校验通过后执行入场。", len(memIDs)),
			Signals:          []string{"EMA21 > EMA50 多头排列", "MACD 柱状图放量转正", "记忆库规则校验通过"},
			AppliedMemoryIDs: memIDs[:2],
			RiskApproved:     true,
			RiskReason:       "Pre-trade risk checks passed",
			Executed:         true,
			LatencyMs:        142 + i*11,
		})
		var decID *string
		if dec != nil {
			decID = &dec.ID
		}

		notional := entryPx * qty
		margin := notional / hs.lev
		fee := math.Round(notional*0.0004*100) / 100
		sideTrade := "BUY"
		posAct := "OPEN_LONG"
		if hs.side == "SHORT" {
			sideTrade = "SELL"
			posAct = "OPEN_SHORT"
		}

		pos, _, err := r.CreatePositionAndTrade(ctx, models.Position{
			AccountID:        acc.ID,
			StrategyID:       stratID,
			AIDecisionID:     decID,
			Exchange:         hs.ex,
			Symbol:           hs.symbol,
			MarketType:       acc.MarketType,
			Side:             hs.side,
			Leverage:         hs.lev,
			Quantity:         qty,
			EntryPrice:       entryPx,
			MarkPrice:        entryPx,
			LiquidationPrice: entryPx * 0.75,
			MarginUsed:       margin,
			NotionalUSD:      notional,
			FeesPaid:         fee,
			StopLoss:         math.Round(entryPx*0.978*10000) / 10000,
			TakeProfit:       math.Round(entryPx*1.045*10000) / 10000,
			TrailingStopPct:  1.4,
			OpenedAt:         openTime,
		}, models.Trade{
			AccountID:       acc.ID,
			StrategyID:      stratID,
			AIDecisionID:    decID,
			Exchange:        hs.ex,
			ExchangeOrderID: fmt.Sprintf("%s-ord-%d", hs.ex, 10000+i),
			Symbol:          hs.symbol,
			MarketType:      acc.MarketType,
			Side:            sideTrade,
			PositionAction:  posAct,
			OrderType:       "MARKET",
			Quantity:        qty,
			Price:           entryPx,
			NotionalUSD:     notional,
			Fee:             fee,
			FeeAsset:        "USDT",
			SlippageBps:     1.5,
			Mode:            "paper",
			Notes:           "AI Quantitative Entry",
			ExecutedAt:      openTime,
		})
		if err == nil && pos != nil {
			peakPrice := exitPx * 1.006
			if hs.side == "SHORT" {
				peakPrice = exitPx * 0.994
			}
			_, _ = r.UpdatePositionMarkPrice(ctx, *pos, peakPrice)
			closedPos, _, err := r.ClosePosition(ctx, pos.ID, exitPx, fee, hs.reason, fmt.Sprintf("%s-close-%d", hs.ex, 20000+i), "paper")
			if err == nil && closedPos != nil {
				_, _ = r.Pool.Exec(ctx, `UPDATE positions SET opened_at = $2, closed_at = $3 WHERE id = $1::uuid`, closedPos.ID, openTime, closeTime)
				_, _ = r.Pool.Exec(ctx, `UPDATE trades SET executed_at = $2 WHERE position_id = $1::uuid AND position_action LIKE 'CLOSE%'`, closedPos.ID, closeTime)
				if hs.replayed {
					replayedPosIDs = append(replayedPosIDs, closedPos.ID)
				}
			}
		}
	}

	// 7. Create an Initial Replay Report covering the earlier closed positions
	if strat1 != nil && len(replayedPosIDs) > 0 {
		rep, err := r.CreateReplayReport(ctx, models.ReplayReport{
			Scope:               "strategy_batch",
			StrategyID:          &strat1.ID,
			AccountID:           &accByEx["binance"].ID,
			Exchange:            "multi",
			Symbol:              "BTC/USDT, ETH/USDT, SOL/USDT",
			TriggerType:         "scheduled",
			AnalyzedPositionIDs: replayedPosIDs,
			TradesCount:         len(replayedPosIDs),
			WinRate:             77.78,
			NetPnL:              1842.60,
			AvgMFEPct:           9.45,
			AvgMAEPct:           2.85,
			ExecutionScore:      88,
			TimingScore:         84,
			RiskScore:           92,
			OverallGrade:        "A-",
			SummaryMarkdown:     "### 周期性仓位回放与策略复盘总结\n\n本次自动回放覆盖 **9 笔已平仓头寸**（跨 Binance、OKX、Upbit、Gate、Bybit、Bitget），整体胜率 **77.78%**，净已实现盈亏 **+$1,842.60**。\n\n- **核心亮点**：顺趋势回踩 EMA21 入场的仓位 MFE/MAE 比值达到 **3.31**，风险收益结构健康。\n- **暴露问题**：高波动阶段窄幅止损（1.6x ATR）在 Bybit SOL 多单中遭遇瞬时插针扫损，随后价格重回上涨通道。\n- **自学习闭环动作**：已提取防插针波动率自适应规则写入经验库，并将主力策略自动迭代至 **v2**（ATR止损乘数 `1.60 -> 1.85`，震荡过滤阈值提升至 `0.70`）。",
			WhatWorked: []string{
				"EMA21/EMA50 顺势过滤显著减少了逆势抄底亏损",
				"ETH 1.4% 移动止损成功锁定了 82% 的最大浮盈（MFE）",
				"Upbit 现货与合约多账户分散显著平滑了组合净值曲线",
			},
			WhatFailed: []string{
				"SOL 高波动时段 1.6x ATR 止损偏紧，易受局部流动性扫损影响",
				"OKX BTC 空单在宏观脉冲反弹前未能提前减仓",
			},
			Counterfactuals: []string{
				"若在高波动区间将杠杆上限由 4x 降至 3x 且 ATR 止损放宽至 1.85x，SOL 止损单可转化为 +3.1% 盈利平仓",
				"若当 MFE > 6% 时自动上移保本止损，组合夏普比率预计提升 0.24",
			},
			ParamProposals: map[string]any{
				"atr_sl_multiplier": 1.85,
				"min_confidence":    0.70,
				"target_leverage":   3.5,
			},
			LessonsExtracted:       4,
			EvolvedStrategyVersion: 2,
			AIModel:                "prism-alpha-ensemble-v2",
		})
		if err == nil && rep != nil {
			for _, mid := range memIDs {
				_, _ = r.Pool.Exec(ctx, `UPDATE learning_memories SET source_replay_id = $2::uuid WHERE id = $1::uuid`, mid, rep.ID)
			}
		}
	}

	// 8. Seed Open Live Positions across multiple exchanges anchored to real live CEX prices
	openSeeds := []struct {
		ex          string
		strat       *models.Strategy
		symbol      string
		side        string
		lev         float64
		notionalUSD float64
	}{
		{"binance", strat1, "BTC/USDT", "LONG", 3.5, 6500},
		{"okx", strat2, "ETH/USDT", "LONG", 3.0, 5000},
		{"bybit", strat3, "SOL/USDT", "LONG", 3.0, 4200},
		{"gate", strat4, "BTC/USDT", "SHORT", 2.0, 3200},
		{"bitget", strat4, "BNB/USDT", "LONG", 3.0, 4500},
	}

	for idx, os := range openSeeds {
		acc := accByEx[os.ex]
		markPx := priceFn(os.ex, os.symbol)
		if markPx <= 0 {
			markPx = 100.0
		}
		entryPx := math.Round(markPx*0.991*10000) / 10000
		if os.side == "SHORT" {
			entryPx = math.Round(markPx*1.009*10000) / 10000
		}
		qty := math.Round((os.notionalUSD/entryPx)*10000) / 10000
		var stratID *string
		if os.strat != nil {
			stratID = &os.strat.ID
		}
		notional := entryPx * qty
		margin := notional / os.lev
		fee := math.Round(notional*0.0004*100) / 100
		sideTrade := "BUY"
		posAct := "OPEN_LONG"
		sl := math.Round(entryPx*0.965*10000) / 10000
		tp := math.Round(entryPx*1.065*10000) / 10000
		if os.side == "SHORT" {
			sideTrade = "SELL"
			posAct = "OPEN_SHORT"
			sl = math.Round(entryPx*1.035*10000) / 10000
			tp = math.Round(entryPx*0.935*10000) / 10000
		}

		pos, _, err := r.CreatePositionAndTrade(ctx, models.Position{
			AccountID:        acc.ID,
			StrategyID:       stratID,
			Exchange:         os.ex,
			Symbol:           os.symbol,
			MarketType:       acc.MarketType,
			Side:             os.side,
			Leverage:         os.lev,
			Quantity:         qty,
			EntryPrice:       entryPx,
			MarkPrice:        markPx,
			LiquidationPrice: entryPx * 0.72,
			MarginUsed:       margin,
			NotionalUSD:      notional,
			FeesPaid:         fee,
			StopLoss:         sl,
			TakeProfit:       tp,
			TrailingStopPct:  1.4,
			OpenedAt:         now.Add(-time.Duration(90-idx*15) * time.Minute),
		}, models.Trade{
			AccountID:       acc.ID,
			StrategyID:      stratID,
			Exchange:        os.ex,
			ExchangeOrderID: fmt.Sprintf("%s-open-%d", os.ex, 30000+idx),
			Symbol:          os.symbol,
			MarketType:      acc.MarketType,
			Side:            sideTrade,
			PositionAction:  posAct,
			OrderType:       "MARKET",
			Quantity:        qty,
			Price:           entryPx,
			NotionalUSD:     notional,
			Fee:             fee,
			FeeAsset:        "USDT",
			SlippageBps:     1.2,
			Mode:            "paper",
			Notes:           "Active AI Strategy Position",
		})
		if err == nil && pos != nil {
			_, _ = r.UpdatePositionMarkPrice(ctx, *pos, markPx)
			_ = r.RecalculateAccountMargins(ctx, acc.ID)
		}
	}

	// 9. Seed Sample Risk Events
	_, _ = r.CreateRiskEvent(ctx, models.RiskEvent{
		AccountID:   accByEx["bybit"].ID,
		Exchange:    "bybit",
		Symbol:      "SOL/USDT",
		RuleCode:    "MAX_LEVERAGE_CAP",
		Severity:    "warning",
		ActionTaken: "alert",
		Message:     "SOL/USDT 处于高波动状态，风控引擎联合AI记忆规则自动将请求杠杆由 5.0x 下调至 3.0x",
		Details:     map[string]any{"requested_leverage": 5.0, "adjusted_leverage": 3.0, "atr_pct": 2.14},
		Resolved:    true,
	})
	_, _ = r.CreateRiskEvent(ctx, models.RiskEvent{
		AccountID:   accByEx["gate"].ID,
		Exchange:    "gate",
		Symbol:      "PEPE/USDT",
		RuleCode:    "MAX_POSITION_SIZE",
		Severity:    "warning",
		ActionTaken: "order_blocked",
		Message:     "拦截超额挂单：请求名义价值 $8,500 超过单笔仓位上限 ($7,000)",
		Details:     map[string]any{"requested_notional": 8500, "limit_notional": 7000},
		Resolved:    true,
	})

	// 10. Seed Historical Portfolio Equity Curve Snapshots (past 14 days, every 12h)
	accounts, _ := r.ListAccounts(ctx, "")
	var currentTotalEq, initialTotal float64
	for _, a := range accounts {
		currentTotalEq += a.EquityUSD
		initialTotal += a.InitialCapital
	}
	totalSteps := 28
	diff := currentTotalEq - initialTotal
	for i := 0; i <= totalSteps; i++ {
		ts := now.Add(-time.Duration((totalSteps-i)*12) * time.Hour)
		progress := float64(i) / float64(totalSteps)
		wave := math.Sin(float64(i)*0.75) * 280.0
		if i == totalSteps {
			wave = 0
		}
		eq := math.Round((initialTotal+diff*progress+wave)*100) / 100
		realPnL := math.Round((diff*progress)*100) / 100
		unrealPnL := math.Round((eq-initialTotal-realPnL)*100) / 100
		dd := 0.0
		if wave < 0 {
			dd = math.Round((math.Abs(wave)/eq)*10000) / 100
		}
		_, _ = r.Pool.Exec(ctx, `
			INSERT INTO pnl_snapshots (account_id, exchange, equity_usd, balance_usd, unrealized_pnl, realized_pnl, daily_pnl, drawdown_pct, open_positions, snapshot_time)
			VALUES (NULL, 'portfolio', $1, $2, $3, $4, $5, $6, 5, $7)
		`, eq, eq-unrealPnL, unrealPnL, realPnL, math.Round((diff/14.0)*100)/100, dd, ts)
	}

	// Update Sharpe ratio metadata on strategies
	for _, st := range []*models.Strategy{strat1, strat2, strat3, strat4} {
		if st != nil {
			paramBytes, _ := json.Marshal(st.Parameters)
			_ = paramBytes
			_, _ = r.Pool.Exec(ctx, `UPDATE strategies SET sharpe_ratio = 2.14, max_drawdown_pct = 2.85 WHERE id = $1::uuid`, st.ID)
		}
	}

	log.Printf("[seed] initial multi-exchange quantitative dataset seeded successfully")
	return nil
}
