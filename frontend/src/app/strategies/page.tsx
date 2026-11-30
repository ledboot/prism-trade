"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Cpu,
  Plus,
  Zap,
  GitBranch,
  Pause,
  Play,
  Sparkles,
} from "lucide-react";
import { apiFetch, formatDateTime, formatUSD } from "@/lib/api";
import {
  AIDecision,
  Strategy,
  StrategyVersion,
  TradingAccount,
} from "@/lib/types";
import { ExchangeBadge } from "@/components/ExchangeBadge";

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
          ai_enabled: true,
          replay_interval_min: Number(form.replay_interval_min),
          auto_evolve: form.auto_evolve,
          system_prompt: form.system_prompt,
        }),
      });
      setShowCreate(false);
      loadAll();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const handleTriggerDecision = async (strat: Strategy) => {
    setRunningId(strat.id);
    try {
      const dec = await apiFetch<AIDecision>(`/strategies/${strat.id}/decide`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setLatestDecision(dec);
      loadAll();
    } catch (err) {
      alert((err as Error).message);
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
      loadAll();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white md:text-2xl">
            AI 量化策略编排与参数自进化时间轴
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            管理多交易所自动量化策略、手动/定时触发 AI 决策，并追踪自我学习引擎驱动的参数版本迭代（v1 → v2 → v3）
          </p>
        </div>

        <button
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-4 py-2 text-xs font-semibold text-white"
        >
          <Plus className="h-4 w-4" />
          创建 AI 量化策略
        </button>
      </div>

      {/* Live AI Decision Result Banner */}
      {latestDecision && (
        <div className="rounded-2xl border border-cyan-500/40 bg-cyan-950/20 p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-cyan-300">
              <Sparkles className="h-4 w-4" />
              实时 AI 量化决策结果 · {latestDecision.symbol} (
              {latestDecision.exchange.toUpperCase()})
            </div>
            <button
              onClick={() => setLatestDecision(null)}
              className="text-xs text-slate-400"
            >
              关闭 ✕
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
            <span className="rounded-lg bg-cyan-500/20 px-2.5 py-1 font-bold text-white">
              动作: {latestDecision.action}
            </span>
            <span className="font-mono text-emerald-300">
              置信度: {(latestDecision.confidence * 100).toFixed(1)}%
            </span>
            <span className="font-mono text-slate-300">
              参考价: ${latestDecision.reference_price}
            </span>
            <span className="text-indigo-300">
              引用自学习经验: {latestDecision.applied_memory_ids?.length || 0} 条
            </span>
            <span className="text-amber-300">
              风控审核: {latestDecision.risk_reason}
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">
            {latestDecision.reasoning}
          </p>
        </div>
      )}

      {/* Strategy Cards */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {strategies.map((st) => (
          <div
            key={st.id}
            className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <ExchangeBadge exchange={st.exchange} size="xs" />
                  <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-300">
                    进化版本 v{st.current_version}
                  </span>
                  {st.auto_evolve && (
                    <span className="rounded bg-purple-500/15 px-2 py-0.5 text-[10px] text-purple-300">
                      自动学习进化开启
                    </span>
                  )}
                </div>
                <h3 className="mt-2 text-base font-bold text-white">
                  {st.name}
                </h3>
                <p className="mt-1 text-xs text-slate-400">{st.description}</p>
              </div>

              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  st.status === "running"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-slate-700 text-slate-300"
                }`}
              >
                {st.status === "running" ? "自动运行中" : "已暂停"}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap gap-1.5">
              {(st.symbols || []).map((sym) => (
                <span
                  key={sym}
                  className="rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-300"
                >
                  {sym} ({st.timeframe})
                </span>
              ))}
            </div>

            {/* Parameters preview */}
            <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-900/70 p-3 text-[11px]">
              {Object.entries(st.parameters || {})
                .slice(0, 6)
                .map(([k, v]) => (
                  <div key={k}>
                    <span className="text-slate-500">{k}:</span>{" "}
                    <strong className="font-mono text-cyan-300">
                      {String(v)}
                    </strong>
                  </div>
                ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs">
              <div className="flex items-center gap-4 font-mono">
                <span className="text-slate-400">
                  胜率 <strong className="text-white">{st.win_rate}%</strong>
                </span>
                <span
                  className={
                    st.total_pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                  }
                >
                  净盈亏 {formatUSD(st.total_pnl, true)}
                </span>
                <span className="text-slate-500">
                  回放周期 {st.replay_interval_min}m
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => toggleStatus(st)}
                  className="rounded-xl border border-slate-700 bg-slate-800 p-2 text-slate-300 hover:text-white"
                  title={st.status === "running" ? "暂停策略" : "启动策略"}
                >
                  {st.status === "running" ? (
                    <Pause className="h-3.5 w-3.5" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  onClick={() => handleTriggerDecision(st)}
                  disabled={runningId === st.id}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/20 px-3 py-1.5 font-semibold text-cyan-300 ring-1 ring-cyan-500/40 hover:bg-cyan-500/30 disabled:opacity-50"
                >
                  <Zap className="h-3.5 w-3.5" />
                  {runningId === st.id ? "AI 推理中..." : "立即执行 AI 决策"}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Strategy Evolution Version Timeline */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5">
        <div className="mb-4 flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-purple-400" />
          <h2 className="text-sm font-semibold text-white">
            策略自我学习参数迭代历史 (Strategy Evolution Versions)
          </h2>
        </div>

        <div className="space-y-3">
          {versions.map((ver) => (
            <div
              key={ver.id}
              className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-purple-500/20 px-2 py-0.5 font-mono font-bold text-purple-300">
                    v{ver.version}
                  </span>
                  <span className="font-semibold text-white">
                    {ver.strategy_name}
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
                    触发源: {ver.applied_by}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-500">
                  {formatDateTime(ver.created_at)}
                </span>
              </div>
              <p className="mt-2 text-slate-300">{ver.change_reason}</p>
              {ver.prompt_patch && (
                <div className="mt-2 rounded-lg border border-indigo-500/20 bg-indigo-500/5 p-2 text-[11px] text-indigo-200">
                  新增系统提示词约束：{ver.prompt_patch}
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-2 font-mono text-[11px]">
                {Object.entries(ver.new_params || {}).map(([k, val]) => {
                  const oldVal = ver.previous_params?.[k];
                  const changed = oldVal !== undefined && oldVal !== val;
                  return (
                    <span
                      key={k}
                      className={`rounded px-2 py-0.5 ${
                        changed
                          ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {k}: {changed ? `${oldVal} → ${val}` : String(val)}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Create Strategy Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0d1527] p-6">
            <div className="flex items-center gap-2 text-base font-bold text-white">
              <Cpu className="h-5 w-5 text-cyan-400" />
              创建 AI 驱动量化策略
            </div>
            <form onSubmit={handleCreate} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-slate-300">策略名称</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="例如：OKX 多周期动量+AI记忆过滤策略"
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">绑定交易账户</label>
                <select
                  value={form.account_id}
                  onChange={(e) =>
                    setForm({ ...form, account_id: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  required
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      [{a.exchange.toUpperCase()}] {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-300">策略模型类型</label>
                  <select
                    value={form.strategy_type}
                    onChange={(e) =>
                      setForm({ ...form, strategy_type: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  >
                    <option value="ai_autonomous">AI 全自主多空决策</option>
                    <option value="trend_ai_hybrid">趋势跟踪 + AI 确认</option>
                    <option value="mean_reversion_ai">均值回归 + AI 过滤</option>
                    <option value="breakout_momentum">突破动量策略</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    自动回放复盘间隔 (分钟)
                  </label>
                  <input
                    type="number"
                    value={form.replay_interval_min}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        replay_interval_min: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">
                  监控交易对列表（逗号分隔）
                </label>
                <input
                  type="text"
                  value={form.symbols_str}
                  onChange={(e) =>
                    setForm({ ...form, symbols_str: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">
                  AI 决策系统提示词 (System Prompt)
                </label>
                <textarea
                  rows={3}
                  value={form.system_prompt}
                  onChange={(e) =>
                    setForm({ ...form, system_prompt: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                />
              </div>
              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={form.auto_evolve}
                  onChange={(e) =>
                    setForm({ ...form, auto_evolve: e.target.checked })
                  }
                />
                启用仓位回放后自动调优策略参数与经验进化 (Auto-Evolve)
              </label>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 px-5 py-2 font-semibold text-slate-950"
                >
                  启动策略
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
