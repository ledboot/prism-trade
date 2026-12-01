"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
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
import { cn } from "@/lib/utils";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { ExchangeLogo } from "@/components/ExchangeLogo";
import { HoldToConfirmButton } from "@/components/spectrumui/hold-to-confirm";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const ORDER_SYMBOLS = ["BTC/USDT", "ETH/USDT", "SOL/USDT", "BNB/USDT"];
const UPBIT_SYMBOLS = ["BTC/USDT", "ETH/USDT"];

export default function PositionsPage() {
  const [positions, setPositions] = useState<Position[]>([]);
  const [accounts, setAccounts] = useState<TradingAccount[]>([]);
  const [statusFilter, setStatusFilter] = useState("OPEN");
  const [exFilter, setExFilter] = useState("all");
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [editingPos, setEditingPos] = useState<Position | null>(null);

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

  const selectedAccount = accounts.find((a) => a.id === orderForm.account_id);
  const availableOrderSymbols =
    selectedAccount?.exchange === "upbit" ? UPBIT_SYMBOLS : ORDER_SYMBOLS;

  const handleAccountSelect = (accountId: string) => {
    const acc = accounts.find((a) => a.id === accountId);
    const nextSym =
      acc?.exchange === "upbit" && !UPBIT_SYMBOLS.includes(orderForm.symbol)
        ? "BTC/USDT"
        : orderForm.symbol;
    setOrderForm((f) => ({
      ...f,
      account_id: accountId,
      symbol: nextSym,
      side: acc?.exchange === "upbit" ? "LONG" : f.side,
      leverage: acc?.exchange === "upbit" ? 1 : f.leverage,
    }));
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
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
      toast.success(
        `委托已通过事前风控校验并成功建仓 (${orderForm.symbol} ${orderForm.side})`
      );
      loadData();
    } catch (err) {
      toast.error(`风控拦截或下单异常: ${(err as Error).message}`);
    }
  };

  const handleClosePosition = async (pos: Position) => {
    try {
      await apiFetch(`/positions/${pos.id}/close`, {
        method: "POST",
        body: JSON.stringify({ reason: "管理后台长按确认市价平仓" }),
      });
      toast.success(
        `仓位 ${pos.symbol} 已按市价平仓，将自动纳入周期性 AI 回放与经验提炼`
      );
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleReplaySingle = async (posId: string) => {
    toast.promise(
      apiFetch<{ overall_grade: string; lessons_extracted: number }>(
        "/ai/replays/trigger",
        {
          method: "POST",
          body: JSON.stringify({ position_ids: [posId] }),
        }
      ).then((rep) => {
        loadData();
        return rep;
      }),
      {
        loading: "正在对该笔仓位执行 AI 深度回放复盘…",
        success: (rep) =>
          `单笔仓位 AI 回放完成！评级 ${rep.overall_grade}，新提炼 ${rep.lessons_extracted} 条经验规则`,
        error: (err) => err.message,
      }
    );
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
      toast.success("仓位止损 / 止盈 / 移动追踪止损参数已更新");
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">
            实时仓位监控与交易执行台
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            统一管理六大交易所高流动性主流币头寸、MFE/MAE 浮盈浮亏轨迹、动态止盈止损及事前风控委托下单
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              loadData();
              toast.success("已刷新实时仓位列表");
            }}
            className="gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            刷新
          </Button>
          <Button
            size="sm"
            onClick={() => setShowOrderModal(true)}
            className="gap-1.5"
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            新建交易委托
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-3.5 shadow-2xs">
        <Tabs value={statusFilter} onValueChange={setStatusFilter}>
          <TabsList className="h-8">
            <TabsTrigger value="OPEN" className="px-3 text-xs">
              当前持仓 (OPEN)
            </TabsTrigger>
            <TabsTrigger value="CLOSED" className="px-3 text-xs">
              已平仓历史 (CLOSED)
            </TabsTrigger>
            <TabsTrigger value="ALL" className="px-3 text-xs">
              全部仓位
            </TabsTrigger>
          </TabsList>
        </Tabs>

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
      </Card>

      {/* Positions Table */}
      <Card className="overflow-hidden shadow-2xs">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="text-xs">交易所 / 账户</TableHead>
              <TableHead className="text-xs">标的 / 方向</TableHead>
              <TableHead className="text-xs">数量 / 名义价值</TableHead>
              <TableHead className="text-xs">开仓价 / 标记(平仓)价</TableHead>
              <TableHead className="text-xs">止损 / 止盈</TableHead>
              <TableHead className="text-xs">MFE / MAE 极值</TableHead>
              <TableHead className="text-xs">盈亏 (PnL / ROE)</TableHead>
              <TableHead className="text-xs">策略 / 回放状态</TableHead>
              <TableHead className="text-right text-xs">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {positions.map((pos) => {
              const isOpen = pos.status === "OPEN";
              const pnl = isOpen ? pos.unrealized_pnl : pos.realized_pnl;
              const pnlPct = isOpen
                ? pos.unrealized_pnl_pct
                : pos.realized_pnl_pct;
              return (
                <TableRow key={pos.id} className="text-xs">
                  <TableCell>
                    <ExchangeBadge exchange={pos.exchange} size="xs" />
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      {pos.account_name}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="font-mono font-semibold text-foreground">
                      {pos.symbol}
                    </div>
                    <span
                      className={cn(
                        "mt-1 inline-block rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                        pos.side === "LONG"
                          ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                      )}
                    >
                      {pos.side} · {pos.leverage}x
                    </span>
                  </TableCell>
                  <TableCell className="font-mono tabular-nums">
                    <div className="font-medium text-foreground">
                      {pos.quantity}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {formatUSD(pos.notional_usd)} (保证金{" "}
                      {formatUSD(pos.margin_used)})
                    </div>
                  </TableCell>
                  <TableCell className="font-mono tabular-nums">
                    <div className="text-muted-foreground">
                      入: ${formatPrice(pos.entry_price)}
                    </div>
                    <div className="font-medium text-foreground">
                      {isOpen
                        ? `标: $${formatPrice(pos.mark_price)}`
                        : `出: $${formatPrice(pos.exit_price)}`}
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-[11px] tabular-nums">
                    <div className="text-rose-600 dark:text-rose-400">
                      SL: ${formatPrice(pos.stop_loss)}
                    </div>
                    <div className="text-emerald-600 dark:text-emerald-400">
                      TP: ${formatPrice(pos.take_profit)}
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-[11px] tabular-nums">
                    <div className="text-emerald-600 dark:text-emerald-400">
                      MFE: +{pos.mfe_pct.toFixed(2)}%
                    </div>
                    <div className="text-rose-600 dark:text-rose-400">
                      MAE: -{pos.mae_pct.toFixed(2)}%
                    </div>
                  </TableCell>
                  <TableCell className="font-mono tabular-nums">
                    <div
                      className={cn(
                        "font-bold",
                        pnl >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {formatUSD(pnl, true)}
                    </div>
                    <div
                      className={cn(
                        "text-[11px]",
                        pnlPct >= 0
                          ? "text-emerald-600/85 dark:text-emerald-400/85"
                          : "text-rose-600/85 dark:text-rose-400/85"
                      )}
                    >
                      {formatPct(pnlPct)}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="font-medium text-foreground">
                      {pos.strategy_name}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                      {isOpen ? (
                        <Badge
                          variant="outline"
                          className="border-sky-500/30 bg-sky-500/10 px-1.5 py-0 text-[10px] text-sky-700 dark:text-sky-300"
                        >
                          实时盯市中
                        </Badge>
                      ) : pos.replayed ? (
                        <Badge
                          variant="outline"
                          className="border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0 text-[10px] text-indigo-700 dark:text-indigo-300"
                        >
                          已 AI 复盘学习
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="border-amber-500/30 bg-amber-500/10 px-1.5 py-0 text-[10px] text-amber-700 dark:text-amber-300"
                        >
                          待回放总结
                        </Badge>
                      )}
                      <span className="font-mono text-muted-foreground tabular-nums">
                        {formatDateTime(pos.closed_at || pos.opened_at)}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    {isOpen ? (
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 gap-1 px-2.5 text-xs"
                          onClick={() => {
                            setEditingPos(pos);
                            setProtForm({
                              stop_loss: pos.stop_loss,
                              take_profit: pos.take_profit,
                              trailing_stop_pct: pos.trailing_stop_pct,
                            });
                          }}
                        >
                          <SlidersHorizontal
                            className="h-3 w-3"
                            aria-hidden="true"
                          />
                          止盈损
                        </Button>
                        <HoldToConfirmButton
                          size="sm"
                          duration={950}
                          label="长按平仓"
                          confirmedLabel="已平仓"
                          icon={<XCircle className="h-3.5 w-3.5" />}
                          onConfirm={() => handleClosePosition(pos)}
                        />
                      </div>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleReplaySingle(pos.id)}
                        className="h-8 gap-1 border-indigo-500/30 bg-indigo-500/10 px-2.5 text-xs text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300"
                      >
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        AI 回放总结
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
            {positions.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={9}
                  className="py-14 text-center text-xs text-muted-foreground"
                >
                  暂无符合筛选条件的仓位记录
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {/* New Order Ticket Dialog */}
      <Dialog open={showOrderModal} onOpenChange={setShowOrderModal}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>新建量化交易委托（经事前风控网关校验）</DialogTitle>
            <DialogDescription>
              仅开放主流高流动性币种。若未填写止损/止盈，风控引擎将依据账户默认比例自动挂出保护单。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitOrder} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="order-account">选择交易账户</Label>
              <Select
                value={orderForm.account_id}
                onValueChange={handleAccountSelect}
              >
                <SelectTrigger id="order-account" className="text-xs">
                  <SelectValue placeholder="选择交易席位" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id} className="text-xs">
                      [{a.exchange.toUpperCase()}] {a.name} — 可用保证金{" "}
                      {formatUSD(a.available_margin)} ({a.mode})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="order-symbol">高流动性标的</Label>
                <Select
                  value={orderForm.symbol}
                  onValueChange={(v) =>
                    setOrderForm({ ...orderForm, symbol: v })
                  }
                >
                  <SelectTrigger
                    id="order-symbol"
                    className="font-mono text-xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {availableOrderSymbols.map((s) => (
                      <SelectItem
                        key={s}
                        value={s}
                        className="font-mono text-xs"
                      >
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>开仓方向</Label>
                <div className="grid grid-cols-2 gap-2">
                  {["LONG", "SHORT"].map((side) => {
                    const disabledShort =
                      selectedAccount?.exchange === "upbit" && side === "SHORT";
                    return (
                      <button
                        type="button"
                        key={side}
                        disabled={disabledShort}
                        onClick={() => setOrderForm({ ...orderForm, side })}
                        className={cn(
                          "h-9 rounded-md border font-mono text-xs font-semibold transition-colors disabled:opacity-40",
                          orderForm.side === side
                            ? side === "LONG"
                              ? "border-emerald-600 bg-emerald-600 text-white"
                              : "border-rose-600 bg-rose-600 text-white"
                            : "border-input bg-background text-muted-foreground hover:bg-accent"
                        )}
                      >
                        {side === "LONG" ? "做多 LONG" : "做空 SHORT"}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="order-notional">名义价值 (Notional USD)</Label>
                <Input
                  id="order-notional"
                  type="number"
                  step="100"
                  value={orderForm.notional_usd}
                  onChange={(e) =>
                    setOrderForm({
                      ...orderForm,
                      notional_usd: Number(e.target.value),
                    })
                  }
                  className="font-mono tabular-nums"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="order-leverage">杠杆倍数 (x)</Label>
                <Input
                  id="order-leverage"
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
                  className="font-mono tabular-nums"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="order-sl">
                  自定义止损价 (填 0 按风控生成)
                </Label>
                <Input
                  id="order-sl"
                  type="number"
                  step="any"
                  value={orderForm.stop_loss}
                  onChange={(e) =>
                    setOrderForm({
                      ...orderForm,
                      stop_loss: Number(e.target.value),
                    })
                  }
                  className="font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="order-tp">
                  自定义止盈价 (填 0 按风控生成)
                </Label>
                <Input
                  id="order-tp"
                  type="number"
                  step="any"
                  value={orderForm.take_profit}
                  onChange={(e) =>
                    setOrderForm({
                      ...orderForm,
                      take_profit: Number(e.target.value),
                    })
                  }
                  className="font-mono tabular-nums"
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowOrderModal(false)}
              >
                取消
              </Button>
              <Button type="submit">风控校验并立即下单</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit SL/TP Protection Dialog */}
      <Dialog
        open={Boolean(editingPos)}
        onOpenChange={(open) => !open && setEditingPos(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              调整保护止盈止损 · {editingPos?.symbol} ({editingPos?.side})
            </DialogTitle>
            <DialogDescription>
              实时更新该笔活跃头寸的止损触发价、目标止盈价及移动追踪止损回撤阈值。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveProtection} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="prot-sl">止损触发价 (SL)</Label>
              <Input
                id="prot-sl"
                type="number"
                step="any"
                value={protForm.stop_loss}
                onChange={(e) =>
                  setProtForm({
                    ...protForm,
                    stop_loss: Number(e.target.value),
                  })
                }
                className="font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prot-tp">止盈触发价 (TP)</Label>
              <Input
                id="prot-tp"
                type="number"
                step="any"
                value={protForm.take_profit}
                onChange={(e) =>
                  setProtForm({
                    ...protForm,
                    take_profit: Number(e.target.value),
                  })
                }
                className="font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prot-trail">移动追踪止损回撤比例 (%)</Label>
              <Input
                id="prot-trail"
                type="number"
                step="0.1"
                value={protForm.trailing_stop_pct}
                onChange={(e) =>
                  setProtForm({
                    ...protForm,
                    trailing_stop_pct: Number(e.target.value),
                  })
                }
                className="font-mono tabular-nums"
              />
            </div>
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingPos(null)}
              >
                取消
              </Button>
              <Button type="submit">保存风控保护</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
