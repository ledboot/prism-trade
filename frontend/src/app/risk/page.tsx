"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ShieldAlert,
  Sliders,
  PowerOff,
  RotateCcw,
  CheckCircle2,
} from "lucide-react";
import { apiFetch, formatDateTime, formatUSD } from "@/lib/api";
import { AccountRiskConfig, RiskEvent } from "@/lib/types";
import { ExchangeBadge } from "@/components/ExchangeBadge";

export default function RiskPage() {
  const [configs, setConfigs] = useState<AccountRiskConfig[]>([]);
  const [events, setEvents] = useState<RiskEvent[]>([]);
  const [editing, setEditing] = useState<AccountRiskConfig | null>(null);
  const [allowedInput, setAllowedInput] = useState("");
  const [blockedInput, setBlockedInput] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [cList, eList] = await Promise.all([
        apiFetch<AccountRiskConfig[]>("/risk/configs"),
        apiFetch<RiskEvent[]>("/risk/events?limit=80"),
      ]);
      setConfigs(cList);
      setEvents(eList);
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const allowed = allowedInput
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    const blocked = blockedInput
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    try {
      await apiFetch(`/risk/configs/${editing.account_id}`, {
        method: "PUT",
        body: JSON.stringify({
          ...editing,
          allowed_symbols: allowed,
          blocked_symbols: blocked,
        }),
      });
      setEditing(null);
      setNotice("账户风控规则已保存并实时生效");
      loadData();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const handleKillAccount = async (rc: AccountRiskConfig) => {
    if (
      !window.confirm(
        `确认对账户「${rc.account_name}」触发紧急熔断？将立即暂停该账户并市价平掉其所有持仓！`
      )
    )
      return;
    try {
      const res = await apiFetch<{ closed_positions: number }>(
        "/risk/kill-switch",
        {
          method: "POST",
          body: JSON.stringify({
            account_id: rc.account_id,
            reason: "风控管理页手动触发单账户熔断清仓",
          }),
        }
      );
      setNotice(
        `账户「${rc.account_name}」已熔断停机，共平仓 ${res.closed_positions} 笔`
      );
      loadData();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const handleResume = async (accountId: string) => {
    try {
      await apiFetch(`/risk/resume/${accountId}`, { method: "POST" });
      setNotice("账户已解除熔断并恢复正常交易权限");
      loadData();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const handleResolveEvent = async (eventId: string) => {
    try {
      await apiFetch(`/risk/events/${eventId}/resolve`, { method: "POST" });
      loadData();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white md:text-2xl">
          多层级帐号风控管理与熔断中枢
        </h1>
        <p className="mt-0.5 text-xs text-slate-400">
          事前挂单拦截（最大杠杆、单笔限额、总敞口、黑白名单）+ 事中实时盯市（最大回撤、单日亏损熔断、移动止损、连亏冷却）
        </p>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)}>✕</button>
        </div>
      )}

      {/* Per-Account Risk Matrix */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {configs.map((rc) => {
          const ddRatio = Math.min(
            100,
            (rc.current_drawdown_pct / Math.max(1, rc.max_drawdown_pct)) * 100
          );
          return (
            <div
              key={rc.account_id}
              className={`rounded-2xl border p-5 ${
                rc.trading_halted
                  ? "border-rose-500/50 bg-rose-950/15"
                  : "border-slate-800/90 bg-[#0b1222]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <ExchangeBadge exchange={rc.exchange || "binance"} size="xs" />
                  <h3 className="mt-1.5 text-sm font-bold text-white">
                    {rc.account_name}
                  </h3>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    rc.trading_halted
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-emerald-500/15 text-emerald-300"
                  }`}
                >
                  {rc.trading_halted ? "熔断停机" : "风控护航中"}
                </span>
              </div>

              {rc.trading_halted && rc.halt_reason && (
                <div className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-[11px] text-rose-300">
                  熔断原因：{rc.halt_reason}
                </div>
              )}

              {/* Drawdown Gauge */}
              <div className="mt-4 space-y-1.5 text-xs">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">当前回撤 / 熔断红线</span>
                  <span className="font-mono text-slate-200">
                    {rc.current_drawdown_pct.toFixed(2)}% /{" "}
                    {rc.max_drawdown_pct.toFixed(1)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full ${
                      ddRatio > 75 ? "bg-rose-500" : "bg-cyan-400"
                    }`}
                    style={{ width: `${Math.max(3, ddRatio)}%` }}
                  />
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-900/70 p-3 text-[11px]">
                <div>
                  <span className="text-slate-500">最大杠杆上限:</span>{" "}
                  <strong className="font-mono text-white">
                    {rc.max_leverage}x
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">单笔名义上限:</span>{" "}
                  <strong className="font-mono text-white">
                    {formatUSD(rc.max_position_notional)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">单日亏损熔断:</span>{" "}
                  <strong className="font-mono text-rose-300">
                    -{rc.daily_loss_limit_pct}% / {formatUSD(rc.daily_loss_limit_usd)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">默认止损/止盈:</span>{" "}
                  <strong className="font-mono text-emerald-300">
                    {rc.default_stop_loss_pct}% / {rc.default_take_profit_pct}%
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">当前持仓笔数:</span>{" "}
                  <strong className="font-mono text-white">
                    {rc.current_open_positions} / {rc.max_open_positions}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">连亏冷却阈值:</span>{" "}
                  <strong className="font-mono text-slate-300">
                    {rc.consecutive_losses}/{rc.max_consecutive_losses}次 (
                    {rc.cooldown_minutes}m)
                  </strong>
                </div>
              </div>

              <div className="mt-3 rounded-xl border border-cyan-500/20 bg-cyan-500/5 px-3 py-2 text-[11px]">
                <span className="text-slate-400">高流动性白名单: </span>
                <span className="font-mono text-cyan-300">
                  {(rc.allowed_symbols || []).length > 0
                    ? rc.allowed_symbols.join(", ")
                    : "全部主流标的"}
                </span>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3">
                <button
                  onClick={() => {
                    setEditing(rc);
                    setAllowedInput((rc.allowed_symbols || []).join(", "));
                    setBlockedInput((rc.blocked_symbols || []).join(", "));
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                >
                  <Sliders className="h-3.5 w-3.5" />
                  编辑风控参数
                </button>

                {rc.trading_halted ? (
                  <button
                    onClick={() => handleResume(rc.account_id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    解除熔断
                  </button>
                ) : (
                  <button
                    onClick={() => handleKillAccount(rc)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
                  >
                    <PowerOff className="h-3.5 w-3.5" />
                    紧急熔断清仓
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Risk Events Audit Log */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5">
        <div className="mb-4 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-white">
            风控触发与挂单拦截审计日志
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="pb-3">时间</th>
                <th className="pb-3">账户 / 交易所</th>
                <th className="pb-3">规则编码</th>
                <th className="pb-3">级别 / 处置动作</th>
                <th className="pb-3">风控详情说明</th>
                <th className="pb-3 text-right">状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {events.map((ev) => (
                <tr key={ev.id}>
                  <td className="whitespace-nowrap py-3 font-mono text-slate-400">
                    {formatDateTime(ev.created_at)}
                  </td>
                  <td className="py-3">
                    <ExchangeBadge exchange={ev.exchange || "binance"} size="xs" />
                    <span className="ml-2 text-slate-300">
                      {ev.account_name}
                    </span>
                  </td>
                  <td className="py-3 font-mono text-amber-300">
                    {ev.rule_code}
                  </td>
                  <td className="py-3">
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        ev.severity === "critical"
                          ? "bg-rose-500/20 text-rose-300"
                          : ev.severity === "warning"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-sky-500/20 text-sky-300"
                      }`}
                    >
                      {ev.severity} · {ev.action_taken}
                    </span>
                  </td>
                  <td className="py-3 text-slate-300">{ev.message}</td>
                  <td className="py-3 text-right">
                    {ev.resolved ? (
                      <span className="text-slate-500">已归档</span>
                    ) : (
                      <button
                        onClick={() => handleResolveEvent(ev.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] text-emerald-300"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        确认已知晓
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Risk Config Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-700 bg-[#0d1527] p-6">
            <h3 className="text-base font-bold text-white">
              配置账户风控阈值 · {editing.account_name}
            </h3>
            <form onSubmit={handleSaveConfig} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-300">
                    最大杠杆上限 (x)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={editing.max_leverage}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        max_leverage: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    最大同时持仓笔数
                  </label>
                  <input
                    type="number"
                    value={editing.max_open_positions}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        max_open_positions: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    单笔最大保证金占比 (%)
                  </label>
                  <input
                    type="number"
                    step="1"
                    value={editing.max_position_pct}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        max_position_pct: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    单笔名义价值上限 (USD)
                  </label>
                  <input
                    type="number"
                    step="500"
                    value={editing.max_position_notional}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        max_position_notional: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    单日亏损熔断比例 (%)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={editing.daily_loss_limit_pct}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        daily_loss_limit_pct: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    单日亏损熔断金额 (USD)
                  </label>
                  <input
                    type="number"
                    step="100"
                    value={editing.daily_loss_limit_usd}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        daily_loss_limit_usd: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    最大净值回撤熔断线 (%)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={editing.max_drawdown_pct}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        max_drawdown_pct: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    移动止损回撤比例 (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={editing.trailing_stop_pct}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        trailing_stop_pct: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    默认强制止损 (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={editing.default_stop_loss_pct}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        default_stop_loss_pct: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    默认目标止盈 (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={editing.default_take_profit_pct}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        default_take_profit_pct: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-cyan-300">
                  高流动性允许交易白名单（逗号分隔，仅允许白名单内币种开仓）
                </label>
                <input
                  type="text"
                  value={allowedInput}
                  onChange={(e) => setAllowedInput(e.target.value)}
                  placeholder="BTC/USDT, ETH/USDT, SOL/USDT, BNB/USDT"
                  className="w-full rounded-xl border border-cyan-500/40 bg-slate-900 px-3 py-2 font-mono text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-300">
                  禁止交易黑名单标的（逗号分隔，如 PEPE/USDT, SHIB/USDT）
                </label>
                <input
                  type="text"
                  value={blockedInput}
                  onChange={(e) => setBlockedInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 px-5 py-2 font-semibold text-slate-950"
                >
                  保存风控规则
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
