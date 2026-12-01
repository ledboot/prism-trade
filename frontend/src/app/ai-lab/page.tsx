"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  BrainCircuit,
  Sparkles,
  History,
  BookOpen,
  Settings2,
  Pin,
  Archive,
  CheckCircle2,
  Plus,
} from "lucide-react";
import {
  apiFetch,
  formatDateTime,
  formatUSD,
  regimeLabel,
} from "@/lib/api";
import {
  AIDecision,
  AIProvider,
  LearningMemory,
  ReplayReport,
  Strategy,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { MetalButton } from "@/components/spectrumui/metal-button";
import { AnimatedSwitch } from "@/components/spectrumui/animated-switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const PROVIDER_PRESETS: Record<
  string,
  { name: string; base_url: string; model_name: string }
> = {
  gemini: {
    name: "Google Gemini 4 量化推理模型",
    base_url: "https://generativelanguage.googleapis.com/v1beta",
    model_name: "gemini-4-hydrogen",
  },
  deepseek: {
    name: "DeepSeek 量化推理模型",
    base_url: "https://api.deepseek.com/v1",
    model_name: "deepseek-chat",
  },
  anthropic: {
    name: "Anthropic Claude 量化推理模型",
    base_url: "https://api.anthropic.com",
    model_name: "claude-3-7-sonnet-latest",
  },
  openai: {
    name: "OpenAI 兼容推理模型",
    base_url: "https://api.openai.com/v1",
    model_name: "gpt-4o-mini",
  },
  custom: {
    name: "Antigravity 本机订阅额度桥接 (agy CLI)",
    base_url: "http://host.docker.internal:8090/v1",
    model_name: "gemini-4-hydrogen-low",
  },
};

export default function AILabPage() {
  const [tab, setTab] = useState<
    "replays" | "memories" | "decisions" | "providers"
  >("replays");

  const [replays, setReplays] = useState<ReplayReport[]>([]);
  const [memories, setMemories] = useState<LearningMemory[]>([]);
  const [decisions, setDecisions] = useState<AIDecision[]>([]);
  const [providers, setProviders] = useState<AIProvider[]>([]);
  const [strategies, setStrategies] = useState<Strategy[]>([]);

  const [selectedStratId, setSelectedStratId] = useState("__all__");
  const [replaying, setReplaying] = useState(false);

  const [showMemModal, setShowMemModal] = useState(false);
  const [memForm, setMemForm] = useState({
    category: "regime_adaptation",
    exchange: "ALL",
    symbol: "ALL",
    market_regime: "ALL",
    title: "",
    rule_content: "",
  });

  const [showProvModal, setShowProvModal] = useState(false);
  const [provForm, setProvForm] = useState({
    name: "DeepSeek / OpenAI 量化推理模型",
    provider_type: "openai",
    base_url: "https://api.openai.com/v1",
    model_name: "gpt-4o-mini",
    api_key: "",
    temperature: 0.2,
    is_default: true,
    enabled: true,
  });

  const loadAll = useCallback(async () => {
    try {
      const [rList, mList, dList, pList, sList] = await Promise.all([
        apiFetch<ReplayReport[]>("/ai/replays?limit=30"),
        apiFetch<LearningMemory[]>("/ai/memories?limit=80"),
        apiFetch<AIDecision[]>("/ai/decisions?limit=60"),
        apiFetch<AIProvider[]>("/ai/providers"),
        apiFetch<Strategy[]>("/strategies"),
      ]);
      setReplays(rList);
      setMemories(mList);
      setDecisions(dList);
      setProviders(pList);
      setStrategies(sList);
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRunReplay = async () => {
    setReplaying(true);
    try {
      const stratId = selectedStratId === "__all__" ? "" : selectedStratId;
      const rep = await apiFetch<ReplayReport>("/ai/replays/trigger", {
        method: "POST",
        body: JSON.stringify({ strategy_id: stratId }),
      });
      toast.success(
        `回放完成！评级 ${rep.overall_grade}，覆盖 ${rep.trades_count} 笔仓位，提炼 ${rep.lessons_extracted} 条经验${
          rep.evolved_strategy_version > 0
            ? `，策略已进化至 v${rep.evolved_strategy_version}`
            : ""
        }`
      );
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setReplaying(false);
    }
  };

  const togglePinMemory = async (m: LearningMemory) => {
    try {
      await apiFetch(`/ai/memories/${m.id}`, {
        method: "PUT",
        body: JSON.stringify({ status: m.status, pinned: !m.pinned }),
      });
      toast.success(!m.pinned ? "已置顶锁定该经验规则" : "已取消置顶");
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const deprecateMemory = async (m: LearningMemory) => {
    const next = m.status === "deprecated" ? "active" : "deprecated";
    try {
      await apiFetch(`/ai/memories/${m.id}`, {
        method: "PUT",
        body: JSON.stringify({ status: next }),
      });
      toast.success(
        next === "deprecated" ? "已淘汰降权该规则" : "已重新激活该规则"
      );
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleCreateMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/ai/memories", {
        method: "POST",
        body: JSON.stringify(memForm),
      });
      setShowMemModal(false);
      setMemForm({
        category: "regime_adaptation",
        exchange: "ALL",
        symbol: "ALL",
        market_regime: "ALL",
        title: "",
        rule_content: "",
      });
      toast.success("新交易经验规则已写入自学习记忆库");
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/ai/providers", {
        method: "POST",
        body: JSON.stringify(provForm),
      });
      setShowProvModal(false);
      toast.success("AI 模型推理端点配置已加密保存");
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleSetDefaultProvider = async (p: AIProvider, nextModel?: string) => {
    try {
      await apiFetch("/ai/providers", {
        method: "POST",
        body: JSON.stringify({
          ...p,
          model_name: nextModel || p.model_name,
          is_default: true,
          enabled: true,
        }),
      });
      toast.success(
        `已切换默认 AI 引擎为：${p.name} (${nextModel || p.model_name})`
      );
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleTestProvider = async (id: string) => {
    toast.promise(
      apiFetch<{ ok: boolean; message: string }>(`/ai/providers/${id}/test`, {
        method: "POST",
      }).then((res) => {
        loadAll();
        return res;
      }),
      {
        loading: "正在向 AI 推理网关发送连通性与延迟探针…",
        success: (res) => res.message,
        error: (err) => err.message,
      }
    );
  };

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">
            AI 量化决策 · 定期仓位回放与持续自学习中心
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            闭环架构：实时指标与记忆检索 → AI 开平仓决策 → 定期回放新仓位 MFE/MAE → 提炼经验并强化淘汰 → 自动升级策略参数
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Select value={selectedStratId} onValueChange={setSelectedStratId}>
            <SelectTrigger
              aria-label="选择回放范围"
              className="h-9 w-[235px] text-xs"
            >
              <SelectValue placeholder="全组合最新仓位回放" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__" className="text-xs">
                全组合最新仓位回放
              </SelectItem>
              {strategies.map((s) => (
                <SelectItem key={s.id} value={s.id} className="text-xs">
                  定向回放：{s.name} (v{s.current_version})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <MetalButton
            size="sm"
            preset="chromatic"
            disabled={replaying}
            onClick={handleRunReplay}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {replaying
              ? "正在回放仓位并提炼经验…"
              : "立即触发仓位回放与自学习总结"}
          </MetalButton>
        </div>
      </div>

      {/* 4-Module Tabs */}
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as typeof tab)}
        className="space-y-5"
      >
        <TabsList className="h-auto flex-wrap gap-1 p-1">
          <TabsTrigger value="replays" className="gap-1.5 text-xs">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            仓位与策略回放报告 ({replays.length})
          </TabsTrigger>
          <TabsTrigger value="memories" className="gap-1.5 text-xs">
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            自我学习经验记忆库 ({memories.length})
          </TabsTrigger>
          <TabsTrigger value="decisions" className="gap-1.5 text-xs">
            <BrainCircuit className="h-3.5 w-3.5" aria-hidden="true" />
            AI 交易决策追踪 ({decisions.length})
          </TabsTrigger>
          <TabsTrigger value="providers" className="gap-1.5 text-xs">
            <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            AI 大模型接入配置 ({providers.length})
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: REPLAY REPORTS */}
        <TabsContent value="replays" className="mt-0 space-y-4">
          {replays.map((rp) => (
            <Card key={rp.id} className="shadow-2xs">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className="font-mono text-xs">
                        评级 {rp.overall_grade}
                      </Badge>
                      <CardTitle className="text-base font-bold">
                        {rp.strategy_name || "多策略组合周期复盘"}
                      </CardTitle>
                      <Badge variant="secondary" className="text-[11px]">
                        触发方式: {rp.trigger_type}
                      </Badge>
                      {rp.evolved_strategy_version > 0 && (
                        <Badge
                          variant="outline"
                          className="border-indigo-500/30 bg-indigo-500/10 font-mono text-[11px] text-indigo-700 dark:text-indigo-300"
                        >
                          已推动策略升级至 v{rp.evolved_strategy_version}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-2 font-mono text-xs text-muted-foreground tabular-nums">
                      回放标的: {rp.symbol} · 覆盖 {rp.trades_count} 笔仓位 ·
                      胜率{" "}
                      <strong className="text-emerald-600 dark:text-emerald-400">
                        {rp.win_rate}%
                      </strong>{" "}
                      · 净盈亏{" "}
                      <strong
                        className={
                          rp.net_pnl >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }
                      >
                        {formatUSD(rp.net_pnl, true)}
                      </strong>{" "}
                      · 平均 MFE +{rp.avg_mfe_pct}% / 平均 MAE -{rp.avg_mae_pct}%
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-center text-xs">
                    <div className="rounded-xl border border-border bg-muted/40 px-3 py-1.5">
                      <div className="text-[10px] text-muted-foreground">
                        执行评分
                      </div>
                      <div className="font-mono font-bold text-sky-600 dark:text-sky-400 tabular-nums">
                        {rp.execution_score}
                      </div>
                    </div>
                    <div className="rounded-xl border border-border bg-muted/40 px-3 py-1.5">
                      <div className="text-[10px] text-muted-foreground">
                        择时评分
                      </div>
                      <div className="font-mono font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                        {rp.timing_score}
                      </div>
                    </div>
                    <div className="rounded-xl border border-border bg-muted/40 px-3 py-1.5">
                      <div className="text-[10px] text-muted-foreground">
                        风控评分
                      </div>
                      <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {rp.risk_score}
                      </div>
                    </div>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="whitespace-pre-line rounded-xl border border-border bg-muted/30 p-4 text-xs leading-relaxed text-foreground/90">
                  {rp.summary_markdown}
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 text-xs">
                    <div className="mb-2 font-semibold text-emerald-700 dark:text-emerald-300">
                      ✓ 验证有效的交易模式 (What Worked)
                    </div>
                    <ul className="list-disc space-y-1.5 pl-4 text-muted-foreground">
                      {(rp.what_worked || []).map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3.5 text-xs">
                    <div className="mb-2 font-semibold text-rose-700 dark:text-rose-300">
                      ⚠ 暴露短板与归因诊断 (What Failed)
                    </div>
                    <ul className="list-disc space-y-1.5 pl-4 text-muted-foreground">
                      {(rp.what_failed || []).map((f, i) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3.5 text-xs">
                    <div className="mb-2 font-semibold text-indigo-700 dark:text-indigo-300">
                      ⚡ 反事实推演与参数优化提案
                    </div>
                    <ul className="list-disc space-y-1.5 pl-4 text-muted-foreground">
                      {(rp.counterfactuals || []).map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </CardContent>

              <CardFooter className="flex items-center justify-between border-t border-border pt-3 font-mono text-[11px] text-muted-foreground tabular-nums">
                <span>
                  本轮提炼经验规则: {rp.lessons_extracted} 条 · 复盘模型:{" "}
                  {rp.ai_model}
                </span>
                <span>{formatDateTime(rp.created_at)}</span>
              </CardFooter>
            </Card>
          ))}
        </TabsContent>

        {/* TAB 2: SELF-LEARNING MEMORY BANK */}
        <TabsContent value="memories" className="mt-0 space-y-4">
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowMemModal(true)}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              手动注入量化经验规则
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {memories.map((m) => (
              <Card
                key={m.id}
                className={cn(
                  "flex flex-col justify-between shadow-2xs",
                  m.status === "deprecated" && "opacity-60",
                  m.status === "high_priority" && "border-indigo-500/35"
                )}
              >
                <CardHeader className="pb-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary" className="font-mono text-[10px]">
                        {m.category}
                      </Badge>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {m.exchange.toUpperCase()}
                      </Badge>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {m.symbol}
                      </Badge>
                      {m.status === "high_priority" && (
                        <Badge
                          variant="outline"
                          className="border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
                        >
                          高优强化规则
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className={cn(
                          "h-7 w-7",
                          m.pinned && "text-amber-600 dark:text-amber-400"
                        )}
                        onClick={() => togglePinMemory(m)}
                        aria-label="置顶锁定规则"
                      >
                        <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400"
                        onClick={() => deprecateMemory(m)}
                        aria-label={
                          m.status === "deprecated"
                            ? "重新激活规则"
                            : "淘汰降权该规则"
                        }
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>

                  <CardTitle className="mt-2 text-sm font-bold">
                    {m.title}
                  </CardTitle>
                </CardHeader>

                <CardContent className="space-y-3.5 pb-3.5">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {m.rule_content}
                  </p>

                  {/* Effectiveness Reinforcement Meter */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-muted-foreground">
                        闭环实战有效度评分 (Effectiveness)
                      </span>
                      <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {(m.effectiveness_score * 100).toFixed(0)}%
                      </span>
                    </div>
                    <Progress
                      value={Math.min(100, m.effectiveness_score * 100)}
                      className="h-1.5"
                    />
                  </div>
                </CardContent>

                <CardFooter className="flex items-center justify-between border-t border-border pt-3 font-mono text-[11px] text-muted-foreground tabular-nums">
                  <span>调用 {m.times_applied} 次</span>
                  <span>
                    实战验证: {m.win_count}胜 / {m.loss_count}负
                  </span>
                  <span
                    className={
                      m.cumulative_pnl_impact >= 0
                        ? "font-semibold text-emerald-600 dark:text-emerald-400"
                        : "font-semibold text-rose-600 dark:text-rose-400"
                    }
                  >
                    归因贡献 {formatUSD(m.cumulative_pnl_impact, true)}
                  </span>
                </CardFooter>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* TAB 3: AI DECISIONS STREAM */}
        <TabsContent value="decisions" className="mt-0 space-y-3">
          {decisions.map((d) => {
            const reg = regimeLabel(d.market_regime);
            return (
              <Card key={d.id} className="p-4 text-xs shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <ExchangeBadge exchange={d.exchange} size="xs" />
                    <span className="font-mono text-sm font-bold text-foreground">
                      {d.symbol}
                    </span>
                    <span
                      className={cn(
                        "rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold",
                        d.action === "LONG"
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : d.action === "SHORT"
                          ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                          : "border-border bg-muted text-muted-foreground"
                      )}
                    >
                      {d.action} ({d.suggested_leverage}x)
                    </span>
                    <span
                      className={cn(
                        "rounded-md border px-2 py-0.5 text-[10px] font-medium",
                        reg.cls
                      )}
                    >
                      {reg.text}
                    </span>
                    <span className="text-muted-foreground">
                      {d.strategy_name}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="font-medium text-sky-600 dark:text-sky-400">
                      置信度 {(d.confidence * 100).toFixed(0)}%
                    </span>
                    <span className="text-muted-foreground">
                      {d.latency_ms}ms
                    </span>
                    <span className="text-muted-foreground">
                      {formatDateTime(d.created_at)}
                    </span>
                  </div>
                </div>

                <p className="mt-2.5 leading-relaxed text-muted-foreground">
                  {d.reasoning}
                </p>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-[11px]">
                  <div className="flex flex-wrap gap-1.5">
                    {(d.signals || []).map((s, idx) => (
                      <Badge
                        key={idx}
                        variant="secondary"
                        className="text-[10px] font-normal"
                      >
                        {s}
                      </Badge>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-indigo-600 dark:text-indigo-400">
                      融合记忆规则 {d.applied_memory_ids?.length || 0} 条
                    </span>
                    <span
                      className={
                        d.risk_approved
                          ? "font-medium text-emerald-600 dark:text-emerald-400"
                          : "font-medium text-rose-600 dark:text-rose-400"
                      }
                    >
                      {d.risk_approved ? "✓ 风控放行" : `✕ ${d.risk_reason}`}
                    </span>
                    {d.realized_pnl !== undefined && d.realized_pnl !== null && (
                      <span
                        className={cn(
                          "font-mono font-bold tabular-nums",
                          d.realized_pnl >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        )}
                      >
                        结果盈亏: {formatUSD(d.realized_pnl, true)}
                      </span>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </TabsContent>

        {/* TAB 4: AI LLM PROVIDERS */}
        <TabsContent value="providers" className="mt-0 space-y-4">
          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={() => setShowProvModal(true)}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              接入外部 AI 大模型 (Gemini 4 / Antigravity / DeepSeek / Claude)
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {providers.map((p) => (
              <Card
                key={p.id}
                className="flex flex-col justify-between shadow-2xs"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="secondary"
                          className="font-mono text-[10px] uppercase"
                        >
                          {p.provider_type}
                        </Badge>
                        {p.is_default && (
                          <Badge
                            variant="outline"
                            className="border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
                          >
                            默认主引擎
                          </Badge>
                        )}
                      </div>
                      <CardTitle className="mt-2 text-sm font-bold">
                        {p.name}
                      </CardTitle>
                      <div className="mt-1 font-mono text-xs text-muted-foreground tabular-nums">
                        Model: {p.model_name} · Temp: {p.temperature}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {!p.is_default && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs"
                          onClick={() => handleSetDefaultProvider(p)}
                        >
                          设为默认
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1 text-xs"
                        onClick={() => handleTestProvider(p.id)}
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                          aria-hidden="true"
                        />
                        测试连通性
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 pb-4 text-xs">
                  {p.base_url?.includes(":8090") && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-muted-foreground">
                        Antigravity 模型秒切:
                      </span>
                      {[
                        "gemini-4-hydrogen-low",
                        "gemini-4-carbon-high",
                        "gemini-4-neon-high",
                        "claude-sonnet-5-5-high",
                      ].map((m) => (
                        <button
                          type="button"
                          key={m}
                          onClick={() => handleSetDefaultProvider(p, m)}
                          className={cn(
                            "rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors",
                            p.model_name === m
                              ? "border-foreground bg-foreground text-background"
                              : "border-border bg-muted/50 text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="rounded-xl border border-border bg-muted/35 p-3 text-[11px] text-muted-foreground">
                    <div className="font-mono break-all">
                      Endpoint: {p.base_url || "内置本地推理"}
                    </div>
                    <div className="mt-1 font-mono">
                      API Key: {p.api_key_masked || "内置免密钥 / 未填写"}
                    </div>
                    <div className="mt-1.5 font-medium text-sky-700 dark:text-sky-300">
                      状态：{p.status_msg}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      {/* Manual Memory Dialog */}
      <Dialog open={showMemModal} onOpenChange={setShowMemModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>注入交易经验规则至自我学习记忆库</DialogTitle>
            <DialogDescription>
              手动录入经实战总结的市场状态约束，AI 决策时将自动检索匹配并注入上下文。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateMemory} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="mem-cat">规则分类</Label>
                <Select
                  value={memForm.category}
                  onValueChange={(v) => setMemForm({ ...memForm, category: v })}
                >
                  <SelectTrigger id="mem-cat" className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="entry_timing" className="text-xs">
                      入场择时 (entry_timing)
                    </SelectItem>
                    <SelectItem value="exit_optimization" className="text-xs">
                      止盈止损优化 (exit_optimization)
                    </SelectItem>
                    <SelectItem value="regime_adaptation" className="text-xs">
                      市场状态适配 (regime_adaptation)
                    </SelectItem>
                    <SelectItem value="risk_control" className="text-xs">
                      风控约束 (risk_control)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mem-regime">适用市场状态</Label>
                <Select
                  value={memForm.market_regime}
                  onValueChange={(v) =>
                    setMemForm({ ...memForm, market_regime: v })
                  }
                >
                  <SelectTrigger id="mem-regime" className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL" className="text-xs">
                      全部状态 (ALL)
                    </SelectItem>
                    <SelectItem value="trending_up" className="text-xs">
                      多头趋势
                    </SelectItem>
                    <SelectItem value="trending_down" className="text-xs">
                      空头趋势
                    </SelectItem>
                    <SelectItem value="ranging" className="text-xs">
                      区间震荡
                    </SelectItem>
                    <SelectItem value="high_volatility" className="text-xs">
                      高波动剧震
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="mem-title">规则标题</Label>
              <Input
                id="mem-title"
                value={memForm.title}
                onChange={(e) =>
                  setMemForm({ ...memForm, title: e.target.value })
                }
                placeholder="例如：周末低流动性时段收紧仓位规模…"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="mem-content">具体规则指令</Label>
              <Textarea
                id="mem-content"
                rows={3}
                value={memForm.rule_content}
                onChange={(e) =>
                  setMemForm({ ...memForm, rule_content: e.target.value })
                }
                className="text-xs"
                required
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowMemModal(false)}
              >
                取消
              </Button>
              <Button type="submit">写入记忆库</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Provider Dialog */}
      <Dialog open={showProvModal} onOpenChange={setShowProvModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>配置 AI 大模型推理端点</DialogTitle>
            <DialogDescription>
              支持 Google Gemini 4、Antigravity 本机订阅额度桥接、OpenAI、DeepSeek 与 Claude。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveProvider} className="space-y-3.5 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="pv-name">配置名称</Label>
              <Input
                id="pv-name"
                value={provForm.name}
                onChange={(e) =>
                  setProvForm({ ...provForm, name: e.target.value })
                }
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pv-type">接口协议类型</Label>
                <Select
                  value={provForm.provider_type}
                  onValueChange={(pt) => {
                    const p = PROVIDER_PRESETS[pt];
                    setProvForm({
                      ...provForm,
                      provider_type: pt,
                      ...(p ? p : {}),
                      ...(pt === "custom"
                        ? { api_key: "prism-agy-local-bridge-2026" }
                        : {}),
                    });
                  }}
                >
                  <SelectTrigger id="pv-type" className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="openai" className="text-xs">
                      OpenAI 兼容接口
                    </SelectItem>
                    <SelectItem value="deepseek" className="text-xs">
                      DeepSeek
                    </SelectItem>
                    <SelectItem value="anthropic" className="text-xs">
                      Anthropic Claude
                    </SelectItem>
                    <SelectItem value="gemini" className="text-xs">
                      Google Gemini (API Key)
                    </SelectItem>
                    <SelectItem value="custom" className="text-xs">
                      Antigravity 订阅额度 / 本地端点
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pv-model">模型标识</Label>
                <Input
                  id="pv-model"
                  value={provForm.model_name}
                  onChange={(e) =>
                    setProvForm({ ...provForm, model_name: e.target.value })
                  }
                  className="font-mono"
                  required
                />
                {provForm.provider_type === "gemini" && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {[
                      "gemini-4-hydrogen",
                      "gemini-4-carbon",
                      "gemini-4-neon",
                      "gemini-3.8-flash",
                    ].map((m) => (
                      <button
                        type="button"
                        key={m}
                        onClick={() =>
                          setProvForm({ ...provForm, model_name: m })
                        }
                        className={cn(
                          "rounded border px-1.5 py-0.5 font-mono text-[10px]",
                          provForm.model_name === m
                            ? "border-foreground bg-foreground text-background"
                            : "border-border bg-muted text-muted-foreground"
                        )}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pv-url">API Base URL</Label>
              <Input
                id="pv-url"
                value={provForm.base_url}
                onChange={(e) =>
                  setProvForm({ ...provForm, base_url: e.target.value })
                }
                className="font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pv-key">API Key（AES-256-GCM 加密存储）</Label>
              <Input
                id="pv-key"
                type="password"
                autoComplete="new-password"
                value={provForm.api_key}
                onChange={(e) =>
                  setProvForm({ ...provForm, api_key: e.target.value })
                }
                className="font-mono"
              />
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <AnimatedSwitch
                size="sm"
                checked={provForm.is_default}
                onCheckedChange={(checked) =>
                  setProvForm({ ...provForm, is_default: checked })
                }
                label="设为全局默认 AI 决策与复盘模型"
              />
              <span className="text-xs text-foreground">
                设为全局默认 AI 决策与复盘模型
              </span>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowProvModal(false)}
              >
                取消
              </Button>
              <Button type="submit">保存配置</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
