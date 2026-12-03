package events

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/prism-trade/backend/internal/models"
)

// FetchFreeUSMacroCalendar downloads this week's exact-timestamp US economic calendar
// from the free public Faireconomy (ForexFactory) JSON feed (zero API key required).
func FetchFreeUSMacroCalendar(ctx context.Context, client *http.Client) ([]models.ScheduledCatalyst, error) {
	if client == nil {
		client = &http.Client{Timeout: 8 * time.Second}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://nfs.faireconomy.media/ff_calendar_thisweek.json", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; PrismTradeQuant/2.0)")
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("economic calendar status %d", resp.StatusCode)
	}
	var rows []struct {
		Title    string `json:"title"`
		Country  string `json:"country"`
		Date     string `json:"date"`
		Impact   string `json:"impact"`
		Forecast string `json:"forecast"`
		Previous string `json:"previous"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&rows); err != nil {
		return nil, err
	}

	out := make([]models.ScheduledCatalyst, 0, 16)
	now := time.Now()
	for _, r := range rows {
		if !strings.EqualFold(r.Country, "USD") {
			continue
		}
		if r.Impact != "High" && r.Impact != "Medium" {
			continue
		}
		t, err := time.Parse(time.RFC3339, r.Date)
		if err != nil {
			continue
		}
		// Skip old events more than 24h in the past
		if t.Before(now.Add(-24 * time.Hour)) {
			continue
		}
		extKey := fmt.Sprintf("ff|%s|%s", t.UTC().Format(time.RFC3339), strings.TrimSpace(r.Title))
		out = append(out, models.ScheduledCatalyst{
			ExternalKey:   extKey,
			Title:         fmt.Sprintf("[US %s] %s", r.Impact, strings.TrimSpace(r.Title)),
			Category:      "macro",
			Impact:        r.Impact,
			Symbols:       macroSymbolsForTitle(r.Title),
			ScheduledAt:   t.UTC(),
			PreArmMinutes: 30,
			GraceMinutes:  20,
			ForecastStr:   strings.TrimSpace(r.Forecast),
			PreviousStr:   strings.TrimSpace(r.Previous),
			State:         "SCHEDULED",
			AutoExecute:   true,
			Source:        "ForexFactory Free Calendar",
		})
	}
	return out, nil
}

// BuildEarningsCatalysts converts upcoming Nasdaq earnings calendar events into scheduled catalysts
// with a wide 90-minute grace window to absorb delayed after-hours releases.
func BuildEarningsCatalysts(earnings []models.EarningsEvent) []models.ScheduledCatalyst {
	loc, err := time.LoadLocation("America/New_York")
	if err != nil {
		loc = time.FixedZone("EST", -5*3600)
	}
	out := []models.ScheduledCatalyst{}
	now := time.Now()
	for _, ev := range earnings {
		if ev.EPSActual != nil || ev.ReportDate == "" {
			continue
		}
		dt, err := time.ParseInLocation("2006-01-02", ev.ReportDate, loc)
		if err != nil {
			continue
		}
		// Map BMO -> 08:00 ET, AMC -> 16:05 ET, TNS -> 16:15 ET
		hour, min := 16, 15
		if ev.ReportTime == "BMO" {
			hour, min = 8, 0
		} else if ev.ReportTime == "AMC" {
			hour, min = 16, 5
		}
		sched := time.Date(dt.Year(), dt.Month(), dt.Day(), hour, min, 0, 0, loc).UTC()
		if sched.Before(now.Add(-3 * time.Hour)) {
			continue
		}

		// Prioritize tracked CEX stocks or large-cap semiconductor/tech bellwethers
		symbols := []string{"QQQ/USDT", "NVDA/USDT"}
		impact := "Medium"
		if ev.CEXSymbol != "" {
			symbols = []string{ev.CEXSymbol, "QQQ/USDT"}
			impact = "High"
		} else if ev.NumEstimates < 8 {
			continue
		}

		fc := ""
		if ev.EPSForecast != 0 {
			fc = fmt.Sprintf("$%.2f", ev.EPSForecast)
		}
		prev := ""
		if ev.LastYearEPS != 0 {
			prev = fmt.Sprintf("$%.2f", ev.LastYearEPS)
		}

		out = append(out, models.ScheduledCatalyst{
			ExternalKey:   fmt.Sprintf("earn|%s|%s", ev.Symbol, ev.ReportDate),
			Title:         fmt.Sprintf("[美股财报 %s] %s (%s)", ev.ReportTime, ev.Symbol, ev.CompanyName),
			Category:      "earnings",
			Impact:        impact,
			Symbols:       symbols,
			ScheduledAt:   sched,
			PreArmMinutes: 45,
			GraceMinutes:  90, // Elastic 90m window for delayed AMC/BMO earnings
			ForecastStr:   fc,
			PreviousStr:   prev,
			State:         "SCHEDULED",
			AutoExecute:   true,
			Source:        "Nasdaq Free Earnings Calendar",
		})
	}
	return out
}

func macroSymbolsForTitle(title string) []string {
	upper := strings.ToUpper(title)
	switch {
	case strings.Contains(upper, "CPI"), strings.Contains(upper, "PCE"), strings.Contains(upper, "FOMC"),
		strings.Contains(upper, "RATE"), strings.Contains(upper, "POWELL"), strings.Contains(upper, "FED"):
		return []string{"BTC/USDT", "ETH/USDT", "NVDA/USDT", "QQQ/USDT", "SPY/USDT"}
	case strings.Contains(upper, "NON-FARM"), strings.Contains(upper, "PAYROLL"), strings.Contains(upper, "UNEMPLOYMENT"),
		strings.Contains(upper, "EARNINGS"), strings.Contains(upper, "JOLTS"), strings.Contains(upper, "CLAIMS"):
		return []string{"BTC/USDT", "NVDA/USDT", "TSLA/USDT", "SPY/USDT", "QQQ/USDT"}
	default:
		return []string{"BTC/USDT", "NVDA/USDT", "QQQ/USDT", "SPY/USDT"}
	}
}

// IsInvertedMacroIndicator returns true when a LOWER actual reading than forecast is BULLISH for risk assets
// (e.g. CPI inflation, Core PCE, PPI, Unemployment Rate, Initial Jobless Claims, Fed Rate Hike).
func IsInvertedMacroIndicator(title string) bool {
	upper := strings.ToUpper(title)
	invertedKeys := []string{
		"CPI", "INFLATION", "PCE", "PPI", "UNEMPLOYMENT", "JOBLESS", "CLAIMS",
		"FEDERAL FUNDS RATE", "INTEREST RATE", "HOURLY EARNINGS",
	}
	for _, k := range invertedKeys {
		if strings.Contains(upper, k) {
			return true
		}
	}
	return false
}

var numRe = regexp.MustCompile(`[-+]?\d*\.?\d+`)

// ParseMetricNumber parses human-formatted macro/earnings numbers such as "7.44M", "0.3%", "$2.68", "215K", "($0.15)".
func ParseMetricNumber(raw string) (float64, bool) {
	s := strings.TrimSpace(raw)
	if s == "" || strings.EqualFold(s, "N/A") {
		return 0, false
	}
	negParen := strings.HasPrefix(s, "(") && strings.HasSuffix(s, ")")
	clean := strings.ReplaceAll(s, ",", "")
	clean = strings.ReplaceAll(clean, "$", "")
	clean = strings.Trim(clean, "()")
	upper := strings.ToUpper(clean)

	mult := 1.0
	if strings.HasSuffix(upper, "B") {
		mult = 1e9
	} else if strings.HasSuffix(upper, "M") {
		mult = 1e6
	} else if strings.HasSuffix(upper, "K") {
		mult = 1e3
	}

	match := numRe.FindString(clean)
	if match == "" {
		return 0, false
	}
	v, err := strconv.ParseFloat(match, 64)
	if err != nil || math.IsNaN(v) {
		return 0, false
	}
	if negParen && v > 0 {
		v = -v
	}
	return v * mult, true
}

// EvaluateSurpriseDirection compares Actual vs Forecast (handling inverted inflation/unemployment metrics)
// and returns direction ("LONG" | "SHORT" | "HOLD") and signed surprise percentage.
func EvaluateSurpriseDirection(title, actualStr, forecastStr string, minSurprisePct float64) (direction string, surprisePct float64, ok bool) {
	act, okA := ParseMetricNumber(actualStr)
	fc, okF := ParseMetricNumber(forecastStr)
	if !okA || !okF {
		return "HOLD", 0, false
	}
	if minSurprisePct <= 0 {
		minSurprisePct = 1.5
	}
	denom := math.Abs(fc)
	if denom < 1e-6 {
		denom = 1.0
	}
	rawPct := ((act - fc) / denom) * 100.0
	effectivePct := rawPct
	if IsInvertedMacroIndicator(title) {
		effectivePct = -rawPct
	}
	effectivePct = math.Round(effectivePct*100) / 100
	if effectivePct >= minSurprisePct {
		return "LONG", effectivePct, true
	}
	if effectivePct <= -minSurprisePct {
		return "SHORT", effectivePct, true
	}
	return "HOLD", effectivePct, true
}
