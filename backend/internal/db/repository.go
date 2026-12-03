package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/prism-trade/backend/internal/crypto"
	"github.com/prism-trade/backend/internal/models"
)

// ==================== USERS ====================

func (r *Repository) GetUserByUsername(ctx context.Context, username string) (*models.User, error) {
	var u models.User
	err := r.Pool.QueryRow(ctx, `
		SELECT id::text, username, email, password_hash, role, status, last_login_at, created_at, updated_at
		FROM users WHERE username = $1
	`, username).Scan(&u.ID, &u.Username, &u.Email, &u.PasswordHash, &u.Role, &u.Status, &u.LastLoginAt, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return &u, nil
}

func (r *Repository) GetUserByID(ctx context.Context, id string) (*models.User, error) {
	var u models.User
	err := r.Pool.QueryRow(ctx, `
		SELECT id::text, username, email, password_hash, role, status, last_login_at, created_at, updated_at
		FROM users WHERE id = $1::uuid
	`, id).Scan(&u.ID, &u.Username, &u.Email, &u.PasswordHash, &u.Role, &u.Status, &u.LastLoginAt, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return &u, nil
}

func (r *Repository) ListUsers(ctx context.Context) ([]models.User, error) {
	rows, err := r.Pool.Query(ctx, `
		SELECT id::text, username, email, password_hash, role, status, last_login_at, created_at, updated_at
		FROM users ORDER BY created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.User{}
	for rows.Next() {
		var u models.User
		if err := rows.Scan(&u.ID, &u.Username, &u.Email, &u.PasswordHash, &u.Role, &u.Status, &u.LastLoginAt, &u.CreatedAt, &u.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

func (r *Repository) CreateUser(ctx context.Context, username, email, passwordHash, role string) (*models.User, error) {
	var u models.User
	err := r.Pool.QueryRow(ctx, `
		INSERT INTO users (username, email, password_hash, role, status)
		VALUES ($1, $2, $3, $4, 'active')
		RETURNING id::text, username, email, password_hash, role, status, last_login_at, created_at, updated_at
	`, username, email, passwordHash, role).Scan(&u.ID, &u.Username, &u.Email, &u.PasswordHash, &u.Role, &u.Status, &u.LastLoginAt, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return &u, nil
}

func (r *Repository) UpdateUserLastLogin(ctx context.Context, id string) error {
	_, err := r.Pool.Exec(ctx, `UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1::uuid`, id)
	return err
}

// ==================== TRADING ACCOUNTS ====================

func enrichAccountMetrics(a *models.TradingAccount) {
	a.EquityUSD = a.BalanceUSD + a.UnrealizedPnL
	if a.EquityUSD > a.HighWaterMark {
		a.HighWaterMark = a.EquityUSD
	}
	if a.HighWaterMark > 0 {
		dd := ((a.HighWaterMark - a.EquityUSD) / a.HighWaterMark) * 100.0
		if dd < 0 {
			dd = 0
		}
		a.DrawdownPct = math.Round(dd*100) / 100
	}
}

func (r *Repository) ListAccounts(ctx context.Context, exchangeFilter string) ([]models.TradingAccount, error) {
	query := `
		SELECT a.id::text, a.name, a.exchange, a.market_type, a.mode, a.status, a.base_currency,
		       a.initial_capital, a.balance_usd, a.available_margin, a.margin_used,
		       a.unrealized_pnl, a.realized_pnl, a.daily_pnl, a.high_water_mark, a.notes,
		       a.last_synced_at, a.created_at, a.updated_at,
		       COALESCE((SELECT COUNT(*) FROM positions p WHERE p.account_id = a.id AND p.status = 'OPEN'), 0) AS open_positions,
		       COALESCE((SELECT COUNT(*) FROM exchange_api_keys k WHERE k.account_id = a.id), 0) AS api_key_count,
		       COALESCE(rc.trading_halted, FALSE) AS trading_halted
		FROM trading_accounts a
		LEFT JOIN account_risk_configs rc ON rc.account_id = a.id
	`
	args := []any{}
	if exchangeFilter != "" && exchangeFilter != "all" {
		query += ` WHERE a.exchange = $1`
		args = append(args, strings.ToLower(exchangeFilter))
	}
	query += ` ORDER BY a.created_at ASC`

	rows, err := r.Pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.TradingAccount{}
	for rows.Next() {
		var a models.TradingAccount
		if err := rows.Scan(
			&a.ID, &a.Name, &a.Exchange, &a.MarketType, &a.Mode, &a.Status, &a.BaseCurrency,
			&a.InitialCapital, &a.BalanceUSD, &a.AvailableMargin, &a.MarginUsed,
			&a.UnrealizedPnL, &a.RealizedPnL, &a.DailyPnL, &a.HighWaterMark, &a.Notes,
			&a.LastSyncedAt, &a.CreatedAt, &a.UpdatedAt,
			&a.OpenPositions, &a.APIKeyCount, &a.TradingHalted,
		); err != nil {
			return nil, err
		}
		enrichAccountMetrics(&a)
		out = append(out, a)
	}
	return out, rows.Err()
}

func (r *Repository) GetAccount(ctx context.Context, id string) (*models.TradingAccount, error) {
	var a models.TradingAccount
	err := r.Pool.QueryRow(ctx, `
		SELECT a.id::text, a.name, a.exchange, a.market_type, a.mode, a.status, a.base_currency,
		       a.initial_capital, a.balance_usd, a.available_margin, a.margin_used,
		       a.unrealized_pnl, a.realized_pnl, a.daily_pnl, a.high_water_mark, a.notes,
		       a.last_synced_at, a.created_at, a.updated_at,
		       COALESCE((SELECT COUNT(*) FROM positions p WHERE p.account_id = a.id AND p.status = 'OPEN'), 0),
		       COALESCE((SELECT COUNT(*) FROM exchange_api_keys k WHERE k.account_id = a.id), 0),
		       COALESCE(rc.trading_halted, FALSE)
		FROM trading_accounts a
		LEFT JOIN account_risk_configs rc ON rc.account_id = a.id
		WHERE a.id = $1::uuid
	`, id).Scan(
		&a.ID, &a.Name, &a.Exchange, &a.MarketType, &a.Mode, &a.Status, &a.BaseCurrency,
		&a.InitialCapital, &a.BalanceUSD, &a.AvailableMargin, &a.MarginUsed,
		&a.UnrealizedPnL, &a.RealizedPnL, &a.DailyPnL, &a.HighWaterMark, &a.Notes,
		&a.LastSyncedAt, &a.CreatedAt, &a.UpdatedAt,
		&a.OpenPositions, &a.APIKeyCount, &a.TradingHalted,
	)
	if err != nil {
		return nil, err
	}
	enrichAccountMetrics(&a)
	return &a, nil
}

func (r *Repository) CreateAccount(ctx context.Context, in models.TradingAccount) (*models.TradingAccount, error) {
	if in.InitialCapital <= 0 {
		in.InitialCapital = 10000
	}
	if in.BaseCurrency == "" {
		if in.Exchange == "upbit" {
			in.BaseCurrency = "KRW"
		} else {
			in.BaseCurrency = "USDT"
		}
	}
	if in.MarketType == "" {
		if in.Exchange == "upbit" {
			in.MarketType = "spot"
		} else {
			in.MarketType = "futures"
		}
	}
	if in.Mode == "" {
		in.Mode = "paper"
	}
	if in.Status == "" {
		in.Status = "active"
	}

	tx, err := r.Pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var id string
	err = tx.QueryRow(ctx, `
		INSERT INTO trading_accounts (
			name, exchange, market_type, mode, status, base_currency,
			initial_capital, balance_usd, available_margin, high_water_mark, notes, last_synced_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $7, $7, $8, NOW())
		RETURNING id::text
	`, in.Name, strings.ToLower(in.Exchange), in.MarketType, in.Mode, in.Status, in.BaseCurrency, in.InitialCapital, in.Notes).Scan(&id)
	if err != nil {
		return nil, err
	}

	maxLev := 5.0
	defaultWhitelist := `["BTC/USDT","ETH/USDT","SOL/USDT","BNB/USDT","NVDA/USDT","TSLA/USDT","AAPL/USDT","MSFT/USDT","COIN/USDT","MSTR/USDT","QQQ/USDT","SPY/USDT"]`
	if in.MarketType == "spot" || in.Exchange == "upbit" {
		maxLev = 1.0
		if in.Exchange == "upbit" {
			defaultWhitelist = `["BTC/USDT","ETH/USDT"]`
		}
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO account_risk_configs (account_id, max_leverage, max_position_notional, daily_loss_limit_usd, allowed_symbols)
		VALUES ($1::uuid, $2, $3, $4, $5::jsonb)
		ON CONFLICT (account_id) DO NOTHING
	`, id, maxLev, in.InitialCapital*0.35, in.InitialCapital*0.05, defaultWhitelist)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return r.GetAccount(ctx, id)
}

func (r *Repository) UpdateAccount(ctx context.Context, id string, name, mode, status, notes string, balanceUSD *float64) (*models.TradingAccount, error) {
	curr, err := r.GetAccount(ctx, id)
	if err != nil {
		return nil, err
	}
	if name == "" {
		name = curr.Name
	}
	if mode == "" {
		mode = curr.Mode
	}
	if status == "" {
		status = curr.Status
	}
	newBalance := curr.BalanceUSD
	if balanceUSD != nil && *balanceUSD >= 0 {
		newBalance = *balanceUSD
	}
	avail := newBalance - curr.MarginUsed
	if avail < 0 {
		avail = 0
	}
	hwm := curr.HighWaterMark
	if newBalance+curr.UnrealizedPnL > hwm {
		hwm = newBalance + curr.UnrealizedPnL
	}
	_, err = r.Pool.Exec(ctx, `
		UPDATE trading_accounts
		SET name = $2, mode = $3, status = $4, notes = $5, balance_usd = $6, available_margin = $7, high_water_mark = $8, updated_at = NOW()
		WHERE id = $1::uuid
	`, id, name, mode, status, notes, newBalance, avail, hwm)
	if err != nil {
		return nil, err
	}
	return r.GetAccount(ctx, id)
}

func (r *Repository) DeleteAccount(ctx context.Context, id string) error {
	_, err := r.Pool.Exec(ctx, `DELETE FROM trading_accounts WHERE id = $1::uuid`, id)
	return err
}

func (r *Repository) RecalculateAccountMargins(ctx context.Context, accountID string) error {
	var marginUsed, unrealized float64
	err := r.Pool.QueryRow(ctx, `
		SELECT COALESCE(SUM(margin_used), 0), COALESCE(SUM(unrealized_pnl), 0)
		FROM positions
		WHERE account_id = $1::uuid AND status = 'OPEN'
	`, accountID).Scan(&marginUsed, &unrealized)
	if err != nil {
		return err
	}

	var dailyPnL float64
	_ = r.Pool.QueryRow(ctx, `
		SELECT COALESCE(SUM(realized_pnl), 0)
		FROM positions
		WHERE account_id = $1::uuid
		  AND status = 'CLOSED'
		  AND closed_at >= NOW() - INTERVAL '24 hours'
	`, accountID).Scan(&dailyPnL)

	_, err = r.Pool.Exec(ctx, `
		UPDATE trading_accounts
		SET margin_used = $2,
		    unrealized_pnl = $3,
		    daily_pnl = $4,
		    available_margin = GREATEST(0, balance_usd + $3 - $2),
		    high_water_mark = GREATEST(high_water_mark, balance_usd + $3),
		    updated_at = NOW()
		WHERE id = $1::uuid
	`, accountID, marginUsed, unrealized, dailyPnL)
	return err
}

// ==================== EXCHANGE API KEYS ====================

func (r *Repository) ListAPIKeys(ctx context.Context, accountID string) ([]models.ExchangeAPIKey, error) {
	query := `
		SELECT k.id::text, k.account_id::text, a.name, k.exchange, k.label, k.api_key_masked,
		       k.passphrase_enc, k.permissions, k.ip_whitelist, k.is_testnet, k.status,
		       k.last_verified_at, k.verification_msg, k.created_at, k.updated_at
		FROM exchange_api_keys k
		JOIN trading_accounts a ON a.id = k.account_id
	`
	args := []any{}
	if accountID != "" {
		query += ` WHERE k.account_id = $1::uuid`
		args = append(args, accountID)
	}
	query += ` ORDER BY k.created_at DESC`

	rows, err := r.Pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.ExchangeAPIKey{}
	for rows.Next() {
		var k models.ExchangeAPIKey
		var permBytes []byte
		if err := rows.Scan(
			&k.ID, &k.AccountID, &k.AccountName, &k.Exchange, &k.Label, &k.APIKeyMasked,
			&k.PassphraseEnc, &permBytes, &k.IPWhitelist, &k.IsTestnet, &k.Status,
			&k.LastVerifiedAt, &k.VerificationMsg, &k.CreatedAt, &k.UpdatedAt,
		); err != nil {
			return nil, err
		}
		k.HasPassphrase = k.PassphraseEnc != ""
		_ = json.Unmarshal(permBytes, &k.Permissions)
		if k.Permissions == nil {
			k.Permissions = []string{"read"}
		}
		out = append(out, k)
	}
	return out, rows.Err()
}

func (r *Repository) CreateAPIKey(ctx context.Context, accountID, exchange, label, apiKey, secretKey, passphrase, ipWhitelist string, permissions []string, isTestnet bool) (*models.ExchangeAPIKey, error) {
	apiEnc, err := r.Vault.Encrypt(apiKey)
	if err != nil {
		return nil, err
	}
	secEnc, err := r.Vault.Encrypt(secretKey)
	if err != nil {
		return nil, err
	}
	passEnc, err := r.Vault.Encrypt(passphrase)
	if err != nil {
		return nil, err
	}
	if len(permissions) == 0 {
		permissions = []string{"read", "spot", "futures"}
	}
	permJSON, _ := json.Marshal(permissions)

	var id string
	err = r.Pool.QueryRow(ctx, `
		INSERT INTO exchange_api_keys (
			account_id, exchange, label, api_key_masked, api_key_enc, secret_key_enc, passphrase_enc,
			permissions, ip_whitelist, is_testnet, status, verification_msg
		) VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, 'active', 'Stored encrypted with AES-256-GCM')
		RETURNING id::text
	`, accountID, strings.ToLower(exchange), label, crypto.MaskSecret(apiKey), apiEnc, secEnc, passEnc, string(permJSON), ipWhitelist, isTestnet).Scan(&id)
	if err != nil {
		return nil, err
	}

	keys, err := r.ListAPIKeys(ctx, accountID)
	if err != nil {
		return nil, err
	}
	for _, k := range keys {
		if k.ID == id {
			return &k, nil
		}
	}
	return nil, errors.New("created key not found")
}

func (r *Repository) GetDecryptedAPIKey(ctx context.Context, keyID string) (*models.DecryptedCredentials, error) {
	var exch, apiEnc, secEnc, passEnc string
	var isTestnet bool
	err := r.Pool.QueryRow(ctx, `
		SELECT exchange, api_key_enc, secret_key_enc, passphrase_enc, is_testnet
		FROM exchange_api_keys WHERE id = $1::uuid
	`, keyID).Scan(&exch, &apiEnc, &secEnc, &passEnc, &isTestnet)
	if err != nil {
		return nil, err
	}
	apiKey, err := r.Vault.Decrypt(apiEnc)
	if err != nil {
		return nil, err
	}
	secKey, err := r.Vault.Decrypt(secEnc)
	if err != nil {
		return nil, err
	}
	pass, _ := r.Vault.Decrypt(passEnc)
	return &models.DecryptedCredentials{
		Exchange:   exch,
		APIKey:     apiKey,
		SecretKey:  secKey,
		Passphrase: pass,
		IsTestnet:  isTestnet,
	}, nil
}

func (r *Repository) GetActiveAccountCredentials(ctx context.Context, accountID string) (*models.DecryptedCredentials, error) {
	var keyID string
	err := r.Pool.QueryRow(ctx, `
		SELECT id::text FROM exchange_api_keys
		WHERE account_id = $1::uuid AND status IN ('active', 'verified')
		ORDER BY created_at DESC LIMIT 1
	`, accountID).Scan(&keyID)
	if err != nil {
		return nil, err
	}
	return r.GetDecryptedAPIKey(ctx, keyID)
}

func (r *Repository) UpdateAPIKeyVerification(ctx context.Context, keyID, status, msg string) error {
	_, err := r.Pool.Exec(ctx, `
		UPDATE exchange_api_keys
		SET status = $2, verification_msg = $3, last_verified_at = NOW(), updated_at = NOW()
		WHERE id = $1::uuid
	`, keyID, status, msg)
	return err
}

func (r *Repository) DeleteAPIKey(ctx context.Context, keyID string) error {
	_, err := r.Pool.Exec(ctx, `DELETE FROM exchange_api_keys WHERE id = $1::uuid`, keyID)
	return err
}

// ==================== RISK CONFIGS & EVENTS ====================

func (r *Repository) ListRiskConfigs(ctx context.Context) ([]models.AccountRiskConfig, error) {
	rows, err := r.Pool.Query(ctx, `
		SELECT rc.account_id::text, a.name, a.exchange,
		       rc.max_leverage, rc.max_position_pct, rc.max_position_notional, rc.max_total_exposure_pct,
		       rc.max_open_positions, rc.daily_loss_limit_pct, rc.daily_loss_limit_usd, rc.max_drawdown_pct,
		       rc.default_stop_loss_pct, rc.default_take_profit_pct, rc.trailing_stop_pct,
		       rc.max_consecutive_losses, rc.cooldown_minutes, rc.allowed_symbols, rc.blocked_symbols,
		       rc.trading_halted, rc.halt_reason, rc.consecutive_losses, rc.cooldown_until, rc.updated_at,
		       a.balance_usd, a.unrealized_pnl, a.high_water_mark, a.daily_pnl,
		       COALESCE((SELECT SUM(notional_usd) FROM positions p WHERE p.account_id = a.id AND p.status = 'OPEN'), 0),
		       COALESCE((SELECT COUNT(*) FROM positions p WHERE p.account_id = a.id AND p.status = 'OPEN'), 0)
		FROM account_risk_configs rc
		JOIN trading_accounts a ON a.id = rc.account_id
		ORDER BY a.created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.AccountRiskConfig{}
	for rows.Next() {
		var rc models.AccountRiskConfig
		var allowBytes, blockBytes []byte
		var bal, unreal, hwm, notional float64
		if err := rows.Scan(
			&rc.AccountID, &rc.AccountName, &rc.Exchange,
			&rc.MaxLeverage, &rc.MaxPositionPct, &rc.MaxPositionNotional, &rc.MaxTotalExposurePct,
			&rc.MaxOpenPositions, &rc.DailyLossLimitPct, &rc.DailyLossLimitUSD, &rc.MaxDrawdownPct,
			&rc.DefaultStopLossPct, &rc.DefaultTakeProfitPct, &rc.TrailingStopPct,
			&rc.MaxConsecutiveLosses, &rc.CooldownMinutes, &allowBytes, &blockBytes,
			&rc.TradingHalted, &rc.HaltReason, &rc.ConsecutiveLosses, &rc.CooldownUntil, &rc.UpdatedAt,
			&bal, &unreal, &hwm, &rc.DailyPnLUSD, &notional, &rc.CurrentOpenPositions,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(allowBytes, &rc.AllowedSymbols)
		_ = json.Unmarshal(blockBytes, &rc.BlockedSymbols)
		if rc.AllowedSymbols == nil {
			rc.AllowedSymbols = []string{}
		}
		if rc.BlockedSymbols == nil {
			rc.BlockedSymbols = []string{}
		}
		eq := bal + unreal
		if hwm > 0 && eq < hwm {
			rc.CurrentDrawdownPct = math.Round(((hwm-eq)/hwm)*10000) / 100
		}
		if eq > 0 {
			rc.CurrentExposurePct = math.Round((notional/eq)*10000) / 100
		}
		out = append(out, rc)
	}
	return out, rows.Err()
}

func (r *Repository) GetRiskConfig(ctx context.Context, accountID string) (*models.AccountRiskConfig, error) {
	list, err := r.ListRiskConfigs(ctx)
	if err != nil {
		return nil, err
	}
	for _, rc := range list {
		if rc.AccountID == accountID {
			return &rc, nil
		}
	}
	return nil, pgx.ErrNoRows
}

func (r *Repository) UpdateRiskConfig(ctx context.Context, in models.AccountRiskConfig) (*models.AccountRiskConfig, error) {
	if in.AllowedSymbols == nil {
		in.AllowedSymbols = []string{}
	}
	if in.BlockedSymbols == nil {
		in.BlockedSymbols = []string{}
	}
	allowJSON, _ := json.Marshal(in.AllowedSymbols)
	blockJSON, _ := json.Marshal(in.BlockedSymbols)

	_, err := r.Pool.Exec(ctx, `
		UPDATE account_risk_configs
		SET max_leverage = $2, max_position_pct = $3, max_position_notional = $4,
		    max_total_exposure_pct = $5, max_open_positions = $6, daily_loss_limit_pct = $7,
		    daily_loss_limit_usd = $8, max_drawdown_pct = $9, default_stop_loss_pct = $10,
		    default_take_profit_pct = $11, trailing_stop_pct = $12, max_consecutive_losses = $13,
		    cooldown_minutes = $14, allowed_symbols = $15::jsonb, blocked_symbols = $16::jsonb,
		    trading_halted = $17, halt_reason = $18, updated_at = NOW()
		WHERE account_id = $1::uuid
	`, in.AccountID, in.MaxLeverage, in.MaxPositionPct, in.MaxPositionNotional,
		in.MaxTotalExposurePct, in.MaxOpenPositions, in.DailyLossLimitPct,
		in.DailyLossLimitUSD, in.MaxDrawdownPct, in.DefaultStopLossPct,
		in.DefaultTakeProfitPct, in.TrailingStopPct, in.MaxConsecutiveLosses,
		in.CooldownMinutes, string(allowJSON), string(blockJSON),
		in.TradingHalted, in.HaltReason)
	if err != nil {
		return nil, err
	}
	status := "active"
	if in.TradingHalted {
		status = "halted"
	}
	_, _ = r.Pool.Exec(ctx, `UPDATE trading_accounts SET status = $2, updated_at = NOW() WHERE id = $1::uuid`, in.AccountID, status)
	return r.GetRiskConfig(ctx, in.AccountID)
}

func (r *Repository) SetAccountHalted(ctx context.Context, accountID string, halted bool, reason string) error {
	_, err := r.Pool.Exec(ctx, `
		UPDATE account_risk_configs
		SET trading_halted = $2, halt_reason = $3, consecutive_losses = CASE WHEN $2 = FALSE THEN 0 ELSE consecutive_losses END, cooldown_until = CASE WHEN $2 = FALSE THEN NULL ELSE cooldown_until END, updated_at = NOW()
		WHERE account_id = $1::uuid
	`, accountID, halted, reason)
	if err != nil {
		return err
	}
	accStatus := "active"
	if halted {
		accStatus = "halted"
	}
	_, _ = r.Pool.Exec(ctx, `UPDATE trading_accounts SET status = $2, updated_at = NOW() WHERE id = $1::uuid`, accountID, accStatus)
	return nil
}

func (r *Repository) RecordConsecutiveLossResult(ctx context.Context, accountID string, isWin bool) error {
	if isWin {
		_, err := r.Pool.Exec(ctx, `UPDATE account_risk_configs SET consecutive_losses = 0, updated_at = NOW() WHERE account_id = $1::uuid`, accountID)
		return err
	}
	_, err := r.Pool.Exec(ctx, `
		UPDATE account_risk_configs
		SET consecutive_losses = consecutive_losses + 1,
		    cooldown_until = CASE WHEN consecutive_losses + 1 >= max_consecutive_losses THEN NOW() + (cooldown_minutes || ' minutes')::interval ELSE cooldown_until END,
		    updated_at = NOW()
		WHERE account_id = $1::uuid
	`, accountID)
	return err
}

func (r *Repository) CreateRiskEvent(ctx context.Context, ev models.RiskEvent) (*models.RiskEvent, error) {
	if ev.Details == nil {
		ev.Details = map[string]any{}
	}
	detJSON, _ := json.Marshal(ev.Details)
	var accPtr *string
	if ev.AccountID != "" {
		accPtr = &ev.AccountID
	}
	err := r.Pool.QueryRow(ctx, `
		INSERT INTO risk_events (account_id, exchange, symbol, rule_code, severity, action_taken, message, details, resolved)
		VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
		RETURNING id::text, created_at
	`, accPtr, ev.Exchange, ev.Symbol, ev.RuleCode, ev.Severity, ev.ActionTaken, ev.Message, string(detJSON), ev.Resolved).Scan(&ev.ID, &ev.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &ev, nil
}

func (r *Repository) ListRiskEvents(ctx context.Context, accountID string, limit int) ([]models.RiskEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	query := `
		SELECT e.id::text, COALESCE(e.account_id::text, ''), COALESCE(a.name, 'System'),
		       e.exchange, e.symbol, e.rule_code, e.severity, e.action_taken, e.message, e.details, e.resolved, e.created_at
		FROM risk_events e
		LEFT JOIN trading_accounts a ON a.id = e.account_id
	`
	args := []any{}
	if accountID != "" {
		query += ` WHERE e.account_id = $1::uuid ORDER BY e.created_at DESC LIMIT $2`
		args = append(args, accountID, limit)
	} else {
		query += ` ORDER BY e.created_at DESC LIMIT $1`
		args = append(args, limit)
	}
	rows, err := r.Pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.RiskEvent{}
	for rows.Next() {
		var e models.RiskEvent
		var detBytes []byte
		if err := rows.Scan(&e.ID, &e.AccountID, &e.AccountName, &e.Exchange, &e.Symbol, &e.RuleCode, &e.Severity, &e.ActionTaken, &e.Message, &detBytes, &e.Resolved, &e.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(detBytes, &e.Details)
		out = append(out, e)
	}
	return out, rows.Err()
}

func (r *Repository) ResolveRiskEvent(ctx context.Context, eventID string) error {
	_, err := r.Pool.Exec(ctx, `UPDATE risk_events SET resolved = TRUE WHERE id = $1::uuid`, eventID)
	return err
}

// ==================== POSITIONS & TRADES ====================

func enrichPositionEconomics(p *models.Position) {
	if p == nil {
		return
	}
	if p.Status == "OPEN" && p.OpenFee == 0 && p.FeesPaid > 0 {
		p.OpenFee = p.FeesPaid
	}
	if p.Status == "CLOSED" && p.OpenFee == 0 && p.CloseFee == 0 && p.FeesPaid > 0 {
		p.OpenFee = math.Round((p.FeesPaid/2.0)*10000) / 10000
		p.CloseFee = math.Round((p.FeesPaid-p.OpenFee)*10000) / 10000
	}

	refPx := p.MarkPrice
	if p.Status == "CLOSED" && p.ExitPrice > 0 {
		refPx = p.ExitPrice
	}
	var gross float64
	if refPx > 0 && p.EntryPrice > 0 && p.Quantity > 0 {
		if p.Side == "LONG" {
			gross = (refPx - p.EntryPrice) * p.Quantity
		} else {
			gross = (p.EntryPrice - refPx) * p.Quantity
		}
	}
	p.GrossPnL = math.Round(gross*100) / 100
	p.OpenFee = math.Round(p.OpenFee*10000) / 10000
	p.CloseFee = math.Round(p.CloseFee*10000) / 10000
	p.FundingFee = math.Round(p.FundingFee*10000) / 10000
	p.FeesPaid = math.Round((p.OpenFee+p.CloseFee)*10000) / 10000

	if p.Status == "OPEN" {
		curNotional := p.NotionalUSD
		if p.MarkPrice > 0 && p.Quantity > 0 {
			curNotional = p.MarkPrice * p.Quantity
		}
		closeFeeRate := 0.0004
		if p.HedgeGroupID != nil && *p.HedgeGroupID != "" {
			closeFeeRate = 0.0001
		}
		p.EstimatedCloseFee = math.Round(curNotional*closeFeeRate*10000) / 10000
		net := gross - p.OpenFee - p.EstimatedCloseFee + p.FundingFee
		p.NetPnL = math.Round(net*100) / 100
		if p.MarginUsed > 0 {
			p.NetPnLPct = math.Round((net/p.MarginUsed)*10000) / 100
		}
	} else {
		p.EstimatedCloseFee = 0
		net := gross - p.OpenFee - p.CloseFee + p.FundingFee
		if p.RealizedPnL != 0 {
			p.NetPnL = p.RealizedPnL
			p.NetPnLPct = p.RealizedPnLPct
		} else {
			p.NetPnL = math.Round(net*100) / 100
			if p.MarginUsed > 0 {
				p.NetPnLPct = math.Round((net/p.MarginUsed)*10000) / 100
			}
		}
	}

	if !p.OpenedAt.IsZero() {
		endAt := time.Now()
		if p.Status == "CLOSED" && p.ClosedAt != nil && !p.ClosedAt.IsZero() {
			endAt = *p.ClosedAt
		}
		if endAt.After(p.OpenedAt) {
			p.HoldingSeconds = int64(endAt.Sub(p.OpenedAt).Seconds())
		}
	}
}

func computeFundingDelta(pos models.Position, notional, fundingRate float64, now time.Time) float64 {
	if strings.EqualFold(pos.MarketType, "spot") || strings.EqualFold(pos.Exchange, "upbit") {
		return 0
	}
	if notional <= 0 || fundingRate == 0 {
		return 0
	}
	lastAt := pos.OpenedAt
	if pos.LastFundingAt != nil && !pos.LastFundingAt.IsZero() {
		lastAt = *pos.LastFundingAt
	}
	if lastAt.IsZero() || !now.After(lastAt) {
		return 0
	}
	dtHours := now.Sub(lastAt).Hours()
	if dtHours <= 0 {
		return 0
	}
	if dtHours > 48.0 {
		dtHours = 48.0
	}
	// Standard 8-hour perpetual funding cycle: positive rate -> LONG pays (-), SHORT receives (+).
	delta := notional * fundingRate * (dtHours / 8.0)
	if pos.Side == "LONG" {
		delta = -delta
	}
	return delta
}

func (r *Repository) ListPositions(ctx context.Context, status, exchange, accountID string, limit int) ([]models.Position, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	conds := []string{}
	args := []any{}
	idx := 1

	if status != "" && status != "ALL" {
		conds = append(conds, fmt.Sprintf("p.status = $%d", idx))
		args = append(args, strings.ToUpper(status))
		idx++
	}
	if exchange != "" && exchange != "all" {
		conds = append(conds, fmt.Sprintf("p.exchange = $%d", idx))
		args = append(args, strings.ToLower(exchange))
		idx++
	}
	if accountID != "" {
		conds = append(conds, fmt.Sprintf("p.account_id = $%d::uuid", idx))
		args = append(args, accountID)
		idx++
	}

	query := `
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
	`
	if len(conds) > 0 {
		query += " WHERE " + strings.Join(conds, " AND ")
	}
	query += fmt.Sprintf(" ORDER BY CASE WHEN p.status = 'OPEN' THEN 0 ELSE 1 END, COALESCE(p.closed_at, p.opened_at) DESC LIMIT $%d", idx)
	args = append(args, limit)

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

func (r *Repository) ListPositionsByHedgeGroup(ctx context.Context, groupID string) ([]models.Position, error) {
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
		WHERE p.hedge_group_id = $1::uuid
		ORDER BY p.opened_at ASC
	`, groupID)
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

func (r *Repository) GetPosition(ctx context.Context, id string) (*models.Position, error) {
	var p models.Position
	err := r.Pool.QueryRow(ctx, `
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
		WHERE p.id = $1::uuid
	`, id).Scan(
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
	)
	if err != nil {
		return nil, err
	}
	enrichPositionEconomics(&p)
	return &p, nil
}

func (r *Repository) CreatePositionAndTrade(ctx context.Context, pos models.Position, tr models.Trade) (*models.Position, *models.Trade, error) {
	tx, err := r.Pool.Begin(ctx)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback(ctx)

	openFee := pos.OpenFee
	if openFee <= 0 {
		openFee = pos.FeesPaid
	}
	if openFee <= 0 {
		openFee = tr.Fee
	}
	pos.OpenFee = openFee
	pos.FeesPaid = openFee

	err = tx.QueryRow(ctx, `
		INSERT INTO positions (
			account_id, strategy_id, ai_decision_id, hedge_group_id, hedge_leg_role,
			exchange, symbol, market_type, side,
			leverage, quantity, entry_price, mark_price, liquidation_price, margin_used, notional_usd,
			open_fee, close_fee, funding_fee, fees_paid, last_funding_at,
			highest_price, lowest_price, stop_loss, take_profit, trailing_stop_pct, status, opened_at
		) VALUES (
			$1::uuid, $2::uuid, $3::uuid, $20::uuid, $21,
			$4, $5, $6, $7,
			$8, $9, $10, $11, $12, $13, $14,
			$15, 0, 0, $15, COALESCE($19, NOW()),
			$10, $10, $16, $17, $18, 'OPEN', COALESCE($19, NOW())
		) RETURNING id::text, opened_at, updated_at
	`, pos.AccountID, pos.StrategyID, pos.AIDecisionID, pos.Exchange, pos.Symbol, pos.MarketType, pos.Side,
		pos.Leverage, pos.Quantity, pos.EntryPrice, pos.MarkPrice, pos.LiquidationPrice, pos.MarginUsed, pos.NotionalUSD,
		openFee, pos.StopLoss, pos.TakeProfit, pos.TrailingStopPct, nilIfZeroTime(pos.OpenedAt),
		pos.HedgeGroupID, pos.HedgeLegRole).Scan(&pos.ID, &pos.OpenedAt, &pos.UpdatedAt)
	if err != nil {
		return nil, nil, err
	}
	pos.Status = "OPEN"

	tr.PositionID = &pos.ID
	err = tx.QueryRow(ctx, `
		INSERT INTO trades (
			account_id, position_id, strategy_id, ai_decision_id, exchange, exchange_order_id,
			symbol, market_type, side, position_action, order_type, quantity, price, notional_usd,
			fee, fee_asset, slippage_bps, realized_pnl, mode, notes, executed_at
		) VALUES (
			$1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6,
			$7, $8, $9, $10, $11, $12, $13, $14,
			$15, $16, $17, $18, $19, $20, COALESCE($21, NOW())
		) RETURNING id::text, executed_at
	`, tr.AccountID, tr.PositionID, tr.StrategyID, tr.AIDecisionID, tr.Exchange, tr.ExchangeOrderID,
		tr.Symbol, tr.MarketType, tr.Side, tr.PositionAction, tr.OrderType, tr.Quantity, tr.Price, tr.NotionalUSD,
		tr.Fee, tr.FeeAsset, tr.SlippageBps, tr.RealizedPnL, tr.Mode, tr.Notes, nilIfZeroTime(tr.ExecutedAt)).Scan(&tr.ID, &tr.ExecutedAt)
	if err != nil {
		return nil, nil, err
	}

	_, err = tx.Exec(ctx, `
		UPDATE trading_accounts
		SET balance_usd = balance_usd - $2, updated_at = NOW()
		WHERE id = $1::uuid
	`, pos.AccountID, tr.Fee)
	if err != nil {
		return nil, nil, err
	}

	if pos.AIDecisionID != nil && *pos.AIDecisionID != "" {
		_, _ = tx.Exec(ctx, `
			UPDATE ai_decisions SET executed = TRUE, order_id = $2::uuid, position_id = $3::uuid WHERE id = $1::uuid
		`, *pos.AIDecisionID, tr.ID, pos.ID)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, nil, err
	}
	_ = r.RecalculateAccountMargins(ctx, pos.AccountID)
	fullPos, _ := r.GetPosition(ctx, pos.ID)
	if fullPos != nil {
		pos = *fullPos
	}
	return &pos, &tr, nil
}

func (r *Repository) UpdatePositionMarkPrice(ctx context.Context, pos models.Position, markPrice float64) (*models.Position, error) {
	return r.UpdatePositionMarkPriceWithFunding(ctx, pos, markPrice, 0)
}

func (r *Repository) UpdatePositionMarkPriceWithFunding(ctx context.Context, pos models.Position, markPrice, fundingRate float64) (*models.Position, error) {
	if markPrice <= 0 {
		return &pos, nil
	}
	highest := math.Max(pos.HighestPrice, markPrice)
	if highest == 0 {
		highest = markPrice
	}
	lowest := pos.LowestPrice
	if lowest == 0 || markPrice < lowest {
		lowest = markPrice
	}

	var pnl, mfePct, maePct float64
	if pos.Side == "LONG" {
		pnl = (markPrice - pos.EntryPrice) * pos.Quantity
		mfePct = ((highest - pos.EntryPrice) / pos.EntryPrice) * 100.0 * pos.Leverage
		maePct = ((pos.EntryPrice - lowest) / pos.EntryPrice) * 100.0 * pos.Leverage
	} else {
		pnl = (pos.EntryPrice - markPrice) * pos.Quantity
		mfePct = ((pos.EntryPrice - lowest) / pos.EntryPrice) * 100.0 * pos.Leverage
		maePct = ((highest - pos.EntryPrice) / pos.EntryPrice) * 100.0 * pos.Leverage
	}
	if mfePct < 0 {
		mfePct = 0
	}
	if maePct < 0 {
		maePct = 0
	}
	pnlPct := 0.0
	if pos.MarginUsed > 0 {
		pnlPct = (pnl / pos.MarginUsed) * 100.0
	}

	newSL := pos.StopLoss
	if pos.TrailingStopPct > 0 && pos.EntryPrice > 0 {
		// Only activate trailing stop ratcheting after the position has achieved meaningful favorable excursion
		// (>= 0.5x TrailingStopPct in profit), preventing a 1.5% trail from crushing a wider initial SL at 0% profit on tick #1!
		activationMove := (pos.TrailingStopPct * 0.5) / 100.0
		if pos.Side == "LONG" && highest >= pos.EntryPrice*(1.0+activationMove) {
			trailCandidate := highest * (1.0 - pos.TrailingStopPct/100.0)
			if trailCandidate > newSL {
				newSL = math.Round(trailCandidate*10000) / 10000
			}
		} else if pos.Side == "SHORT" && lowest > 0 && lowest <= pos.EntryPrice*(1.0-activationMove) {
			trailCandidate := lowest * (1.0 + pos.TrailingStopPct/100.0)
			if newSL == 0 || trailCandidate < newSL {
				newSL = math.Round(trailCandidate*10000) / 10000
			}
		}
	}

	now := time.Now()
	curNotional := markPrice * pos.Quantity
	fundingDelta := computeFundingDelta(pos, curNotional, fundingRate, now)

	_, err := r.Pool.Exec(ctx, `
		UPDATE positions
		SET mark_price = $2,
		    notional_usd = $3,
		    unrealized_pnl = $4,
		    unrealized_pnl_pct = $5,
		    funding_fee = funding_fee + $11,
		    last_funding_at = CASE WHEN $11 <> 0 THEN $12 ELSE COALESCE(last_funding_at, opened_at) END,
		    highest_price = $6,
		    lowest_price = $7,
		    mfe_pct = GREATEST(mfe_pct, $8),
		    mae_pct = GREATEST(mae_pct, $9),
		    stop_loss = $10,
		    updated_at = NOW()
		WHERE id = $1::uuid AND status = 'OPEN'
	`, pos.ID, markPrice, curNotional, math.Round(pnl*100)/100, math.Round(pnlPct*100)/100,
		highest, lowest, math.Round(mfePct*100)/100, math.Round(maePct*100)/100, newSL,
		fundingDelta, now)
	if err != nil {
		return nil, err
	}

	if fundingDelta != 0 {
		_, _ = r.Pool.Exec(ctx, `
			UPDATE trading_accounts
			SET balance_usd = balance_usd + $2, updated_at = NOW()
			WHERE id = $1::uuid
		`, pos.AccountID, fundingDelta)
		pos.FundingFee += fundingDelta
		pos.LastFundingAt = &now
	}

	pos.MarkPrice = markPrice
	pos.NotionalUSD = curNotional
	pos.UnrealizedPnL = math.Round(pnl*100) / 100
	pos.UnrealizedPnLPct = math.Round(pnlPct*100) / 100
	pos.StopLoss = newSL
	enrichPositionEconomics(&pos)
	return &pos, nil
}

func (r *Repository) UpdatePositionProtection(ctx context.Context, posID string, stopLoss, takeProfit, trailingStopPct float64) (*models.Position, error) {
	_, err := r.Pool.Exec(ctx, `
		UPDATE positions
		SET stop_loss = $2, take_profit = $3, trailing_stop_pct = $4, updated_at = NOW()
		WHERE id = $1::uuid AND status = 'OPEN'
	`, posID, stopLoss, takeProfit, trailingStopPct)
	if err != nil {
		return nil, err
	}
	return r.GetPosition(ctx, posID)
}

func (r *Repository) ClosePosition(ctx context.Context, posID string, exitPrice, closeFee float64, reason, exchangeOrderID, mode string) (*models.Position, *models.Trade, error) {
	return r.ClosePositionWithFunding(ctx, posID, exitPrice, closeFee, 0, reason, exchangeOrderID, mode)
}

func (r *Repository) ClosePositionWithFunding(ctx context.Context, posID string, exitPrice, closeFee, fundingRate float64, reason, exchangeOrderID, mode string) (*models.Position, *models.Trade, error) {
	pos, err := r.GetPosition(ctx, posID)
	if err != nil {
		return nil, nil, err
	}
	if pos.Status != "OPEN" {
		return pos, nil, errors.New("position already closed")
	}

	var grossPnL float64
	tradeSide := "SELL"
	posAction := "CLOSE_LONG"
	if pos.Side == "LONG" {
		grossPnL = (exitPrice - pos.EntryPrice) * pos.Quantity
	} else {
		grossPnL = (pos.EntryPrice - exitPrice) * pos.Quantity
		tradeSide = "BUY"
		posAction = "CLOSE_SHORT"
	}

	now := time.Now()
	openFee := pos.OpenFee
	if openFee == 0 && pos.FeesPaid > 0 {
		openFee = pos.FeesPaid
	}
	finalFundingDelta := computeFundingDelta(*pos, exitPrice*pos.Quantity, fundingRate, now)
	totalFunding := pos.FundingFee + finalFundingDelta

	// True position net realized PnL includes open fee, close fee, and cumulative funding cashflow.
	netRealized := math.Round((grossPnL-openFee-closeFee+totalFunding)*100) / 100
	// Open fee and previously accrued funding were already reflected in balance_usd,
	// so cash delta at close applies grossPnL - closeFee + finalFundingDelta.
	cashDeltaAtClose := math.Round((grossPnL-closeFee+finalFundingDelta)*100) / 100
	realizedPct := 0.0
	if pos.MarginUsed > 0 {
		realizedPct = math.Round((netRealized/pos.MarginUsed)*10000) / 100
	}

	feesPaid := math.Round((openFee+closeFee)*10000) / 10000

	tx, err := r.Pool.Begin(ctx)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `
		UPDATE positions
		SET status = 'CLOSED',
		    mark_price = $2,
		    exit_price = $2,
		    unrealized_pnl = 0,
		    unrealized_pnl_pct = 0,
		    realized_pnl = $3,
		    realized_pnl_pct = $4,
		    open_fee = $8,
		    close_fee = $5,
		    fees_paid = $10,
		    funding_fee = $9,
		    last_funding_at = $7,
		    close_reason = $6,
		    closed_at = $7,
		    updated_at = $7
		WHERE id = $1::uuid
	`, pos.ID, exitPrice, netRealized, realizedPct, closeFee, reason, now, openFee, totalFunding, feesPaid)
	if err != nil {
		return nil, nil, err
	}

	closeOrderType := "MARKET"
	closeSlippageBps := 1.5
	if strings.Contains(strings.ToLower(mode), "maker") {
		closeOrderType = "LIMIT_MAKER"
		closeSlippageBps = 0.0
	}

	tr := models.Trade{
		AccountID:       pos.AccountID,
		PositionID:      &pos.ID,
		StrategyID:      pos.StrategyID,
		AIDecisionID:    pos.AIDecisionID,
		Exchange:        pos.Exchange,
		ExchangeOrderID: exchangeOrderID,
		Symbol:          pos.Symbol,
		MarketType:      pos.MarketType,
		Side:            tradeSide,
		PositionAction:  posAction,
		OrderType:       closeOrderType,
		Quantity:        pos.Quantity,
		Price:           exitPrice,
		NotionalUSD:     math.Round(exitPrice*pos.Quantity*100) / 100,
		Fee:             closeFee,
		FeeAsset:        "USDT",
		SlippageBps:     closeSlippageBps,
		RealizedPnL:     netRealized,
		Mode:            mode,
		Notes:           reason,
	}
	err = tx.QueryRow(ctx, `
		INSERT INTO trades (
			account_id, position_id, strategy_id, ai_decision_id, exchange, exchange_order_id,
			symbol, market_type, side, position_action, order_type, quantity, price, notional_usd,
			fee, fee_asset, slippage_bps, realized_pnl, mode, notes
		) VALUES (
			$1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6,
			$7, $8, $9, $10, $11, $12, $13, $14,
			$15, $16, $17, $18, $19, $20
		) RETURNING id::text, executed_at
	`, tr.AccountID, tr.PositionID, tr.StrategyID, tr.AIDecisionID, tr.Exchange, tr.ExchangeOrderID,
		tr.Symbol, tr.MarketType, tr.Side, tr.PositionAction, tr.OrderType, tr.Quantity, tr.Price, tr.NotionalUSD,
		tr.Fee, tr.FeeAsset, tr.SlippageBps, tr.RealizedPnL, tr.Mode, tr.Notes).Scan(&tr.ID, &tr.ExecutedAt)
	if err != nil {
		return nil, nil, err
	}

	_, err = tx.Exec(ctx, `
		UPDATE trading_accounts
		SET balance_usd = balance_usd + $2,
		    realized_pnl = realized_pnl + $3,
		    updated_at = NOW()
		WHERE id = $1::uuid
	`, pos.AccountID, cashDeltaAtClose, netRealized)
	if err != nil {
		return nil, nil, err
	}

	if pos.StrategyID != nil && *pos.StrategyID != "" {
		winInc := 0
		if netRealized > 0 {
			winInc = 1
		}
		_, _ = tx.Exec(ctx, `
			UPDATE strategies
			SET total_trades = total_trades + 1,
			    winning_trades = winning_trades + $2,
			    total_pnl = total_pnl + $3,
			    win_rate = ROUND(((winning_trades + $2)::numeric / GREATEST(1, total_trades + 1)::numeric) * 100, 2),
			    updated_at = NOW()
			WHERE id = $1::uuid
		`, *pos.StrategyID, winInc, netRealized)
	}

	if pos.AIDecisionID != nil && *pos.AIDecisionID != "" {
		_, _ = tx.Exec(ctx, `
			UPDATE ai_decisions SET realized_pnl = $2 WHERE id = $1::uuid
		`, *pos.AIDecisionID, netRealized)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, nil, err
	}

	_ = r.RecalculateAccountMargins(ctx, pos.AccountID)
	_ = r.RecordConsecutiveLossResult(ctx, pos.AccountID, netRealized >= 0)

	updatedPos, _ := r.GetPosition(ctx, pos.ID)
	return updatedPos, &tr, nil
}

func (r *Repository) ListTrades(ctx context.Context, exchange, accountID, symbol string, limit int) ([]models.Trade, error) {
	if limit <= 0 || limit > 500 {
		limit = 150
	}
	items, _, err := r.ListTradesPaged(ctx, exchange, accountID, symbol, 1, limit)
	return items, err
}

func (r *Repository) ListTradesPaged(ctx context.Context, exchange, accountID, symbol string, page, pageSize int) ([]models.Trade, int, error) {
	if page < 1 {
		page = 1
	}
	if pageSize <= 0 {
		pageSize = 20
	}
	if pageSize > 500 {
		pageSize = 500
	}
	offset := (page - 1) * pageSize

	conds := []string{}
	args := []any{}
	idx := 1

	if exchange != "" && exchange != "all" {
		conds = append(conds, fmt.Sprintf("t.exchange = $%d", idx))
		args = append(args, strings.ToLower(exchange))
		idx++
	}
	if accountID != "" {
		conds = append(conds, fmt.Sprintf("t.account_id = $%d::uuid", idx))
		args = append(args, accountID)
		idx++
	}
	if symbol != "" {
		conds = append(conds, fmt.Sprintf("t.symbol ILIKE $%d", idx))
		args = append(args, "%"+symbol+"%")
		idx++
	}

	whereClause := ""
	if len(conds) > 0 {
		whereClause = " WHERE " + strings.Join(conds, " AND ")
	}

	var total int
	countQuery := "SELECT COUNT(*) FROM trades t" + whereClause
	if err := r.Pool.QueryRow(ctx, countQuery, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	query := `
		SELECT t.id::text, t.account_id::text, a.name,
		       t.position_id::text, t.strategy_id::text, COALESCE(s.name, 'Manual / Direct'),
		       t.ai_decision_id::text, t.exchange, t.exchange_order_id, t.symbol, t.market_type,
		       t.side, t.position_action, t.order_type, t.quantity, t.price, t.notional_usd,
		       t.fee, t.fee_asset, t.slippage_bps, t.realized_pnl, t.mode, t.notes, t.executed_at
		FROM trades t
		JOIN trading_accounts a ON a.id = t.account_id
		LEFT JOIN strategies s ON s.id = t.strategy_id
	` + whereClause + fmt.Sprintf(" ORDER BY t.executed_at DESC LIMIT $%d OFFSET $%d", idx, idx+1)

	queryArgs := append(append([]any{}, args...), pageSize, offset)
	rows, err := r.Pool.Query(ctx, query, queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := []models.Trade{}
	for rows.Next() {
		var t models.Trade
		if err := rows.Scan(
			&t.ID, &t.AccountID, &t.AccountName,
			&t.PositionID, &t.StrategyID, &t.StrategyName,
			&t.AIDecisionID, &t.Exchange, &t.ExchangeOrderID, &t.Symbol, &t.MarketType,
			&t.Side, &t.PositionAction, &t.OrderType, &t.Quantity, &t.Price, &t.NotionalUSD,
			&t.Fee, &t.FeeAsset, &t.SlippageBps, &t.RealizedPnL, &t.Mode, &t.Notes, &t.ExecutedAt,
		); err != nil {
			return nil, 0, err
		}
		out = append(out, t)
	}
	return out, total, rows.Err()
}

func nilIfZeroTime(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	return &t
}
