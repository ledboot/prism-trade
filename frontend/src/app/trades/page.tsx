"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, Search, RefreshCw } from "lucide-react";
import {
  apiFetch,
  EXCHANGES,
  formatDateTime,
  formatPrice,
  formatUSD,
} from "@/lib/api";
import { Trade, TradingAccount } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { ExchangeLogo } from "@/components/ExchangeLogo";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default function TradesPage() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [accounts, setAccounts] = useState<TradingAccount[]>([]);
  const [exFilter, setExFilter] = useState("all");
  const [accFilter, setAccFilter] = useState("__all__");
  const [symbolQuery, setSymbolQuery] = useState("");

  const loadTrades = useCallback(async () => {
    try {
      const resolvedAcc = accFilter === "__all__" ? "" : accFilter;
      const [trList, accList] = await Promise.all([
        apiFetch<Trade[]>(
          `/trades?exchange=${exFilter}&account_id=${resolvedAcc}&symbol=${encodeURIComponent(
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
    toast.success(`已导出 ${trades.length} 条成交审计记录`);
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">
            交易历史记录与成交审计台账
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            全量追踪六大中心化交易所开平仓成交明细、手续费摩擦、盘口滑点及已实现盈亏归因
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              loadTrades();
              toast.success("成交审计台账已更新");
            }}
            className="gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            刷新
          </Button>
          <Button size="sm" onClick={exportCSV} className="gap-1.5">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            导出 CSV 报表
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-3.5 shadow-2xs">
        <Tabs value={exFilter} onValueChange={setExFilter}>
          <TabsList className="h-8 flex-wrap">
            <TabsTrigger value="all" className="px-2.5 text-xs">
              全部交易所
            </TabsTrigger>
            {EXCHANGES.map((ex) => (
              <TabsTrigger
                key={ex.id}
                value={ex.id}
                className="gap-1.5 px-2.5 text-xs"
              >
                <ExchangeLogo exchange={ex.id} size={13} />
                {ex.name}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={accFilter} onValueChange={setAccFilter}>
            <SelectTrigger
              aria-label="按交易账户筛选"
              className="h-8 w-[190px] text-xs"
            >
              <SelectValue placeholder="全部交易账户" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__" className="text-xs">
                全部交易账户
              </SelectItem>
              {accounts.map((a) => (
                <SelectItem key={a.id} value={a.id} className="text-xs">
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="搜索交易对"
              value={symbolQuery}
              onChange={(e) => setSymbolQuery(e.target.value)}
              placeholder="搜索交易对 (如 BTC)…"
              className="h-8 w-[190px] pl-8 text-xs"
            />
          </div>
        </div>
      </Card>

      {/* Ledger Table */}
      <Card className="overflow-hidden shadow-2xs">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="text-xs">成交时间</TableHead>
              <TableHead className="text-xs">交易所 / 订单号</TableHead>
              <TableHead className="text-xs">账户 / 归属策略</TableHead>
              <TableHead className="text-xs">交易对 / 动作</TableHead>
              <TableHead className="text-xs">成交均价 / 数量</TableHead>
              <TableHead className="text-xs">成交额 / 手续费</TableHead>
              <TableHead className="text-xs">已实现盈亏</TableHead>
              <TableHead className="text-xs">模式 / 备注</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {trades.map((tr) => (
              <TableRow key={tr.id} className="text-xs">
                <TableCell className="whitespace-nowrap font-mono text-muted-foreground tabular-nums">
                  {formatDateTime(tr.executed_at)}
                </TableCell>
                <TableCell>
                  <ExchangeBadge exchange={tr.exchange} size="xs" />
                  <div className="mt-1 font-mono text-[10px] text-muted-foreground">
                    {tr.exchange_order_id}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="font-medium text-foreground">
                    {tr.account_name}
                  </div>
                  <div className="text-[11px] text-sky-600 dark:text-sky-400">
                    {tr.strategy_name}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="font-mono font-semibold text-foreground">
                    {tr.symbol}
                  </div>
                  <span
                    className={cn(
                      "mt-1 inline-block rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                      tr.side === "BUY"
                        ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                    )}
                  >
                    {tr.position_action} ({tr.side})
                  </span>
                </TableCell>
                <TableCell className="font-mono tabular-nums">
                  <div className="font-medium text-foreground">
                    ${formatPrice(tr.price)}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    数量: {tr.quantity}
                  </div>
                </TableCell>
                <TableCell className="font-mono tabular-nums">
                  <div className="font-medium text-foreground">
                    {formatUSD(tr.notional_usd)}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    手续费 ${tr.fee.toFixed(2)} · 滑点 {tr.slippage_bps} bps
                  </div>
                </TableCell>
                <TableCell className="font-mono tabular-nums">
                  {tr.realized_pnl === 0 ? (
                    <span className="text-muted-foreground">开仓建仓</span>
                  ) : (
                    <span
                      className={cn(
                        "font-bold",
                        tr.realized_pnl > 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {formatUSD(tr.realized_pnl, true)}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <Badge
                    variant="secondary"
                    className="px-1.5 py-0 font-mono text-[10px] uppercase"
                  >
                    {tr.mode}
                  </Badge>
                  <div className="mt-1 max-w-[200px] truncate text-[11px] text-muted-foreground">
                    {tr.notes}
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {trades.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className="py-14 text-center text-xs text-muted-foreground"
                >
                  暂无匹配的成交记录
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
