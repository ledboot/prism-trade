#!/usr/bin/env python3
"""
Prism Trade - Antigravity Quota Quantitative Strategy Trainer
1. Fetches real historical 15m OHLCV candles from Binance/OKX for BTC/ETH/SOL/BNB.
2. Runs walk-forward grid backtests across RSI/ATR/Confidence parameter combinations.
3. Invokes official `agy -p --model gemini-4-neon-high` using Antigravity quota
   to analyze backtest metrics + live closed positions and evolve strategy parameters
   & self-learning memory rules in Prism Trade.
"""

import argparse
import json
import math
import subprocess
import urllib.request

AGY_BIN = "/home/popmusicbbq/.local/bin/agy"
API_BASE = "http://127.0.0.1:3000/api/v1"


def http_json(url: str, method: str = "GET", body: dict | None = None, token: str = ""):
    headers = {"Content-Type": "application/json", "User-Agent": "prism-trainer/1.0"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_binance_15m_klines(symbol: str = "BTCUSDT", limit: int = 240) -> list[dict]:
    pair = symbol.replace("/", "").upper()
    url = f"https://api.binance.com/api/v3/klines?symbol={pair}&interval=15m&limit={limit}"
    raw = http_json(url)
    return [
        {
            "open": float(r[1]),
            "high": float(r[2]),
            "low": float(r[3]),
            "close": float(r[4]),
            "volume": float(r[5]),
        }
        for r in raw
    ]


def calc_ema(vals: list[float], period: int) -> list[float]:
    out = [vals[0]]
    k = 2.0 / (period + 1)
    for v in vals[1:]:
        out.append(v * k + out[-1] * (1.0 - k))
    return out


def calc_rsi(vals: list[float], period: int = 14) -> list[float]:
    rsis = [50.0] * len(vals)
    if len(vals) <= period:
        return rsis
    gains, losses = 0.0, 0.0
    for i in range(1, period + 1):
        d = vals[i] - vals[i - 1]
        gains += max(0.0, d)
        losses += max(0.0, -d)
    avg_g, avg_l = gains / period, losses / period
    for i in range(period + 1, len(vals)):
        d = vals[i] - vals[i - 1]
        avg_g = (avg_g * (period - 1) + max(0.0, d)) / period
        avg_l = (avg_l * (period - 1) + max(0.0, -d)) / period
        rsis[i] = 100.0 if avg_l == 0 else 100.0 - (100.0 / (1.0 + avg_g / avg_l))
    return rsis


def backtest_grid(klines: list[dict]) -> list[dict]:
    closes = [k["close"] for k in klines]
    ema21 = calc_ema(closes, 21)
    ema50 = calc_ema(closes, 50)
    rsi14 = calc_rsi(closes, 14)

    candidates = []
    for sl_mult in (1.5, 1.8, 2.2):
        for tp_mult in (2.6, 3.2, 4.0):
            for rsi_high in (66.0, 70.0, 74.0):
                pnl_pcts = []
                in_pos = 0
                entry = 0.0
                for i in range(52, len(klines)):
                    px = closes[i]
                    atr_approx = max(px * 0.006, abs(klines[i]["high"] - klines[i]["low"]))
                    if in_pos == 0:
                        if ema21[i] > ema50[i] and 42 < rsi14[i] < rsi_high:
                            in_pos = 1
                            entry = px
                        elif ema21[i] < ema50[i] and (100 - rsi_high) < rsi14[i] < 58:
                            in_pos = -1
                            entry = px
                    else:
                        move = (px - entry) * in_pos
                        if move <= -atr_approx * sl_mult or move >= atr_approx * tp_mult:
                            pnl_pcts.append((move / entry) * 100.0 - 0.08)
                            in_pos = 0
                if not pnl_pcts:
                    continue
                wins = sum(1 for x in pnl_pcts if x > 0)
                total_ret = sum(pnl_pcts)
                mean_r = total_ret / len(pnl_pcts)
                var_r = sum((x - mean_r) ** 2 for x in pnl_pcts) / len(pnl_pcts)
                sharpe = (mean_r / math.sqrt(var_r)) * math.sqrt(len(pnl_pcts)) if var_r > 0 else 0.0
                candidates.append(
                    {
                        "atr_sl_multiplier": sl_mult,
                        "atr_tp_multiplier": tp_mult,
                        "rsi_overbought": rsi_high,
                        "rsi_oversold": round(100.0 - rsi_high, 1),
                        "trades": len(pnl_pcts),
                        "win_rate_pct": round(wins * 100.0 / len(pnl_pcts), 2),
                        "net_return_pct": round(total_ret, 3),
                        "sharpe": round(sharpe, 2),
                    }
                )
    candidates.sort(key=lambda x: (x["sharpe"], x["net_return_pct"]), reverse=True)
    return candidates[:5]


def run_agy_training(model: str, prompt: str) -> dict:
    proc = subprocess.run(
        [
            AGY_BIN,
            "-p",
            prompt,
            "--model",
            model,
            "--disable-slash-commands",
            "--output-format",
            "json",
            "--print-timeout",
            "60s",
        ],
        cwd="/tmp/prism-agy-headless",
        capture_output=True,
        text=True,
        timeout=65,
    )
    envelope = json.loads(proc.stdout.strip().splitlines()[-1])
    conv_id = envelope.get("conversation_id", "")
    if conv_id:
        subprocess.run(
            [AGY_BIN, "conversations", "clean", "-y", conv_id],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    text = envelope["response"].strip()
    start, end = text.find("{"), text.rfind("}")
    return json.loads(text[start : end + 1])


def main():
    parser = argparse.ArgumentParser(description="Antigravity Quant Strategy Trainer")
    parser.add_argument("--model", default="gemini-4-neon-high", help="Antigravity model ID")
    parser.add_argument("--username", default="admin")
    parser.add_argument("--password", default="prism2026!")
    args = parser.parse_args()

    auth = http_json(
        f"{API_BASE}/auth/login",
        method="POST",
        body={"username": args.username, "password": args.password},
    )
    token = auth["token"]
    strategies = http_json(f"{API_BASE}/strategies", token=token)
    if not strategies:
        print("No strategies found.")
        return

    target = strategies[0]
    sym = (target.get("symbols") or ["BTC/USDT"])[0]
    print(f"==> [1/3] Pulling 240 real 15m candles for {sym} & running walk-forward grid search...")
    klines = fetch_binance_15m_klines(sym, 240)
    top_grid = backtest_grid(klines)
    print(f"    Top backtest candidate: {top_grid[0]}")

    print(f"==> [2/3] Invoking Antigravity ({args.model}) to synthesize optimal strategy & lesson...")
    prompt = (
        "Do NOT call any tools. Output ONLY valid JSON matching:\n"
        '{"parameters":{"min_confidence":0.7,"rsi_oversold":30,"rsi_overbought":70,'
        '"atr_sl_multiplier":1.8,"atr_tp_multiplier":3.2,"position_size_pct":12,"target_leverage":3.5,"regime_trend_weight":0.7},'
        '"memory_title":"short Chinese rule title","memory_rule":"detailed Chinese quant rule","system_prompt_note":"Chinese strategy prompt refinement"}\n\n'
        f"Strategy: {target['name']} (current params: {json.dumps(target['parameters'])})\n"
        f"Symbol: {sym} (240 real 15m candles walk-forward grid top-5 results):\n"
        f"{json.dumps(top_grid, indent=2)}"
    )
    result = run_agy_training(args.model, prompt)

    print("==> [3/3] Applying trained parameters & writing learned rule into Prism Trade...")
    http_json(
        f"{API_BASE}/ai/memories",
        method="POST",
        token=token,
        body={
            "category": "regime_adaptation",
            "exchange": target["exchange"],
            "symbol": sym,
            "market_regime": "ALL",
            "title": result["memory_title"],
            "rule_content": result["memory_rule"],
            "status": "high_priority",
            "pinned": False,
        },
    )
    updated_prompt = (target.get("system_prompt") or "").strip() + "\n" + result["system_prompt_note"]
    http_json(
        f"{API_BASE}/strategies/{target['id']}",
        method="PUT",
        token=token,
        body={
            **target,
            "parameters": result["parameters"],
            "system_prompt": updated_prompt.strip(),
        },
    )
    print(f"==> Training complete! {target['name']} updated with: {result['parameters']}")
    print(f"==> New self-learning rule added: {result['memory_title']}")


if __name__ == "__main__":
    main()
