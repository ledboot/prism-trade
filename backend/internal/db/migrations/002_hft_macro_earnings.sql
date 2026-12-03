-- Prism Trade Migration 002: HFT Lead-Lag, CEX US Equity RTH Arbitrage, US Macro & Earnings AI

-- 1. Expand strategies.strategy_type CHECK constraint idempotently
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

-- 2. HFT Microstructure Signals & Execution Audit Table
CREATE TABLE IF NOT EXISTS hft_signals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    engine_type TEXT NOT NULL CHECK (engine_type IN ('crypto_lead_lag', 'cex_equity_rth_arb')),
    symbol TEXT NOT NULL,
    asset_class TEXT NOT NULL DEFAULT 'crypto',
    leader_exchange TEXT NOT NULL,
    follower_exchange TEXT NOT NULL,
    leader_mid DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    leader_micro_price DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    leader_ofi DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    leader_alpha_bps DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    follower_mid DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    follower_bid DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    follower_ask DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    follower_spread_bps DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    raw_basis_bps DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    structural_basis_bps DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    net_edge_bps DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    funding_rate_bps DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    session_state TEXT NOT NULL DEFAULT '24_7',
    recommended_side TEXT NOT NULL DEFAULT 'HOLD',
    execution_mode TEXT NOT NULL DEFAULT 'MONITOR',
    maker_quote JSONB NOT NULL DEFAULT '{}'::jsonb,
    executed BOOLEAN NOT NULL DEFAULT FALSE,
    account_id UUID REFERENCES trading_accounts(id) ON DELETE SET NULL,
    position_id UUID REFERENCES positions(id) ON DELETE SET NULL,
    trade_id UUID REFERENCES trades(id) ON DELETE SET NULL,
    expected_pnl_bps DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    reason TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hft_signals_created ON hft_signals(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hft_signals_engine_exec ON hft_signals(engine_type, executed, created_at DESC);

-- 3. US Macro Economic Regime Snapshots (FRED + CME Futures + VIX)
CREATE TABLE IF NOT EXISTS macro_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    regime TEXT NOT NULL DEFAULT 'neutral',
    score DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    headline TEXT NOT NULL DEFAULT '',
    crypto_bias TEXT NOT NULL DEFAULT '',
    equity_bias TEXT NOT NULL DEFAULT '',
    vix DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    es_price DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    es_change_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    nq_price DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    nq_change_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    fed_funds_rate DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    treasury_10y DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    treasury_2y DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    yield_curve_10y_2y DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    cpi_yoy DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    unemployment_rate DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    indicators JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_macro_snapshots_created ON macro_snapshots(created_at DESC);

-- 4. US Corporate Earnings Events & EPS Surprise Ledger
CREATE TABLE IF NOT EXISTS earnings_events (
    id TEXT PRIMARY KEY,
    symbol TEXT NOT NULL,
    cex_symbol TEXT NOT NULL DEFAULT '',
    company_name TEXT NOT NULL DEFAULT '',
    report_date TEXT NOT NULL DEFAULT '',
    report_time TEXT NOT NULL DEFAULT 'TNS',
    fiscal_quarter TEXT NOT NULL DEFAULT '',
    eps_forecast DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    eps_actual DOUBLE PRECISION,
    surprise_pct DOUBLE PRECISION,
    last_year_eps DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    market_cap_str TEXT NOT NULL DEFAULT '',
    num_estimates INT NOT NULL DEFAULT 0,
    sentiment TEXT NOT NULL DEFAULT 'upcoming',
    source TEXT NOT NULL DEFAULT 'Nasdaq',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_earnings_events_symbol ON earnings_events(symbol, updated_at DESC);

-- 5. Idempotently extend non-Upbit accounts' high-liquidity allowed_symbols whitelist to include Tier-1 CEX US Equities
UPDATE account_risk_configs rc
SET allowed_symbols = (
    SELECT jsonb_agg(DISTINCT sym)
    FROM (
        SELECT jsonb_array_elements_text(rc.allowed_symbols) AS sym
        UNION ALL
        SELECT unnest(ARRAY[
            'NVDA/USDT', 'TSLA/USDT', 'AAPL/USDT', 'MSFT/USDT',
            'COIN/USDT', 'MSTR/USDT', 'QQQ/USDT', 'SPY/USDT'
        ]) AS sym
    ) merged
),
updated_at = NOW()
FROM trading_accounts a
WHERE rc.account_id = a.id
  AND a.exchange IN ('binance', 'okx', 'bybit', 'bitget', 'gate')
  AND jsonb_array_length(rc.allowed_symbols) > 0;
