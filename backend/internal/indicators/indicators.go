package indicators

import (
	"math"

	"github.com/prism-trade/backend/internal/models"
)

type Snapshot struct {
	LastPrice     float64  `json:"last_price"`
	EMA9          float64  `json:"ema_9"`
	EMA21         float64  `json:"ema_21"`
	EMA50         float64  `json:"ema_50"`
	RSI14         float64  `json:"rsi_14"`
	MACDLine      float64  `json:"macd_line"`
	MACDSignal    float64  `json:"macd_signal"`
	MACDHist      float64  `json:"macd_hist"`
	BBUpper       float64  `json:"bb_upper"`
	BBMiddle      float64  `json:"bb_middle"`
	BBLower       float64  `json:"bb_lower"`
	BBWidthPct    float64  `json:"bb_width_pct"`
	BBPercentB    float64  `json:"bb_percent_b"`
	ATR14         float64  `json:"atr_14"`
	ATRPct        float64  `json:"atr_pct"`
	VolumeZScore  float64  `json:"volume_zscore"`
	MomentumPct   float64  `json:"momentum_pct"`
	MarketRegime  string   `json:"market_regime"`
	ActiveSignals []string `json:"active_signals"`
}

func Compute(klines []models.Kline) Snapshot {
	n := len(klines)
	if n == 0 {
		return Snapshot{MarketRegime: "ranging", ActiveSignals: []string{}}
	}
	closes := make([]float64, n)
	vols := make([]float64, n)
	for i, k := range klines {
		closes[i] = k.Close
		vols[i] = k.Volume
	}
	last := closes[n-1]

	ema9 := EMA(closes, 9)
	ema21 := EMA(closes, 21)
	ema50 := EMA(closes, 50)
	rsi14 := RSI(closes, 14)
	macdL, macdS, macdH := MACD(closes, 12, 26, 9)
	bbUp, bbMid, bbLow, bbWidth, bbPctB := Bollinger(closes, 20, 2.0)
	atr14 := ATR(klines, 14)
	atrPct := 0.0
	if last > 0 {
		atrPct = (atr14 / last) * 100.0
	}
	volZ := ZScore(vols, 20)

	mom := 0.0
	if n >= 10 && closes[n-10] > 0 {
		mom = ((last - closes[n-10]) / closes[n-10]) * 100.0
	}

	regime := "ranging"
	trendDiffPct := 0.0
	if ema50 > 0 {
		trendDiffPct = ((ema21 - ema50) / ema50) * 100.0
	}
	if atrPct >= 1.85 {
		regime = "high_volatility"
	} else if trendDiffPct > 0.28 && last > ema21 {
		regime = "trending_up"
	} else if trendDiffPct < -0.28 && last < ema21 {
		regime = "trending_down"
	}

	signals := []string{}
	if ema9 > ema21 && ema21 > ema50 {
		signals = append(signals, "EMA9 > EMA21 > EMA50 多头共振")
	} else if ema9 < ema21 && ema21 < ema50 {
		signals = append(signals, "EMA9 < EMA21 < EMA50 空头排列")
	}
	if macdH > 0 && macdL > macdS {
		signals = append(signals, "MACD 金叉/多头柱放量")
	} else if macdH < 0 && macdL < macdS {
		signals = append(signals, "MACD 死叉/空头动能增强")
	}
	if rsi14 < 32 {
		signals = append(signals, "RSI14 超卖区间 (<32)")
	} else if rsi14 > 68 {
		signals = append(signals, "RSI14 超买区间 (>68)")
	}
	if bbPctB < 0.08 {
		signals = append(signals, "触及布林带下轨支撑")
	} else if bbPctB > 0.92 {
		signals = append(signals, "触及布林带上轨阻力")
	}
	if volZ > 1.5 {
		signals = append(signals, "成交量异常放大 (Z>1.5)")
	}

	return Snapshot{
		LastPrice:     round4(last),
		EMA9:          round4(ema9),
		EMA21:         round4(ema21),
		EMA50:         round4(ema50),
		RSI14:         round2(rsi14),
		MACDLine:      round4(macdL),
		MACDSignal:    round4(macdS),
		MACDHist:      round4(macdH),
		BBUpper:       round4(bbUp),
		BBMiddle:      round4(bbMid),
		BBLower:       round4(bbLow),
		BBWidthPct:    round2(bbWidth),
		BBPercentB:    round2(bbPctB),
		ATR14:         round4(atr14),
		ATRPct:        round2(atrPct),
		VolumeZScore:  round2(volZ),
		MomentumPct:   round2(mom),
		MarketRegime:  regime,
		ActiveSignals: signals,
	}
}

func (s Snapshot) ToMap() map[string]any {
	return map[string]any{
		"last_price":    s.LastPrice,
		"ema_9":         s.EMA9,
		"ema_21":        s.EMA21,
		"ema_50":        s.EMA50,
		"rsi_14":        s.RSI14,
		"macd_line":     s.MACDLine,
		"macd_signal":   s.MACDSignal,
		"macd_hist":     s.MACDHist,
		"bb_upper":      s.BBUpper,
		"bb_middle":     s.BBMiddle,
		"bb_lower":      s.BBLower,
		"bb_width_pct":  s.BBWidthPct,
		"bb_percent_b":  s.BBPercentB,
		"atr_14":        s.ATR14,
		"atr_pct":       s.ATRPct,
		"volume_zscore": s.VolumeZScore,
		"momentum_pct":  s.MomentumPct,
		"market_regime": s.MarketRegime,
	}
}

func EMA(values []float64, period int) float64 {
	if len(values) == 0 {
		return 0
	}
	if period <= 1 || len(values) < period {
		sum := 0.0
		for _, v := range values {
			sum += v
		}
		return sum / float64(len(values))
	}
	k := 2.0 / float64(period+1)
	ema := 0.0
	for i := 0; i < period; i++ {
		ema += values[i]
	}
	ema /= float64(period)
	for i := period; i < len(values); i++ {
		ema = values[i]*k + ema*(1.0-k)
	}
	return ema
}

func RSI(values []float64, period int) float64 {
	if len(values) <= period || period <= 0 {
		return 50.0
	}
	var gains, losses float64
	for i := 1; i <= period; i++ {
		diff := values[i] - values[i-1]
		if diff >= 0 {
			gains += diff
		} else {
			losses -= diff
		}
	}
	avgGain := gains / float64(period)
	avgLoss := losses / float64(period)

	for i := period + 1; i < len(values); i++ {
		diff := values[i] - values[i-1]
		gain := 0.0
		loss := 0.0
		if diff >= 0 {
			gain = diff
		} else {
			loss = -diff
		}
		avgGain = (avgGain*float64(period-1) + gain) / float64(period)
		avgLoss = (avgLoss*float64(period-1) + loss) / float64(period)
	}
	if avgLoss == 0 {
		return 100.0
	}
	rs := avgGain / avgLoss
	return 100.0 - (100.0 / (1.0 + rs))
}

func MACD(values []float64, fast, slow, signal int) (float64, float64, float64) {
	if len(values) < slow {
		return 0, 0, 0
	}
	macdSeries := make([]float64, 0, len(values)-slow+1)
	for i := slow; i <= len(values); i++ {
		sub := values[:i]
		m := EMA(sub, fast) - EMA(sub, slow)
		macdSeries = append(macdSeries, m)
	}
	macdLine := macdSeries[len(macdSeries)-1]
	sigLine := EMA(macdSeries, signal)
	return macdLine, sigLine, macdLine - sigLine
}

func Bollinger(values []float64, period int, mult float64) (upper, middle, lower, widthPct, pctB float64) {
	n := len(values)
	if n == 0 {
		return 0, 0, 0, 0, 0.5
	}
	start := n - period
	if start < 0 {
		start = 0
	}
	slice := values[start:]
	sum := 0.0
	for _, v := range slice {
		sum += v
	}
	middle = sum / float64(len(slice))
	variance := 0.0
	for _, v := range slice {
		d := v - middle
		variance += d * d
	}
	std := math.Sqrt(variance / float64(len(slice)))
	upper = middle + mult*std
	lower = middle - mult*std
	if middle > 0 {
		widthPct = ((upper - lower) / middle) * 100.0
	}
	if upper > lower {
		pctB = (values[n-1] - lower) / (upper - lower)
	} else {
		pctB = 0.5
	}
	return
}

func ATR(klines []models.Kline, period int) float64 {
	n := len(klines)
	if n == 0 {
		return 0
	}
	if n == 1 {
		return klines[0].High - klines[0].Low
	}
	trs := make([]float64, 0, n-1)
	for i := 1; i < n; i++ {
		hl := klines[i].High - klines[i].Low
		hc := math.Abs(klines[i].High - klines[i-1].Close)
		lc := math.Abs(klines[i].Low - klines[i-1].Close)
		tr := math.Max(hl, math.Max(hc, lc))
		trs = append(trs, tr)
	}
	return EMA(trs, period)
}

func ZScore(values []float64, period int) float64 {
	n := len(values)
	if n < 3 {
		return 0
	}
	start := n - period
	if start < 0 {
		start = 0
	}
	slice := values[start:]
	sum := 0.0
	for _, v := range slice {
		sum += v
	}
	mean := sum / float64(len(slice))
	variance := 0.0
	for _, v := range slice {
		d := v - mean
		variance += d * d
	}
	std := math.Sqrt(variance / float64(len(slice)))
	if std == 0 {
		return 0
	}
	return (values[n-1] - mean) / std
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func round4(v float64) float64 {
	return math.Round(v*10000) / 10000
}
