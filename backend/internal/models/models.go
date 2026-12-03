package models

import "time"

var SupportedExchanges = []string{"binance", "okx", "upbit", "gate", "bybit", "bitget"}

type User struct {
	ID           string     `json:"id"`
	Username     string     `json:"username"`
	Email        string     `json:"email"`
	PasswordHash string     `json:"-"`
	Role         string     `json:"role"`
	Status       string     `json:"status"`
	LastLoginAt  *time.Time `json:"last_login_at"`
	CreatedAt    time.Time  `json:"created_at"`
	UpdatedAt    time.Time  `json:"updated_at"`
}

type TradingAccount struct {
	ID              string     `json:"id"`
	Name            string     `json:"name"`
	Exchange        string     `json:"exchange"`
	MarketType      string     `json:"market_type"`
	Mode            string     `json:"mode"`
	Status          string     `json:"status"`
	BaseCurrency    string     `json:"base_currency"`
	InitialCapital  float64    `json:"initial_capital"`
	BalanceUSD      float64    `json:"balance_usd"`
	AvailableMargin float64    `json:"available_margin"`
	MarginUsed      float64    `json:"margin_used"`
	UnrealizedPnL   float64    `json:"unrealized_pnl"`
	RealizedPnL     float64    `json:"realized_pnl"`
	DailyPnL        float64    `json:"daily_pnl"`
	HighWaterMark   float64    `json:"high_water_mark"`
	EquityUSD       float64    `json:"equity_usd"`
	DrawdownPct     float64    `json:"drawdown_pct"`
	OpenPositions   int        `json:"open_positions"`
	APIKeyCount     int        `json:"api_key_count"`
	TradingHalted   bool       `json:"trading_halted"`
	Notes           string     `json:"notes"`
	LastSyncedAt    *time.Time `json:"last_synced_at"`
	CreatedAt       time.Time  `json:"created_at"`
	UpdatedAt       time.Time  `json:"updated_at"`
}

type ExchangeAPIKey struct {
	ID              string     `json:"id"`
	AccountID       string     `json:"account_id"`
	AccountName     string     `json:"account_name,omitempty"`
	Exchange        string     `json:"exchange"`
	Label           string     `json:"label"`
	APIKeyMasked    string     `json:"api_key_masked"`
	APIKeyEnc       string     `json:"-"`
	SecretKeyEnc    string     `json:"-"`
	PassphraseEnc   string     `json:"-"`
	HasPassphrase   bool       `json:"has_passphrase"`
	Permissions     []string   `json:"permissions"`
	IPWhitelist     string     `json:"ip_whitelist"`
	IsTestnet       bool       `json:"is_testnet"`
	Status          string     `json:"status"`
	LastVerifiedAt  *time.Time `json:"last_verified_at"`
	VerificationMsg string     `json:"verification_msg"`
	CreatedAt       time.Time  `json:"created_at"`
	UpdatedAt       time.Time  `json:"updated_at"`
}

type DecryptedCredentials struct {
	Exchange   string
	APIKey     string
	SecretKey  string
	Passphrase string
	IsTestnet  bool
}

type AccountRiskConfig struct {
	AccountID             string     `json:"account_id"`
	AccountName           string     `json:"account_name,omitempty"`
	Exchange              string     `json:"exchange,omitempty"`
	MaxLeverage           float64    `json:"max_leverage"`
	MaxPositionPct        float64    `json:"max_position_pct"`
	MaxPositionNotional   float64    `json:"max_position_notional"`
	MaxTotalExposurePct   float64    `json:"max_total_exposure_pct"`
	MaxOpenPositions      int        `json:"max_open_positions"`
	DailyLossLimitPct     float64    `json:"daily_loss_limit_pct"`
	DailyLossLimitUSD     float64    `json:"daily_loss_limit_usd"`
	MaxDrawdownPct        float64    `json:"max_drawdown_pct"`
	DefaultStopLossPct    float64    `json:"default_stop_loss_pct"`
	DefaultTakeProfitPct  float64    `json:"default_take_profit_pct"`
	TrailingStopPct       float64    `json:"trailing_stop_pct"`
	MaxConsecutiveLosses  int        `json:"max_consecutive_losses"`
	CooldownMinutes       int        `json:"cooldown_minutes"`
	AllowedSymbols        []string   `json:"allowed_symbols"`
	BlockedSymbols        []string   `json:"blocked_symbols"`
	TradingHalted         bool       `json:"trading_halted"`
	HaltReason            string     `json:"halt_reason"`
	ConsecutiveLosses     int        `json:"consecutive_losses"`
	CooldownUntil         *time.Time `json:"cooldown_until"`
	CurrentDrawdownPct    float64    `json:"current_drawdown_pct"`
	CurrentExposurePct    float64    `json:"current_exposure_pct"`
	CurrentOpenPositions  int        `json:"current_open_positions"`
	DailyPnLUSD           float64    `json:"daily_pnl_usd"`
	UpdatedAt             time.Time  `json:"updated_at"`
}

type RiskEvent struct {
	ID          string         `json:"id"`
	AccountID   string         `json:"account_id"`
	AccountName string         `json:"account_name,omitempty"`
	Exchange    string         `json:"exchange"`
	Symbol      string         `json:"symbol"`
	RuleCode    string         `json:"rule_code"`
	Severity    string         `json:"severity"`
	ActionTaken string         `json:"action_taken"`
	Message     string         `json:"message"`
	Details     map[string]any `json:"details"`
	Resolved    bool           `json:"resolved"`
	CreatedAt   time.Time      `json:"created_at"`
}

type AIProvider struct {
	ID           string     `json:"id"`
	Name         string     `json:"name"`
	ProviderType string     `json:"provider_type"`
	BaseURL      string     `json:"base_url"`
	ModelName    string     `json:"model_name"`
	APIKeyMasked string     `json:"api_key_masked"`
	APIKeyEnc    string     `json:"-"`
	Temperature  float64    `json:"temperature"`
	MaxTokens    int        `json:"max_tokens"`
	IsDefault    bool       `json:"is_default"`
	Enabled      bool       `json:"enabled"`
	LastTestedAt *time.Time `json:"last_tested_at"`
	StatusMsg    string     `json:"status_msg"`
	CreatedAt    time.Time  `json:"created_at"`
	UpdatedAt    time.Time  `json:"updated_at"`
}

type Strategy struct {
	ID                string         `json:"id"`
	Name              string         `json:"name"`
	Description       string         `json:"description"`
	AccountID         string         `json:"account_id"`
	AccountName       string         `json:"account_name,omitempty"`
	Exchange          string         `json:"exchange"`
	Symbols           []string       `json:"symbols"`
	Timeframe         string         `json:"timeframe"`
	StrategyType      string         `json:"strategy_type"`
	AIEnabled         bool           `json:"ai_enabled"`
	AIProviderID      *string        `json:"ai_provider_id"`
	AIProviderName    string         `json:"ai_provider_name,omitempty"`
	CurrentVersion    int            `json:"current_version"`
	Parameters        map[string]any `json:"parameters"`
	SystemPrompt      string         `json:"system_prompt"`
	ReplayIntervalMin int            `json:"replay_interval_min"`
	AutoEvolve        bool           `json:"auto_evolve"`
	Status            string         `json:"status"`
	TotalTrades       int            `json:"total_trades"`
	WinningTrades     int            `json:"winning_trades"`
	WinRate           float64        `json:"win_rate"`
	TotalPnL          float64        `json:"total_pnl"`
	SharpeRatio       float64        `json:"sharpe_ratio"`
	MaxDrawdownPct    float64        `json:"max_drawdown_pct"`
	LastRunAt         *time.Time     `json:"last_run_at"`
	LastReplayAt      *time.Time     `json:"last_replay_at"`
	CreatedAt         time.Time      `json:"created_at"`
	UpdatedAt         time.Time      `json:"updated_at"`
}

type StrategyVersion struct {
	ID             string         `json:"id"`
	StrategyID     string         `json:"strategy_id"`
	StrategyName   string         `json:"strategy_name,omitempty"`
	Version        int            `json:"version"`
	PreviousParams map[string]any `json:"previous_params"`
	NewParams      map[string]any `json:"new_params"`
	PromptPatch    string         `json:"prompt_patch"`
	SourceReplayID *string        `json:"source_replay_id"`
	ChangeReason   string         `json:"change_reason"`
	MetricsBefore  map[string]any `json:"metrics_before"`
	AppliedBy      string         `json:"applied_by"`
	CreatedAt      time.Time      `json:"created_at"`
}

type AIDecision struct {
	ID                string         `json:"id"`
	StrategyID        *string        `json:"strategy_id"`
	StrategyName      string         `json:"strategy_name,omitempty"`
	AccountID         string         `json:"account_id"`
	AccountName       string         `json:"account_name,omitempty"`
	ProviderName      string         `json:"provider_name"`
	ModelName         string         `json:"model_name"`
	Exchange          string         `json:"exchange"`
	Symbol            string         `json:"symbol"`
	Timeframe         string         `json:"timeframe"`
	MarketRegime      string         `json:"market_regime"`
	Action            string         `json:"action"`
	Confidence        float64        `json:"confidence"`
	SuggestedLeverage float64        `json:"suggested_leverage"`
	SuggestedSizePct  float64        `json:"suggested_size_pct"`
	ReferencePrice    float64        `json:"reference_price"`
	StopLoss          float64        `json:"stop_loss"`
	TakeProfit        float64        `json:"take_profit"`
	Indicators        map[string]any `json:"indicators"`
	Reasoning         string         `json:"reasoning"`
	Signals           []string       `json:"signals"`
	AppliedMemoryIDs  []string       `json:"applied_memory_ids"`
	RiskApproved      bool           `json:"risk_approved"`
	RiskReason        string         `json:"risk_reason"`
	Executed          bool           `json:"executed"`
	OrderID           *string        `json:"order_id"`
	PositionID        *string        `json:"position_id"`
	RealizedPnL       *float64       `json:"realized_pnl"`
	LatencyMs         int            `json:"latency_ms"`
	CreatedAt         time.Time      `json:"created_at"`
}

type Position struct {
	ID               string     `json:"id"`
	AccountID        string     `json:"account_id"`
	AccountName      string     `json:"account_name,omitempty"`
	StrategyID       *string    `json:"strategy_id"`
	StrategyName     string     `json:"strategy_name,omitempty"`
	AIDecisionID      *string    `json:"ai_decision_id"`
	HedgeGroupID      *string    `json:"hedge_group_id,omitempty"`
	HedgeLegRole      string     `json:"hedge_leg_role,omitempty"`
	Exchange          string     `json:"exchange"`
	Symbol           string     `json:"symbol"`
	MarketType       string     `json:"market_type"`
	Side             string     `json:"side"`
	Leverage         float64    `json:"leverage"`
	Quantity         float64    `json:"quantity"`
	EntryPrice       float64    `json:"entry_price"`
	MarkPrice        float64    `json:"mark_price"`
	ExitPrice        float64    `json:"exit_price"`
	LiquidationPrice float64    `json:"liquidation_price"`
	MarginUsed       float64    `json:"margin_used"`
	NotionalUSD      float64    `json:"notional_usd"`
	UnrealizedPnL     float64    `json:"unrealized_pnl"`
	UnrealizedPnLPct  float64    `json:"unrealized_pnl_pct"`
	RealizedPnL       float64    `json:"realized_pnl"`
	RealizedPnLPct    float64    `json:"realized_pnl_pct"`
	GrossPnL          float64    `json:"gross_pnl"`
	NetPnL            float64    `json:"net_pnl"`
	NetPnLPct         float64    `json:"net_pnl_pct"`
	OpenFee           float64    `json:"open_fee"`
	CloseFee          float64    `json:"close_fee"`
	EstimatedCloseFee float64    `json:"estimated_close_fee"`
	FundingFee        float64    `json:"funding_fee"`
	FeesPaid          float64    `json:"fees_paid"`
	LastFundingAt     *time.Time `json:"last_funding_at,omitempty"`
	HighestPrice     float64    `json:"highest_price"`
	LowestPrice      float64    `json:"lowest_price"`
	MFEPct           float64    `json:"mfe_pct"`
	MAEPct           float64    `json:"mae_pct"`
	StopLoss         float64    `json:"stop_loss"`
	TakeProfit       float64    `json:"take_profit"`
	TrailingStopPct  float64    `json:"trailing_stop_pct"`
	Status           string     `json:"status"`
	CloseReason      string     `json:"close_reason"`
	Replayed          bool       `json:"replayed"`
	ReplayID          *string    `json:"replay_id"`
	OpenedAt          time.Time  `json:"opened_at"`
	ClosedAt          *time.Time `json:"closed_at"`
	HoldingSeconds    int64      `json:"holding_seconds"`
	UpdatedAt         time.Time  `json:"updated_at"`
}

type Trade struct {
	ID              string    `json:"id"`
	AccountID       string    `json:"account_id"`
	AccountName     string    `json:"account_name,omitempty"`
	PositionID      *string   `json:"position_id"`
	StrategyID      *string   `json:"strategy_id"`
	StrategyName    string    `json:"strategy_name,omitempty"`
	AIDecisionID    *string   `json:"ai_decision_id"`
	Exchange        string    `json:"exchange"`
	ExchangeOrderID string    `json:"exchange_order_id"`
	Symbol          string    `json:"symbol"`
	MarketType      string    `json:"market_type"`
	Side            string    `json:"side"`
	PositionAction  string    `json:"position_action"`
	OrderType       string    `json:"order_type"`
	Quantity        float64   `json:"quantity"`
	Price           float64   `json:"price"`
	NotionalUSD     float64   `json:"notional_usd"`
	Fee             float64   `json:"fee"`
	FeeAsset        string    `json:"fee_asset"`
	SlippageBps     float64   `json:"slippage_bps"`
	RealizedPnL     float64   `json:"realized_pnl"`
	Mode            string    `json:"mode"`
	Notes           string    `json:"notes"`
	ExecutedAt      time.Time `json:"executed_at"`
}

type PnLSnapshot struct {
	ID            string    `json:"id"`
	AccountID     *string   `json:"account_id"`
	Exchange      string    `json:"exchange"`
	EquityUSD     float64   `json:"equity_usd"`
	BalanceUSD    float64   `json:"balance_usd"`
	UnrealizedPnL float64   `json:"unrealized_pnl"`
	RealizedPnL   float64   `json:"realized_pnl"`
	DailyPnL      float64   `json:"daily_pnl"`
	DrawdownPct   float64   `json:"drawdown_pct"`
	OpenPositions int       `json:"open_positions"`
	SnapshotTime  time.Time `json:"snapshot_time"`
}

type ReplayReport struct {
	ID                     string         `json:"id"`
	Scope                  string         `json:"scope"`
	StrategyID             *string        `json:"strategy_id"`
	StrategyName           string         `json:"strategy_name,omitempty"`
	AccountID              *string        `json:"account_id"`
	AccountName            string         `json:"account_name,omitempty"`
	Exchange               string         `json:"exchange"`
	Symbol                 string         `json:"symbol"`
	TriggerType            string         `json:"trigger_type"`
	AnalyzedPositionIDs    []string       `json:"analyzed_position_ids"`
	TradesCount            int            `json:"trades_count"`
	WinRate                float64        `json:"win_rate"`
	NetPnL                 float64        `json:"net_pnl"`
	AvgMFEPct              float64        `json:"avg_mfe_pct"`
	AvgMAEPct              float64        `json:"avg_mae_pct"`
	ExecutionScore         int            `json:"execution_score"`
	TimingScore            int            `json:"timing_score"`
	RiskScore              int            `json:"risk_score"`
	OverallGrade           string         `json:"overall_grade"`
	SummaryMarkdown        string         `json:"summary_markdown"`
	WhatWorked             []string       `json:"what_worked"`
	WhatFailed             []string       `json:"what_failed"`
	Counterfactuals        []string       `json:"counterfactuals"`
	ParamProposals         map[string]any `json:"param_proposals"`
	LessonsExtracted       int            `json:"lessons_extracted"`
	EvolvedStrategyVersion int            `json:"evolved_strategy_version"`
	AIModel                string         `json:"ai_model"`
	CreatedAt              time.Time      `json:"created_at"`
}

type LearningMemory struct {
	ID                   string         `json:"id"`
	Category             string         `json:"category"`
	Exchange             string         `json:"exchange"`
	Symbol               string         `json:"symbol"`
	MarketRegime         string         `json:"market_regime"`
	StrategyType         string         `json:"strategy_type"`
	Title                string         `json:"title"`
	RuleContent          string         `json:"rule_content"`
	ActionableAdjustment map[string]any `json:"actionable_adjustment"`
	SourceReplayID       *string        `json:"source_replay_id"`
	ConfidenceScore      float64        `json:"confidence_score"`
	EffectivenessScore   float64        `json:"effectiveness_score"`
	TimesApplied         int            `json:"times_applied"`
	WinCount             int            `json:"win_count"`
	LossCount            int            `json:"loss_count"`
	CumulativePnLImpact  float64        `json:"cumulative_pnl_impact"`
	Status               string         `json:"status"`
	Pinned               bool           `json:"pinned"`
	LastAppliedAt        *time.Time     `json:"last_applied_at"`
	CreatedAt            time.Time      `json:"created_at"`
	UpdatedAt            time.Time      `json:"updated_at"`
}

type Ticker struct {
	Exchange    string    `json:"exchange"`
	Symbol      string    `json:"symbol"`
	AssetClass  string    `json:"asset_class,omitempty"` // "crypto" or "us_equity"
	LastPrice   float64   `json:"last_price"`
	BidPrice    float64   `json:"bid_price"`
	AskPrice    float64   `json:"ask_price"`
	Change24h   float64   `json:"change_24h_pct"`
	High24h     float64   `json:"high_24h"`
	Low24h      float64   `json:"low_24h"`
	Volume24h   float64   `json:"volume_24h"`
	FundingRate float64   `json:"funding_rate,omitempty"`
	IndexPrice  float64   `json:"index_price,omitempty"`
	Source      string    `json:"source"` // "live" or "simulated"
	UpdatedAt   time.Time `json:"updated_at"`
}

type OrderBookLevel struct {
	Price    float64 `json:"price"`
	Quantity float64 `json:"quantity"`
}

type OrderBookSnapshot struct {
	Exchange      string           `json:"exchange"`
	Symbol        string           `json:"symbol"`
	AssetClass    string           `json:"asset_class"`
	Bids          []OrderBookLevel `json:"bids"`
	Asks          []OrderBookLevel `json:"asks"`
	MidPrice      float64          `json:"mid_price"`
	MicroPrice    float64          `json:"micro_price"`
	SpreadBps     float64          `json:"spread_bps"`
	ImbalanceL1   float64          `json:"imbalance_l1"`
	ImbalanceL5   float64          `json:"imbalance_l5"`
	OFI           float64          `json:"ofi"`
	OFIZScore     float64          `json:"ofi_zscore"`
	AlphaBps      float64          `json:"alpha_bps"`
	BidDepth5USD  float64          `json:"bid_depth_5_usd"`
	AskDepth5USD  float64          `json:"ask_depth_5_usd"`
	FundingRate   float64          `json:"funding_rate"`
	IndexPrice    float64          `json:"index_price"`
	MarkPrice     float64          `json:"mark_price"`
	Source        string           `json:"source"`
	UpdatedAt     time.Time        `json:"updated_at"`
}

type MarketMakingQuote struct {
	BidPrice         float64 `json:"bid_price"`
	AskPrice         float64 `json:"ask_price"`
	ReservationPrice float64 `json:"reservation_price"`
	HalfSpreadBps    float64 `json:"half_spread_bps"`
	InventorySkewBps float64 `json:"inventory_skew_bps"`
	AlphaSkewBps     float64 `json:"alpha_skew_bps"`
	InventoryUSD     float64 `json:"inventory_usd"`
	MaxInventoryUSD  float64 `json:"max_inventory_usd"`
	Mode             string  `json:"mode"` // "RTH_ANCHORED", "LEAD_LAG_SKEWED", "OFFHOURS_DEFENSIVE", "WEEKEND_INVENTORY_ONLY"
}

type LeadLagSignal struct {
	ID                 string             `json:"id"`
	EngineType         string             `json:"engine_type"` // "crypto_lead_lag" | "cex_equity_rth_arb"
	Symbol             string             `json:"symbol"`
	AssetClass         string             `json:"asset_class"`
	LeaderExchange     string             `json:"leader_exchange"`
	FollowerExchange   string             `json:"follower_exchange"`
	LeaderMid          float64            `json:"leader_mid"`
	LeaderMicroPrice   float64            `json:"leader_micro_price"`
	LeaderOFI          float64            `json:"leader_ofi"`
	LeaderAlphaBps     float64            `json:"leader_alpha_bps"`
	FollowerMid        float64            `json:"follower_mid"`
	FollowerBid        float64            `json:"follower_bid"`
	FollowerAsk        float64            `json:"follower_ask"`
	FollowerSpreadBps  float64            `json:"follower_spread_bps"`
	RawBasisBps        float64            `json:"raw_basis_bps"`
	StructuralBasisBps float64            `json:"structural_basis_bps"`
	NetEdgeBps         float64            `json:"net_edge_bps"`
	FundingRateBps     float64            `json:"funding_rate_bps"`
	SessionState       string             `json:"session_state"`
	RecommendedSide    string             `json:"recommended_side"` // "LONG" | "SHORT" | "HOLD"
	ExecutionMode      string             `json:"execution_mode"`   // "TAKER" | "MAKER" | "MONITOR"
	MakerQuote         *MarketMakingQuote `json:"maker_quote,omitempty"`
	Executed           bool               `json:"executed"`
	AccountID          *string            `json:"account_id,omitempty"`
	PositionID         *string            `json:"position_id,omitempty"`
	TradeID            *string            `json:"trade_id,omitempty"`
	ExpectedPnLBps     float64            `json:"expected_pnl_bps"`
	Reason             string             `json:"reason"`
	CreatedAt          time.Time          `json:"created_at"`
}

type HFTConfig struct {
	AutoExecuteLeadLag      bool    `json:"auto_execute_lead_lag"`
	AutoExecuteEquityRTH    bool    `json:"auto_execute_equity_rth"`
	AutoExecuteFundingArb   bool    `json:"auto_execute_funding_arb"`
	AutoExecuteMacroAI      bool    `json:"auto_execute_macro_ai"`
	AllowOffHoursEquitySim  bool    `json:"allow_offhours_equity_sim"`
	LeadLagTakerEdgeBps     float64 `json:"lead_lag_taker_edge_bps"`
	LeadLagMakerEdgeBps     float64 `json:"lead_lag_maker_edge_bps"`
	EquityRTHTakerEdgeBps   float64 `json:"equity_rth_taker_edge_bps"`
	EquityRTHMakerEdgeBps   float64 `json:"equity_rth_maker_edge_bps"`
	FundingArbMinSpreadBps  float64 `json:"funding_arb_min_spread_bps"`
	FundingArbExitSpreadBps float64 `json:"funding_arb_exit_spread_bps"`
	FundingArbTargetPnlPct  float64 `json:"funding_arb_target_pnl_pct"`
	HFTMaxHoldMinutes       int     `json:"hft_max_hold_minutes"`
	MaxNotionalPerTradeUSD  float64 `json:"max_notional_per_trade_usd"`
	MaxInventoryUSD         float64 `json:"max_inventory_usd"`
	RiskAversionGamma       float64 `json:"risk_aversion_gamma"`
	OrderBookKappa          float64 `json:"order_book_kappa"`
	LeadLagIntervalSec      int     `json:"lead_lag_interval_sec"`
	MacroAIScanIntervalMin  int     `json:"macro_ai_scan_interval_min"`
}

type FundingVenueRate struct {
	Exchange       string  `json:"exchange"`
	MarketType     string  `json:"market_type"` // "perp" | "spot"
	FundingRate8h  float64 `json:"funding_rate_8h"`
	FundingRateBps float64 `json:"funding_rate_bps"`
	AnnualizedAPY  float64 `json:"annualized_apy"`
	MidPrice       float64 `json:"mid_price"`
	SpreadBps      float64 `json:"spread_bps"`
	CanShort       bool    `json:"can_short"`
	IsLive         bool    `json:"is_live"`
}

type FundingArbOpportunity struct {
	Symbol           string             `json:"symbol"`
	AssetClass       string             `json:"asset_class"`
	Structure        string             `json:"structure"` // "PERP_PERP" | "SPOT_PERP"
	LongExchange     string             `json:"long_exchange"`
	LongMarketType   string             `json:"long_market_type"`
	LongRateBps      float64            `json:"long_rate_bps"`
	LongPrice        float64            `json:"long_price"`
	ShortExchange    string             `json:"short_exchange"`
	ShortMarketType  string             `json:"short_market_type"`
	ShortRateBps     float64            `json:"short_rate_bps"`
	ShortPrice       float64            `json:"short_price"`
	RateSpread8hBps  float64            `json:"rate_spread_8h_bps"`
	AnnualizedAPY    float64            `json:"annualized_apy"`
	EntryBasisBps    float64            `json:"entry_basis_bps"`
	RoundTripFeeBps  float64            `json:"round_trip_fee_bps"`
	BreakEvenHours   float64            `json:"break_even_hours"`
	Actionable       bool               `json:"actionable"`
	ActiveHedgeGroup string             `json:"active_hedge_group,omitempty"`
	Reason           string             `json:"reason"`
	VenueRates       []FundingVenueRate `json:"venue_rates"`
	UpdatedAt        time.Time          `json:"updated_at"`
}

type FundingHedgePair struct {
	HedgeGroupID        string     `json:"hedge_group_id"`
	Symbol              string     `json:"symbol"`
	AssetClass          string     `json:"asset_class"`
	Structure           string     `json:"structure"` // "PERP_PERP" | "SPOT_PERP"
	Status              string     `json:"status"`    // "OPEN" | "CLOSED" | "PARTIAL"
	LongLeg             Position   `json:"long_leg"`
	ShortLeg            Position   `json:"short_leg"`
	TotalNotionalUSD    float64    `json:"total_notional_usd"`
	TotalMarginUSD      float64    `json:"total_margin_usd"`
	CurrentLongRateBps  float64    `json:"current_long_rate_bps"`
	CurrentShortRateBps float64    `json:"current_short_rate_bps"`
	CurrentSpread8hBps  float64    `json:"current_spread_8h_bps"`
	CurrentAPY          float64    `json:"current_apy"`
	CombinedGrossPnL    float64    `json:"combined_gross_pnl"`
	CombinedFundingFee  float64    `json:"combined_funding_fee"`
	CombinedTradingFees float64    `json:"combined_trading_fees"`
	CombinedNetPnL      float64    `json:"combined_net_pnl"`
	CombinedNetPnLPct   float64    `json:"combined_net_pnl_pct"`
	HoldingSeconds      int64      `json:"holding_seconds"`
	OpenedAt            time.Time  `json:"opened_at"`
	ClosedAt            *time.Time `json:"closed_at,omitempty"`
}

type USEquityQuote struct {
	Ticker          string    `json:"ticker"`
	CEXSymbol       string    `json:"cex_symbol"`
	PrimaryPrice    float64   `json:"primary_price"`
	PreviousClose   float64   `json:"previous_close"`
	ChangePct       float64   `json:"change_pct"`
	PreMarketPrice  float64   `json:"pre_market_price,omitempty"`
	PostMarketPrice float64   `json:"post_market_price,omitempty"`
	SessionState    string    `json:"session_state"` // "RTH" | "PRE_MARKET" | "AFTER_HOURS" | "OVERNIGHT_WEEKEND"
	ExchangeName    string    `json:"exchange_name"`
	Source          string    `json:"source"`
	UpdatedAt       time.Time `json:"updated_at"`
}

type MacroIndicator struct {
	SeriesID        string    `json:"series_id"`
	Name            string    `json:"name"`
	Category        string    `json:"category"` // "rates" | "inflation" | "labor" | "volatility" | "futures"
	Value           float64   `json:"value"`
	PreviousValue   float64   `json:"previous_value"`
	Change          float64   `json:"change"`
	Unit            string    `json:"unit"`
	ObservationDate string    `json:"observation_date"`
	ImpactTag       string    `json:"impact_tag"` // "bullish_risk" | "bearish_risk" | "neutral"
	Source          string    `json:"source"`
	UpdatedAt       time.Time `json:"updated_at"`
}

type MacroRegimeSummary struct {
	Regime           string           `json:"regime"` // "goldilocks" | "risk_on" | "hawkish_tightening" | "high_vol_stress" | "neutral"
	Score            float64          `json:"score"`  // -1.0 (very bearish risk) to +1.0 (very bullish risk)
	Headline         string           `json:"headline"`
	CryptoBias       string           `json:"crypto_bias"`
	EquityBias       string           `json:"equity_bias"`
	VIX              float64          `json:"vix"`
	ESPrice          float64          `json:"es_price"`
	ESChangePct      float64          `json:"es_change_pct"`
	NQPrice          float64          `json:"nq_price"`
	NQChangePct      float64          `json:"nq_change_pct"`
	FedFundsRate     float64          `json:"fed_funds_rate"`
	Treasury10Y      float64          `json:"treasury_10y"`
	Treasury2Y       float64          `json:"treasury_2y"`
	YieldCurve10Y2Y  float64          `json:"yield_curve_10y_2y"`
	CPIYoY           float64          `json:"cpi_yoy"`
	UnemploymentRate float64          `json:"unemployment_rate"`
	Indicators       []MacroIndicator `json:"indicators"`
	UpdatedAt        time.Time        `json:"updated_at"`
}

type EarningsEvent struct {
	ID            string    `json:"id"`
	Symbol        string    `json:"symbol"`
	CEXSymbol     string    `json:"cex_symbol"`
	CompanyName   string    `json:"company_name"`
	ReportDate    string    `json:"report_date"`
	ReportTime    string    `json:"report_time"` // "BMO" | "AMC" | "TNS" | "REPORTED"
	FiscalQuarter string    `json:"fiscal_quarter"`
	EPSForecast   float64   `json:"eps_forecast"`
	EPSActual     *float64  `json:"eps_actual,omitempty"`
	SurprisePct   *float64  `json:"surprise_pct,omitempty"`
	LastYearEPS   float64   `json:"last_year_eps"`
	MarketCapStr  string    `json:"market_cap_str"`
	NumEstimates  int       `json:"num_estimates"`
	Sentiment     string    `json:"sentiment"` // "strong_beat" | "beat" | "inline" | "miss" | "strong_miss" | "upcoming"
	Source        string    `json:"source"`
	UpdatedAt     time.Time `json:"updated_at"`
}

// EventPlaybook is generated by AI ahead of a scheduled release (T-30m / T-45m)
// so execution on release or early-leak requires zero LLM round-trip latency.
type EventPlaybook struct {
	SummaryCN             string    `json:"summary_cn"`
	InvertedMetric        bool      `json:"inverted_metric"` // true for CPI/UNRATE/Claims where lower actual = bullish risk
	BullishCondition      string    `json:"bullish_condition"`
	BearishCondition      string    `json:"bearish_condition"`
	BullishAction         string    `json:"bullish_action"` // "LONG" | "HOLD"
	BearishAction         string    `json:"bearish_action"` // "SHORT" | "HOLD"
	PreferredSymbols      []string  `json:"preferred_symbols"`
	SuggestedLeverage     float64   `json:"suggested_leverage"`
	SuggestedSizePct      float64   `json:"suggested_size_pct"`
	StopLossPct           float64   `json:"stop_loss_pct"`
	TakeProfitPct         float64   `json:"take_profit_pct"`
	TrailingStopPct       float64   `json:"trailing_stop_pct"`
	MMSpreadMultiplier    float64   `json:"mm_spread_multiplier"`
	ShockRetThresholdPct  float64   `json:"shock_ret_threshold_pct"`
	OFIZThreshold         float64   `json:"ofi_z_threshold"`
	SurpriseMinPct        float64   `json:"surprise_min_pct"`
	ModelName             string    `json:"model_name"`
	GeneratedAt           time.Time `json:"generated_at"`
}

type ScheduledCatalyst struct {
	ID              string         `json:"id"`
	ExternalKey     string         `json:"external_key,omitempty"`
	Title           string         `json:"title"`
	Category        string         `json:"category"` // "macro" | "earnings" | "custom"
	Impact          string         `json:"impact"`   // "High" | "Medium"
	Symbols         []string       `json:"symbols"`
	ScheduledAt     time.Time      `json:"scheduled_at"`
	PreArmMinutes   int            `json:"pre_arm_minutes"`
	GraceMinutes    int            `json:"grace_minutes"`
	ForecastStr     string         `json:"forecast_str"`
	PreviousStr     string         `json:"previous_str"`
	ActualStr       string         `json:"actual_str"`
	State           string         `json:"state"` // SCHEDULED | ARMED | BURST_WAITING | TRIGGERED | POST_EVENT_AI | COMPLETED | EXPIRED
	Playbook        *EventPlaybook `json:"playbook,omitempty"`
	TriggerSource   string         `json:"trigger_source"`
	TriggerDetail   string         `json:"trigger_detail"`
	TriggeredAt     *time.Time     `json:"triggered_at,omitempty"`
	ExecutedCount   int            `json:"executed_count"`
	AutoExecute     bool           `json:"auto_execute"`
	Source          string         `json:"source"`
	CreatedAt       time.Time      `json:"created_at"`
	UpdatedAt       time.Time      `json:"updated_at"`
}

type LiveNewsEvent struct {
	ID                string    `json:"id"`
	Source            string    `json:"source"` // "tree_news_ws" | "sec_edgar_8k" | "yahoo_rss" | "alpaca_ws" | "webhook"
	Title             string    `json:"title"`
	Summary           string    `json:"summary"`
	URL               string    `json:"url"`
	Symbols           []string  `json:"symbols"`
	Sentiment         string    `json:"sentiment"` // "bullish" | "bearish" | "neutral"
	Urgency           string    `json:"urgency"`   // "critical" | "high" | "normal"
	MatchedCatalystID *string   `json:"matched_catalyst_id,omitempty"`
	AITriggered       bool      `json:"ai_triggered"`
	ExecutedTrades    int       `json:"executed_trades"`
	PublishedAt       time.Time `json:"published_at"`
	ReceivedAt        time.Time `json:"received_at"`
}

type FeedStatus struct {
	ID           string     `json:"id"`
	Name         string     `json:"name"`
	Protocol     string     `json:"protocol"` // "WebSocket" | "Atom Stream" | "RSS" | "JSON Calendar" | "Webhook"
	CostTier     string     `json:"cost_tier"`
	Connected    bool       `json:"connected"`
	MessageCount int        `json:"message_count"`
	LastEventAt  *time.Time `json:"last_event_at,omitempty"`
	Detail       string     `json:"detail"`
}

type Kline struct {
	OpenTime  time.Time `json:"open_time"`
	Open      float64   `json:"open"`
	High      float64   `json:"high"`
	Low       float64   `json:"low"`
	Close     float64   `json:"close"`
	Volume    float64   `json:"volume"`
	CloseTime time.Time `json:"close_time"`
}

type OrderRequest struct {
	AccountID           string  `json:"account_id"`
	StrategyID          *string `json:"strategy_id,omitempty"`
	AIDecisionID        *string `json:"ai_decision_id,omitempty"`
	HedgeGroupID        *string `json:"hedge_group_id,omitempty"`
	HedgeLegRole        string  `json:"hedge_leg_role,omitempty"`
	DisableTrailingStop bool    `json:"disable_trailing_stop,omitempty"`
	Symbol              string  `json:"symbol"`
	Side                string  `json:"side"` // LONG or SHORT
	OrderType           string  `json:"order_type"`
	Leverage            float64 `json:"leverage"`
	NotionalUSD         float64 `json:"notional_usd"`
	Quantity            float64 `json:"quantity"`
	StopLoss            float64 `json:"stop_loss"`
	TakeProfit          float64 `json:"take_profit"`
	Notes               string  `json:"notes"`
}

type OverviewSummary struct {
	TotalEquityUSD       float64            `json:"total_equity_usd"`
	InitialCapitalUSD    float64            `json:"initial_capital_usd"`
	TotalRealizedPnL     float64            `json:"total_realized_pnl"`
	TotalUnrealizedPnL   float64            `json:"total_unrealized_pnl"`
	DailyPnLUSD          float64            `json:"daily_pnl_usd"`
	TotalReturnPct       float64            `json:"total_return_pct"`
	WinRatePct           float64            `json:"win_rate_pct"`
	ProfitFactor         float64            `json:"profit_factor"`
	SharpeRatio          float64            `json:"sharpe_ratio"`
	MaxDrawdownPct       float64            `json:"max_drawdown_pct"`
	OpenPositionsCount   int                `json:"open_positions_count"`
	TotalTradesCount     int                `json:"total_trades_count"`
	ActiveAccountsCount  int                `json:"active_accounts_count"`
	HaltedAccountsCount  int                `json:"halted_accounts_count"`
	RunningStrategies    int                `json:"running_strategies"`
	ActiveLearningRules  int                `json:"active_learning_rules"`
	TotalReplaysCount    int                `json:"total_replays_count"`
	ExchangeBreakdown    []ExchangeMetric   `json:"exchange_breakdown"`
	EquityCurve          []PnLSnapshot      `json:"equity_curve"`
	RecentPositions      []Position         `json:"recent_positions"`
	RecentDecisions      []AIDecision       `json:"recent_decisions"`
	RecentRiskEvents     []RiskEvent        `json:"recent_risk_events"`
	TopLearningMemories  []LearningMemory   `json:"top_learning_memories"`
	LiveTickers          []Ticker           `json:"live_tickers"`
}

type ExchangeMetric struct {
	Exchange      string  `json:"exchange"`
	AccountsCount int     `json:"accounts_count"`
	EquityUSD     float64 `json:"equity_usd"`
	RealizedPnL   float64 `json:"realized_pnl"`
	UnrealizedPnL float64 `json:"unrealized_pnl"`
	OpenPositions int     `json:"open_positions"`
	TradesCount   int     `json:"trades_count"`
	WinRatePct    float64 `json:"win_rate_pct"`
}

type DailyPnLPoint struct {
	Date        string  `json:"date"`
	RealizedPnL float64 `json:"realized_pnl"`
	TradesCount int     `json:"trades_count"`
	WinCount    int     `json:"win_count"`
	LossCount   int     `json:"loss_count"`
	FeesUSD     float64 `json:"fees_usd"`
}

type PnLAnalytics struct {
	TotalRealizedPnL   float64          `json:"total_realized_pnl"`
	TotalUnrealizedPnL float64          `json:"total_unrealized_pnl"`
	NetPnL             float64          `json:"net_pnl"`
	TotalFeesUSD       float64          `json:"total_fees_usd"`
	WinRatePct         float64          `json:"win_rate_pct"`
	ProfitFactor       float64          `json:"profit_factor"`
	AvgWinUSD          float64          `json:"avg_win_usd"`
	AvgLossUSD         float64          `json:"avg_loss_usd"`
	ExpectancyUSD      float64          `json:"expectancy_usd"`
	LongPnL            float64          `json:"long_pnl"`
	ShortPnL           float64          `json:"short_pnl"`
	LongWinRate        float64          `json:"long_win_rate"`
	ShortWinRate       float64          `json:"short_win_rate"`
	EquityCurve        []PnLSnapshot    `json:"equity_curve"`
	DailyPnL           []DailyPnLPoint  `json:"daily_pnl"`
	ByExchange         []ExchangeMetric `json:"by_exchange"`
	ByStrategy         []Strategy       `json:"by_strategy"`
	ByAccount          []TradingAccount `json:"by_account"`
}
