package macro

import (
	"testing"
	"time"
)

func TestDetermineUSMarketSessionAndMacroRegime(t *testing.T) {
	loc, err := time.LoadLocation("America/New_York")
	if err != nil {
		loc = time.FixedZone("EST", -5*3600)
	}

	// Tuesday 10:30 AM ET -> RTH
	rthTime := time.Date(2026, 12, 1, 10, 30, 0, 0, loc)
	if got := DetermineUSMarketSession(rthTime); got != "RTH" {
		t.Fatalf("expected RTH at 10:30 ET Tue, got %s", got)
	}

	// Tuesday 07:15 AM ET -> PRE_MARKET
	preTime := time.Date(2026, 12, 1, 7, 15, 0, 0, loc)
	if got := DetermineUSMarketSession(preTime); got != "PRE_MARKET" {
		t.Fatalf("expected PRE_MARKET at 07:15 ET Tue, got %s", got)
	}

	// Tuesday 17:30 ET -> AFTER_HOURS
	postTime := time.Date(2026, 12, 1, 17, 30, 0, 0, loc)
	if got := DetermineUSMarketSession(postTime); got != "AFTER_HOURS" {
		t.Fatalf("expected AFTER_HOURS at 17:30 ET Tue, got %s", got)
	}

	// Saturday 12:00 ET -> OVERNIGHT_WEEKEND
	wkndTime := time.Date(2026, 12, 5, 12, 0, 0, 0, loc)
	if got := DetermineUSMarketSession(wkndTime); got != "OVERNIGHT_WEEKEND" {
		t.Fatalf("expected OVERNIGHT_WEEKEND on Saturday, got %s", got)
	}

	// Verify earnings sentiment classification
	if classifyEarningsSentiment(11.5) != "strong_beat" {
		t.Fatalf("expected strong_beat for +11.5%%")
	}
	if classifyEarningsSentiment(-9.2) != "strong_miss" {
		t.Fatalf("expected strong_miss for -9.2%%")
	}
	if parseDollarFloat("($0.45)") != -0.45 {
		t.Fatalf("expected accounting negative parsed as -0.45, got %.2f", parseDollarFloat("($0.45)"))
	}
}
