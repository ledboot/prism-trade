"use client";

import React, { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Activity,
  BellRing,
  Bot,
  Check,
  Clock,
  Copy,
  Crosshair,
  ExternalLink,
  Flame,
  Newspaper,
  Play,
  Plus,
  Radio,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Webhook,
  Zap,
} from "lucide-react";
import { apiFetch, formatDateTime } from "@/lib/api";
import {
  CatalystTriggerResponse,
  EventsOverviewResponse,
  FeedStatus,
  ScheduledCatalyst,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AnimatedSwitch } from "@/components/spectrumui/animated-switch";
import { HoldToConfirmButton } from "@/components/spectrumui/hold-to-confirm";

interface EventSniperPanelProps {
  data: EventsOverviewResponse | null;
  onRefresh: () => Promise<void>;
}

function stateBadgeMeta(state: string): { label: string; cls: string } {
  switch (state) {
    case "BURST_WAITING":
      return {
        label: "BURST 弹性守候中",
        cls: "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300 animate-pulse motion-reduce:animate-none",
      };
    case "ARMED":
      return {
        label: "ARMED 剧本已武装",
        cls: "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300",
      };
    case "TRIGGERED":
      return {
        label: "TRIGGERED 已零延迟触发",
        cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
      };
    case "POST_EVENT_AI":
      return {
        label: "POST_EVENT AI 精研中",
        cls: "border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-300",
      };
    case "COMPLETED":
      return {
        label: "已完成闭环",
        cls: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      };
    case "EXPIRED":
      return {
        label: "窗口超时未异动",
        cls: "border-border bg-muted text-muted-foreground",
      };
    default:
      return {
        label: "SCHEDULED 待武装",
        cls: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
      };
  }
}

function sourceBadgeMeta(source: string): { label: string; cls: string } {
  switch (source) {
    case "tree_news_ws":
      return {
        label: "Tree News WS",
        cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      };
    case "sec_edgar_8k":
      return {
        label: "SEC EDGAR 8-K",
        cls: "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
      };
    case "yahoo_rss":
      return {
        label: "Yahoo 美股 RSS",
        cls: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
      };
    case "alpaca_ws":
      return {
        label: "Alpaca Benzinga WS",
        cls: "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
      };
    case "market_shock":
      return {
        label: "盘口提前异动",
        cls: "border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-300",
      };
    case "webhook":
      return {
        label: "Webhook 推送",
        cls: "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300",
      };
    case "earnings_diff":
      return {
        label: "财报落地 Diff",
        cls: "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
      };
    case "macro_diff":
      return {
        label: "宏观突变 Diff",
        cls: "border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-300",
      };
    case "rth_open":
      return {
        label: "美股 RTH 开盘",
        cls: "border-sky-500/35 bg-sky-500/15 text-sky-700 dark:text-sky-300",
      };
    default:
      return {
        label: source || "实时源",
        cls: "border-border bg-muted text-muted-foreground",
      };
  }
}

function formatCountdown(scheduledAtISO: string, nowMs: number, state: string): { text: string; isPast: boolean } {
  const targetMs = new Date(scheduledAtISO).getTime();
  if (nowMs <= 0 || Number.isNaN(targetMs)) return { text: "--", isPast: false };
  const diffSec = Math.round((targetMs - nowMs) / 1000);
  const abs = Math.abs(diffSec);

  const fmt = (s: number) => {
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s`;
    return `${String(m).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s`;
  };

  if (diffSec > 0) {
    return { text: `T-${fmt(abs)}`, isPast: false };
  }
  if (state === "BURST_WAITING") {
    return { text: `+${fmt(abs)} 延迟守候`, isPast: true };
  }
  return { text: `已过 ${fmt(abs)}`, isPast: true };
}

function defaultLocalDatetimeValue(minutesFromNow = 25): string {
  const d = new Date(Date.now() + minutesFromNow * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function EventSniperPanel({ data, onRefresh }: EventSniperPanelProps) {
  const formId = useId();
  const [nowMs, setNowMs] = useState<number>(0);
  const [origin, setOrigin] = useState("http://localhost:3000");
  const [filterMode, setFilterMode] = useState<"all" | "active" | "done">("all");
  const [syncing, setSyncing] = useState(false);
  const [armingId, setArmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Add Catalyst Dialog state
  const [addOpen, setAddOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState<"macro" | "earnings" | "custom">("macro");
  const [newImpact, setNewImpact] = useState<"High" | "Medium">("High");
  const [newScheduledLocal, setNewScheduledLocal] = useState("");
  const [newSymbols, setNewSymbols] = useState("BTC/USDT,ETH/USDT,NVDA/USDT");
  const [newForecast, setNewForecast] = useState("");
  const [newPrevious, setNewPrevious] = useState("");
  const [newPreArm, setNewPreArm] = useState(30);
  const [newGrace, setNewGrace] = useState(20);
  const [newArmNow, setNewArmNow] = useState(true);

  // Trigger Catalyst Dialog state
  const [triggerTarget, setTriggerTarget] = useState<ScheduledCatalyst | null>(null);
  const [triggerActual, setTriggerActual] = useState("");
  const [triggerSentiment, setTriggerSentiment] = useState<"auto" | "bullish" | "bearish">("auto");
  const [triggering, setTriggering] = useState(false);

  // Webhook Help & Test Dialog state
  const [webhookOpen, setWebhookOpen] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);

  useEffect(() => {
    setNowMs(Date.now());
    setOrigin(window.location.origin);
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const catalysts = data?.catalysts || [];
  const liveNews = data?.live_news || [];
  const feedStatuses: FeedStatus[] = data?.feed_statuses || [];
  const activeBoosts = data?.active_spread_boosts || {};
  const boostEntries = Object.entries(activeBoosts);

  const filteredCatalysts = useMemo(() => {
    if (filterMode === "active") {
      return catalysts.filter(
        (c) => c.state === "SCHEDULED" || c.state === "ARMED" || c.state === "BURST_WAITING"
      );
    }
    if (filterMode === "done") {
      return catalysts.filter(
        (c) =>
          c.state === "TRIGGERED" ||
          c.state === "POST_EVENT_AI" ||
          c.state === "COMPLETED" ||
          c.state === "EXPIRED"
      );
    }
    return catalysts;
  }, [catalysts, filterMode]);

  const activeCount = catalysts.filter(
    (c) => c.state === "SCHEDULED" || c.state === "ARMED" || c.state === "BURST_WAITING"
  ).length;
  const armedOrBurstCount = catalysts.filter(
    (c) => c.state === "ARMED" || c.state === "BURST_WAITING"
  ).length;

  const handleSyncCalendars = async () => {
    setSyncing(true);
    try {
      const res = await apiFetch<{ synced_count: number }>("/events/sync-calendar", {
        method: "POST",
      });
      await onRefresh();
      toast.success(
        `免费事件日历与实时源同步完成：更新 ${res.synced_count} 场宏观/财报事件，并触发 SEC 8-K / Tree News / Yahoo 快讯拉取`
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  const handleArmCatalyst = async (cat: ScheduledCatalyst) => {
    setArmingId(cat.id);
    try {
      await apiFetch(`/events/catalysts/${cat.id}/arm`, { method: "POST" });
      await onRefresh();
      toast.success(`「${cat.title}」AI 战前预演剧本已武装，并激活做市价差防跳空保护`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setArmingId(null);
    }
  };

  const handleDeleteCatalyst = async (cat: ScheduledCatalyst) => {
    setDeletingId(cat.id);
    try {
      await apiFetch(`/events/catalysts/${cat.id}`, { method: "DELETE" });
      await onRefresh();
      toast.success(`已移除事件「${cat.title}」`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeletingId(null);
    }
  };

  const handleCreateCatalyst = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newScheduledLocal) {
      toast.error("请填写事件名称与精确公布时间");
      return;
    }
    const iso = new Date(newScheduledLocal).toISOString();
    const syms = newSymbols
      .split(/[,，\s]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .map((s) => (s.includes("/") ? s : `${s}/USDT`));

    setCreating(true);
    try {
      await apiFetch("/events/catalysts", {
        method: "POST",
        body: JSON.stringify({
          title: newTitle.trim(),
          category: newCategory,
          impact: newImpact,
          symbols: syms.length > 0 ? syms : ["BTC/USDT", "NVDA/USDT"],
          scheduled_at: iso,
          pre_arm_minutes: Number(newPreArm) || 30,
          grace_minutes: Number(newGrace) || 20,
          forecast_str: newForecast.trim(),
          previous_str: newPrevious.trim(),
          auto_execute: true,
          arm_now: newArmNow,
        }),
      });
      toast.success(
        newArmNow
          ? `精准事件「${newTitle.trim()}」已创建并完成 AI 战前剧本预武装`
          : `精准事件「${newTitle.trim()}」已加入狙击日程`
      );
      setAddOpen(false);
      setNewTitle("");
      setNewForecast("");
      setNewPrevious("");
      await onRefresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleTriggerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!triggerTarget) return;
    setTriggering(true);
    try {
      const res = await apiFetch<CatalystTriggerResponse>(
        `/events/catalysts/${triggerTarget.id}/trigger`,
        {
          method: "POST",
          body: JSON.stringify({
            actual: triggerActual.trim(),
            sentiment: triggerSentiment === "auto" ? "" : triggerSentiment,
            detail: triggerActual.trim()
              ? `控制台录入实际值 ${triggerActual.trim()}（预期 ${triggerTarget.forecast_str || "无"}）`
              : "控制台一键触发预演剧本",
          }),
        }
      );
      toast.success(
        `事件触发完成：方向 ${res.direction} · 自动成交 ${res.executed_count} 笔 · ${res.message}`
      );
      setTriggerTarget(null);
      setTriggerActual("");
      setTriggerSentiment("auto");
      await onRefresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setTriggering(false);
    }
  };

  const webhookCurl = `curl -X POST "${origin}${data?.webhook_path || "/api/v1/events/webhook"}" \\
  -H "Content-Type: application/json" \\
  -H "X-Prism-Webhook-Token: prism-free-webhook-2026" \\
  -d '{
    "title": "US CPI YoY Released Below Consensus",
    "symbol": "BTC/USDT",
    "actual": "2.6%",
    "forecast": "2.9%",
    "sentiment": "bullish",
    "source": "telegram_bot"
  }'`;

  const handleCopyCurl = async () => {
    try {
      await navigator.clipboard.writeText(webhookCurl);
      setCopiedCurl(true);
      toast.success("Webhook 推送示例命令已复制");
      setTimeout(() => setCopiedCurl(false), 2000);
    } catch {
      toast.error("复制失败，请手动选中复制");
    }
  };

  const handleTestWebhookPush = async () => {
    setTestingWebhook(true);
    try {
      const res = await apiFetch<{ status: string; executed_count: number }>(
        "/events/webhook",
        {
          method: "POST",
          body: JSON.stringify({
            title: "模拟外部实时快讯：美联储偏鸽派表态触发风险资产共振",
            symbol: "BTC/USDT",
            sentiment: "bullish",
            source: "console_webhook_test",
            auto_execute: false,
          }),
        }
      );
      toast.success(`Webhook 链路联调成功（${res.status}，已写入实时推送流并完成校验）`);
      await onRefresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setTestingWebhook(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Control & Zero-LLM-Latency Protection Bar */}
      <Card className="p-4 shadow-2xs sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-start gap-2">
              <Crosshair className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-sm font-semibold leading-snug text-foreground">
                  免费实时事件推送 · 零延迟战前剧本狙击引擎（$0/月）
                </span>
                <Badge
                  variant="outline"
                  className={cn(
                    "h-auto min-h-5 shrink-0 rounded-md px-2 py-0.5 font-mono text-[10px] font-medium",
                    data?.burst_mode_active
                      ? "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300 animate-pulse motion-reduce:animate-none"
                      : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  )}
                >
                  <Radio className="mr-1 h-3 w-3 shrink-0" aria-hidden="true" />
                  {data?.burst_mode_active
                    ? "BURST 弹性高频守候中 (2s/4s)"
                    : `实时推送待命 · ${armedOrBurstCount} 场已武装`}
                </Badge>
              </div>
            </div>
            <p className="max-w-3xl text-xs leading-relaxed text-muted-foreground">
              已完全关闭固定定时 AI 轮询（<strong>零空转</strong>）：通过免费 <strong>Tree News WS</strong> +{" "}
              <strong>SEC EDGAR 8-K 官方流</strong> +{" "}
              <strong>ForexFactory 精确秒级日历</strong> +{" "}
              <strong>Yahoo 美股 RSS</strong> +{" "}
              <strong>财报/宏观/RTH 数据变化 Diff</strong> +{" "}
              <strong>标准 Webhook</strong>，仅在真实事件或数据变化时精准唤醒单标的 AI / 零延迟战前剧本，并覆盖提前偷跑与延迟发布。
            </p>
          </div>

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center lg:shrink-0">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setWebhookOpen(true)}
              className="h-9 justify-center gap-1.5 px-3 text-xs"
            >
              <Webhook className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Webhook 接入
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleSyncCalendars}
              disabled={syncing}
              className="h-9 justify-center gap-1.5 px-3 text-xs"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5 shrink-0", syncing && "animate-spin")}
                aria-hidden="true"
              />
              {syncing ? "同步中…" : "同步免费日历"}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setNewScheduledLocal(defaultLocalDatetimeValue(25));
                setAddOpen(true);
              }}
              className="col-span-2 h-9 justify-center gap-1.5 px-3.5 text-xs sm:col-span-1"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              添加精准事件（如 02:20）
            </Button>
          </div>
        </div>

        {/* Active HFT Spread Protection Ribbon */}
        {boostEntries.length > 0 && (
          <div className="mt-4 flex flex-col gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 sm:flex-row sm:flex-wrap sm:items-center sm:px-3.5 sm:py-2 dark:text-amber-300">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-medium leading-snug">
                事件防毒流保护已激活（Avellaneda-Stoikov 做市价差自动拓宽）：
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pl-6 sm:pl-0">
              {boostEntries.map(([sym, mult]) => (
                <Badge
                  key={sym}
                  variant="outline"
                  className="border-amber-500/40 bg-background/80 font-mono text-[11px] tabular-nums"
                >
                  {sym} ×{mult.toFixed(1)}
                </Badge>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* 2. Free Real-Time Push Feeds Status Ribbon */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {feedStatuses.map((f) => (
          <Card key={f.id} className="flex flex-col justify-between p-3.5 shadow-2xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full",
                    f.connected
                      ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)]"
                      : "bg-muted-foreground/40"
                  )}
                />
                <span className="truncate text-xs font-semibold text-foreground" title={f.name}>
                  {f.name}
                </span>
              </div>
              <Badge
                variant="secondary"
                className="h-auto min-h-4 shrink-0 px-1.5 py-0.5 font-mono text-[9px] font-medium"
              >
                {f.cost_tier}
              </Badge>
            </div>

            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <span className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                {f.protocol}
              </span>
              <span className="font-mono text-sm font-bold tabular-nums text-foreground">
                {f.message_count}
                <span className="ml-0.5 text-[10px] font-normal text-muted-foreground">条</span>
              </span>
            </div>

            <p
              className="mt-2 truncate border-t border-border/60 pt-1.5 text-[11px] text-muted-foreground"
              title={f.detail}
            >
              {f.detail || (f.connected ? "连接正常" : "待配置 / 休眠")}
            </p>
          </Card>
        ))}
      </div>

      {/* 3. Scheduled Catalyst Sniper Queue */}
      <Card className="overflow-hidden shadow-2xs">
        <div className="flex flex-col gap-3 border-b border-border/70 px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-2">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="text-sm font-semibold leading-snug text-foreground">
                精准事件狙击日程（弹性窗口 · 提前偷跑 + 延迟发布双兜底）
              </h3>
              <Badge variant="secondary" className="shrink-0 font-mono text-[10px] tabular-nums">
                待执行 {activeCount} / 共 {catalysts.length}
              </Badge>
            </div>
          </div>

          <Tabs
            value={filterMode}
            onValueChange={(v) => setFilterMode(v as "all" | "active" | "done")}
            className="w-full sm:w-auto lg:shrink-0"
          >
            <TabsList className="flex h-auto min-h-9 w-full items-center gap-0.5 rounded-lg p-1 sm:inline-flex sm:min-h-8 sm:w-auto sm:p-0.5">
              <TabsTrigger value="all" className="shrink-0 px-3 py-1 text-[11px] sm:px-2.5">
                全部
              </TabsTrigger>
              <TabsTrigger value="active" className="flex-1 px-2 py-1 text-[11px] sm:flex-none sm:px-2.5">
                待触发 / 守候中
              </TabsTrigger>
              <TabsTrigger value="done" className="flex-1 px-2 py-1 text-[11px] sm:flex-none sm:px-2.5">
                已触发 / 归档
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {filteredCatalysts.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center text-xs text-muted-foreground sm:px-5">
            <BellRing className="h-6 w-6 opacity-40" aria-hidden="true" />
            <p>暂无符合筛选条件的精准事件，可点击上方「同步免费日历」或「添加精准事件」</p>
          </div>
        ) : (
          <div className="divide-y divide-border/70">
            {filteredCatalysts.map((cat) => {
              const stMeta = stateBadgeMeta(cat.state);
              const cd = formatCountdown(cat.scheduled_at, nowMs, cat.state);
              const pb = cat.playbook;
              const isActive =
                cat.state === "SCHEDULED" ||
                cat.state === "ARMED" ||
                cat.state === "BURST_WAITING";

              return (
                <div key={cat.id} className="space-y-3 p-4 transition-colors hover:bg-muted/20 sm:px-5">
                  {/* Top Row: Event Content + Responsive Action Bar */}
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      {/* Status & Countdown Strip */}
                      <div className="flex items-start justify-between gap-2 sm:justify-start">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
                          <Badge
                            variant="outline"
                            className={cn(
                              "h-auto min-h-5 shrink-0 px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                              cat.impact === "High"
                                ? "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                                : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                            )}
                          >
                            {cat.impact === "High" ? "高影响" : "中影响"}
                          </Badge>
                          <Badge variant="secondary" className="h-auto min-h-5 shrink-0 px-1.5 py-0.5 text-[10px]">
                            {cat.category === "earnings"
                              ? "财报"
                              : cat.category === "macro"
                              ? "美国宏观"
                              : "自定义"}
                          </Badge>
                          <Badge
                            variant="outline"
                            className={cn("h-auto min-h-5 shrink-0 px-2 py-0.5 text-[10px] font-medium", stMeta.cls)}
                          >
                            {stMeta.label}
                          </Badge>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums",
                            cd.isPast && cat.state === "BURST_WAITING"
                              ? "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                              : !cd.isPast
                              ? "border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                              : "border-border bg-muted/50 text-muted-foreground"
                          )}
                        >
                          {cd.text}
                        </span>
                      </div>

                      {/* Event Title */}
                      <h4 className="break-words text-sm font-semibold leading-snug text-foreground">
                        {cat.title}
                      </h4>

                      {/* Metadata Bar */}
                      <div className="flex flex-col gap-1.5 text-xs text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-1.5">
                        <span className="font-mono tabular-nums">
                          公布时间：<strong className="text-foreground">{formatDateTime(cat.scheduled_at)}</strong>
                        </span>
                        <span className="font-mono tabular-nums">
                          窗口：T-{cat.pre_arm_minutes}m 武装 / +{cat.grace_minutes}m 弹性守候
                        </span>
                        {(cat.forecast_str || cat.previous_str || cat.actual_str) && (
                          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono tabular-nums">
                            {cat.previous_str && <span>前值 {cat.previous_str}</span>}
                            {cat.forecast_str && (
                              <span>
                                预期 <strong className="text-foreground">{cat.forecast_str}</strong>
                              </span>
                            )}
                            {cat.actual_str && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                                实际 {cat.actual_str}
                              </span>
                            )}
                          </span>
                        )}
                      </div>

                      {/* Target Symbols */}
                      {(cat.symbols || []).length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {(cat.symbols || []).map((s) => (
                            <span
                              key={s}
                              className="rounded border border-border/80 bg-background px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground"
                            >
                              {s}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Row Actions */}
                    <div className="flex w-full flex-wrap items-center gap-2 border-t border-border/60 pt-2.5 lg:w-auto lg:shrink-0 lg:border-t-0 lg:pt-0">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={armingId === cat.id}
                        onClick={() => handleArmCatalyst(cat)}
                        className="h-8 flex-1 justify-center gap-1 px-2.5 text-[11px] sm:flex-none"
                      >
                        <Sparkles
                          className={cn("h-3 w-3 shrink-0", armingId === cat.id && "animate-spin")}
                          aria-hidden="true"
                        />
                        {pb ? "重演剧本" : "武装 AI 剧本"}
                      </Button>
                      <Button
                        size="sm"
                        variant={isActive ? "default" : "secondary"}
                        onClick={() => {
                          setTriggerTarget(cat);
                          setTriggerActual(cat.actual_str || "");
                          setTriggerSentiment("auto");
                        }}
                        className="h-8 flex-1 justify-center gap-1 px-2.5 text-[11px] sm:flex-none"
                      >
                        <Play className="h-3 w-3 shrink-0" aria-hidden="true" />
                        录入实际值 / 触发
                      </Button>
                      <HoldToConfirmButton
                        size="sm"
                        duration={850}
                        disabled={deletingId === cat.id}
                        label="长按删除"
                        confirmedLabel="已删除"
                        onConfirm={() => handleDeleteCatalyst(cat)}
                        className="w-full sm:w-auto"
                      />
                    </div>
                  </div>

                  {/* Pre-Armed AI Playbook Box */}
                  {pb && (
                    <div className="rounded-lg border border-border/80 bg-muted/30 p-3 text-xs">
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-start gap-2">
                          <Bot className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-600 dark:text-violet-400" aria-hidden="true" />
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span className="break-words font-semibold leading-snug text-foreground">
                              AI 战前零延迟剧本（{pb.model_name}）
                            </span>
                            {pb.inverted_metric && (
                              <Badge
                                variant="outline"
                                className="h-auto min-h-4 border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] leading-tight text-amber-700 dark:text-amber-300"
                              >
                                反向指标：低于预期利多风险资产
                              </Badge>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] tabular-nums text-muted-foreground">
                          <span className="rounded border border-border/70 bg-background px-1.5 py-0.5">
                            杠杆 {pb.suggested_leverage.toFixed(1)}x
                          </span>
                          <span className="rounded border border-border/70 bg-background px-1.5 py-0.5">
                            仓位 {pb.suggested_size_pct.toFixed(0)}%
                          </span>
                          <span className="rounded border border-border/70 bg-background px-1.5 py-0.5">
                            SL {pb.stop_loss_pct.toFixed(1)}% / TP {pb.take_profit_pct.toFixed(1)}% / 追踪 {pb.trailing_stop_pct.toFixed(1)}%
                          </span>
                          <span className="rounded border border-border/70 bg-background px-1.5 py-0.5">
                            防跳空价差 ×{pb.mm_spread_multiplier.toFixed(1)}
                          </span>
                          <span className="rounded border border-border/70 bg-background px-1.5 py-0.5">
                            异动直触 ≥{pb.shock_ret_threshold_pct.toFixed(2)}% / OFI≥{pb.ofi_z_threshold.toFixed(1)}σ
                          </span>
                        </div>
                      </div>

                      <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-2">
                        <div className="flex items-start gap-1.5 rounded-md border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-2">
                          <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          <span className="min-w-0 break-words text-[11px] leading-relaxed text-foreground">
                            <strong className="text-emerald-700 dark:text-emerald-300">
                              [{pb.bullish_action}]
                            </strong>{" "}
                            {pb.bullish_condition}
                          </span>
                        </div>
                        <div className="flex items-start gap-1.5 rounded-md border border-rose-500/25 bg-rose-500/5 px-2.5 py-2">
                          <TrendingDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                          <span className="min-w-0 break-words text-[11px] leading-relaxed text-foreground">
                            <strong className="text-rose-700 dark:text-rose-300">
                              [{pb.bearish_action}]
                            </strong>{" "}
                            {pb.bearish_condition}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Trigger Audit Strip */}
                  {cat.trigger_source && (
                    <div className="flex flex-col gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-[11px] sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 flex-1 items-start gap-2 text-foreground">
                        <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        <div className="min-w-0 space-y-0.5 break-words leading-relaxed">
                          <span className="font-mono font-semibold">
                            触发源: {cat.trigger_source}
                          </span>
                          {cat.trigger_detail && (
                            <>
                              <span className="mx-1.5 hidden text-muted-foreground sm:inline">|</span>
                              <span className="block text-foreground/90 sm:inline">
                                {cat.trigger_detail}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2 pl-5.5 font-mono tabular-nums text-muted-foreground sm:pl-0">
                        {cat.executed_count > 0 && (
                          <Badge className="h-auto min-h-4 bg-emerald-600 px-1.5 py-0.5 text-[10px] text-white">
                            已自动成交 {cat.executed_count} 笔
                          </Badge>
                        )}
                        {cat.triggered_at && <span>{formatDateTime(cat.triggered_at)}</span>}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* 4. Real-Time Breaking News Push Stream */}
      <Card className="overflow-hidden shadow-2xs">
        <div className="flex flex-col gap-2 border-b border-border/70 px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-2">
            <Newspaper className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="text-sm font-semibold leading-snug text-foreground">
                免费实时事件推送流（Tree News WS · SEC 8-K · Yahoo 美股 RSS · Webhook · 盘口异动）
              </h3>
              <Badge variant="secondary" className="shrink-0 font-mono text-[10px] tabular-nums">
                {liveNews.length} 条
              </Badge>
            </div>
          </div>
          <span className="pl-6 text-[11px] leading-relaxed text-muted-foreground lg:shrink-0 lg:pl-0">
            纯事件 &amp; 数据变化驱动：命中日程、财报实际值落地、宏观/VIX 突变或 RTH 开盘时精准触发
          </span>
        </div>

        {liveNews.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center text-xs text-muted-foreground sm:px-5">
            <Activity className="h-6 w-6 opacity-40" aria-hidden="true" />
            <p>实时推送流连接中，点击上方「同步免费日历」可立即拉取最新 SEC 8-K / Tree News / Yahoo 快讯</p>
          </div>
        ) : (
          <div className="divide-y divide-border/70">
            {liveNews.slice(0, 25).map((ev) => {
              const srcMeta = sourceBadgeMeta(ev.source);
              return (
                <div
                  key={ev.id}
                  className="flex flex-col gap-1.5 px-4 py-3 text-xs transition-colors hover:bg-muted/20 sm:flex-row sm:items-start sm:justify-between sm:gap-3 sm:px-5"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className={cn("h-auto min-h-5 px-1.5 py-0.5 font-mono text-[10px]", srcMeta.cls)}
                      >
                        {srcMeta.label}
                      </Badge>
                      {ev.urgency === "critical" && (
                        <Badge
                          variant="outline"
                          className="h-auto min-h-5 gap-0.5 border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-700 dark:text-rose-300"
                        >
                          <Flame className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                          CRITICAL
                        </Badge>
                      )}
                      {ev.sentiment !== "neutral" && (
                        <Badge
                          variant="outline"
                          className={cn(
                            "h-auto min-h-5 px-1.5 py-0.5 text-[10px]",
                            ev.sentiment === "bullish"
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                          )}
                        >
                          {ev.sentiment === "bullish" ? "利多" : "利空"}
                        </Badge>
                      )}
                      {(ev.symbols || []).map((s) => (
                        <span
                          key={s}
                          className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                        >
                          {s}
                        </span>
                      ))}
                      {ev.ai_triggered && (
                        <Badge
                          variant="outline"
                          className="h-auto min-h-5 border-violet-500/35 bg-violet-500/10 px-1.5 py-0.5 text-[10px] text-violet-700 dark:text-violet-300"
                        >
                          已唤醒引擎 {ev.executed_trades > 0 ? `· 成交 ${ev.executed_trades} 笔` : ""}
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-start gap-1.5">
                      <span className="min-w-0 break-words font-medium leading-snug text-foreground">
                        {ev.title}
                      </span>
                      {ev.url && (
                        <a
                          href={ev.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="查看原文"
                          className="mt-0.5 inline-flex shrink-0 items-center rounded-xs text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25"
                          title="查看原文"
                        >
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                    {ev.summary && ev.summary !== ev.title && (
                      <p className="line-clamp-2 break-words text-[11px] leading-relaxed text-muted-foreground sm:line-clamp-1">
                        {ev.summary}
                      </p>
                    )}
                  </div>

                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                    {formatDateTime(ev.published_at || ev.received_at)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Dialog A: Add Custom Scheduled Catalyst (e.g. Tonight 02:20 BJT) */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-[540px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Crosshair className="h-4 w-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
              添加精准事件狙击日程
            </DialogTitle>
            <DialogDescription className="text-xs">
              支持精确到分钟/秒的本地时间（如北京时间 02:20）。系统将自动在公布前预武装 AI 剧本、拓宽做市防跳空价差，并开启提前偷跑与延迟弹性守候。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateCatalyst} className="space-y-5">
            <div>
              <Label htmlFor={`${formId}-title`} className="text-xs">
                事件名称
              </Label>
              <Input
                id={`${formId}-title`}
                placeholder="例如：美国核心 CPI 公布 / NVDA Q3 财报发布"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor={`${formId}-category`} className="text-xs">
                  事件类别
                </Label>
                <Select
                  value={newCategory}
                  onValueChange={(v) => {
                    const val = v as "macro" | "earnings" | "custom";
                    setNewCategory(val);
                    if (val === "earnings") {
                      setNewPreArm(45);
                      setNewGrace(90);
                    } else {
                      setNewPreArm(30);
                      setNewGrace(20);
                    }
                  }}
                >
                  <SelectTrigger id={`${formId}-category`} className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="macro">美国宏观数据（+20m 弹性）</SelectItem>
                    <SelectItem value="earnings">美股财报（+90m 弹性）</SelectItem>
                    <SelectItem value="custom">自定义重磅事件</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label htmlFor={`${formId}-impact`} className="text-xs">
                  影响级别
                </Label>
                <Select
                  value={newImpact}
                  onValueChange={(v) => setNewImpact(v as "High" | "Medium")}
                >
                  <SelectTrigger id={`${formId}-impact`} className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="High">High（高影响）</SelectItem>
                    <SelectItem value="Medium">Medium（中等影响）</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor={`${formId}-time`} className="text-xs">
                  精确公布时间（本地时区）
                </Label>
                <Input
                  id={`${formId}-time`}
                  type="datetime-local"
                  value={newScheduledLocal}
                  onChange={(e) => setNewScheduledLocal(e.target.value)}
                  className="font-mono text-xs"
                  required
                />
              </div>
              <div>
                <Label htmlFor={`${formId}-symbols`} className="text-xs">
                  狙击标的（逗号分隔）
                </Label>
                <Input
                  id={`${formId}-symbols`}
                  spellCheck={false}
                  placeholder="BTC/USDT,NVDA/USDT"
                  value={newSymbols}
                  onChange={(e) => setNewSymbols(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor={`${formId}-forecast`} className="text-xs">
                  市场预期值 (Forecast，可选)
                </Label>
                <Input
                  id={`${formId}-forecast`}
                  placeholder="如 2.9% 或 1.05"
                  value={newForecast}
                  onChange={(e) => setNewForecast(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
              <div>
                <Label htmlFor={`${formId}-previous`} className="text-xs">
                  前值 (Previous，可选)
                </Label>
                <Input
                  id={`${formId}-previous`}
                  placeholder="如 3.0% 或 0.98"
                  value={newPrevious}
                  onChange={(e) => setNewPrevious(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor={`${formId}-prearm`} className="text-xs">
                  战前预武装提前量（分钟）
                </Label>
                <Input
                  id={`${formId}-prearm`}
                  type="number"
                  min={5}
                  max={180}
                  value={newPreArm}
                  onChange={(e) => setNewPreArm(Number(e.target.value))}
                  className="font-mono text-xs"
                />
              </div>
              <div>
                <Label htmlFor={`${formId}-grace`} className="text-xs">
                  延迟公布弹性守候（分钟）
                </Label>
                <Input
                  id={`${formId}-grace`}
                  type="number"
                  min={5}
                  max={240}
                  value={newGrace}
                  onChange={(e) => setNewGrace(Number(e.target.value))}
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/40 px-3.5 py-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-foreground">立即生成 AI 战前剧本并武装</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  创建后即刻完成预演与防跳空价差保护，应对提前偷跑零延迟
                </p>
              </div>
              <AnimatedSwitch
                size="sm"
                checked={newArmNow}
                onCheckedChange={setNewArmNow}
                label="立即生成 AI 战前剧本并武装"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setAddOpen(false)}>
                取消
              </Button>
              <Button type="submit" size="sm" disabled={creating}>
                {creating ? "创建并武装中…" : "加入狙击队列"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog B: Trigger Catalyst with Actual Value / Sentiment */}
      <Dialog
        open={Boolean(triggerTarget)}
        onOpenChange={(open) => {
          if (!open) setTriggerTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Zap className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              零延迟触发事件剧本
            </DialogTitle>
            <DialogDescription className="text-xs">
              {triggerTarget?.title}（预期：{triggerTarget?.forecast_str || "未设"} · 前值：
              {triggerTarget?.previous_str || "未设"}）
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleTriggerSubmit} className="space-y-5">
            <div>
              <Label htmlFor={`${formId}-actual`} className="text-xs">
                实际公布值 Actual（推荐填写，自动计算预期差与正反向）
              </Label>
              <Input
                id={`${formId}-actual`}
                placeholder="例如：2.5% 或 1.28 或 245K"
                value={triggerActual}
                onChange={(e) => setTriggerActual(e.target.value)}
                className="font-mono text-xs"
              />
            </div>

            <div>
              <Label htmlFor={`${formId}-sentiment`} className="text-xs">
                方向判定方式
              </Label>
              <Select
                value={triggerSentiment}
                onValueChange={(v) => setTriggerSentiment(v as "auto" | "bullish" | "bearish")}
              >
                <SelectTrigger id={`${formId}-sentiment`} className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">自动按 Actual vs Forecast 预期差 / 盘口 OFI 判定</SelectItem>
                  <SelectItem value="bullish">强制利多（执行剧本 Bullish LONG）</SelectItem>
                  <SelectItem value="bearish">强制利空（执行剧本 Bearish SHORT）</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setTriggerTarget(null)}
              >
                取消
              </Button>
              <Button type="submit" size="sm" disabled={triggering}>
                {triggering ? "风控下单执行中…" : "立即零延迟执行"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog C: Inbound Webhook Guide & Live Test */}
      <Dialog open={webhookOpen} onOpenChange={setWebhookOpen}>
        <DialogContent className="sm:max-w-[580px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Webhook className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              标准免费 Inbound Webhook 接入
            </DialogTitle>
            <DialogDescription className="text-xs">
              可将免费 Telegram 监听脚本（如金十/华尔街见闻/Tree News）、TradingView 价格告警或自建 RSS 转发到此处，毫秒级触发预演剧本与风控下单。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 font-mono text-[11px]">
              <span>POST {data?.webhook_path || "/api/v1/events/webhook"}</span>
              <span className="text-muted-foreground">
                Token Hint: {data?.webhook_token_hint || "prism-…2026"}
              </span>
            </div>

            <div className="relative">
              <pre className="overflow-x-auto rounded-xl border border-border bg-muted/60 p-3.5 font-mono text-[11px] leading-relaxed text-foreground">
                {webhookCurl}
              </pre>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={handleCopyCurl}
                className="absolute right-2.5 top-2.5 h-7 gap-1 px-2 text-[10px]"
              >
                {copiedCurl ? (
                  <Check className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                {copiedCurl ? "已复制" : "复制 curl"}
              </Button>
            </div>
          </div>

          <DialogFooter className="sm:justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={testingWebhook}
              onClick={handleTestWebhookPush}
              className="gap-1.5 text-xs"
            >
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              {testingWebhook ? "测试推送中…" : "发送一次模拟 Webhook 联调（不下单）"}
            </Button>
            <Button type="button" size="sm" onClick={() => setWebhookOpen(false)}>
              完成
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
