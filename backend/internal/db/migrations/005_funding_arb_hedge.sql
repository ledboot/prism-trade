-- Prism Trade Migration 005: Cross-Exchange Delta-Neutral Funding Rate Arbitrage & Hedge Groups

-- 1. Expand strategies.strategy_type CHECK constraint to include funding_rate_arb
ALTER TABLE strategies DROP CONSTRAINT IF EXISTS strategies_strategy_type_check;
ALTER TABLE strategies ADD CONSTRAINT strategies_strategy_type_check
    CHECK (strategy_type IN (
        'ai_autonomous',
        'trend_ai_hybrid',
        'mean_reversion_ai',
        'breakout_momentum',
        'stat_arb',
        'crypto_lead_lag',
        'cex_equity_rth_arb',
        'macro_earnings_ai',
        'funding_rate_arb'
    ));

-- 2. Expand hft_signals.engine_type CHECK constraint to include funding_rate_arb
ALTER TABLE hft_signals DROP CONSTRAINT IF EXISTS hft_signals_engine_type_check;
ALTER TABLE hft_signals ADD CONSTRAINT hft_signals_engine_type_check
    CHECK (engine_type IN (
        'crypto_lead_lag',
        'cex_equity_rth_arb',
        'funding_rate_arb'
    ));

-- 3. Link paired cross-exchange multi-leg hedge positions on positions table
ALTER TABLE positions
    ADD COLUMN IF NOT EXISTS hedge_group_id UUID,
    ADD COLUMN IF NOT EXISTS hedge_leg_role TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_positions_hedge_group
    ON positions(hedge_group_id)
    WHERE hedge_group_id IS NOT NULL;

-- 4. Allow accounts still at the initial 6-position cap to hold hedged pairs alongside HFT/AI trades
UPDATE account_risk_configs
SET max_open_positions = 10,
    updated_at = NOW()
WHERE max_open_positions = 6;
