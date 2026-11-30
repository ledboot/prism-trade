-- Prism Trade - PostgreSQL Quantitative Trading & Self-Learning AI Schema

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users & Operators
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin',
    status TEXT NOT NULL DEFAULT 'active',
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Trading Accounts (Binance / OKX / Upbit / Gate / Bybit / Bitget)
CREATE TABLE IF NOT EXISTS trading_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    exchange TEXT NOT NULL CHECK (exchange IN ('binance', 'okx', 'upbit', 'gate', 'bybit', 'bitget')),
    market_type TEXT NOT NULL DEFAULT 'futures' CHECK (market_type IN ('spot', 'futures', 'unified')),
    mode TEXT NOT NULL DEFAULT 'paper' CHECK (mode IN ('paper', 'testnet', 'live')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'halted')),
    base_currency TEXT NOT NULL DEFAULT 'USDT',
    initial_capital DOUBLE PRECISION NOT NULL DEFAULT 10000.0,
    balance_usd DOUBLE PRECISION NOT NULL DEFAULT 10000.0,
    available_margin DOUBLE PRECISION NOT NULL DEFAULT 10000.0,
    margin_used DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    unrealized_pnl DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    realized_pnl DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    daily_pnl DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    high_water_mark DOUBLE PRECISION NOT NULL DEFAULT 10000.0,
    notes TEXT NOT NULL DEFAULT '',
    last_synced_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trading_accounts_exchange ON trading_accounts(exchange);

-- 3. Exchange API Keys Vault (AES-256-GCM encrypted at rest)
CREATE TABLE IF NOT EXISTS exchange_api_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES trading_accounts(id) ON DELETE CASCADE,
    exchange TEXT NOT NULL CHECK (exchange IN ('binance', 'okx', 'upbit', 'gate', 'bybit', 'bitget')),
    label TEXT NOT NULL,
    api_key_masked TEXT NOT NULL,
    api_key_enc TEXT NOT NULL,
    secret_key_enc TEXT NOT NULL,
    passphrase_enc TEXT NOT NULL DEFAULT '',
    permissions JSONB NOT NULL DEFAULT '["read", "spot", "futures"]'::jsonb,
    ip_whitelist TEXT NOT NULL DEFAULT '',
    is_testnet BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'verified', 'invalid', 'disabled')),
    last_verified_at TIMESTAMPTZ,
    verification_msg TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_exchange_api_keys_account ON exchange_api_keys(account_id);

-- 4. Per-Account Risk Management Configurations
CREATE TABLE IF NOT EXISTS account_risk_configs (
    account_id UUID PRIMARY KEY REFERENCES trading_accounts(id) ON DELETE CASCADE,
    max_leverage DOUBLE PRECISION NOT NULL DEFAULT 5.0,
    max_position_pct DOUBLE PRECISION NOT NULL DEFAULT 20.0,
    max_position_notional DOUBLE PRECISION NOT NULL DEFAULT 25000.0,
    max_total_exposure_pct DOUBLE PRECISION NOT NULL DEFAULT 80.0,
    max_open_positions INT NOT NULL DEFAULT 6,
    daily_loss_limit_pct DOUBLE PRECISION NOT NULL DEFAULT 5.0,
    daily_loss_limit_usd DOUBLE PRECISION NOT NULL DEFAULT 2500.0,
    max_drawdown_pct DOUBLE PRECISION NOT NULL DEFAULT 12.0,
    default_stop_loss_pct DOUBLE PRECISION NOT NULL DEFAULT 2.5,
    default_take_profit_pct DOUBLE PRECISION NOT NULL DEFAULT 5.5,
    trailing_stop_pct DOUBLE PRECISION NOT NULL DEFAULT 1.5,
    max_consecutive_losses INT NOT NULL DEFAULT 4,
    cooldown_minutes INT NOT NULL DEFAULT 60,
    allowed_symbols JSONB NOT NULL DEFAULT '[]'::jsonb,
    blocked_symbols JSONB NOT NULL DEFAULT '[]'::jsonb,
    trading_halted BOOLEAN NOT NULL DEFAULT FALSE,
    halt_reason TEXT NOT NULL DEFAULT '',
    consecutive_losses INT NOT NULL DEFAULT 0,
    cooldown_until TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Risk Events & Circuit Breaker Audit Trail
CREATE TABLE IF NOT EXISTS risk_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID REFERENCES trading_accounts(id) ON DELETE CASCADE,
    exchange TEXT NOT NULL DEFAULT '',
    symbol TEXT NOT NULL DEFAULT '',
    rule_code TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
    action_taken TEXT NOT NULL CHECK (action_taken IN ('alert', 'order_blocked', 'position_closed', 'account_halted')),
    message TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    resolved BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_risk_events_account_created ON risk_events(account_id, created_at DESC);

-- 6. AI LLM Providers Configuration
CREATE TABLE IF NOT EXISTS ai_providers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    provider_type TEXT NOT NULL CHECK (provider_type IN ('ensemble', 'openai', 'deepseek', 'anthropic', 'gemini', 'custom')),
    base_url TEXT NOT NULL DEFAULT '',
    model_name TEXT NOT NULL,
    api_key_masked TEXT NOT NULL DEFAULT '',
    api_key_enc TEXT NOT NULL DEFAULT '',
    temperature DOUBLE PRECISION NOT NULL DEFAULT 0.2,
    max_tokens INT NOT NULL DEFAULT 2048,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_tested_at TIMESTAMPTZ,
    status_msg TEXT NOT NULL DEFAULT 'Ready',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Quantitative & AI Strategies
CREATE TABLE IF NOT EXISTS strategies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    account_id UUID NOT NULL REFERENCES trading_accounts(id) ON DELETE CASCADE,
    exchange TEXT NOT NULL,
    symbols JSONB NOT NULL DEFAULT '["BTC/USDT", "ETH/USDT"]'::jsonb,
    timeframe TEXT NOT NULL DEFAULT '15m',
    strategy_type TEXT NOT NULL DEFAULT 'ai_autonomous' CHECK (strategy_type IN ('ai_autonomous', 'trend_ai_hybrid', 'mean_reversion_ai', 'breakout_momentum', 'stat_arb')),
    ai_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ai_provider_id UUID REFERENCES ai_providers(id) ON DELETE SET NULL,
    current_version INT NOT NULL DEFAULT 1,
    parameters JSONB NOT NULL DEFAULT '{}'::jsonb,
    system_prompt TEXT NOT NULL DEFAULT '',
    replay_interval_min INT NOT NULL DEFAULT 30,
    auto_evolve BOOLEAN NOT NULL DEFAULT TRUE,
    status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'paused', 'stopped')),
    total_trades INT NOT NULL DEFAULT 0,
    winning_trades INT NOT NULL DEFAULT 0,
    win_rate DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    total_pnl DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    sharpe_ratio DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    max_drawdown_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    last_run_at TIMESTAMPTZ,
    last_replay_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_strategies_account ON strategies(account_id);

-- 8. Strategy Self-Learning Evolution Versions
CREATE TABLE IF NOT EXISTS strategy_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    strategy_id UUID NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
    version INT NOT NULL,
    previous_params JSONB NOT NULL DEFAULT '{}'::jsonb,
    new_params JSONB NOT NULL DEFAULT '{}'::jsonb,
    prompt_patch TEXT NOT NULL DEFAULT '',
    source_replay_id UUID,
    change_reason TEXT NOT NULL DEFAULT '',
    metrics_before JSONB NOT NULL DEFAULT '{}'::jsonb,
    applied_by TEXT NOT NULL DEFAULT 'ai_self_learning',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_strategy_versions_strategy ON strategy_versions(strategy_id, version DESC);

-- 9. AI Trading Decisions Trace
CREATE TABLE IF NOT EXISTS ai_decisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    strategy_id UUID REFERENCES strategies(id) ON DELETE SET NULL,
    account_id UUID NOT NULL REFERENCES trading_accounts(id) ON DELETE CASCADE,
    provider_name TEXT NOT NULL DEFAULT 'Quant-AI Ensemble',
    model_name TEXT NOT NULL DEFAULT 'prism-quant-v2',
    exchange TEXT NOT NULL,
    symbol TEXT NOT NULL,
    timeframe TEXT NOT NULL DEFAULT '15m',
    market_regime TEXT NOT NULL DEFAULT 'ranging',
    action TEXT NOT NULL CHECK (action IN ('LONG', 'SHORT', 'CLOSE', 'HOLD', 'ADJUST_SL_TP')),
    confidence DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    suggested_leverage DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    suggested_size_pct DOUBLE PRECISION NOT NULL DEFAULT 5.0,
    reference_price DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    stop_loss DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    take_profit DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    indicators JSONB NOT NULL DEFAULT '{}'::jsonb,
    reasoning TEXT NOT NULL DEFAULT '',
    signals JSONB NOT NULL DEFAULT '[]'::jsonb,
    applied_memory_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    risk_approved BOOLEAN NOT NULL DEFAULT TRUE,
    risk_reason TEXT NOT NULL DEFAULT 'Approved',
    executed BOOLEAN NOT NULL DEFAULT FALSE,
    order_id UUID,
    position_id UUID,
    realized_pnl DOUBLE PRECISION,
    latency_ms INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_decisions_created ON ai_decisions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_decisions_strategy ON ai_decisions(strategy_id, created_at DESC);

-- 10. Positions (Open & Closed across 6 CEXs)
CREATE TABLE IF NOT EXISTS positions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES trading_accounts(id) ON DELETE CASCADE,
    strategy_id UUID REFERENCES strategies(id) ON DELETE SET NULL,
    ai_decision_id UUID,
    exchange TEXT NOT NULL,
    symbol TEXT NOT NULL,
    market_type TEXT NOT NULL DEFAULT 'futures',
    side TEXT NOT NULL CHECK (side IN ('LONG', 'SHORT')),
    leverage DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    quantity DOUBLE PRECISION NOT NULL,
    entry_price DOUBLE PRECISION NOT NULL,
    mark_price DOUBLE PRECISION NOT NULL,
    exit_price DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    liquidation_price DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    margin_used DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    notional_usd DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    unrealized_pnl DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    unrealized_pnl_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    realized_pnl DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    realized_pnl_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    fees_paid DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    highest_price DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    lowest_price DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    mfe_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    mae_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    stop_loss DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    take_profit DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    trailing_stop_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    close_reason TEXT NOT NULL DEFAULT '',
    replayed BOOLEAN NOT NULL DEFAULT FALSE,
    replay_id UUID,
    opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_positions_status_account ON positions(status, account_id);
CREATE INDEX IF NOT EXISTS idx_positions_replayed ON positions(status, replayed);

-- 11. Executed Trades & Order Fills History
CREATE TABLE IF NOT EXISTS trades (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES trading_accounts(id) ON DELETE CASCADE,
    position_id UUID REFERENCES positions(id) ON DELETE SET NULL,
    strategy_id UUID REFERENCES strategies(id) ON DELETE SET NULL,
    ai_decision_id UUID,
    exchange TEXT NOT NULL,
    exchange_order_id TEXT NOT NULL DEFAULT '',
    symbol TEXT NOT NULL,
    market_type TEXT NOT NULL DEFAULT 'futures',
    side TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
    position_action TEXT NOT NULL DEFAULT 'OPEN_LONG',
    order_type TEXT NOT NULL DEFAULT 'MARKET',
    quantity DOUBLE PRECISION NOT NULL,
    price DOUBLE PRECISION NOT NULL,
    notional_usd DOUBLE PRECISION NOT NULL,
    fee DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    fee_asset TEXT NOT NULL DEFAULT 'USDT',
    slippage_bps DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    realized_pnl DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    mode TEXT NOT NULL DEFAULT 'paper',
    notes TEXT NOT NULL DEFAULT '',
    executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trades_executed_at ON trades(executed_at DESC);
CREATE INDEX IF NOT EXISTS idx_trades_account ON trades(account_id, executed_at DESC);
CREATE INDEX IF NOT EXISTS idx_trades_exchange ON trades(exchange, executed_at DESC);

-- 12. Time-Series PnL & Equity Snapshots
CREATE TABLE IF NOT EXISTS pnl_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID REFERENCES trading_accounts(id) ON DELETE CASCADE,
    exchange TEXT NOT NULL DEFAULT 'portfolio',
    equity_usd DOUBLE PRECISION NOT NULL,
    balance_usd DOUBLE PRECISION NOT NULL,
    unrealized_pnl DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    realized_pnl DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    daily_pnl DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    drawdown_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    open_positions INT NOT NULL DEFAULT 0,
    snapshot_time TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pnl_snapshots_time ON pnl_snapshots(snapshot_time ASC);
CREATE INDEX IF NOT EXISTS idx_pnl_snapshots_account_time ON pnl_snapshots(account_id, snapshot_time ASC);

-- 13. Position & Strategy Replay Reports (定期回放总结)
CREATE TABLE IF NOT EXISTS replay_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope TEXT NOT NULL DEFAULT 'strategy_batch' CHECK (scope IN ('position', 'strategy_batch', 'periodic_review')),
    strategy_id UUID REFERENCES strategies(id) ON DELETE SET NULL,
    account_id UUID REFERENCES trading_accounts(id) ON DELETE SET NULL,
    exchange TEXT NOT NULL DEFAULT 'multi',
    symbol TEXT NOT NULL DEFAULT 'ALL',
    trigger_type TEXT NOT NULL DEFAULT 'scheduled' CHECK (trigger_type IN ('scheduled', 'manual', 'post_close', 'drawdown_review')),
    analyzed_position_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    trades_count INT NOT NULL DEFAULT 0,
    win_rate DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    net_pnl DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    avg_mfe_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    avg_mae_pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    execution_score INT NOT NULL DEFAULT 80,
    timing_score INT NOT NULL DEFAULT 80,
    risk_score INT NOT NULL DEFAULT 85,
    overall_grade TEXT NOT NULL DEFAULT 'B+',
    summary_markdown TEXT NOT NULL DEFAULT '',
    what_worked JSONB NOT NULL DEFAULT '[]'::jsonb,
    what_failed JSONB NOT NULL DEFAULT '[]'::jsonb,
    counterfactuals JSONB NOT NULL DEFAULT '[]'::jsonb,
    param_proposals JSONB NOT NULL DEFAULT '{}'::jsonb,
    lessons_extracted INT NOT NULL DEFAULT 0,
    evolved_strategy_version INT NOT NULL DEFAULT 0,
    ai_model TEXT NOT NULL DEFAULT 'prism-replay-v2',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_replay_reports_created ON replay_reports(created_at DESC);

-- 14. Self-Learning Experience Memory Bank (持续自我学习知识库)
CREATE TABLE IF NOT EXISTS learning_memories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category TEXT NOT NULL CHECK (category IN ('entry_timing', 'exit_optimization', 'regime_adaptation', 'risk_control', 'position_sizing')),
    exchange TEXT NOT NULL DEFAULT 'ALL',
    symbol TEXT NOT NULL DEFAULT 'ALL',
    market_regime TEXT NOT NULL DEFAULT 'ALL',
    strategy_type TEXT NOT NULL DEFAULT 'ALL',
    title TEXT NOT NULL,
    rule_content TEXT NOT NULL,
    actionable_adjustment JSONB NOT NULL DEFAULT '{}'::jsonb,
    source_replay_id UUID REFERENCES replay_reports(id) ON DELETE SET NULL,
    confidence_score DOUBLE PRECISION NOT NULL DEFAULT 0.75,
    effectiveness_score DOUBLE PRECISION NOT NULL DEFAULT 0.50,
    times_applied INT NOT NULL DEFAULT 0,
    win_count INT NOT NULL DEFAULT 0,
    loss_count INT NOT NULL DEFAULT 0,
    cumulative_pnl_impact DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'high_priority', 'testing', 'deprecated')),
    pinned BOOLEAN NOT NULL DEFAULT FALSE,
    last_applied_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_learning_memories_status_score ON learning_memories(status, effectiveness_score DESC);
