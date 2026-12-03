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
  asset_class?: string;
  last_price: number;
  bid_price: number;
  ask_price: number;
  change_24h_pct: number;
  high_24h: number;
  low_24h: number;
  volume_24h: number;
  funding_rate?: number;
  index_price?: number;
  source: string;
  updated_at: string;
}

export interface OrderBookLevel {
  price: number;
  quantity: number;
}

export interface OrderBookSnapshot {
  exchange: string;
  symbol: string;
  asset_class: string;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  mid_price: number;
  micro_price: number;
  spread_bps: number;
  imbalance_l1: number;
  imbalance_l5: number;
  ofi: number;
  ofi_zscore: number;
  alpha_bps: number;
  bid_depth_5_usd: number;
  ask_depth_5_usd: number;
  funding_rate: number;
  index_price: number;
  mark_price: number;
  source: string;
  updated_at: string;
}

export interface MarketMakingQuote {
  bid_price: number;
  ask_price: number;
  reservation_price: number;
  half_spread_bps: number;
  inventory_skew_bps: number;
  alpha_skew_bps: number;
  inventory_usd: number;
  max_inventory_usd: number;
  mode: string;
}

export interface LeadLagSignal {
  id: string;
  engine_type: "crypto_lead_lag" | "cex_equity_rth_arb" | "funding_rate_arb";
  symbol: string;
  asset_class: string;
  leader_exchange: string;
  follower_exchange: string;
  leader_mid: number;
  leader_micro_price: number;
  leader_ofi: number;
  leader_alpha_bps: number;
  follower_mid: number;
  follower_bid: number;
  follower_ask: number;
  follower_spread_bps: number;
  raw_basis_bps: number;
  structural_basis_bps: number;
  net_edge_bps: number;
  funding_rate_bps: number;
  session_state: string;
  recommended_side: "LONG" | "SHORT" | "HOLD";
  execution_mode: "TAKER" | "MAKER" | "MONITOR";
  maker_quote?: MarketMakingQuote;
  executed: boolean;
  account_id?: string;
  position_id?: string;
  trade_id?: string;
  expected_pnl_bps: number;
  reason: string;
  created_at: string;
}

export interface HFTConfig {
  auto_execute_lead_lag: boolean;
  auto_execute_equity_rth: boolean;
  auto_execute_funding_arb: boolean;
  auto_execute_macro_ai: boolean;
  allow_offhours_equity_sim: boolean;
  lead_lag_taker_edge_bps: number;
  lead_lag_maker_edge_bps: number;
  equity_rth_taker_edge_bps: number;
  equity_rth_maker_edge_bps: number;
  funding_arb_min_spread_bps: number;
  funding_arb_exit_spread_bps: number;
  funding_arb_target_pnl_pct: number;
  hft_max_hold_minutes: number;
  max_notional_per_trade_usd: number;
  max_inventory_usd: number;
  risk_aversion_gamma: number;
  order_book_kappa: number;
  lead_lag_interval_sec: number;
  macro_ai_scan_interval_min: number;
}

export interface FundingVenueRate {
  exchange: string;
  market_type: "perp" | "spot";
  funding_rate_8h: number;
  funding_rate_bps: number;
  annualized_apy: number;
  mid_price: number;
  spread_bps: number;
  can_short: boolean;
  is_live: boolean;
}

export interface FundingArbOpportunity {
  symbol: string;
  asset_class: string;
  structure: "PERP_PERP" | "SPOT_PERP";
  long_exchange: string;
  long_market_type: string;
  long_rate_bps: number;
  long_price: number;
  short_exchange: string;
  short_market_type: string;
  short_rate_bps: number;
  short_price: number;
  rate_spread_8h_bps: number;
  annualized_apy: number;
  entry_basis_bps: number;
  round_trip_fee_bps: number;
  break_even_hours: number;
  actionable: boolean;
  active_hedge_group?: string;
  reason: string;
  venue_rates: FundingVenueRate[];
  updated_at: string;
}

export interface FundingHedgePair {
  hedge_group_id: string;
  symbol: string;
  asset_class: string;
  structure: "PERP_PERP" | "SPOT_PERP";
  status: "OPEN" | "CLOSED" | "PARTIAL";
  long_leg: Position;
  short_leg: Position;
  total_notional_usd: number;
  total_margin_usd: number;
  current_long_rate_bps: number;
  current_short_rate_bps: number;
  current_spread_8h_bps: number;
  current_apy: number;
  combined_gross_pnl: number;
  combined_funding_fee: number;
  combined_trading_fees: number;
  combined_net_pnl: number;
  combined_net_pnl_pct: number;
  holding_seconds: number;
  opened_at: string;
  closed_at?: string;
}

export interface USEquityQuote {
  ticker: string;
  cex_symbol: string;
  primary_price: number;
  previous_close: number;
  change_pct: number;
  pre_market_price?: number;
  post_market_price?: number;
  session_state: string;
  exchange_name: string;
  source: string;
  updated_at: string;
}

export interface MacroIndicator {
  series_id: string;
  name: string;
  category: string;
  value: number;
  previous_value: number;
  change: number;
  unit: string;
  observation_date: string;
  impact_tag: "bullish_risk" | "bearish_risk" | "neutral";
  source: string;
  updated_at: string;
}

export interface MacroRegimeSummary {
  regime: string;
  score: number;
  headline: string;
  crypto_bias: string;
  equity_bias: string;
  vix: number;
  es_price: number;
  es_change_pct: number;
  nq_price: number;
  nq_change_pct: number;
  fed_funds_rate: number;
  treasury_10y: number;
  treasury_2y: number;
  yield_curve_10y_2y: number;
  cpi_yoy: number;
  unemployment_rate: number;
  indicators: MacroIndicator[];
  updated_at: string;
}

export interface EarningsEvent {
  id: string;
  symbol: string;
  cex_symbol: string;
  company_name: string;
  report_date: string;
  report_time: string;
  fiscal_quarter: string;
  eps_forecast: number;
  eps_actual?: number | null;
  surprise_pct?: number | null;
  last_year_eps: number;
  market_cap_str: string;
  num_estimates: number;
  sentiment: string;
  source: string;
  updated_at: string;
}

export interface HFTOverviewResponse {
  config: HFTConfig;
  session_state: string;
  lead_lag_signals: LeadLagSignal[];
  equity_rth_signals: LeadLagSignal[];
  funding_arb_opportunities: FundingArbOpportunity[];
  funding_hedge_pairs: FundingHedgePair[];
  crypto_order_books: OrderBookSnapshot[];
  equity_order_books: OrderBookSnapshot[];
  us_equity_quotes: USEquityQuote[];
  recent_executions: LeadLagSignal[];
  last_scan_at: string;
}

export interface HFTScanResponse {
  lead_lag_signals: LeadLagSignal[];
  equity_rth_signals: LeadLagSignal[];
  funding_arb_opportunities?: FundingArbOpportunity[];
  funding_hedge_pairs?: FundingHedgePair[];
  executed_signals: LeadLagSignal[];
  executed_count: number;
  funding_pairs_opened?: number;
  funding_pairs_closed?: number;
  closed_converged: number;
  session_state: string;
  scanned_at: string;
}

export interface MacroOverviewResponse {
  macro_summary: MacroRegimeSummary;
  earnings: EarningsEvent[];
  us_equity_quotes: USEquityQuote[];
  session_state: string;
  recent_ai_decisions: AIDecision[];
  auto_execute_macro_ai: boolean;
}

export interface MacroAIExecuteResponse {
  macro_summary: MacroRegimeSummary;
  earnings_count: number;
  decisions: AIDecision[];
  executed_count: number;
  blocked_count: number;
  scanned_symbols: string[];
  scanned_at: string;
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
  hedge_group_id?: string;
  hedge_leg_role?: string;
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
  gross_pnl: number;
  net_pnl: number;
  net_pnl_pct: number;
  open_fee: number;
  close_fee: number;
  estimated_close_fee: number;
  funding_fee: number;
  fees_paid: number;
  last_funding_at?: string;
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
  holding_seconds?: number;
}

export interface Trade {
  id: string;
  account_id: string;
  account_name?: string;
  position_id?: string;
  strategy_id?: string;
  strategy_name?: string;
  ai_decision_id?: string;
  hedge_group_id?: string;
  hedge_leg_role?: string;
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

export interface PaginatedTradesResponse {
  items: Trade[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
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

export interface EventPlaybook {
  summary_cn: string;
  inverted_metric: boolean;
  bullish_condition: string;
  bearish_condition: string;
  bullish_action: "LONG" | "HOLD" | string;
  bearish_action: "SHORT" | "HOLD" | string;
  preferred_symbols: string[];
  suggested_leverage: number;
  suggested_size_pct: number;
  stop_loss_pct: number;
  take_profit_pct: number;
  trailing_stop_pct: number;
  mm_spread_multiplier: number;
  shock_ret_threshold_pct: number;
  ofi_z_threshold: number;
  surprise_min_pct: number;
  model_name: string;
  generated_at: string;
}

export interface ScheduledCatalyst {
  id: string;
  external_key?: string;
  title: string;
  category: "macro" | "earnings" | "custom" | string;
  impact: "High" | "Medium" | string;
  symbols: string[];
  scheduled_at: string;
  pre_arm_minutes: number;
  grace_minutes: number;
  forecast_str: string;
  previous_str: string;
  actual_str: string;
  state:
    | "SCHEDULED"
    | "ARMED"
    | "BURST_WAITING"
    | "TRIGGERED"
    | "POST_EVENT_AI"
    | "COMPLETED"
    | "EXPIRED"
    | string;
  playbook?: EventPlaybook;
  trigger_source: string;
  trigger_detail: string;
  triggered_at?: string;
  executed_count: number;
  auto_execute: boolean;
  source: string;
  created_at: string;
  updated_at: string;
}

export interface LiveNewsEvent {
  id: string;
  source: string;
  title: string;
  summary: string;
  url: string;
  symbols: string[];
  sentiment: "bullish" | "bearish" | "neutral" | string;
  urgency: "critical" | "high" | "normal" | string;
  matched_catalyst_id?: string;
  ai_triggered: boolean;
  executed_trades: number;
  published_at: string;
  received_at: string;
}

export interface FeedStatus {
  id: string;
  name: string;
  protocol: string;
  cost_tier: string;
  connected: boolean;
  message_count: number;
  last_event_at?: string;
  detail: string;
}

export interface EventsOverviewResponse {
  catalysts: ScheduledCatalyst[];
  live_news: LiveNewsEvent[];
  feed_statuses: FeedStatus[];
  burst_mode_active: boolean;
  active_spread_boosts: Record<string, number>;
  webhook_path: string;
  webhook_token_hint: string;
  server_time: string;
}

export interface CatalystTriggerResponse {
  catalyst: ScheduledCatalyst;
  direction: string;
  surprise_pct: number;
  executed_count: number;
  decisions: AIDecision[];
  message: string;
}
