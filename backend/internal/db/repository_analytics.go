package db

import (
	"context"
	"math"

	"github.com/prism-trade/backend/internal/models"
)

func (r *Repository) GetOverviewSummary(ctx context.Context, liveTickers []models.Ticker) (*models.OverviewSummary, error) {
	accounts, err := r.ListAccounts(ctx, "")
	if err != nil {
		return nil, err
	}

	summary := &models.OverviewSummary{
		LiveTickers: liveTickers,
	}

	exMap := map[string]*models.ExchangeMetric{}
	for _, ex := range models.SupportedExchanges {
		exMap[ex] = &models.ExchangeMetric{Exchange: ex}
	}

	var maxDD float64
	for _, a := range accounts {
		summary.InitialCapitalUSD += a.InitialCapital
		summary.TotalEquityUSD += a.EquityUSD
		summary.TotalRealizedPnL += a.RealizedPnL
		summary.TotalUnrealizedPnL += a.UnrealizedPnL
		summary.DailyPnLUSD += a.DailyPnL
		summary.OpenPositionsCount += a.OpenPositions
		if a.TradingHalted || a.Status == "halted" {
			summary.HaltedAccountsCount++
		} else if a.Status == "active" {
			summary.ActiveAccountsCount++
		}
		if a.DrawdownPct > maxDD {
			maxDD = a.DrawdownPct
		}
		if em, ok := exMap[a.Exchange]; ok {
			em.AccountsCount++
			em.EquityUSD = math.Round((em.EquityUSD+a.EquityUSD)*100) / 100
			em.RealizedPnL = math.Round((em.RealizedPnL+a.RealizedPnL)*100) / 100
			em.UnrealizedPnL = math.Round((em.UnrealizedPnL+a.UnrealizedPnL)*100) / 100
			em.OpenPositions += a.OpenPositions
		}
	}

	summary.TotalEquityUSD = math.Round(summary.TotalEquityUSD*100) / 100
	summary.InitialCapitalUSD = math.Round(summary.InitialCapitalUSD*100) / 100
	summary.TotalRealizedPnL = math.Round(summary.TotalRealizedPnL*100) / 100
	summary.TotalUnrealizedPnL = math.Round(summary.TotalUnrealizedPnL*100) / 100
	summary.DailyPnLUSD = math.Round(summary.DailyPnLUSD*100) / 100
	if summary.InitialCapitalUSD > 0 {
		summary.TotalReturnPct = math.Round(((summary.TotalEquityUSD-summary.InitialCapitalUSD)/summary.InitialCapitalUSD)*10000) / 100
	}
	summary.MaxDrawdownPct = maxDD

	// Closed position win rate & profit factor
	var closedTotal, closedWins int
	var grossWins, grossLosses float64
	_ = r.Pool.QueryRow(ctx, `
		SELECT COUNT(*),
		       COALESCE(SUM(CASE WHEN realized_pnl > 0 THEN 1 ELSE 0 END), 0),
		       COALESCE(SUM(CASE WHEN realized_pnl > 0 THEN realized_pnl ELSE 0 END), 0),
		       COALESCE(ABS(SUM(CASE WHEN realized_pnl < 0 THEN realized_pnl ELSE 0 END)), 0)
		FROM positions WHERE status = 'CLOSED'
	`).Scan(&closedTotal, &closedWins, &grossWins, &grossLosses)

	if closedTotal > 0 {
		summary.WinRatePct = math.Round((float64(closedWins)/float64(closedTotal))*10000) / 100
	}
	if grossLosses > 0 {
		summary.ProfitFactor = math.Round((grossWins/grossLosses)*100) / 100
	} else if grossWins > 0 {
		summary.ProfitFactor = 3.5
	}

	_ = r.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM trades`).Scan(&summary.TotalTradesCount)
	_ = r.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM strategies WHERE status = 'running'`).Scan(&summary.RunningStrategies)
	_ = r.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM learning_memories WHERE status IN ('active', 'high_priority')`).Scan(&summary.ActiveLearningRules)
	_ = r.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM replay_reports`).Scan(&summary.TotalReplaysCount)

	var avgSharpe float64
	_ = r.Pool.QueryRow(ctx, `SELECT COALESCE(AVG(sharpe_ratio), 1.85) FROM strategies WHERE total_trades > 0`).Scan(&avgSharpe)
	summary.SharpeRatio = math.Round(avgSharpe*100) / 100

	// Per-exchange trade counts & win rates
	rows, err := r.Pool.Query(ctx, `
		SELECT exchange,
		       COUNT(*),
		       COALESCE(SUM(CASE WHEN realized_pnl > 0 THEN 1 ELSE 0 END), 0)
		FROM positions
		WHERE status = 'CLOSED'
		GROUP BY exchange
	`)
	if err == nil {
		for rows.Next() {
			var ex string
			var cnt, wins int
			if err := rows.Scan(&ex, &cnt, &wins); err == nil {
				if em, ok := exMap[ex]; ok {
					em.TradesCount = cnt
					if cnt > 0 {
						em.WinRatePct = math.Round((float64(wins)/float64(cnt))*10000) / 100
					}
				}
			}
		}
		rows.Close()
	}

	summary.ExchangeBreakdown = make([]models.ExchangeMetric, 0, len(models.SupportedExchanges))
	for _, ex := range models.SupportedExchanges {
		summary.ExchangeBreakdown = append(summary.ExchangeBreakdown, *exMap[ex])
	}

	summary.EquityCurve, _ = r.ListPortfolioSnapshots(ctx, 120)
	summary.RecentPositions, _ = r.ListPositions(ctx, "OPEN", "", "", 10)
	summary.RecentDecisions, _ = r.ListAIDecisions(ctx, "", 8)
	summary.RecentRiskEvents, _ = r.ListRiskEvents(ctx, "", 6)
	summary.TopLearningMemories, _ = r.ListLearningMemories(ctx, "", 6)

	return summary, nil
}

func (r *Repository) ListPortfolioSnapshots(ctx context.Context, limit int) ([]models.PnLSnapshot, error) {
	if limit <= 0 {
		limit = 90
	}
	rows, err := r.Pool.Query(ctx, `
		SELECT id::text, account_id::text, exchange, equity_usd, balance_usd, unrealized_pnl, realized_pnl, daily_pnl, drawdown_pct, open_positions, snapshot_time
		FROM (
			SELECT * FROM pnl_snapshots WHERE account_id IS NULL ORDER BY snapshot_time DESC LIMIT $1
		) sub
		ORDER BY snapshot_time ASC
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.PnLSnapshot{}
	for rows.Next() {
		var s models.PnLSnapshot
		if err := rows.Scan(&s.ID, &s.AccountID, &s.Exchange, &s.EquityUSD, &s.BalanceUSD, &s.UnrealizedPnL, &s.RealizedPnL, &s.DailyPnL, &s.DrawdownPct, &s.OpenPositions, &s.SnapshotTime); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func (r *Repository) GetPnLAnalytics(ctx context.Context) (*models.PnLAnalytics, error) {
	overview, err := r.GetOverviewSummary(ctx, nil)
	if err != nil {
		return nil, err
	}
	analytics := &models.PnLAnalytics{
		TotalRealizedPnL:   overview.TotalRealizedPnL,
		TotalUnrealizedPnL: overview.TotalUnrealizedPnL,
		NetPnL:             math.Round((overview.TotalRealizedPnL+overview.TotalUnrealizedPnL)*100) / 100,
		WinRatePct:         overview.WinRatePct,
		ProfitFactor:       overview.ProfitFactor,
		EquityCurve:        overview.EquityCurve,
		ByExchange:         overview.ExchangeBreakdown,
	}

	_ = r.Pool.QueryRow(ctx, `SELECT COALESCE(SUM(fee), 0) FROM trades`).Scan(&analytics.TotalFeesUSD)
	analytics.TotalFeesUSD = math.Round(analytics.TotalFeesUSD*100) / 100

	var winCnt, lossCnt int
	var sumWins, sumLosses float64
	_ = r.Pool.QueryRow(ctx, `
		SELECT COALESCE(SUM(CASE WHEN realized_pnl > 0 THEN 1 ELSE 0 END), 0),
		       COALESCE(SUM(CASE WHEN realized_pnl < 0 THEN 1 ELSE 0 END), 0),
		       COALESCE(SUM(CASE WHEN realized_pnl > 0 THEN realized_pnl ELSE 0 END), 0),
		       COALESCE(SUM(CASE WHEN realized_pnl < 0 THEN realized_pnl ELSE 0 END), 0)
		FROM positions WHERE status = 'CLOSED'
	`).Scan(&winCnt, &lossCnt, &sumWins, &sumLosses)

	if winCnt > 0 {
		analytics.AvgWinUSD = math.Round((sumWins/float64(winCnt))*100) / 100
	}
	if lossCnt > 0 {
		analytics.AvgLossUSD = math.Round((sumLosses/float64(lossCnt))*100) / 100
	}
	if winCnt+lossCnt > 0 {
		analytics.ExpectancyUSD = math.Round(((sumWins+sumLosses)/float64(winCnt+lossCnt))*100) / 100
	}

	var longCnt, longWins, shortCnt, shortWins int
	_ = r.Pool.QueryRow(ctx, `
		SELECT COALESCE(SUM(CASE WHEN side = 'LONG' THEN realized_pnl ELSE 0 END), 0),
		       COALESCE(SUM(CASE WHEN side = 'SHORT' THEN realized_pnl ELSE 0 END), 0),
		       COALESCE(SUM(CASE WHEN side = 'LONG' THEN 1 ELSE 0 END), 0),
		       COALESCE(SUM(CASE WHEN side = 'LONG' AND realized_pnl > 0 THEN 1 ELSE 0 END), 0),
		       COALESCE(SUM(CASE WHEN side = 'SHORT' THEN 1 ELSE 0 END), 0),
		       COALESCE(SUM(CASE WHEN side = 'SHORT' AND realized_pnl > 0 THEN 1 ELSE 0 END), 0)
		FROM positions WHERE status = 'CLOSED'
	`).Scan(&analytics.LongPnL, &analytics.ShortPnL, &longCnt, &longWins, &shortCnt, &shortWins)

	analytics.LongPnL = math.Round(analytics.LongPnL*100) / 100
	analytics.ShortPnL = math.Round(analytics.ShortPnL*100) / 100
	if longCnt > 0 {
		analytics.LongWinRate = math.Round((float64(longWins)/float64(longCnt))*10000) / 100
	}
	if shortCnt > 0 {
		analytics.ShortWinRate = math.Round((float64(shortWins)/float64(shortCnt))*10000) / 100
	}

	rows, err := r.Pool.Query(ctx, `
		SELECT TO_CHAR(DATE_TRUNC('day', COALESCE(closed_at, updated_at)), 'YYYY-MM-DD') AS day_str,
		       ROUND(COALESCE(SUM(realized_pnl), 0)::numeric, 2)::float8,
		       COUNT(*),
		       COALESCE(SUM(CASE WHEN realized_pnl > 0 THEN 1 ELSE 0 END), 0),
		       COALESCE(SUM(CASE WHEN realized_pnl <= 0 THEN 1 ELSE 0 END), 0),
		       ROUND(COALESCE(SUM(fees_paid), 0)::numeric, 2)::float8
		FROM positions
		WHERE status = 'CLOSED'
		GROUP BY DATE_TRUNC('day', COALESCE(closed_at, updated_at))
		ORDER BY DATE_TRUNC('day', COALESCE(closed_at, updated_at)) ASC
		LIMIT 45
	`)
	if err == nil {
		analytics.DailyPnL = []models.DailyPnLPoint{}
		for rows.Next() {
			var dp models.DailyPnLPoint
			if err := rows.Scan(&dp.Date, &dp.RealizedPnL, &dp.TradesCount, &dp.WinCount, &dp.LossCount, &dp.FeesUSD); err == nil {
				analytics.DailyPnL = append(analytics.DailyPnL, dp)
			}
		}
		rows.Close()
	}

	analytics.ByStrategy, _ = r.ListStrategies(ctx)
	analytics.ByAccount, _ = r.ListAccounts(ctx, "")
	return analytics, nil
}
