package db

import (
	"context"
	"encoding/json"
	"log"

	"github.com/prism-trade/backend/internal/models"
)

// CreateHFTSignal persists an HFT Lead-Lag, CEX Equity RTH, or Cross-Exchange Funding Arb signal & execution trace.
func (r *Repository) CreateHFTSignal(ctx context.Context, sig models.LeadLagSignal) (*models.LeadLagSignal, error) {
	mqBytes := []byte("{}")
	if sig.MakerQuote != nil {
		mqBytes, _ = json.Marshal(sig.MakerQuote)
	}
	err := r.Pool.QueryRow(ctx, `
		INSERT INTO hft_signals (
			engine_type, symbol, asset_class, leader_exchange, follower_exchange,
			leader_mid, leader_micro_price, leader_ofi, leader_alpha_bps,
			follower_mid, follower_bid, follower_ask, follower_spread_bps,
			raw_basis_bps, structural_basis_bps, net_edge_bps, funding_rate_bps,
			session_state, recommended_side, execution_mode, maker_quote,
			executed, account_id, position_id, trade_id, expected_pnl_bps, reason
		) VALUES (
			$1, $2, $3, $4, $5,
			$6, $7, $8, $9,
			$10, $11, $12, $13,
			$14, $15, $16, $17,
			$18, $19, $20, $21::jsonb,
			$22, $23::uuid, $24::uuid, $25::uuid, $26, $27
		) RETURNING id::text, created_at
	`, sig.EngineType, sig.Symbol, sig.AssetClass, sig.LeaderExchange, sig.FollowerExchange,
		sig.LeaderMid, sig.LeaderMicroPrice, sig.LeaderOFI, sig.LeaderAlphaBps,
		sig.FollowerMid, sig.FollowerBid, sig.FollowerAsk, sig.FollowerSpreadBps,
		sig.RawBasisBps, sig.StructuralBasisBps, sig.NetEdgeBps, sig.FundingRateBps,
		sig.SessionState, sig.RecommendedSide, sig.ExecutionMode, string(mqBytes),
		sig.Executed, sig.AccountID, sig.PositionID, sig.TradeID, sig.ExpectedPnLBps, sig.Reason,
	).Scan(&sig.ID, &sig.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &sig, nil
}

func (r *Repository) ListHFTSignals(ctx context.Context, engineType string, executedOnly bool, limit int) ([]models.LeadLagSignal, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	query := `
		SELECT id::text, engine_type, symbol, asset_class, leader_exchange, follower_exchange,
		       leader_mid, leader_micro_price, leader_ofi, leader_alpha_bps,
		       follower_mid, follower_bid, follower_ask, follower_spread_bps,
		       raw_basis_bps, structural_basis_bps, net_edge_bps, funding_rate_bps,
		       session_state, recommended_side, execution_mode, maker_quote,
		       executed, account_id::text, position_id::text, trade_id::text, expected_pnl_bps, reason, created_at
		FROM hft_signals
		WHERE 1=1
	`
	args := []any{}
	argIdx := 1
	if engineType != "" && engineType != "all" {
		query += ` AND engine_type = $` + itoa(argIdx)
		args = append(args, engineType)
		argIdx++
	}
	if executedOnly {
		query += ` AND executed = TRUE`
	}
	query += ` ORDER BY created_at DESC LIMIT $` + itoa(argIdx)
	args = append(args, limit)

	rows, err := r.Pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.LeadLagSignal{}
	for rows.Next() {
		var s models.LeadLagSignal
		var mqB []byte
		if err := rows.Scan(
			&s.ID, &s.EngineType, &s.Symbol, &s.AssetClass, &s.LeaderExchange, &s.FollowerExchange,
			&s.LeaderMid, &s.LeaderMicroPrice, &s.LeaderOFI, &s.LeaderAlphaBps,
			&s.FollowerMid, &s.FollowerBid, &s.FollowerAsk, &s.FollowerSpreadBps,
			&s.RawBasisBps, &s.StructuralBasisBps, &s.NetEdgeBps, &s.FundingRateBps,
			&s.SessionState, &s.RecommendedSide, &s.ExecutionMode, &mqB,
			&s.Executed, &s.AccountID, &s.PositionID, &s.TradeID, &s.ExpectedPnLBps, &s.Reason, &s.CreatedAt,
		); err != nil {
			return nil, err
		}
		if len(mqB) > 2 {
			var mq models.MarketMakingQuote
			if json.Unmarshal(mqB, &mq) == nil && mq.BidPrice > 0 {
				s.MakerQuote = &mq
			}
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// ListHedgedPositions returns all positions belonging to a cross-exchange hedge group (OPEN first, then recent CLOSED).
func (r *Repository) ListHedgedPositions(ctx context.Context, limit int) ([]models.Position, error) {
	if limit <= 0 || limit > 400 {
		limit = 120
	}
	rows, err := r.Pool.Query(ctx, `
		SELECT p.id::text, p.account_id::text, a.name,
		       p.strategy_id::text, COALESCE(s.name, 'Manual / Direct'),
		       p.ai_decision_id::text, p.hedge_group_id::text, COALESCE(p.hedge_leg_role, ''),
		       p.exchange, p.symbol, p.market_type, p.side,
		       p.leverage, p.quantity, p.entry_price, p.mark_price, p.exit_price,
		       p.liquidation_price, p.margin_used, p.notional_usd,
		       p.unrealized_pnl, p.unrealized_pnl_pct, p.realized_pnl, p.realized_pnl_pct,
		       p.open_fee, p.close_fee, p.funding_fee, p.last_funding_at,
		       p.fees_paid, p.highest_price, p.lowest_price, p.mfe_pct, p.mae_pct,
		       p.stop_loss, p.take_profit, p.trailing_stop_pct, p.status, p.close_reason,
		       p.replayed, p.replay_id::text, p.opened_at, p.closed_at, p.updated_at
		FROM positions p
		JOIN trading_accounts a ON a.id = p.account_id
		LEFT JOIN strategies s ON s.id = p.strategy_id
		WHERE p.hedge_group_id IS NOT NULL
		ORDER BY CASE WHEN p.status = 'OPEN' THEN 0 ELSE 1 END, COALESCE(p.closed_at, p.opened_at) DESC
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.Position{}
	for rows.Next() {
		var p models.Position
		if err := rows.Scan(
			&p.ID, &p.AccountID, &p.AccountName, &p.StrategyID, &p.StrategyName,
			&p.AIDecisionID, &p.HedgeGroupID, &p.HedgeLegRole,
			&p.Exchange, &p.Symbol, &p.MarketType, &p.Side,
			&p.Leverage, &p.Quantity, &p.EntryPrice, &p.MarkPrice, &p.ExitPrice,
			&p.LiquidationPrice, &p.MarginUsed, &p.NotionalUSD,
			&p.UnrealizedPnL, &p.UnrealizedPnLPct, &p.RealizedPnL, &p.RealizedPnLPct,
			&p.OpenFee, &p.CloseFee, &p.FundingFee, &p.LastFundingAt,
			&p.FeesPaid, &p.HighestPrice, &p.LowestPrice, &p.MFEPct, &p.MAEPct,
			&p.StopLoss, &p.TakeProfit, &p.TrailingStopPct, &p.Status, &p.CloseReason,
			&p.Replayed, &p.ReplayID, &p.OpenedAt, &p.ClosedAt, &p.UpdatedAt,
		); err != nil {
			return nil, err
		}
		enrichPositionEconomics(&p)
		out = append(out, p)
	}
	return out, rows.Err()
}

func (r *Repository) SaveMacroSnapshot(ctx context.Context, m models.MacroRegimeSummary) error {
	indB, _ := json.Marshal(m.Indicators)
	_, err := r.Pool.Exec(ctx, `
		INSERT INTO macro_snapshots (
			regime, score, headline, crypto_bias, equity_bias,
			vix, es_price, es_change_pct, nq_price, nq_change_pct,
			fed_funds_rate, treasury_10y, treasury_2y, yield_curve_10y_2y,
			cpi_yoy, unemployment_rate, indicators
		) VALUES (
			$1, $2, $3, $4, $5,
			$6, $7, $8, $9, $10,
			$11, $12, $13, $14,
			$15, $16, $17::jsonb
		)
	`, m.Regime, m.Score, m.Headline, m.CryptoBias, m.EquityBias,
		m.VIX, m.ESPrice, m.ESChangePct, m.NQPrice, m.NQChangePct,
		m.FedFundsRate, m.Treasury10Y, m.Treasury2Y, m.YieldCurve10Y2Y,
		m.CPIYoY, m.UnemploymentRate, string(indB))
	return err
}

func (r *Repository) UpsertEarningsEvents(ctx context.Context, events []models.EarningsEvent) error {
	for _, ev := range events {
		if ev.ID == "" {
			continue
		}
		_, err := r.Pool.Exec(ctx, `
			INSERT INTO earnings_events (
				id, symbol, cex_symbol, company_name, report_date, report_time, fiscal_quarter,
				eps_forecast, eps_actual, surprise_pct, last_year_eps, market_cap_str, num_estimates,
				sentiment, source, updated_at
			) VALUES (
				$1, $2, $3, $4, $5, $6, $7,
				$8, $9, $10, $11, $12, $13,
				$14, $15, NOW()
			)
			ON CONFLICT (id) DO UPDATE SET
				eps_forecast = EXCLUDED.eps_forecast,
				eps_actual = COALESCE(EXCLUDED.eps_actual, earnings_events.eps_actual),
				surprise_pct = COALESCE(EXCLUDED.surprise_pct, earnings_events.surprise_pct),
				sentiment = EXCLUDED.sentiment,
				updated_at = NOW()
		`, ev.ID, ev.Symbol, ev.CEXSymbol, ev.CompanyName, ev.ReportDate, ev.ReportTime, ev.FiscalQuarter,
			ev.EPSForecast, ev.EPSActual, ev.SurprisePct, ev.LastYearEPS, ev.MarketCapStr, ev.NumEstimates,
			ev.Sentiment, ev.Source)
		if err != nil {
			return err
		}
	}
	return nil
}

// EnsureHFTStrategiesSeeded idempotently ensures the dedicated strategies for Crypto Lead-Lag,
// CEX US Equities RTH Arbitrage/MM, US Earnings & Macro AI Trading, and Cross-Exchange Funding Arbitrage exist.
func (r *Repository) EnsureHFTStrategiesSeeded(ctx context.Context) error {
	accounts, err := r.ListAccounts(ctx, "")
	if err != nil || len(accounts) == 0 {
		return err
	}
	accByEx := map[string]models.TradingAccount{}
	for _, a := range accounts {
		if _, exists := accByEx[a.Exchange]; !exists {
			accByEx[a.Exchange] = a
		}
	}

	existing, err := r.ListStrategies(ctx)
	if err != nil {
		return err
	}
	hasType := map[string]bool{}
	for _, s := range existing {
		hasType[s.StrategyType] = true
	}

	var provPtr *string
	if p, _, pErr := r.GetAIProviderWithSecret(ctx, ""); pErr == nil && p != nil {
		provPtr = &p.ID
	}

	pickAcc := func(preferred ...string) string {
		for _, ex := range preferred {
			if a, ok := accByEx[ex]; ok {
				return a.ID
			}
		}
		return accounts[0].ID
	}

	if !hasType["crypto_lead_lag"] {
		_, err := r.CreateStrategy(ctx, models.Strategy{
			Name:              "Crypto 跨所 Lead-Lag 高频做市/Taker 策略",
			Description:       "基于 Binance 永续 Micro-Price + Cont-Kukanov-Stoikov 多档 OFI 作为定价 Leader，在 OKX/Bybit/Bitget/Gate 捕捉跨所瞬态基差，自动切换 Taker 吃单与 Cartea-Jaimungal 倾斜 Maker 做市。",
			AccountID:         pickAcc("okx", "bybit", "bitget", "binance"),
			Symbols:           []string{"BTC/USDT", "ETH/USDT", "SOL/USDT", "BNB/USDT"},
			Timeframe:         "1m",
			StrategyType:      "crypto_lead_lag",
			AIEnabled:         true,
			AIProviderID:      provPtr,
			ReplayIntervalMin: 20,
			AutoEvolve:        true,
			Status:            "running",
			SystemPrompt:      "以 Binance 永续订单簿 Micro-Price 与 OFI 为主信号，剔除结构基差后在 Follower 交易所执行高频收敛套利与倾斜做市，严格控制库存与滑点。",
			Parameters: map[string]any{
				"min_confidence":    0.64,
				"atr_sl_multiplier": 1.1,
				"atr_tp_multiplier": 1.8,
				"position_size_pct": 8.0,
				"target_leverage":   3.0,
				"taker_edge_bps":    5.5,
				"maker_edge_bps":    2.2,
			},
		})
		if err != nil {
			log.Printf("[seed-hft] create crypto_lead_lag warning: %v", err)
		} else {
			log.Printf("[seed-hft] seeded strategy: crypto_lead_lag")
		}
	}

	if !hasType["cex_equity_rth_arb"] {
		_, err := r.CreateStrategy(ctx, models.Strategy{
			Name:              "CEX 美股 · RTH 盘中跨市场做市与套利策略",
			Description:       "实时锚定美股主市场（NASDAQ/NYSE 盘中正股 + 盘外 CME NQ/ES 期货），在 CEX 美股永续/xStocks（NVDA/TSLA/AAPL/MSFT/COIN/MSTR/QQQ/SPY）执行盘中跨市场套利与 Avellaneda-Stoikov 做市，周末自动切换防跳空保护。",
			AccountID:         pickAcc("binance", "okx", "bitget", "gate"),
			Symbols:           []string{"NVDA/USDT", "TSLA/USDT", "AAPL/USDT", "MSFT/USDT", "COIN/USDT", "MSTR/USDT", "QQQ/USDT", "SPY/USDT"},
			Timeframe:         "5m",
			StrategyType:      "cex_equity_rth_arb",
			AIEnabled:         true,
			AIProviderID:      provPtr,
			ReplayIntervalMin: 25,
			AutoEvolve:        true,
			Status:            "running",
			SystemPrompt:      "严格区分美股 RTH 盘中、盘前盘后与周末休市时段：盘中锚定美股主市场公允价捕捉 CEX 折溢价收敛；周末严禁盲目均值回归，维持宽价差中性库存。",
			Parameters: map[string]any{
				"min_confidence":     0.64,
				"atr_sl_multiplier":  1.3,
				"atr_tp_multiplier":  2.2,
				"position_size_pct":  8.0,
				"target_leverage":    3.0,
				"rth_taker_edge_bps": 7.5,
				"rth_maker_edge_bps": 3.0,
			},
		})
		if err != nil {
			log.Printf("[seed-hft] create cex_equity_rth_arb warning: %v", err)
		} else {
			log.Printf("[seed-hft] seeded strategy: cex_equity_rth_arb")
		}
	}

	if !hasType["macro_earnings_ai"] {
		_, err := r.CreateStrategy(ctx, models.Strategy{
			Name:              "美股财报 & 宏观数据 AI 机会捕获策略",
			Description:       "接入 FRED 美联储利率/CPI/非农/美债利差、CBOE VIX、CME 股指期货与 Nasdaq 实时财报 EPS 惊喜度（PEAD），由 AI 综合宏观与微观订单流自动识别盈利机会并执行交易。",
			AccountID:         pickAcc("binance", "bitget", "okx", "bybit"),
			Symbols:           []string{"NVDA/USDT", "TSLA/USDT", "AAPL/USDT", "COIN/USDT", "MSTR/USDT", "BTC/USDT", "ETH/USDT"},
			Timeframe:         "15m",
			StrategyType:      "macro_earnings_ai",
			AIEnabled:         true,
			AIProviderID:      provPtr,
			ReplayIntervalMin: 30,
			AutoEvolve:        true,
			Status:            "running",
			SystemPrompt:      "综合分析最新美股财报 EPS 超预期/不及预期（PEAD）、FRED 宏观利率/CPI/非农体制、VIX 与盘口 OFI：当发现明确盈亏比优势与催化共振的赚钱机会时果断执行开仓或止盈。",
			Parameters: map[string]any{
				"min_confidence":    0.63,
				"atr_sl_multiplier": 1.6,
				"atr_tp_multiplier": 3.2,
				"position_size_pct": 10.0,
				"target_leverage":   3.0,
			},
		})
		if err != nil {
			log.Printf("[seed-hft] create macro_earnings_ai warning: %v", err)
		} else {
			log.Printf("[seed-hft] seeded strategy: macro_earnings_ai")
		}
	}

	if !hasType["funding_rate_arb"] {
		_, err := r.CreateStrategy(ctx, models.Strategy{
			Name:              "跨交易所多空对冲 · 资金费率套利策略",
			Description:       "实时扫描 6 大交易所（Binance/OKX/Bybit/Bitget/Gate 永续 + Upbit/Bybit 现货）资金费率差，在高正费率所做空收息 + 在低/负费率或零费率现货所等值做多对冲，实现 Delta 中性稳健套息并在费率收敛或达标时双腿同步平仓。",
			AccountID:         pickAcc("binance", "gate", "okx", "bitget"),
			Symbols:           []string{"BTC/USDT", "ETH/USDT", "SOL/USDT", "BNB/USDT", "NVDA/USDT", "TSLA/USDT", "COIN/USDT", "MSTR/USDT"},
			Timeframe:         "8h",
			StrategyType:      "funding_rate_arb",
			AIEnabled:         false,
			AIProviderID:      provPtr,
			ReplayIntervalMin: 60,
			AutoEvolve:        false,
			Status:            "running",
			SystemPrompt:      "严格执行跨交易所等名义价值 Delta 中性双腿对冲套息：高正费率永续做空收息 + 低/负费率永续或现货做多对冲，费率差收敛或倒挂时同步平掉双腿。",
			Parameters: map[string]any{
				"min_spread_8h_bps":  0.75,
				"exit_spread_8h_bps": 0.15,
				"target_net_pnl_pct": 0.65,
				"target_leverage":    2.0,
			},
		})
		if err != nil {
			log.Printf("[seed-hft] create funding_rate_arb warning: %v", err)
		} else {
			log.Printf("[seed-hft] seeded strategy: funding_rate_arb")
		}
	}

	return nil
}

func itoa(n int) string {
	const digits = "0123456789"
	if n < 10 {
		return string(digits[n])
	}
	return itoa(n/10) + string(digits[n%10])
}
