"use client";

import React, { useCallback, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import {
  Activity,
  ArrowRightLeft,
  BrainCircuit,
  Building2,
  CalendarClock,
  CheckCircle2,
  Coins,
  Crosshair,
  Gauge,
  Globe2,
  Landmark,
  LineChart,
  Radar,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Zap,
} from "lucide-react";
import {
  apiFetch,
  formatDateTime,
  formatPct,
  formatPrice,
  formatUSD,
} from "@/lib/api";
import {
  AIDecision,
  EventsOverviewResponse,
  HFTConfig,
  HFTOverviewResponse,
  HFTScanResponse,
  MacroAIExecuteResponse,
  MacroOverviewResponse,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { EventSniperPanel } from "@/components/EventSniperPanel";
import { FundingArbPanel } from "@/components/FundingArbPanel";
import { BeamCard } from "@/components/spectrumui/beam-card";
import { MetalButton } from "@/components/spectrumui/metal-button";
import { AnimatedSwitch } from "@/components/spectrumui/animated-switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function sessionBadgeMeta(sess: string): { label: string; short: string; cls: string } {
  switch (sess) {
    case "RTH":
      return {
        label: "美股 RTH 盘中实时锚定",
        short: "RTH 盘中",
        cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      };
    case "PRE_MARKET":
      return {
        label: "美股盘前 · 防御做市",
        short: "PRE 盘前",
        cls: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      };
    case "AFTER_HOURS":
      return {
        label: "美股盘后 · 防御做市",
        short: "POST 盘后",
        cls: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      };
    default:
      return {
        label: "美股休市 · 防跳空保护",
        short: "休市保护",
        cls: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
      };
  }
}

function macroRegimeBadge(regime: string): { label: string; cls: string } {
  switch (regime) {
    case "risk_on":
      return {
        label: "Risk-On 流动性顺风",
        cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      };
    case "high_vol_stress":
      return {
        label: "高波动压力 · VIX 警戒",
        cls: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
      };
    case "hawkish_tightening":
      return {
        label: "紧缩 / 避险压制",
        cls: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      };
    default:
      return {
        label: "Goldilocks 温和均衡",
        cls: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
      };
  }
}

function earningsSentimentMeta(sentiment: string): { label: string; cls: string } {
  switch (sentiment) {
    case "strong_beat":
      return {
        label: "大幅超预期",
        cls: "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
      };
    case "beat":
      return {
        label: "超预期",
        cls: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      };
    case "strong_miss":
      return {
        label: "大幅不及预期",
        cls: "border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-300",
      };
    case "miss":
      return {
        label: "不及预期",
        cls: "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300",
      };
    case "inline":
      return {
        label: "符合预期",
        cls: "border-border bg-muted text-muted-foreground",
      };
    default:
      return {
        label: "待发布",
        cls: "border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300",
      };
  }
}

function formatCompactUSD(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return formatUSD(val);
}

interface ParamFieldProps {
  label: string;
  unit: string;
  value: number;
  step?: string;
  onChange: (val: number) => void;
}

function ParamField({ label, unit, value, step = "0.5", onChange }: ParamFieldProps) {
  const inputId = useId();
  return (
    <div className="min-w-0">
      <Label
        htmlFor={inputId}
        className="mb-1.5 block text-[11px] font-medium text-muted-foreground"
      >
        {label}
      </Label>
      <div className="relative flex items-center">
        <Input
          id={inputId}
          type="number"
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-9 bg-background pr-11 font-mono text-xs font-medium tabular-nums"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 select-none font-mono text-[10px] font-medium text-muted-foreground"
        >
          {unit}
        </span>
      </div>
    </div>
  );
}

export default function HFTMacroPage() {
  const [tab, setTab] = useState<
    "lead_lag" | "funding_arb" | "equity_rth" | "macro_ai" | "events"
  >("funding_arb");
  const [hftData, setHftData] = useState<HFTOverviewResponse | null>(null);
  const [macroData, setMacroData] = useState<MacroOverviewResponse | null>(
    null
  );
  const [eventsData, setEventsData] = useState<EventsOverviewResponse | null>(
    null
  );
  const [cfgForm, setCfgForm] = useState<HFTConfig | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [scanningMode, setScanningMode] = useState<string | null>(null);
  const [aiRunningSymbol, setAiRunningSymbol] = useState<string | null>(null);
  const [savingCfg, setSavingCfg] = useState(false);
  const [lastAIResult, setLastAIResult] =
    useState<MacroAIExecuteResponse | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [hftRes, macRes, evRes] = await Promise.all([
        apiFetch<HFTOverviewResponse>("/hft/overview"),
        apiFetch<MacroOverviewResponse>("/macro/overview"),
        apiFetch<EventsOverviewResponse>("/events/overview").catch(() => null),
      ]);
      setHftData(hftRes);
      setMacroData(macRes);
      if (evRes) setEventsData(evRes);
      setCfgForm((prev) => prev || hftRes.config);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const timer = setInterval(loadAll, 12000);
    return () => clearInterval(timer);
  }, [loadAll]);

  const handleRefreshLiveFeeds = async () => {
    setRefreshing(true);
    try {
      await apiFetch("/macro/refresh", { method: "POST" });
      await loadAll();
      toast.success("已同步最新 FRED 宏观数据、Nasdaq 财报与全交易所 L2 订单簿");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSaveConfig = async (overrideCfg?: HFTConfig) => {
    const payload = overrideCfg || cfgForm;
    if (!payload) return;
    setSavingCfg(true);
    try {
      const saved = await apiFetch<HFTConfig>("/hft/config", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setCfgForm(saved);
      toast.success("高频与 RTH 引擎参数已实时生效");
      loadAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSavingCfg(false);
    }
  };

  const handleHFTScan = async (
    mode: "all" | "lead_lag" | "equity_rth" | "funding_arb",
    execute = true,
    allowOffHoursSim?: boolean
  ) => {
    setScanningMode(mode);
    try {
      const res = await apiFetch<HFTScanResponse>("/hft/scan", {
        method: "POST",
        body: JSON.stringify({
          mode,
          execute,
          allow_offhours_sim:
            allowOffHoursSim ?? cfgForm?.allow_offhours_equity_sim ?? false,
        }),
      });
      toast.success(
        `扫描完成：跨所费率对冲新建 ${res.funding_pairs_opened || 0} 组 · 本次成交 ${
          res.executed_count
        } 笔${
          res.closed_converged > 0
            ? ` · 单腿收敛/超时平仓 ${res.closed_converged} 笔`
            : ""
        }${
          (res.funding_pairs_closed || 0) > 0
            ? ` · 对冲组收敛平仓 ${res.funding_pairs_closed} 组`
            : ""
        }`
      );
      await loadAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setScanningMode(null);
    }
  };

  const handleMacroAIExecute = async (symbols?: string[]) => {
    const key = symbols && symbols.length === 1 ? symbols[0] : "__all__";
    setAiRunningSymbol(key);
    try {
      const res = await apiFetch<MacroAIExecuteResponse>("/macro/ai-execute", {
        method: "POST",
        body: JSON.stringify({
          symbols: symbols || [],
          auto_execute: true,
          refresh_first: !symbols || symbols.length === 0,
        }),
      });
      setLastAIResult(res);
      toast.success(
        `AI 财报宏观分析完成：扫描 ${res.decisions.length} 个标的，自动执行 ${res.executed_count} 笔盈利机会（风控拦截 ${res.blocked_count} 笔）`
      );
      await loadAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAiRunningSymbol(null);
    }
  };

  const sessionMeta = sessionBadgeMeta(
    hftData?.session_state || macroData?.session_state || "OVERNIGHT_WEEKEND"
  );
  const macroRegime = macroRegimeBadge(
    macroData?.macro_summary?.regime || "neutral"
  );
  const binanceCryptoBooks = (hftData?.crypto_order_books || []).filter(
    (b) => b.exchange === "binance"
  );
  const reportedEarnings = (macroData?.earnings || []).filter(
    (e) => e.eps_actual !== null && e.eps_actual !== undefined
  );
  const calendarEarnings = (macroData?.earnings || []).filter(
    (e) => e.eps_actual === null || e.eps_actual === undefined
  );
  const recentMacroDecisions: AIDecision[] =
    lastAIResult?.decisions && lastAIResult.decisions.length > 0
      ? lastAIResult.decisions
      : (macroData?.recent_ai_decisions || []).slice(0, 12);

  const actionableLeadLagCount = (hftData?.lead_lag_signals || []).filter(
    (s) => s.recommended_side !== "HOLD"
  ).length;
  const actionableEquityCount = (hftData?.equity_rth_signals || []).filter(
    (s) => s.recommended_side !== "HOLD"
  ).length;
  const openFundingPairsCount = (hftData?.funding_hedge_pairs || []).filter(
    (p) => p.status !== "CLOSED"
  ).length;
  const actionableFundingCount = (
    hftData?.funding_arb_opportunities || []
  ).filter((o) => o.actionable).length;

  const ms = macroData?.macro_summary;

  if (loading && !hftData && !macroData) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-7 w-96 max-w-full" />
            <Skeleton className="h-4 w-80 max-w-full" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-28 rounded-xl" />
            <Skeleton className="h-9 w-32 rounded-xl" />
            <Skeleton className="h-9 w-40 rounded-xl" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-10 w-[560px] max-w-full rounded-xl" />
        <Skeleton className="h-56 rounded-2xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Page Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-foreground sm:text-xl md:text-2xl">
              高频跨所套利 · CEX 美股 RTH · 财报宏观 AI 交易台
            </h1>
            <Badge
              variant="outline"
              className={cn("h-auto min-h-6 px-2.5 py-0.5 text-[11px] font-medium", sessionMeta.cls)}
            >
              {sessionMeta.label}
            </Badge>
            <Badge
              variant="outline"
              className={cn("h-auto min-h-6 px-2.5 py-0.5 text-[11px] font-medium", macroRegime.cls)}
            >
              {macroRegime.label}
            </Badge>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Stoikov Micro-Price + Cont-Kukanov-Stoikov OFI 跨所 Lead-Lag、美股盘中 RTH 锚定做市与套利，以及 FRED 宏观 + Nasdaq 财报 AI 自动执行闭环
          </p>
        </div>

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center lg:shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefreshLiveFeeds}
            disabled={refreshing}
            className="h-9 justify-center gap-1.5 px-3 text-xs"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5 shrink-0", refreshing && "animate-spin")}
              aria-hidden="true"
            />
            {refreshing ? "同步中…" : "刷新全量数据"}
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleHFTScan("all", true)}
            disabled={scanningMode !== null}
            className="h-9 justify-center gap-1.5 px-3 text-xs"
          >
            <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {scanningMode === "all" ? "扫描中…" : "扫描并执行 HFT"}
          </Button>

          <MetalButton
            size="sm"
            preset="chromatic"
            disabled={aiRunningSymbol !== null}
            onClick={() => handleMacroAIExecute()}
            className="col-span-2 w-full sm:col-span-1 sm:w-auto"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {aiRunningSymbol === "__all__"
              ? "AI 研判执行中…"
              : "AI 财报宏观决策并下单"}
          </MetalButton>
        </div>
      </div>

      {/* 6-Column Uniform KPI Metric Strip (properly padded, strict vertical rhythm) */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Card className="flex flex-col justify-between p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              联邦基金利率 (DFF)
            </span>
            <Landmark className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />
          </div>
          <div className="mt-2.5 font-mono text-xl font-bold tracking-tight tabular-nums text-foreground">
            {(ms?.fed_funds_rate || 0).toFixed(2)}%
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <span>数据源</span>
            <span className="font-mono">FRED 官方</span>
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              10Y 美债 &amp; 期限利差
            </span>
            <Activity className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-xl font-bold tracking-tight text-foreground">
              {(ms?.treasury_10y || 0).toFixed(2)}%
            </span>
            <span
              className={cn(
                "text-xs font-semibold",
                (ms?.yield_curve_10y_2y || 0) >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              )}
            >
              {(ms?.yield_curve_10y_2y || 0) >= 0 ? "+" : ""}
              {(ms?.yield_curve_10y_2y || 0).toFixed(2)}%
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-2 font-mono text-[11px] tabular-nums text-muted-foreground">
            <span>CPI {(ms?.cpi_yoy || 0).toFixed(2)}%</span>
            <span>失业率 {(ms?.unemployment_rate || 0).toFixed(1)}%</span>
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              CBOE 恐慌指数 VIX
            </span>
            <Gauge className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2 font-mono tabular-nums">
            <span
              className={cn(
                "text-xl font-bold tracking-tight",
                (ms?.vix || 0) >= 25
                  ? "text-rose-600 dark:text-rose-400"
                  : (ms?.vix || 0) >= 20
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-emerald-600 dark:text-emerald-400"
              )}
            >
              {(ms?.vix || 0).toFixed(2)}
            </span>
            <span className="text-[11px] text-muted-foreground">pts</span>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <span>杠杆风控</span>
            <span className="font-medium text-foreground">
              {(ms?.vix || 0) >= 25 ? "自动压降 ≤2.5x" : "常态可控"}
            </span>
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              CME 纳指期货 (NQ=F)
            </span>
            <LineChart className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-xl font-bold tracking-tight text-foreground">
              {formatPrice(ms?.nq_price)}
            </span>
            <span
              className={cn(
                "text-xs font-semibold",
                (ms?.nq_change_pct || 0) >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              )}
            >
              {formatPct(ms?.nq_change_pct)}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-2 font-mono text-[11px] tabular-nums text-muted-foreground">
            <span>ES=F {formatPrice(ms?.es_price)}</span>
            <span>{formatPct(ms?.es_change_pct)}</span>
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Crypto Lead-Lag
            </span>
            <Radar className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-xl font-bold tracking-tight text-foreground">
              {hftData?.lead_lag_signals?.length || 0}
            </span>
            <span className="text-xs text-muted-foreground">跨所通道</span>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <span>Leader: Binance</span>
            <span
              className={cn(
                "font-mono font-medium tabular-nums",
                actionableLeadLagCount > 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-muted-foreground"
              )}
            >
              可触发 {actionableLeadLagCount} 组
            </span>
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              CEX 美股 RTH 监控
            </span>
            <Building2 className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-xl font-bold tracking-tight text-foreground">
              {hftData?.us_equity_quotes?.length || 0}
            </span>
            <span className="text-xs text-muted-foreground">
              正股 · {hftData?.equity_rth_signals?.length || 0} 盘口
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <span>财报 {macroData?.earnings?.length || 0} 条</span>
            <span
              className={cn(
                "font-mono font-medium tabular-nums",
                actionableEquityCount > 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-muted-foreground"
              )}
            >
              可触发 {actionableEquityCount} 组
            </span>
          </div>
        </Card>
      </div>

      {/* Main 5-Module Workspace Tabs */}
      <Tabs
        value={tab}
        onValueChange={(v) =>
          setTab(
            v as
              | "lead_lag"
              | "funding_arb"
              | "equity_rth"
              | "macro_ai"
              | "events"
          )
        }
        className="space-y-5"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
          <TabsList className="grid h-auto min-h-10 w-full grid-cols-2 gap-1 rounded-xl p-1 sm:inline-flex sm:w-auto sm:flex-wrap">
            <TabsTrigger
              value="funding_arb"
              className="h-auto min-h-9 gap-1.5 whitespace-normal rounded-lg px-2.5 py-1.5 text-center text-[11px] leading-tight sm:whitespace-nowrap sm:px-3.5 sm:text-xs"
            >
              <Coins className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              跨所多空 · 资金费率套利
              {(openFundingPairsCount > 0 || actionableFundingCount > 0) && (
                <span className="ml-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0 font-mono text-[10px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {openFundingPairsCount > 0
                    ? `${openFundingPairsCount}组`
                    : `${actionableFundingCount}`}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger
              value="lead_lag"
              className="h-auto min-h-9 gap-1.5 whitespace-normal rounded-lg px-2.5 py-1.5 text-center text-[11px] leading-tight sm:whitespace-nowrap sm:px-3.5 sm:text-xs"
            >
              <Radar className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Crypto 跨所 Lead-Lag
            </TabsTrigger>
            <TabsTrigger
              value="equity_rth"
              className="h-auto min-h-9 gap-1.5 whitespace-normal rounded-lg px-2.5 py-1.5 text-center text-[11px] leading-tight sm:whitespace-nowrap sm:px-3.5 sm:text-xs"
            >
              <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              CEX 美股 · RTH 跨市场
            </TabsTrigger>
            <TabsTrigger
              value="macro_ai"
              className="h-auto min-h-9 gap-1.5 whitespace-normal rounded-lg px-2.5 py-1.5 text-center text-[11px] leading-tight sm:whitespace-nowrap sm:px-3.5 sm:text-xs"
            >
              <Globe2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              美股财报 &amp; 宏观 AI 决策
            </TabsTrigger>
            <TabsTrigger
              value="events"
              className="h-auto min-h-9 gap-1.5 whitespace-normal rounded-lg px-2.5 py-1.5 text-center text-[11px] leading-tight sm:whitespace-nowrap sm:px-3.5 sm:text-xs"
            >
              <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              事件狙击 &amp; 实时推送
              {(eventsData?.burst_mode_active ||
                (eventsData?.catalysts || []).some(
                  (c) => c.state === "ARMED" || c.state === "BURST_WAITING"
                )) && (
                <span
                  aria-hidden="true"
                  className="ml-0.5 h-2 w-2 shrink-0 rounded-full bg-rose-500 animate-pulse motion-reduce:animate-none"
                />
              )}
            </TabsTrigger>
          </TabsList>

          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
            最近同步：{formatDateTime(hftData?.last_scan_at || ms?.updated_at)}
          </span>
        </div>

        {/* ================= TAB 0: CROSS-EXCHANGE DELTA-NEUTRAL FUNDING ARB ================= */}
        <TabsContent value="funding_arb" className="space-y-5">
          <FundingArbPanel
            opportunities={hftData?.funding_arb_opportunities || []}
            hedgePairs={hftData?.funding_hedge_pairs || []}
            cfgForm={cfgForm}
            setCfgForm={setCfgForm}
            savingCfg={savingCfg}
            scanning={scanningMode === "funding_arb" || scanningMode === "all"}
            onSaveConfig={handleSaveConfig}
            onScanAndExecute={() => handleHFTScan("funding_arb", true)}
            onRefresh={loadAll}
          />
        </TabsContent>

        {/* ================= TAB 1: CRYPTO CROSS-CEX LEAD-LAG ================= */}
        <TabsContent value="lead_lag" className="space-y-5">
          {/* Clean Parameter & Auto-Execution Control Card */}
          {cfgForm && (
            <Card className="p-5 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Zap className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                    Crypto 跨所 Lead-Lag（做市 / Taker）执行控制
                  </div>
                  <p className="text-xs text-muted-foreground">
                    以 Binance USDⓈ-M 永续 L2 Micro-Price + Cont-Kukanov-Stoikov OFI 为领先源，自动在 OKX / Bybit / Bitget / Gate / Upbit 执行收敛套利或 A-S 倾斜挂单
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex h-9 items-center gap-2.5 rounded-lg border border-border bg-muted/40 px-3 text-xs">
                    <AnimatedSwitch
                      size="sm"
                      checked={cfgForm.auto_execute_lead_lag}
                      onCheckedChange={(checked) => {
                        const next = { ...cfgForm, auto_execute_lead_lag: checked };
                        setCfgForm(next);
                        handleSaveConfig(next);
                      }}
                      label="开启 Crypto Lead-Lag 自动执行"
                    />
                    <span className="font-medium text-foreground">自动执行</span>
                  </div>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={savingCfg}
                    onClick={() => handleSaveConfig()}
                    className="h-9 gap-1.5 px-3 text-xs"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    保存参数
                  </Button>

                  <Button
                    size="sm"
                    disabled={scanningMode !== null}
                    onClick={() => handleHFTScan("lead_lag", true)}
                    className="h-9 gap-1.5 px-3.5 text-xs"
                  >
                    <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                    {scanningMode === "lead_lag" ? "执行中…" : "立即扫描并执行"}
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3.5 rounded-xl border border-border/80 bg-muted/30 p-3.5 md:grid-cols-5">
                <ParamField
                  label="Taker 净边际阈值"
                  unit="bps"
                  step="0.5"
                  value={cfgForm.lead_lag_taker_edge_bps}
                  onChange={(v) =>
                    setCfgForm({ ...cfgForm, lead_lag_taker_edge_bps: v })
                  }
                />
                <ParamField
                  label="Maker 做市阈值"
                  unit="bps"
                  step="0.2"
                  value={cfgForm.lead_lag_maker_edge_bps}
                  onChange={(v) =>
                    setCfgForm({ ...cfgForm, lead_lag_maker_edge_bps: v })
                  }
                />
                <ParamField
                  label="单笔名义上限"
                  unit="USD"
                  step="100"
                  value={cfgForm.max_notional_per_trade_usd}
                  onChange={(v) =>
                    setCfgForm({ ...cfgForm, max_notional_per_trade_usd: v })
                  }
                />
                <ParamField
                  label="Guéant-Lehalle 库存上限"
                  unit="USD"
                  step="500"
                  value={cfgForm.max_inventory_usd}
                  onChange={(v) =>
                    setCfgForm({ ...cfgForm, max_inventory_usd: v })
                  }
                />
                <ParamField
                  label="A-S 风险厌恶系数"
                  unit="γ"
                  step="0.05"
                  value={cfgForm.risk_aversion_gamma}
                  onChange={(v) =>
                    setCfgForm({ ...cfgForm, risk_aversion_gamma: v })
                  }
                />
              </div>
            </Card>
          )}

          {/* Binance Futures Leader L2 Microstructure Tiles */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {binanceCryptoBooks.map((ob) => {
              const totDepth = ob.bid_depth_5_usd + ob.ask_depth_5_usd;
              const bidPct =
                totDepth > 0
                  ? Math.max(8, Math.min(92, (ob.bid_depth_5_usd / totDepth) * 100))
                  : 50;
              const microUp = ob.micro_price > ob.mid_price;
              const microDown = ob.micro_price < ob.mid_price;

              return (
                <Card key={ob.symbol} className="p-4 shadow-2xs">
                  {/* Card Header */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ExchangeBadge exchange="binance" size="xs" />
                      <span className="font-mono text-sm font-bold tracking-tight text-foreground">
                        {ob.symbol}
                      </span>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn(
                        "h-6 px-2 font-mono text-[11px] font-semibold tabular-nums",
                        ob.alpha_bps >= 0
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                      )}
                    >
                      α {ob.alpha_bps >= 0 ? "+" : ""}
                      {ob.alpha_bps.toFixed(2)} bp
                    </Badge>
                  </div>

                  {/* Mid vs Stoikov Micro-Price Comparison Box */}
                  <div className="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-border/70 bg-muted/35 px-3 py-2.5 font-mono tabular-nums">
                    <div>
                      <div className="text-[10px] font-sans text-muted-foreground">
                        Mid Price
                      </div>
                      <div className="mt-0.5 text-sm font-bold text-foreground">
                        ${formatPrice(ob.mid_price)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-sans text-muted-foreground">
                        Stoikov Micro-Price
                      </div>
                      <div
                        className={cn(
                          "mt-0.5 text-sm font-bold",
                          microUp
                            ? "text-emerald-600 dark:text-emerald-400"
                            : microDown
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-sky-600 dark:text-sky-400"
                        )}
                      >
                        ${formatPrice(ob.micro_price)}
                      </div>
                    </div>
                  </div>

                  {/* Visual Bid/Ask 5-Level Depth Imbalance Bar */}
                  <div className="mt-3 space-y-1.5">
                    <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                      <span className="text-emerald-700 dark:text-emerald-400">
                        买5档 {formatCompactUSD(ob.bid_depth_5_usd)}
                      </span>
                      <span className="text-muted-foreground">
                        L5 {ob.imbalance_l5 >= 0 ? "+" : ""}
                        {(ob.imbalance_l5 * 100).toFixed(0)}%
                      </span>
                      <span className="text-rose-700 dark:text-rose-400">
                        卖5档 {formatCompactUSD(ob.ask_depth_5_usd)}
                      </span>
                    </div>
                    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-rose-500/25">
                      <div
                        className="h-full rounded-l-full bg-emerald-500 transition-[width] duration-300"
                        style={{ width: `${bidPct}%` }}
                      />
                      <div
                        className="h-full rounded-r-full bg-rose-500 transition-[width] duration-300"
                        style={{ width: `${100 - bidPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Aligned Footer Metrics */}
                  <div className="mt-3 flex items-center justify-between border-t border-border/70 pt-2.5 text-[11px]">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-muted-foreground">OFI</span>
                      <span
                        className={cn(
                          "font-mono font-semibold tabular-nums",
                          ob.ofi_zscore >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        )}
                      >
                        {ob.ofi_zscore >= 0 ? "+" : ""}
                        {ob.ofi_zscore.toFixed(2)}σ
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-muted-foreground">点差</span>
                      <span className="font-mono font-medium tabular-nums text-foreground">
                        {ob.spread_bps.toFixed(2)} bp
                      </span>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Cross-CEX Lead-Lag Signal Matrix Table (Full-bleed, tight alignment) */}
          <Card className="overflow-hidden shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  跨交易所 Lead-Lag 实时价差与最优 Maker / Taker 矩阵
                </h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  按净瞬态偏离绝对值降序排列，剔除长期结构性基差后评估真实可套利边际
                </p>
              </div>
              <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                共 {hftData?.lead_lag_signals?.length || 0} 条通道
              </Badge>
            </div>

            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-10 px-4 text-[11px]">标的</TableHead>
                  <TableHead className="h-10 px-4 text-[11px]">Follower 交易所</TableHead>
                  <TableHead className="h-10 px-4 text-right text-[11px]">Leader Micro</TableHead>
                  <TableHead className="h-10 px-4 text-right text-[11px]">Follower Mid</TableHead>
                  <TableHead className="h-10 px-4 text-right text-[11px]">净瞬态偏离</TableHead>
                  <TableHead className="h-10 px-4 text-right text-[11px]">点差</TableHead>
                  <TableHead className="h-10 px-4 text-[11px]">最优 Maker 报价 (A-S / C-J)</TableHead>
                  <TableHead className="h-10 px-4 text-right text-[11px]">执行模式 / 方向</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(hftData?.lead_lag_signals || []).length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="py-10 text-center text-xs text-muted-foreground"
                    >
                      暂无跨所 Lead-Lag 通道数据，请点击「刷新全量数据」或「立即扫描并执行」
                    </TableCell>
                  </TableRow>
                ) : (
                  (hftData?.lead_lag_signals || []).slice(0, 18).map((sig) => (
                  <TableRow key={sig.id} className="text-xs">
                    <TableCell className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-foreground">
                      {sig.symbol}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5">
                      <ExchangeBadge exchange={sig.follower_exchange} size="xs" />
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-foreground">
                      ${formatPrice(sig.leader_micro_price)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                      ${formatPrice(sig.follower_mid)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-md px-1.5 py-0.5 font-semibold",
                          sig.net_edge_bps > 0
                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : sig.net_edge_bps < 0
                            ? "bg-rose-500/10 text-rose-700 dark:text-rose-300"
                            : "text-muted-foreground"
                        )}
                      >
                        {sig.net_edge_bps > 0 ? "+" : ""}
                        {sig.net_edge_bps.toFixed(2)} bp
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                      {sig.follower_spread_bps.toFixed(2)} bp
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] tabular-nums">
                      {sig.maker_quote ? (
                        <div className="inline-flex items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-2 py-0.5">
                          <span className="text-emerald-700 dark:text-emerald-400">
                            买 {formatPrice(sig.maker_quote.bid_price)}
                          </span>
                          <span className="text-border">|</span>
                          <span className="text-rose-700 dark:text-rose-400">
                            卖 {formatPrice(sig.maker_quote.ask_price)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Badge
                          variant="outline"
                          className={cn(
                            "min-w-[66px] justify-center font-mono text-[10px]",
                            sig.execution_mode === "TAKER"
                              ? "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : sig.execution_mode === "MAKER"
                              ? "border-sky-500/35 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                              : "border-border/80 bg-muted/30 text-muted-foreground"
                          )}
                        >
                          {sig.execution_mode}
                        </Badge>
                        <Badge
                          variant={sig.recommended_side === "HOLD" ? "secondary" : "default"}
                          className={cn(
                            "min-w-[54px] justify-center font-mono text-[10px]",
                            sig.recommended_side === "LONG" &&
                              "bg-emerald-600 text-white hover:bg-emerald-600",
                            sig.recommended_side === "SHORT" &&
                              "bg-rose-600 text-white hover:bg-rose-600"
                          )}
                        >
                          {sig.recommended_side}
                        </Badge>
                      </div>
                    </TableCell>
                  </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>

          {/* Persisted HFT Execution Audit Trail */}
          <Card className="p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-2 pb-3.5">
              <h2 className="text-sm font-semibold text-foreground">
                高频套利 &amp; 做市成交审计记录
              </h2>
              <span className="font-mono text-[11px] text-muted-foreground">
                最近 {Math.min(10, (hftData?.recent_executions || []).length)} 条
              </span>
            </div>

            {(hftData?.recent_executions || []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
                暂无高频成交记录，点击上方「立即扫描并执行」或等待后台自动调度触发。
              </div>
            ) : (
              <div className="space-y-2.5">
                {(hftData?.recent_executions || []).slice(0, 10).map((ex) => (
                  <div
                    key={ex.id}
                    className={cn(
                      "rounded-xl border border-border/80 bg-muted/25 p-3.5 text-xs border-l-4",
                      ex.executed
                        ? "border-l-emerald-500"
                        : "border-l-muted-foreground/40"
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {ex.engine_type === "cex_equity_rth_arb"
                            ? "美股 RTH"
                            : "Crypto Lead-Lag"}
                        </Badge>
                        <ExchangeBadge exchange={ex.follower_exchange} size="xs" />
                        <span className="font-mono font-bold text-foreground">
                          {ex.symbol}
                        </span>
                        <Badge
                          className={cn(
                            "font-mono text-[10px]",
                            ex.recommended_side === "LONG"
                              ? "bg-emerald-600 text-white"
                              : ex.recommended_side === "SHORT"
                              ? "bg-rose-600 text-white"
                              : "bg-muted text-muted-foreground"
                          )}
                        >
                          {ex.recommended_side} · {ex.execution_mode}
                        </Badge>
                        {ex.executed ? (
                          <Badge
                            variant="outline"
                            className="gap-1 border-emerald-500/35 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
                          >
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            已成交开仓
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-[10px]">
                            监控 / 风控拦截
                          </Badge>
                        )}
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {formatDateTime(ex.created_at)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      {ex.reason}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>

        {/* ================= TAB 2: CEX US EQUITIES RTH ================= */}
        <TabsContent value="equity_rth" className="space-y-5">
          {cfgForm && (
            <Card className="p-5 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Building2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                    CEX 美股 · RTH 盘中跨市场做市 / 套利引擎
                  </div>
                  <p className="text-xs text-muted-foreground">
                    依据 WFE (2026) &amp; Dombrowski-Arshadi (2026)：盘中锚定 NASDAQ/NYSE 主市场报价捕获 CEX 美股折溢价，盘外切换 CME 股指期货贝塔防御报价，周末防跳空保护
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex h-9 items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 text-xs">
                    <AnimatedSwitch
                      size="sm"
                      checked={cfgForm.auto_execute_equity_rth}
                      onCheckedChange={(checked) => {
                        const next = {
                          ...cfgForm,
                          auto_execute_equity_rth: checked,
                        };
                        setCfgForm(next);
                        handleSaveConfig(next);
                      }}
                      label="开启美股 RTH 自动执行"
                    />
                    <span className="font-medium text-foreground">RTH 自动执行</span>
                  </div>

                  <div className="flex h-9 items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 text-xs">
                    <AnimatedSwitch
                      size="sm"
                      checked={cfgForm.allow_offhours_equity_sim}
                      onCheckedChange={(checked) => {
                        const next = {
                          ...cfgForm,
                          allow_offhours_equity_sim: checked,
                        };
                        setCfgForm(next);
                        handleSaveConfig(next);
                      }}
                      label="允许盘外延伸执行"
                    />
                    <span className="font-medium text-foreground">盘外延伸执行</span>
                  </div>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={savingCfg}
                    onClick={() => handleSaveConfig()}
                    className="h-9 gap-1.5 px-3 text-xs"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    保存参数
                  </Button>

                  <Button
                    size="sm"
                    disabled={scanningMode !== null}
                    onClick={() => handleHFTScan("equity_rth", true)}
                    className="h-9 gap-1.5 px-3.5 text-xs"
                  >
                    <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                    {scanningMode === "equity_rth"
                      ? "扫描执行中…"
                      : "扫描并执行美股套利"}
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3.5 rounded-xl border border-border/80 bg-muted/30 p-3.5 sm:grid-cols-3">
                <ParamField
                  label="RTH Taker 错价阈值"
                  unit="bps"
                  step="0.5"
                  value={cfgForm.equity_rth_taker_edge_bps}
                  onChange={(v) =>
                    setCfgForm({ ...cfgForm, equity_rth_taker_edge_bps: v })
                  }
                />
                <ParamField
                  label="RTH Maker 做市阈值"
                  unit="bps"
                  step="0.5"
                  value={cfgForm.equity_rth_maker_edge_bps}
                  onChange={(v) =>
                    setCfgForm({ ...cfgForm, equity_rth_maker_edge_bps: v })
                  }
                />
                <div className="min-w-0">
                  <Label className="mb-1.5 block text-[11px] font-medium text-muted-foreground">
                    当前美东时段与风控状态
                  </Label>
                  <div className="flex h-9 items-center justify-between gap-2 rounded-xl border border-input bg-background px-3 text-xs shadow-2xs">
                    <span className="truncate font-mono text-[11px] text-muted-foreground">
                      {hftData?.session_state || "OVERNIGHT_WEEKEND"}
                    </span>
                    <Badge
                      variant="outline"
                      className={cn("h-5 shrink-0 px-2 text-[10px]", sessionMeta.cls)}
                    >
                      {sessionMeta.short}
                    </Badge>
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* US Primary Equity Anchor Strip (Uniform 4/8 Grid with top accent) */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
            {(hftData?.us_equity_quotes || []).map((q) => {
              const up = q.change_pct >= 0;
              return (
                <Card
                  key={q.ticker}
                  className={cn(
                    "flex flex-col justify-between p-3.5 shadow-2xs border-t-2",
                    up
                      ? "border-t-emerald-500/60"
                      : "border-t-rose-500/60"
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-xs font-bold text-foreground">
                      {q.ticker}
                    </span>
                    <span className="truncate text-[10px] text-muted-foreground">
                      {q.exchange_name?.replace("NasdaqGS", "NASDAQ").slice(0, 6) || "US"}
                    </span>
                  </div>
                  <div className="mt-2 font-mono text-base font-bold tracking-tight tabular-nums text-foreground">
                    ${formatPrice(q.primary_price)}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px]">
                    <span className="text-[10px] text-muted-foreground">主市场</span>
                    <span
                      className={cn(
                        "font-mono font-semibold tabular-nums",
                        up
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {formatPct(q.change_pct)}
                    </span>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* CEX Equity vs Primary Dislocation Matrix */}
          <Card className="overflow-hidden shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  CEX 美股永续 / xStocks vs 美股主市场公允价偏离矩阵
                </h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  覆盖 Binance / OKX / Bitget / Gate 美股永续合约及 Bybit xStocks 实时盘口
                </p>
              </div>
              <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                {hftData?.equity_rth_signals?.length || 0} 组报价
              </Badge>
            </div>

            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-10 px-4 text-[11px]">美股标的</TableHead>
                  <TableHead className="h-10 px-4 text-[11px]">CEX 交易所</TableHead>
                  <TableHead className="h-10 px-4 text-[11px]">定价锚源</TableHead>
                  <TableHead className="h-10 px-4 text-right text-[11px]">主市场锚定价</TableHead>
                  <TableHead className="h-10 px-4 text-right text-[11px]">CEX Mid</TableHead>
                  <TableHead className="h-10 px-4 text-right text-[11px]">折溢价</TableHead>
                  <TableHead className="h-10 px-4 text-right text-[11px]">资金费率</TableHead>
                  <TableHead className="h-10 px-4 text-[11px]">最优做市报价 (A-S)</TableHead>
                  <TableHead className="h-10 px-4 text-right text-[11px]">模式 / 方向</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(hftData?.equity_rth_signals || []).length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={9}
                      className="py-10 text-center text-xs text-muted-foreground"
                    >
                      暂无 CEX 美股永续 / xStocks 偏离报价，请点击「扫描并执行美股套利」刷新盘口
                    </TableCell>
                  </TableRow>
                ) : (
                  (hftData?.equity_rth_signals || []).slice(0, 24).map((sig) => (
                  <TableRow key={sig.id} className="text-xs">
                    <TableCell className="whitespace-nowrap px-4 py-2.5 font-mono font-bold text-foreground">
                      {sig.symbol}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5">
                      <ExchangeBadge exchange={sig.follower_exchange} size="xs" />
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                      {sig.leader_exchange}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-foreground">
                      ${formatPrice(sig.leader_mid)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                      ${formatPrice(sig.follower_mid)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-md px-1.5 py-0.5 font-semibold",
                          sig.net_edge_bps > 0
                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : sig.net_edge_bps < 0
                            ? "bg-rose-500/10 text-rose-700 dark:text-rose-300"
                            : "text-muted-foreground"
                        )}
                      >
                        {sig.net_edge_bps > 0 ? "+" : ""}
                        {sig.net_edge_bps.toFixed(2)} bp
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                      {sig.funding_rate_bps.toFixed(2)} bp
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] tabular-nums">
                      {sig.maker_quote ? (
                        <div className="inline-flex items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-2 py-0.5">
                          <span className="text-emerald-700 dark:text-emerald-400">
                            买 {formatPrice(sig.maker_quote.bid_price)}
                          </span>
                          <span className="text-border">|</span>
                          <span className="text-rose-700 dark:text-rose-400">
                            卖 {formatPrice(sig.maker_quote.ask_price)}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            ±{sig.maker_quote.half_spread_bps.toFixed(1)}bp
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Badge
                          variant="outline"
                          className={cn(
                            "min-w-[66px] justify-center font-mono text-[10px]",
                            sig.execution_mode === "TAKER"
                              ? "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : sig.execution_mode === "MAKER"
                              ? "border-sky-500/35 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                              : "border-border/80 bg-muted/30 text-muted-foreground"
                          )}
                        >
                          {sig.execution_mode}
                        </Badge>
                        <Badge
                          variant={sig.recommended_side === "HOLD" ? "secondary" : "default"}
                          className={cn(
                            "min-w-[54px] justify-center font-mono text-[10px]",
                            sig.recommended_side === "LONG" &&
                              "bg-emerald-600 text-white hover:bg-emerald-600",
                            sig.recommended_side === "SHORT" &&
                              "bg-rose-600 text-white hover:bg-rose-600"
                          )}
                        >
                          {sig.recommended_side}
                        </Badge>
                      </div>
                    </TableCell>
                  </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* ================= TAB 3: US EARNINGS & MACRO AI ================= */}
        <TabsContent value="macro_ai" className="space-y-5">
          {/* Macro Regime AI Synthesis Spotlight (clean BeamCard layout, no negative margins) */}
          <BeamCard
            size="md"
            colorVariant="ocean"
            eyebrow="US MACROECONOMIC & EARNINGS AI ENGINE"
            title={
              ms?.headline || "正在同步 FRED 美联储宏观数据与 Nasdaq 实时财报…"
            }
            className="p-5 sm:p-6"
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className={cn("h-6 px-2.5 text-xs", macroRegime.cls)}>
                    {macroRegime.label}
                  </Badge>
                  <Badge variant="secondary" className="h-6 px-2.5 font-mono text-xs tabular-nums">
                    体制评分 {(ms?.score || 0) >= 0 ? "+" : ""}
                    {(ms?.score || 0).toFixed(2)} / 1.00
                  </Badge>
                  <Badge
                    variant="outline"
                    className="h-6 border-emerald-500/35 bg-emerald-500/10 px-2.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                  >
                    纯事件 &amp; 变化驱动（零定时空转 AI）
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {cfgForm && (
                    <div className="flex h-9 items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 text-xs">
                      <AnimatedSwitch
                        size="sm"
                        checked={cfgForm.auto_execute_macro_ai}
                        onCheckedChange={(checked) => {
                          const next = {
                            ...cfgForm,
                            auto_execute_macro_ai: checked,
                          };
                          setCfgForm(next);
                          handleSaveConfig(next);
                        }}
                        label="开启财报宏观 AI 自动下单"
                      />
                      <span className="font-medium text-foreground">
                        发现盈利机会自动下单
                      </span>
                    </div>
                  )}
                  <MetalButton
                    size="sm"
                    preset="chromatic"
                    disabled={aiRunningSymbol !== null}
                    onClick={() => handleMacroAIExecute()}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    {aiRunningSymbol === "__all__"
                      ? "全市场 AI 分析下单中…"
                      : "喂给 AI 分析并立即操作"}
                  </MetalButton>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
                <div className="rounded-xl border border-border/80 bg-muted/30 p-3.5">
                  <div className="text-[11px] font-medium text-muted-foreground">
                    加密货币宏观配置建议
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-foreground">
                    {ms?.crypto_bias || "—"}
                  </div>
                </div>

                <div className="rounded-xl border border-border/80 bg-muted/30 p-3.5">
                  <div className="text-[11px] font-medium text-muted-foreground">
                    CEX 美股宏观配置建议
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-foreground">
                    {ms?.equity_bias || "—"}
                  </div>
                </div>
              </div>
            </div>
          </BeamCard>

          {/* Official FRED + Market Macro Indicators Grid */}
          <Card className="p-5 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Activity className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                美国核心宏观经济指标（FRED 官方数据 + CME 期货 / VIX）
              </div>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                更新时间：{formatDateTime(ms?.updated_at)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {(ms?.indicators || []).map((ind) => (
                <div
                  key={ind.series_id}
                  className="flex flex-col justify-between rounded-xl border border-border/80 bg-muted/25 p-3.5 text-xs transition-colors hover:border-foreground/15"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono text-[11px] font-bold text-muted-foreground">
                      {ind.series_id}
                    </span>
                    <Badge
                      variant="outline"
                      className={cn(
                        "h-5 px-1.5 text-[10px]",
                        ind.impact_tag === "bullish_risk"
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : ind.impact_tag === "bearish_risk"
                          ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                          : "border-border text-muted-foreground"
                      )}
                    >
                      {ind.impact_tag === "bullish_risk"
                        ? "利多"
                        : ind.impact_tag === "bearish_risk"
                        ? "压制"
                        : "中性"}
                    </Badge>
                  </div>

                  <div className="mt-1.5 truncate text-xs font-medium text-foreground">
                    {ind.name}
                  </div>

                  <div className="mt-2.5 flex items-baseline justify-between font-mono tabular-nums">
                    <span className="text-lg font-bold tracking-tight text-foreground">
                      {ind.value}
                      <span className="ml-0.5 text-[11px] font-normal text-muted-foreground">
                        {ind.unit}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "text-[11px] font-medium",
                        ind.change > 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : ind.change < 0
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-muted-foreground"
                      )}
                    >
                      {ind.change > 0 ? "+" : ""}
                      {ind.change}
                    </span>
                  </div>

                  <div className="mt-2 border-t border-border/60 pt-1.5 font-mono text-[10px] text-muted-foreground">
                    观测期 {ind.observation_date}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Earnings EPS Surprises (PEAD) & Live Calendar */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            {/* Reported EPS Surprises */}
            <Card className="overflow-hidden shadow-2xs">
              <div className="border-b border-border px-5 py-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  核心可交易美股 · 最新财报 EPS 惊喜度 (PEAD)
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  点击单标的按钮，立即结合该股财报、宏观与盘口数据交由 AI 研判并执行交易
                </p>
              </div>

              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="h-10 px-4 text-[11px]">标的</TableHead>
                    <TableHead className="h-10 px-3 text-[11px]">财季</TableHead>
                    <TableHead className="h-10 px-3 text-right text-[11px]">实际 / 预期</TableHead>
                    <TableHead className="h-10 px-3 text-right text-[11px]">惊喜度</TableHead>
                    <TableHead className="h-10 px-3 text-center text-[11px]">评级</TableHead>
                    <TableHead className="h-10 px-4 text-right text-[11px]">AI 操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reportedEarnings.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={6}
                        className="py-10 text-center text-xs text-muted-foreground"
                      >
                        暂无已披露的财报 EPS 数据，可点击「刷新全量数据」同步
                      </TableCell>
                    </TableRow>
                  ) : (
                    reportedEarnings.map((ev) => {
                      const sm = earningsSentimentMeta(ev.sentiment);
                      const sp = ev.surprise_pct ?? 0;
                      const symKey = ev.cex_symbol || `${ev.symbol}/USDT`;
                      return (
                        <TableRow key={ev.id} className="text-xs">
                          <TableCell className="whitespace-nowrap px-4 py-2.5">
                            <div className="font-mono font-bold text-foreground">
                              {ev.symbol}
                            </div>
                            <div className="max-w-[115px] truncate text-[10px] text-muted-foreground">
                              {ev.company_name}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-muted-foreground">
                            {ev.fiscal_quarter}
                          </TableCell>
                          <TableCell className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums">
                            <strong className="text-foreground">
                              ${(ev.eps_actual ?? 0).toFixed(2)}
                            </strong>
                            <span className="text-muted-foreground">
                              {" "}
                              / ${ev.eps_forecast.toFixed(2)}
                            </span>
                          </TableCell>
                          <TableCell
                            className={cn(
                              "whitespace-nowrap px-3 py-2.5 text-right font-mono font-bold tabular-nums",
                              sp >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            )}
                          >
                            {sp >= 0 ? "+" : ""}
                            {sp.toFixed(2)}%
                          </TableCell>
                          <TableCell className="whitespace-nowrap px-3 py-2.5 text-center">
                            <Badge variant="outline" className={cn("text-[10px]", sm.cls)}>
                              {sm.label}
                            </Badge>
                          </TableCell>
                          <TableCell className="whitespace-nowrap px-4 py-2.5 text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={aiRunningSymbol !== null}
                              onClick={() => handleMacroAIExecute([symKey])}
                              className="h-7 gap-1 px-2.5 text-[11px]"
                            >
                              <Zap className="h-3 w-3" aria-hidden="true" />
                              {aiRunningSymbol === symKey ? "分析中…" : "AI 决策"}
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </Card>

            {/* Nasdaq Daily Earnings Calendar */}
            <Card className="overflow-hidden shadow-2xs">
              <div className="border-b border-border px-5 py-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <CalendarClock className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  Nasdaq 美股近期财报日历
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  BMO = 盘前发布 · AMC = 盘后发布；高市值科技与半导体财报会直接传导至 QQQ / NVDA 与加密情绪
                </p>
              </div>

              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="h-10 px-4 text-[11px]">股票</TableHead>
                    <TableHead className="h-10 px-3 text-[11px]">日期 / 时段</TableHead>
                    <TableHead className="h-10 px-3 text-right text-[11px]">市值</TableHead>
                    <TableHead className="h-10 px-3 text-right text-[11px]">一致预期 EPS</TableHead>
                    <TableHead className="h-10 px-4 text-right text-[11px]">分析师</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {calendarEarnings.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-10 text-center text-xs text-muted-foreground"
                      >
                        暂无近期 Nasdaq 待发布财报日程
                      </TableCell>
                    </TableRow>
                  ) : (
                    calendarEarnings.slice(0, 10).map((ev) => (
                      <TableRow key={ev.id} className="text-xs">
                        <TableCell className="whitespace-nowrap px-4 py-2.5">
                          <div className="font-mono font-bold text-foreground">
                            {ev.symbol}
                          </div>
                          <div className="max-w-[160px] truncate text-[10px] text-muted-foreground">
                            {ev.company_name}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px]">
                          <span className="text-foreground">{ev.report_date}</span>
                          <Badge variant="secondary" className="ml-1.5 px-1.5 py-0 text-[10px]">
                            {ev.report_time}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                          {ev.market_cap_str || "—"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-foreground">
                          {ev.eps_forecast !== 0
                            ? `$${ev.eps_forecast.toFixed(2)}`
                            : "—"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                          {ev.num_estimates} 家
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </Card>
          </div>

          {/* AI Macro & Earnings Decision + Execution Feed */}
          <Card className="p-5 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <BrainCircuit className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                AI 财报 / 宏观综合决策与自动执行台账
              </div>
              {lastAIResult && (
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-500/10 font-mono text-[11px] text-emerald-700 dark:text-emerald-300"
                >
                  最新一轮：自动执行 {lastAIResult.executed_count} 笔 · 扫描{" "}
                  {lastAIResult.decisions.length} 标的
                </Badge>
              )}
            </div>

            {recentMacroDecisions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border py-10 text-center text-xs text-muted-foreground">
                点击上方「喂给 AI 分析并立即操作」按钮，结合实时 FRED 宏观数据与 Nasdaq 财报进行决策并自动下单。
              </div>
            ) : (
              <div className="space-y-3">
                {recentMacroDecisions.map((dec) => (
                  <div
                    key={dec.id}
                    className={cn(
                      "rounded-xl border border-border/80 bg-muted/25 p-4 text-xs border-l-4",
                      dec.executed
                        ? "border-l-emerald-500"
                        : !dec.risk_approved
                        ? "border-l-rose-500"
                        : "border-l-muted-foreground/35"
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <ExchangeBadge exchange={dec.exchange} size="xs" />
                        <span className="font-mono text-sm font-bold text-foreground">
                          {dec.symbol}
                        </span>
                        <Badge
                          className={cn(
                            "font-mono text-[10px]",
                            dec.action === "LONG"
                              ? "bg-emerald-600 text-white"
                              : dec.action === "SHORT"
                              ? "bg-rose-600 text-white"
                              : dec.action === "CLOSE"
                              ? "bg-amber-600 text-white"
                              : "bg-muted text-muted-foreground"
                          )}
                        >
                          {dec.action === "LONG" && (
                            <TrendingUp className="mr-1 h-3 w-3" aria-hidden="true" />
                          )}
                          {dec.action === "SHORT" && (
                            <TrendingDown className="mr-1 h-3 w-3" aria-hidden="true" />
                          )}
                          {dec.action}
                        </Badge>
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px] tabular-nums"
                        >
                          置信度 {(dec.confidence * 100).toFixed(0)}%
                        </Badge>
                        <Badge
                          variant="secondary"
                          className="font-mono text-[10px] tabular-nums"
                        >
                          参考价 ${formatPrice(dec.reference_price)} ·{" "}
                          {dec.suggested_leverage}x
                        </Badge>
                        {dec.executed ? (
                          <Badge
                            variant="outline"
                            className="gap-1 border-emerald-500/35 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
                          >
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            已自动下单执行
                          </Badge>
                        ) : !dec.risk_approved ? (
                          <Badge
                            variant="outline"
                            className="gap-1 border-rose-500/35 bg-rose-500/10 text-[10px] text-rose-700 dark:text-rose-300"
                          >
                            <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                            风控拦截: {dec.risk_reason}
                          </Badge>
                        ) : null}
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {formatDateTime(dec.created_at)}
                      </span>
                    </div>

                    <p className="mt-2.5 leading-relaxed text-muted-foreground">
                      {dec.reasoning}
                    </p>

                    {dec.signals && dec.signals.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {dec.signals.slice(0, 6).map((sig, idx) => (
                          <span
                            key={idx}
                            className="rounded-md border border-border/80 bg-background px-2 py-0.5 text-[11px] text-muted-foreground"
                          >
                            {sig}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>

        {/* ================= TAB 4: FREE REAL-TIME EVENT SNIPER & LIVE PUSH ================= */}
        <TabsContent value="events" className="space-y-5">
          <EventSniperPanel data={eventsData} onRefresh={loadAll} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
