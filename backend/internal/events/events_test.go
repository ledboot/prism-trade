package events

import (
	"testing"
	"time"

	"github.com/prism-trade/backend/internal/models"
)

func TestElasticEventStateMachineEarlyAndDelayedRelease(t *testing.T) {
	t0 := time.Date(2026, 12, 1, 18, 20, 0, 0, time.UTC) // e.g. 02:20 Beijing Time
	cat := models.ScheduledCatalyst{
		ID:            "cat-1",
		Title:         "[US High] CPI y/y",
		Category:      "macro",
		Impact:        "High",
		Symbols:       []string{"BTC/USDT", "NVDA/USDT"},
		ScheduledAt:   t0,
		PreArmMinutes: 30,
		GraceMinutes:  20,
		ForecastStr:   "2.7%",
		State:         "SCHEDULED",
	}

	// 1. At T-25m -> transitions SCHEDULED -> ARMED
	st, chg := EvaluateCatalystTransition(cat, t0.Add(-25*time.Minute))
	if !chg || st != "ARMED" {
		t.Fatalf("expected ARMED at T-25m, got %s (changed=%v)", st, chg)
	}
	cat.State = st

	// 2. At T-10s -> transitions ARMED -> BURST_WAITING
	st, chg = EvaluateCatalystTransition(cat, t0.Add(-10*time.Second))
	if !chg || st != "BURST_WAITING" {
		t.Fatalf("expected BURST_WAITING at T-10s, got %s (changed=%v)", st, chg)
	}
	cat.State = st

	// 3. Delayed release at T+12m -> MUST STILL BE BURST_WAITING (not prematurely expired!)
	st, chg = EvaluateCatalystTransition(cat, t0.Add(12*time.Minute))
	if chg || st != "BURST_WAITING" {
		t.Fatalf("expected BURST_WAITING at T+12m during delayed release, got %s (changed=%v)", st, chg)
	}

	// 4. Past T+21m grace window -> EXPIRED
	st, chg = EvaluateCatalystTransition(cat, t0.Add(21*time.Minute))
	if !chg || st != "EXPIRED" {
		t.Fatalf("expected EXPIRED past grace window, got %s (changed=%v)", st, chg)
	}

	// 5. Inverted macro indicator check: CPI Actual 2.4% < Forecast 2.7% -> BULLISH LONG!
	dir, sp, ok := EvaluateSurpriseDirection("[US High] CPI y/y", "2.4%", "2.7%", 2.0)
	if !ok || dir != "LONG" || sp <= 0 {
		t.Fatalf("expected cooler CPI to trigger LONG with positive effective surprise, got dir=%s sp=%.2f ok=%v", dir, sp, ok)
	}

	// 6. Standard earnings EPS: Actual $2.95 > Forecast $2.60 -> BULLISH LONG!
	dir2, sp2, ok2 := EvaluateSurpriseDirection("[美股财报 AMC] NVDA", "$2.95", "$2.60", 3.0)
	if !ok2 || dir2 != "LONG" || sp2 < 10.0 {
		t.Fatalf("expected NVDA EPS beat to trigger LONG, got dir=%s sp=%.2f ok=%v", dir2, sp2, ok2)
	}

	// 7. Early leak news matching 40m before scheduled release
	catEarly := cat
	catEarly.State = "ARMED"
	matched := MatchNewsToCatalyst(models.LiveNewsEvent{
		Title:   "US CPI YoY comes in at 2.4% vs 2.7% expected",
		Symbols: []string{"BTC/USDT"},
	}, []models.ScheduledCatalyst{catEarly}, t0.Add(-40*time.Minute))
	if matched == nil || matched.ID != "cat-1" {
		t.Fatalf("expected early-leak CPI news to match armed catalyst")
	}
}

func TestParseMetricNumberFormats(t *testing.T) {
	cases := map[string]float64{
		"7.44M":   7440000,
		"215K":    215000,
		"0.3%":    0.3,
		"$2.68":   2.68,
		"($0.15)": -0.15,
	}
	for in, want := range cases {
		got, ok := ParseMetricNumber(in)
		if !ok || got != want {
			t.Fatalf("ParseMetricNumber(%q) = %v (%v), want %v", in, got, ok, want)
		}
	}
}

func TestMacroEarningsChangeDetectorZeroIdleAndEvents(t *testing.T) {
	det := NewMacroEarningsChangeDetector()
	t0 := time.Date(2026, 12, 1, 14, 0, 0, 0, time.UTC)

	oldEPS := 2.10
	baseMacro := models.MacroRegimeSummary{
		Regime:           "goldilocks",
		VIX:              19.0,
		NQPrice:          27000.0,
		FedFundsRate:     3.88,
		CPIYoY:           2.80,
		UnemploymentRate: 4.10,
	}
	baseEarnings := []models.EarningsEvent{
		{Symbol: "AAPL", CEXSymbol: "AAPL/USDT", ReportDate: "2026-11-30", EPSForecast: 2.00, EPSActual: &oldEPS},
		{Symbol: "NVDA", CEXSymbol: "NVDA/USDT", CompanyName: "NVIDIA", ReportDate: "2026-12-01", EPSForecast: 0.98, EPSActual: nil},
	}

	// 1. Initial seed must NOT fire stale triggers
	if trigs := det.ObserveSnapshot(t0, baseMacro, baseEarnings, "PRE_MARKET"); len(trigs) != 0 {
		t.Fatalf("expected 0 triggers on initial seed, got %d", len(trigs))
	}

	// 2. Identical snapshot must fire 0 triggers (Zero Idle AI Polling)
	if trigs := det.ObserveSnapshot(t0.Add(5*time.Minute), baseMacro, baseEarnings, "PRE_MARKET"); len(trigs) != 0 {
		t.Fatalf("expected 0 triggers when data unchanged, got %d", len(trigs))
	}

	// 3. NVDA prints actual EPS beat -> targeted single-symbol earnings_diff trigger
	newNVDA := 1.12
	surp := 14.29
	earnUpdated := []models.EarningsEvent{
		baseEarnings[0],
		{Symbol: "NVDA", CEXSymbol: "NVDA/USDT", CompanyName: "NVIDIA", ReportDate: "2026-12-01", EPSForecast: 0.98, EPSActual: &newNVDA, SurprisePct: &surp},
	}
	trigs := det.ObserveSnapshot(t0.Add(10*time.Minute), baseMacro, earnUpdated, "PRE_MARKET")
	if len(trigs) != 1 || trigs[0].Source != "earnings_diff" || trigs[0].Sentiment != "bullish" || trigs[0].Symbols[0] != "NVDA/USDT" {
		t.Fatalf("unexpected earnings_diff trigger: %+v", trigs)
	}

	// Repeat with same NVDA EPS -> 0 triggers
	if trigs2 := det.ObserveSnapshot(t0.Add(12*time.Minute), baseMacro, earnUpdated, "PRE_MARKET"); len(trigs2) != 0 {
		t.Fatalf("expected 0 duplicate triggers for already seen EPS, got %d", len(trigs2))
	}

	// 4. VIX spike & regime shift -> macro_diff trigger
	stressedMacro := baseMacro
	stressedMacro.Regime = "high_vol_stress"
	stressedMacro.VIX = 25.4
	trigs3 := det.ObserveSnapshot(t0.Add(15*time.Minute), stressedMacro, earnUpdated, "PRE_MARKET")
	if len(trigs3) != 1 || trigs3[0].Source != "macro_diff" || trigs3[0].Sentiment != "bearish" {
		t.Fatalf("unexpected macro_diff trigger: %+v", trigs3)
	}

	// 5. PRE_MARKET -> RTH exact market open switch -> rth_open trigger once
	sessTrig := det.ObserveSession(t0.Add(30*time.Minute), "RTH")
	if sessTrig == nil || sessTrig.Source != "rth_open" {
		t.Fatalf("expected rth_open trigger on PRE_MARKET->RTH, got %+v", sessTrig)
	}
	if sessTrig2 := det.ObserveSession(t0.Add(31*time.Minute), "RTH"); sessTrig2 != nil {
		t.Fatalf("expected no repeat rth_open trigger, got %+v", sessTrig2)
	}
}
