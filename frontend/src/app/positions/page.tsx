"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  PlusCircle,
  XCircle,
  SlidersHorizontal,
  Sparkles,
  RefreshCw,
} from "lucide-react";
import {
  apiFetch,
  EXCHANGES,
  formatDateTime,
  formatPct,
  formatPrice,
  formatUSD,
} from "@/lib/api";
import { Position, TradingAccount } from "@/lib/types";
import { ExchangeBadge } from "@/components/ExchangeBadge";

const ORDER_SYMBOLS = [
  "BTC/USDT",
  "ETH/USDT",
  "SOL/USDT",
  "BNB/USDT",
  "XRP/USDT",
  "DOGE/USDT",
];

export default function PositionsPage() {
  const [positions, setPositions] = useState<Position[]>([]);
  const [accounts, setAccounts] = useState<TradingAccount[]>([]);
  const [statusFilter, setStatusFilter] = useState("OPEN");
  const [exFilter, setExFilter] = useState("all");
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [editingPos, setEditingPos] = useState<Position | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    msg: string;
  } | null>(null);

  // Order ticket state
  const [orderForm, setOrderForm] = useState({
    account_id: "",
    symbol: "BTC/USDT",
    side: "LONG",
    leverage: 3,
    notional_usd: 3000,
    stop_loss: 0,
    take_profit: 0,
    notes: "手动量化交易台委托",
  });

  // Protection modal state
  const [protForm, setProtForm] = useState({
    stop_loss: 0,
    take_profit: 0,
    trailing_stop_pct: 1.4,
  });

  const loadData = useCallback(async () => {
    try {
      const [posList, accList] = await Promise.all([
        apiFetch<Position[]>(
          `/positions?status=${statusFilter}&exchange=${exFilter}&limit=150`
        ),
        apiFetch<TradingAccount[]>("/accounts"),
      ]);
      setPositions(posList);
      setAccounts(accList);
      if (!orderForm.account_id && accList.length > 0) {
        setOrderForm((f) => ({ ...f, account_id: accList[0].id }));
      }
    } catch (e) {
      console.error(e);
    }
  }, [statusFilter, exFilter, orderForm.account_id]);

  useEffect(() => {
    loadData();
    const t = setInterval(loadData, 6000);
    return () => clearInterval(t);
  }, [loadData]);

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch("/orders", {
        method: "POST",
        body: JSON.stringify({
          ...orderForm,
          leverage: Number(orderForm.leverage),
          notional_usd: Number(orderForm.notional_usd),
          stop_loss: Number(orderForm.stop_loss),
          take_profit: Number(orderForm.take_profit),
        }),
      });
      setShowOrderModal(false);
      setFeedback({
        type: "ok",
        msg: `委托已通过事前风控校验并成功建仓 (${orderForm.symbol} ${orderForm.side})`,
      });
      loadData();
    } catch (err) {
      setFeedback({ type: "err", msg: `风控拦截或下单异常: ${(err as Error).message}` });
    }
  };

  const handleClosePosition = async (pos: Position) => {
    if (!window.confirm(`确认按当前市价平仓 ${pos.exchange.toUpperCase()} ${pos.symbol} (${pos.side})？`)) {
      return;
    }
    try {
      await apiFetch(`/positions/${pos.id}/close`, {
        method: "POST",
        body: JSON.stringify({ reason: "管理后台一键市价平仓" }),
      });
      setFeedback({
        type: "ok",
        msg: `仓位 ${pos.symbol} 已成功平仓，稍后将自动纳入周期性 AI 回放与经验提炼`,
      });
      loadData();
    } catch (err) {
      setFeedback({ type: "err", msg: (err as Error).message });
    }
  };

  const handleReplaySingle = async (posId: string) => {
    try {
      const rep = await apiFetch<{ overall_grade: string; lessons_extracted: number }>(
        "/ai/replays/trigger",
        {
          method: "POST",
          body: JSON.stringify({ position_ids: [posId] }),
        }
      );
      setFeedback({
        type: "ok",
        msg: `单笔仓位 AI 回放完成！评级 ${rep.overall_grade}，新提炼 ${rep.lessons_extracted} 条自学习经验规则`,
      });
      loadData();
    } catch (err) {
      setFeedback({ type: "err", msg: (err as Error).message });
    }
  };

  const handleSaveProtection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPos) return;
    try {
      await apiFetch(`/positions/${editingPos.id}/protection`, {
        method: "PUT",
        body: JSON.stringify(protForm),
      });
      setEditingPos(null);
      setFeedback({ type: "ok", msg: "仓位止损/止盈/移动止损参数已更新" });
      loadData();
    } catch (err) {
      setFeedback({ type: "err", msg: (err as Error).message });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white md:text-2xl">
            实时仓位监控与交易执行台
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            统一管理六大交易所多空头寸、MFE/MAE 浮盈浮亏轨迹、动态止盈止损及事前风控委托下单
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </button>
          <button
            onClick={() => setShowOrderModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-cyan-500/20 hover:opacity-95"
          >
            <PlusCircle className="h-4 w-4" />
            新建交易委托
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs ${
            feedback.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border-rose-500/40 bg-rose-500/10 text-rose-300"
          }`}
        >
          <span>{feedback.msg}</span>
          <button onClick={() => setFeedback(null)} className="text-slate-400">
            ✕
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#0b1222] p-4">
        <div className="flex items-center gap-2">
          {[
            { id: "OPEN", label: "当前持仓 (OPEN)" },
            { id: "CLOSED", label: "已平仓历史 (CLOSED)" },
            { id: "ALL", label: "全部仓位" },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                statusFilter === tab.id
                  ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/30"
                  : "text-slate-400 hover:bg-slate-800"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setExFilter("all")}
            className={`rounded-lg px-2.5 py-1 text-xs ${
              exFilter === "all"
                ? "bg-slate-700 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            全部交易所
          </button>
          {EXCHANGES.map((ex) => (
            <button
              key={ex.id}
              onClick={() => setExFilter(ex.id)}
              className={`rounded-lg px-2.5 py-1 text-xs ${
                exFilter === ex.id
                  ? "bg-slate-700 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {ex.name}
            </button>
          ))}
        </div>
      </div>

      {/* Positions Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0b1222]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">交易所 / 账户</th>
                <th className="px-4 py-3">标的 / 方向</th>
                <th className="px-4 py-3">数量 / 名义价值</th>
                <th className="px-4 py-3">开仓价 / 标记(平仓)价</th>
                <th className="px-4 py-3">止损 / 止盈</th>
                <th className="px-4 py-3">MFE / MAE 极值</th>
                <th className="px-4 py-3">盈亏 (PnL / ROE)</th>
                <th className="px-4 py-3">策略 / 回放状态</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {positions.map((pos) => {
                const isOpen = pos.status === "OPEN";
                const pnl = isOpen ? pos.unrealized_pnl : pos.realized_pnl;
                const pnlPct = isOpen
                  ? pos.unrealized_pnl_pct
                  : pos.realized_pnl_pct;
                return (
                  <tr
                    key={pos.id}
                    className="transition hover:bg-slate-900/40"
                  >
                    <td className="px-4 py-3.5">
                      <ExchangeBadge exchange={pos.exchange} size="xs" />
                      <div className="mt-1 text-[11px] text-slate-400">
                        {pos.account_name}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-white">
                        {pos.symbol}
                      </div>
                      <span
                        className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          pos.side === "LONG"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {pos.side} · {pos.leverage}x
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-mono">
                      <div className="text-slate-200">{pos.quantity}</div>
                      <div className="text-[11px] text-slate-500">
                        {formatUSD(pos.notional_usd)} (保证金{" "}
                        {formatUSD(pos.margin_used)})
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono">
                      <div className="text-slate-300">
                        入: ${formatPrice(pos.entry_price)}
                      </div>
                      <div className="text-white">
                        {isOpen
                          ? `标: $${formatPrice(pos.mark_price)}`
                          : `出: $${formatPrice(pos.exit_price)}`}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[11px]">
                      <div className="text-rose-400">
                        SL: ${formatPrice(pos.stop_loss)}
                      </div>
                      <div className="text-emerald-400">
                        TP: ${formatPrice(pos.take_profit)}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[11px]">
                      <div className="text-emerald-400">
                        MFE: +{pos.mfe_pct.toFixed(2)}%
                      </div>
                      <div className="text-rose-400">
                        MAE: -{pos.mae_pct.toFixed(2)}%
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono">
                      <div
                        className={`font-bold ${
                          pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {formatUSD(pnl, true)}
                      </div>
                      <div
                        className={`text-[11px] ${
                          pnlPct >= 0
                            ? "text-emerald-400/80"
                            : "text-rose-400/80"
                        }`}
                      >
                        {formatPct(pnlPct)}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="text-slate-300">{pos.strategy_name}</div>
                      <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                        {isOpen ? (
                          <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">
                            实时盯市中
                          </span>
                        ) : pos.replayed ? (
                          <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-indigo-300">
                            已 AI 复盘学习
                          </span>
                        ) : (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                            待回放总结
                          </span>
                        )}
                        <span className="text-slate-500">
                          {formatDateTime(pos.closed_at || pos.opened_at)}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      {isOpen ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => {
                              setEditingPos(pos);
                              setProtForm({
                                stop_loss: pos.stop_loss,
                                take_profit: pos.take_profit,
                                trailing_stop_pct: pos.trailing_stop_pct,
                              });
                            }}
                            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                          >
                            <SlidersHorizontal className="inline h-3 w-3 mr-1" />
                            止盈损
                          </button>
                          <button
                            onClick={() => handleClosePosition(pos)}
                            className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/25"
                          >
                            <XCircle className="inline h-3 w-3 mr-1" />
                            平仓
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => handleReplaySingle(pos.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] text-indigo-300 hover:bg-indigo-500/25"
                        >
                          <Sparkles className="h-3 w-3" />
                          AI 回放总结
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {positions.length === 0 && (
                <tr>
                  <td
                    colSpan={9}
                    className="py-12 text-center text-xs text-slate-500"
                  >
                    暂无符合筛选条件的仓位记录
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* New Order Ticket Modal */}
      {showOrderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0d1527] p-6 shadow-2xl">
            <h3 className="text-base font-bold text-white">
              新建量化交易委托（经事前风控网关校验）
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              若未填写止损/止盈，风控引擎将依据账户默认风控比例自动补齐保护单。
            </p>
            <form onSubmit={handleSubmitOrder} className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="mb-1 block text-slate-300">选择交易账户</label>
                <select
                  value={orderForm.account_id}
                  onChange={(e) =>
                    setOrderForm({ ...orderForm, account_id: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  required
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      [{a.exchange.toUpperCase()}] {a.name} — 可用保证金{" "}
                      {formatUSD(a.available_margin)} ({a.mode})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-300">交易标的</label>
                  <select
                    value={orderForm.symbol}
                    onChange={(e) =>
                      setOrderForm({ ...orderForm, symbol: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  >
                    {ORDER_SYMBOLS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">开仓方向</label>
                  <div className="grid grid-cols-2 gap-2">
                    {["LONG", "SHORT"].map((side) => (
                      <button
                        type="button"
                        key={side}
                        onClick={() => setOrderForm({ ...orderForm, side })}
                        className={`rounded-xl py-2 font-bold ${
                          orderForm.side === side
                            ? side === "LONG"
                              ? "bg-emerald-500 text-white"
                              : "bg-rose-500 text-white"
                            : "border border-slate-700 bg-slate-900 text-slate-400"
                        }`}
                      >
                        {side === "LONG" ? "做多 LONG" : "做空 SHORT"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-300">
                    名义价值 (Notional USD)
                  </label>
                  <input
                    type="number"
                    step="100"
                    value={orderForm.notional_usd}
                    onChange={(e) =>
                      setOrderForm({
                        ...orderForm,
                        notional_usd: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">杠杆倍数 (x)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="25"
                    value={orderForm.leverage}
                    onChange={(e) =>
                      setOrderForm({
                        ...orderForm,
                        leverage: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-400">
                    自定义止损价 (填 0 自动按风控生成)
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={orderForm.stop_loss}
                    onChange={(e) =>
                      setOrderForm({
                        ...orderForm,
                        stop_loss: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">
                    自定义止盈价 (填 0 自动按风控生成)
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={orderForm.take_profit}
                    onChange={(e) =>
                      setOrderForm({
                        ...orderForm,
                        take_profit: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowOrderModal(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 px-5 py-2 font-semibold text-slate-950 hover:bg-cyan-400"
                >
                  风控校验并立即下单
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit SL/TP Modal */}
      {editingPos && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0d1527] p-6 shadow-2xl">
            <h3 className="text-base font-bold text-white">
              调整保护止盈止损 · {editingPos.symbol} ({editingPos.side})
            </h3>
            <form
              onSubmit={handleSaveProtection}
              className="mt-4 space-y-3 text-xs"
            >
              <div>
                <label className="mb-1 block text-slate-300">止损触发价 (SL)</label>
                <input
                  type="number"
                  step="any"
                  value={protForm.stop_loss}
                  onChange={(e) =>
                    setProtForm({
                      ...protForm,
                      stop_loss: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">止盈触发价 (TP)</label>
                <input
                  type="number"
                  step="any"
                  value={protForm.take_profit}
                  onChange={(e) =>
                    setProtForm({
                      ...protForm,
                      take_profit: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">
                  移动追踪止损回撤比例 (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={protForm.trailing_stop_pct}
                  onChange={(e) =>
                    setProtForm({
                      ...protForm,
                      trailing_stop_pct: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingPos(null)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 px-5 py-2 font-semibold text-slate-950"
                >
                  保存风控保护
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
