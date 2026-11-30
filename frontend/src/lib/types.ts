export type ExchangeId = "binance" | "okx" | "upbit" | "gate" | "bybit" | "bitget";

export interface User {
  id: string;
  username: string;
  email: string;
  role: string;
  status: string;
  last_login_at?: string;
  created_at: string;
}

export interface Ticker {
  exchange: string;
  symbol: string;
  last_price: number;
  bid_price: number;
  ask_price: number;
  change_24h_pct: number;
  high_24h: number;
  low_24h: number;
  volume_24h: number;
  source: string;
  updated_at: string;
}

export interface Kline {
  open_time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  close_time: string;
}

export interface IndicatorSnapshot {
  last_price: number;
  ema_9: number;
  ema_21: number;
  ema_50: number;
  rsi_14: number;
  macd_line: number;
  macd_signal: number;
  macd_hist: number;
  bb_upper: number;
  bb_middle: number;
  bb_lower: number;
  bb_width_pct: number;
  bb_percent_b: number;
  atr_14: number;
  atr_pct: number;
  volume_zscore: number;
  momentum_pct: number;
  market_regime: string;
  active_signals: string[];
}

export interface TradingAccount {
  id: string;
  name: string;
  exchange: ExchangeId;
  market_type: "spot" | "futures" | "unified";
  mode: "paper" | "testnet" | "live";
  status: "active" | "paused" | "halted";
  base_currency: string;
  initial_capital: number;
  balance_usd: number;
  available_margin: number;
  margin_used: number;
  unrealized_pnl: number;
  realized_pnl: number;
  daily_pnl: number;
  high_water_mark: number;
  equity_usd: number;
  drawdown_pct: number;
  open_positions: number;
  api_key_count: number;
  trading_halted: boolean;
  notes: string;
  last_synced_at?: string;
  created_at: string;
}

export interface ExchangeAPIKey {
  id: string;
  account_id: string;
  account_name?: string;
  exchange: ExchangeId;
  label: string;
  api_key_masked: string;
  has_passphrase: boolean;
  permissions: string[];
  ip_whitelist: string;
  is_testnet: boolean;
  status: "active" | "verified" | "invalid" | "disabled";
  last_verified_at?: string;
  verification_msg: string;
  created_at: string;
}

export interface AccountRiskConfig {
  account_id: string;
  account_name?: string;
  exchange?: string;
  max_leverage: number;
  max_position_pct: number;
  max_position_notional: number;
  max_total_exposure_pct: number;
  max_open_positions: number;
  daily_loss_limit_pct: number;
  daily_loss_limit_usd: number;
  max_drawdown_pct: number;
  default_stop_loss_pct: number;
  default_take_profit_pct: number;
  trailing_stop_pct: number;
  max_consecutive_losses: number;
  cooldown_minutes: number;
  allowed_symbols: string[];
  blocked_symbols: string[];
  trading_halted: boolean;
  halt_reason: string;
  consecutive_losses: number;
  cooldown_until?: string;
  current_drawdown_pct: number;
  current_exposure_pct: number;
  current_open_positions: number;
  daily_pnl_usd: number;
  updated_at: string;
}

export interface RiskEvent {
  id: string;
  account_id: string;
  account_name?: string;
  exchange: string;
  symbol: string;
  rule_code: string;
  severity: "info" | "warning" | "critical";
  action_taken: "alert" | "order_blocked" | "position_closed" | "account_halted";
  message: string;
  details: Record<string, unknown>;
  resolved: boolean;
  created_at: string;
}

export interface Position {
  id: string;
  account_id: string;
  account_name?: string;
  strategy_id?: string;
  strategy_name?: string;
  ai_decision_id?: string;
  exchange: string;
  symbol: string;
  market_type: string;
  side: "LONG" | "SHORT";
  leverage: number;
  quantity: number;
  entry_price: number;
  mark_price: number;
  exit_price: number;
  liquidation_price: number;
  margin_used: number;
  notional_usd: number;
  unrealized_pnl: number;
  unrealized_pnl_pct: number;
  realized_pnl: number;
  realized_pnl_pct: number;
  fees_paid: number;
  highest_price: number;
  lowest_price: number;
  mfe_pct: number;
  mae_pct: number;
  stop_loss: number;
  take_profit: number;
  trailing_stop_pct: number;
  status: "OPEN" | "CLOSED";
  close_reason: string;
  replayed: boolean;
  replay_id?: string;
  opened_at: string;
  closed_at?: string;
}

export interface Trade {
  id: string;
  account_id: string;
  account_name?: string;
  position_id?: string;
  strategy_id?: string;
  strategy_name?: string;
  ai_decision_id?: string;
  exchange: string;
  exchange_order_id: string;
  symbol: string;
  market_type: string;
  side: "BUY" | "SELL";
  position_action: string;
  order_type: string;
  quantity: number;
  price: number;
  notional_usd: number;
  fee: number;
  fee_asset: string;
  slippage_bps: number;
  realized_pnl: number;
  mode: string;
  notes: string;
  executed_at: string;
}

export interface PnLSnapshot {
  id: string;
  exchange: string;
  equity_usd: number;
  balance_usd: number;
  unrealized_pnl: number;
  realized_pnl: number;
  daily_pnl: number;
  drawdown_pct: number;
  open_positions: number;
  snapshot_time: string;
}

export interface ExchangeMetric {
  exchange: string;
  accounts_count: number;
  equity_usd: number;
  realized_pnl: number;
  unrealized_pnl: number;
  open_positions: number;
  trades_count: number;
  win_rate_pct: number;
}

export interface AIProvider {
  id: string;
  name: string;
  provider_type: "ensemble" | "openai" | "deepseek" | "anthropic" | "gemini" | "custom";
  base_url: string;
  model_name: string;
  api_key_masked: string;
  temperature: number;
  max_tokens: number;
  is_default: boolean;
  enabled: boolean;
  last_tested_at?: string;
  status_msg: string;
  created_at: string;
}

export interface Strategy {
  id: string;
  name: string;
  description: string;
  account_id: string;
  account_name?: string;
  exchange: string;
  symbols: string[];
  timeframe: string;
  strategy_type: string;
  ai_enabled: boolean;
  ai_provider_id?: string;
  ai_provider_name?: string;
  current_version: number;
  parameters: Record<string, number>;
  system_prompt: string;
  replay_interval_min: number;
  auto_evolve: boolean;
  status: "running" | "paused" | "stopped";
  total_trades: number;
  winning_trades: number;
  win_rate: number;
  total_pnl: number;
  sharpe_ratio: number;
  max_drawdown_pct: number;
  last_run_at?: string;
  last_replay_at?: string;
  created_at: string;
}

export interface StrategyVersion {
  id: string;
  strategy_id: string;
  strategy_name?: string;
  version: number;
  previous_params: Record<string, number>;
  new_params: Record<string, number>;
  prompt_patch: string;
  source_replay_id?: string;
  change_reason: string;
  metrics_before: Record<string, number>;
  applied_by: string;
  created_at: string;
}

export interface AIDecision {
  id: string;
  strategy_id?: string;
  strategy_name?: string;
  account_id: string;
  account_name?: string;
  provider_name: string;
  model_name: string;
  exchange: string;
  symbol: string;
  timeframe: string;
  market_regime: string;
  action: "LONG" | "SHORT" | "CLOSE" | "HOLD" | "ADJUST_SL_TP";
  confidence: number;
  suggested_leverage: number;
  suggested_size_pct: number;
  reference_price: number;
  stop_loss: number;
  take_profit: number;
  indicators: Record<string, number | string>;
  reasoning: string;
  signals: string[];
  applied_memory_ids: string[];
  risk_approved: boolean;
  risk_reason: string;
  executed: boolean;
  order_id?: string;
  position_id?: string;
  realized_pnl?: number;
  latency_ms: number;
  created_at: string;
}

export interface ReplayReport {
  id: string;
  scope: string;
  strategy_id?: string;
  strategy_name?: string;
  account_id?: string;
  account_name?: string;
  exchange: string;
  symbol: string;
  trigger_type: string;
  analyzed_position_ids: string[];
  trades_count: number;
  win_rate: number;
  net_pnl: number;
  avg_mfe_pct: number;
  avg_mae_pct: number;
  execution_score: number;
  timing_score: number;
  risk_score: number;
  overall_grade: string;
  summary_markdown: string;
  what_worked: string[];
  what_failed: string[];
  counterfactuals: string[];
  param_proposals: Record<string, number>;
  lessons_extracted: number;
  evolved_strategy_version: number;
  ai_model: string;
  created_at: string;
}

export interface LearningMemory {
  id: string;
  category: string;
  exchange: string;
  symbol: string;
  market_regime: string;
  strategy_type: string;
  title: string;
  rule_content: string;
  actionable_adjustment: Record<string, number | string>;
  source_replay_id?: string;
  confidence_score: number;
  effectiveness_score: number;
  times_applied: number;
  win_count: number;
  loss_count: number;
  cumulative_pnl_impact: number;
  status: "active" | "high_priority" | "testing" | "deprecated";
  pinned: boolean;
  last_applied_at?: string;
  created_at: string;
}

export interface OverviewSummary {
  total_equity_usd: number;
  initial_capital_usd: number;
  total_realized_pnl: number;
  total_unrealized_pnl: number;
  daily_pnl_usd: number;
  total_return_pct: number;
  win_rate_pct: number;
  profit_factor: number;
  sharpe_ratio: number;
  max_drawdown_pct: number;
  open_positions_count: number;
  total_trades_count: number;
  active_accounts_count: number;
  halted_accounts_count: number;
  running_strategies: number;
  active_learning_rules: number;
  total_replays_count: number;
  exchange_breakdown: ExchangeMetric[];
  equity_curve: PnLSnapshot[];
  recent_positions: Position[];
  recent_decisions: AIDecision[];
  recent_risk_events: RiskEvent[];
  top_learning_memories: LearningMemory[];
  live_tickers: Ticker[];
}

export interface DailyPnLPoint {
  date: string;
  realized_pnl: number;
  trades_count: number;
  win_count: number;
  loss_count: number;
  fees_usd: number;
}

export interface PnLAnalytics {
  total_realized_pnl: number;
  total_unrealized_pnl: number;
  net_pnl: number;
  total_fees_usd: number;
  win_rate_pct: number;
  profit_factor: number;
  avg_win_usd: number;
  avg_loss_usd: number;
  expectancy_usd: number;
  long_pnl: number;
  short_pnl: number;
  long_win_rate: number;
  short_win_rate: number;
  equity_curve: PnLSnapshot[];
  daily_pnl: DailyPnLPoint[];
  by_exchange: ExchangeMetric[];
  by_strategy: Strategy[];
  by_account: TradingAccount[];
}
