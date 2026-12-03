"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Layers,
  List,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  apiFetch,
  EXCHANGES,
  formatDateTime,
  formatDuration,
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

function formatFeeAmount(val: number): string {
  const abs = Math.abs(val || 0);
  if (abs === 0) return "$0.00";
  if (abs < 0.01) return `$${abs.toFixed(4)}`;
  return `$${abs.toFixed(2)}`;
}

function formatSignedFunding(val: number): string {
  const num = val || 0;
  const abs = Math.abs(num);
  if (abs === 0) return "$0.00";
  const sign = num > 0 ? "+" : "-";
  if (abs < 0.01) return `${sign}$${abs.toFixed(4)}`;
  return `${sign}$${abs.toFixed(2)}`;
}

function computeHoldingSec(pos: Position, nowMs: number): number {
  const isOpen = pos.status === "OPEN";
  const openedMs = pos.opened_at ? new Date(pos.opened_at).getTime() : NaN;
  const closedMs = pos.closed_at ? new Date(pos.closed_at).getTime() : NaN;
  if (!isOpen) {
    if (Number.isFinite(openedMs) && Number.isFinite(closedMs)) {
      return Math.max(0, Math.floor((closedMs - openedMs) / 1000));
    }
    return pos.holding_seconds ?? 0;
  }
  if (nowMs > 0 && Number.isFinite(openedMs)) {
    return Math.max(0, Math.floor((nowMs - openedMs) / 1000));
  }
  return pos.holding_seconds ?? 0;
}

interface HedgeGroupBundle {
  groupId: string;
  symbol: string;
  status: "OPEN" | "CLOSED" | "PARTIAL";
  structure: "SPOT_PERP" | "PERP_PERP";
  legs: Position[];
  longLeg?: Position;
  shortLeg?: Position;
  totalNotional: number;
  totalMargin: number;
  combinedGrossPnl: number;
  combinedNetPnl: number;
  combinedNetPnlPct: number;
  totalOpenFee: number;
  totalCloseFee: number;
  totalEstCloseFee: number;
  totalFundingFee: number;
  openedAt: string;
  closedAt?: string;
  strategyName: string;
  allReplayed: boolean;
}

type DisplayEntry =
  | { kind: "hedge_group"; group: HedgeGroupBundle; sortTs: number; isOpen: boolean }
  | { kind: "single"; pos: Position; sortTs: number; isOpen: boolean };

export default function PositionsPage() {
  const [positions, setPositions] = useState<Position[]>([]);
  const [accounts, setAccounts] = useState<TradingAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState<number>(0);

  const [statusFilter, setStatusFilter] = useState("OPEN");
  const [exFilter, setExFilter] = useState("all");
  const [structureFilter, setStructureFilter] = useState<
    "ALL" | "HEDGED" | "SINGLE"
  >("ALL");
  const [viewMode, setViewMode] = useState<"grouped" | "flat">("grouped");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(
    {}
  );

  const [showOrderModal, setShowOrderModal] = useState(false);
  const [editingPos, setEditingPos] = useState<Position | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyId = async (id: string, label = "仓位 ID") => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      toast.success(`已复制${label}: ${id}`);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1600);
    } catch {
      toast.error("复制失败，请手动选中复制");
    }
  };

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

  // Always fetch across all exchanges for the chosen status so hedged partner legs & combined PnL remain intact even under single-exchange filter
  const loadData = useCallback(async () => {
    try {
      const [posList, accList] = await Promise.all([
        apiFetch<Position[]>(
          `/positions?status=${statusFilter}&exchange=all&limit=250`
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
    } finally {
      setLoading(false);
    }
  }, [statusFilter, orderForm.account_id]);

  useEffect(() => {
    setNowMs(Date.now());
    const secTimer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(secTimer);
  }, []);

  useEffect(() => {
    loadData();
    const t = setInterval(loadData, 6000);
    return () => clearInterval(t);
  }, [loadData]);

  // Index all hedge groups from full position list
  const hedgeGroupMap = useMemo(() => {
    const raw = new Map<string, Position[]>();
    for (const p of positions) {
      if (p.hedge_group_id) {
        const arr = raw.get(p.hedge_group_id) || [];
        arr.push(p);
        raw.set(p.hedge_group_id, arr);
      }
    }

    const bundles = new Map<string, HedgeGroupBundle>();
    raw.forEach((legs, groupId) => {
      // Order LONG leg first, SHORT leg second for consistent visual pairing
      const sortedLegs = [...legs].sort((a, b) => {
        if (a.side === b.side) return 0;
        return a.side === "LONG" ? -1 : 1;
      });
      const longLeg = sortedLegs.find((l) => l.side === "LONG");
      const shortLeg = sortedLegs.find((l) => l.side === "SHORT");
      const anyOpen = sortedLegs.some((l) => l.status === "OPEN");
      const allOpen =
        sortedLegs.length >= 2 && sortedLegs.every((l) => l.status === "OPEN");
      const status: "OPEN" | "CLOSED" | "PARTIAL" = allOpen
        ? "OPEN"
        : anyOpen
        ? "PARTIAL"
        : "CLOSED";

      const isSpotLeg = sortedLegs.some(
        (l) =>
          l.market_type === "spot" ||
          l.exchange === "upbit" ||
          (l.exchange === "bybit" &&
            !ORDER_SYMBOLS.includes(l.symbol.toUpperCase()))
      );

      let totalNotional = 0;
      let totalMargin = 0;
      let combinedGrossPnl = 0;
      let combinedNetPnl = 0;
      let totalOpenFee = 0;
      let totalCloseFee = 0;
      let totalEstCloseFee = 0;
      let totalFundingFee = 0;
      let earliestOpen = sortedLegs[0]?.opened_at || "";
      let latestClose: string | undefined = undefined;

      for (const l of sortedLegs) {
        const lOpen = l.status === "OPEN";
        const gPnl = l.gross_pnl ?? (lOpen ? l.unrealized_pnl : l.realized_pnl);
        const nPnl = l.net_pnl ?? (lOpen ? l.unrealized_pnl : l.realized_pnl);
        totalNotional += l.notional_usd || 0;
        totalMargin += l.margin_used || 0;
        combinedGrossPnl += gPnl || 0;
        combinedNetPnl += nPnl || 0;
        totalOpenFee += l.open_fee ?? (lOpen ? l.fees_paid : 0);
        totalCloseFee += l.close_fee ?? 0;
        totalEstCloseFee += l.estimated_close_fee ?? 0;
        totalFundingFee += l.funding_fee ?? 0;
        if (
          l.opened_at &&
          (!earliestOpen || new Date(l.opened_at) < new Date(earliestOpen))
        ) {
          earliestOpen = l.opened_at;
        }
        if (
          l.closed_at &&
          (!latestClose || new Date(l.closed_at) > new Date(latestClose))
        ) {
          latestClose = l.closed_at;
        }
      }

      const combinedNetPnlPct =
        totalMargin > 0 ? (combinedNetPnl / totalMargin) * 100 : 0;

      bundles.set(groupId, {
        groupId,
        symbol: sortedLegs[0]?.symbol || "",
        status,
        structure: isSpotLeg ? "SPOT_PERP" : "PERP_PERP",
        legs: sortedLegs,
        longLeg,
        shortLeg,
        totalNotional,
        totalMargin,
        combinedGrossPnl,
        combinedNetPnl,
        combinedNetPnlPct,
        totalOpenFee,
        totalCloseFee,
        totalEstCloseFee,
        totalFundingFee,
        openedAt: earliestOpen,
        closedAt: latestClose,
        strategyName:
          sortedLegs[0]?.strategy_name || "跨交易所多空对冲 · 资金费率套利策略",
        allReplayed: sortedLegs.every((l) => l.replayed),
      });
    });
    return bundles;
  }, [positions]);

  // Compute counts for structure filter tabs (respecting exchange filter)
  const { matchingGroupsCount, matchingSinglesCount, displayEntries, flatPositions } =
    useMemo(() => {
      const seenGroups = new Set<string>();
      const allEntries: DisplayEntry[] = [];
      let groupsCnt = 0;
      let singlesCnt = 0;

      for (const p of positions) {
        if (p.hedge_group_id) {
          if (seenGroups.has(p.hedge_group_id)) continue;
          seenGroups.add(p.hedge_group_id);
          const grp = hedgeGroupMap.get(p.hedge_group_id);
          if (!grp) continue;
          const matchesEx =
            exFilter === "all" || grp.legs.some((l) => l.exchange === exFilter);
          if (!matchesEx) continue;
          groupsCnt++;
          const refDate = grp.closedAt || grp.openedAt;
          const sortTs = refDate ? new Date(refDate).getTime() : 0;
          allEntries.push({
            kind: "hedge_group",
            group: grp,
            sortTs,
            isOpen: grp.status !== "CLOSED",
          });
        } else {
          const matchesEx = exFilter === "all" || p.exchange === exFilter;
          if (!matchesEx) continue;
          singlesCnt++;
          const refDate = p.closed_at || p.opened_at;
          const sortTs = refDate ? new Date(refDate).getTime() : 0;
          allEntries.push({
            kind: "single",
            pos: p,
            sortTs,
            isOpen: p.status === "OPEN",
          });
        }
      }

      const filteredEntries = allEntries
        .filter((e) => {
          if (structureFilter === "HEDGED") return e.kind === "hedge_group";
          if (structureFilter === "SINGLE") return e.kind === "single";
          return true;
        })
        .sort((a, b) => {
          if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
          return b.sortTs - a.sortTs;
        });

      const flat = positions.filter((p) => {
        const matchesEx = exFilter === "all" || p.exchange === exFilter;
        if (!matchesEx) return false;
        if (structureFilter === "HEDGED") return Boolean(p.hedge_group_id);
        if (structureFilter === "SINGLE") return !p.hedge_group_id;
        return true;
      });

      return {
        matchingGroupsCount: groupsCnt,
        matchingSinglesCount: singlesCnt,
        displayEntries: filteredEntries,
        flatPositions: flat,
      };
    }, [positions, hedgeGroupMap, exFilter, structureFilter]);

  const visibleGroupIds = useMemo(
    () =>
      displayEntries
        .filter((e): e is Extract<DisplayEntry, { kind: "hedge_group" }> => e.kind === "hedge_group")
        .map((e) => e.group.groupId),
    [displayEntries]
  );

  const allCollapsed =
    visibleGroupIds.length > 0 &&
    visibleGroupIds.every((gid) => Boolean(collapsedGroups[gid]));

  const toggleAllGroups = () => {
    if (allCollapsed) {
      setCollapsedGroups({});
    } else {
      const next: Record<string, boolean> = {};
      for (const gid of visibleGroupIds) {
        next[gid] = true;
      }
      setCollapsedGroups(next);
    }
  };

  const toggleSingleGroup = (gid: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [gid]: !prev[gid] }));
  };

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
        body: JSON.stringify({
          reason: pos.hedge_group_id
            ? "管理后台长按触发对冲组双腿同步平仓"
            : "管理后台长按确认市价平仓",
        }),
      });
      toast.success(
        pos.hedge_group_id
          ? `对冲组 #${pos.hedge_group_id.slice(0, 6)} (${pos.symbol}) 双腿已同步市价平仓`
          : `仓位 ${pos.symbol} 已按市价平仓，将自动纳入周期性 AI 回放与经验提炼`
      );
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleCloseHedgeGroup = async (grp: HedgeGroupBundle) => {
    try {
      await apiFetch(`/hft/funding-pairs/${grp.groupId}/close`, {
        method: "POST",
        body: JSON.stringify({
          reason: "仓位监控台长按触发对冲组双腿同步平仓",
        }),
      });
      toast.success(
        `对冲组 #${grp.groupId.slice(0, 6)} (${grp.symbol}) 双腿已同步平仓结清`
      );
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleReplayPositions = async (posIds: string[], isGroup = false) => {
    toast.promise(
      apiFetch<{ overall_grade: string; lessons_extracted: number }>(
        "/ai/replays/trigger",
        {
          method: "POST",
          body: JSON.stringify({ position_ids: posIds }),
        }
      ).then((rep) => {
        loadData();
        return rep;
      }),
      {
        loading: isGroup
          ? "正在对该组跨所多空对冲双腿执行整体 AI 复盘…"
          : "正在对该笔仓位执行 AI 深度回放复盘…",
        success: (rep) =>
          `${isGroup ? "对冲组合" : "单笔仓位"} AI 回放完成！评级 ${
            rep.overall_grade
          }，新提炼 ${rep.lessons_extracted} 条经验规则`,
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

  const renderPositionRow = (
    pos: Position,
    opts?: {
      isChildLeg?: boolean;
      isLastChild?: boolean;
      parentGroup?: HedgeGroupBundle;
    }
  ) => {
    const isChild = Boolean(opts?.isChildLeg);
    const parentGroup =
      opts?.parentGroup ||
      (pos.hedge_group_id ? hedgeGroupMap.get(pos.hedge_group_id) : undefined);
    const partnerLeg = parentGroup?.legs.find((l) => l.id !== pos.id);
    const isCrossExPartnerInFilter =
      isChild && exFilter !== "all" && pos.exchange !== exFilter;

    const isOpen = pos.status === "OPEN";
    const isSpot =
      pos.market_type === "spot" ||
      pos.exchange === "upbit" ||
      (pos.exchange === "bybit" &&
        !ORDER_SYMBOLS.includes(pos.symbol.toUpperCase()));
    const grossPnl =
      pos.gross_pnl ?? (isOpen ? pos.unrealized_pnl : pos.realized_pnl);
    const netPnl =
      pos.net_pnl ?? (isOpen ? pos.unrealized_pnl : pos.realized_pnl);
    const netPnlPct =
      pos.net_pnl_pct ??
      (isOpen ? pos.unrealized_pnl_pct : pos.realized_pnl_pct);
    const openFee = pos.open_fee ?? (isOpen ? pos.fees_paid : 0);
    const closeFee = pos.close_fee ?? 0;
    const estCloseFee = pos.estimated_close_fee ?? 0;
    const fundingFee = pos.funding_fee ?? 0;
    const holdingSec = computeHoldingSec(pos, nowMs);

    return (
      <TableRow
        key={pos.id}
        className={cn(
          "text-xs",
          isChild &&
            "border-l-[3px] border-l-indigo-500/45 bg-indigo-500/[0.02] hover:bg-indigo-500/[0.05] dark:bg-indigo-500/[0.035] dark:hover:bg-indigo-500/[0.07]",
          isCrossExPartnerInFilter && "opacity-85"
        )}
      >
        <TableCell className="whitespace-nowrap font-mono text-[11px] tabular-nums">
          <div className="flex items-center gap-1.5">
            {isChild && (
              <span
                aria-hidden="true"
                className="select-none pl-1 font-mono text-xs text-indigo-500/80 dark:text-indigo-400/80"
              >
                {opts?.isLastChild ? "└─" : "├─"}
              </span>
            )}
            <button
              type="button"
              onClick={() => handleCopyId(pos.id)}
              title={`点击复制完整仓位 ID: ${pos.id}`}
              aria-label={`复制仓位 ID ${pos.id}`}
              className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-1.5 py-0.5 text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25"
            >
              <span>#{pos.id.slice(0, 8)}</span>
              {copiedId === pos.id ? (
                <Check
                  className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
              ) : (
                <Copy
                  className="h-2.5 w-2.5 shrink-0 opacity-65"
                  aria-hidden="true"
                />
              )}
            </button>
          </div>
        </TableCell>

        <TableCell>
          <div className="flex flex-wrap items-center gap-1.5">
            <ExchangeBadge exchange={pos.exchange} size="xs" />
            {isCrossExPartnerInFilter && (
              <Badge
                variant="outline"
                className="border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0 text-[10px] text-indigo-700 dark:text-indigo-300"
              >
                跨所配对腿
              </Badge>
            )}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            {pos.account_name}
          </div>
        </TableCell>

        <TableCell>
          <div className="font-mono font-semibold text-foreground">
            {pos.symbol}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <span
              className={cn(
                "inline-block rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                pos.side === "LONG"
                  ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300"
              )}
            >
              {pos.side} · {pos.leverage}x
            </span>
            {isChild ? (
              <span className="text-[10px] font-medium text-muted-foreground">
                {pos.side === "LONG"
                  ? isSpot
                    ? "现货免息多头腿"
                    : "多头对冲腿"
                  : "空头收息腿"}
              </span>
            ) : (
              pos.hedge_group_id && (
                <Badge
                  variant="outline"
                  className="border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0 font-mono text-[10px] text-indigo-700 dark:text-indigo-300"
                  title={`跨所对冲组 ${pos.hedge_group_id}`}
                >
                  对冲#{pos.hedge_group_id.slice(0, 4)}
                </Badge>
              )
            )}
          </div>
          {/* In Flat Mode, explicitly surface partner leg so single-exchange or flat view never misleads */}
          {!isChild && partnerLeg && (
            <div className="mt-1 font-mono text-[10px] text-indigo-700 dark:text-indigo-300">
              ⇄ 配对 {partnerLeg.exchange.toUpperCase()} {partnerLeg.side} #
              {partnerLeg.id.slice(0, 6)}
            </div>
          )}
        </TableCell>

        <TableCell className="font-mono tabular-nums">
          <div className="font-medium text-foreground">{pos.quantity}</div>
          <div className="text-[11px] text-muted-foreground">
            {formatUSD(pos.notional_usd)} (保证金 {formatUSD(pos.margin_used)})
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

        <TableCell className="whitespace-nowrap font-mono text-[11px] tabular-nums">
          <div className="text-muted-foreground">
            开:{" "}
            <span className="text-amber-700 dark:text-amber-300">
              -{formatFeeAmount(openFee)}
            </span>
            <span className="mx-1 text-border">·</span>
            {isOpen ? (
              <>
                平(估):{" "}
                <span className="text-muted-foreground">
                  -{formatFeeAmount(estCloseFee)}
                </span>
              </>
            ) : (
              <>
                平:{" "}
                <span className="text-amber-700 dark:text-amber-300">
                  -{formatFeeAmount(closeFee)}
                </span>
              </>
            )}
          </div>
          <div className="mt-0.5 text-muted-foreground">
            资金:{" "}
            {isSpot ? (
              <span className="font-sans text-[10px] text-muted-foreground/80">
                现货免收
              </span>
            ) : (
              <span
                className={cn(
                  "font-medium",
                  fundingFee > 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : fundingFee < 0
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-muted-foreground"
                )}
              >
                {formatSignedFunding(fundingFee)}
              </span>
            )}
          </div>
        </TableCell>

        <TableCell className="whitespace-nowrap font-mono tabular-nums">
          <div
            className={cn(
              isChild ? "font-semibold" : "font-bold",
              netPnl >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            )}
          >
            {isChild && (
              <span className="mr-1 font-sans text-[10px] font-normal text-muted-foreground">
                单腿
              </span>
            )}
            {formatUSD(netPnl, true)}{" "}
            <span
              className={cn(
                "text-[11px] font-medium",
                netPnlPct >= 0
                  ? "text-emerald-600/85 dark:text-emerald-400/85"
                  : "text-rose-600/85 dark:text-rose-400/85"
              )}
            >
              ({formatPct(netPnlPct)})
            </span>
          </div>
          <div className="mt-0.5 text-[10px] text-muted-foreground">
            价差毛利 {formatUSD(grossPnl, true)}
          </div>
          {!isChild && parentGroup && parentGroup.legs.length >= 2 && (
            <div
              className={cn(
                "mt-0.5 text-[10px] font-semibold",
                parentGroup.combinedNetPnl >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              )}
            >
              整组净盈亏: {formatUSD(parentGroup.combinedNetPnl, true)}
            </div>
          )}
        </TableCell>

        <TableCell className="whitespace-nowrap font-mono text-[11px] tabular-nums">
          <div className="text-muted-foreground">
            开:{" "}
            <span className="text-foreground">
              {formatDateTime(pos.opened_at)}
            </span>
          </div>
          <div className="mt-0.5 text-muted-foreground">
            关:{" "}
            {isOpen ? (
              <span className="font-sans text-[10px] text-sky-600 dark:text-sky-400">
                持仓中
              </span>
            ) : (
              <span className="text-foreground">
                {formatDateTime(pos.closed_at)}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[10px] text-muted-foreground">
            {isOpen ? "已持" : "持仓"}:{" "}
            <span className="font-semibold text-foreground">
              {formatDuration(holdingSec)}
            </span>
          </div>
        </TableCell>

        <TableCell>
          <div className="font-medium text-foreground">{pos.strategy_name}</div>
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
                className="border-amber-500/30 bg-amber-500/10 px-1.5 py-0 text-[10px] text-amber-700 dark:text-indigo-300"
              >
                待回放总结
              </Badge>
            )}
          </div>
          {!isOpen && pos.close_reason && (
            <div
              className="mt-1 max-w-[180px] truncate text-[10px] text-muted-foreground"
              title={pos.close_reason}
            >
              {pos.close_reason}
            </div>
          )}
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
                <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                止盈损
              </Button>
              {!isChild && (
                <HoldToConfirmButton
                  size="sm"
                  duration={950}
                  label={pos.hedge_group_id ? "长按双腿平仓" : "长按平仓"}
                  confirmedLabel="已平仓"
                  icon={<XCircle className="h-3.5 w-3.5" />}
                  onConfirm={() => handleClosePosition(pos)}
                />
              )}
            </div>
          ) : (
            !isChild && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleReplayPositions([pos.id], false)}
                className="h-8 gap-1 border-indigo-500/30 bg-indigo-500/10 px-2.5 text-xs text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300"
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                AI 回放总结
              </Button>
            )
          )}
        </TableCell>
      </TableRow>
    );
  };

  const renderHedgeGroupMasterAndChildren = (grp: HedgeGroupBundle) => {
    const isOpen = grp.status !== "CLOSED";
    const isCollapsed = Boolean(collapsedGroups[grp.groupId]);
    const longLeg = grp.longLeg;
    const shortLeg = grp.shortLeg;
    const refLeg = longLeg || shortLeg || grp.legs[0];
    const groupHoldSec = refLeg ? computeHoldingSec(refLeg, nowMs) : 0;
    const equalQty =
      longLeg &&
      shortLeg &&
      Math.abs(longLeg.quantity - shortLeg.quantity) < 1e-6;

    return (
      <React.Fragment key={`group-${grp.groupId}`}>
        {/* Master Hedge Group Summary Row */}
        <TableRow className="border-l-[3px] border-l-indigo-500 bg-indigo-500/[0.055] text-xs hover:bg-indigo-500/[0.085] dark:bg-indigo-500/[0.095] dark:hover:bg-indigo-500/[0.135]">
          {/* Col 1: Group Toggle + Copyable Group ID */}
          <TableCell className="whitespace-nowrap font-mono text-[11px] tabular-nums">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => toggleSingleGroup(grp.groupId)}
                aria-expanded={!isCollapsed}
                aria-label={isCollapsed ? "展开双腿明细" : "收起双腿明细"}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-indigo-500/30 bg-background/80 text-indigo-700 transition-colors hover:bg-indigo-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25 dark:text-indigo-300"
              >
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => handleCopyId(grp.groupId, "对冲组 ID")}
                title={`点击复制对冲组完整 ID: ${grp.groupId}`}
                className="inline-flex items-center gap-1 rounded-md border border-indigo-500/35 bg-indigo-500/10 px-1.5 py-0.5 font-semibold text-indigo-700 transition-colors hover:bg-indigo-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25 dark:text-indigo-300"
              >
                <span>组#{grp.groupId.slice(0, 6)}</span>
                {copiedId === grp.groupId ? (
                  <Check
                    className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                ) : (
                  <Copy
                    className="h-2.5 w-2.5 shrink-0 opacity-70"
                    aria-hidden="true"
                  />
                )}
              </button>
            </div>
          </TableCell>

          {/* Col 2: Paired Exchanges (Long ⇄ Short) */}
          <TableCell>
            <div className="flex flex-wrap items-center gap-1.5">
              {longLeg && (
                <span className="inline-flex items-center gap-1">
                  <ExchangeBadge exchange={longLeg.exchange} size="xs" />
                  <span className="font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                    多
                  </span>
                </span>
              )}
              <ArrowLeftRight
                className="h-3 w-3 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              {shortLeg && (
                <span className="inline-flex items-center gap-1">
                  <ExchangeBadge exchange={shortLeg.exchange} size="xs" />
                  <span className="font-mono text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                    空
                  </span>
                </span>
              )}
            </div>
            <div className="mt-1 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
              {grp.structure === "SPOT_PERP"
                ? "期现套利对冲组 (Spot + Perp)"
                : `跨所永续对冲组 (${grp.legs.length} 腿)`}
            </div>
          </TableCell>

          {/* Col 3: Symbol & 0-Delta Badge */}
          <TableCell>
            <div className="font-mono font-bold text-foreground">
              {grp.symbol}
            </div>
            <Badge
              variant="outline"
              className="mt-1 gap-1 border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0 text-[10px] text-emerald-700 dark:text-emerald-300"
            >
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              {equalQty ? "0-Delta 等量对冲" : "跨所对冲组合"}
            </Badge>
          </TableCell>

          {/* Col 4: Matched Quantity & Combined Notional / Margin */}
          <TableCell className="font-mono tabular-nums">
            <div className="font-semibold text-foreground">
              {equalQty && longLeg
                ? `双腿各 ${longLeg.quantity}`
                : `${grp.legs.length} 笔配对头寸`}
            </div>
            <div className="text-[11px] text-muted-foreground">
              总名义 {formatUSD(grp.totalNotional)} (总保证金{" "}
              {formatUSD(grp.totalMargin)})
            </div>
          </TableCell>

          {/* Col 5: Both Legs Entry -> Mark/Exit Compact Summary */}
          <TableCell className="whitespace-nowrap font-mono text-[11px] tabular-nums">
            {longLeg && (
              <div className="text-muted-foreground">
                <span className="text-emerald-700 dark:text-emerald-300">
                  多:
                </span>{" "}
                ${formatPrice(longLeg.entry_price)} → $
                {formatPrice(
                  longLeg.status === "OPEN"
                    ? longLeg.mark_price
                    : longLeg.exit_price
                )}
              </div>
            )}
            {shortLeg && (
              <div className="mt-0.5 text-muted-foreground">
                <span className="text-rose-700 dark:text-rose-300">空:</span> $
                {formatPrice(shortLeg.entry_price)} → $
                {formatPrice(
                  shortLeg.status === "OPEN"
                    ? shortLeg.mark_price
                    : shortLeg.exit_price
                )}
              </div>
            )}
          </TableCell>

          {/* Col 6: Hedge Protection Mode */}
          <TableCell className="text-[11px]">
            <div className="font-medium text-foreground">双腿联动保护</div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">
              费率收敛 / 倒挂同平
            </div>
          </TableCell>

          {/* Col 7: Neutralized Excursion */}
          <TableCell className="text-[11px]">
            <div className="font-medium text-indigo-700 dark:text-indigo-300">
              方向波动已对冲
            </div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">
              赚取跨所净资金费
            </div>
          </TableCell>

          {/* Col 8: Combined 4-Leg Fees & Combined Funding Fee */}
          <TableCell className="whitespace-nowrap font-mono text-[11px] tabular-nums">
            <div className="text-muted-foreground">
              开合:{" "}
              <span className="text-amber-700 dark:text-amber-300">
                -{formatFeeAmount(grp.totalOpenFee)}
              </span>
              <span className="mx-1 text-border">·</span>
              {isOpen ? (
                <>
                  平估:{" "}
                  <span className="text-muted-foreground">
                    -{formatFeeAmount(grp.totalEstCloseFee)}
                  </span>
                </>
              ) : (
                <>
                  平合:{" "}
                  <span className="text-amber-700 dark:text-amber-300">
                    -{formatFeeAmount(grp.totalCloseFee)}
                  </span>
                </>
              )}
            </div>
            <div className="mt-0.5 text-muted-foreground">
              净资金:{" "}
              <span
                className={cn(
                  "font-semibold",
                  grp.totalFundingFee > 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : grp.totalFundingFee < 0
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-muted-foreground"
                )}
              >
                {formatSignedFunding(grp.totalFundingFee)}
              </span>
            </div>
          </TableCell>

          {/* Col 9: Combined Pair Net PnL & ROE */}
          <TableCell className="whitespace-nowrap font-mono tabular-nums">
            <div
              className={cn(
                "text-xs font-bold",
                grp.combinedNetPnl >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              )}
            >
              <span className="mr-1 rounded bg-indigo-500/15 px-1 py-0.5 font-sans text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                整组
              </span>
              {formatUSD(grp.combinedNetPnl, true)}{" "}
              <span className="text-[11px] font-medium">
                ({formatPct(grp.combinedNetPnlPct)})
              </span>
            </div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">
              双腿价差毛利 {formatUSD(grp.combinedGrossPnl, true)}
            </div>
          </TableCell>

          {/* Col 10: Group Timestamps & Duration */}
          <TableCell className="whitespace-nowrap font-mono text-[11px] tabular-nums">
            <div className="text-muted-foreground">
              开:{" "}
              <span className="text-foreground">
                {formatDateTime(grp.openedAt)}
              </span>
            </div>
            <div className="mt-0.5 text-muted-foreground">
              关:{" "}
              {isOpen ? (
                <span className="font-sans text-[10px] text-emerald-600 dark:text-emerald-400">
                  对冲持仓中
                </span>
              ) : (
                <span className="text-foreground">
                  {formatDateTime(grp.closedAt)}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">
              {isOpen ? "已持" : "持仓"}:{" "}
              <span className="font-semibold text-foreground">
                {formatDuration(groupHoldSec)}
              </span>
            </div>
          </TableCell>

          {/* Col 11: Strategy & Group Status */}
          <TableCell>
            <div className="font-medium text-foreground">{grp.strategyName}</div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
              {isOpen ? (
                <Badge
                  variant="outline"
                  className="border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0 text-[10px] text-emerald-700 dark:text-emerald-300"
                >
                  双腿套息运行中
                </Badge>
              ) : grp.allReplayed ? (
                <Badge
                  variant="outline"
                  className="border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0 text-[10px] text-indigo-700 dark:text-indigo-300"
                >
                  已双腿复盘
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="border-border bg-muted px-1.5 py-0 text-[10px] text-muted-foreground"
                >
                  已双腿同步结清
                </Badge>
              )}
            </div>
          </TableCell>

          {/* Col 12: Synchronized Pair Action */}
          <TableCell className="text-right">
            {isOpen ? (
              <HoldToConfirmButton
                size="sm"
                duration={900}
                label="长按双腿平仓"
                confirmedLabel="双腿已平"
                icon={<XCircle className="h-3.5 w-3.5" />}
                onConfirm={() => handleCloseHedgeGroup(grp)}
              />
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  handleReplayPositions(
                    grp.legs.map((l) => l.id),
                    true
                  )
                }
                className="h-8 gap-1 border-indigo-500/30 bg-indigo-500/10 px-2.5 text-xs text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300"
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                整组 AI 复盘
              </Button>
            )}
          </TableCell>
        </TableRow>

        {/* Indented Child Leg Rows */}
        {!isCollapsed &&
          grp.legs.map((leg, idx) =>
            renderPositionRow(leg, {
              isChildLeg: true,
              isLastChild: idx === grp.legs.length - 1,
              parentGroup: grp,
            })
          )}
      </React.Fragment>
    );
  };

  const isEmpty =
    viewMode === "grouped"
      ? displayEntries.length === 0
      : flatPositions.length === 0;

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">
            实时仓位监控与交易执行台
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            支持跨所多空对冲组合聚合核算与单边策略头寸监控，完整列示开平仓手续费、永续资金费、含费净盈亏与持仓时长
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

      {/* Two-Tier Filter & Grouping Control Bar */}
      <Card className="space-y-3 p-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Tabs value={statusFilter} onValueChange={setStatusFilter}>
              <TabsList className="h-auto min-h-9 flex-wrap gap-0.5 p-1">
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

            <Tabs
              value={structureFilter}
              onValueChange={(v) =>
                setStructureFilter(v as "ALL" | "HEDGED" | "SINGLE")
              }
            >
              <TabsList className="h-auto min-h-9 flex-wrap gap-0.5 p-1">
                <TabsTrigger value="ALL" className="px-2.5 text-xs">
                  全部类型
                </TabsTrigger>
                <TabsTrigger value="HEDGED" className="gap-1 px-2.5 text-xs">
                  <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
                  仅对冲组 ({matchingGroupsCount}组)
                </TabsTrigger>
                <TabsTrigger value="SINGLE" className="px-2.5 text-xs">
                  仅单边仓 ({matchingSinglesCount}笔)
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {viewMode === "grouped" && visibleGroupIds.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={toggleAllGroups}
                className="h-8 gap-1.5 px-2.5 text-xs"
              >
                {allCollapsed ? (
                  <>
                    <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                    展开全部子腿
                  </>
                ) : (
                  <>
                    <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden="true" />
                    仅看组合汇总
                  </>
                )}
              </Button>
            )}

            <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("grouped")}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25",
                  viewMode === "grouped"
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Layers className="h-3 w-3" aria-hidden="true" />
                对冲聚合
              </button>
              <button
                type="button"
                onClick={() => setViewMode("flat")}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25",
                  viewMode === "flat"
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <List className="h-3 w-3" aria-hidden="true" />
                逐笔平铺
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-border/60 pt-2.5">
          <Tabs value={exFilter} onValueChange={setExFilter}>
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
        </div>
      </Card>

      {/* Positions Table */}
      <Card className="overflow-hidden shadow-2xs">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="whitespace-nowrap text-xs">ID</TableHead>
              <TableHead className="text-xs">交易所 / 账户</TableHead>
              <TableHead className="text-xs">标的 / 方向</TableHead>
              <TableHead className="text-xs">数量 / 名义价值</TableHead>
              <TableHead className="text-xs">开仓价 / 标记(平仓)价</TableHead>
              <TableHead className="text-xs">止损 / 止盈</TableHead>
              <TableHead className="text-xs">MFE / MAE 极值</TableHead>
              <TableHead className="text-xs">开平仓费 / 资金费</TableHead>
              <TableHead className="text-xs">净盈亏 (含费 / ROE)</TableHead>
              <TableHead className="text-xs">开/关仓与持仓时间</TableHead>
              <TableHead className="text-xs">策略 / 回放状态</TableHead>
              <TableHead className="text-right text-xs">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {viewMode === "grouped"
              ? displayEntries.map((entry) =>
                  entry.kind === "hedge_group"
                    ? renderHedgeGroupMasterAndChildren(entry.group)
                    : renderPositionRow(entry.pos)
                )
              : flatPositions.map((pos) => renderPositionRow(pos))}

            {isEmpty && (
              <TableRow>
                <TableCell
                  colSpan={12}
                  className="py-14 text-center text-xs text-muted-foreground"
                >
                  {loading
                    ? "正在加载实时仓位数据…"
                    : "暂无符合筛选条件的仓位记录"}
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
          <form onSubmit={handleSubmitOrder} className="space-y-5 text-xs">
            <div>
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

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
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

              <div>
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
                          "h-10 cursor-pointer rounded-xl border font-mono text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40",
                          orderForm.side === side
                            ? side === "LONG"
                              ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                              : "border-rose-600 bg-rose-600 text-white shadow-xs"
                            : "border-input bg-muted/25 text-muted-foreground hover:bg-accent hover:text-foreground"
                        )}
                      >
                        {side === "LONG" ? "做多 LONG" : "做空 SHORT"}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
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
              <div>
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

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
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
              <div>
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

            <DialogFooter>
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
          <form onSubmit={handleSaveProtection} className="space-y-5 text-xs">
            <div>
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
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingPos(null)}
              >
                取消
              </Button>
              <Button type="submit">保存保护参数</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
