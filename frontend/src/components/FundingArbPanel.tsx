"use client";

import React, { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeftRight,
  CheckCircle2,
  Coins,
  Layers,
  Save,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Zap,
} from "lucide-react";
import {
  apiFetch,
  formatDateTime,
  formatDuration,
  formatPct,
  formatPrice,
  formatUSD,
} from "@/lib/api";
import {
  FundingArbOpportunity,
  FundingHedgePair,
  HFTConfig,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { AnimatedSwitch } from "@/components/spectrumui/animated-switch";
import { HoldToConfirmButton } from "@/components/spectrumui/hold-to-confirm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function formatSmallUSD(val: number, withSign = false): string {
  const num = val || 0;
  const abs = Math.abs(num);
  if (abs === 0) return "$0.00";
  const sign = num > 0 ? (withSign ? "+" : "") : "-";
  if (abs < 0.01) return `${sign}$${abs.toFixed(4)}`;
  return `${sign}$${abs.toFixed(2)}`;
}

interface FieldInputProps {
  label: string;
  unit: string;
  value: number;
  step?: string;
  onChange: (val: number) => void;
}

function FieldInput({
  label,
  unit,
  value,
  step = "0.1",
  onChange,
}: FieldInputProps) {
  const inputId = useId();
  return (
    <div className="min-w-0">
      <Label
        htmlFor={inputId}
        className="mb-1.5 block text-[11px] font-medium text-muted-foreground"
      >
        {label}
      </Label>
      <div className="relative flex items-center">
        <Input
          id={inputId}
          type="number"
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-9 bg-background pr-12 font-mono text-xs font-medium tabular-nums"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 select-none font-mono text-[10px] font-medium text-muted-foreground"
        >
          {unit}
        </span>
      </div>
    </div>
  );
}

interface FundingArbPanelProps {
  opportunities: FundingArbOpportunity[];
  hedgePairs: FundingHedgePair[];
  cfgForm: HFTConfig | null;
  setCfgForm: React.Dispatch<React.SetStateAction<HFTConfig | null>>;
  savingCfg: boolean;
  scanning: boolean;
  onSaveConfig: (overrideCfg?: HFTConfig) => Promise<void>;
  onScanAndExecute: () => Promise<void>;
  onRefresh: () => Promise<void>;
}

export function FundingArbPanel({
  opportunities,
  hedgePairs,
  cfgForm,
  setCfgForm,
  savingCfg,
  scanning,
  onSaveConfig,
  onScanAndExecute,
  onRefresh,
}: FundingArbPanelProps) {
  const [pairFilter, setPairFilter] = useState<"OPEN" | "ALL">("OPEN");
  const [executingSymbol, setExecutingSymbol] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(0);

  useEffect(() => {
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const openPairs = hedgePairs.filter((p) => p.status !== "CLOSED");
  const visiblePairs = pairFilter === "OPEN" ? openPairs : hedgePairs;

  const totalCombinedFunding = hedgePairs.reduce(
    (sum, p) => sum + (p.combined_funding_fee || 0),
    0
  );
  const openCombinedNetPnl = openPairs.reduce(
    (sum, p) => sum + (p.combined_net_pnl || 0),
    0
  );

  const handleOpenPairForSymbol = async (symbol: string) => {
    setExecutingSymbol(symbol);
    try {
      await apiFetch("/hft/funding-arb/execute", {
        method: "POST",
        body: JSON.stringify({ symbol }),
      });
      toast.success(
        `已成功跨所同步建仓 ${symbol} 等量多空对冲套利组（0-Delta 中性对冲）`
      );
      await onRefresh();
    } catch (e) {
      toast.error(`双腿建仓未执行: ${(e as Error).message}`);
    } finally {
      setExecutingSymbol(null);
    }
  };

  const handleCloseHedgePair = async (pair: FundingHedgePair) => {
    try {
      await apiFetch(`/hft/funding-pairs/${pair.hedge_group_id}/close`, {
        method: "POST",
        body: JSON.stringify({
          reason: "交易台手动触发跨所双腿同步平仓",
        }),
      });
      toast.success(
        `已同步平仓 ${pair.symbol} 双腿对冲组（${pair.long_leg.exchange.toUpperCase()} 多 + ${pair.short_leg.exchange.toUpperCase()} 空）`
      );
      await onRefresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Control & Parameter Configuration Card */}
      {cfgForm && (
        <Card className="p-5 shadow-2xs">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                <Coins
                  className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span>跨交易所多空对冲 · 资金费率套利引擎 (0-Delta Carry)</span>
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
                >
                  等数量双腿原子对冲
                </Badge>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                实时比对 6 大交易所永续合约资金费率与现货零费率腿：在高正费率所做空收息（SHORT）+ 在低/负费率所或现货做多对冲（LONG），双腿数量严格相等（0-Delta），当费率差收敛、倒挂或净收益达标时双腿同步平仓。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
              <div className="flex h-9 items-center gap-2.5 rounded-lg border border-border bg-muted/40 px-3 text-xs">
                <AnimatedSwitch
                  size="sm"
                  checked={cfgForm.auto_execute_funding_arb}
                  onCheckedChange={(checked) => {
                    const next = {
                      ...cfgForm,
                      auto_execute_funding_arb: checked,
                    };
                    setCfgForm(next);
                    onSaveConfig(next);
                  }}
                  label="开启跨所资金费率套利自动执行"
                />
                <span className="font-medium text-foreground">自动套息</span>
              </div>

              <Button
                size="sm"
                variant="outline"
                disabled={savingCfg}
                onClick={() => onSaveConfig()}
                className="h-9 gap-1.5 px-3 text-xs"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                保存参数
              </Button>

              <Button
                size="sm"
                disabled={scanning}
                onClick={onScanAndExecute}
                className="h-9 gap-1.5 px-3.5 text-xs"
              >
                <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                {scanning ? "双腿扫描中…" : "扫描并执行双腿套利"}
              </Button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3.5 rounded-xl border border-border/80 bg-muted/30 p-3.5 md:grid-cols-5">
            <FieldInput
              label="开仓最小 8h 净费率差"
              unit="bps"
              step="0.1"
              value={cfgForm.funding_arb_min_spread_bps ?? 1.2}
              onChange={(v) =>
                setCfgForm({ ...cfgForm, funding_arb_min_spread_bps: v })
              }
            />
            <FieldInput
              label="收敛平仓 8h 费率差"
              unit="bps"
              step="0.05"
              value={cfgForm.funding_arb_exit_spread_bps ?? 0.15}
              onChange={(v) =>
                setCfgForm({ ...cfgForm, funding_arb_exit_spread_bps: v })
              }
            />
            <FieldInput
              label="组合含费净止盈 ROE"
              unit="%"
              step="0.1"
              value={cfgForm.funding_arb_target_pnl_pct ?? 0.55}
              onChange={(v) =>
                setCfgForm({ ...cfgForm, funding_arb_target_pnl_pct: v })
              }
            />
            <FieldInput
              label="单腿名义价值上限"
              unit="USD"
              step="100"
              value={cfgForm.max_notional_per_trade_usd}
              onChange={(v) =>
                setCfgForm({ ...cfgForm, max_notional_per_trade_usd: v })
              }
            />
            <FieldInput
              label="单腿 HFT 超时平仓"
              unit="min"
              step="5"
              value={cfgForm.hft_max_hold_minutes ?? 45}
              onChange={(v) =>
                setCfgForm({ ...cfgForm, hft_max_hold_minutes: v })
              }
            />
          </div>
        </Card>
      )}

      {/* 2. Active & Historical Two-Leg Hedge Pairs */}
      <Card className="p-5 shadow-2xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                跨所多空对冲持仓组（双腿实时净值、四腿手续费与累计资金费）
              </h2>
              <Badge
                variant="outline"
                className="font-mono text-[11px] tabular-nums"
              >
                运行中 {openPairs.length} 组
              </Badge>
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              任一腿触发平仓将自动同步平掉配对腿，杜绝单边裸露风险
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-3 rounded-lg border border-border/70 bg-muted/35 px-3 py-1.5 font-mono text-[11px] tabular-nums">
              <span className="text-muted-foreground">
                累计净收息:{" "}
                <strong
                  className={cn(
                    totalCombinedFunding >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {formatSmallUSD(totalCombinedFunding, true)}
                </strong>
              </span>
              <span className="text-border">|</span>
              <span className="text-muted-foreground">
                在途净盈亏:{" "}
                <strong
                  className={cn(
                    openCombinedNetPnl >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {formatUSD(openCombinedNetPnl, true)}
                </strong>
              </span>
            </div>

            <Tabs
              value={pairFilter}
              onValueChange={(v) => setPairFilter(v as "OPEN" | "ALL")}
            >
              <TabsList className="h-8 p-0.5">
                <TabsTrigger value="OPEN" className="h-7 px-2.5 text-[11px]">
                  运行中 ({openPairs.length})
                </TabsTrigger>
                <TabsTrigger value="ALL" className="h-7 px-2.5 text-[11px]">
                  全部记录 ({hedgePairs.length})
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </div>

        {visiblePairs.length === 0 ? (
          <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-8 text-center">
            <Layers
              className="h-7 w-7 text-muted-foreground/60"
              aria-hidden="true"
            />
            <p className="mt-2 text-xs font-medium text-foreground">
              当前暂无运行中的跨所多空对冲持仓组
            </p>
            <p className="mt-1 max-w-md text-[11px] text-muted-foreground">
              可在下方“全交易所实时资金费率套利矩阵”中点击任意正费率差交易对的「双腿对冲开仓」，或点击上方「扫描并执行双腿套利」自动建仓。
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3.5">
            {visiblePairs.map((pair) => {
              const isOpen = pair.status !== "CLOSED";
              const openedMs = pair.opened_at
                ? new Date(pair.opened_at).getTime()
                : NaN;
              const closedMs = pair.closed_at
                ? new Date(pair.closed_at).getTime()
                : NaN;
              const liveHoldSec = !isOpen
                ? Number.isFinite(openedMs) && Number.isFinite(closedMs)
                  ? Math.max(0, Math.floor((closedMs - openedMs) / 1000))
                  : pair.holding_seconds
                : nowMs > 0 && Number.isFinite(openedMs)
                ? Math.max(0, Math.floor((nowMs - openedMs) / 1000))
                : pair.holding_seconds;

              const longLeg = pair.long_leg;
              const shortLeg = pair.short_leg;

              return (
                <div
                  key={pair.hedge_group_id}
                  className="rounded-xl border border-border bg-muted/20 p-4 transition-colors hover:border-border/90"
                >
                  {/* Pair Header */}
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-foreground">
                        {pair.symbol}
                      </span>
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px]",
                          pair.structure === "SPOT_PERP"
                            ? "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                            : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        )}
                      >
                        {pair.structure === "SPOT_PERP"
                          ? "期现套利 (Spot+Perp)"
                          : "跨所永续多空 (Perp+Perp)"}
                      </Badge>
                      <Badge
                        variant="secondary"
                        className="gap-1 font-mono text-[10px] tabular-nums"
                      >
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        对冲组 #{pair.hedge_group_id.slice(0, 6)}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={cn(
                          "font-mono text-[10px] tabular-nums",
                          pair.current_spread_8h_bps > 0
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                        )}
                      >
                        当前 8h 净差{" "}
                        {pair.current_spread_8h_bps >= 0 ? "+" : ""}
                        {pair.current_spread_8h_bps.toFixed(2)} bp · 年化{" "}
                        {pair.current_apy >= 0 ? "+" : ""}
                        {pair.current_apy.toFixed(1)}%
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {isOpen ? "已持仓" : "总持仓"}{" "}
                        <strong className="text-foreground">
                          {formatDuration(liveHoldSec)}
                        </strong>
                        {!isOpen && pair.closed_at && (
                          <> · 平于 {formatDateTime(pair.closed_at)}</>
                        )}
                      </span>
                      {isOpen ? (
                        <HoldToConfirmButton
                          size="sm"
                          duration={850}
                          label="长按双腿同步平仓"
                          confirmedLabel="双腿已平"
                          onConfirm={() => handleCloseHedgePair(pair)}
                        />
                      ) : (
                        <Badge
                          variant="outline"
                          className="border-border bg-muted text-[10px] text-muted-foreground"
                        >
                          已双腿同步结清
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Two-Leg Side-by-Side Comparison */}
                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                    {/* Leg A: LONG Hedger */}
                    <div className="rounded-xl border border-emerald-500/20 bg-background/80 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {longLeg.id && (
                            <span
                              className="rounded border border-border/70 bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums"
                              title={`仓位 ID: ${longLeg.id}`}
                            >
                              #{longLeg.id.slice(0, 8)}
                            </span>
                          )}
                          <ExchangeBadge
                            exchange={longLeg.exchange}
                            size="xs"
                          />
                          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <TrendingUp
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                            LONG 对冲腿 · {longLeg.leverage}x
                          </span>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          费率:{" "}
                          <strong
                            className={cn(
                              pair.current_long_rate_bps <= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-amber-600 dark:text-amber-400"
                            )}
                          >
                            {pair.structure === "SPOT_PERP"
                              ? "0.00 bp (现货免息)"
                              : `${pair.current_long_rate_bps >= 0 ? "+" : ""}${pair.current_long_rate_bps.toFixed(2)} bp/8h`}
                          </strong>
                        </span>
                      </div>

                      <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                        <div>
                          <div className="font-sans text-[10px] text-muted-foreground">
                            数量 / 名义
                          </div>
                          <div className="font-medium text-foreground">
                            {longLeg.quantity} ({formatUSD(longLeg.notional_usd)})
                          </div>
                        </div>
                        <div>
                          <div className="font-sans text-[10px] text-muted-foreground">
                            开仓 / {isOpen ? "标记价" : "平仓价"}
                          </div>
                          <div className="font-medium text-foreground">
                            ${formatPrice(longLeg.entry_price)} → $
                            {formatPrice(
                              isOpen ? longLeg.mark_price : longLeg.exit_price
                            )}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-sans text-[10px] text-muted-foreground">
                            单腿含费净值 / 资金费
                          </div>
                          <div
                            className={cn(
                              "font-semibold",
                              longLeg.net_pnl >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            )}
                          >
                            {formatUSD(longLeg.net_pnl, true)} (
                            {formatSmallUSD(longLeg.funding_fee, true)})
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Leg B: SHORT Receiver */}
                    <div className="rounded-xl border border-rose-500/20 bg-background/80 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {shortLeg.id && (
                            <span
                              className="rounded border border-border/70 bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums"
                              title={`仓位 ID: ${shortLeg.id}`}
                            >
                              #{shortLeg.id.slice(0, 8)}
                            </span>
                          )}
                          <ExchangeBadge
                            exchange={shortLeg.exchange}
                            size="xs"
                          />
                          <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                            <TrendingDown
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                            SHORT 收息腿 · {shortLeg.leverage}x
                          </span>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          费率:{" "}
                          <strong
                            className={cn(
                              pair.current_short_rate_bps > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            )}
                          >
                            {pair.current_short_rate_bps >= 0 ? "+" : ""}
                            {pair.current_short_rate_bps.toFixed(2)} bp/8h
                          </strong>
                        </span>
                      </div>

                      <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                        <div>
                          <div className="font-sans text-[10px] text-muted-foreground">
                            数量 / 名义
                          </div>
                          <div className="font-medium text-foreground">
                            {shortLeg.quantity} (
                            {formatUSD(shortLeg.notional_usd)})
                          </div>
                        </div>
                        <div>
                          <div className="font-sans text-[10px] text-muted-foreground">
                            开仓 / {isOpen ? "标记价" : "平仓价"}
                          </div>
                          <div className="font-medium text-foreground">
                            ${formatPrice(shortLeg.entry_price)} → $
                            {formatPrice(
                              isOpen ? shortLeg.mark_price : shortLeg.exit_price
                            )}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-sans text-[10px] text-muted-foreground">
                            单腿含费净值 / 资金费
                          </div>
                          <div
                            className={cn(
                              "font-semibold",
                              shortLeg.net_pnl >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            )}
                          >
                            {formatUSD(shortLeg.net_pnl, true)} (
                            {formatSmallUSD(shortLeg.funding_fee, true)})
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Combined Hedge Group Economics Footer */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5 font-mono text-[11px] tabular-nums">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
                      <span>
                        双腿总名义:{" "}
                        <strong className="text-foreground">
                          {formatUSD(pair.total_notional_usd)}
                        </strong>
                      </span>
                      <span>
                        总保证金:{" "}
                        <strong className="text-foreground">
                          {formatUSD(pair.total_margin_usd)}
                        </strong>
                      </span>
                      <span>
                        对冲价差毛利:{" "}
                        <strong className="text-foreground">
                          {formatUSD(pair.combined_gross_pnl, true)}
                        </strong>
                      </span>
                      <span>
                        四腿手续费:{" "}
                        <strong className="text-amber-700 dark:text-amber-300">
                          -{formatSmallUSD(Math.abs(pair.combined_trading_fees))}
                        </strong>
                      </span>
                      <span>
                        累计净资金费:{" "}
                        <strong
                          className={cn(
                            pair.combined_funding_fee >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          )}
                        >
                          {formatSmallUSD(pair.combined_funding_fee, true)}
                        </strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="font-sans text-muted-foreground">
                        组合含费净盈亏:
                      </span>
                      <span
                        className={cn(
                          "text-xs font-bold",
                          pair.combined_net_pnl >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        )}
                      >
                        {formatUSD(pair.combined_net_pnl, true)} (
                        {formatPct(pair.combined_net_pnl_pct)})
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* 3. Live 6-CEX Funding Rate Arbitrage Matrix */}
      <Card className="overflow-hidden shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              全交易所实时资金费率套利矩阵（最优多空配对 &amp; 年化 APY 排行）
            </h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              自动筛选每个标的最优「做多低/负费率所（或免息现货）+ 做空高正费率永续所」组合，支持一键双腿同步建仓
            </p>
          </div>
          <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
            共 {opportunities.length} 个跨所配对标的
          </Badge>
        </div>

        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="h-10 px-4 text-[11px]">标的 / 结构</TableHead>
              <TableHead className="h-10 px-4 text-[11px]">
                最优做多腿 (LONG 对冲)
              </TableHead>
              <TableHead className="h-10 px-4 text-[11px]">
                最优做空腿 (SHORT 收息)
              </TableHead>
              <TableHead className="h-10 px-4 text-right text-[11px]">
                8h 净费率差
              </TableHead>
              <TableHead className="h-10 px-4 text-right text-[11px]">
                折合年化 APY
              </TableHead>
              <TableHead className="h-10 px-4 text-right text-[11px]">
                预计回本时长
              </TableHead>
              <TableHead className="h-10 px-4 text-[11px]">
                各交易所 8h 实时费率 (bps)
              </TableHead>
              <TableHead className="h-10 px-4 text-right text-[11px]">
                操作
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {opportunities.map((opp) => {
              const isAlreadyHedged = Boolean(opp.active_hedge_group);
              const isExec = executingSymbol === opp.symbol;

              return (
                <TableRow key={opp.symbol} className="text-xs">
                  <TableCell className="px-4 py-3">
                    <div className="font-mono font-bold text-foreground">
                      {opp.symbol}
                    </div>
                    <Badge
                      variant="outline"
                      className={cn(
                        "mt-1 px-1.5 py-0 text-[10px]",
                        opp.structure === "SPOT_PERP"
                          ? "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                          : "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                      )}
                    >
                      {opp.structure === "SPOT_PERP" ? "期现对冲" : "永续对冲"}
                    </Badge>
                  </TableCell>

                  <TableCell className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <ExchangeBadge exchange={opp.long_exchange} size="xs" />
                      <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                        LONG
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                      {opp.long_market_type === "spot"
                        ? "0.00 bp (现货)"
                        : `${opp.long_rate_bps >= 0 ? "+" : ""}${opp.long_rate_bps.toFixed(2)} bp`}{" "}
                      · ${formatPrice(opp.long_price)}
                    </div>
                  </TableCell>

                  <TableCell className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <ExchangeBadge exchange={opp.short_exchange} size="xs" />
                      <span className="font-mono text-[10px] text-rose-700 dark:text-rose-300">
                        SHORT
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                      {opp.short_rate_bps >= 0 ? "+" : ""}
                      {opp.short_rate_bps.toFixed(2)} bp · $
                      {formatPrice(opp.short_price)}
                    </div>
                  </TableCell>

                  <TableCell className="px-4 py-3 text-right font-mono tabular-nums">
                    <span
                      className={cn(
                        "font-bold",
                        opp.rate_spread_8h_bps >=
                          (cfgForm?.funding_arb_min_spread_bps ?? 0.75)
                          ? "text-emerald-600 dark:text-emerald-400"
                          : opp.rate_spread_8h_bps > 0
                          ? "text-foreground"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {opp.rate_spread_8h_bps >= 0 ? "+" : ""}
                      {opp.rate_spread_8h_bps.toFixed(2)} bp
                    </span>
                  </TableCell>

                  <TableCell className="px-4 py-3 text-right font-mono tabular-nums">
                    <Badge
                      variant="outline"
                      className={cn(
                        "font-mono text-[11px] font-bold tabular-nums",
                        opp.actionable
                          ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "border-border bg-muted/50 text-foreground"
                      )}
                    >
                      {opp.annualized_apy >= 0 ? "+" : ""}
                      {opp.annualized_apy.toFixed(2)}%
                    </Badge>
                  </TableCell>

                  <TableCell className="px-4 py-3 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                    {opp.break_even_hours >= 900
                      ? "—"
                      : `${opp.break_even_hours.toFixed(1)} h`}
                  </TableCell>

                  <TableCell className="px-4 py-3">
                    <div className="flex max-w-[290px] flex-wrap gap-1">
                      {(opp.venue_rates || []).map((vr) => (
                        <span
                          key={vr.exchange}
                          className={cn(
                            "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] tabular-nums",
                            vr.exchange === opp.short_exchange
                              ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                              : vr.exchange === opp.long_exchange
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : "border-border/70 bg-muted/40 text-muted-foreground"
                          )}
                        >
                          <span className="uppercase">{vr.exchange}</span>
                          <span>
                            {vr.market_type === "spot"
                              ? "0(现)"
                              : `${vr.funding_rate_bps >= 0 ? "+" : ""}${vr.funding_rate_bps.toFixed(2)}`}
                          </span>
                        </span>
                      ))}
                    </div>
                  </TableCell>

                  <TableCell className="px-4 py-3 text-right">
                    {isAlreadyHedged ? (
                      <Badge
                        variant="outline"
                        className="gap-1 border-emerald-500/35 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
                      >
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        对冲持仓中
                      </Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant={opp.actionable ? "default" : "outline"}
                        disabled={isExec || opp.rate_spread_8h_bps <= 0}
                        onClick={() => handleOpenPairForSymbol(opp.symbol)}
                        className="h-8 gap-1 px-2.5 text-xs"
                      >
                        <ArrowLeftRight
                          className="h-3 w-3 shrink-0"
                          aria-hidden="true"
                        />
                        {isExec ? "建仓中…" : "双腿对冲开仓"}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
