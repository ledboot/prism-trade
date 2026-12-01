"use client";

import React, { useEffect, useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Cell,
} from "recharts";
import { apiFetch, formatPct, formatUSD, getExchangeMeta } from "@/lib/api";
import { PnLAnalytics } from "@/lib/types";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { useTheme } from "@/components/ThemeProvider";

export default function PnLPage() {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const gridStroke = isLight ? "#e2e8f0" : "#1e293b";
  const tickColor = isLight ? "#475569" : "#64748b";
  const tooltipStyle = {
    backgroundColor: isLight ? "#ffffff" : "#0f172a",
    borderColor: isLight ? "#cbd5e1" : "#334155",
    color: isLight ? "#0f172a" : "#f8fafc",
    borderRadius: "8px",
    fontSize: "12px",
  };
  const [data, setData] = useState<PnLAnalytics | null>(null);

  useEffect(() => {
    apiFetch<PnLAnalytics>("/pnl").then(setData).catch(console.error);
  }, []);

  if (!data) {
    return (
      <div className="flex h-80 items-center justify-center text-sm text-slate-400">
        正在计算多维度盈亏归因报表...
      </div>
    );
  }

  const exChart = (data.by_exchange || []).map((e) => ({
    name: getExchangeMeta(e.exchange).name,
    net: Number((e.realized_pnl + e.unrealized_pnl).toFixed(2)),
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white md:text-2xl">
          盈亏归因与量化绩效分析中心
        </h1>
        <p className="mt-0.5 text-xs text-slate-400">
          按日期、六大中心化交易所、交易账户、多空方向与量化策略拆解收益质量
        </p>
      </div>

      {/* Top Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-[#0b1222] p-5">
          <div className="text-xs text-slate-400">组合总净盈亏 (含浮盈)</div>
          <div
            className={`mt-2 font-mono text-2xl font-bold ${
              data.net_pnl >= 0 ? "text-emerald-400" : "text-rose-400"
            }`}
          >
            {formatUSD(data.net_pnl, true)}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            已实现 {formatUSD(data.total_realized_pnl, true)} · 浮盈{" "}
            {formatUSD(data.total_unrealized_pnl, true)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#0b1222] p-5">
          <div className="text-xs text-slate-400">单笔数学期望 & 盈亏比</div>
          <div className="mt-2 font-mono text-2xl font-bold text-cyan-300">
            {formatUSD(data.expectancy_usd, true)} / 笔
          </div>
          <div className="mt-2 text-xs text-slate-400">
            平均盈利 {formatUSD(data.avg_win_usd)} · 平均亏损{" "}
            {formatUSD(data.avg_loss_usd)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#0b1222] p-5">
          <div className="text-xs text-slate-400">多头 vs 空头盈亏贡献</div>
          <div className="mt-2 flex items-baseline justify-between font-mono">
            <span className="text-base font-bold text-emerald-400">
              多: {formatUSD(data.long_pnl, true)}
            </span>
            <span className="text-base font-bold text-indigo-300">
              空: {formatUSD(data.short_pnl, true)}
            </span>
          </div>
          <div className="mt-2 flex justify-between text-xs text-slate-400">
            <span>多单胜率 {data.long_win_rate}%</span>
            <span>空单胜率 {data.short_win_rate}%</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#0b1222] p-5">
          <div className="text-xs text-slate-400">累计手续费摩擦成本</div>
          <div className="mt-2 font-mono text-2xl font-bold text-amber-300">
            {formatUSD(data.total_fees_usd)}
          </div>
          <div className="mt-2 text-xs text-slate-400">
            综合盈亏因子 (Profit Factor):{" "}
            <strong className="text-white">{data.profit_factor}</strong>
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-[#0b1222] p-5">
          <h2 className="mb-4 text-sm font-semibold text-white">
            每日已实现盈亏分布 (Daily Realized PnL)
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.daily_pnl}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis
                  dataKey="date"
                  tick={{ fill: tickColor, fontSize: 11 }}
                />
                <YAxis tick={{ fill: tickColor, fontSize: 11 }} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: number) => [formatUSD(v, true), "当日已实现盈亏"]}
                />
                <Bar dataKey="realized_pnl" radius={[4, 4, 0, 0]}>
                  {(data.daily_pnl || []).map((entry, index) => (
                    <Cell
                      key={index}
                      fill={entry.realized_pnl >= 0 ? "#10b981" : "#f43f5e"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#0b1222] p-5">
          <h2 className="mb-4 text-sm font-semibold text-white">
            六大交易所总盈亏对比 (PnL by Exchange)
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={exChart}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: tickColor, fontSize: 12 }}
                />
                <YAxis tick={{ fill: tickColor, fontSize: 11 }} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: number) => [formatUSD(v, true), "总盈亏"]}
                />
                <Bar dataKey="net" radius={[6, 6, 0, 0]}>
                  {exChart.map((entry, idx) => (
                    <Cell
                      key={idx}
                      fill={entry.net >= 0 ? "#06b6d4" : "#f43f5e"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Strategy Attribution Table */}
      <div className="rounded-2xl border border-slate-800 bg-[#0b1222] p-5">
        <h2 className="mb-4 text-sm font-semibold text-white">
          策略维度收益与自进化绩效归因
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="pb-3">策略名称</th>
                <th className="pb-3">交易所 / 账户</th>
                <th className="pb-3">当前自进化版本</th>
                <th className="pb-3">累计平仓笔数</th>
                <th className="pb-3">胜率</th>
                <th className="pb-3">夏普比率</th>
                <th className="pb-3 text-right">累计净盈亏</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {(data.by_strategy || []).map((st) => (
                <tr key={st.id}>
                  <td className="py-3 font-semibold text-white">{st.name}</td>
                  <td className="py-3">
                    <ExchangeBadge exchange={st.exchange} size="xs" />
                    <span className="ml-2 text-slate-400">
                      {st.account_name}
                    </span>
                  </td>
                  <td className="py-3">
                    <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-mono text-indigo-300">
                      v{st.current_version}
                    </span>
                  </td>
                  <td className="py-3 font-mono text-slate-300">
                    {st.total_trades}
                  </td>
                  <td className="py-3 font-mono text-emerald-400">
                    {st.win_rate.toFixed(1)}%
                  </td>
                  <td className="py-3 font-mono text-cyan-300">
                    {st.sharpe_ratio.toFixed(2)}
                  </td>
                  <td
                    className={`py-3 text-right font-mono font-bold ${
                      st.total_pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {formatUSD(st.total_pnl, true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Account Breakdown Table */}
      <div className="rounded-2xl border border-slate-800 bg-[#0b1222] p-5">
        <h2 className="mb-4 text-sm font-semibold text-white">
          各交易账户净值与回撤明细
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="pb-3">账户名称</th>
                <th className="pb-3">交易所</th>
                <th className="pb-3">初始本金</th>
                <th className="pb-3">当前总净值</th>
                <th className="pb-3">已实现盈亏</th>
                <th className="pb-3">未实现浮盈</th>
                <th className="pb-3 text-right">当前回撤</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {(data.by_account || []).map((acc) => (
                <tr key={acc.id}>
                  <td className="py-3 font-medium text-white">{acc.name}</td>
                  <td className="py-3">
                    <ExchangeBadge exchange={acc.exchange} size="xs" />
                  </td>
                  <td className="py-3 font-mono text-slate-400">
                    {formatUSD(acc.initial_capital)}
                  </td>
                  <td className="py-3 font-mono font-semibold text-white">
                    {formatUSD(acc.equity_usd)}
                  </td>
                  <td
                    className={`py-3 font-mono ${
                      acc.realized_pnl >= 0
                        ? "text-emerald-400"
                        : "text-rose-400"
                    }`}
                  >
                    {formatUSD(acc.realized_pnl, true)}
                  </td>
                  <td
                    className={`py-3 font-mono ${
                      acc.unrealized_pnl >= 0
                        ? "text-emerald-400"
                        : "text-rose-400"
                    }`}
                  >
                    {formatUSD(acc.unrealized_pnl, true)}
                  </td>
                  <td className="py-3 text-right font-mono text-amber-300">
                    {formatPct(-acc.drawdown_pct, false)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
