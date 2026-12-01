"use client";

import React, { useCallback, useEffect, useState } from "react";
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
import { ExchangeBadge } from "@/components/ExchangeBadge";

export default function AILabPage() {
  const [tab, setTab] = useState<
    "replays" | "memories" | "decisions" | "providers"
  >("replays");

  const [replays, setReplays] = useState<ReplayReport[]>([]);
  const [memories, setMemories] = useState<LearningMemory[]>([]);
  const [decisions, setDecisions] = useState<AIDecision[]>([]);
  const [providers, setProviders] = useState<AIProvider[]>([]);
  const [strategies, setStrategies] = useState<Strategy[]>([]);

  const [selectedStratId, setSelectedStratId] = useState("");
  const [replaying, setReplaying] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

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
    setBanner(null);
    try {
      const rep = await apiFetch<ReplayReport>("/ai/replays/trigger", {
        method: "POST",
        body: JSON.stringify({ strategy_id: selectedStratId }),
      });
      setBanner(
        `仓位与策略回放完成！综合评级 ${rep.overall_grade}，分析了 ${rep.trades_count} 笔仓位，自动提炼 ${rep.lessons_extracted} 条新经验写入记忆库${
          rep.evolved_strategy_version > 0
            ? `，并将策略进化至 v${rep.evolved_strategy_version}`
            : ""
        }。`
      );
      loadAll();
    } catch (err) {
      alert((err as Error).message);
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
      loadAll();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const deprecateMemory = async (m: LearningMemory) => {
    const next = m.status === "deprecated" ? "active" : "deprecated";
    try {
      await apiFetch(`/ai/memories/${m.id}`, {
        method: "PUT",
        body: JSON.stringify({ status: next }),
      });
      loadAll();
    } catch (err) {
      alert((err as Error).message);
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
      loadAll();
    } catch (err) {
      alert((err as Error).message);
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
      setBanner("AI 模型配置已加密保存");
      loadAll();
    } catch (err) {
      alert((err as Error).message);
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
      setBanner(
        `已切换默认 AI 引擎为：${p.name} (${nextModel || p.model_name})`
      );
      loadAll();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const handleTestProvider = async (id: string) => {
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(
        `/ai/providers/${id}/test`,
        { method: "POST" }
      );
      setBanner(res.message);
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
            AI 量化决策 · 定期仓位回放与持续自学习中心
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            闭环架构：实时指标与记忆检索 → AI 开平仓决策 → 定期回放新仓位 MFE/MAE → 提炼经验并强化淘汰 → 自动升级策略参数
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedStratId}
            onChange={(e) => setSelectedStratId(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200"
          >
            <option value="">全组合最新仓位回放</option>
            {strategies.map((s) => (
              <option key={s.id} value={s.id}>
                定向回放：{s.name} (v{s.current_version})
              </option>
            ))}
          </select>

          <button
            onClick={handleRunReplay}
            disabled={replaying}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 via-indigo-500 to-purple-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 hover:opacity-95 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {replaying
              ? "正在回放仓位并提炼经验..."
              : "立即触发仓位回放与自学习总结"}
          </button>
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-xs text-cyan-200">
          <span>{banner}</span>
          <button onClick={() => setBanner(null)}>✕</button>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {[
          {
            id: "replays",
            label: `仓位与策略回放报告 (${replays.length})`,
            icon: History,
          },
          {
            id: "memories",
            label: `自我学习经验记忆库 (${memories.length})`,
            icon: BookOpen,
          },
          {
            id: "decisions",
            label: `AI 交易决策追踪 (${decisions.length})`,
            icon: BrainCircuit,
          },
          {
            id: "providers",
            label: `AI 大模型接入配置 (${providers.length})`,
            icon: Settings2,
          },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                active
                  ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/30"
                  : "text-slate-400 hover:bg-slate-800"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: REPLAY REPORTS */}
      {tab === "replays" && (
        <div className="space-y-4">
          {replays.map((rp) => (
            <div
              key={rp.id}
              className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-gradient-to-r from-cyan-500/25 to-indigo-500/25 px-2.5 py-1 font-mono text-sm font-bold text-cyan-300 ring-1 ring-cyan-500/30">
                      评级 {rp.overall_grade}
                    </span>
                    <span className="text-base font-bold text-white">
                      {rp.strategy_name || "多策略组合周期复盘"}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                      触发方式: {rp.trigger_type}
                    </span>
                    {rp.evolved_strategy_version > 0 && (
                      <span className="rounded bg-purple-500/20 px-2 py-0.5 text-[11px] font-semibold text-purple-300">
                        已推动策略升级至 v{rp.evolved_strategy_version}
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 text-xs text-slate-400">
                    回放标的: {rp.symbol} · 覆盖 {rp.trades_count} 笔仓位 · 胜率{" "}
                    <strong className="text-emerald-300">{rp.win_rate}%</strong>{" "}
                    · 净盈亏{" "}
                    <strong
                      className={
                        rp.net_pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                      }
                    >
                      {formatUSD(rp.net_pnl, true)}
                    </strong>{" "}
                    · 平均 MFE +{rp.avg_mfe_pct}% / 平均 MAE -{rp.avg_mae_pct}%
                  </div>
                </div>

                <div className="flex items-center gap-3 text-center text-xs">
                  <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-1.5">
                    <div className="text-[10px] text-slate-500">执行评分</div>
                    <div className="font-mono font-bold text-cyan-300">
                      {rp.execution_score}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-1.5">
                    <div className="text-[10px] text-slate-500">择时评分</div>
                    <div className="font-mono font-bold text-indigo-300">
                      {rp.timing_score}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-1.5">
                    <div className="text-[10px] text-slate-500">风控评分</div>
                    <div className="font-mono font-bold text-emerald-300">
                      {rp.risk_score}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 whitespace-pre-line rounded-xl border border-slate-800/80 bg-slate-900/50 p-4 text-xs leading-relaxed text-slate-300">
                {rp.summary_markdown}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3.5 text-xs">
                  <div className="mb-2 font-semibold text-emerald-300">
                    ✓ 验证有效的交易模式 (What Worked)
                  </div>
                  <ul className="list-disc space-y-1.5 pl-4 text-slate-300">
                    {(rp.what_worked || []).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3.5 text-xs">
                  <div className="mb-2 font-semibold text-rose-300">
                    ⚠ 暴露短板与归因诊断 (What Failed)
                  </div>
                  <ul className="list-disc space-y-1.5 pl-4 text-slate-300">
                    {(rp.what_failed || []).map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-3.5 text-xs">
                  <div className="mb-2 font-semibold text-indigo-300">
                    ⚡ 反事实推演与参数优化提案
                  </div>
                  <ul className="list-disc space-y-1.5 pl-4 text-slate-300">
                    {(rp.counterfactuals || []).map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  本轮提炼经验规则: {rp.lessons_extracted} 条 · 复盘模型:{" "}
                  {rp.ai_model}
                </span>
                <span>{formatDateTime(rp.created_at)}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: SELF-LEARNING MEMORY BANK */}
      {tab === "memories" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() => setShowMemModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/30 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-300"
            >
              <Plus className="h-4 w-4" />
              手动注入量化经验规则
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {memories.map((m) => (
              <div
                key={m.id}
                className={`rounded-2xl border p-5 ${
                  m.status === "deprecated"
                    ? "border-slate-800/50 bg-slate-900/30 opacity-60"
                    : m.status === "high_priority"
                    ? "border-indigo-500/40 bg-[#0c1428]"
                    : "border-slate-800/90 bg-[#0b1222]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                      {m.category}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                      交易所: {m.exchange.toUpperCase()}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                      标的: {m.symbol}
                    </span>
                    {m.status === "high_priority" && (
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                        高优强化规则
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => togglePinMemory(m)}
                      className={`rounded-lg p-1.5 ${
                        m.pinned
                          ? "bg-amber-500/20 text-amber-300"
                          : "text-slate-500 hover:text-slate-300"
                      }`}
                      title="置顶锁定规则"
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => deprecateMemory(m)}
                      className="rounded-lg p-1.5 text-slate-500 hover:text-rose-400"
                      title={
                        m.status === "deprecated" ? "重新激活" : "淘汰降权该规则"
                      }
                    >
                      <Archive className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <h3 className="mt-2.5 text-sm font-bold text-white">
                  {m.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  {m.rule_content}
                </p>

                {/* Effectiveness Reinforcement Meter */}
                <div className="mt-4 space-y-1.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">
                      闭环实战有效度评分 (Effectiveness)
                    </span>
                    <span className="font-mono font-semibold text-emerald-300">
                      {(m.effectiveness_score * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400"
                      style={{
                        width: `${Math.min(100, m.effectiveness_score * 100)}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-2.5 font-mono text-[11px] text-slate-400">
                  <span>调用 {m.times_applied} 次</span>
                  <span>
                    实战验证: {m.win_count}胜 / {m.loss_count}负
                  </span>
                  <span
                    className={
                      m.cumulative_pnl_impact >= 0
                        ? "text-emerald-400"
                        : "text-rose-400"
                    }
                  >
                    归因贡献 {formatUSD(m.cumulative_pnl_impact, true)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: AI DECISIONS STREAM */}
      {tab === "decisions" && (
        <div className="space-y-3">
          {decisions.map((d) => {
            const reg = regimeLabel(d.market_regime);
            return (
              <div
                key={d.id}
                className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <ExchangeBadge exchange={d.exchange} size="xs" />
                    <span className="text-sm font-bold text-white">
                      {d.symbol}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 font-bold ${
                        d.action === "LONG"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : d.action === "SHORT"
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {d.action} ({d.suggested_leverage}x)
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] ${reg.cls}`}
                    >
                      {reg.text}
                    </span>
                    <span className="text-slate-400">{d.strategy_name}</span>
                  </div>

                  <div className="flex items-center gap-3 font-mono">
                    <span className="text-cyan-300">
                      置信度 {(d.confidence * 100).toFixed(0)}%
                    </span>
                    <span className="text-slate-500">{d.latency_ms}ms</span>
                    <span className="text-slate-400">
                      {formatDateTime(d.created_at)}
                    </span>
                  </div>
                </div>

                <p className="mt-2 leading-relaxed text-slate-300">
                  {d.reasoning}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-2 text-[11px] text-slate-400">
                  <div className="flex flex-wrap gap-1.5">
                    {(d.signals || []).map((s, idx) => (
                      <span
                        key={idx}
                        className="rounded bg-slate-800 px-2 py-0.5 text-slate-300"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-indigo-300">
                      融合记忆规则 {d.applied_memory_ids?.length || 0} 条
                    </span>
                    <span
                      className={
                        d.risk_approved ? "text-emerald-400" : "text-rose-400"
                      }
                    >
                      {d.risk_approved ? "✓ 风控放行" : `✕ ${d.risk_reason}`}
                    </span>
                    {d.realized_pnl !== undefined && d.realized_pnl !== null && (
                      <span
                        className={`font-mono font-bold ${
                          d.realized_pnl >= 0
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }`}
                      >
                        结果盈亏: {formatUSD(d.realized_pnl, true)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 4: AI LLM PROVIDERS */}
      {tab === "providers" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() => setShowProvModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950"
            >
              <Plus className="h-4 w-4" />
              接入外部 AI 大模型 (OpenAI / DeepSeek / Claude / Gemini)
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {providers.map((p) => (
              <div
                key={p.id}
                className="rounded-2xl border border-slate-800 bg-[#0b1222] p-5 text-xs"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-cyan-500/20 px-2 py-0.5 uppercase text-cyan-300">
                        {p.provider_type}
                      </span>
                      {p.is_default && (
                        <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                          默认主引擎
                        </span>
                      )}
                    </div>
                    <h3 className="mt-2 text-sm font-bold text-white">
                      {p.name}
                    </h3>
                    <div className="mt-1 font-mono text-slate-400">
                      Model: {p.model_name} · Temp: {p.temperature}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!p.is_default && (
                      <button
                        onClick={() => handleSetDefaultProvider(p)}
                        className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-cyan-300 hover:bg-cyan-500/20"
                      >
                        设为默认
                      </button>
                    )}
                    <button
                      onClick={() => handleTestProvider(p.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-emerald-300"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      测试连通性
                    </button>
                  </div>
                </div>

                {p.base_url?.includes(":8090") && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-slate-400">
                      Antigravity 模型秒切:
                    </span>
                    {[
                      "gemini-4-hydrogen-low",
                      "gemini-4-carbon-high",
                      "gemini-4-neon-high",
                      "claude-sonnet-5-5-high",
                    ].map((m) => (
                      <button
                        key={m}
                        onClick={() => handleSetDefaultProvider(p, m)}
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                          p.model_name === m
                            ? "border-cyan-500 bg-cyan-500/20 text-cyan-300"
                            : "border-slate-700 bg-slate-800 text-slate-400 hover:text-white"
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}

                <div className="mt-3 rounded-xl bg-slate-900/70 p-3 text-[11px] text-slate-400">
                  <div>Endpoint: {p.base_url || "内置本地推理"}</div>
                  <div className="mt-1">
                    API Key: {p.api_key_masked || "内置免密钥 / 未填写"}
                  </div>
                  <div className="mt-1 text-cyan-300/90">
                    状态：{p.status_msg}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Manual Memory Modal */}
      {showMemModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0d1527] p-6">
            <h3 className="text-base font-bold text-white">
              注入交易经验规则至自我学习记忆库
            </h3>
            <form onSubmit={handleCreateMemory} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-300">规则分类</label>
                  <select
                    value={memForm.category}
                    onChange={(e) =>
                      setMemForm({ ...memForm, category: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  >
                    <option value="entry_timing">入场择时 (entry_timing)</option>
                    <option value="exit_optimization">
                      止盈止损优化 (exit_optimization)
                    </option>
                    <option value="regime_adaptation">
                      市场状态适配 (regime_adaptation)
                    </option>
                    <option value="risk_control">风控约束 (risk_control)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">适用市场状态</label>
                  <select
                    value={memForm.market_regime}
                    onChange={(e) =>
                      setMemForm({ ...memForm, market_regime: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  >
                    <option value="ALL">全部状态 (ALL)</option>
                    <option value="trending_up">多头趋势</option>
                    <option value="trending_down">空头趋势</option>
                    <option value="ranging">区间震荡</option>
                    <option value="high_volatility">高波动剧震</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">规则标题</label>
                <input
                  type="text"
                  value={memForm.title}
                  onChange={(e) =>
                    setMemForm({ ...memForm, title: e.target.value })
                  }
                  placeholder="例如：周末低流动性时段收紧仓位规模"
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">具体规则指令</label>
                <textarea
                  rows={3}
                  value={memForm.rule_content}
                  onChange={(e) =>
                    setMemForm({ ...memForm, rule_content: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowMemModal(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 px-5 py-2 font-semibold text-slate-950"
                >
                  写入记忆库
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Provider Modal */}
      {showProvModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0d1527] p-6">
            <h3 className="text-base font-bold text-white">
              配置 AI 大模型推理端点
            </h3>
            <form onSubmit={handleSaveProvider} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-slate-300">配置名称</label>
                <input
                  type="text"
                  value={provForm.name}
                  onChange={(e) =>
                    setProvForm({ ...provForm, name: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-300">接口协议类型</label>
                  <select
                    value={provForm.provider_type}
                    onChange={(e) => {
                      const pt = e.target.value;
                      const presets: Record<string, { name: string; base_url: string; model_name: string }> = {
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
                      const p = presets[pt];
                      setProvForm({
                        ...provForm,
                        provider_type: pt,
                        ...(p ? p : {}),
                        ...(pt === "custom"
                          ? { api_key: "prism-agy-local-bridge-2026" }
                          : {}),
                      });
                    }}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  >
                    <option value="openai">OpenAI 兼容接口</option>
                    <option value="deepseek">DeepSeek</option>
                    <option value="anthropic">Anthropic Claude</option>
                    <option value="gemini">Google Gemini (API Key)</option>
                    <option value="custom">Antigravity 订阅额度 / 本地端点</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">模型标识</label>
                  <input
                    type="text"
                    value={provForm.model_name}
                    onChange={(e) =>
                      setProvForm({ ...provForm, model_name: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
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
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            provForm.model_name === m
                              ? "border-cyan-500 bg-cyan-500/20 text-cyan-300"
                              : "border-slate-700 bg-slate-800 text-slate-400 hover:text-white"
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">API Base URL</label>
                <input
                  type="text"
                  value={provForm.base_url}
                  onChange={(e) =>
                    setProvForm({ ...provForm, base_url: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">
                  API Key（AES-256-GCM 加密存储）
                </label>
                <input
                  type="password"
                  value={provForm.api_key}
                  onChange={(e) =>
                    setProvForm({ ...provForm, api_key: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
                />
              </div>
              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={provForm.is_default}
                  onChange={(e) =>
                    setProvForm({ ...provForm, is_default: e.target.checked })
                  }
                />
                设为全局默认 AI 决策与复盘模型
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowProvModal(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 px-5 py-2 font-semibold text-slate-950"
                >
                  保存配置
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
