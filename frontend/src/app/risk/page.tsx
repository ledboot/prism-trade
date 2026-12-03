"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  ShieldAlert,
  Sliders,
  PowerOff,
  RotateCcw,
  CheckCircle2,
} from "lucide-react";
import { apiFetch, formatDateTime, formatUSD } from "@/lib/api";
import { AccountRiskConfig, RiskEvent } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { HoldToConfirmButton } from "@/components/spectrumui/hold-to-confirm";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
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

export default function RiskPage() {
  const [configs, setConfigs] = useState<AccountRiskConfig[]>([]);
  const [events, setEvents] = useState<RiskEvent[]>([]);
  const [editing, setEditing] = useState<AccountRiskConfig | null>(null);
  const [allowedInput, setAllowedInput] = useState("");
  const [blockedInput, setBlockedInput] = useState("");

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
          max_consecutive_losses: Math.max(
            1,
            Math.round(Number(editing.max_consecutive_losses) || 1)
          ),
          cooldown_minutes: Math.max(
            0,
            Math.round(Number(editing.cooldown_minutes) || 0)
          ),
          allowed_symbols: allowed,
          blocked_symbols: blocked,
        }),
      });
      setEditing(null);
      toast.success("账户风控阈值与高流动性白名单已实时生效");
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleKillAccount = async (rc: AccountRiskConfig) => {
    try {
      const res = await apiFetch<{ closed_positions: number }>(
        "/risk/kill-switch",
        {
          method: "POST",
          body: JSON.stringify({
            account_id: rc.account_id,
            reason: "风控管理页长按触发单账户熔断清仓",
          }),
        }
      );
      toast.success(
        `账户「${rc.account_name}」已熔断停机，共平仓 ${res.closed_positions} 笔`
      );
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleResume = async (accountId: string) => {
    try {
      await apiFetch(`/risk/resume/${accountId}`, { method: "POST" });
      toast.success("账户已解除熔断并恢复正常交易权限");
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleResolveEvent = async (eventId: string) => {
    try {
      await apiFetch(`/risk/events/${eventId}/resolve`, { method: "POST" });
      toast.success("风控事件已确认归档");
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">
          多层级帐号风控管理与熔断中枢
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          事前挂单拦截（最大杠杆、单笔限额、高流动性主流币白名单、点差与成交额门槛）+ 事中实时盯市（最大回撤、单日亏损熔断、移动止损、连亏冷却）
        </p>
      </div>

      {/* Per-Account Risk Matrix */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {configs.map((rc) => {
          const ddRatio = Math.min(
            100,
            (rc.current_drawdown_pct / Math.max(1, rc.max_drawdown_pct)) * 100
          );
          return (
            <Card
              key={rc.account_id}
              className={cn(
                "flex flex-col justify-between shadow-2xs",
                rc.trading_halted &&
                  "border-rose-500/40 bg-rose-500/[0.03] dark:border-rose-500/40"
              )}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <ExchangeBadge
                      exchange={rc.exchange || "binance"}
                      size="xs"
                    />
                    <CardTitle className="mt-2 text-sm font-bold">
                      {rc.account_name}
                    </CardTitle>
                  </div>
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[11px]",
                      rc.trading_halted
                        ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    )}
                  >
                    {rc.trading_halted ? "熔断停机" : "风控护航中"}
                  </Badge>
                </div>

                {rc.trading_halted && rc.halt_reason && (
                  <div className="mt-2 rounded-lg border border-rose-500/25 bg-rose-500/10 p-2 text-[11px] text-rose-700 dark:text-rose-300">
                    熔断原因：{rc.halt_reason}
                  </div>
                )}
              </CardHeader>

              <CardContent className="space-y-3.5 pb-4">
                {/* Drawdown Gauge */}
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-muted-foreground">
                      当前回撤 / 熔断红线
                    </span>
                    <span className="font-mono font-medium text-foreground tabular-nums">
                      {rc.current_drawdown_pct.toFixed(2)}% /{" "}
                      {rc.max_drawdown_pct.toFixed(1)}%
                    </span>
                  </div>
                  <Progress value={Math.max(3, ddRatio)} className="h-1.5" />
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/35 p-3 text-[11px]">
                  <div>
                    <span className="text-muted-foreground">最大杠杆上限:</span>{" "}
                    <strong className="font-mono text-foreground tabular-nums">
                      {rc.max_leverage}x
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">单笔名义上限:</span>{" "}
                    <strong className="font-mono text-foreground tabular-nums">
                      {formatUSD(rc.max_position_notional)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">单日亏损熔断:</span>{" "}
                    <strong className="font-mono text-rose-600 dark:text-rose-400 tabular-nums">
                      -{rc.daily_loss_limit_pct}% /{" "}
                      {formatUSD(rc.daily_loss_limit_usd)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">默认止损/止盈:</span>{" "}
                    <strong className="font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {rc.default_stop_loss_pct}% / {rc.default_take_profit_pct}%
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">当前持仓笔数:</span>{" "}
                    <strong className="font-mono text-foreground tabular-nums">
                      {rc.current_open_positions} / {rc.max_open_positions}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">连亏冷却阈值:</span>{" "}
                    <strong className="font-mono text-foreground tabular-nums">
                      {rc.consecutive_losses}/{rc.max_consecutive_losses}次 (
                      {rc.cooldown_minutes}m)
                    </strong>
                  </div>
                </div>

                <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 px-3 py-2 text-[11px]">
                  <span className="text-muted-foreground">
                    高流动性白名单:{" "}
                  </span>
                  <span className="font-mono font-medium text-sky-700 dark:text-sky-300">
                    {(rc.allowed_symbols || []).length > 0
                      ? rc.allowed_symbols.join(", ")
                      : "全部主流标的"}
                  </span>
                </div>
              </CardContent>

              <CardFooter className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border/80 py-3.5">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 rounded-full px-3.5 text-xs"
                  onClick={() => {
                    setEditing(rc);
                    setAllowedInput((rc.allowed_symbols || []).join(", "));
                    setBlockedInput((rc.blocked_symbols || []).join(", "));
                  }}
                >
                  <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                  编辑风控参数
                </Button>

                {rc.trading_halted ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleResume(rc.account_id)}
                    className="h-8 gap-1.5 rounded-full border-emerald-500/30 bg-emerald-500/10 px-3.5 text-xs text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    解除熔断
                  </Button>
                ) : (
                  <HoldToConfirmButton
                    size="sm"
                    duration={1200}
                    label="长按熔断清仓"
                    confirmedLabel="已熔断"
                    icon={<PowerOff className="h-3.5 w-3.5" />}
                    onConfirm={() => handleKillAccount(rc)}
                  />
                )}
              </CardFooter>
            </Card>
          );
        })}
      </div>

      {/* Risk Events Audit Log */}
      <Card className="overflow-hidden shadow-2xs">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <ShieldAlert
              className="h-4 w-4 text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            风控触发与挂单拦截审计日志
          </CardTitle>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="text-xs">时间</TableHead>
              <TableHead className="text-xs">账户 / 交易所</TableHead>
              <TableHead className="text-xs">规则编码</TableHead>
              <TableHead className="text-xs">级别 / 处置动作</TableHead>
              <TableHead className="text-xs">风控详情说明</TableHead>
              <TableHead className="text-right text-xs">状态</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.map((ev) => (
              <TableRow key={ev.id} className="text-xs">
                <TableCell className="whitespace-nowrap font-mono text-muted-foreground tabular-nums">
                  {formatDateTime(ev.created_at)}
                </TableCell>
                <TableCell>
                  <ExchangeBadge
                    exchange={ev.exchange || "binance"}
                    size="xs"
                  />
                  <span className="ml-2 font-medium text-foreground">
                    {ev.account_name}
                  </span>
                </TableCell>
                <TableCell className="font-mono font-medium text-amber-700 dark:text-amber-300">
                  {ev.rule_code}
                </TableCell>
                <TableCell>
                  <Badge
                    variant="outline"
                    className={cn(
                      "font-mono text-[10px] uppercase",
                      ev.severity === "critical"
                        ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                        : ev.severity === "warning"
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        : "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                    )}
                  >
                    {ev.severity} · {ev.action_taken}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {ev.message}
                </TableCell>
                <TableCell className="text-right">
                  {ev.resolved ? (
                    <span className="text-muted-foreground">已归档</span>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleResolveEvent(ev.id)}
                      className="h-7 gap-1 px-2.5 text-[11px]"
                    >
                      <CheckCircle2
                        className="h-3 w-3 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                      确认已知晓
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {/* Edit Risk Config Dialog */}
      <Dialog
        open={Boolean(editing)}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              配置账户风控阈值 · {editing?.account_name}
            </DialogTitle>
            <DialogDescription>
              修改事前挂单拦截上限、事中熔断比例、连亏冷却阈值与高流动性主流币白名单。
            </DialogDescription>
          </DialogHeader>

          {editing && (
            <form onSubmit={handleSaveConfig} className="space-y-5 text-xs">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="rk-lev">最大杠杆上限 (x)</Label>
                  <Input
                    id="rk-lev"
                    type="number"
                    step="0.5"
                    value={editing.max_leverage}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        max_leverage: Number(e.target.value),
                      })
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-open">最大同时持仓笔数</Label>
                  <Input
                    id="rk-open"
                    type="number"
                    value={editing.max_open_positions}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        max_open_positions: Number(e.target.value),
                      })
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-pospct">单笔最大保证金占比 (%)</Label>
                  <Input
                    id="rk-pospct"
                    type="number"
                    step="1"
                    value={editing.max_position_pct}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        max_position_pct: Number(e.target.value),
                      })
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-notional">单笔名义价值上限 (USD)</Label>
                  <Input
                    id="rk-notional"
                    type="number"
                    step="500"
                    value={editing.max_position_notional}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        max_position_notional: Number(e.target.value),
                      })
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-dailypct">单日亏损熔断比例 (%)</Label>
                  <Input
                    id="rk-dailypct"
                    type="number"
                    step="0.5"
                    value={editing.daily_loss_limit_pct}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        daily_loss_limit_pct: Number(e.target.value),
                      })
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-dailyusd">单日亏损熔断金额 (USD)</Label>
                  <Input
                    id="rk-dailyusd"
                    type="number"
                    step="100"
                    value={editing.daily_loss_limit_usd}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        daily_loss_limit_usd: Number(e.target.value),
                      })
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-maxdd">最大净值回撤熔断线 (%)</Label>
                  <Input
                    id="rk-maxdd"
                    type="number"
                    step="0.5"
                    value={editing.max_drawdown_pct}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        max_drawdown_pct: Number(e.target.value),
                      })
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-trail">移动止损回撤比例 (%)</Label>
                  <Input
                    id="rk-trail"
                    type="number"
                    step="0.1"
                    value={editing.trailing_stop_pct}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        trailing_stop_pct: Number(e.target.value),
                      })
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-sl">默认强制止损 (%)</Label>
                  <Input
                    id="rk-sl"
                    type="number"
                    step="0.1"
                    value={editing.default_stop_loss_pct}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        default_stop_loss_pct: Number(e.target.value),
                      })
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-tp">默认目标止盈 (%)</Label>
                  <Input
                    id="rk-tp"
                    type="number"
                    step="0.1"
                    value={editing.default_take_profit_pct}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        default_take_profit_pct: Number(e.target.value),
                      })
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-consec-loss">连亏冷却阈值 (次)</Label>
                  <Input
                    id="rk-consec-loss"
                    type="number"
                    min={1}
                    step="1"
                    value={editing.max_consecutive_losses}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        max_consecutive_losses: Number(e.target.value),
                      })
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rk-cooldown-min">连亏冷却时间 (分钟)</Label>
                  <Input
                    id="rk-cooldown-min"
                    type="number"
                    min={0}
                    step="1"
                    value={editing.cooldown_minutes}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        cooldown_minutes: Number(e.target.value),
                      })
                    }
                    className="font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="rk-allowed"
                  className="text-sky-600 dark:text-sky-400"
                >
                  高流动性允许交易白名单（逗号分隔，仅允许白名单内币种开仓）
                </Label>
                <Input
                  id="rk-allowed"
                  value={allowedInput}
                  onChange={(e) => setAllowedInput(e.target.value)}
                  placeholder="BTC/USDT, ETH/USDT, SOL/USDT, BNB/USDT"
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rk-blocked">
                  禁止交易黑名单标的（逗号分隔，如 PEPE/USDT, SHIB/USDT）
                </Label>
                <Input
                  id="rk-blocked"
                  value={blockedInput}
                  onChange={(e) => setBlockedInput(e.target.value)}
                  className="font-mono"
                />
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditing(null)}
                >
                  取消
                </Button>
                <Button type="submit">保存风控规则</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
