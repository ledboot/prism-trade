package api

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"golang.org/x/crypto/bcrypt"

	"github.com/prism-trade/backend/internal/db"
	"github.com/prism-trade/backend/internal/engine"
	"github.com/prism-trade/backend/internal/indicators"
	"github.com/prism-trade/backend/internal/models"
)

type Server struct {
	Repo        *db.Repository
	Coordinator *engine.Coordinator
	Auth        *AuthManager
	WSHub       *WSHub
}

func NewServer(repo *db.Repository, coord *engine.Coordinator, auth *AuthManager, hub *WSHub) *Server {
	return &Server{
		Repo:        repo,
		Coordinator: coord,
		Auth:        auth,
		WSHub:       hub,
	}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()

	// Public & Health endpoints
	mux.HandleFunc("GET /api/v1/health", s.handleHealth)
	mux.HandleFunc("POST /api/v1/auth/login", s.handleLogin)
	mux.HandleFunc("POST /api/v1/auth/logout", s.handleLogout)
	mux.HandleFunc("GET /api/v1/ws", s.Auth.Middleware(s.WSHub.ServeWS))

	// Auth & System Users
	mux.HandleFunc("GET /api/v1/auth/me", s.Auth.Middleware(s.handleMe))
	mux.HandleFunc("GET /api/v1/users", s.Auth.Middleware(s.handleListUsers))
	mux.HandleFunc("POST /api/v1/users", s.Auth.Middleware(s.handleCreateUser))

	// Overview, Market & PnL Analytics
	mux.HandleFunc("GET /api/v1/overview", s.Auth.Middleware(s.handleOverview))
	mux.HandleFunc("GET /api/v1/pnl", s.Auth.Middleware(s.handlePnL))
	mux.HandleFunc("GET /api/v1/market/tickers", s.Auth.Middleware(s.handleMarketTickers))
	mux.HandleFunc("GET /api/v1/market/klines", s.Auth.Middleware(s.handleMarketKlines))

	// Trading Accounts
	mux.HandleFunc("GET /api/v1/accounts", s.Auth.Middleware(s.handleListAccounts))
	mux.HandleFunc("POST /api/v1/accounts", s.Auth.Middleware(s.handleCreateAccount))
	mux.HandleFunc("PUT /api/v1/accounts/{id}", s.Auth.Middleware(s.handleUpdateAccount))
	mux.HandleFunc("DELETE /api/v1/accounts/{id}", s.Auth.Middleware(s.handleDeleteAccount))

	// Exchange API Keys Vault
	mux.HandleFunc("GET /api/v1/api-keys", s.Auth.Middleware(s.handleListAPIKeys))
	mux.HandleFunc("POST /api/v1/api-keys", s.Auth.Middleware(s.handleCreateAPIKey))
	mux.HandleFunc("POST /api/v1/api-keys/{id}/verify", s.Auth.Middleware(s.handleVerifyAPIKey))
	mux.HandleFunc("DELETE /api/v1/api-keys/{id}", s.Auth.Middleware(s.handleDeleteAPIKey))

	// Positions, Orders & Trade History
	mux.HandleFunc("GET /api/v1/positions", s.Auth.Middleware(s.handleListPositions))
	mux.HandleFunc("POST /api/v1/orders", s.Auth.Middleware(s.handleSubmitOrder))
	mux.HandleFunc("PUT /api/v1/positions/{id}/protection", s.Auth.Middleware(s.handleUpdatePositionProtection))
	mux.HandleFunc("POST /api/v1/positions/{id}/close", s.Auth.Middleware(s.handleClosePosition))
	mux.HandleFunc("GET /api/v1/trades", s.Auth.Middleware(s.handleListTrades))

	// Account Risk Management & Kill Switch
	mux.HandleFunc("GET /api/v1/risk/configs", s.Auth.Middleware(s.handleListRiskConfigs))
	mux.HandleFunc("PUT /api/v1/risk/configs/{accountId}", s.Auth.Middleware(s.handleUpdateRiskConfig))
	mux.HandleFunc("POST /api/v1/risk/kill-switch", s.Auth.Middleware(s.handleKillSwitch))
	mux.HandleFunc("POST /api/v1/risk/resume/{accountId}", s.Auth.Middleware(s.handleResumeAccount))
	mux.HandleFunc("GET /api/v1/risk/events", s.Auth.Middleware(s.handleListRiskEvents))
	mux.HandleFunc("POST /api/v1/risk/events/{id}/resolve", s.Auth.Middleware(s.handleResolveRiskEvent))

	// Strategies, AI Providers, AI Decisions, Replay & Self-Learning
	mux.HandleFunc("GET /api/v1/strategies", s.Auth.Middleware(s.handleListStrategies))
	mux.HandleFunc("POST /api/v1/strategies", s.Auth.Middleware(s.handleCreateStrategy))
	mux.HandleFunc("PUT /api/v1/strategies/{id}", s.Auth.Middleware(s.handleUpdateStrategy))
	mux.HandleFunc("POST /api/v1/strategies/{id}/decide", s.Auth.Middleware(s.handleTriggerStrategyDecision))
	mux.HandleFunc("GET /api/v1/strategies/versions", s.Auth.Middleware(s.handleListStrategyVersions))

	mux.HandleFunc("GET /api/v1/ai/providers", s.Auth.Middleware(s.handleListAIProviders))
	mux.HandleFunc("POST /api/v1/ai/providers", s.Auth.Middleware(s.handleUpsertAIProvider))
	mux.HandleFunc("POST /api/v1/ai/providers/{id}/test", s.Auth.Middleware(s.handleTestAIProvider))
	mux.HandleFunc("DELETE /api/v1/ai/providers/{id}", s.Auth.Middleware(s.handleDeleteAIProvider))

	mux.HandleFunc("GET /api/v1/ai/decisions", s.Auth.Middleware(s.handleListAIDecisions))
	mux.HandleFunc("GET /api/v1/ai/replays", s.Auth.Middleware(s.handleListReplays))
	mux.HandleFunc("POST /api/v1/ai/replays/trigger", s.Auth.Middleware(s.handleTriggerReplay))
	mux.HandleFunc("GET /api/v1/ai/memories", s.Auth.Middleware(s.handleListMemories))
	mux.HandleFunc("POST /api/v1/ai/memories", s.Auth.Middleware(s.handleCreateMemory))
	mux.HandleFunc("PUT /api/v1/ai/memories/{id}", s.Auth.Middleware(s.handleUpdateMemory))

	// HFT Microstructure (Crypto Lead-Lag + CEX US Equities RTH + Cross-CEX Funding Arb) & US Macro/Earnings AI
	mux.HandleFunc("GET /api/v1/hft/overview", s.Auth.Middleware(s.handleHFTOverview))
	mux.HandleFunc("POST /api/v1/hft/config", s.Auth.Middleware(s.handleUpdateHFTConfig))
	mux.HandleFunc("POST /api/v1/hft/scan", s.Auth.Middleware(s.handleTriggerHFTScan))
	mux.HandleFunc("POST /api/v1/hft/funding-arb/execute", s.Auth.Middleware(s.handleExecuteFundingArbSymbol))
	mux.HandleFunc("POST /api/v1/hft/funding-pairs/{groupId}/close", s.Auth.Middleware(s.handleCloseFundingHedgePair))
	mux.HandleFunc("GET /api/v1/macro/overview", s.Auth.Middleware(s.handleMacroOverview))
	mux.HandleFunc("POST /api/v1/macro/refresh", s.Auth.Middleware(s.handleMacroRefresh))
	mux.HandleFunc("POST /api/v1/macro/ai-execute", s.Auth.Middleware(s.handleMacroAIExecute))

	// Event-Driven Catalyst Sniper & Free Real-Time Push Feeds (Tree News WS / SEC 8-K / ForexFactory / Yahoo RSS / Webhook)
	mux.HandleFunc("GET /api/v1/events/overview", s.Auth.Middleware(s.handleEventsOverview))
	mux.HandleFunc("POST /api/v1/events/catalysts", s.Auth.Middleware(s.handleCreateCatalyst))
	mux.HandleFunc("DELETE /api/v1/events/catalysts/{id}", s.Auth.Middleware(s.handleDeleteCatalyst))
	mux.HandleFunc("POST /api/v1/events/catalysts/{id}/arm", s.Auth.Middleware(s.handleArmCatalyst))
	mux.HandleFunc("POST /api/v1/events/catalysts/{id}/trigger", s.Auth.Middleware(s.handleTriggerCatalyst))
	mux.HandleFunc("POST /api/v1/events/sync-calendar", s.Auth.Middleware(s.handleSyncEventCalendars))
	mux.HandleFunc("POST /api/v1/events/webhook", s.handleInboundEventWebhook)

	return withCORS(mux)
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin == "" {
			origin = "*"
		}
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Credentials", "true")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ==================== CORE HANDLERS ====================

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	dbOK := true
	if s.Repo != nil && s.Repo.Pool != nil {
		if err := s.Repo.Pool.Ping(r.Context()); err != nil {
			dbOK = false
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":              "ok",
		"service":             "prism-trade-backend",
		"database_connected":  dbOK,
		"supported_exchanges": models.SupportedExchanges,
		"timestamp":           time.Now(),
	})
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	user, err := s.Repo.GetUserByUsername(r.Context(), strings.TrimSpace(body.Username))
	if err != nil {
		writeError(w, http.StatusUnauthorized, "用户名或密码错误")
		return
	}
	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(body.Password)); err != nil {
		writeError(w, http.StatusUnauthorized, "用户名或密码错误")
		return
	}
	tok, err := s.Auth.IssueToken(user.ID, user.Username, user.Role)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "签发令牌失败")
		return
	}
	_ = s.Repo.UpdateUserLastLogin(r.Context(), user.ID)

	http.SetCookie(w, &http.Cookie{
		Name:     "prism_token",
		Value:    tok,
		Path:     "/",
		HttpOnly: false,
		MaxAge:   72 * 3600,
		SameSite: http.SameSiteLaxMode,
	})
	writeJSON(w, http.StatusOK, map[string]any{
		"token": tok,
		"user":  user,
	})
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:   "prism_token",
		Value:  "",
		Path:   "/",
		MaxAge: -1,
	})
	writeJSON(w, http.StatusOK, map[string]string{"status": "logged_out"})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	uid, _ := r.Context().Value(userIDKey).(string)
	user, err := s.Repo.GetUserByID(r.Context(), uid)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "用户不存在")
		return
	}
	writeJSON(w, http.StatusOK, user)
}

func (s *Server) handleListUsers(w http.ResponseWriter, r *http.Request) {
	users, err := s.Repo.ListUsers(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, users)
}

func (s *Server) handleCreateUser(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Username string `json:"username"`
		Email    string `json:"email"`
		Password string `json:"password"`
		Role     string `json:"role"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Username == "" || body.Password == "" {
		writeError(w, http.StatusBadRequest, "用户名与密码不能为空")
		return
	}
	if body.Email == "" {
		body.Email = body.Username + "@prismtrade.io"
	}
	if body.Role == "" {
		body.Role = "operator"
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(body.Password), bcrypt.DefaultCost)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	u, err := s.Repo.CreateUser(r.Context(), body.Username, body.Email, string(hash), body.Role)
	if err != nil {
		writeError(w, http.StatusBadRequest, "创建帐号失败（用户名或邮箱可能已存在）: "+err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, u)
}

func (s *Server) handleOverview(w http.ResponseWriter, r *http.Request) {
	tickers := s.Coordinator.ExchangeMgr.GetAllTickers("")
	summary, err := s.Repo.GetOverviewSummary(r.Context(), tickers)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, summary)
}

func (s *Server) handlePnL(w http.ResponseWriter, r *http.Request) {
	analytics, err := s.Repo.GetPnLAnalytics(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, analytics)
}

func (s *Server) handleMarketTickers(w http.ResponseWriter, r *http.Request) {
	ex := r.URL.Query().Get("exchange")
	writeJSON(w, http.StatusOK, s.Coordinator.ExchangeMgr.GetAllTickers(ex))
}

func (s *Server) handleMarketKlines(w http.ResponseWriter, r *http.Request) {
	ex := r.URL.Query().Get("exchange")
	if ex == "" {
		ex = "binance"
	}
	sym := r.URL.Query().Get("symbol")
	if sym == "" {
		sym = "BTC/USDT"
	}
	klines := s.Coordinator.ExchangeMgr.GetKlines(ex, sym)
	snap := indicators.Compute(klines)
	tk := s.Coordinator.ExchangeMgr.GetTicker(ex, sym)
	writeJSON(w, http.StatusOK, map[string]any{
		"exchange":   ex,
		"symbol":     sym,
		"ticker":     tk,
		"klines":     klines,
		"indicators": snap,
	})
}

func (s *Server) handleListAccounts(w http.ResponseWriter, r *http.Request) {
	ex := r.URL.Query().Get("exchange")
	list, err := s.Repo.ListAccounts(r.Context(), ex)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateAccount(w http.ResponseWriter, r *http.Request) {
	var in models.TradingAccount
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Name == "" || in.Exchange == "" {
		writeError(w, http.StatusBadRequest, "请填写账户名称并选择交易所")
		return
	}
	created, err := s.Repo.CreateAccount(r.Context(), in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleUpdateAccount(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Name       string   `json:"name"`
		Mode       string   `json:"mode"`
		Status     string   `json:"status"`
		Notes      string   `json:"notes"`
		BalanceUSD *float64 `json:"balance_usd"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	updated, err := s.Repo.UpdateAccount(r.Context(), id, body.Name, body.Mode, body.Status, body.Notes, body.BalanceUSD)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleDeleteAccount(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.Repo.DeleteAccount(r.Context(), id); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

// ==================== API KEYS ====================

func (s *Server) handleListAPIKeys(w http.ResponseWriter, r *http.Request) {
	accID := r.URL.Query().Get("account_id")
	keys, err := s.Repo.ListAPIKeys(r.Context(), accID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, keys)
}

func (s *Server) handleCreateAPIKey(w http.ResponseWriter, r *http.Request) {
	var body struct {
		AccountID   string   `json:"account_id"`
		Exchange    string   `json:"exchange"`
		Label       string   `json:"label"`
		APIKey      string   `json:"api_key"`
		SecretKey   string   `json:"secret_key"`
		Passphrase  string   `json:"passphrase"`
		IPWhitelist string   `json:"ip_whitelist"`
		Permissions []string `json:"permissions"`
		IsTestnet   bool     `json:"is_testnet"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.AccountID == "" || body.APIKey == "" || body.SecretKey == "" {
		writeError(w, http.StatusBadRequest, "请选择关联交易账户并填写 API Key 与 Secret Key")
		return
	}
	if body.Exchange == "" {
		if acc, err := s.Repo.GetAccount(r.Context(), body.AccountID); err == nil {
			body.Exchange = acc.Exchange
		}
	}
	if body.Label == "" {
		body.Label = strings.ToUpper(body.Exchange) + " Trading Key"
	}
	created, err := s.Repo.CreateAPIKey(r.Context(), body.AccountID, body.Exchange, body.Label, body.APIKey, body.SecretKey, body.Passphrase, body.IPWhitelist, body.Permissions, body.IsTestnet)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleVerifyAPIKey(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	creds, err := s.Repo.GetDecryptedAPIKey(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusNotFound, "API Key 不存在")
		return
	}
	ad, ok := s.Coordinator.ExchangeMgr.GetAdapter(creds.Exchange)
	if !ok {
		writeError(w, http.StatusBadRequest, "不支持的交易所")
		return
	}
	res, err := ad.VerifyCredentials(r.Context(), *creds)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	status := "verified"
	if !res.Authenticated {
		status = "invalid"
	}
	_ = s.Repo.UpdateAPIKeyVerification(r.Context(), id, status, res.Message)
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleDeleteAPIKey(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.Repo.DeleteAPIKey(r.Context(), id); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

// ==================== POSITIONS, ORDERS & TRADES ====================

func (s *Server) handleListPositions(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	ex := r.URL.Query().Get("exchange")
	accID := r.URL.Query().Get("account_id")
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	list, err := s.Repo.ListPositions(r.Context(), status, ex, accID, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleSubmitOrder(w http.ResponseWriter, r *http.Request) {
	var req models.OrderRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.AccountID == "" {
		writeError(w, http.StatusBadRequest, "请求参数无效，需指定交易账户")
		return
	}
	pos, tr, val, err := s.Coordinator.SubmitOrder(r.Context(), req)
	if err != nil {
		code := http.StatusBadRequest
		if val != nil && !val.Approved {
			code = http.StatusUnprocessableEntity
		}
		writeJSON(w, code, map[string]any{
			"error":      err.Error(),
			"validation": val,
		})
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"position":   pos,
		"trade":      tr,
		"validation": val,
	})
}

func (s *Server) handleUpdatePositionProtection(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		StopLoss        float64 `json:"stop_loss"`
		TakeProfit      float64 `json:"take_profit"`
		TrailingStopPct float64 `json:"trailing_stop_pct"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	pos, err := s.Repo.UpdatePositionProtection(r.Context(), id, body.StopLoss, body.TakeProfit, body.TrailingStopPct)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, pos)
}

func (s *Server) handleClosePosition(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Reason string `json:"reason"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	pos, tr, err := s.Coordinator.ClosePositionByID(r.Context(), id, body.Reason)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"position": pos,
		"trade":    tr,
	})
}

func (s *Server) handleListTrades(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	ex := q.Get("exchange")
	accID := q.Get("account_id")
	sym := q.Get("symbol")

	if q.Has("page") || q.Has("page_size") {
		page, _ := strconv.Atoi(q.Get("page"))
		if page < 1 {
			page = 1
		}
		pageSize, _ := strconv.Atoi(q.Get("page_size"))
		if pageSize <= 0 {
			pageSize = 20
		}
		if pageSize > 200 {
			pageSize = 200
		}
		items, total, err := s.Repo.ListTradesPaged(r.Context(), ex, accID, sym, page, pageSize)
		if err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		totalPages := 1
		if total > 0 {
			totalPages = (total + pageSize - 1) / pageSize
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"items":       items,
			"total":       total,
			"page":        page,
			"page_size":   pageSize,
			"total_pages": totalPages,
		})
		return
	}

	limit, _ := strconv.Atoi(q.Get("limit"))
	list, err := s.Repo.ListTrades(r.Context(), ex, accID, sym, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

// ==================== RISK HANDLERS ====================

func (s *Server) handleListRiskConfigs(w http.ResponseWriter, r *http.Request) {
	list, err := s.Repo.ListRiskConfigs(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleUpdateRiskConfig(w http.ResponseWriter, r *http.Request) {
	accountID := r.PathValue("accountId")
	var in models.AccountRiskConfig
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	in.AccountID = accountID
	updated, err := s.Repo.UpdateRiskConfig(r.Context(), in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleKillSwitch(w http.ResponseWriter, r *http.Request) {
	var body struct {
		AccountID string `json:"account_id"`
		Reason    string `json:"reason"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	closedCnt, err := s.Coordinator.EmergencyKillSwitch(r.Context(), body.AccountID, body.Reason)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":           "halted",
		"closed_positions": closedCnt,
	})
}

func (s *Server) handleResumeAccount(w http.ResponseWriter, r *http.Request) {
	accountID := r.PathValue("accountId")
	if err := s.Repo.SetAccountHalted(r.Context(), accountID, false, ""); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "active"})
}

func (s *Server) handleListRiskEvents(w http.ResponseWriter, r *http.Request) {
	accID := r.URL.Query().Get("account_id")
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	list, err := s.Repo.ListRiskEvents(r.Context(), accID, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleResolveRiskEvent(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.Repo.ResolveRiskEvent(r.Context(), id); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"resolved": id})
}
