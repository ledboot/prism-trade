package api

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/prism-trade/backend/internal/macro"
	"github.com/prism-trade/backend/internal/models"
)

func (s *Server) handleHFTOverview(w http.ResponseWriter, r *http.Request) {
	hftEng := s.Coordinator.HFTEngine
	macroSvc := s.Coordinator.MacroSvc

	ll, eq, lastScan := hftEng.GetLatestSignals()
	fundingOpps := hftEng.GetLatestFundingArb()
	if len(ll) == 0 || len(eq) == 0 || len(fundingOpps) == 0 {
		openPos, _ := s.Repo.ListPositions(r.Context(), "OPEN", "", "", 300)
		if len(ll) == 0 {
			ll = hftEng.EvaluateCryptoLeadLag(s.Coordinator.ExchangeMgr, openPos)
		}
		if len(eq) == 0 && macroSvc != nil {
			eq = hftEng.EvaluateCEXEquityRTH(s.Coordinator.ExchangeMgr, macroSvc, openPos, hftEng.GetConfig().AllowOffHoursEquitySim)
		}
		if len(fundingOpps) == 0 {
			fundingOpps = hftEng.EvaluateFundingRateArb(s.Coordinator.ExchangeMgr, openPos)
		}
		lastScan = time.Now()
	}

	recentExecs, _ := s.Repo.ListHFTSignals(r.Context(), "all", false, 40)
	hedgePairs, _ := s.Coordinator.BuildFundingHedgePairs(r.Context())
	var eqQuotes []models.USEquityQuote
	if macroSvc != nil {
		eqQuotes = macroSvc.GetAllEquityQuotes()
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"config":                    hftEng.GetConfig(),
		"session_state":             macro.DetermineUSMarketSession(time.Now()),
		"lead_lag_signals":          ll,
		"equity_rth_signals":        eq,
		"funding_arb_opportunities": fundingOpps,
		"funding_hedge_pairs":       hedgePairs,
		"crypto_order_books":        s.Coordinator.ExchangeMgr.GetAllOrderBooks("crypto"),
		"equity_order_books":        s.Coordinator.ExchangeMgr.GetAllOrderBooks("us_equity"),
		"us_equity_quotes":          eqQuotes,
		"recent_executions":         recentExecs,
		"last_scan_at":              lastScan,
	})
}

func (s *Server) handleUpdateHFTConfig(w http.ResponseWriter, r *http.Request) {
	var in models.HFTConfig
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "高频引擎参数格式错误: "+err.Error())
		return
	}
	updated := s.Coordinator.HFTEngine.UpdateConfig(in)
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleTriggerHFTScan(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Mode             string `json:"mode"`
		Execute          *bool  `json:"execute"`
		AllowOffHoursSim *bool  `json:"allow_offhours_sim"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if body.Mode == "" {
		body.Mode = "all"
	}
	doExec := true
	if body.Execute != nil {
		doExec = *body.Execute
	}
	allowOff := s.Coordinator.HFTEngine.GetConfig().AllowOffHoursEquitySim
	if body.AllowOffHoursSim != nil {
		allowOff = *body.AllowOffHoursSim
	}

	res, err := s.Coordinator.RunHFTScanAndExecute(r.Context(), body.Mode, doExec, allowOff)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleExecuteFundingArbSymbol(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Symbol string `json:"symbol"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Symbol == "" {
		writeError(w, http.StatusBadRequest, "请指定需要执行跨所双腿套利的交易对")
		return
	}
	pair, err := s.Coordinator.ExecuteSingleFundingArbSymbol(r.Context(), body.Symbol)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"pair": pair,
	})
}

func (s *Server) handleCloseFundingHedgePair(w http.ResponseWriter, r *http.Request) {
	groupID := r.PathValue("groupId")
	var body struct {
		Reason string `json:"reason"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	pair, err := s.Coordinator.CloseFundingHedgePair(r.Context(), groupID, body.Reason)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"pair": pair,
	})
}

func (s *Server) handleMacroOverview(w http.ResponseWriter, r *http.Request) {
	macroSvc := s.Coordinator.MacroSvc
	if macroSvc == nil {
		writeError(w, http.StatusServiceUnavailable, "宏观与财报数据服务未初始化")
		return
	}

	decisions, _ := s.Repo.ListAIDecisions(r.Context(), "", 40)
	writeJSON(w, http.StatusOK, map[string]any{
		"macro_summary":         macroSvc.GetMacroSummary(),
		"earnings":              macroSvc.GetEarningsEvents(),
		"us_equity_quotes":      macroSvc.GetAllEquityQuotes(),
		"session_state":         macro.DetermineUSMarketSession(time.Now()),
		"recent_ai_decisions":   decisions,
		"auto_execute_macro_ai": s.Coordinator.HFTEngine.GetConfig().AutoExecuteMacroAI,
	})
}

func (s *Server) handleMacroRefresh(w http.ResponseWriter, r *http.Request) {
	macroSvc := s.Coordinator.MacroSvc
	if macroSvc == nil {
		writeError(w, http.StatusServiceUnavailable, "宏观与财报数据服务未初始化")
		return
	}
	macroSvc.RefreshAll(r.Context())
	s.Coordinator.ExchangeMgr.RefreshOrderBooks(r.Context())

	sum := macroSvc.GetMacroSummary()
	earns := macroSvc.GetEarningsEvents()
	_ = s.Repo.SaveMacroSnapshot(r.Context(), sum)
	_ = s.Repo.UpsertEarningsEvents(r.Context(), earns)

	writeJSON(w, http.StatusOK, map[string]any{
		"macro_summary":    sum,
		"earnings":         earns,
		"us_equity_quotes": macroSvc.GetAllEquityQuotes(),
		"session_state":    macro.DetermineUSMarketSession(time.Now()),
		"refreshed_at":     time.Now(),
	})
}

func (s *Server) handleMacroAIExecute(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Symbols      []string `json:"symbols"`
		AutoExecute  *bool    `json:"auto_execute"`
		RefreshFirst *bool    `json:"refresh_first"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	autoExec := true
	if body.AutoExecute != nil {
		autoExec = *body.AutoExecute
	}
	refreshFirst := false
	if body.RefreshFirst != nil {
		refreshFirst = *body.RefreshFirst
	}

	res, err := s.Coordinator.RunMacroEarningsAIOpportunityScan(r.Context(), body.Symbols, autoExec, refreshFirst)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}
