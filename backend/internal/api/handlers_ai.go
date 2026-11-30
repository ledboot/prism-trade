package api

import (
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/prism-trade/backend/internal/models"
)

func (s *Server) handleListStrategies(w http.ResponseWriter, r *http.Request) {
	list, err := s.Repo.ListStrategies(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateStrategy(w http.ResponseWriter, r *http.Request) {
	var in models.Strategy
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Name == "" || in.AccountID == "" {
		writeError(w, http.StatusBadRequest, "策略名称与绑定账户不能为空")
		return
	}
	created, err := s.Repo.CreateStrategy(r.Context(), in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleUpdateStrategy(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var in models.Strategy
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	updated, err := s.Repo.UpdateStrategy(r.Context(), id, in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleTriggerStrategyDecision(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Symbol string `json:"symbol"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)

	dec, err := s.Coordinator.RunStrategyDecisionCycle(r.Context(), id, body.Symbol)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, dec)
}

func (s *Server) handleListStrategyVersions(w http.ResponseWriter, r *http.Request) {
	stratID := r.URL.Query().Get("strategy_id")
	list, err := s.Repo.ListStrategyVersions(r.Context(), stratID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

// ==================== AI PROVIDERS, DECISIONS, REPLAYS & MEMORIES ====================

func (s *Server) handleListAIProviders(w http.ResponseWriter, r *http.Request) {
	list, err := s.Repo.ListAIProviders(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleUpsertAIProvider(w http.ResponseWriter, r *http.Request) {
	var body struct {
		models.AIProvider
		APIKey string `json:"api_key"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Name == "" || body.ModelName == "" {
		writeError(w, http.StatusBadRequest, "请填写 AI 提供商名称与模型名称")
		return
	}
	saved, err := s.Repo.UpsertAIProvider(r.Context(), body.AIProvider, body.APIKey)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, saved)
}

func (s *Server) handleTestAIProvider(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	prov, secret, err := s.Repo.GetAIProviderWithSecret(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusNotFound, "AI 模型配置不存在")
		return
	}
	ok, msg := s.Coordinator.AIClient.TestConnectivity(r.Context(), prov, secret)
	_, _ = s.Repo.Pool.Exec(r.Context(), `UPDATE ai_providers SET last_tested_at = NOW(), status_msg = $2 WHERE id = $1::uuid`, id, msg)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      ok,
		"message": msg,
	})
}

func (s *Server) handleDeleteAIProvider(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.Repo.DeleteAIProvider(r.Context(), id); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleListAIDecisions(w http.ResponseWriter, r *http.Request) {
	stratID := r.URL.Query().Get("strategy_id")
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	list, err := s.Repo.ListAIDecisions(r.Context(), stratID, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleListReplays(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	list, err := s.Repo.ListReplayReports(r.Context(), limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleTriggerReplay(w http.ResponseWriter, r *http.Request) {
	var body struct {
		StrategyID  string   `json:"strategy_id"`
		PositionIDs []string `json:"position_ids"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	rep, err := s.Coordinator.RunReplayCycle(r.Context(), body.StrategyID, body.PositionIDs, "manual")
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if rep == nil {
		writeError(w, http.StatusBadRequest, "当前暂无可回放的仓位记录")
		return
	}
	writeJSON(w, http.StatusOK, rep)
}

func (s *Server) handleListMemories(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	list, err := s.Repo.ListLearningMemories(r.Context(), status, limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateMemory(w http.ResponseWriter, r *http.Request) {
	var in models.LearningMemory
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Title == "" || in.RuleContent == "" {
		writeError(w, http.StatusBadRequest, "规则标题与内容不能为空")
		return
	}
	if in.Category == "" {
		in.Category = "regime_adaptation"
	}
	if in.Exchange == "" {
		in.Exchange = "ALL"
	}
	if in.Symbol == "" {
		in.Symbol = "ALL"
	}
	if in.MarketRegime == "" {
		in.MarketRegime = "ALL"
	}
	if in.StrategyType == "" {
		in.StrategyType = "ALL"
	}
	if in.ConfidenceScore <= 0 {
		in.ConfidenceScore = 0.85
	}
	if in.EffectivenessScore <= 0 {
		in.EffectivenessScore = 0.70
	}
	created, err := s.Repo.CreateLearningMemory(r.Context(), in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleUpdateMemory(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Status string `json:"status"`
		Pinned *bool  `json:"pinned"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.Repo.UpdateLearningMemoryStatus(r.Context(), id, body.Status, body.Pinned); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"updated": id})
}
