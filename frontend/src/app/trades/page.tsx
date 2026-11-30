"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, Search, RefreshCw } from "lucide-react";
import {
  apiFetch,
  EXCHANGES,
  formatDateTime,
  formatPrice,
  formatUSD,
} from "@/lib/api";
import { Trade, TradingAccount } from "@/lib/types";
import { ExchangeBadge } from "@/components/ExchangeBadge";

export default function TradesPage() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [accounts, setAccounts] = useState<TradingAccount[]>([]);
  const [exFilter, setExFilter] = useState("all");
  const [accFilter, setAccFilter] = useState("");
  const [symbolQuery, setSymbolQuery] = useState("");

  const loadTrades = useCallback(async () => {
    try {
      const [trList, accList] = await Promise.all([
        apiFetch<Trade[]>(
          `/trades?exchange=${exFilter}&account_id=${accFilter}&symbol=${encodeURIComponent(
            symbolQuery
          )}&limit=250`
        ),
        apiFetch<TradingAccount[]>("/accounts"),
      ]);
      setTrades(trList);
      setAccounts(accList);
    } catch (e) {
      console.error(e);
    }
  }, [exFilter, accFilter, symbolQuery]);

  useEffect(() => {
    loadTrades();
  }, [loadTrades]);

  const exportCSV = () => {
    const headers = [
      "Time",
      "Exchange",
      "Account",
      "Strategy",
      "OrderID",
      "Symbol",
      "Action",
      "Side",
      "Price",
      "Quantity",
      "NotionalUSD",
      "Fee",
      "SlippageBps",
      "RealizedPnL",
      "Mode",
      "Notes",
    ];
    const rows = trades.map((t) =>
      [
        t.executed_at,
        t.exchange,
        `"${t.account_name || ""}"`,
        `"${t.strategy_name || ""}"`,
        t.exchange_order_id,
        t.symbol,
        t.position_action,
        t.side,
        t.price,
        t.quantity,
        t.notional_usd,
        t.fee,
        t.slippage_bps,
        t.realized_pnl,
        t.mode,
        `"${(t.notes || "").replace(/"/g, "'")}"`,
      ].join(",")
    );
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `prism-trades-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white md:text-2xl">
            交易历史记录与成交审计台账
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            全量追踪六大中心化交易所开平仓成交明细、手续费、滑点及已实现盈亏归因
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={loadTrades}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </button>
          <button
            onClick={exportCSV}
            className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/30 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/25"
          >
            <Download className="h-3.5 w-3.5" />
            导出 CSV 报表
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#0b1222] p-4 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setExFilter("all")}
            className={`rounded-lg px-2.5 py-1.5 ${
              exFilter === "all"
                ? "bg-cyan-500/20 text-cyan-300"
                : "text-slate-400 hover:text-white"
            }`}
          >
            全部交易所
          </button>
          {EXCHANGES.map((ex) => (
            <button
              key={ex.id}
              onClick={() => setExFilter(ex.id)}
              className={`rounded-lg px-2.5 py-1.5 ${
                exFilter === ex.id
                  ? "bg-cyan-500/20 text-cyan-300"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {ex.name}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={accFilter}
            onChange={(e) => setAccFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200"
          >
            <option value="">全部交易账户</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="absolute left-3 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={symbolQuery}
              onChange={(e) => setSymbolQuery(e.target.value)}
              placeholder="搜索交易对 (如 BTC)..."
              className="rounded-xl border border-slate-700 bg-slate-900 pl-8 pr-3 py-1.5 text-white outline-none focus:border-cyan-500"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0b1222]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/70 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">成交时间</th>
                <th className="px-4 py-3">交易所 / 订单号</th>
                <th className="px-4 py-3">账户 / 归属策略</th>
                <th className="px-4 py-3">交易对 / 动作</th>
                <th className="px-4 py-3">成交均价 / 数量</th>
                <th className="px-4 py-3">成交额 / 手续费</th>
                <th className="px-4 py-3">已实现盈亏</th>
                <th className="px-4 py-3">模式 / 备注</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {trades.map((tr) => (
                <tr key={tr.id} className="hover:bg-slate-900/40">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-400">
                    {formatDateTime(tr.executed_at)}
                  </td>
                  <td className="px-4 py-3">
                    <ExchangeBadge exchange={tr.exchange} size="xs" />
                    <div className="mt-1 font-mono text-[10px] text-slate-500">
                      {tr.exchange_order_id}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-200">
                      {tr.account_name}
                    </div>
                    <div className="text-[11px] text-cyan-400/80">
                      {tr.strategy_name}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-white">{tr.symbol}</div>
                    <span
                      className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        tr.side === "BUY"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-rose-500/20 text-rose-300"
                      }`}
                    >
                      {tr.position_action} ({tr.side})
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono">
                    <div className="text-white">${formatPrice(tr.price)}</div>
                    <div className="text-[11px] text-slate-400">
                      数量: {tr.quantity}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono">
                    <div className="text-slate-200">
                      {formatUSD(tr.notional_usd)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      手续费 ${tr.fee.toFixed(2)} · 滑点 {tr.slippage_bps}bps
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono">
                    {tr.realized_pnl === 0 ? (
                      <span className="text-slate-500">开仓建仓</span>
                    ) : (
                      <span
                        className={`font-bold ${
                          tr.realized_pnl > 0
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }`}
                      >
                        {formatUSD(tr.realized_pnl, true)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-300">
                      {tr.mode}
                    </span>
                    <div className="mt-1 max-w-[200px] truncate text-[11px] text-slate-400">
                      {tr.notes}
                    </div>
                  </td>
                </tr>
              ))}
              {trades.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="py-12 text-center text-xs text-slate-500"
                  >
                    暂无匹配的成交记录
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
