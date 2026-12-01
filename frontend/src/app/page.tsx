"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
  CartesianGrid,
} from "recharts";
import {
  TrendingUp,
  Wallet,
  Activity,
  Award,
  BrainCircuit,
  ShieldAlert,
  RefreshCw,
  ArrowUpRight,
  Sparkles,
} from "lucide-react";
import {
  apiFetch,
  EXCHANGES,
  formatDateTime,
  formatPct,
  formatPrice,
  formatUSD,
  regimeLabel,
} from "@/lib/api";
import { IndicatorSnapshot, Kline, OverviewSummary, Ticker } from "@/lib/types";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { useTheme } from "@/components/ThemeProvider";

const SYMBOLS = ["BTC/USDT", "ETH/USDT", "SOL/USDT", "BNB/USDT"];

export default function OverviewPage() {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const gridStroke = isLight ? "#e2e8f0" : "#1e293b";
  const tickColor = isLight ? "#475569" : "#64748b";
  const tooltipStyle = {
    backgroundColor: isLight ? "#ffffff" : "#0f172a",
    borderColor: isLight ? "#cbd5e1" : "#334155",
    color: isLight ? "#0f172a" : "#f8fafc",
    borderRadius: "10px",
    fontSize: "12px",
  };
  const [data, setData] = useState<OverviewSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedEx, setSelectedEx] = useState("binance");
  const [selectedSym, setSelectedSym] = useState("BTC/USDT");
  const [klineData, setKlineData] = useState<{
    ticker?: Ticker;
    klines: Kline[];
    indicators: IndicatorSnapshot;
  } | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiFetch<OverviewSummary>("/overview");
      setData(res);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadKlines = useCallback(async () => {
    try {
      const res = await apiFetch<{
        klines: Kline[];
        indicators: IndicatorSnapshot;
      }>(
        `/market/klines?exchange=${selectedEx}&symbol=${encodeURIComponent(
          selectedSym
        )}`
      );
      setKlineData(res);
    } catch (e) {
      console.error(e);
    }
  }, [selectedEx, selectedSym]);

  useEffect(() => {
    loadOverview();
    const t = setInterval(loadOverview, 8000);
    return () => clearInterval(t);
  }, [loadOverview]);

  useEffect(() => {
    loadKlines();
    const t = setInterval(loadKlines, 8000);
    return () => clearInterval(t);
  }, [loadKlines]);

  if (loading && !data) {
    return (
      <div className="flex h-80 items-center justify-center text-sm text-slate-400">
        正在加载全市场量化组合概览...
      </div>
    );
  }

  const ov = data!;
  const chartEquity = (ov?.equity_curve || []).map((pt) => ({
    time: new Date(pt.snapshot_time).toLocaleDateString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
    }),
    equity: pt.equity_usd,
    drawdown: -pt.drawdown_pct,
  }));

  const chartKlines = (klineData?.klines || []).slice(-45).map((k) => ({
    t: new Date(k.close_time).toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
    }),
    close: k.close,
    high: k.high,
    low: k.low,
  }));

  const reg = regimeLabel(klineData?.indicators?.market_regime || "ranging");

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white md:text-2xl">
            量化交易组合整体概览
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            跨 Binance · OKX · Upbit · Gate.io · Bybit · Bitget 实时净值、仓位敞口、AI 决策与持续自我学习监控
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            href="/ai-lab"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500/20 to-indigo-500/20 px-3.5 py-2 text-xs font-semibold text-cyan-300 ring-1 ring-cyan-500/30 hover:from-cyan-500/30"
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI 回放与自学习中心
          </Link>
          <button
            onClick={() => {
              loadOverview();
              loadKlines();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新数据
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>组合总净值 (Total Equity)</span>
            <Wallet className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-white">
            {formatUSD(ov.total_equity_usd)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="text-slate-500">
              初始本金 {formatUSD(ov.initial_capital_usd)}
            </span>
            <span
              className={`font-mono font-semibold ${
                ov.total_return_pct >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {formatPct(ov.total_return_pct)}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>已实现盈亏 / 浮动盈亏</span>
            <TrendingUp className="h-4 w-4 text-emerald-400" />
          </div>
          <div
            className={`mt-2 font-mono text-2xl font-bold ${
              ov.total_realized_pnl >= 0 ? "text-emerald-400" : "text-rose-400"
            }`}
          >
            {formatUSD(ov.total_realized_pnl, true)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="text-slate-400">
              未实现浮盈:{" "}
              <strong
                className={`font-mono ${
                  ov.total_unrealized_pnl >= 0
                    ? "text-emerald-400"
                    : "text-rose-400"
                }`}
              >
                {formatUSD(ov.total_unrealized_pnl, true)}
              </strong>
            </span>
            <span className="text-slate-500">
              成交 {ov.total_trades_count} 笔
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>历史胜率 & 风险调整收益</span>
            <Award className="h-4 w-4 text-indigo-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-3">
            <span className="font-mono text-2xl font-bold text-white">
              {ov.win_rate_pct.toFixed(1)}%
            </span>
            <span className="text-xs text-emerald-400">
              盈亏比 {ov.profit_factor.toFixed(2)}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
            <span>Sharpe: {ov.sharpe_ratio.toFixed(2)}</span>
            <span>最大回撤: -{ov.max_drawdown_pct.toFixed(2)}%</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>AI 自学习引擎状态</span>
            <BrainCircuit className="h-4 w-4 text-purple-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-3">
            <span className="font-mono text-2xl font-bold text-cyan-300">
              {ov.active_learning_rules} 条
            </span>
            <span className="text-xs text-slate-400">生效经验规则</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
            <span>运行中策略: {ov.running_strategies}</span>
            <span>已完成回放: {ov.total_replays_count} 次</span>
          </div>
        </div>
      </div>

      {/* Equity Curve + 6 Exchanges Breakdown */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5 xl:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">
                组合资产净值曲线 (Portfolio Equity Curve)
              </h2>
              <p className="text-xs text-slate-400">
                实时聚合六大中心化交易所账户总权益走势
              </p>
            </div>
            <span className="rounded-lg bg-emerald-500/10 px-2.5 py-1 font-mono text-xs text-emerald-300">
              当前持仓 {ov.open_positions_count} 笔
            </span>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartEquity}>
                <defs>
                  <linearGradient id="eqGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis
                  dataKey="time"
                  tick={{ fill: tickColor, fontSize: 11 }}
                  tickLine={false}
                />
                <YAxis
                  domain={["auto", "auto"]}
                  tick={{ fill: tickColor, fontSize: 11 }}
                  tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: number) => [formatUSD(v), "组合净值"]}
                />
                <Area
                  type="monotone"
                  dataKey="equity"
                  stroke="#06b6d4"
                  strokeWidth={2.2}
                  fill="url(#eqGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 6 Exchanges Matrix */}
        <div className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5 xl:col-span-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">
                六大中心化交易所席位矩阵
              </h2>
              <p className="text-xs text-slate-400">
                Binance · OKX · Upbit · Gate · Bybit · Bitget 实时状态
              </p>
            </div>
            <Link
              href="/accounts"
              className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:underline"
            >
              管理账户 <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {(ov.exchange_breakdown || []).map((ex) => (
              <div
                key={ex.exchange}
                className="rounded-xl border border-slate-800/80 bg-slate-900/50 p-3 transition hover:border-slate-700"
              >
                <div className="flex items-center justify-between">
                  <ExchangeBadge exchange={ex.exchange} size="xs" />
                  <span className="text-[11px] text-slate-400">
                    持仓 {ex.open_positions} · 胜率 {ex.win_rate_pct.toFixed(0)}%
                  </span>
                </div>
                <div className="mt-2 font-mono text-base font-bold text-white">
                  {formatUSD(ex.equity_usd)}
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">已实现盈亏</span>
                  <span
                    className={`font-mono font-medium ${
                      ex.realized_pnl >= 0
                        ? "text-emerald-400"
                        : "text-rose-400"
                    }`}
                  >
                    {formatUSD(ex.realized_pnl, true)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Live Multi-Exchange Kline & Indicator Terminal */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-white">
              多交易所实时行情与量化因子监控台
            </h2>
            <span
              className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${reg.cls}`}
            >
              {reg.text}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-slate-800 bg-slate-900/90 p-0.5">
              {EXCHANGES.map((ex) => (
                <button
                  key={ex.id}
                  onClick={() => setSelectedEx(ex.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    selectedEx === ex.id
                      ? "bg-cyan-500/20 text-cyan-300"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {ex.name}
                </button>
              ))}
            </div>

            <select
              value={selectedSym}
              onChange={(e) => setSelectedSym(e.target.value)}
              className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white outline-none"
            >
              {SYMBOLS.map((sym) => (
                <option key={sym} value={sym}>
                  {sym}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="h-60 lg:col-span-8">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartKlines}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis
                  dataKey="t"
                  tick={{ fill: tickColor, fontSize: 11 }}
                  tickLine={false}
                />
                <YAxis
                  domain={["auto", "auto"]}
                  tick={{ fill: tickColor, fontSize: 11 }}
                  tickLine={false}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Line
                  type="monotone"
                  dataKey="close"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  dot={false}
                  name="最新价"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="space-y-3 lg:col-span-4">
            {klineData?.indicators && (
              <>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-2.5">
                    <div className="text-slate-500">最新价格</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-white">
                      ${formatPrice(klineData.indicators.last_price)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-2.5">
                    <div className="text-slate-500">RSI (14)</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-cyan-300">
                      {klineData.indicators.rsi_14}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-2.5">
                    <div className="text-slate-500">EMA 21 / EMA 50</div>
                    <div className="mt-0.5 font-mono text-xs text-slate-200">
                      {formatPrice(klineData.indicators.ema_21)} /{" "}
                      {formatPrice(klineData.indicators.ema_50)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-2.5">
                    <div className="text-slate-500">ATR 波动率 / BB带宽</div>
                    <div className="mt-0.5 font-mono text-xs text-amber-300">
                      {klineData.indicators.atr_pct}% /{" "}
                      {klineData.indicators.bb_width_pct}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-2.5">
                    <div className="text-slate-500">24h 流动性成交额</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-emerald-300">
                      {klineData.ticker?.volume_24h
                        ? `$${(klineData.ticker.volume_24h / 1_000_000).toFixed(1)}M`
                        : "-"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-2.5">
                    <div className="text-slate-500">盘口买卖点差</div>
                    <div className="mt-0.5 font-mono text-xs text-cyan-300">
                      {klineData.ticker && klineData.ticker.last_price > 0
                        ? `${(
                            ((klineData.ticker.ask_price -
                              klineData.ticker.bid_price) /
                              klineData.ticker.last_price) *
                            10000
                          ).toFixed(2)} bps`
                        : "-"}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                  <div className="mb-1.5 text-[11px] font-medium text-slate-400">
                    实时激活量化信号
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(klineData.indicators.active_signals || []).length > 0 ? (
                      klineData.indicators.active_signals.map((sig, idx) => (
                        <span
                          key={idx}
                          className="rounded bg-indigo-500/15 px-2 py-0.5 text-[11px] text-indigo-300"
                        >
                          {sig}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-slate-500">
                        均线收敛观察中，暂无极端偏离信号
                      </span>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Bottom 3 Panels: Active Positions, Recent AI Decisions, Self-Learning + Risk */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Open Positions */}
        <div className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">当前活跃仓位</h3>
            <Link
              href="/positions"
              className="text-xs text-cyan-400 hover:underline"
            >
              全部仓位 →
            </Link>
          </div>
          <div className="space-y-2.5">
            {(ov.recent_positions || []).slice(0, 5).map((pos) => (
              <div
                key={pos.id}
                className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/50 p-3 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <ExchangeBadge exchange={pos.exchange} size="xs" />
                    <span className="font-semibold text-white">
                      {pos.symbol}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        pos.side === "LONG"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-rose-500/20 text-rose-300"
                      }`}
                    >
                      {pos.side} {pos.leverage}x
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">
                    开仓 ${formatPrice(pos.entry_price)} → 标记 $
                    {formatPrice(pos.mark_price)}
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={`font-mono font-bold ${
                      pos.unrealized_pnl >= 0
                        ? "text-emerald-400"
                        : "text-rose-400"
                    }`}
                  >
                    {formatUSD(pos.unrealized_pnl, true)}
                  </div>
                  <div
                    className={`font-mono text-[11px] ${
                      pos.unrealized_pnl_pct >= 0
                        ? "text-emerald-400/80"
                        : "text-rose-400/80"
                    }`}
                  >
                    {formatPct(pos.unrealized_pnl_pct)}
                  </div>
                </div>
              </div>
            ))}
            {(ov.recent_positions || []).length === 0 && (
              <div className="py-8 text-center text-xs text-slate-500">
                当前暂无未平仓头寸
              </div>
            )}
          </div>
        </div>

        {/* Recent AI Decisions */}
        <div className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              最新 AI 量化决策流
            </h3>
            <Link
              href="/ai-lab"
              className="text-xs text-cyan-400 hover:underline"
            >
              进入 AI 实验室 →
            </Link>
          </div>
          <div className="space-y-2.5">
            {(ov.recent_decisions || []).slice(0, 4).map((dec) => (
              <div
                key={dec.id}
                className="rounded-xl border border-slate-800/80 bg-slate-900/50 p-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ExchangeBadge exchange={dec.exchange} size="xs" />
                    <span className="font-semibold text-white">
                      {dec.symbol}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        dec.action === "LONG"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : dec.action === "SHORT"
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-slate-700 text-slate-300"
                      }`}
                    >
                      {dec.action}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-cyan-300">
                    置信度 {(dec.confidence * 100).toFixed(0)}%
                  </span>
                </div>
                <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-400">
                  {dec.reasoning}
                </p>
                <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500">
                  <span>
                    应用经验规则 {dec.applied_memory_ids?.length || 0} 条
                  </span>
                  <span>{formatDateTime(dec.created_at)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Self-Learning Memories & Risk Events */}
        <div className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              高权重自我学习规则 & 风控动态
            </h3>
            <Link href="/risk" className="text-xs text-cyan-400 hover:underline">
              风控详情 →
            </Link>
          </div>
          <div className="space-y-2.5">
            {(ov.top_learning_memories || []).slice(0, 3).map((mem) => (
              <div
                key={mem.id}
                className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-indigo-200">
                    {mem.title}
                  </span>
                  <span className="font-mono text-[10px] text-emerald-300">
                    有效度 {(mem.effectiveness_score * 100).toFixed(0)}%
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] text-slate-400">
                  {mem.rule_content}
                </p>
              </div>
            ))}

            {(ov.recent_risk_events || []).slice(0, 2).map((ev) => (
              <div
                key={ev.id}
                className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 p-2.5 text-xs"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  <div className="font-medium text-amber-200">{ev.message}</div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    {ev.rule_code} · {formatDateTime(ev.created_at)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
