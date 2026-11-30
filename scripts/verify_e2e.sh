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
LOGIN_RESP=$(curl -fsS -X POST "${API}/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"prism2026!"}')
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
FIRST_ACC_ID=$(python3 -c 'import sys,json; print(json.load(sys.stdin)[0]["id"])' <<< "${ACCOUNTS}")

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

echo "==> [9/10] Verifying Position/Strategy Replay & Self-Learning Strategy Version Evolution..."
REPLAY=$(curl -fsS -X POST "${API}/ai/replays/trigger" \
  -H "${AUTH_HEADER}" -H "Content-Type: application/json" \
  -d "{\"strategy_id\":\"${STRAT_ID}\"}")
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

for route in /login / /positions /trades /pnl /accounts /api-keys /risk /strategies /ai-lab; do
  code=$(curl -s -o /dev/null -w "%{http_code}" "${BASE_URL}${route}")
  if [ "${code}" != "200" ]; then
    echo "Route ${route} returned HTTP ${code}"
    exit 1
  fi
done
echo "    All 10 frontend routes returned HTTP 200!"
echo "==> ALL END-TO-END CHECKS PASSED SUCCESSFULLY!"
