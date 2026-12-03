package api

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/prism-trade/backend/internal/engine"
	"github.com/prism-trade/backend/internal/models"
)

func (s *Server) handleEventsOverview(w http.ResponseWriter, r *http.Request) {
	catalysts, err := s.Repo.ListScheduledCatalysts(r.Context(), 80)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	liveNews, _ := s.Repo.ListLiveNewsEvents(r.Context(), 40)

	var feedStatuses []models.FeedStatus
	burstActive := false
	if s.Coordinator.EventFeeds != nil {
		feedStatuses = s.Coordinator.EventFeeds.GetStatuses()
		burstActive = s.Coordinator.EventFeeds.IsBurstMode()
	}

	spreadBoosts := map[string]float64{}
	if s.Coordinator.HFTEngine != nil {
		spreadBoosts = s.Coordinator.HFTEngine.GetActiveEventSpreadBoosts()
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"catalysts":            catalysts,
		"live_news":            liveNews,
		"feed_statuses":        feedStatuses,
		"burst_mode_active":    burstActive,
		"active_spread_boosts": spreadBoosts,
		"webhook_path":         "/api/v1/events/webhook",
		"webhook_token_hint":   maskTokenHint(s.Coordinator.WebhookToken),
		"server_time":          time.Now().UTC(),
	})
}

func (s *Server) handleCreateCatalyst(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Title         string   `json:"title"`
		Category      string   `json:"category"`
		Impact        string   `json:"impact"`
		Symbols       []string `json:"symbols"`
		ScheduledAt   string   `json:"scheduled_at"`
		PreArmMinutes int      `json:"pre_arm_minutes"`
		GraceMinutes  int      `json:"grace_minutes"`
		ForecastStr   string   `json:"forecast_str"`
		PreviousStr   string   `json:"previous_str"`
		AutoExecute   *bool    `json:"auto_execute"`
		ArmNow        bool     `json:"arm_now"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Title) == "" || strings.TrimSpace(body.ScheduledAt) == "" {
		writeError(w, http.StatusBadRequest, "请填写事件名称与精确公布时间 (RFC3339/ISO8601)")
		return
	}
	schedAt, err := time.Parse(time.RFC3339, strings.TrimSpace(body.ScheduledAt))
	if err != nil {
		writeError(w, http.StatusBadRequest, "时间格式无效，请使用 ISO8601 时间格式: "+err.Error())
		return
	}

	autoExec := true
	if body.AutoExecute != nil {
		autoExec = *body.AutoExecute
	}

	created, err := s.Repo.UpsertScheduledCatalyst(r.Context(), models.ScheduledCatalyst{
		Title:         strings.TrimSpace(body.Title),
		Category:      body.Category,
		Impact:        body.Impact,
		Symbols:       body.Symbols,
		ScheduledAt:   schedAt.UTC(),
		PreArmMinutes: body.PreArmMinutes,
		GraceMinutes:  body.GraceMinutes,
		ForecastStr:   strings.TrimSpace(body.ForecastStr),
		PreviousStr:   strings.TrimSpace(body.PreviousStr),
		State:         "SCHEDULED",
		AutoExecute:   autoExec,
		Source:        "manual",
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	if body.ArmNow {
		if armed, aErr := s.Coordinator.ArmCatalystPlaybook(r.Context(), created.ID); aErr == nil && armed != nil {
			created = armed
		}
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleDeleteCatalyst(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := s.Repo.DeleteScheduledCatalyst(r.Context(), id); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleArmCatalyst(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	updated, err := s.Coordinator.ArmCatalystPlaybook(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleTriggerCatalyst(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Actual    string `json:"actual"`
		Sentiment string `json:"sentiment"`
		Detail    string `json:"detail"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	detail := strings.TrimSpace(body.Detail)
	if detail == "" {
		detail = "控制台手动输入实际值 / 即时触发事件剧本"
	}

	res, err := s.Coordinator.TriggerCatalystExecution(r.Context(), id, strings.TrimSpace(body.Actual), "manual_actual", detail, body.Sentiment)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleSyncEventCalendars(w http.ResponseWriter, r *http.Request) {
	synced, err := s.Coordinator.SyncFreeEventCalendars(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if s.Coordinator.EventFeeds != nil {
		go func() {
			bgCtx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
			defer cancel()
			s.Coordinator.EventFeeds.PollSECEdgar8K(bgCtx)
			s.Coordinator.EventFeeds.PollYahooEquityRSS(bgCtx)
			s.Coordinator.EventFeeds.PollTreeNewsREST(bgCtx, 10)
		}()
	}
	catalysts, _ := s.Repo.ListScheduledCatalysts(r.Context(), 80)
	writeJSON(w, http.StatusOK, map[string]any{
		"synced_count": synced,
		"catalysts":    catalysts,
		"synced_at":    time.Now().UTC(),
	})
}

// handleInboundEventWebhook accepts either X-Prism-Webhook-Token / ?token= OR standard JWT auth
// so external free bots (Telegram / TradingView / RSS / SEC scripts) can push breaking events directly.
func (s *Server) handleInboundEventWebhook(w http.ResponseWriter, r *http.Request) {
	whTok := strings.TrimSpace(r.Header.Get("X-Prism-Webhook-Token"))
	if whTok == "" {
		whTok = strings.TrimSpace(r.URL.Query().Get("token"))
	}
	authed := whTok != "" && whTok == s.Coordinator.WebhookToken
	if !authed {
		// Fallback: allow authenticated console operators via standard JWT header/cookie
		authHeader := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if authHeader == "" {
			if c, err := r.Cookie("prism_token"); err == nil {
				authHeader = c.Value
			}
		}
		if authHeader != "" {
			if _, err := s.Auth.ParseToken(authHeader); err == nil {
				authed = true
			}
		}
	}
	if !authed {
		writeError(w, http.StatusUnauthorized, "Webhook 鉴权失败：请提供有效的 X-Prism-Webhook-Token 或登录 JWT")
		return
	}

	var payload engine.WebhookPayload
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		writeError(w, http.StatusBadRequest, "Webhook JSON 格式错误: "+err.Error())
		return
	}

	res, err := s.Coordinator.HandleInboundWebhook(r.Context(), payload)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func maskTokenHint(tok string) string {
	if len(tok) <= 8 {
		return "****"
	}
	return tok[:6] + "…" + tok[len(tok)-4:]
}
