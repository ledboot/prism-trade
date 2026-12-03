"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { toast } from "sonner";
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
import { cn } from "@/lib/utils";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { ExchangeLogo } from "@/components/ExchangeLogo";
import { BeamCard } from "@/components/spectrumui/beam-card";
import { NumberTicker } from "@/components/spectrumui/number-ticker";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

const ALL_SYMBOLS = ["BTC/USDT", "ETH/USDT", "SOL/USDT", "BNB/USDT"];
const UPBIT_SYMBOLS = ["BTC/USDT", "ETH/USDT"];

export default function OverviewPage() {
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === "light";
  const gridStroke = isLight ? "#e4e4e7" : "#27272a";
  const tickColor = isLight ? "#71717a" : "#a1a1aa";
  const tooltipStyle = {
    backgroundColor: isLight ? "#ffffff" : "#09090b",
    borderColor: isLight ? "#e4e4e7" : "#27272a",
    color: isLight ? "#09090b" : "#fafafa",
    borderRadius: "10px",
    fontSize: "12px",
    boxShadow: "0 10px 25px -5px rgba(0,0,0,0.18)",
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

  const availableSymbols =
    selectedEx === "upbit" ? UPBIT_SYMBOLS : ALL_SYMBOLS;

  const handleExchangeChange = (ex: string) => {
    setSelectedEx(ex);
    if (ex === "upbit" && !UPBIT_SYMBOLS.includes(selectedSym)) {
      setSelectedSym("BTC/USDT");
    }
  };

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
        ticker?: Ticker;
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
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <Skeleton className="h-7 w-64" />
            <Skeleton className="h-4 w-96" />
          </div>
          <Skeleton className="h-9 w-36" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <Skeleton className="h-80 rounded-2xl xl:col-span-7" />
          <Skeleton className="h-80 rounded-2xl xl:col-span-5" />
        </div>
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
    <div className="space-y-6 animate-fade-up">
      {/* Architectural Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">
              量化交易组合整体概览
            </h1>
            <Badge
              variant="outline"
              className="hidden sm:inline-flex font-mono text-[11px]"
            >
              6-CEX Live Telemetry
            </Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            跨 Binance · OKX · Upbit · Gate.io · Bybit · Bitget
            主流高流动性标的实时净值、仓位敞口、AI 决策与持续自我学习监控
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild size="sm" className="gap-1.5">
            <Link href="/ai-lab">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              AI 回放与自学习中心
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              loadOverview();
              loadKlines();
              toast.success("已同步最新组合净值与六大交易所盘面行情");
            }}
            className="gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            刷新数据
          </Button>
        </div>
      </div>

      {/* 4-Column Architectural KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="shadow-2xs">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardDescription className="text-xs font-medium">
              组合总净值 (Total Equity)
            </CardDescription>
            <Wallet
              className="h-4 w-4 text-sky-600 dark:text-sky-400"
              aria-hidden="true"
            />
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-bold tabular-nums tracking-tight text-foreground">
              <NumberTicker
                value={ov.total_equity_usd}
                decimals={2}
                prefix="$"
              />
            </div>
            <div className="mt-2.5 flex items-center justify-between text-xs">
              <span className="text-muted-foreground tabular-nums">
                初始本金 {formatUSD(ov.initial_capital_usd)}
              </span>
              <span
                className={cn(
                  "font-mono font-semibold tabular-nums",
                  ov.total_return_pct >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                )}
              >
                {formatPct(ov.total_return_pct)}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-2xs">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardDescription className="text-xs font-medium">
              已实现盈亏 / 浮动盈亏
            </CardDescription>
            <TrendingUp
              className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
          </CardHeader>
          <CardContent>
            <div
              className={cn(
                "font-mono text-2xl font-bold tabular-nums tracking-tight",
                ov.total_realized_pnl >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              )}
            >
              <NumberTicker
                value={ov.total_realized_pnl}
                decimals={2}
                prefix="$"
                showPlusSign
              />
            </div>
            <div className="mt-2.5 flex items-center justify-between text-xs">
              <span className="text-muted-foreground">
                未实现浮盈:{" "}
                <strong
                  className={cn(
                    "font-mono tabular-nums",
                    ov.total_unrealized_pnl >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {formatUSD(ov.total_unrealized_pnl, true)}
                </strong>
              </span>
              <span className="font-mono text-muted-foreground tabular-nums">
                成交 {ov.total_trades_count} 笔
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-2xs">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardDescription className="text-xs font-medium">
              历史胜率 & 风险调整收益
            </CardDescription>
            <Award
              className="h-4 w-4 text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
          </CardHeader>
          <CardContent>
            <div className="flex items-baseline gap-2.5">
              <span className="font-mono text-2xl font-bold tabular-nums tracking-tight text-foreground">
                <NumberTicker
                  value={ov.win_rate_pct}
                  decimals={1}
                  suffix="%"
                />
              </span>
              <Badge
                variant="secondary"
                className="font-mono text-[11px] tabular-nums"
              >
                PF {ov.profit_factor.toFixed(2)}
              </Badge>
            </div>
            <div className="mt-2.5 flex items-center justify-between font-mono text-xs text-muted-foreground tabular-nums">
              <span>Sharpe: {ov.sharpe_ratio.toFixed(2)}</span>
              <span>MaxDD: -{ov.max_drawdown_pct.toFixed(2)}%</span>
            </div>
          </CardContent>
        </Card>

        {/* Spectrum UI BeamCard Spotlight for AI Self-Learning Engine */}
        <BeamCard
          size="pulse-inner"
          colorVariant="ocean"
          strength={0.85}
          className="flex h-full flex-col justify-between rounded-2xl p-5 sm:p-6"
        >
          <div className="flex h-full flex-col justify-between">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>AI 自学习引擎状态</span>
              <BrainCircuit
                className="h-4 w-4 text-sky-600 dark:text-sky-400"
                aria-hidden="true"
              />
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="font-mono text-2xl font-bold tabular-nums tracking-tight text-sky-600 dark:text-sky-400">
                <NumberTicker
                  value={ov.active_learning_rules}
                  decimals={0}
                  suffix=" 条"
                />
              </span>
              <span className="text-xs text-muted-foreground">
                生效经验规则
              </span>
            </div>
            <div className="mt-2.5 flex items-center justify-between font-mono text-xs text-muted-foreground tabular-nums">
              <span>运行中策略: {ov.running_strategies}</span>
              <span>已完成回放: {ov.total_replays_count} 次</span>
            </div>
          </div>
        </BeamCard>
      </div>

      {/* Equity Curve + 6 Exchanges Matrix */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <Card className="shadow-2xs xl:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
            <div>
              <CardTitle className="text-sm font-semibold">
                组合资产净值曲线 (Portfolio Equity Curve)
              </CardTitle>
              <CardDescription className="mt-0.5 text-xs">
                实时聚合六大中心化交易所账户总权益走势
              </CardDescription>
            </div>
            <Badge
              variant="outline"
              className="border-emerald-500/30 bg-emerald-500/10 font-mono text-xs text-emerald-700 dark:text-emerald-300 tabular-nums"
            >
              当前持仓 {ov.open_positions_count} 笔
            </Badge>
          </CardHeader>
          <CardContent>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartEquity}>
                  <defs>
                    <linearGradient id="eqGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="5%"
                        stopColor="#0284c7"
                        stopOpacity={isLight ? 0.24 : 0.35}
                      />
                      <stop offset="95%" stopColor="#0284c7" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis
                    dataKey="time"
                    tick={{ fill: tickColor, fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    domain={["auto", "auto"]}
                    tick={{ fill: tickColor, fontSize: 11 }}
                    tickFormatter={(v) => `$${(v / 1000).toFixed(0)}k`}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(v: number) => [formatUSD(v), "组合净值"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="equity"
                    stroke="#0284c7"
                    strokeWidth={2}
                    fill="url(#eqGrad)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* 6 Exchanges Matrix */}
        <Card className="shadow-2xs xl:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
            <div>
              <CardTitle className="text-sm font-semibold">
                六大中心化交易所席位矩阵
              </CardTitle>
              <CardDescription className="mt-0.5 text-xs">
                Binance · OKX · Upbit · Gate.io · Bybit · Bitget 实时状态
              </CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
              <Link href="/accounts">
                管理账户
                <ArrowUpRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {(ov.exchange_breakdown || []).map((ex) => (
                <div
                  key={ex.exchange}
                  className="rounded-xl border border-border bg-muted/30 p-3 transition-colors hover:border-foreground/20 hover:bg-muted/60"
                >
                  <div className="flex items-center justify-between">
                    <ExchangeBadge exchange={ex.exchange} size="xs" />
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      持仓 {ex.open_positions} · 胜率 {ex.win_rate_pct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="mt-2 font-mono text-base font-bold tabular-nums text-foreground">
                    {formatUSD(ex.equity_usd)}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px]">
                    <span className="text-muted-foreground">已实现盈亏</span>
                    <span
                      className={cn(
                        "font-mono font-semibold tabular-nums",
                        ex.realized_pnl >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {formatUSD(ex.realized_pnl, true)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Live Multi-Exchange Kline & Indicator Terminal */}
      <Card className="shadow-2xs">
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Activity
                className="h-4 w-4 text-sky-600 dark:text-sky-400"
                aria-hidden="true"
              />
              <CardTitle className="text-sm font-semibold">
                多交易所实时行情与量化因子监控台
              </CardTitle>
              <span
                className={cn(
                  "rounded-md border px-2 py-0.5 text-[11px] font-medium",
                  reg.cls
                )}
              >
                {reg.text}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Tabs value={selectedEx} onValueChange={handleExchangeChange}>
                <TabsList className="h-auto min-h-9 flex-wrap gap-0.5 p-1">
                  {EXCHANGES.map((ex) => (
                    <TabsTrigger
                      key={ex.id}
                      value={ex.id}
                      className="gap-1.5 px-2.5 py-1 text-xs"
                    >
                      <ExchangeLogo exchange={ex.id} size={13} />
                      {ex.name}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>

              <Select value={selectedSym} onValueChange={setSelectedSym}>
                <SelectTrigger
                  aria-label="选择高流动性交易对"
                  className="h-9 w-[136px] font-mono text-xs"
                >
                  <SelectValue placeholder="选择币种" />
                </SelectTrigger>
                <SelectContent>
                  {availableSymbols.map((sym) => (
                    <SelectItem
                      key={sym}
                      value={sym}
                      className="font-mono text-xs"
                    >
                      {sym}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="h-64 lg:col-span-8">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartKlines}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis
                    dataKey="t"
                    tick={{ fill: tickColor, fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    domain={["auto", "auto"]}
                    tick={{ fill: tickColor, fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Line
                    type="monotone"
                    dataKey="close"
                    stroke="#0284c7"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                    name="最新收盘价"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-3 lg:col-span-4">
              {klineData?.indicators && (
                <>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl border border-border bg-muted/35 p-2.5">
                      <div className="text-muted-foreground">最新价格</div>
                      <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-foreground">
                        ${formatPrice(klineData.indicators.last_price)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-border bg-muted/35 p-2.5">
                      <div className="text-muted-foreground">RSI (14)</div>
                      <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-sky-600 dark:text-sky-400">
                        {klineData.indicators.rsi_14}
                      </div>
                    </div>
                    <div className="rounded-xl border border-border bg-muted/35 p-2.5">
                      <div className="text-muted-foreground">
                        EMA 21 / EMA 50
                      </div>
                      <div className="mt-0.5 font-mono text-xs tabular-nums text-foreground">
                        {formatPrice(klineData.indicators.ema_21)} /{" "}
                        {formatPrice(klineData.indicators.ema_50)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-border bg-muted/35 p-2.5">
                      <div className="text-muted-foreground">
                        ATR 波动率 / BB带宽
                      </div>
                      <div className="mt-0.5 font-mono text-xs tabular-nums text-amber-600 dark:text-amber-400">
                        {klineData.indicators.atr_pct}% /{" "}
                        {klineData.indicators.bb_width_pct}%
                      </div>
                    </div>
                    <div className="rounded-xl border border-border bg-muted/35 p-2.5">
                      <div className="text-muted-foreground">
                        24h 流动性成交额
                      </div>
                      <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {klineData.ticker?.volume_24h
                          ? `$${(
                              klineData.ticker.volume_24h / 1_000_000
                            ).toFixed(1)}M`
                          : "-"}
                      </div>
                    </div>
                    <div className="rounded-xl border border-border bg-muted/35 p-2.5">
                      <div className="text-muted-foreground">盘口买卖点差</div>
                      <div className="mt-0.5 font-mono text-xs tabular-nums text-sky-600 dark:text-sky-400">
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

                  <div className="rounded-xl border border-border bg-muted/35 p-3">
                    <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">
                      实时激活量化信号
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(klineData.indicators.active_signals || []).length >
                      0 ? (
                        klineData.indicators.active_signals.map((sig, idx) => (
                          <Badge
                            key={idx}
                            variant="secondary"
                            className="text-[11px] font-normal"
                          >
                            {sig}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          均线收敛观察中，暂无极端偏离信号
                        </span>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Bottom 3 Panels: Active Positions, Recent AI Decisions, Self-Learning + Risk */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Open Positions */}
        <Card className="shadow-2xs">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <CardTitle className="text-sm font-semibold">
              当前活跃仓位
            </CardTitle>
            <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
              <Link href="/positions">全部仓位 →</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {(ov.recent_positions || []).slice(0, 5).map((pos) => {
              const netPnl = pos.net_pnl ?? pos.unrealized_pnl;
              const netPnlPct = pos.net_pnl_pct ?? pos.unrealized_pnl_pct;
              const estTotalFee =
                (pos.open_fee || 0) + (pos.estimated_close_fee || 0);
              const fundingFee = pos.funding_fee || 0;
              return (
                <div
                  key={pos.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 p-3 text-xs transition-colors hover:bg-muted/60"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="rounded border border-border/70 bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums"
                        title={`仓位 ID: ${pos.id}`}
                      >
                        #{pos.id.slice(0, 8)}
                      </span>
                      <ExchangeBadge exchange={pos.exchange} size="xs" />
                      <span className="font-mono font-semibold text-foreground">
                        {pos.symbol}
                      </span>
                      <span
                        className={cn(
                          "rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                          pos.side === "LONG"
                            ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                        )}
                      >
                        {pos.side} {pos.leverage}x
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                      开仓 ${formatPrice(pos.entry_price)} → 标记 $
                      {formatPrice(pos.mark_price)}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-muted-foreground/85 tabular-nums">
                      手续费 -${estTotalFee.toFixed(2)} · 资金费{" "}
                      {fundingFee > 0 ? "+" : fundingFee < 0 ? "-" : ""}$
                      {Math.abs(fundingFee) > 0 && Math.abs(fundingFee) < 0.01
                        ? Math.abs(fundingFee).toFixed(4)
                        : Math.abs(fundingFee).toFixed(2)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div
                      className={cn(
                        "font-mono font-bold tabular-nums",
                        netPnl >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {formatUSD(netPnl, true)}
                    </div>
                    <div
                      className={cn(
                        "font-mono text-[11px] tabular-nums",
                        netPnlPct >= 0
                          ? "text-emerald-600/85 dark:text-emerald-400/85"
                          : "text-rose-600/85 dark:text-rose-400/85"
                      )}
                    >
                      {formatPct(netPnlPct)}
                    </div>
                  </div>
                </div>
              );
            })}
            {(ov.recent_positions || []).length === 0 && (
              <div className="py-8 text-center text-xs text-muted-foreground">
                当前暂无未平仓头寸
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent AI Decisions */}
        <Card className="shadow-2xs">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <CardTitle className="text-sm font-semibold">
              最新 AI 量化决策流
            </CardTitle>
            <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
              <Link href="/ai-lab">进入 AI 实验室 →</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {(ov.recent_decisions || []).slice(0, 4).map((dec) => (
              <div
                key={dec.id}
                className="rounded-xl border border-border bg-muted/30 p-3 text-xs transition-colors hover:bg-muted/60"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ExchangeBadge exchange={dec.exchange} size="xs" />
                    <span className="font-mono font-semibold text-foreground">
                      {dec.symbol}
                    </span>
                    <span
                      className={cn(
                        "rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                        dec.action === "LONG"
                          ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : dec.action === "SHORT"
                          ? "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                          : "border-border bg-muted text-muted-foreground"
                      )}
                    >
                      {dec.action}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] font-medium text-sky-600 dark:text-sky-400 tabular-nums">
                    置信度 {(dec.confidence * 100).toFixed(0)}%
                  </span>
                </div>
                <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                  {dec.reasoning}
                </p>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-muted-foreground/85 tabular-nums">
                  <span>
                    应用经验规则 {dec.applied_memory_ids?.length || 0} 条
                  </span>
                  <span>{formatDateTime(dec.created_at)}</span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Self-Learning Memories & Risk Events */}
        <Card className="shadow-2xs">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <CardTitle className="text-sm font-semibold">
              高权重自我学习规则 & 风控动态
            </CardTitle>
            <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
              <Link href="/risk">风控详情 →</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {(ov.top_learning_memories || []).slice(0, 3).map((mem) => (
              <div
                key={mem.id}
                className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-indigo-700 dark:text-indigo-300 truncate">
                    {mem.title}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    有效度 {(mem.effectiveness_score * 100).toFixed(0)}%
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                  {mem.rule_content}
                </p>
              </div>
            ))}

            {(ov.recent_risk_events || []).slice(0, 2).map((ev) => (
              <div
                key={ev.id}
                className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 p-2.5 text-xs"
              >
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="font-medium text-amber-800 dark:text-amber-200">
                    {ev.message}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                    {ev.rule_code} · {formatDateTime(ev.created_at)}
                  </div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
