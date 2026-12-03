package db

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/prism-trade/backend/internal/crypto"
	"github.com/prism-trade/backend/internal/models"
)

// ==================== AI PROVIDERS ====================

func (r *Repository) ListAIProviders(ctx context.Context) ([]models.AIProvider, error) {
	rows, err := r.Pool.Query(ctx, `
		SELECT id::text, name, provider_type, base_url, model_name, api_key_masked,
		       temperature, max_tokens, is_default, enabled, last_tested_at, status_msg, created_at, updated_at
		FROM ai_providers ORDER BY is_default DESC, created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.AIProvider{}
	for rows.Next() {
		var p models.AIProvider
		if err := rows.Scan(&p.ID, &p.Name, &p.ProviderType, &p.BaseURL, &p.ModelName, &p.APIKeyMasked,
			&p.Temperature, &p.MaxTokens, &p.IsDefault, &p.Enabled, &p.LastTestedAt, &p.StatusMsg, &p.CreatedAt, &p.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (r *Repository) GetAIProviderWithSecret(ctx context.Context, id string) (*models.AIProvider, string, error) {
	var p models.AIProvider
	query := `
		SELECT id::text, name, provider_type, base_url, model_name, api_key_masked, api_key_enc,
		       temperature, max_tokens, is_default, enabled, last_tested_at, status_msg, created_at, updated_at
		FROM ai_providers
	`
	args := []any{}
	if id != "" {
		query += ` WHERE id = $1::uuid`
		args = append(args, id)
	} else {
		query += ` WHERE enabled = TRUE ORDER BY is_default DESC, created_at ASC LIMIT 1`
	}
	err := r.Pool.QueryRow(ctx, query, args...).Scan(
		&p.ID, &p.Name, &p.ProviderType, &p.BaseURL, &p.ModelName, &p.APIKeyMasked, &p.APIKeyEnc,
		&p.Temperature, &p.MaxTokens, &p.IsDefault, &p.Enabled, &p.LastTestedAt, &p.StatusMsg, &p.CreatedAt, &p.UpdatedAt,
	)
	if err != nil {
		return nil, "", err
	}
	secret, _ := r.Vault.Decrypt(p.APIKeyEnc)
	return &p, secret, nil
}

func (r *Repository) UpsertAIProvider(ctx context.Context, in models.AIProvider, rawAPIKey string) (*models.AIProvider, error) {
	if in.IsDefault {
		_, _ = r.Pool.Exec(ctx, `UPDATE ai_providers SET is_default = FALSE`)
	}
	if in.Temperature <= 0 {
		in.Temperature = 0.2
	}
	if in.MaxTokens <= 0 {
		in.MaxTokens = 2048
	}

	if in.ID == "" {
		enc, err := r.Vault.Encrypt(rawAPIKey)
		if err != nil {
			return nil, err
		}
		masked := crypto.MaskSecret(rawAPIKey)
		err = r.Pool.QueryRow(ctx, `
			INSERT INTO ai_providers (name, provider_type, base_url, model_name, api_key_masked, api_key_enc, temperature, max_tokens, is_default, enabled, status_msg)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Configured')
			RETURNING id::text, created_at, updated_at
		`, in.Name, in.ProviderType, in.BaseURL, in.ModelName, masked, enc, in.Temperature, in.MaxTokens, in.IsDefault, in.Enabled).Scan(&in.ID, &in.CreatedAt, &in.UpdatedAt)
		if err != nil {
			return nil, err
		}
		in.APIKeyMasked = masked
		return &in, nil
	}

	if rawAPIKey != "" {
		enc, err := r.Vault.Encrypt(rawAPIKey)
		if err != nil {
			return nil, err
		}
		masked := crypto.MaskSecret(rawAPIKey)
		_, err = r.Pool.Exec(ctx, `
			UPDATE ai_providers
			SET name = $2, provider_type = $3, base_url = $4, model_name = $5, api_key_masked = $6, api_key_enc = $7,
			    temperature = $8, max_tokens = $9, is_default = $10, enabled = $11, updated_at = NOW()
			WHERE id = $1::uuid
		`, in.ID, in.Name, in.ProviderType, in.BaseURL, in.ModelName, masked, enc, in.Temperature, in.MaxTokens, in.IsDefault, in.Enabled)
		if err != nil {
			return nil, err
		}
	} else {
		_, err := r.Pool.Exec(ctx, `
			UPDATE ai_providers
			SET name = $2, provider_type = $3, base_url = $4, model_name = $5,
			    temperature = $6, max_tokens = $7, is_default = $8, enabled = $9, updated_at = NOW()
			WHERE id = $1::uuid
		`, in.ID, in.Name, in.ProviderType, in.BaseURL, in.ModelName, in.Temperature, in.MaxTokens, in.IsDefault, in.Enabled)
		if err != nil {
			return nil, err
		}
	}
	p, _, err := r.GetAIProviderWithSecret(ctx, in.ID)
	return p, err
}

func (r *Repository) DeleteAIProvider(ctx context.Context, id string) error {
	_, err := r.Pool.Exec(ctx, `DELETE FROM ai_providers WHERE id = $1::uuid`, id)
	return err
}

// ==================== STRATEGIES & EVOLUTION VERSIONS ====================

func (r *Repository) ListStrategies(ctx context.Context) ([]models.Strategy, error) {
	rows, err := r.Pool.Query(ctx, `
		SELECT s.id::text, s.name, s.description, s.account_id::text, a.name,
		       s.exchange, s.symbols, s.timeframe, s.strategy_type, s.ai_enabled,
		       s.ai_provider_id::text, COALESCE(ap.name, 'Default Quant-AI Ensemble'),
		       s.current_version, s.parameters, s.system_prompt, s.replay_interval_min,
		       s.auto_evolve, s.status, s.total_trades, s.winning_trades, s.win_rate,
		       s.total_pnl,
		       COALESCE(ps.live_sharpe, 0)::float8 AS sharpe_ratio,
		       s.max_drawdown_pct, s.last_run_at, s.last_replay_at,
		       s.created_at, s.updated_at
		FROM strategies s
		JOIN trading_accounts a ON a.id = s.account_id
		LEFT JOIN ai_providers ap ON ap.id = s.ai_provider_id
		LEFT JOIN (
			SELECT strategy_id,
			       ROUND(
			           CASE WHEN COUNT(*) >= 2 AND COALESCE(STDDEV_SAMP(realized_pnl_pct), 0) > 0
			                THEN (AVG(realized_pnl_pct) / STDDEV_SAMP(realized_pnl_pct)) * SQRT(LEAST(COUNT(*), 252))
			                ELSE 0
			           END::numeric, 2
			       ) AS live_sharpe
			FROM positions
			WHERE status = 'CLOSED' AND strategy_id IS NOT NULL
			GROUP BY strategy_id
		) ps ON ps.strategy_id = s.id
		ORDER BY s.created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.Strategy{}
	for rows.Next() {
		var s models.Strategy
		var symBytes, paramBytes []byte
		if err := rows.Scan(
			&s.ID, &s.Name, &s.Description, &s.AccountID, &s.AccountName,
			&s.Exchange, &symBytes, &s.Timeframe, &s.StrategyType, &s.AIEnabled,
			&s.AIProviderID, &s.AIProviderName,
			&s.CurrentVersion, &paramBytes, &s.SystemPrompt, &s.ReplayIntervalMin,
			&s.AutoEvolve, &s.Status, &s.TotalTrades, &s.WinningTrades, &s.WinRate,
			&s.TotalPnL, &s.SharpeRatio, &s.MaxDrawdownPct, &s.LastRunAt, &s.LastReplayAt,
			&s.CreatedAt, &s.UpdatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(symBytes, &s.Symbols)
		_ = json.Unmarshal(paramBytes, &s.Parameters)
		if s.Parameters == nil {
			s.Parameters = map[string]any{}
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func (r *Repository) GetStrategy(ctx context.Context, id string) (*models.Strategy, error) {
	list, err := r.ListStrategies(ctx)
	if err != nil {
		return nil, err
	}
	for _, s := range list {
		if s.ID == id {
			return &s, nil
		}
	}
	return nil, fmt.Errorf("strategy %s not found", id)
}

func (r *Repository) CreateStrategy(ctx context.Context, in models.Strategy) (*models.Strategy, error) {
	acc, err := r.GetAccount(ctx, in.AccountID)
	if err != nil {
		return nil, err
	}
	in.Exchange = acc.Exchange
	if len(in.Symbols) == 0 {
		if acc.Exchange == "upbit" {
			in.Symbols = []string{"BTC/USDT", "ETH/USDT"}
		} else {
			in.Symbols = []string{"BTC/USDT", "ETH/USDT", "SOL/USDT"}
		}
	}
	if in.Timeframe == "" {
		in.Timeframe = "15m"
	}
	if in.StrategyType == "" {
		in.StrategyType = "ai_autonomous"
	}
	if in.Parameters == nil || len(in.Parameters) == 0 {
		in.Parameters = map[string]any{
			"min_confidence":      0.68,
			"rsi_oversold":        32.0,
			"rsi_overbought":      68.0,
			"atr_sl_multiplier":   1.8,
			"atr_tp_multiplier":   3.4,
			"position_size_pct":   10.0,
			"target_leverage":     3.0,
			"regime_trend_weight": 0.65,
		}
	}
	if in.ReplayIntervalMin <= 0 {
		in.ReplayIntervalMin = 30
	}
	if in.Status == "" {
		in.Status = "running"
	}
	symJSON, _ := json.Marshal(in.Symbols)
	paramJSON, _ := json.Marshal(in.Parameters)

	var id string
	err = r.Pool.QueryRow(ctx, `
		INSERT INTO strategies (
			name, description, account_id, exchange, symbols, timeframe, strategy_type,
			ai_enabled, ai_provider_id, current_version, parameters, system_prompt,
			replay_interval_min, auto_evolve, status
		) VALUES (
			$1, $2, $3::uuid, $4, $5::jsonb, $6, $7,
			$8, $9::uuid, 1, $10::jsonb, $11,
			$12, $13, $14
		) RETURNING id::text
	`, in.Name, in.Description, in.AccountID, in.Exchange, string(symJSON), in.Timeframe, in.StrategyType,
		in.AIEnabled, in.AIProviderID, string(paramJSON), in.SystemPrompt, in.ReplayIntervalMin, in.AutoEvolve, in.Status).Scan(&id)
	if err != nil {
		return nil, err
	}

	_, _ = r.Pool.Exec(ctx, `
		INSERT INTO strategy_versions (strategy_id, version, previous_params, new_params, change_reason, applied_by)
		VALUES ($1::uuid, 1, '{}'::jsonb, $2::jsonb, 'Initial strategy baseline configuration', 'operator')
	`, id, string(paramJSON))

	return r.GetStrategy(ctx, id)
}

func (r *Repository) UpdateStrategy(ctx context.Context, id string, in models.Strategy) (*models.Strategy, error) {
	curr, err := r.GetStrategy(ctx, id)
	if err != nil {
		return nil, err
	}
	if in.Name == "" {
		in.Name = curr.Name
	}
	if len(in.Symbols) == 0 {
		in.Symbols = curr.Symbols
	}
	if in.Timeframe == "" {
		in.Timeframe = curr.Timeframe
	}
	if in.Parameters == nil {
		in.Parameters = curr.Parameters
	}
	if in.Status == "" {
		in.Status = curr.Status
	}
	if in.ReplayIntervalMin <= 0 {
		in.ReplayIntervalMin = curr.ReplayIntervalMin
	}
	symJSON, _ := json.Marshal(in.Symbols)
	paramJSON, _ := json.Marshal(in.Parameters)

	_, err = r.Pool.Exec(ctx, `
		UPDATE strategies
		SET name = $2, description = $3, symbols = $4::jsonb, timeframe = $5,
		    ai_enabled = $6, ai_provider_id = $7::uuid, parameters = $8::jsonb,
		    system_prompt = $9, replay_interval_min = $10, auto_evolve = $11, status = $12,
		    updated_at = NOW()
		WHERE id = $1::uuid
	`, id, in.Name, in.Description, string(symJSON), in.Timeframe,
		in.AIEnabled, in.AIProviderID, string(paramJSON),
		in.SystemPrompt, in.ReplayIntervalMin, in.AutoEvolve, in.Status)
	if err != nil {
		return nil, err
	}
	return r.GetStrategy(ctx, id)
}

func (r *Repository) TouchStrategyRun(ctx context.Context, strategyID string) error {
	_, err := r.Pool.Exec(ctx, `UPDATE strategies SET last_run_at = NOW(), updated_at = NOW() WHERE id = $1::uuid`, strategyID)
	return err
}

func (r *Repository) EvolveStrategyVersion(ctx context.Context, strategyID string, newParams map[string]any, promptPatch string, sourceReplayID *string, reason, appliedBy string) (*models.StrategyVersion, error) {
	curr, err := r.GetStrategy(ctx, strategyID)
	if err != nil {
		return nil, err
	}
	nextVer := curr.CurrentVersion + 1
	prevJSON, _ := json.Marshal(curr.Parameters)
	newJSON, _ := json.Marshal(newParams)
	metricsBefore, _ := json.Marshal(map[string]any{
		"win_rate":     curr.WinRate,
		"total_pnl":    curr.TotalPnL,
		"total_trades": curr.TotalTrades,
		"sharpe_ratio": curr.SharpeRatio,
	})

	updatedPrompt := curr.SystemPrompt
	if promptPatch != "" && !strings.Contains(updatedPrompt, promptPatch) {
		if updatedPrompt == "" {
			updatedPrompt = promptPatch
		} else {
			updatedPrompt = updatedPrompt + "\n" + promptPatch
		}
	}

	tx, err := r.Pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var sv models.StrategyVersion
	err = tx.QueryRow(ctx, `
		INSERT INTO strategy_versions (
			strategy_id, version, previous_params, new_params, prompt_patch, source_replay_id, change_reason, metrics_before, applied_by
		) VALUES (
			$1::uuid, $2, $3::jsonb, $4::jsonb, $5, $6::uuid, $7, $8::jsonb, $9
		) RETURNING id::text, created_at
	`, strategyID, nextVer, string(prevJSON), string(newJSON), promptPatch, sourceReplayID, reason, string(metricsBefore), appliedBy).Scan(&sv.ID, &sv.CreatedAt)
	if err != nil {
		return nil, err
	}

	_, err = tx.Exec(ctx, `
		UPDATE strategies
		SET current_version = $2, parameters = $3::jsonb, system_prompt = $4, last_replay_at = NOW(), updated_at = NOW()
		WHERE id = $1::uuid
	`, strategyID, nextVer, string(newJSON), updatedPrompt)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	sv.StrategyID = strategyID
	sv.StrategyName = curr.Name
	sv.Version = nextVer
	sv.PreviousParams = curr.Parameters
	sv.NewParams = newParams
	sv.PromptPatch = promptPatch
	sv.SourceReplayID = sourceReplayID
	sv.ChangeReason = reason
	sv.AppliedBy = appliedBy
	return &sv, nil
}

func (r *Repository) ListStrategyVersions(ctx context.Context, strategyID string) ([]models.StrategyVersion, error) {
	query := `
		SELECT sv.id::text, sv.strategy_id::text, s.name, sv.version, sv.previous_params, sv.new_params,
		       sv.prompt_patch, sv.source_replay_id::text, sv.change_reason, sv.metrics_before, sv.applied_by, sv.created_at
		FROM strategy_versions sv
		JOIN strategies s ON s.id = sv.strategy_id
	`
	args := []any{}
	if strategyID != "" {
		query += ` WHERE sv.strategy_id = $1::uuid`
		args = append(args, strategyID)
	}
	query += ` ORDER BY sv.created_at DESC, sv.version DESC LIMIT 50`

	rows, err := r.Pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.StrategyVersion{}
	for rows.Next() {
		var sv models.StrategyVersion
		var prevB, newB, metB []byte
		if err := rows.Scan(&sv.ID, &sv.StrategyID, &sv.StrategyName, &sv.Version, &prevB, &newB,
			&sv.PromptPatch, &sv.SourceReplayID, &sv.ChangeReason, &metB, &sv.AppliedBy, &sv.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(prevB, &sv.PreviousParams)
		_ = json.Unmarshal(newB, &sv.NewParams)
		_ = json.Unmarshal(metB, &sv.MetricsBefore)
		out = append(out, sv)
	}
	return out, rows.Err()
}

// ==================== AI DECISIONS ====================

func (r *Repository) CreateAIDecision(ctx context.Context, d models.AIDecision) (*models.AIDecision, error) {
	if d.Indicators == nil {
		d.Indicators = map[string]any{}
	}
	if d.Signals == nil {
		d.Signals = []string{}
	}
	if d.AppliedMemoryIDs == nil {
		d.AppliedMemoryIDs = []string{}
	}
	indJSON, _ := json.Marshal(d.Indicators)
	sigJSON, _ := json.Marshal(d.Signals)
	memJSON, _ := json.Marshal(d.AppliedMemoryIDs)

	err := r.Pool.QueryRow(ctx, `
		INSERT INTO ai_decisions (
			strategy_id, account_id, provider_name, model_name, exchange, symbol, timeframe,
			market_regime, action, confidence, suggested_leverage, suggested_size_pct,
			reference_price, stop_loss, take_profit, indicators, reasoning, signals,
			applied_memory_ids, risk_approved, risk_reason, executed, latency_ms
		) VALUES (
			$1::uuid, $2::uuid, $3, $4, $5, $6, $7,
			$8, $9, $10, $11, $12,
			$13, $14, $15, $16::jsonb, $17, $18::jsonb,
			$19::jsonb, $20, $21, $22, $23
		) RETURNING id::text, created_at
	`, d.StrategyID, d.AccountID, d.ProviderName, d.ModelName, d.Exchange, d.Symbol, d.Timeframe,
		d.MarketRegime, d.Action, d.Confidence, d.SuggestedLeverage, d.SuggestedSizePct,
		d.ReferencePrice, d.StopLoss, d.TakeProfit, string(indJSON), d.Reasoning, string(sigJSON),
		string(memJSON), d.RiskApproved, d.RiskReason, d.Executed, d.LatencyMs).Scan(&d.ID, &d.CreatedAt)
	if err != nil {
		return nil, err
	}

	if len(d.AppliedMemoryIDs) > 0 {
		for _, memID := range d.AppliedMemoryIDs {
			_, _ = r.Pool.Exec(ctx, `
				UPDATE learning_memories
				SET times_applied = times_applied + 1, last_applied_at = NOW(), updated_at = NOW()
				WHERE id = $1::uuid
			`, memID)
		}
	}
	return &d, nil
}

func (r *Repository) ListAIDecisions(ctx context.Context, strategyID string, limit int) ([]models.AIDecision, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	query := `
		SELECT d.id::text, d.strategy_id::text, COALESCE(s.name, 'Ad-hoc AI Decision'),
		       d.account_id::text, a.name, d.provider_name, d.model_name, d.exchange, d.symbol,
		       d.timeframe, d.market_regime, d.action, d.confidence, d.suggested_leverage,
		       d.suggested_size_pct, d.reference_price, d.stop_loss, d.take_profit,
		       d.indicators, d.reasoning, d.signals, d.applied_memory_ids,
		       d.risk_approved, d.risk_reason, d.executed, d.order_id::text, d.position_id::text,
		       d.realized_pnl, d.latency_ms, d.created_at
		FROM ai_decisions d
		JOIN trading_accounts a ON a.id = d.account_id
		LEFT JOIN strategies s ON s.id = d.strategy_id
	`
	args := []any{}
	if strategyID != "" {
		query += ` WHERE d.strategy_id = $1::uuid ORDER BY d.created_at DESC LIMIT $2`
		args = append(args, strategyID, limit)
	} else {
		query += ` ORDER BY d.created_at DESC LIMIT $1`
		args = append(args, limit)
	}

	rows, err := r.Pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.AIDecision{}
	for rows.Next() {
		var d models.AIDecision
		var indB, sigB, memB []byte
		if err := rows.Scan(
			&d.ID, &d.StrategyID, &d.StrategyName,
			&d.AccountID, &d.AccountName, &d.ProviderName, &d.ModelName, &d.Exchange, &d.Symbol,
			&d.Timeframe, &d.MarketRegime, &d.Action, &d.Confidence, &d.SuggestedLeverage,
			&d.SuggestedSizePct, &d.ReferencePrice, &d.StopLoss, &d.TakeProfit,
			&indB, &d.Reasoning, &sigB, &memB,
			&d.RiskApproved, &d.RiskReason, &d.Executed, &d.OrderID, &d.PositionID,
			&d.RealizedPnL, &d.LatencyMs, &d.CreatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(indB, &d.Indicators)
		_ = json.Unmarshal(sigB, &d.Signals)
		_ = json.Unmarshal(memB, &d.AppliedMemoryIDs)
		out = append(out, d)
	}
	return out, rows.Err()
}

func (r *Repository) GetAIDecision(ctx context.Context, id string) (*models.AIDecision, error) {
	list, err := r.ListAIDecisions(ctx, "", 200)
	if err != nil {
		return nil, err
	}
	for _, d := range list {
		if d.ID == id {
			return &d, nil
		}
	}
	return nil, fmt.Errorf("decision %s not found", id)
}

// ==================== REPLAY REPORTS & SELF-LEARNING MEMORIES ====================

func (r *Repository) ListUnreplayedClosedPositions(ctx context.Context, strategyID string, limit int) ([]models.Position, error) {
	if limit <= 0 {
		limit = 25
	}
	query := `
		SELECT p.id::text, p.account_id::text, a.name,
		       p.strategy_id::text, COALESCE(s.name, 'Manual'),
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
		WHERE p.status = 'CLOSED' AND p.replayed = FALSE
	`
	args := []any{}
	if strategyID != "" {
		query += ` AND p.strategy_id = $1::uuid ORDER BY p.closed_at ASC LIMIT $2`
		args = append(args, strategyID, limit)
	} else {
		query += ` ORDER BY p.closed_at ASC LIMIT $1`
		args = append(args, limit)
	}
	rows, err := r.Pool.Query(ctx, query, args...)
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

func (r *Repository) CreateReplayReport(ctx context.Context, rep models.ReplayReport) (*models.ReplayReport, error) {
	if rep.AnalyzedPositionIDs == nil {
		rep.AnalyzedPositionIDs = []string{}
	}
	if rep.WhatWorked == nil {
		rep.WhatWorked = []string{}
	}
	if rep.WhatFailed == nil {
		rep.WhatFailed = []string{}
	}
	if rep.Counterfactuals == nil {
		rep.Counterfactuals = []string{}
	}
	if rep.ParamProposals == nil {
		rep.ParamProposals = map[string]any{}
	}
	posJSON, _ := json.Marshal(rep.AnalyzedPositionIDs)
	workJSON, _ := json.Marshal(rep.WhatWorked)
	failJSON, _ := json.Marshal(rep.WhatFailed)
	cfJSON, _ := json.Marshal(rep.Counterfactuals)
	propJSON, _ := json.Marshal(rep.ParamProposals)

	err := r.Pool.QueryRow(ctx, `
		INSERT INTO replay_reports (
			scope, strategy_id, account_id, exchange, symbol, trigger_type, analyzed_position_ids,
			trades_count, win_rate, net_pnl, avg_mfe_pct, avg_mae_pct,
			execution_score, timing_score, risk_score, overall_grade, summary_markdown,
			what_worked, what_failed, counterfactuals, param_proposals,
			lessons_extracted, evolved_strategy_version, ai_model
		) VALUES (
			$1, $2::uuid, $3::uuid, $4, $5, $6, $7::jsonb,
			$8, $9, $10, $11, $12,
			$13, $14, $15, $16, $17,
			$18::jsonb, $19::jsonb, $20::jsonb, $21::jsonb,
			$22, $23, $24
		) RETURNING id::text, created_at
	`, rep.Scope, rep.StrategyID, rep.AccountID, rep.Exchange, rep.Symbol, rep.TriggerType, string(posJSON),
		rep.TradesCount, rep.WinRate, rep.NetPnL, rep.AvgMFEPct, rep.AvgMAEPct,
		rep.ExecutionScore, rep.TimingScore, rep.RiskScore, rep.OverallGrade, rep.SummaryMarkdown,
		string(workJSON), string(failJSON), string(cfJSON), string(propJSON),
		rep.LessonsExtracted, rep.EvolvedStrategyVersion, rep.AIModel).Scan(&rep.ID, &rep.CreatedAt)
	if err != nil {
		return nil, err
	}

	for _, posID := range rep.AnalyzedPositionIDs {
		_, _ = r.Pool.Exec(ctx, `
			UPDATE positions SET replayed = TRUE, replay_id = $2::uuid WHERE id = $1::uuid
		`, posID, rep.ID)
	}
	return &rep, nil
}

func (r *Repository) ListReplayReports(ctx context.Context, limit int) ([]models.ReplayReport, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	rows, err := r.Pool.Query(ctx, `
		SELECT rp.id::text, rp.scope, rp.strategy_id::text, COALESCE(s.name, 'Portfolio Multi-Strategy'),
		       rp.account_id::text, COALESCE(a.name, 'All Accounts'), rp.exchange, rp.symbol, rp.trigger_type,
		       rp.analyzed_position_ids, rp.trades_count, rp.win_rate, rp.net_pnl, rp.avg_mfe_pct, rp.avg_mae_pct,
		       rp.execution_score, rp.timing_score, rp.risk_score, rp.overall_grade, rp.summary_markdown,
		       rp.what_worked, rp.what_failed, rp.counterfactuals, rp.param_proposals,
		       rp.lessons_extracted, rp.evolved_strategy_version, rp.ai_model, rp.created_at
		FROM replay_reports rp
		LEFT JOIN strategies s ON s.id = rp.strategy_id
		LEFT JOIN trading_accounts a ON a.id = rp.account_id
		ORDER BY rp.created_at DESC LIMIT $1
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.ReplayReport{}
	for rows.Next() {
		var rp models.ReplayReport
		var posB, workB, failB, cfB, propB []byte
		if err := rows.Scan(
			&rp.ID, &rp.Scope, &rp.StrategyID, &rp.StrategyName,
			&rp.AccountID, &rp.AccountName, &rp.Exchange, &rp.Symbol, &rp.TriggerType,
			&posB, &rp.TradesCount, &rp.WinRate, &rp.NetPnL, &rp.AvgMFEPct, &rp.AvgMAEPct,
			&rp.ExecutionScore, &rp.TimingScore, &rp.RiskScore, &rp.OverallGrade, &rp.SummaryMarkdown,
			&workB, &failB, &cfB, &propB,
			&rp.LessonsExtracted, &rp.EvolvedStrategyVersion, &rp.AIModel, &rp.CreatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(posB, &rp.AnalyzedPositionIDs)
		_ = json.Unmarshal(workB, &rp.WhatWorked)
		_ = json.Unmarshal(failB, &rp.WhatFailed)
		_ = json.Unmarshal(cfB, &rp.Counterfactuals)
		_ = json.Unmarshal(propB, &rp.ParamProposals)
		out = append(out, rp)
	}
	return out, rows.Err()
}

func (r *Repository) CreateLearningMemory(ctx context.Context, m models.LearningMemory) (*models.LearningMemory, error) {
	if m.ActionableAdjustment == nil {
		m.ActionableAdjustment = map[string]any{}
	}
	if m.Status == "" {
		m.Status = "active"
	}
	adjJSON, _ := json.Marshal(m.ActionableAdjustment)
	err := r.Pool.QueryRow(ctx, `
		INSERT INTO learning_memories (
			category, exchange, symbol, market_regime, strategy_type, title, rule_content,
			actionable_adjustment, source_replay_id, confidence_score, effectiveness_score, status, pinned
		) VALUES (
			$1, $2, $3, $4, $5, $6, $7,
			$8::jsonb, $9::uuid, $10, $11, $12, $13
		) RETURNING id::text, created_at, updated_at
	`, m.Category, m.Exchange, m.Symbol, m.MarketRegime, m.StrategyType, m.Title, m.RuleContent,
		string(adjJSON), m.SourceReplayID, m.ConfidenceScore, m.EffectivenessScore, m.Status, m.Pinned).Scan(&m.ID, &m.CreatedAt, &m.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return &m, nil
}

func (r *Repository) ListLearningMemories(ctx context.Context, statusFilter string, limit int) ([]models.LearningMemory, error) {
	if limit <= 0 || limit > 200 {
		limit = 60
	}
	query := `
		SELECT id::text, category, exchange, symbol, market_regime, strategy_type, title, rule_content,
		       actionable_adjustment, source_replay_id::text, confidence_score, effectiveness_score,
		       times_applied, win_count, loss_count, cumulative_pnl_impact, status, pinned,
		       last_applied_at, created_at, updated_at
		FROM learning_memories
	`
	args := []any{}
	if statusFilter != "" && statusFilter != "all" {
		query += ` WHERE status = $1 ORDER BY pinned DESC, effectiveness_score DESC, created_at DESC LIMIT $2`
		args = append(args, statusFilter, limit)
	} else {
		query += ` ORDER BY pinned DESC, CASE WHEN status = 'high_priority' THEN 0 WHEN status = 'active' THEN 1 ELSE 2 END, effectiveness_score DESC, created_at DESC LIMIT $1`
		args = append(args, limit)
	}

	rows, err := r.Pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.LearningMemory{}
	for rows.Next() {
		var m models.LearningMemory
		var adjB []byte
		if err := rows.Scan(
			&m.ID, &m.Category, &m.Exchange, &m.Symbol, &m.MarketRegime, &m.StrategyType, &m.Title, &m.RuleContent,
			&adjB, &m.SourceReplayID, &m.ConfidenceScore, &m.EffectivenessScore,
			&m.TimesApplied, &m.WinCount, &m.LossCount, &m.CumulativePnLImpact, &m.Status, &m.Pinned,
			&m.LastAppliedAt, &m.CreatedAt, &m.UpdatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(adjB, &m.ActionableAdjustment)
		out = append(out, m)
	}
	return out, rows.Err()
}

func (r *Repository) RetrieveRelevantMemories(ctx context.Context, exchange, symbol, regime string, limit int) ([]models.LearningMemory, error) {
	if limit <= 0 {
		limit = 6
	}
	rows, err := r.Pool.Query(ctx, `
		SELECT id::text, category, exchange, symbol, market_regime, strategy_type, title, rule_content,
		       actionable_adjustment, source_replay_id::text, confidence_score, effectiveness_score,
		       times_applied, win_count, loss_count, cumulative_pnl_impact, status, pinned,
		       last_applied_at, created_at, updated_at
		FROM learning_memories
		WHERE status IN ('active', 'high_priority')
		  AND (exchange IN ('ALL', $1))
		  AND (symbol IN ('ALL', $2))
		  AND (market_regime IN ('ALL', $3))
		ORDER BY pinned DESC,
		         CASE WHEN status = 'high_priority' THEN 1 ELSE 0 END DESC,
		         effectiveness_score DESC,
		         confidence_score DESC
		LIMIT $4
	`, strings.ToLower(exchange), symbol, regime, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.LearningMemory{}
	for rows.Next() {
		var m models.LearningMemory
		var adjB []byte
		if err := rows.Scan(
			&m.ID, &m.Category, &m.Exchange, &m.Symbol, &m.MarketRegime, &m.StrategyType, &m.Title, &m.RuleContent,
			&adjB, &m.SourceReplayID, &m.ConfidenceScore, &m.EffectivenessScore,
			&m.TimesApplied, &m.WinCount, &m.LossCount, &m.CumulativePnLImpact, &m.Status, &m.Pinned,
			&m.LastAppliedAt, &m.CreatedAt, &m.UpdatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(adjB, &m.ActionableAdjustment)
		out = append(out, m)
	}
	return out, rows.Err()
}

func (r *Repository) ReinforceMemoriesFromPosition(ctx context.Context, pos models.Position) error {
	if pos.AIDecisionID == nil || *pos.AIDecisionID == "" {
		return nil
	}
	var memBytes []byte
	err := r.Pool.QueryRow(ctx, `SELECT applied_memory_ids FROM ai_decisions WHERE id = $1::uuid`, *pos.AIDecisionID).Scan(&memBytes)
	if err != nil {
		return nil
	}
	var memIDs []string
	_ = json.Unmarshal(memBytes, &memIDs)
	if len(memIDs) == 0 {
		return nil
	}

	isWin := pos.RealizedPnL > 0
	for _, memID := range memIDs {
		var winCnt, lossCnt int
		var eff float64
		var pinned bool
		err := r.Pool.QueryRow(ctx, `
			SELECT win_count, loss_count, effectiveness_score, pinned
			FROM learning_memories WHERE id = $1::uuid
		`, memID).Scan(&winCnt, &lossCnt, &eff, &pinned)
		if err != nil {
			continue
		}
		if isWin {
			winCnt++
			eff = math.Min(0.99, eff+0.06)
		} else {
			lossCnt++
			eff = math.Max(0.05, eff-0.07)
		}
		newStatus := "active"
		if eff >= 0.72 && winCnt >= 2 {
			newStatus = "high_priority"
		} else if eff < 0.25 && lossCnt >= 3 && !pinned {
			newStatus = "deprecated"
		}
		_, _ = r.Pool.Exec(ctx, `
			UPDATE learning_memories
			SET win_count = $2,
			    loss_count = $3,
			    effectiveness_score = $4,
			    cumulative_pnl_impact = cumulative_pnl_impact + $5,
			    status = $6,
			    updated_at = NOW()
			WHERE id = $1::uuid
		`, memID, winCnt, lossCnt, math.Round(eff*100)/100, pos.RealizedPnL, newStatus)
	}
	return nil
}

func (r *Repository) UpdateLearningMemoryStatus(ctx context.Context, id, status string, pinned *bool) error {
	if pinned != nil {
		_, err := r.Pool.Exec(ctx, `
			UPDATE learning_memories SET status = COALESCE(NULLIF($2, ''), status), pinned = $3, updated_at = NOW() WHERE id = $1::uuid
		`, id, status, *pinned)
		return err
	}
	_, err := r.Pool.Exec(ctx, `
		UPDATE learning_memories SET status = $2, updated_at = NOW() WHERE id = $1::uuid
	`, id, status)
	return err
}

func (r *Repository) RecordPortfolioSnapshot(ctx context.Context) error {
	accounts, err := r.ListAccounts(ctx, "")
	if err != nil || len(accounts) == 0 {
		return err
	}
	var totalInit, totalEq, totalBal, totalUnreal, totalReal float64
	var totalOpen int
	for _, a := range accounts {
		totalInit += a.InitialCapital
		totalEq += a.EquityUSD
		totalBal += a.BalanceUSD
		totalUnreal += a.UnrealizedPnL
		totalReal += a.RealizedPnL
		totalOpen += a.OpenPositions
	}

	var openAdj float64
	_ = r.Pool.QueryRow(ctx, `
		SELECT COALESCE(SUM(funding_fee - open_fee), 0)
		FROM positions
		WHERE status = 'OPEN'
	`).Scan(&openAdj)
	totalUnreal += openAdj

	var totalDaily float64
	_ = r.Pool.QueryRow(ctx, `
		SELECT COALESCE(SUM(realized_pnl), 0)
		FROM positions
		WHERE status = 'CLOSED' AND closed_at >= NOW() - INTERVAL '24 hours'
	`).Scan(&totalDaily)

	var histPeak float64
	_ = r.Pool.QueryRow(ctx, `SELECT COALESCE(MAX(equity_usd), 0) FROM pnl_snapshots WHERE account_id IS NULL`).Scan(&histPeak)
	peakEq := math.Max(totalInit, math.Max(histPeak, totalEq))

	dd := 0.0
	if peakEq > 0 && totalEq < peakEq {
		dd = math.Round(((peakEq-totalEq)/peakEq)*10000) / 100
	}

	var lastTime *time.Time
	_ = r.Pool.QueryRow(ctx, `SELECT MAX(snapshot_time) FROM pnl_snapshots WHERE account_id IS NULL`).Scan(&lastTime)
	if lastTime != nil && time.Since(*lastTime) < 2*time.Minute {
		return nil
	}

	_, err = r.Pool.Exec(ctx, `
		INSERT INTO pnl_snapshots (account_id, exchange, equity_usd, balance_usd, unrealized_pnl, realized_pnl, daily_pnl, drawdown_pct, open_positions)
		VALUES (NULL, 'portfolio', $1, $2, $3, $4, $5, $6, $7)
	`, math.Round(totalEq*100)/100, math.Round(totalBal*100)/100, math.Round(totalUnreal*100)/100,
		math.Round(totalReal*100)/100, math.Round(totalDaily*100)/100, dd, totalOpen)
	return err
}
