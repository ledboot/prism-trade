"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Cpu,
  Plus,
  Zap,
  GitBranch,
  Pause,
  Play,
  Sparkles,
  X,
} from "lucide-react";
import { apiFetch, formatDateTime, formatUSD } from "@/lib/api";
import {
  AIDecision,
  Strategy,
  StrategyVersion,
  TradingAccount,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { BeamCard } from "@/components/spectrumui/beam-card";
import { MetalButton } from "@/components/spectrumui/metal-button";
import { AnimatedSwitch } from "@/components/spectrumui/animated-switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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

export default function StrategiesPage() {
  const [strategies, setStrategies] = useState<Strategy[]>([]);
  const [versions, setVersions] = useState<StrategyVersion[]>([]);
  const [accounts, setAccounts] = useState<TradingAccount[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [latestDecision, setLatestDecision] = useState<AIDecision | null>(null);

  const [form, setForm] = useState({
    name: "",
    description: "",
    account_id: "",
    symbols_str: "BTC/USDT, ETH/USDT, SOL/USDT",
    timeframe: "15m",
    strategy_type: "ai_autonomous",
    replay_interval_min: 30,
    auto_evolve: true,
    system_prompt:
      "结合实时多因子指标与自我学习经验规则进行顺势交易，严格遵守风险收益比 >= 1.8。",
  });

  const loadAll = useCallback(async () => {
    try {
      const [sList, vList, aList] = await Promise.all([
        apiFetch<Strategy[]>("/strategies"),
        apiFetch<StrategyVersion[]>("/strategies/versions"),
        apiFetch<TradingAccount[]>("/accounts"),
      ]);
      setStrategies(sList);
      setVersions(vList);
      setAccounts(aList);
      if (!form.account_id && aList.length > 0) {
        setForm((f) => ({ ...f, account_id: aList[0].id }));
      }
    } catch (e) {
      console.error(e);
    }
  }, [form.account_id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const symbols = form.symbols_str
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    try {
      await apiFetch("/strategies", {
        method: "POST",
        body: JSON.stringify({
          name: form.name,
          description: form.description,
          account_id: form.account_id,
          symbols,
          timeframe: form.timeframe,
          strategy_type: form.strategy_type,
          ai_enabled: form.strategy_type !== "funding_rate_arb",
          replay_interval_min: Number(form.replay_interval_min),
          auto_evolve: form.auto_evolve,
          system_prompt: form.system_prompt,
        }),
      });
      setShowCreate(false);
      toast.success(`量化策略「${form.name}」已创建并启动`);
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleTriggerDecision = async (strat: Strategy) => {
    setRunningId(strat.id);
    try {
      if (strat.strategy_type === "funding_rate_arb") {
        const res = await apiFetch<{
          funding_pairs_opened?: number;
          funding_pairs_closed?: number;
        }>("/hft/scan", {
          method: "POST",
          body: JSON.stringify({ mode: "funding_arb", execute: true }),
        });
        toast.success(
          `跨所双腿套息扫描完成：新开 ${res.funding_pairs_opened || 0} 组 · 收敛平仓 ${
            res.funding_pairs_closed || 0
          } 组`
        );
        loadAll();
        return;
      }
      const dec = await apiFetch<AIDecision>(`/strategies/${strat.id}/decide`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setLatestDecision(dec);
      toast.success(
        `AI 决策已完成：${dec.symbol} → ${dec.action} (置信度 ${(
          dec.confidence * 100
        ).toFixed(0)}%)`
      );
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setRunningId(null);
    }
  };

  const toggleStatus = async (strat: Strategy) => {
    const next = strat.status === "running" ? "paused" : "running";
    try {
      await apiFetch(`/strategies/${strat.id}`, {
        method: "PUT",
        body: JSON.stringify({ ...strat, status: next }),
      });
      toast.success(
        next === "running"
          ? `策略「${strat.name}」已恢复自动调度`
          : `策略「${strat.name}」已暂停`
      );
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">
            AI 量化策略编排与参数自进化时间轴
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            管理多交易所自动量化策略、手动 / 定时触发 AI 决策，并追踪自我学习引擎驱动的参数版本迭代（v1 → v2 → v3）
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => setShowCreate(true)}
          className="gap-1.5"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          创建 AI 量化策略
        </Button>
      </div>

      {/* Live AI Decision Result Spotlight via Spectrum UI BeamCard */}
      {latestDecision && (
        <BeamCard
          size="md"
          colorVariant="ocean"
          eyebrow="LIVE AI DECISION OUTPUT"
          className="p-5"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Sparkles
                  className="h-4 w-4 text-sky-600 dark:text-sky-400"
                  aria-hidden="true"
                />
                实时 AI 量化决策结果 · {latestDecision.symbol} (
                {latestDecision.exchange.toUpperCase()})
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setLatestDecision(null)}
                aria-label="关闭决策结果面板"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
              <Badge className="font-mono">{latestDecision.action}</Badge>
              <Badge
                variant="outline"
                className="border-emerald-500/30 bg-emerald-500/10 font-mono text-emerald-700 dark:text-emerald-300 tabular-nums"
              >
                置信度 {(latestDecision.confidence * 100).toFixed(1)}%
              </Badge>
              <Badge
                variant="secondary"
                className="font-mono tabular-nums"
              >
                参考价 ${latestDecision.reference_price}
              </Badge>
              <Badge variant="outline" className="text-xs">
                引用自学习经验{" "}
                {latestDecision.applied_memory_ids?.length || 0} 条
              </Badge>
              <span className="text-xs text-amber-700 dark:text-amber-300">
                风控审核: {latestDecision.risk_reason}
              </span>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
              {latestDecision.reasoning}
            </p>
          </div>
        </BeamCard>
      )}

      {/* Strategy Cards Grid */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {strategies.map((st) => (
          <Card
            key={st.id}
            className="flex flex-col justify-between shadow-2xs"
          >
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ExchangeBadge exchange={st.exchange} size="xs" />
                    <Badge
                      variant="secondary"
                      className="font-mono text-[11px]"
                    >
                      进化版本 v{st.current_version}
                    </Badge>
                    {st.auto_evolve && (
                      <Badge
                        variant="outline"
                        className="border-indigo-500/30 bg-indigo-500/10 text-[10px] text-indigo-700 dark:text-indigo-300"
                      >
                        自动学习进化开启
                      </Badge>
                    )}
                  </div>
                  <CardTitle className="mt-2.5 text-base font-bold">
                    {st.name}
                  </CardTitle>
                  <CardDescription className="mt-1 text-xs leading-relaxed">
                    {st.description}
                  </CardDescription>
                </div>

                <Badge
                  variant="outline"
                  className={cn(
                    "shrink-0 text-[11px]",
                    st.status === "running"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "border-border bg-muted text-muted-foreground"
                  )}
                >
                  {st.status === "running" ? "自动运行中" : "已暂停"}
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="space-y-3.5 pb-4">
              <div className="flex flex-wrap gap-1.5">
                {(st.symbols || []).map((sym) => (
                  <Badge
                    key={sym}
                    variant="outline"
                    className="font-mono text-[11px]"
                  >
                    {sym} ({st.timeframe})
                  </Badge>
                ))}
              </div>

              {/* Parameters preview */}
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/35 p-3 text-[11px] sm:grid-cols-3">
                {Object.entries(st.parameters || {})
                  .slice(0, 6)
                  .map(([k, v]) => (
                    <div key={k} className="truncate">
                      <span className="text-muted-foreground">{k}:</span>{" "}
                      <strong className="font-mono text-sky-700 dark:text-sky-300 tabular-nums">
                        {String(v)}
                      </strong>
                    </div>
                  ))}
              </div>
            </CardContent>

            <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 py-3.5 text-xs">
              <div className="flex flex-wrap items-center gap-3.5 font-mono tabular-nums">
                <span className="text-muted-foreground">
                  胜率{" "}
                  <strong className="text-foreground">{st.win_rate}%</strong>
                </span>
                <span
                  className={cn(
                    "font-semibold",
                    st.total_pnl >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  净盈亏 {formatUSD(st.total_pnl, true)}
                </span>
                <span className="text-muted-foreground">
                  回放周期 {st.replay_interval_min}m
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 rounded-full"
                  onClick={() => toggleStatus(st)}
                  aria-label={
                    st.status === "running" ? "暂停策略" : "启动策略"
                  }
                >
                  {st.status === "running" ? (
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </Button>

                <MetalButton
                  size="sm"
                  preset="chromatic"
                  disabled={runningId === st.id}
                  onClick={() => handleTriggerDecision(st)}
                >
                  <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                  {runningId === st.id
                    ? "执行中…"
                    : st.strategy_type === "funding_rate_arb"
                    ? "扫描并执行双腿套利"
                    : "立即执行 AI 决策"}
                </MetalButton>
              </div>
            </CardFooter>
          </Card>
        ))}
      </div>

      {/* Strategy Evolution Version Timeline */}
      <Card className="shadow-2xs">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <GitBranch
              className="h-4 w-4 text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
            策略自我学习参数迭代历史 (Strategy Evolution Versions)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {versions.map((ver) => (
            <div
              key={ver.id}
              className="rounded-xl border border-border bg-muted/30 p-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge className="font-mono">v{ver.version}</Badge>
                  <span className="font-semibold text-foreground">
                    {ver.strategy_name}
                  </span>
                  <Badge variant="secondary" className="text-[10px]">
                    触发源: {ver.applied_by}
                  </Badge>
                </div>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatDateTime(ver.created_at)}
                </span>
              </div>

              <p className="mt-2 leading-relaxed text-muted-foreground">
                {ver.change_reason}
              </p>

              {ver.prompt_patch && (
                <div className="mt-2 rounded-lg border border-indigo-500/25 bg-indigo-500/5 p-2.5 text-[11px] text-indigo-800 dark:text-indigo-200">
                  新增系统提示词约束：{ver.prompt_patch}
                </div>
              )}

              <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono text-[11px]">
                {Object.entries(ver.new_params || {}).map(([k, val]) => {
                  const oldVal = ver.previous_params?.[k];
                  const changed = oldVal !== undefined && oldVal !== val;
                  return (
                    <span
                      key={k}
                      className={cn(
                        "rounded-md border px-2 py-0.5 tabular-nums",
                        changed
                          ? "border-emerald-500/30 bg-emerald-500/10 font-medium text-emerald-700 dark:text-emerald-300"
                          : "border-border bg-background text-muted-foreground"
                      )}
                    >
                      {k}: {changed ? `${oldVal} → ${val}` : String(val)}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Create Strategy Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Cpu
                className="h-4 w-4 text-sky-600 dark:text-sky-400"
                aria-hidden="true"
              />
              创建 AI 驱动量化策略
            </DialogTitle>
            <DialogDescription>
              支持主流高流动性交易对多因子决策，并可开启仓位回放后自动参数演进。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreate} className="space-y-5 text-xs">
            <div>
              <Label htmlFor="st-name">策略名称</Label>
              <Input
                id="st-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="例如：OKX 多周期动量+AI记忆过滤策略…"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="st-acc">绑定交易账户</Label>
              <Select
                value={form.account_id}
                onValueChange={(v) => setForm({ ...form, account_id: v })}
              >
                <SelectTrigger id="st-acc" className="text-xs">
                  <SelectValue placeholder="选择关联席位" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id} className="text-xs">
                      [{a.exchange.toUpperCase()}] {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="st-type">策略模型类型</Label>
                <Select
                  value={form.strategy_type}
                  onValueChange={(v) =>
                    setForm({ ...form, strategy_type: v })
                  }
                >
                  <SelectTrigger id="st-type" className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ai_autonomous" className="text-xs">
                      AI 全自主多空决策
                    </SelectItem>
                    <SelectItem value="trend_ai_hybrid" className="text-xs">
                      趋势跟踪 + AI 确认
                    </SelectItem>
                    <SelectItem value="mean_reversion_ai" className="text-xs">
                      均值回归 + AI 过滤
                    </SelectItem>
                    <SelectItem value="breakout_momentum" className="text-xs">
                      突破动量策略
                    </SelectItem>
                    <SelectItem value="crypto_lead_lag" className="text-xs">
                      Crypto 跨所 Lead-Lag（做市 / Taker）
                    </SelectItem>
                    <SelectItem value="cex_equity_rth_arb" className="text-xs">
                      CEX 美股 · RTH 跨市场做市 / 套利
                    </SelectItem>
                    <SelectItem value="macro_earnings_ai" className="text-xs">
                      美股财报 & 宏观数据 AI 事件驱动
                    </SelectItem>
                    <SelectItem value="funding_rate_arb" className="text-xs">
                      跨交易所多空对冲 · 资金费率套利
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="st-replay">自动回放复盘间隔 (分钟)</Label>
                <Input
                  id="st-replay"
                  type="number"
                  value={form.replay_interval_min}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      replay_interval_min: Number(e.target.value),
                    })
                  }
                  className="font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="st-symbols">
                高流动性监控交易对（逗号分隔）
              </Label>
              <Input
                id="st-symbols"
                value={form.symbols_str}
                onChange={(e) =>
                  setForm({ ...form, symbols_str: e.target.value })
                }
                className="font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="st-prompt">
                AI 决策系统提示词 (System Prompt)
              </Label>
              <Textarea
                id="st-prompt"
                rows={3}
                value={form.system_prompt}
                onChange={(e) =>
                  setForm({ ...form, system_prompt: e.target.value })
                }
                className="text-xs"
              />
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <AnimatedSwitch
                size="sm"
                checked={form.auto_evolve}
                onCheckedChange={(checked) =>
                  setForm({ ...form, auto_evolve: checked })
                }
                label="启用仓位回放后自动调优策略参数与经验进化"
              />
              <span className="text-xs text-foreground">
                启用仓位回放后自动调优策略参数与经验进化 (Auto-Evolve)
              </span>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowCreate(false)}
              >
                取消
              </Button>
              <Button type="submit">启动策略</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
