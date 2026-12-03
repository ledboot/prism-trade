package microstructure

import (
	"math"
	"sync"

	"github.com/prism-trade/backend/internal/models"
)

// BookState tracks consecutive L2 snapshots to compute Cont-Kukanov-Stoikov (2014) OFI
// and rolling z-score normalized short-horizon alpha.
type BookState struct {
	PrevBids  []models.OrderBookLevel
	PrevAsks  []models.OrderBookLevel
	OFIWindow []float64
}

// Engine maintains rolling microstructure state per exchange:symbol.
type Engine struct {
	mu     sync.Mutex
	states map[string]*BookState
}

func NewEngine() *Engine {
	return &Engine{
		states: make(map[string]*BookState),
	}
}

// EnrichOrderBook computes Stoikov (2018) Micro-Price, multi-level imbalance,
// Cont-Kukanov-Stoikov (2014) multi-level OFI, rolling OFI z-score, and alpha_bps.
func (e *Engine) EnrichOrderBook(snap models.OrderBookSnapshot) models.OrderBookSnapshot {
	if len(snap.Bids) == 0 || len(snap.Asks) == 0 {
		return snap
	}

	bestBid := snap.Bids[0]
	bestAsk := snap.Asks[0]
	if bestBid.Price <= 0 || bestAsk.Price <= 0 || bestAsk.Price < bestBid.Price {
		return snap
	}

	mid := (bestBid.Price + bestAsk.Price) / 2.0
	spreadBps := ((bestAsk.Price - bestBid.Price) / mid) * 10000.0

	// L1 Imbalance I1 = Qb / (Qb + Qa) in [0, 1] -> centered in [-1, 1] for diagnostics
	totL1 := bestBid.Quantity + bestAsk.Quantity
	imbalanceL1 := 0.0
	microPrice := mid
	if totL1 > 0 {
		qRatio := bestBid.Quantity / totL1
		imbalanceL1 = 2.0*qRatio - 1.0 // [-1, +1]
		// Stoikov (2018) volume-weighted micro-price (first-order Markov fair price approximation)
		microPrice = (bestAsk.Price*bestBid.Quantity + bestBid.Price*bestAsk.Quantity) / totL1
	}

	// Multi-level depth (up to 5 levels) with exponential decay weights (Cont, Cucuringu & Zhang 2023)
	weights := []float64{1.0, 0.72, 0.50, 0.35, 0.25}
	var weightedBid, weightedAsk, bidDepthUSD, askDepthUSD float64
	levels := 5
	for i := 0; i < levels; i++ {
		w := weights[i]
		if i < len(snap.Bids) {
			weightedBid += snap.Bids[i].Quantity * w
			bidDepthUSD += snap.Bids[i].Price * snap.Bids[i].Quantity
		}
		if i < len(snap.Asks) {
			weightedAsk += snap.Asks[i].Quantity * w
			askDepthUSD += snap.Asks[i].Price * snap.Asks[i].Quantity
		}
	}
	imbalanceL5 := 0.0
	if weightedBid+weightedAsk > 0 {
		imbalanceL5 = (weightedBid - weightedAsk) / (weightedBid + weightedAsk)
	}

	// Compute Cont-Kukanov-Stoikov (2014) multi-level OFI against previous snapshot
	key := snap.Exchange + ":" + snap.Symbol
	e.mu.Lock()
	st, ok := e.states[key]
	if !ok {
		st = &BookState{}
		e.states[key] = st
	}
	ofi := 0.0
	if len(st.PrevBids) > 0 && len(st.PrevAsks) > 0 {
		ofi = computeMultiLevelOFI(st.PrevBids, st.PrevAsks, snap.Bids, snap.Asks, weights)
	} else {
		// Warm-start proxy from L5 signed notional imbalance
		ofi = (weightedBid - weightedAsk) * 0.25
	}

	// Copy snapshots to avoid aliasing
	st.PrevBids = append([]models.OrderBookLevel(nil), snap.Bids...)
	st.PrevAsks = append([]models.OrderBookLevel(nil), snap.Asks...)
	st.OFIWindow = append(st.OFIWindow, ofi)
	if len(st.OFIWindow) > 30 {
		st.OFIWindow = st.OFIWindow[len(st.OFIWindow)-30:]
	}
	ofiZ := computeZScore(st.OFIWindow, ofi)
	e.mu.Unlock()

	// Short-horizon alpha in bps: combines Stoikov micro-price edge + multi-level OFI z-score + L5 imbalance
	microEdgeBps := ((microPrice - mid) / mid) * 10000.0
	// Scale OFI z-score and L5 imbalance proportionally to half-spread + baseline microstructure impact
	effectiveHalfSpread := math.Max(spreadBps*0.5, 0.8)
	alphaBps := microEdgeBps + math.Tanh(ofiZ*0.55)*effectiveHalfSpread*1.35 + imbalanceL5*effectiveHalfSpread*0.85
	// Clamp extreme synthetic spikes
	alphaBps = math.Max(-25.0, math.Min(25.0, alphaBps))

	snap.MidPrice = roundPx(mid)
	snap.MicroPrice = roundPx(microPrice)
	snap.SpreadBps = round2(spreadBps)
	snap.ImbalanceL1 = round4(imbalanceL1)
	snap.ImbalanceL5 = round4(imbalanceL5)
	snap.OFI = round4(ofi)
	snap.OFIZScore = round2(ofiZ)
	snap.AlphaBps = round2(alphaBps)
	snap.BidDepth5USD = round2(bidDepthUSD)
	snap.AskDepth5USD = round2(askDepthUSD)
	return snap
}

// computeMultiLevelOFI implements exact Cont-Kukanov-Stoikov (2014) order flow imbalance across depth levels.
func computeMultiLevelOFI(prevBids, prevAsks, currBids, currAsks []models.OrderBookLevel, weights []float64) float64 {
	total := 0.0
	maxL := len(weights)
	for i := 0; i < maxL; i++ {
		w := weights[i]
		var deltaB, deltaA float64
		if i < len(prevBids) && i < len(currBids) {
			pb, cb := prevBids[i], currBids[i]
			switch {
			case cb.Price > pb.Price:
				deltaB = cb.Quantity
			case cb.Price == pb.Price:
				deltaB = cb.Quantity - pb.Quantity
			default:
				deltaB = -pb.Quantity
			}
		}
		if i < len(prevAsks) && i < len(currAsks) {
			pa, ca := prevAsks[i], currAsks[i]
			switch {
			case ca.Price > pa.Price:
				deltaA = -pa.Quantity
			case ca.Price == pa.Price:
				deltaA = ca.Quantity - pa.Quantity
			default:
				deltaA = ca.Quantity
			}
		}
		total += w * (deltaB - deltaA)
	}
	return total
}

func computeZScore(window []float64, current float64) float64 {
	n := len(window)
	if n < 3 {
		if current > 0 {
			return 0.6
		}
		if current < 0 {
			return -0.6
		}
		return 0
	}
	sum := 0.0
	for _, v := range window {
		sum += v
	}
	mean := sum / float64(n)
	varSq := 0.0
	for _, v := range window {
		d := v - mean
		varSq += d * d
	}
	std := math.Sqrt(varSq / float64(n))
	if std < 1e-9 {
		return 0
	}
	z := (current - mean) / std
	return math.Max(-4.0, math.Min(4.0, z))
}

// QuoteParams holds inputs for Avellaneda-Stoikov (2008) / Guéant-Lehalle (2013) / Cartea-Jaimungal (2015) optimal quotes.
type QuoteParams struct {
	FairPrice         float64 // Anchored fair price (Leader micro-price or US Primary RTH price)
	VolatilityBps     float64 // Short-horizon realized volatility in bps
	InventoryUSD      float64 // Current signed inventory (+long / -short) in USD
	MaxInventoryUSD   float64 // Hard Guéant-Lehalle inventory boundary
	AlphaSkewBps      float64 // Cartea-Jaimungal directional alpha skew (positive = expect price up)
	RiskAversionGamma float64 // Risk aversion gamma (default 0.15)
	OrderBookKappa    float64 // Order arrival intensity decay kappa (default 1.5)
	MinHalfSpreadBps  float64 // Minimum half-spread floor (cover fees + tick)
	SessionMultiplier float64 // 1.0 for RTH/Crypto, 1.8 for Pre/After-Hours, 3.0 for Weekend
	Mode              string
}

// ComputeOptimalQuote calculates optimal Maker Bid/Ask quotes combining Avellaneda-Stoikov reservation price,
// Guéant-Lehalle inventory limits, and Cartea-Jaimungal short-term alpha skew.
func ComputeOptimalQuote(p QuoteParams) models.MarketMakingQuote {
	if p.FairPrice <= 0 {
		return models.MarketMakingQuote{Mode: p.Mode}
	}
	gamma := p.RiskAversionGamma
	if gamma <= 0 {
		gamma = 0.15
	}
	kappa := p.OrderBookKappa
	if kappa <= 0 {
		kappa = 1.5
	}
	maxInv := p.MaxInventoryUSD
	if maxInv <= 0 {
		maxInv = 8000.0
	}
	volBps := p.VolatilityBps
	if volBps <= 0 {
		volBps = 8.0
	}
	sessMult := p.SessionMultiplier
	if sessMult <= 0 {
		sessMult = 1.0
	}
	minHalf := p.MinHalfSpreadBps
	if minHalf <= 0 {
		minHalf = 1.5
	}

	// Normalized inventory q in [-1, 1]
	q := math.Max(-1.2, math.Min(1.2, p.InventoryUSD/maxInv))

	// Avellaneda-Stoikov / Guéant-Lehalle inventory skew (in bps):
	// When long (q > 0), reservation price shifts DOWN to encourage asks (sell inventory) and discourage bids.
	invSkewBps := -q * gamma * (volBps * 1.4) * sessMult

	// Cartea-Jaimungal directional alpha skew: shift reservation price in expected direction of fair value drift
	alphaSkewBps := math.Max(-15.0, math.Min(15.0, p.AlphaSkewBps*0.65))

	// Optimal half-spread (in bps): (1/gamma)*ln(1 + gamma/kappa) scaled by volatility & adverse selection
	asSpreadFactor := (1.0 / gamma) * math.Log(1.0+gamma/kappa) // ~0.95 for gamma=0.15, kappa=1.5
	halfSpreadBps := math.Max(minHalf, (asSpreadFactor*volBps*0.22+math.Abs(p.AlphaSkewBps)*0.18)*sessMult)

	// Reservation price r = FairPrice * (1 + (invSkew + alphaSkew)/10000)
	resPx := p.FairPrice * (1.0 + (invSkewBps+alphaSkewBps)/10000.0)
	bidPx := resPx * (1.0 - halfSpreadBps/10000.0)
	askPx := resPx * (1.0 + halfSpreadBps/10000.0)

	// Hard inventory guard (Guéant-Lehalle boundary): widen quoting side that increases excess inventory
	if q >= 0.9 {
		bidPx = resPx * (1.0 - (halfSpreadBps*2.5)/10000.0)
	} else if q <= -0.9 {
		askPx = resPx * (1.0 + (halfSpreadBps*2.5)/10000.0)
	}

	return models.MarketMakingQuote{
		BidPrice:         roundPx(bidPx),
		AskPrice:         roundPx(askPx),
		ReservationPrice: roundPx(resPx),
		HalfSpreadBps:    round2(halfSpreadBps),
		InventorySkewBps: round2(invSkewBps),
		AlphaSkewBps:     round2(alphaSkewBps),
		InventoryUSD:     round2(p.InventoryUSD),
		MaxInventoryUSD:  round2(maxInv),
		Mode:             p.Mode,
	}
}

func roundPx(v float64) float64 {
	if v >= 1000 {
		return math.Round(v*100) / 100
	}
	if v >= 1 {
		return math.Round(v*10000) / 10000
	}
	return math.Round(v*1000000) / 1000000
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func round4(v float64) float64 {
	return math.Round(v*10000) / 10000
}
