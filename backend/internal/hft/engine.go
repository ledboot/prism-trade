package hft

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/prism-trade/backend/internal/exchange"
	"github.com/prism-trade/backend/internal/macro"
	"github.com/prism-trade/backend/internal/microstructure"
	"github.com/prism-trade/backend/internal/models"
)

type Engine struct {
	mu                sync.RWMutex
	cfg               models.HFTConfig
	structuralBasis   map[string]float64   // key: leader:follower:symbol -> EMA structural basis bps
	lastExecAt        map[string]time.Time // cooldown guard per engine:exchange:symbol
	eventSpreadBoosts map[string]float64   // symbol -> defensive spread multiplier during ARMED/BURST events
	pairSpreadEMA     map[string]float64   // hedge_group_id -> smoothed 8h funding spread bps
	pairNegStreak     map[string]int       // hedge_group_id -> consecutive negative spread scans
	latestLeadLag     []models.LeadLagSignal
	latestEquityRTH   []models.LeadLagSignal
	latestFundingArb  []models.FundingArbOpportunity
	lastScanAt        time.Time
}

func DefaultConfig() models.HFTConfig {
	return models.HFTConfig{
		AutoExecuteLeadLag:      true,
		AutoExecuteEquityRTH:    true,
		AutoExecuteFundingArb:   true,
		AutoExecuteMacroAI:      true,
		AllowOffHoursEquitySim:  false,
		LeadLagTakerEdgeBps:     5.5,
		LeadLagMakerEdgeBps:     2.2,
		EquityRTHTakerEdgeBps:   7.5,
		EquityRTHMakerEdgeBps:   3.0,
		FundingArbMinSpreadBps:  1.20,
		FundingArbExitSpreadBps: 0.15,
		FundingArbTargetPnlPct:  0.55,
		HFTMaxHoldMinutes:       45,
		MaxNotionalPerTradeUSD:  2400.0,
		MaxInventoryUSD:         8000.0,
		RiskAversionGamma:       0.15,
		OrderBookKappa:          1.5,
		LeadLagIntervalSec:      12,
		MacroAIScanIntervalMin:  10,
	}
}

func NewEngine() *Engine {
	return &Engine{
		cfg:               DefaultConfig(),
		structuralBasis:   make(map[string]float64),
		lastExecAt:        make(map[string]time.Time),
		eventSpreadBoosts: make(map[string]float64),
		pairSpreadEMA:     make(map[string]float64),
		pairNegStreak:     make(map[string]int),
	}
}

// ObservePairSpread updates an EMA-smoothed funding spread and consecutive inversion counter
// for an open hedge group so transient single-tick API blips never trigger premature fee-losing exits.
func (e *Engine) ObservePairSpread(groupID string, rawSpreadBps float64) (emaSpreadBps float64, negStreak int) {
	e.mu.Lock()
	defer e.mu.Unlock()
	prev, ok := e.pairSpreadEMA[groupID]
	if !ok {
		emaSpreadBps = rawSpreadBps
	} else {
		emaSpreadBps = prev*0.65 + rawSpreadBps*0.35
	}
	e.pairSpreadEMA[groupID] = emaSpreadBps
	if rawSpreadBps <= -0.25 && emaSpreadBps <= -0.20 {
		e.pairNegStreak[groupID]++
	} else {
		e.pairNegStreak[groupID] = 0
	}
	return emaSpreadBps, e.pairNegStreak[groupID]
}

func (e *Engine) ClearPairSpread(groupID string) {
	e.mu.Lock()
	delete(e.pairSpreadEMA, groupID)
	delete(e.pairNegStreak, groupID)
	e.mu.Unlock()
}

// SetEventSpreadBoost widens Avellaneda-Stoikov market-making spreads on symbols facing an imminent macro/earnings release.
func (e *Engine) SetEventSpreadBoost(symbol string, multiplier float64) {
	sym := strings.ToUpper(strings.TrimSpace(symbol))
	if sym == "" {
		return
	}
	e.mu.Lock()
	if multiplier <= 1.0 {
		delete(e.eventSpreadBoosts, sym)
	} else {
		e.eventSpreadBoosts[sym] = multiplier
	}
	e.mu.Unlock()
}

func (e *Engine) GetEventSpreadBoost(symbol string) float64 {
	sym := strings.ToUpper(strings.TrimSpace(symbol))
	e.mu.RLock()
	mult, ok := e.eventSpreadBoosts[sym]
	e.mu.RUnlock()
	if !ok || mult < 1.0 {
		return 1.0
	}
	return mult
}

func (e *Engine) GetActiveEventSpreadBoosts() map[string]float64 {
	e.mu.RLock()
	defer e.mu.RUnlock()
	cp := make(map[string]float64, len(e.eventSpreadBoosts))
	for k, v := range e.eventSpreadBoosts {
		cp[k] = v
	}
	return cp
}

func (e *Engine) GetConfig() models.HFTConfig {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.cfg
}

func (e *Engine) UpdateConfig(next models.HFTConfig) models.HFTConfig {
	e.mu.Lock()
	defer e.mu.Unlock()
	if next.LeadLagTakerEdgeBps <= 0 {
		next.LeadLagTakerEdgeBps = e.cfg.LeadLagTakerEdgeBps
	}
	if next.LeadLagMakerEdgeBps <= 0 {
		next.LeadLagMakerEdgeBps = e.cfg.LeadLagMakerEdgeBps
	}
	if next.EquityRTHTakerEdgeBps <= 0 {
		next.EquityRTHTakerEdgeBps = e.cfg.EquityRTHTakerEdgeBps
	}
	if next.EquityRTHMakerEdgeBps <= 0 {
		next.EquityRTHMakerEdgeBps = e.cfg.EquityRTHMakerEdgeBps
	}
	if next.FundingArbMinSpreadBps <= 0 {
		next.FundingArbMinSpreadBps = e.cfg.FundingArbMinSpreadBps
	}
	if next.FundingArbExitSpreadBps < -5.0 {
		next.FundingArbExitSpreadBps = e.cfg.FundingArbExitSpreadBps
	}
	if next.FundingArbTargetPnlPct <= 0 {
		next.FundingArbTargetPnlPct = e.cfg.FundingArbTargetPnlPct
	}
	if next.HFTMaxHoldMinutes <= 0 {
		next.HFTMaxHoldMinutes = e.cfg.HFTMaxHoldMinutes
	}
	if next.MaxNotionalPerTradeUSD <= 0 {
		next.MaxNotionalPerTradeUSD = e.cfg.MaxNotionalPerTradeUSD
	}
	if next.MaxInventoryUSD <= 0 {
		next.MaxInventoryUSD = e.cfg.MaxInventoryUSD
	}
	if next.RiskAversionGamma <= 0 {
		next.RiskAversionGamma = e.cfg.RiskAversionGamma
	}
	if next.OrderBookKappa <= 0 {
		next.OrderBookKappa = e.cfg.OrderBookKappa
	}
	if next.LeadLagIntervalSec <= 0 {
		next.LeadLagIntervalSec = e.cfg.LeadLagIntervalSec
	}
	if next.MacroAIScanIntervalMin <= 0 {
		next.MacroAIScanIntervalMin = e.cfg.MacroAIScanIntervalMin
	}
	e.cfg = next
	return e.cfg
}

func (e *Engine) CanExecute(engineType, ex, sym string, cooldown time.Duration) bool {
	key := engineType + ":" + strings.ToLower(ex) + ":" + strings.ToUpper(sym)
	e.mu.RLock()
	last, ok := e.lastExecAt[key]
	e.mu.RUnlock()
	if ok && time.Since(last) < cooldown {
		return false
	}
	return true
}

func (e *Engine) MarkExecuted(engineType, ex, sym string) {
	key := engineType + ":" + strings.ToLower(ex) + ":" + strings.ToUpper(sym)
	e.mu.Lock()
	e.lastExecAt[key] = time.Now()
	e.mu.Unlock()
}

func (e *Engine) GetLatestSignals() (leadLag []models.LeadLagSignal, equityRTH []models.LeadLagSignal, lastScan time.Time) {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return append([]models.LeadLagSignal(nil), e.latestLeadLag...),
		append([]models.LeadLagSignal(nil), e.latestEquityRTH...),
		e.lastScanAt
}

// EvaluateCryptoLeadLag scans cross-exchange L2 order books using Binance Futures as Leader
// (Alexander & Heck 2020; Makarov & Schoar 2020; Cont-Kukanov-Stoikov OFI; Stoikov Micro-Price)
// to generate Taker convergence trades and Avellaneda-Stoikov/Cartea-Jaimungal skewed Maker quotes on Follower venues.
func (e *Engine) EvaluateCryptoLeadLag(exMgr *exchange.Manager, openPositions []models.Position) []models.LeadLagSignal {
	cfg := e.GetConfig()
	leaderEx := "binance"
	followers := []string{"okx", "bybit", "bitget", "gate", "upbit"}
	invMap := computeInventoryMap(openPositions)
	now := time.Now()

	signals := make([]models.LeadLagSignal, 0, len(exchange.DefaultTrackedSymbols)*len(followers))

	for _, sym := range exchange.DefaultTrackedSymbols {
		leaderOB := exMgr.GetOrderBook(leaderEx, sym)
		if leaderOB.MidPrice <= 0 || leaderOB.MicroPrice <= 0 {
			continue
		}
		// Leader fair price incorporates Stoikov Micro-Price + Cont-Kukanov-Stoikov OFI short-horizon alpha
		leaderFair := leaderOB.MicroPrice * (1.0 + (leaderOB.AlphaBps*0.35)/10000.0)

		for _, folEx := range followers {
			if folEx == "upbit" && sym != "BTC/USDT" && sym != "ETH/USDT" {
				continue
			}
			folOB := exMgr.GetOrderBook(folEx, sym)
			if folOB.MidPrice <= 0 || len(folOB.Bids) == 0 || len(folOB.Asks) == 0 {
				continue
			}
			// Never mix live Binance Leader books with simulated/unlisted Follower books in live trading
			if leaderOB.Source == "live" && folOB.Source != "live" {
				continue
			}
			folBid := folOB.Bids[0].Price
			folAsk := folOB.Asks[0].Price
			rawBasisBps := ((leaderFair - folOB.MidPrice) / folOB.MidPrice) * 10000.0
			structBps := e.updateStructuralBasis(leaderEx+":"+folEx+":"+sym, rawBasisBps)
			transientEdgeBps := rawBasisBps - structBps

			// Net executable edge after half-spread + fee model
			takerCostBps := folOB.SpreadBps*0.5 + 4.5
			makerCostBps := 1.2
			absEdge := math.Abs(transientEdgeBps)
			netTakerEdge := absEdge - takerCostBps
			netMakerEdge := absEdge - makerCostBps

			invUSD := invMap[folEx+":"+sym]
			evBoost := e.GetEventSpreadBoost(sym)
			mmQuote := microstructure.ComputeOptimalQuote(microstructure.QuoteParams{
				FairPrice:         leaderFair * (1.0 - structBps/10000.0),
				VolatilityBps:     math.Max(6.0, folOB.SpreadBps*3.0+math.Abs(leaderOB.AlphaBps)),
				InventoryUSD:      invUSD,
				MaxInventoryUSD:   cfg.MaxInventoryUSD,
				AlphaSkewBps:      transientEdgeBps,
				RiskAversionGamma: cfg.RiskAversionGamma,
				OrderBookKappa:    cfg.OrderBookKappa,
				MinHalfSpreadBps:  math.Max(1.5, folOB.SpreadBps*0.55) * evBoost,
				SessionMultiplier: evBoost,
				Mode:              "LEAD_LAG_SKEWED",
			})

			side := "HOLD"
			execMode := "MONITOR"
			expectedPnLBps := 0.0
			reason := fmt.Sprintf("Leader(Binance) Micro=$%.4f OFI_Z=%.2f vs %s Mid=$%.4f，净偏离 %.2fbps 未达开仓阈值",
				leaderOB.MicroPrice, leaderOB.OFIZScore, strings.ToUpper(folEx), folOB.MidPrice, transientEdgeBps)

			dir := "LONG"
			if transientEdgeBps < 0 {
				dir = "SHORT"
			}
			// Upbit is spot-only (no short)
			shortBlocked := dir == "SHORT" && folEx == "upbit"
			invCapHit := (dir == "LONG" && invUSD >= cfg.MaxInventoryUSD) || (dir == "SHORT" && invUSD <= -cfg.MaxInventoryUSD)

			if !shortBlocked && !invCapHit {
				if netTakerEdge >= cfg.LeadLagTakerEdgeBps {
					side = dir
					execMode = "TAKER"
					expectedPnLBps = round2(netTakerEdge)
					reason = fmt.Sprintf("【Crypto Lead-Lag Taker】Binance 永续 Micro-Price($%.4f) + OFI(Z=%.2f) 领先 %s($%.4f) 达 %+.2fbps（剔除结构基差 %.2fbps 后净套利空间 %.2fbps >= %.1fbps），触发吃单收敛",
						leaderOB.MicroPrice, leaderOB.OFIZScore, strings.ToUpper(folEx), folOB.MidPrice, rawBasisBps, structBps, netTakerEdge, cfg.LeadLagTakerEdgeBps)
				} else if netMakerEdge >= cfg.LeadLagMakerEdgeBps {
					side = dir
					execMode = "MAKER"
					expectedPnLBps = round2(netMakerEdge)
					reason = fmt.Sprintf("【Crypto Lead-Lag Maker】Binance 领先 %s %+.2fbps（净边缘 %.2fbps >= %.1fbps），挂出 Cartea-Jaimungal 倾斜 Maker 报价 (Bid $%.4f / Ask $%.4f)",
						strings.ToUpper(folEx), transientEdgeBps, netMakerEdge, cfg.LeadLagMakerEdgeBps, mmQuote.BidPrice, mmQuote.AskPrice)
				}
			}

			signals = append(signals, models.LeadLagSignal{
				ID:                 uuid.NewString(),
				EngineType:         "crypto_lead_lag",
				Symbol:             sym,
				AssetClass:         "crypto",
				LeaderExchange:     leaderEx,
				FollowerExchange:   folEx,
				LeaderMid:          leaderOB.MidPrice,
				LeaderMicroPrice:   leaderOB.MicroPrice,
				LeaderOFI:          leaderOB.OFI,
				LeaderAlphaBps:     leaderOB.AlphaBps,
				FollowerMid:        folOB.MidPrice,
				FollowerBid:        folBid,
				FollowerAsk:        folAsk,
				FollowerSpreadBps:  folOB.SpreadBps,
				RawBasisBps:        round2(rawBasisBps),
				StructuralBasisBps: round2(structBps),
				NetEdgeBps:         round2(transientEdgeBps),
				FundingRateBps:     round2(leaderOB.FundingRate * 10000.0),
				SessionState:       "24_7",
				RecommendedSide:    side,
				ExecutionMode:      execMode,
				MakerQuote:         &mmQuote,
				ExpectedPnLBps:     expectedPnLBps,
				Reason:             reason,
				CreatedAt:          now,
			})
		}
	}

	sort.Slice(signals, func(i, j int) bool {
		return math.Abs(signals[i].NetEdgeBps) > math.Abs(signals[j].NetEdgeBps)
	})

	e.mu.Lock()
	e.latestLeadLag = signals
	e.lastScanAt = now
	e.mu.Unlock()
	return signals
}

// EvaluateCEXEquityRTH scans CEX-listed US Stock perpetuals/xStocks against live US Primary Market quotes
// (WFE 2026; Dombrowski & Arshadi 2026; Eaton-Shkilko-Werner; Barclay & Hendershott 2003).
func (e *Engine) EvaluateCEXEquityRTH(exMgr *exchange.Manager, macroSvc *macro.Service, openPositions []models.Position, forceOffHoursSim bool) []models.LeadLagSignal {
	cfg := e.GetConfig()
	allowOffHours := cfg.AllowOffHoursEquitySim || forceOffHoursSim
	venues := []string{"binance", "okx", "bitget", "gate", "bybit"}
	invMap := computeInventoryMap(openPositions)
	macroSum := macroSvc.GetMacroSummary()
	now := time.Now()

	signals := make([]models.LeadLagSignal, 0, len(exchange.DefaultStockSymbols)*len(venues))

	for _, sym := range exchange.DefaultStockSymbols {
		usQuote, hasPrimary := macroSvc.GetEquityQuote(sym)
		if !hasPrimary || usQuote.PrimaryPrice <= 0 {
			continue
		}
		sess := usQuote.SessionState
		if sess == "" {
			sess = macro.DetermineUSMarketSession(now)
		}

		// Determine session-aware anchor & spread multiplier (WFE 2026 + Dombrowski & Arshadi 2026)
		anchorPrice := usQuote.PrimaryPrice
		leaderLabel := "US_PRIMARY(" + usQuote.ExchangeName + ")"
		sessMult := 1.0
		quoteMode := "RTH_ANCHORED"
		thresholdMult := 1.0

		switch sess {
		case "RTH":
			anchorPrice = usQuote.PrimaryPrice
			sessMult = 1.0
			quoteMode = "RTH_ANCHORED"
			thresholdMult = 1.0
		case "PRE_MARKET":
			if usQuote.PreMarketPrice > 0 {
				anchorPrice = usQuote.PreMarketPrice
				leaderLabel = "US_PRE_MARKET"
			} else {
				// Beta-adjust primary close with live CME NQ/ES futures impulse
				futChg := macroSum.NQChangePct
				if sym == "SPY/USDT" {
					futChg = macroSum.ESChangePct
				}
				anchorPrice = usQuote.PrimaryPrice * (1.0 + (futChg*0.35)/100.0)
				leaderLabel = "US_PRE+CME_FUT"
			}
			sessMult = 1.8
			quoteMode = "OFFHOURS_DEFENSIVE"
			thresholdMult = 1.4
		case "AFTER_HOURS":
			if usQuote.PostMarketPrice > 0 {
				anchorPrice = usQuote.PostMarketPrice
				leaderLabel = "US_AFTER_HOURS"
			} else {
				futChg := macroSum.NQChangePct
				if sym == "SPY/USDT" {
					futChg = macroSum.ESChangePct
				}
				anchorPrice = usQuote.PrimaryPrice * (1.0 + (futChg*0.30)/100.0)
				leaderLabel = "US_POST+CME_FUT"
			}
			sessMult = 1.8
			quoteMode = "OFFHOURS_DEFENSIVE"
			thresholdMult = 1.4
		default: // OVERNIGHT_WEEKEND
			// Dombrowski & Arshadi (2026): NEVER blindly mean-revert to Friday close during weekend/overnight!
			// Use Binance Equity Perp micro-price consensus as relative reference and enforce wide defensive spreads.
			bnOB := exMgr.GetOrderBook("binance", sym)
			if bnOB.MicroPrice > 0 {
				anchorPrice = bnOB.MicroPrice
				leaderLabel = "WEEKEND_CEX_CONSENSUS(BN)"
			} else {
				leaderLabel = "US_PREV_CLOSE(GUARDED)"
			}
			sessMult = 3.0
			quoteMode = "WEEKEND_INVENTORY_ONLY"
			thresholdMult = 1.75
		}

		for _, ex := range venues {
			// During weekend consensus mode, skip binance vs binance self-comparison
			if sess == "OVERNIGHT_WEEKEND" && ex == "binance" && strings.Contains(leaderLabel, "BN") {
				continue
			}
			cexOB := exMgr.GetOrderBook(ex, sym)
			if cexOB.MidPrice <= 0 || len(cexOB.Bids) == 0 || len(cexOB.Asks) == 0 {
				continue
			}
			// Filter out simulated/unlisted equity order books (e.g. Bybit MSFT/MSTR/QQQ/SPY) when live market feeds are active
			if (usQuote.Source == "yahoo_live" || exMgr.GetOrderBook("binance", sym).Source == "live") && cexOB.Source != "live" {
				continue
			}

			dislocationBps := ((anchorPrice - cexOB.MidPrice) / cexOB.MidPrice) * 10000.0
			fundingBps := cexOB.FundingRate * 10000.0
			takerCostBps := cexOB.SpreadBps*0.5 + 4.5
			makerCostBps := 1.2
			absDisloc := math.Abs(dislocationBps)
			netTakerEdge := absDisloc - takerCostBps
			netMakerEdge := absDisloc - makerCostBps

			invUSD := invMap[ex+":"+sym]
			evBoost := e.GetEventSpreadBoost(sym)
			mmQuote := microstructure.ComputeOptimalQuote(microstructure.QuoteParams{
				FairPrice:         anchorPrice,
				VolatilityBps:     math.Max(10.0, macroSum.VIX*0.55+cexOB.SpreadBps*2.0),
				InventoryUSD:      invUSD,
				MaxInventoryUSD:   cfg.MaxInventoryUSD,
				AlphaSkewBps:      dislocationBps,
				RiskAversionGamma: cfg.RiskAversionGamma,
				OrderBookKappa:    cfg.OrderBookKappa,
				MinHalfSpreadBps:  math.Max(2.0, cexOB.SpreadBps*0.6) * evBoost,
				SessionMultiplier: sessMult * evBoost,
				Mode:              quoteMode,
			})

			side := "HOLD"
			execMode := "MONITOR"
			expectedPnLBps := 0.0
			reason := fmt.Sprintf("[%s] %s 锚定价 $%.4f vs %s(%s) $%.4f，折溢价 %+.2fbps",
				sess, leaderLabel, anchorPrice, strings.ToUpper(ex), sym, cexOB.MidPrice, dislocationBps)

			dir := "LONG"
			if dislocationBps < 0 {
				dir = "SHORT"
			}
			// Bybit xStocks are spot-only (no short)
			shortBlocked := dir == "SHORT" && ex == "bybit"
			invCapHit := (dir == "LONG" && invUSD >= cfg.MaxInventoryUSD) || (dir == "SHORT" && invUSD <= -cfg.MaxInventoryUSD)
			sessionPermitsExec := sess == "RTH" || allowOffHours

			takerThresh := cfg.EquityRTHTakerEdgeBps * thresholdMult
			makerThresh := cfg.EquityRTHMakerEdgeBps * thresholdMult

			if !sessionPermitsExec {
				reason = fmt.Sprintf("[%s 非盘中保护模式] %s 锚定价 $%.4f vs %s $%.4f（偏离 %+.2fbps）。遵循 Dombrowski-Arshadi 休市风控规则：已切换宽价差防跳空模式（Bid $%.4f / Ask $%.4f），禁止盲目逆势吃单",
					sess, leaderLabel, anchorPrice, strings.ToUpper(ex), cexOB.MidPrice, dislocationBps, mmQuote.BidPrice, mmQuote.AskPrice)
			} else if !shortBlocked && !invCapHit {
				if netTakerEdge >= takerThresh {
					side = dir
					execMode = "TAKER"
					expectedPnLBps = round2(netTakerEdge)
					reason = fmt.Sprintf("【CEX 美股跨市场 Taker 套利 · %s】%s 公允价 $%.4f vs %s(%s) $%.4f 错价 %+.2fbps（扣费净套利 %.2fbps >= %.1fbps），执行向主市场回归套利",
						sess, leaderLabel, anchorPrice, strings.ToUpper(ex), sym, cexOB.MidPrice, dislocationBps, netTakerEdge, takerThresh)
				} else if netMakerEdge >= makerThresh {
					side = dir
					execMode = "MAKER"
					expectedPnLBps = round2(netMakerEdge)
					reason = fmt.Sprintf("【CEX 美股跨市场 Maker 做市 · %s】锚定 %s($%.4f) 与 %s 折溢价 %+.2fbps（净边缘 %.2fbps >= %.1fbps），挂出最优做市单 (Bid $%.4f / Ask $%.4f)",
						sess, leaderLabel, anchorPrice, strings.ToUpper(ex), dislocationBps, netMakerEdge, makerThresh, mmQuote.BidPrice, mmQuote.AskPrice)
				}
			}

			signals = append(signals, models.LeadLagSignal{
				ID:                uuid.NewString(),
				EngineType:        "cex_equity_rth_arb",
				Symbol:            sym,
				AssetClass:        "us_equity",
				LeaderExchange:    leaderLabel,
				FollowerExchange:  ex,
				LeaderMid:         round4(anchorPrice),
				LeaderMicroPrice:  round4(anchorPrice),
				LeaderOFI:         cexOB.OFI,
				LeaderAlphaBps:    cexOB.AlphaBps,
				FollowerMid:       cexOB.MidPrice,
				FollowerBid:       cexOB.Bids[0].Price,
				FollowerAsk:       cexOB.Asks[0].Price,
				FollowerSpreadBps: cexOB.SpreadBps,
				RawBasisBps:       round2(dislocationBps),
				NetEdgeBps:        round2(dislocationBps),
				FundingRateBps:    round2(fundingBps),
				SessionState:      sess,
				RecommendedSide:   side,
				ExecutionMode:     execMode,
				MakerQuote:        &mmQuote,
				ExpectedPnLBps:    expectedPnLBps,
				Reason:            reason,
				CreatedAt:         now,
			})
		}
	}

	sort.Slice(signals, func(i, j int) bool {
		return math.Abs(signals[i].NetEdgeBps) > math.Abs(signals[j].NetEdgeBps)
	})

	e.mu.Lock()
	e.latestEquityRTH = signals
	e.lastScanAt = now
	e.mu.Unlock()
	return signals
}

// LookupMicroContext summarizes the strongest HFT microstructure & cross-market signal for a given exchange & symbol
// so the AI Decision Engine can combine HFT order-flow edge with macro & earnings fundamentals.
func (e *Engine) LookupMicroContext(exMgr *exchange.Manager, macroSvc *macro.Service, ex, sym string) map[string]any {
	ob := exMgr.GetOrderBook(ex, sym)
	ctx := map[string]any{
		"mid_price":       ob.MidPrice,
		"micro_price":     ob.MicroPrice,
		"spread_bps":      ob.SpreadBps,
		"imbalance_l1":    ob.ImbalanceL1,
		"imbalance_l5":    ob.ImbalanceL5,
		"ofi":             ob.OFI,
		"ofi_zscore":      ob.OFIZScore,
		"micro_alpha_bps": ob.AlphaBps,
		"bid_depth_5_usd": ob.BidDepth5USD,
		"ask_depth_5_usd": ob.AskDepth5USD,
		"funding_rate":    ob.FundingRate,
		"asset_class":     exchange.AssetClassForSymbol(sym),
	}
	if exchange.IsUSEquitySymbol(sym) {
		if uq, ok := macroSvc.GetEquityQuote(sym); ok && uq.PrimaryPrice > 0 && ob.MidPrice > 0 {
			ctx["us_primary_price"] = uq.PrimaryPrice
			ctx["us_session_state"] = uq.SessionState
			ctx["rth_dislocation_bps"] = round2(((uq.PrimaryPrice - ob.MidPrice) / ob.MidPrice) * 10000.0)
		}
	} else {
		bnOB := exMgr.GetOrderBook("binance", sym)
		if bnOB.MicroPrice > 0 && ob.MidPrice > 0 {
			ctx["leader_binance_micro"] = bnOB.MicroPrice
			ctx["leader_binance_ofi_z"] = bnOB.OFIZScore
			ctx["cross_cex_basis_bps"] = round2(((bnOB.MicroPrice - ob.MidPrice) / ob.MidPrice) * 10000.0)
		}
	}
	return ctx
}

func (e *Engine) updateStructuralBasis(key string, rawBps float64) float64 {
	e.mu.Lock()
	defer e.mu.Unlock()
	prev, ok := e.structuralBasis[key]
	if !ok {
		// Initialize slowly (30% of initial reading) so genuine live dislocation isn't immediately zeroed out
		initVal := rawBps * 0.30
		e.structuralBasis[key] = initVal
		return initVal
	}
	// Slow exponential moving average (alpha = 0.08) tracks chronic venue premium while preserving sudden Lead-Lag jumps
	next := prev*0.92 + rawBps*0.08
	e.structuralBasis[key] = next
	return next
}

func computeInventoryMap(positions []models.Position) map[string]float64 {
	m := map[string]float64{}
	for _, p := range positions {
		if p.Status != "OPEN" {
			continue
		}
		k := strings.ToLower(p.Exchange) + ":" + strings.ToUpper(p.Symbol)
		signed := p.NotionalUSD
		if p.Side == "SHORT" {
			signed = -signed
		}
		m[k] += signed
	}
	return m
}

func (e *Engine) GetLatestFundingArb() []models.FundingArbOpportunity {
	e.mu.RLock()
	defer e.mu.RUnlock()
	cp := make([]models.FundingArbOpportunity, len(e.latestFundingArb))
	copy(cp, e.latestFundingArb)
	return cp
}

// EvaluateFundingRateArb scans all tracked Crypto & CEX US Equity symbols across all 6 venues
// to identify optimal Delta-neutral two-leg funding rate arbitrage pairs:
//   - Leg A (LONG): lowest/negative funding-rate perp OR 0-funding spot venue (Upbit / Bybit xStocks)
//   - Leg B (SHORT): highest positive funding-rate perp venue
func (e *Engine) EvaluateFundingRateArb(exMgr *exchange.Manager, openPositions []models.Position) []models.FundingArbOpportunity {
	cfg := e.GetConfig()
	now := time.Now()

	activeGroupBySym := map[string]string{}
	for _, p := range openPositions {
		if p.Status == "OPEN" && p.HedgeGroupID != nil && *p.HedgeGroupID != "" {
			activeGroupBySym[strings.ToUpper(p.Symbol)] = *p.HedgeGroupID
		}
	}

	symbols := exchange.AllTrackedSymbols()
	out := make([]models.FundingArbOpportunity, 0, len(symbols))

	for _, sym := range symbols {
		venueRates := make([]models.FundingVenueRate, 0, len(models.SupportedExchanges))
		bidByEx := map[string]float64{}
		askByEx := map[string]float64{}

		for _, ex := range models.SupportedExchanges {
			if !exchange.VenueSupportsSymbol(ex, sym) {
				continue
			}
			ob := exMgr.GetOrderBook(ex, sym)
			mid := ob.MidPrice
			if mid <= 0 {
				mid = exMgr.GetPrice(ex, sym)
			}
			if mid <= 0 {
				continue
			}
			bid := mid * 0.9999
			ask := mid * 1.0001
			if len(ob.Bids) > 0 && ob.Bids[0].Price > 0 {
				bid = ob.Bids[0].Price
			}
			if len(ob.Asks) > 0 && ob.Asks[0].Price > 0 {
				ask = ob.Asks[0].Price
			}
			bidByEx[ex] = bid
			askByEx[ex] = ask

			rate8h := exMgr.GetFundingRate(ex, sym)
			rateBps := rate8h * 10000.0
			apy := rate8h * 3.0 * 365.0 * 100.0
			mktType := "perp"
			if exchange.IsSpotVenueForSymbol(ex, sym) {
				mktType = "spot"
			}

			venueRates = append(venueRates, models.FundingVenueRate{
				Exchange:       ex,
				MarketType:     mktType,
				FundingRate8h:  math.Round(rate8h*100000000) / 100000000,
				FundingRateBps: round2(rateBps),
				AnnualizedAPY:  round2(apy),
				MidPrice:       round4(mid),
				SpreadBps:      round2(ob.SpreadBps),
				CanShort:       exchange.CanShortOnVenue(ex, sym),
				IsLive:         exMgr.IsFundingRateLive(ex, sym),
			})
		}

		if len(venueRates) < 2 {
			continue
		}

		var (
			bestLong       models.FundingVenueRate
			bestShort      models.FundingVenueRate
			bestScore      = -1e9
			bestSpreadBps  = -1e9
			bestBasisBps   float64
			basisGuardOK   bool
			found          bool
		)

		selectBestPair := func(enforceBasisGuard bool) {
			for _, lv := range venueRates {
				for _, sv := range venueRates {
					if lv.Exchange == sv.Exchange || !sv.CanShort {
						continue
					}
					spread8hBps := sv.FundingRateBps - lv.FundingRateBps
					refMid := (lv.MidPrice + sv.MidPrice) * 0.5
					if refMid <= 0 {
						continue
					}
					priceGapBps := math.Abs(sv.MidPrice-lv.MidPrice) / refMid * 10000.0
					// Exact passive Maker entry basis: SHORT fills at Ask on sv, LONG fills at Bid on lv.
					// Positive makerEntryBasisBps means ShortEntryPrice > LongEntryPrice (instant positive basis cushion!).
					makerEntryBasisBps := ((askByEx[sv.Exchange] - bidByEx[lv.Exchange]) / refMid) * 10000.0
					validBasis := priceGapBps <= 55.0 && (makerEntryBasisBps >= -1.5 || spread8hBps >= 3.0)
					if enforceBasisGuard && !validBasis {
						continue
					}
					clampedBasis := math.Max(-6.0, math.Min(8.0, makerEntryBasisBps))
					score := spread8hBps + 0.12*clampedBasis
					if !found || score > bestScore {
						found = true
						bestScore = score
						bestLong = lv
						bestShort = sv
						bestSpreadBps = spread8hBps
						bestBasisBps = makerEntryBasisBps
						basisGuardOK = validBasis
					}
				}
			}
		}

		selectBestPair(true)
		if !found || bestSpreadBps <= 0 {
			found = false
			bestScore = -1e9
			selectBestPair(false)
		}

		if !found {
			continue
		}

		annualizedAPY := (bestSpreadBps / 10000.0) * 3.0 * 365.0 * 100.0
		// 2 passive Maker opens (2 * 1 bp) + 2 passive Maker closes (2 * 1 bp) = 4.0 bps total 4-leg fee
		roundTripFeeBps := 4.0
		breakEvenHours := 999.0
		if bestSpreadBps > 0.02 {
			breakEvenHours = math.Min(999.0, (roundTripFeeBps/bestSpreadBps)*8.0)
		}

		structure := "PERP_PERP"
		if bestLong.MarketType == "spot" {
			structure = "SPOT_PERP"
		}
		activeGroup := activeGroupBySym[strings.ToUpper(sym)]
		actionable := bestSpreadBps >= cfg.FundingArbMinSpreadBps && activeGroup == "" && basisGuardOK

		structLabel := "永续多空对冲"
		if structure == "SPOT_PERP" {
			structLabel = "期现套利对冲"
		}
		reason := fmt.Sprintf("【%s】做多 %s(%s %+.2fbps/8h) + 做空 %s(永续 %+.2fbps/8h) → 8h 净费率差 %+.2fbps（年化 %+.2f%% APY，预计 %.1fh 覆盖四腿手续费）",
			structLabel,
			strings.ToUpper(bestLong.Exchange), bestLong.MarketType, bestLong.FundingRateBps,
			strings.ToUpper(bestShort.Exchange), bestShort.FundingRateBps,
			bestSpreadBps, annualizedAPY, breakEvenHours,
		)

		out = append(out, models.FundingArbOpportunity{
			Symbol:           sym,
			AssetClass:       exchange.AssetClassForSymbol(sym),
			Structure:        structure,
			LongExchange:     bestLong.Exchange,
			LongMarketType:   bestLong.MarketType,
			LongRateBps:      round2(bestLong.FundingRateBps),
			LongPrice:        bestLong.MidPrice,
			ShortExchange:    bestShort.Exchange,
			ShortMarketType:  bestShort.MarketType,
			ShortRateBps:     round2(bestShort.FundingRateBps),
			ShortPrice:       bestShort.MidPrice,
			RateSpread8hBps:  round2(bestSpreadBps),
			AnnualizedAPY:    round2(annualizedAPY),
			EntryBasisBps:    round2(bestBasisBps),
			RoundTripFeeBps:  roundTripFeeBps,
			BreakEvenHours:   math.Round(breakEvenHours*10) / 10,
			Actionable:       actionable,
			ActiveHedgeGroup: activeGroup,
			Reason:           reason,
			VenueRates:       venueRates,
			UpdatedAt:        now,
		})
	}

	sort.Slice(out, func(i, j int) bool {
		if out[i].Actionable != out[j].Actionable {
			return out[i].Actionable
		}
		return out[i].RateSpread8hBps > out[j].RateSpread8hBps
	})

	e.mu.Lock()
	e.latestFundingArb = out
	e.mu.Unlock()
	return out
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func round4(v float64) float64 {
	return math.Round(v*10000) / 10000
}
