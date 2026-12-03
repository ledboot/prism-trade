package db

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/prism-trade/backend/internal/models"
)

func (r *Repository) UpsertScheduledCatalyst(ctx context.Context, c models.ScheduledCatalyst) (*models.ScheduledCatalyst, error) {
	if len(c.Symbols) == 0 {
		c.Symbols = []string{"BTC/USDT", "ETH/USDT", "NVDA/USDT", "QQQ/USDT"}
	}
	if c.Category == "" {
		c.Category = "macro"
	}
	if c.Impact == "" {
		c.Impact = "High"
	}
	if c.PreArmMinutes <= 0 {
		if c.Category == "earnings" {
			c.PreArmMinutes = 45
		} else {
			c.PreArmMinutes = 30
		}
	}
	if c.GraceMinutes <= 0 {
		if c.Category == "earnings" {
			c.GraceMinutes = 90
		} else {
			c.GraceMinutes = 20
		}
	}
	if c.State == "" {
		c.State = "SCHEDULED"
	}
	if c.Source == "" {
		c.Source = "manual"
	}

	symB, _ := json.Marshal(c.Symbols)
	var pbParam *string
	if c.Playbook != nil {
		b, _ := json.Marshal(c.Playbook)
		s := string(b)
		pbParam = &s
	}

	var extKey *string
	if c.ExternalKey != "" {
		k := c.ExternalKey
		extKey = &k
	}

	var id string
	var createdAt, updatedAt time.Time
	if extKey != nil {
		err := r.Pool.QueryRow(ctx, `
			INSERT INTO scheduled_catalysts (
				external_key, title, category, impact, symbols, scheduled_at,
				pre_arm_minutes, grace_minutes, forecast_str, previous_str, actual_str,
				state, playbook, trigger_source, trigger_detail, triggered_at,
				executed_count, auto_execute, source
			) VALUES (
				$1, $2, $3, $4, $5::jsonb, $6,
				$7, $8, $9, $10, $11,
				$12, $13::jsonb, $14, $15, $16,
				$17, $18, $19
			)
			ON CONFLICT (external_key) DO UPDATE SET
				forecast_str = CASE WHEN EXCLUDED.forecast_str <> '' THEN EXCLUDED.forecast_str ELSE scheduled_catalysts.forecast_str END,
				previous_str = CASE WHEN EXCLUDED.previous_str <> '' THEN EXCLUDED.previous_str ELSE scheduled_catalysts.previous_str END,
				scheduled_at = EXCLUDED.scheduled_at,
				updated_at = NOW()
			RETURNING id::text, state, created_at, updated_at
		`, extKey, c.Title, c.Category, c.Impact, string(symB), c.ScheduledAt,
			c.PreArmMinutes, c.GraceMinutes, c.ForecastStr, c.PreviousStr, c.ActualStr,
			c.State, pbParam, c.TriggerSource, c.TriggerDetail, c.TriggeredAt,
			c.ExecutedCount, c.AutoExecute, c.Source).Scan(&id, &c.State, &createdAt, &updatedAt)
		if err != nil {
			return nil, err
		}
	} else {
		err := r.Pool.QueryRow(ctx, `
			INSERT INTO scheduled_catalysts (
				title, category, impact, symbols, scheduled_at,
				pre_arm_minutes, grace_minutes, forecast_str, previous_str, actual_str,
				state, playbook, trigger_source, trigger_detail, triggered_at,
				executed_count, auto_execute, source
			) VALUES (
				$1, $2, $3, $4::jsonb, $5,
				$6, $7, $8, $9, $10,
				$11, $12::jsonb, $13, $14, $15,
				$16, $17, $18
			)
			RETURNING id::text, created_at, updated_at
		`, c.Title, c.Category, c.Impact, string(symB), c.ScheduledAt,
			c.PreArmMinutes, c.GraceMinutes, c.ForecastStr, c.PreviousStr, c.ActualStr,
			c.State, pbParam, c.TriggerSource, c.TriggerDetail, c.TriggeredAt,
			c.ExecutedCount, c.AutoExecute, c.Source).Scan(&id, &createdAt, &updatedAt)
		if err != nil {
			return nil, err
		}
	}
	c.ID = id
	c.CreatedAt = createdAt
	c.UpdatedAt = updatedAt
	return &c, nil
}

func (r *Repository) UpdateScheduledCatalystState(ctx context.Context, c models.ScheduledCatalyst) (*models.ScheduledCatalyst, error) {
	var pbParam *string
	if c.Playbook != nil {
		b, _ := json.Marshal(c.Playbook)
		s := string(b)
		pbParam = &s
	}
	_, err := r.Pool.Exec(ctx, `
		UPDATE scheduled_catalysts
		SET state = $2,
		    actual_str = CASE WHEN $3 <> '' THEN $3 ELSE actual_str END,
		    playbook = COALESCE($4::jsonb, playbook),
		    trigger_source = CASE WHEN $5 <> '' THEN $5 ELSE trigger_source END,
		    trigger_detail = CASE WHEN $6 <> '' THEN $6 ELSE trigger_detail END,
		    triggered_at = COALESCE($7, triggered_at),
		    executed_count = $8,
		    auto_execute = $9,
		    updated_at = NOW()
		WHERE id = $1::uuid
	`, c.ID, c.State, c.ActualStr, pbParam, c.TriggerSource, c.TriggerDetail, c.TriggeredAt, c.ExecutedCount, c.AutoExecute)
	if err != nil {
		return nil, err
	}
	return r.GetScheduledCatalyst(ctx, c.ID)
}

func (r *Repository) DeleteScheduledCatalyst(ctx context.Context, id string) error {
	_, err := r.Pool.Exec(ctx, `DELETE FROM scheduled_catalysts WHERE id = $1::uuid`, id)
	return err
}

func (r *Repository) GetScheduledCatalyst(ctx context.Context, id string) (*models.ScheduledCatalyst, error) {
	list, err := r.ListScheduledCatalysts(ctx, 200)
	if err != nil {
		return nil, err
	}
	for _, item := range list {
		if item.ID == id {
			return &item, nil
		}
	}
	return nil, fmt.Errorf("catalyst %s not found", id)
}

func (r *Repository) ListScheduledCatalysts(ctx context.Context, limit int) ([]models.ScheduledCatalyst, error) {
	if limit <= 0 || limit > 200 {
		limit = 60
	}
	rows, err := r.Pool.Query(ctx, `
		SELECT id::text, COALESCE(external_key, ''), title, category, impact, symbols,
		       scheduled_at, pre_arm_minutes, grace_minutes, forecast_str, previous_str, actual_str,
		       state, playbook, trigger_source, trigger_detail, triggered_at,
		       executed_count, auto_execute, source, created_at, updated_at
		FROM scheduled_catalysts
		ORDER BY
		  CASE
		    WHEN state IN ('BURST_WAITING', 'TRIGGERED', 'POST_EVENT_AI') THEN 0
		    WHEN state = 'ARMED' THEN 1
		    WHEN state = 'SCHEDULED' THEN 2
		    ELSE 3
		  END ASC,
		  scheduled_at ASC
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.ScheduledCatalyst{}
	for rows.Next() {
		var c models.ScheduledCatalyst
		var symB, pbB []byte
		if err := rows.Scan(
			&c.ID, &c.ExternalKey, &c.Title, &c.Category, &c.Impact, &symB,
			&c.ScheduledAt, &c.PreArmMinutes, &c.GraceMinutes, &c.ForecastStr, &c.PreviousStr, &c.ActualStr,
			&c.State, &pbB, &c.TriggerSource, &c.TriggerDetail, &c.TriggeredAt,
			&c.ExecutedCount, &c.AutoExecute, &c.Source, &c.CreatedAt, &c.UpdatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(symB, &c.Symbols)
		if len(pbB) > 2 {
			var pb models.EventPlaybook
			if json.Unmarshal(pbB, &pb) == nil && pb.SummaryCN != "" {
				c.Playbook = &pb
			}
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (r *Repository) SaveLiveNewsEvent(ctx context.Context, ev models.LiveNewsEvent) (bool, error) {
	if ev.Symbols == nil {
		ev.Symbols = []string{}
	}
	if ev.Sentiment == "" {
		ev.Sentiment = "neutral"
	}
	if ev.Urgency == "" {
		ev.Urgency = "normal"
	}
	if ev.PublishedAt.IsZero() {
		ev.PublishedAt = time.Now()
	}
	symB, _ := json.Marshal(ev.Symbols)

	tag, err := r.Pool.Exec(ctx, `
		INSERT INTO live_news_events (
			id, source, title, summary, url, symbols, sentiment, urgency,
			matched_catalyst_id, ai_triggered, executed_trades, published_at, received_at
		) VALUES (
			$1, $2, $3, $4, $5, $6::jsonb, $7, $8,
			$9::uuid, $10, $11, $12, NOW()
		)
		ON CONFLICT (id) DO NOTHING
	`, ev.ID, ev.Source, ev.Title, ev.Summary, ev.URL, string(symB), ev.Sentiment, ev.Urgency,
		ev.MatchedCatalystID, ev.AITriggered, ev.ExecutedTrades, ev.PublishedAt)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}

func (r *Repository) UpdateLiveNewsExecution(ctx context.Context, newsID string, matchedCatalystID *string, aiTriggered bool, executedTrades int) error {
	_, err := r.Pool.Exec(ctx, `
		UPDATE live_news_events
		SET matched_catalyst_id = COALESCE($2::uuid, matched_catalyst_id),
		    ai_triggered = $3,
		    executed_trades = $4
		WHERE id = $1
	`, newsID, matchedCatalystID, aiTriggered, executedTrades)
	return err
}

func (r *Repository) ListLiveNewsEvents(ctx context.Context, limit int) ([]models.LiveNewsEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 40
	}
	rows, err := r.Pool.Query(ctx, `
		SELECT id, source, title, summary, url, symbols, sentiment, urgency,
		       matched_catalyst_id::text, ai_triggered, executed_trades, published_at, received_at
		FROM live_news_events
		ORDER BY received_at DESC
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.LiveNewsEvent{}
	for rows.Next() {
		var ev models.LiveNewsEvent
		var symB []byte
		if err := rows.Scan(
			&ev.ID, &ev.Source, &ev.Title, &ev.Summary, &ev.URL, &symB,
			&ev.Sentiment, &ev.Urgency, &ev.MatchedCatalystID,
			&ev.AITriggered, &ev.ExecutedTrades, &ev.PublishedAt, &ev.ReceivedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(symB, &ev.Symbols)
		out = append(out, ev)
	}
	return out, rows.Err()
}
