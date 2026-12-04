package events

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/prism-trade/backend/internal/models"
)

type NewsHandler func(ev models.LiveNewsEvent)

// FeedHub manages all FREE real-time event push streams:
// 1. Tree News Free Public WebSocket (wss://news.treeofalpha.com/ws) + REST backfill
// 2. SEC EDGAR Official Live Form 8-K Atom Stream
// 3. Yahoo Finance Tracked US Equities RSS Stream
// 4. Optional Free-Tier Alpaca News WebSocket (when free Paper API Key is provided)
// 5. Inbound Webhook Telemetry
type FeedHub struct {
	mu           sync.RWMutex
	httpClient   *http.Client
	statuses     map[string]*models.FeedStatus
	seenIDs      map[string]time.Time
	onNews       NewsHandler
	burstMode    bool
	alpacaKey    string
	alpacaSecret string
}

func NewFeedHub(alpacaKey, alpacaSecret string, onNews NewsHandler) *FeedHub {
	h := &FeedHub{
		httpClient: &http.Client{Timeout: 8 * time.Second},
		statuses: map[string]*models.FeedStatus{
			"tree_news_ws": {
				ID: "tree_news_ws", Name: "Tree News 实时快讯", Protocol: "WebSocket",
				CostTier: "免费公开流", Connected: false, Detail: "连接中 (wss://news.treeofalpha.com/ws)",
			},
			"sec_edgar_8k": {
				ID: "sec_edgar_8k", Name: "SEC EDGAR 8-K 官方财报流", Protocol: "Atom Stream",
				CostTier: "官方免费一手源", Connected: false, Detail: "待首次同步",
			},
			"faireconomy_cal": {
				ID: "faireconomy_cal", Name: "ForexFactory 美国宏观日历", Protocol: "JSON Calendar",
				CostTier: "免费精准到秒", Connected: false, Detail: "待首次同步",
			},
			"yahoo_rss": {
				ID: "yahoo_rss", Name: "Yahoo 美股标的新闻流", Protocol: "RSS",
				CostTier: "免费", Connected: false, Detail: "待首次同步",
			},
			"webhook": {
				ID: "webhook", Name: "标准事件 Webhook 入口", Protocol: "Webhook",
				CostTier: "免费毫秒直推", Connected: true, Detail: "POST /api/v1/events/webhook 就绪",
			},
			"change_diff": {
				ID: "change_diff", Name: "财报/宏观变化触发器", Protocol: "Event Diff",
				CostTier: "零空转 AI", Connected: true, Detail: "已关闭定时空转 · 仅真实变化唤醒",
			},
		},
		seenIDs:      make(map[string]time.Time),
		onNews:       onNews,
		alpacaKey:    strings.TrimSpace(alpacaKey),
		alpacaSecret: strings.TrimSpace(alpacaSecret),
	}
	if h.alpacaKey != "" && h.alpacaSecret != "" {
		h.statuses["alpaca_ws"] = &models.FeedStatus{
			ID: "alpaca_ws", Name: "Alpaca News (Fiscal.ai)", Protocol: "WebSocket",
			CostTier: "免费 Paper Key", Connected: false, Detail: "连接中",
		}
	}
	return h
}

func (h *FeedHub) SetBurstMode(active bool) {
	h.mu.Lock()
	h.burstMode = active
	h.mu.Unlock()
}

func (h *FeedHub) IsBurstMode() bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.burstMode
}

func (h *FeedHub) RecordFeedEvent(feedID string, connected bool, detail string, incMsg bool) {
	now := time.Now()
	h.mu.Lock()
	st, ok := h.statuses[feedID]
	if ok {
		st.Connected = connected
		if detail != "" {
			st.Detail = detail
		}
		if incMsg {
			st.MessageCount++
			st.LastEventAt = &now
		}
	}
	h.mu.Unlock()
}

func (h *FeedHub) GetStatuses() []models.FeedStatus {
	order := []string{"tree_news_ws", "sec_edgar_8k", "faireconomy_cal", "yahoo_rss", "change_diff", "webhook", "alpaca_ws"}
	h.mu.RLock()
	defer h.mu.RUnlock()
	out := make([]models.FeedStatus, 0, len(h.statuses))
	for _, id := range order {
		if st, ok := h.statuses[id]; ok {
			cp := *st
			out = append(out, cp)
		}
	}
	return out
}

func (h *FeedHub) Start(ctx context.Context) {
	// 1. Initial backfill + persistent WebSocket for Tree News (Free Public WS)
	go func() {
		h.PollTreeNewsREST(ctx, 12)
		h.runTreeNewsWS(ctx)
	}()

	// 2. SEC EDGAR Official Form 8-K Live Poller (18s normal / 4s during event burst)
	go func() {
		h.PollSECEdgar8K(ctx)
		for {
			wait := 18 * time.Second
			if h.IsBurstMode() {
				wait = 4 * time.Second
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(wait):
				h.PollSECEdgar8K(ctx)
			}
		}
	}()

	// 3. Yahoo Finance Tracked Equity RSS Stream (35s normal / 8s during event burst)
	go func() {
		h.PollYahooEquityRSS(ctx)
		for {
			wait := 35 * time.Second
			if h.IsBurstMode() {
				wait = 8 * time.Second
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(wait):
				h.PollYahooEquityRSS(ctx)
			}
		}
	}()

	// 4. Optional Alpaca Free News WebSocket (if free Paper Key configured)
	if h.alpacaKey != "" && h.alpacaSecret != "" {
		go h.runAlpacaNewsWS(ctx)
	}
}

func (h *FeedHub) dispatch(ev models.LiveNewsEvent) {
	if ev.ID == "" {
		sum := sha1.Sum([]byte(ev.Source + "|" + ev.Title))
		ev.ID = ev.Source + "-" + hex.EncodeToString(sum[:8])
	}
	h.mu.Lock()
	if _, seen := h.seenIDs[ev.ID]; seen {
		h.mu.Unlock()
		return
	}
	h.seenIDs[ev.ID] = time.Now()
	if len(h.seenIDs) > 1500 {
		cutoff := time.Now().Add(-6 * time.Hour)
		for k, ts := range h.seenIDs {
			if ts.Before(cutoff) {
				delete(h.seenIDs, k)
			}
		}
	}
	h.mu.Unlock()

	if h.onNews != nil {
		h.onNews(ev)
	}
}

// ==================== 1. TREE NEWS FREE WEBSOCKET & REST ====================

func (h *FeedHub) PollTreeNewsREST(ctx context.Context, limit int) {
	if limit <= 0 {
		limit = 10
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("https://news.treeofalpha.com/api/news?limit=%d", limit), nil)
	if err != nil {
		return
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; PrismTradeQuant/2.0)")
	resp, err := h.httpClient.Do(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return
	}
	var items []treeNewsMsg
	if err := json.NewDecoder(resp.Body).Decode(&items); err != nil {
		return
	}
	for i := len(items) - 1; i >= 0; i-- {
		if ev, ok := convertTreeNews(items[i]); ok {
			h.RecordFeedEvent("tree_news_ws", true, "Tree News 实时流已连接", true)
			h.dispatch(ev)
		}
	}
}

type treeNewsMsg struct {
	ID     string `json:"_id"`
	Title  string `json:"title"`
	Body   string `json:"body"`
	Source string `json:"source"`
	URL    string `json:"url"`
	Link   string `json:"link"`
	Time   int64  `json:"time"`
}

func (h *FeedHub) runTreeNewsWS(ctx context.Context) {
	dialer := websocket.Dialer{HandshakeTimeout: 8 * time.Second}
	backoff := 3 * time.Second
	for {
		select {
		case <-ctx.Done():
			return
		default:
		}

		conn, _, err := dialer.DialContext(ctx, "wss://news.treeofalpha.com/ws", nil)
		if err != nil {
			h.RecordFeedEvent("tree_news_ws", false, "重连等待中: "+err.Error(), false)
			select {
			case <-ctx.Done():
				return
			case <-time.After(backoff):
				if backoff < 30*time.Second {
					backoff *= 2
				}
				continue
			}
		}

		backoff = 3 * time.Second
		h.RecordFeedEvent("tree_news_ws", true, "wss://news.treeofalpha.com/ws 实时推送中", false)

		for {
			_ = conn.SetReadDeadline(time.Now().Add(90 * time.Second))
			_, payload, rErr := conn.ReadMessage()
			if rErr != nil {
				_ = conn.Close()
				h.RecordFeedEvent("tree_news_ws", false, "连接断开，准备自动重连", false)
				break
			}
			var msg treeNewsMsg
			if json.Unmarshal(payload, &msg) == nil && strings.TrimSpace(msg.Title) != "" {
				if ev, ok := convertTreeNews(msg); ok {
					h.RecordFeedEvent("tree_news_ws", true, "wss://news.treeofalpha.com/ws 实时推送中", true)
					h.dispatch(ev)
				}
			}
		}
	}
}

func convertTreeNews(m treeNewsMsg) (models.LiveNewsEvent, bool) {
	title := strings.TrimSpace(m.Title)
	body := strings.TrimSpace(strings.ReplaceAll(m.Body, "\n", " "))
	if title == "" && body == "" {
		return models.LiveNewsEvent{}, false
	}
	displayTitle := title
	if body != "" && (title == "" || strings.Contains(title, "(@") || len(title) < 42) {
		if title != "" {
			displayTitle = title + ": " + body
		} else {
			displayTitle = body
		}
	}
	pub := time.Now()
	if m.Time > 0 {
		pub = time.UnixMilli(m.Time)
	}
	link := m.URL
	if link == "" {
		link = m.Link
	}
	syms, sent, urg := AnalyzeNewsText(displayTitle, body)
	id := "tree-" + m.ID
	if m.ID == "" {
		sum := sha1.Sum([]byte(displayTitle))
		id = "tree-" + hex.EncodeToString(sum[:8])
	}
	return models.LiveNewsEvent{
		ID:          id,
		Source:      "tree_news_ws",
		Title:       truncateStr(displayTitle, 260),
		Summary:     truncateStr(body, 320),
		URL:         link,
		Symbols:     syms,
		Sentiment:   sent,
		Urgency:     urg,
		PublishedAt: pub,
		ReceivedAt:  time.Now(),
	}, true
}

// ==================== 2. SEC EDGAR OFFICIAL 8-K STREAM ====================

var trackedSECCompanies = map[string]string{
	"NVIDIA":        "NVDA/USDT",
	"TESLA":         "TSLA/USDT",
	"APPLE INC":     "AAPL/USDT",
	"MICROSOFT":     "MSFT/USDT",
	"COINBASE":      "COIN/USDT",
	"MICROSTRATEGY": "MSTR/USDT",
	"STRATEGY INC":  "MSTR/USDT",
	"META PLATFORM": "META/USDT",
	"AMAZON.COM":    "AMZN/USDT",
	"MARVELL":       "NVDA/USDT",
}

func (h *FeedHub) PollSECEdgar8K(ctx context.Context) {
	endpoint := "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&owner=include&count=40&output=atom"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return
	}
	// SEC EDGAR requires a descriptive User-Agent with contact email
	req.Header.Set("User-Agent", "PrismTradeQuant/2.0 (ops@prismtrade.io)")
	resp, err := h.httpClient.Do(req)
	if err != nil {
		h.RecordFeedEvent("sec_edgar_8k", false, "SEC EDGAR 连接超时", false)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		h.RecordFeedEvent("sec_edgar_8k", false, fmt.Sprintf("SEC HTTP %d", resp.StatusCode), false)
		return
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 512*1024))
	if err != nil {
		return
	}
	// Strip ISO-8859-1 declaration so Go's UTF-8 xml decoder handles SEC Atom cleanly
	xmlStr := strings.Replace(string(raw), `encoding="ISO-8859-1"`, `encoding="UTF-8"`, 1)

	var feed struct {
		Updated string `xml:"updated"`
		Entries []struct {
			Title   string `xml:"title"`
			ID      string `xml:"id"`
			Updated string `xml:"updated"`
			Summary string `xml:"summary"`
			Link    struct {
				Href string `xml:"href,attr"`
			} `xml:"link"`
		} `xml:"entry"`
	}
	if err := xml.Unmarshal([]byte(xmlStr), &feed); err != nil {
		return
	}

	h.RecordFeedEvent("sec_edgar_8k", true, fmt.Sprintf("SEC 8-K 实时监听正常 (%d 条最新申报)", len(feed.Entries)), false)
	kept := 0
	for _, entry := range feed.Entries {
		upperTitle := strings.ToUpper(entry.Title)
		upperSum := strings.ToUpper(entry.Summary)
		matchedSyms := []string{}
		for nameKey, cexSym := range trackedSECCompanies {
			if strings.Contains(upperTitle, nameKey) {
				matchedSyms = append(matchedSyms, cexSym)
			}
		}
		isItem202 := strings.Contains(upperSum, "2.02") || strings.Contains(upperSum, "RESULTS OF OPERATIONS")
		if len(matchedSyms) == 0 && !isItem202 && kept >= 3 {
			continue
		}
		kept++
		urg := "normal"
		if len(matchedSyms) > 0 {
			urg = "critical"
		} else if isItem202 {
			urg = "high"
		}
		pub := time.Now()
		if t, pErr := time.Parse(time.RFC3339, entry.Updated); pErr == nil {
			pub = t
		}
		sumID := sha1.Sum([]byte(entry.ID + entry.Title))
		ev := models.LiveNewsEvent{
			ID:          "sec8k-" + hex.EncodeToString(sumID[:8]),
			Source:      "sec_edgar_8k",
			Title:       "[SEC 8-K] " + truncateStr(strings.TrimSpace(entry.Title), 220),
			Summary:     truncateStr(stripHTMLTags(entry.Summary), 280),
			URL:         entry.Link.Href,
			Symbols:     matchedSyms,
			Sentiment:   "neutral",
			Urgency:     urg,
			PublishedAt: pub,
			ReceivedAt:  time.Now(),
		}
		h.RecordFeedEvent("sec_edgar_8k", true, "SEC 8-K 实时监听正常", true)
		h.dispatch(ev)
	}
}

// ==================== 3. YAHOO FINANCE EQUITY RSS ====================

func (h *FeedHub) PollYahooEquityRSS(ctx context.Context) {
	endpoint := "https://feeds.finance.yahoo.com/rss/2.0/headline?s=NVDA,TSLA,AAPL,MSFT,COIN,MSTR,QQQ,SPY&region=US&lang=en-US"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36")
	resp, err := h.httpClient.Do(req)
	if err != nil {
		h.RecordFeedEvent("yahoo_rss", false, "Yahoo RSS 超时", false)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return
	}
	var rss struct {
		Channel struct {
			Items []struct {
				Title       string `xml:"title"`
				Description string `xml:"description"`
				Link        string `xml:"link"`
				GUID        string `xml:"guid"`
				PubDate     string `xml:"pubDate"`
			} `xml:"item"`
		} `xml:"channel"`
	}
	if err := xml.NewDecoder(resp.Body).Decode(&rss); err != nil {
		return
	}

	h.RecordFeedEvent("yahoo_rss", true, fmt.Sprintf("美股 8 标的 RSS 正常 (%d 条)", len(rss.Channel.Items)), false)
	maxItems := 8
	if len(rss.Channel.Items) < maxItems {
		maxItems = len(rss.Channel.Items)
	}
	for i := 0; i < maxItems; i++ {
		item := rss.Channel.Items[i]
		title := strings.TrimSpace(item.Title)
		if title == "" {
			continue
		}
		pub := time.Now()
		if t, err := time.Parse(time.RFC1123Z, item.PubDate); err == nil {
			pub = t
		} else if t, err := time.Parse(time.RFC1123, item.PubDate); err == nil {
			pub = t
		}
		syms, sent, urg := AnalyzeNewsText(title, item.Description)
		sumID := sha1.Sum([]byte(item.GUID + title))
		h.RecordFeedEvent("yahoo_rss", true, "美股 8 标的 RSS 正常", true)
		h.dispatch(models.LiveNewsEvent{
			ID:          "yrss-" + hex.EncodeToString(sumID[:8]),
			Source:      "yahoo_rss",
			Title:       truncateStr(title, 240),
			Summary:     truncateStr(stripHTMLTags(item.Description), 260),
			URL:         item.Link,
			Symbols:     syms,
			Sentiment:   sent,
			Urgency:     urg,
			PublishedAt: pub,
			ReceivedAt:  time.Now(),
		})
	}
}

// ==================== 4. OPTIONAL ALPACA FREE NEWS WEBSOCKET ====================

func (h *FeedHub) runAlpacaNewsWS(ctx context.Context) {
	dialer := websocket.Dialer{HandshakeTimeout: 8 * time.Second}
	for {
		select {
		case <-ctx.Done():
			return
		default:
		}
		conn, _, err := dialer.DialContext(ctx, "wss://stream.data.alpaca.markets/v1beta1/news", nil)
		if err != nil {
			h.RecordFeedEvent("alpaca_ws", false, "连接失败: "+err.Error(), false)
			select {
			case <-ctx.Done():
				return
			case <-time.After(15 * time.Second):
				continue
			}
		}
		_ = conn.WriteJSON(map[string]string{
			"action": "auth",
			"key":    h.alpacaKey,
			"secret": h.alpacaSecret,
		})
		_ = conn.WriteJSON(map[string]any{
			"action": "subscribe",
			"news":   []string{"NVDA", "TSLA", "AAPL", "MSFT", "COIN", "MSTR", "QQQ", "SPY"},
		})
		h.RecordFeedEvent("alpaca_ws", true, "Alpaca Fiscal.ai 实时新闻流已连接", false)

		for {
			_, payload, rErr := conn.ReadMessage()
			if rErr != nil {
				_ = conn.Close()
				h.RecordFeedEvent("alpaca_ws", false, "Alpaca WS 断开重连中", false)
				break
			}
			var msgs []struct {
				T        string   `json:"T"`
				ID       int64    `json:"id"`
				Headline string   `json:"headline"`
				Summary  string   `json:"summary"`
				URL      string   `json:"url"`
				Symbols  []string `json:"symbols"`
			}
			if json.Unmarshal(payload, &msgs) == nil {
				for _, m := range msgs {
					if m.T != "n" || m.Headline == "" {
						continue
					}
					syms, sent, urg := AnalyzeNewsText(m.Headline, m.Summary)
					for _, s := range m.Symbols {
						cex := strings.ToUpper(s) + "/USDT"
						if !containsStr(syms, cex) {
							syms = append(syms, cex)
						}
					}
					h.RecordFeedEvent("alpaca_ws", true, "Alpaca Fiscal.ai 实时推送中", true)
					h.dispatch(models.LiveNewsEvent{
						ID:          fmt.Sprintf("alpaca-%d", m.ID),
						Source:      "alpaca_ws",
						Title:       truncateStr(m.Headline, 240),
						Summary:     truncateStr(m.Summary, 260),
						URL:         m.URL,
						Symbols:     syms,
						Sentiment:   sent,
						Urgency:     urg,
						PublishedAt: time.Now(),
						ReceivedAt:  time.Now(),
					})
				}
			}
		}
	}
}

// ==================== NLP SYMBOL, SENTIMENT & URGENCY CLASSIFIER ====================

var symbolKeywords = map[string]string{
	"BITCOIN": "BTC/USDT", "BTC": "BTC/USDT",
	"ETHEREUM": "ETH/USDT", "ETH": "ETH/USDT",
	"SOLANA": "SOL/USDT", "SOL": "SOL/USDT",
	"BNB":    "BNB/USDT",
	"NVIDIA": "NVDA/USDT", "NVDA": "NVDA/USDT",
	"TESLA": "TSLA/USDT", "TSLA": "TSLA/USDT",
	"APPLE": "AAPL/USDT", "AAPL": "AAPL/USDT",
	"MICROSOFT": "MSFT/USDT", "MSFT": "MSFT/USDT",
	"COINBASE": "COIN/USDT", "COIN": "COIN/USDT",
	"MICROSTRATEGY": "MSTR/USDT", "MSTR": "MSTR/USDT",
	"NASDAQ": "QQQ/USDT", "QQQ": "QQQ/USDT",
	"S&P 500": "SPY/USDT", "SPY": "SPY/USDT",
}

func AnalyzeNewsText(title, body string) (symbols []string, sentiment, urgency string) {
	combined := strings.ToUpper(title + " " + body)
	symSet := map[string]bool{}
	for kw, sym := range symbolKeywords {
		if containsWord(combined, kw) {
			symSet[sym] = true
		}
	}

	macroUrgent := []string{"CPI", "FOMC", "FED ", "POWELL", "NON-FARM", "PAYROLL", "UNEMPLOYMENT", "PCE", "ISM ", "JOLTS", "RATE CUT", "RATE HIKE", "TARIFF", "8-K"}
	isMacro := false
	for _, kw := range macroUrgent {
		if strings.Contains(combined, kw) {
			isMacro = true
			symSet["BTC/USDT"] = true
			symSet["QQQ/USDT"] = true
			break
		}
	}

	for s := range symSet {
		symbols = append(symbols, s)
	}

	bullWords := []string{"BEAT", "BEATS", "SURGE", "SOARS", "RAISES GUIDANCE", "HIGHER THAN EXPECTED", "RATE CUT", "APPROVAL", "APPROVED", "RALLY", "STRONG DEMAND", "RECORD REVENUE", "UPGRADE", "BUYBACK", "COOLING INFLATION"}
	bearWords := []string{"MISS", "MISSES", "PLUNGE", "SLUMP", "CUTS GUIDANCE", "LOWER THAN EXPECTED", "RATE HIKE", "HOTTER CPI", "LAWSUIT", "SEC SUES", "HACK", "EXPLOIT", "DOWNGRADE", "BANKRUPT", "RECESSION", "TARIFF HIKE"}

	bullHits, bearHits := 0, 0
	for _, w := range bullWords {
		if strings.Contains(combined, w) {
			bullHits++
		}
	}
	for _, w := range bearWords {
		if strings.Contains(combined, w) {
			bearHits++
		}
	}
	sentiment = "neutral"
	if bullHits > bearHits {
		sentiment = "bullish"
	} else if bearHits > bullHits {
		sentiment = "bearish"
	}

	urgency = "normal"
	if isMacro || strings.Contains(combined, "EARNINGS") || strings.Contains(combined, "EPS") || strings.Contains(combined, "GUIDANCE") {
		urgency = "high"
	}
	if (isMacro || strings.Contains(combined, "EARNINGS") || strings.Contains(combined, "8-K")) && (bullHits > 0 || bearHits > 0) {
		urgency = "critical"
	}
	return symbols, sentiment, urgency
}

func containsWord(text, kw string) bool {
	if len(kw) >= 5 {
		return strings.Contains(text, kw)
	}
	// Short tickers like BTC, ETH, SOL, COIN require token boundaries to avoid false matches
	return strings.Contains(text, " "+kw+" ") ||
		strings.Contains(text, "$"+kw) ||
		strings.Contains(text, "("+kw+")") ||
		strings.HasPrefix(text, kw+" ") ||
		strings.HasSuffix(text, " "+kw)
}

func stripHTMLTags(s string) string {
	var b strings.Builder
	inTag := false
	for _, r := range s {
		if r == '<' {
			inTag = true
			continue
		}
		if r == '>' {
			inTag = false
			b.WriteRune(' ')
			continue
		}
		if !inTag {
			b.WriteRune(r)
		}
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

func truncateStr(s string, maxLen int) string {
	r := []rune(s)
	if len(r) <= maxLen {
		return s
	}
	return string(r[:maxLen]) + "…"
}

func containsStr(list []string, target string) bool {
	for _, x := range list {
		if strings.EqualFold(x, target) {
			return true
		}
	}
	return false
}

var _ = log.Printf
