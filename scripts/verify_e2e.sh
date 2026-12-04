#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:-http://127.0.0.1:3000}"
API="${BASE_URL}/api/v1"

echo "==> [1/10] Waiting for Next.js & Golang Engine (${API}/health)..."
for _ in {1..15}; do
  if HEALTH=$(curl -fsS "${API}/health" 2>/dev/null); then
    break
  fi
  sleep 1
done
HEALTH=$(curl -fsS "${API}/health")
echo "    Health: ${HEALTH}"

echo "==> [2/10] Authenticating admin operator..."
ADMIN_USERNAME="${ADMIN_USERNAME:-admin}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-prism2026!}"
LOGIN_PAYLOAD=$(ADMIN_USERNAME="${ADMIN_USERNAME}" ADMIN_PASSWORD="${ADMIN_PASSWORD}" python3 -c 'import json, os; print(json.dumps({"username": os.environ["ADMIN_USERNAME"], "password": os.environ["ADMIN_PASSWORD"]}))')
LOGIN_RESP=$(curl -fsS -X POST "${API}/auth/login" \
  -H "Content-Type: application/json" \
  -d "${LOGIN_PAYLOAD}")
TOKEN=$(python3 -c 'import sys,json; print(json.load(sys.stdin)["token"])' <<< "${LOGIN_RESP}")
AUTH_HEADER="Authorization: Bearer ${TOKEN}"
echo "    JWT acquired (${#TOKEN} chars)"

echo "==> [3/10] Verifying Overview & 6 CEX Breakdown (Binance, OKX, Upbit, Gate, Bybit, Bitget)..."
OVERVIEW=$(curl -fsS "${API}/overview" -H "${AUTH_HEADER}")
python3 -c '
import sys, json
d = json.load(sys.stdin)
exchanges = {x["exchange"] for x in d["exchange_breakdown"]}
required = {"binance", "okx", "upbit", "gate", "bybit", "bitget"}
assert required.issubset(exchanges), f"Missing exchanges: {required - exchanges}"
eq = d["total_equity_usd"]
rules = d["active_learning_rules"]
print(f"    Total Equity: ${eq:,.2f} | Exchanges: {sorted(exchanges)} | Learning Rules: {rules}")
' <<< "${OVERVIEW}"

echo "==> [4/10] Verifying Market Klines & Indicators Engine..."
KLINES=$(curl -fsS "${API}/market/klines?exchange=okx&symbol=BTC/USDT" -H "${AUTH_HEADER}")
python3 -c '
import sys, json
d = json.load(sys.stdin)
assert len(d["klines"]) >= 50
ind = d["indicators"]
px, rsi, reg = ind["last_price"], ind["rsi_14"], ind["market_regime"]
print(f"    OKX BTC/USDT Price=${px} RSI14={rsi} Regime={reg}")
' <<< "${KLINES}"

echo "==> [5/10] Verifying Accounts & Encrypted Exchange API Key Verification..."
KEYS=$(curl -fsS "${API}/api-keys" -H "${AUTH_HEADER}")
FIRST_KEY_ID=$(python3 -c 'import sys,json; print(json.load(sys.stdin)[0]["id"])' <<< "${KEYS}")
VERIFY_RES=$(curl -fsS -X POST "${API}/api-keys/${FIRST_KEY_ID}/verify" -H "${AUTH_HEADER}")
echo "    API Key Verification: ${VERIFY_RES}"

ACCOUNTS=$(curl -fsS "${API}/accounts" -H "${AUTH_HEADER}")
RISK_CFGS=$(curl -fsS "${API}/risk/configs" -H "${AUTH_HEADER}")
FIRST_ACC_ID=$(python3 -c '
import sys, json, datetime
accs = json.loads(sys.argv[1])
rcfgs = {r["account_id"]: r for r in json.loads(sys.argv[2])}
now = datetime.datetime.now(datetime.timezone.utc)
for a in accs:
    if a.get("status") != "active" or a.get("trading_halted"):
        continue
    rc = rcfgs.get(a["id"], {})
    cd = rc.get("cooldown_until")
    if cd:
        try:
            if datetime.datetime.fromisoformat(cd.replace("Z", "+00:00")) > now:
                continue
        except Exception:
            pass
    if a.get("open_positions", 0) < rc.get("max_open_positions", 99):
        print(a["id"])
        sys.exit(0)
print(accs[0]["id"])
' "${ACCOUNTS}" "${RISK_CFGS}")

echo "==> [6/10] Verifying Pre-Trade Risk Engine blocks oversized order..."
HTTP_CODE=$(curl -s -o /tmp/prism_risk_block.json -w "%{http_code}" -X POST "${API}/orders" \
  -H "${AUTH_HEADER}" -H "Content-Type: application/json" \
  -d "{\"account_id\":\"${FIRST_ACC_ID}\",\"symbol\":\"BTC/USDT\",\"side\":\"LONG\",\"leverage\":5,\"notional_usd\":999999}")
if [ "${HTTP_CODE}" != "422" ]; then
  echo "Expected HTTP 422 for oversized order, got ${HTTP_CODE}"
  cat /tmp/prism_risk_block.json
  exit 1
fi
echo "    Oversized order properly blocked (HTTP 422): $(cat /tmp/prism_risk_block.json)"

echo "==> [7/10] Verifying Order Execution -> Position -> SL/TP Protection -> Close -> Trade History..."
ORDER_RES=$(curl -fsS -X POST "${API}/orders" \
  -H "${AUTH_HEADER}" -H "Content-Type: application/json" \
  -d "{\"account_id\":\"${FIRST_ACC_ID}\",\"symbol\":\"ETH/USDT\",\"side\":\"LONG\",\"leverage\":2,\"notional_usd\":1500,\"notes\":\"E2E Verification Trade\"}")
POS_ID=$(python3 -c 'import sys,json; print(json.load(sys.stdin)["position"]["id"])' <<< "${ORDER_RES}")
echo "    Opened Position ID: ${POS_ID}"

curl -fsS -X PUT "${API}/positions/${POS_ID}/protection" \
  -H "${AUTH_HEADER}" -H "Content-Type: application/json" \
  -d '{"stop_loss":2900,"take_profit":3600,"trailing_stop_pct":1.5}' >/dev/null
echo "    Updated Position SL/TP/TrailingStop protection"

CLOSE_RES=$(curl -fsS -X POST "${API}/positions/${POS_ID}/close" \
  -H "${AUTH_HEADER}" -H "Content-Type: application/json" \
  -d '{"reason":"E2E Test Close for Replay"}')
echo "    Closed Position cleanly"

echo "==> [8/10] Verifying AI Strategy Decision Execution..."
STRATS=$(curl -fsS "${API}/strategies" -H "${AUTH_HEADER}")
STRAT_ID=$(python3 -c 'import sys,json; print(json.load(sys.stdin)[0]["id"])' <<< "${STRATS}")
VER_BEFORE=$(python3 -c 'import sys,json; print(json.load(sys.stdin)[0]["current_version"])' <<< "${STRATS}")
DECISION=$(curl -fsS -X POST "${API}/strategies/${STRAT_ID}/decide" \
  -H "${AUTH_HEADER}" -H "Content-Type: application/json" -d '{"symbol":"BTC/USDT"}')
python3 -c '
import sys, json
d = json.load(sys.stdin)
act, conf, mems = d["action"], d["confidence"], len(d["applied_memory_ids"])
print(f"    AI Decision: action={act} conf={conf} memories_used={mems}")
' <<< "${DECISION}"

echo "==> [9/13] Verifying Position/Strategy Replay & Self-Learning Strategy Version Evolution..."
REPLAY=$(curl -fsS -X POST "${API}/ai/replays/trigger" \
  -H "${AUTH_HEADER}" -H "Content-Type: application/json" \
  -d "{\"strategy_id\":\"${STRAT_ID}\",\"position_ids\":[\"${POS_ID}\"]}")
python3 -c '
import sys, json
r = json.load(sys.stdin)
grade, cnt, lessons, ev = r["overall_grade"], r["trades_count"], r["lessons_extracted"], r["evolved_strategy_version"]
print(f"    Replay Report: grade={grade} trades={cnt} lessons_extracted={lessons} evolved_to_v={ev}")
assert ev > int(sys.argv[1]), f"Expected strategy version to evolve beyond {sys.argv[1]}, got {ev}"
' "${VER_BEFORE}" <<< "${REPLAY}"

echo "==> [10/10] Verifying PnL Analytics & all Next.js UI routes return HTTP 200..."
PNL=$(curl -fsS "${API}/pnl" -H "${AUTH_HEADER}")
python3 -c 'import sys,json; d=json.load(sys.stdin); print("    PnL Analytics Net PnL: $%.2f | Daily bars: %d" % (d["net_pnl"], len(d["daily_pnl"])))' <<< "${PNL}"

for route in /login / /positions /trades /pnl /accounts /api-keys /risk /strategies /hft-macro /ai-lab /settings/ai-models; do
  code=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}${route}")
  if [ "${code}" != "200" ]; then
    echo "Route ${route} returned HTTP ${code}"
    exit 1
  fi
done
echo "    All 12 frontend routes returned HTTP 200!"

echo "==> [11/12] Verifying HFT Lead-Lag & CEX US Equity RTH Engine..."
HFT_OV=$(curl -fsS "${API}/hft/overview" -H "${AUTH_HEADER}")
python3 -c '
import sys, json
d = json.load(sys.stdin)
assert len(d["lead_lag_signals"]) > 0, "expected crypto lead-lag signals"
assert len(d["equity_rth_signals"]) > 0, "expected CEX US equity RTH signals"
sess = d["session_state"]
n_ll = len(d["lead_lag_signals"])
n_eq = len(d["equity_rth_signals"])
n_us = len(d["us_equity_quotes"])
print(f"    HFT Overview OK: session={sess} lead_lag={n_ll} equity_rth={n_eq} us_quotes={n_us}")
' <<< "${HFT_OV}"

HFT_SCAN=$(curl -fsS -X POST "${API}/hft/scan" -H "${AUTH_HEADER}" -H "Content-Type: application/json" -d '{"mode":"all","execute":true,"allow_offhours_sim":true}')
python3 -c '
import sys, json
d = json.load(sys.stdin)
ex_cnt = d["executed_count"]
cl_cnt = d["closed_converged"]
n_ll = len(d["lead_lag_signals"])
n_eq = len(d["equity_rth_signals"])
print(f"    HFT Scan OK: executed={ex_cnt} closed_converged={cl_cnt} lead_lag={n_ll} equity_rth={n_eq}")
' <<< "${HFT_SCAN}"

echo "==> [12/13] Verifying Live US Macro (FRED) + Nasdaq Earnings + AI Opportunity Execution..."
MACRO_REF=$(curl -fsS -X POST "${API}/macro/refresh" -H "${AUTH_HEADER}")
python3 -c '
import sys, json
d = json.load(sys.stdin)
ms = d["macro_summary"]
reg, sc = ms["regime"], ms["score"]
fed, y10, vix, nq = ms["fed_funds_rate"], ms["treasury_10y"], ms["vix"], ms["nq_price"]
n_earn = len(d["earnings"])
print(f"    Macro Live Feed OK: regime={reg} score={sc} Fed={fed}% 10Y={y10}% VIX={vix} NQ={nq} earnings={n_earn}")
assert len(ms["indicators"]) >= 5, "expected live FRED/market macro indicators"
assert len(d["earnings"]) >= 5, "expected live Nasdaq earnings events"
' <<< "${MACRO_REF}"

MACRO_AI=$(curl -fsS -X POST "${API}/macro/ai-execute" -H "${AUTH_HEADER}" -H "Content-Type: application/json" -d '{"symbols":["NVDA/USDT","TSLA/USDT","BTC/USDT"],"auto_execute":true,"refresh_first":false}')
python3 -c '
import sys, json
d = json.load(sys.stdin)
n_dec = len(d["decisions"])
ex_cnt = d["executed_count"]
bl_cnt = d["blocked_count"]
print(f"    Macro/Earnings AI Execute OK: decisions={n_dec} executed={ex_cnt} blocked={bl_cnt}")
for dec in d["decisions"]:
    sym, act, conf, exed, rr = dec["symbol"], dec["action"], dec["confidence"], dec["executed"], dec["risk_reason"]
    print(f"      -> {sym}: action={act} conf={conf} executed={exed} risk={rr}")
assert len(d["decisions"]) == 3
' <<< "${MACRO_AI}"

echo "==> [13/13] Verifying Free Real-Time Event Sniper, Pre-Armed Playbook, HFT Spread Guard & Webhook..."
EV_SYNC=$(curl -fsS -X POST "${API}/events/sync-calendar" -H "${AUTH_HEADER}")
python3 -c '
import sys, json
d = json.load(sys.stdin)
sc = d["synced_count"]
n_cat = len(d["catalysts"])
print(f"    Free Calendar Sync OK: synced={sc} total_catalysts={n_cat}")
assert n_cat >= 1, "expected synced free macro/earnings catalysts"
' <<< "${EV_SYNC}"

SCHED_AT=$(python3 -c 'import datetime; print((datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(minutes=15)).strftime("%Y-%m-%dT%H:%M:%SZ"))')
CAT_CREATE=$(curl -fsS -X POST "${API}/events/catalysts" \
  -H "${AUTH_HEADER}" -H "Content-Type: application/json" \
  -d "{\"title\":\"E2E Test US Core CPI Release (02:20)\",\"category\":\"macro\",\"impact\":\"High\",\"symbols\":[\"BTC/USDT\",\"ETH/USDT\"],\"scheduled_at\":\"${SCHED_AT}\",\"pre_arm_minutes\":30,\"grace_minutes\":20,\"forecast_str\":\"2.9%\",\"previous_str\":\"3.0%\",\"auto_execute\":true,\"arm_now\":true}")
CAT_ID=$(python3 -c '
import sys, json
d = json.load(sys.stdin)
pb = d["playbook"]
st = d["state"]
assert st == "ARMED", f"expected ARMED, got {st}"
assert pb is not None and pb["inverted_metric"] is True, "expected inverted CPI playbook"
print(d["id"])
' <<< "${CAT_CREATE}")
echo "    Pre-Armed Catalyst OK: id=${CAT_ID} (state=ARMED, inverted CPI playbook ready)"

EV_OV=$(curl -fsS "${API}/events/overview" -H "${AUTH_HEADER}")
python3 -c '
import sys, json
d = json.load(sys.stdin)
feeds = d["feed_statuses"]
boosts = d["active_spread_boosts"]
n_news = len(d["live_news"])
print(f"    Events Overview OK: feeds={len(feeds)} live_news={n_news} spread_boosts={boosts}")
assert len(feeds) >= 6, "expected 6+ free real-time/diff feeds registered"
assert any(f["id"] == "change_diff" and f["connected"] for f in feeds), "expected change_diff event trigger active"
assert "BTC/USDT" in boosts and boosts["BTC/USDT"] > 1.0, f"expected HFT spread boost on BTC/USDT, got {boosts}"
' <<< "${EV_OV}"

WH_RES=$(curl -fsS -X POST "${API}/events/webhook" \
  -H "Content-Type: application/json" \
  -H "X-Prism-Webhook-Token: ${EVENT_WEBHOOK_TOKEN:-prism-free-webhook-2026}" \
  -d "{\"catalyst_id\":\"${CAT_ID}\",\"title\":\"E2E Webhook: US Core CPI prints 2.5% vs 2.9% expected\",\"symbol\":\"BTC/USDT\",\"actual\":\"2.5%\",\"forecast\":\"2.9%\",\"source\":\"e2e_webhook\"}")
python3 -c '
import sys, json
d = json.load(sys.stdin)
tr = d["trigger_result"]
st, dr, sp, ex = d["status"], tr["direction"], tr["surprise_pct"], d["executed_count"]
print(f"    Inbound Webhook Zero-Latency Execution OK: status={st} dir={dr} surprise={sp:.2f}% executed={ex}")
assert st == "catalyst_triggered", f"expected catalyst_triggered, got {st}"
assert dr == "LONG", f"lower-than-expected CPI should be LONG, got {dr}"
' <<< "${WH_RES}"

# Cleanup synthetic test catalyst
curl -fsS -X DELETE "${API}/events/catalysts/${CAT_ID}" -H "${AUTH_HEADER}" > /dev/null
echo "    Cleaned up E2E test catalyst (${CAT_ID})"

echo "==> ALL END-TO-END CHECKS PASSED SUCCESSFULLY!"
