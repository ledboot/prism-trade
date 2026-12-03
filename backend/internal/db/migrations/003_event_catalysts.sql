-- Prism Trade Migration 003: Event-Driven Catalyst State Machine & Free Real-Time Push Feeds

CREATE TABLE IF NOT EXISTS scheduled_catalysts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    external_key TEXT UNIQUE,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'macro' CHECK (category IN ('macro', 'earnings', 'custom')),
    impact TEXT NOT NULL DEFAULT 'High' CHECK (impact IN ('High', 'Medium', 'Low')),
    symbols JSONB NOT NULL DEFAULT '["BTC/USDT","ETH/USDT","NVDA/USDT","QQQ/USDT"]'::jsonb,
    scheduled_at TIMESTAMPTZ NOT NULL,
    pre_arm_minutes INT NOT NULL DEFAULT 30,
    grace_minutes INT NOT NULL DEFAULT 20,
    forecast_str TEXT NOT NULL DEFAULT '',
    previous_str TEXT NOT NULL DEFAULT '',
    actual_str TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (state IN (
        'SCHEDULED', 'ARMED', 'BURST_WAITING', 'TRIGGERED', 'POST_EVENT_AI', 'COMPLETED', 'EXPIRED'
    )),
    playbook JSONB,
    trigger_source TEXT NOT NULL DEFAULT '',
    trigger_detail TEXT NOT NULL DEFAULT '',
    triggered_at TIMESTAMPTZ,
    executed_count INT NOT NULL DEFAULT 0,
    auto_execute BOOLEAN NOT NULL DEFAULT TRUE,
    source TEXT NOT NULL DEFAULT 'manual',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scheduled_catalysts_time ON scheduled_catalysts(scheduled_at ASC);
CREATE INDEX IF NOT EXISTS idx_scheduled_catalysts_state ON scheduled_catalysts(state, scheduled_at ASC);

CREATE TABLE IF NOT EXISTS live_news_events (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    symbols JSONB NOT NULL DEFAULT '[]'::jsonb,
    sentiment TEXT NOT NULL DEFAULT 'neutral' CHECK (sentiment IN ('bullish', 'bearish', 'neutral')),
    urgency TEXT NOT NULL DEFAULT 'normal' CHECK (urgency IN ('critical', 'high', 'normal')),
    matched_catalyst_id UUID REFERENCES scheduled_catalysts(id) ON DELETE SET NULL,
    ai_triggered BOOLEAN NOT NULL DEFAULT FALSE,
    executed_trades INT NOT NULL DEFAULT 0,
    published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_live_news_events_received ON live_news_events(received_at DESC);
