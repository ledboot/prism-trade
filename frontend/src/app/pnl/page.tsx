"use client";

import React, { useEffect, useState } from "react";
import { useTheme } from "next-themes";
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
import { cn } from "@/lib/utils";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { NumberTicker } from "@/components/spectrumui/number-ticker";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";

export default function PnLPage() {
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === "light";
  const gridStroke = isLight ? "#e4e4e7" : "#27272a";
  const tickColor = isLight ? "#71717a" : "#a1a1aa";
  const tooltipStyle = {
    backgroundColor: isLight ? "#ffffff" : "#09090b",
    borderColor: isLight ? "#e4e4e7" : "#27272a",
    color: isLight ? "#09090b" : "#fafafa",
    borderRadius: "10px",
    fontSize: "12px",
  };
  const [data, setData] = useState<PnLAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPnL = () => {
    setLoading(true);
    setError(null);
    apiFetch<PnLAnalytics>("/pnl")
      .then(setData)
      .catch((err: Error) => {
        console.error(err);
        setError(err.message || "盈亏分析数据加载失败");
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadPnL();
  }, []);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-80" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <Skeleton className="h-80 rounded-2xl" />
          <Skeleton className="h-80 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <Card className="p-10 text-center shadow-2xs">
        <p className="text-sm font-medium text-foreground">
          {error || "暂未获取到盈亏归因数据"}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          请检查后端服务状态后重试
        </p>
        <button
          type="button"
          onClick={loadPnL}
          className="mt-4 inline-flex h-9 cursor-pointer items-center justify-center rounded-xl border border-border bg-background px-4 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25"
        >
          重新加载
        </button>
      </Card>
    );
  }

  const exChart = (data.by_exchange || []).map((e) => ({
    name: getExchangeMeta(e.exchange).name,
    net: Number((e.realized_pnl + e.unrealized_pnl).toFixed(2)),
  }));

  return (
    <div className="space-y-6 animate-fade-up">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">
          盈亏归因与量化绩效分析中心
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          按日期、六大中心化交易所、交易账户、多空方向与量化策略拆解收益质量
        </p>
      </div>

      {/* Top Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="shadow-2xs">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs font-medium">
              组合总净盈亏 (含浮盈)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div
              className={cn(
                "font-mono text-2xl font-bold tabular-nums tracking-tight",
                data.net_pnl >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              )}
            >
              <NumberTicker
                value={data.net_pnl}
                decimals={2}
                prefix="$"
                showPlusSign
              />
            </div>
            <div className="mt-2 font-mono text-xs text-muted-foreground tabular-nums">
              已实现 {formatUSD(data.total_realized_pnl, true)} · 浮盈{" "}
              {formatUSD(data.total_unrealized_pnl, true)}
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-2xs">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs font-medium">
              单笔数学期望 & 盈亏比
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-bold tabular-nums tracking-tight text-sky-600 dark:text-sky-400">
              {formatUSD(data.expectancy_usd, true)} / 笔
            </div>
            <div className="mt-2 font-mono text-xs text-muted-foreground tabular-nums">
              均盈 {formatUSD(data.avg_win_usd)} · 均亏{" "}
              {formatUSD(data.avg_loss_usd)}
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-2xs">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs font-medium">
              多头 vs 空头盈亏贡献
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-baseline justify-between font-mono tabular-nums">
              <span className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                多: {formatUSD(data.long_pnl, true)}
              </span>
              <span className="text-base font-bold text-indigo-600 dark:text-indigo-400">
                空: {formatUSD(data.short_pnl, true)}
              </span>
            </div>
            <div className="mt-2 flex justify-between font-mono text-xs text-muted-foreground tabular-nums">
              <span>多单胜率 {data.long_win_rate}%</span>
              <span>空单胜率 {data.short_win_rate}%</span>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-2xs">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs font-medium">
              累计手续费摩擦成本
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-bold tabular-nums tracking-tight text-amber-600 dark:text-amber-400">
              {formatUSD(data.total_fees_usd)}
            </div>
            <div className="mt-2 text-xs text-muted-foreground">
              综合盈亏因子 (Profit Factor):{" "}
              <strong className="font-mono text-foreground tabular-nums">
                {data.profit_factor}
              </strong>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card className="shadow-2xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold">
              每日已实现盈亏分布 (Daily Realized PnL)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.daily_pnl}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: tickColor, fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    tick={{ fill: tickColor, fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(v: number) => [
                      formatUSD(v, true),
                      "当日已实现盈亏",
                    ]}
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
          </CardContent>
        </Card>

        <Card className="shadow-2xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold">
              六大交易所总盈亏对比 (PnL by Exchange)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={exChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: tickColor, fontSize: 12 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    tick={{ fill: tickColor, fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(v: number) => [formatUSD(v, true), "总盈亏"]}
                  />
                  <Bar dataKey="net" radius={[6, 6, 0, 0]}>
                    {exChart.map((entry, idx) => (
                      <Cell
                        key={idx}
                        fill={entry.net >= 0 ? "#0284c7" : "#f43f5e"}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Strategy Attribution Table */}
      <Card className="overflow-hidden shadow-2xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold">
            策略维度收益与自进化绩效归因
          </CardTitle>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="text-xs">策略名称</TableHead>
              <TableHead className="text-xs">交易所 / 账户</TableHead>
              <TableHead className="text-xs">当前自进化版本</TableHead>
              <TableHead className="text-xs">累计平仓笔数</TableHead>
              <TableHead className="text-xs">胜率</TableHead>
              <TableHead className="text-xs">夏普比率</TableHead>
              <TableHead className="text-right text-xs">累计净盈亏</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(data.by_strategy || []).length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-10 text-center text-xs text-muted-foreground"
                >
                  暂无策略绩效归因数据
                </TableCell>
              </TableRow>
            ) : (
              (data.by_strategy || []).map((st) => (
                <TableRow key={st.id} className="text-xs">
                  <TableCell className="whitespace-nowrap font-semibold text-foreground">
                    {st.name}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <ExchangeBadge exchange={st.exchange} size="xs" />
                    <span className="ml-2 text-muted-foreground">
                      {st.account_name}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Badge variant="secondary" className="font-mono text-[11px]">
                      v{st.current_version}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono tabular-nums">
                    {st.total_trades}
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {st.win_rate.toFixed(1)}%
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono font-medium text-sky-600 dark:text-sky-400 tabular-nums">
                    {st.sharpe_ratio.toFixed(2)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "whitespace-nowrap text-right font-mono font-bold tabular-nums",
                      st.total_pnl >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    )}
                  >
                    {formatUSD(st.total_pnl, true)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      {/* Account Breakdown Table */}
      <Card className="overflow-hidden shadow-2xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold">
            各交易账户净值与回撤明细
          </CardTitle>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="text-xs">账户名称</TableHead>
              <TableHead className="text-xs">交易所</TableHead>
              <TableHead className="text-xs">初始本金</TableHead>
              <TableHead className="text-xs">当前总净值</TableHead>
              <TableHead className="text-xs">已实现盈亏</TableHead>
              <TableHead className="text-xs">未实现浮盈</TableHead>
              <TableHead className="text-right text-xs">当前回撤</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(data.by_account || []).length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-10 text-center text-xs text-muted-foreground"
                >
                  暂无交易账户净值明细
                </TableCell>
              </TableRow>
            ) : (
              (data.by_account || []).map((acc) => (
                <TableRow key={acc.id} className="text-xs">
                  <TableCell className="whitespace-nowrap font-medium text-foreground">
                    {acc.name}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <ExchangeBadge exchange={acc.exchange} size="xs" />
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-muted-foreground tabular-nums">
                    {formatUSD(acc.initial_capital)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono font-semibold text-foreground tabular-nums">
                    {formatUSD(acc.equity_usd)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "whitespace-nowrap font-mono font-medium tabular-nums",
                      acc.realized_pnl >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    )}
                  >
                    {formatUSD(acc.realized_pnl, true)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "whitespace-nowrap font-mono font-medium tabular-nums",
                      acc.unrealized_pnl >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    )}
                  >
                    {formatUSD(acc.unrealized_pnl, true)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                    {formatPct(-acc.drawdown_pct, false)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
