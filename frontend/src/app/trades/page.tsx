"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  RefreshCw,
  Search,
} from "lucide-react";
import {
  apiFetch,
  EXCHANGES,
  formatDateTime,
  formatPrice,
  formatUSD,
} from "@/lib/api";
import { PaginatedTradesResponse, Trade, TradingAccount } from "@/lib/types";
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

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;

function buildPageItems(
  current: number,
  totalPages: number
): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(totalPages - 1, current + 1);
  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p++) {
    pages.push(p);
  }
  if (end < totalPages - 1) pages.push("ellipsis");
  pages.push(totalPages);
  return pages;
}

export default function TradesPage() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [accounts, setAccounts] = useState<TradingAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exFilter, setExFilter] = useState("all");
  const [accFilter, setAccFilter] = useState("__all__");
  const [symbolQuery, setSymbolQuery] = useState("");
  const [debouncedSymbol, setDebouncedSymbol] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(20);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSymbol(symbolQuery.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [symbolQuery]);

  useEffect(() => {
    apiFetch<TradingAccount[]>("/accounts")
      .then(setAccounts)
      .catch(console.error);
  }, []);

  const loadTrades = useCallback(async () => {
    setLoading(true);
    try {
      const resolvedAcc = accFilter === "__all__" ? "" : accFilter;
      const res = await apiFetch<PaginatedTradesResponse>(
        `/trades?exchange=${encodeURIComponent(
          exFilter
        )}&account_id=${encodeURIComponent(
          resolvedAcc
        )}&symbol=${encodeURIComponent(
          debouncedSymbol
        )}&page=${page}&page_size=${pageSize}`
      );
      setTrades(res.items || []);
      setTotal(res.total || 0);
      const nextTotalPages = Math.max(1, res.total_pages || 1);
      setTotalPages(nextTotalPages);
      if (page > nextTotalPages) {
        setPage(nextTotalPages);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [exFilter, accFilter, debouncedSymbol, page, pageSize]);

  useEffect(() => {
    loadTrades();
  }, [loadTrades]);

  const handleExchangeChange = (val: string) => {
    setExFilter(val);
    setPage(1);
  };

  const handleAccountChange = (val: string) => {
    setAccFilter(val);
    setPage(1);
  };

  const handleSymbolChange = (val: string) => {
    setSymbolQuery(val);
    setPage(1);
  };

  const handlePageSizeChange = (val: string) => {
    setPageSize(Number(val));
    setPage(1);
  };

  const exportCSV = async () => {
    setExporting(true);
    try {
      const resolvedAcc = accFilter === "__all__" ? "" : accFilter;
      const allMatching = await apiFetch<Trade[]>(
        `/trades?exchange=${encodeURIComponent(
          exFilter
        )}&account_id=${encodeURIComponent(
          resolvedAcc
        )}&symbol=${encodeURIComponent(debouncedSymbol)}&limit=500`
      );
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
      const rows = allMatching.map((t) =>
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
      toast.success(`已导出 ${allMatching.length} 条成交审计记录`);
    } catch (e) {
      toast.error((e as Error).message || "导出 CSV 失败");
    } finally {
      setExporting(false);
    }
  };

  const pageItems = useMemo(
    () => buildPageItems(page, totalPages),
    [page, totalPages]
  );
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = total === 0 ? 0 : Math.min(page * pageSize, total);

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
            <RefreshCw
              className={cn("h-3.5 w-3.5", loading && "animate-spin")}
              aria-hidden="true"
            />
            刷新
          </Button>
          <Button
            size="sm"
            disabled={exporting}
            onClick={exportCSV}
            className="gap-1.5"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {exporting ? "导出中…" : "导出 CSV 报表"}
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-3.5 shadow-2xs">
        <Tabs value={exFilter} onValueChange={handleExchangeChange}>
          <TabsList className="h-auto min-h-9 flex-wrap gap-0.5 p-1">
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
          <Select value={accFilter} onValueChange={handleAccountChange}>
            <SelectTrigger
              aria-label="按交易账户筛选"
              className="h-9 w-[195px] text-xs"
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
              className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="搜索交易对"
              spellCheck={false}
              value={symbolQuery}
              onChange={(e) => handleSymbolChange(e.target.value)}
              placeholder="搜索交易对 (如 BTC)…"
              className="h-9 w-[195px] pl-8 text-xs"
            />
          </div>
        </div>
      </Card>

      {/* Ledger Table */}
      <Card className="overflow-hidden shadow-2xs">
        <div
          className={cn(
            "transition-opacity duration-150",
            loading && trades.length > 0 && "opacity-60"
          )}
        >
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
                    {loading ? "正在加载成交审计台账…" : "暂无匹配的成交记录"}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination Bar */}
        <div className="flex flex-col gap-3 border-t border-border/80 bg-muted/15 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span className="font-mono tabular-nums">
              共 <strong className="text-foreground">{total}</strong> 条记录
              {total > 0 && (
                <>
                  {" "}
                  · 第 <strong className="text-foreground">{rangeStart}</strong>–
                  <strong className="text-foreground">{rangeEnd}</strong> 条
                </>
              )}
            </span>

            <div className="flex items-center gap-1.5">
              <span>每页</span>
              <Select
                value={String(pageSize)}
                onValueChange={handlePageSizeChange}
              >
                <SelectTrigger
                  aria-label="每页显示条数"
                  className="h-8 w-[84px] text-xs font-mono tabular-nums"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((n) => (
                    <SelectItem
                      key={n}
                      value={String(n)}
                      className="font-mono text-xs tabular-nums"
                    >
                      {n} 条
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <nav
            aria-label="交易历史分页导航"
            className="flex flex-wrap items-center justify-between gap-1.5 sm:justify-end"
          >
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8 rounded-lg"
                disabled={page <= 1 || loading}
                onClick={() => setPage(1)}
                aria-label="首页"
                title="首页"
              >
                <ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1 rounded-lg px-2.5 text-xs"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">上一页</span>
              </Button>
            </div>

            {/* Desktop numbered pages */}
            <div className="hidden items-center gap-1 sm:flex">
              {pageItems.map((item, idx) =>
                item === "ellipsis" ? (
                  <span
                    key={`ellipsis-${idx}`}
                    className="px-1.5 font-mono text-xs text-muted-foreground"
                    aria-hidden="true"
                  >
                    …
                  </span>
                ) : (
                  <Button
                    key={item}
                    type="button"
                    variant={item === page ? "default" : "outline"}
                    size="sm"
                    disabled={loading}
                    onClick={() => setPage(item)}
                    aria-current={item === page ? "page" : undefined}
                    className="h-8 min-w-8 rounded-lg px-2 font-mono text-xs tabular-nums"
                  >
                    {item}
                  </Button>
                )
              )}
            </div>

            {/* Compact mobile page indicator */}
            <span className="px-2 font-mono text-xs tabular-nums text-muted-foreground sm:hidden">
              <strong className="text-foreground">{page}</strong> / {totalPages}
            </span>

            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1 rounded-lg px-2.5 text-xs"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                <span className="hidden sm:inline">下一页</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8 rounded-lg"
                disabled={page >= totalPages || loading}
                onClick={() => setPage(totalPages)}
                aria-label="末页"
                title="末页"
              >
                <ChevronsRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </nav>
        </div>
      </Card>
    </div>
  );
}
