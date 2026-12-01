"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Plus,
  Pause,
  Play,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import {
  apiFetch,
  EXCHANGES,
  formatDateTime,
  formatUSD,
} from "@/lib/api";
import { ExchangeId, TradingAccount, User } from "@/lib/types";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

export default function AccountsPage() {
  const [tab, setTab] = useState<"trading" | "operators">("trading");
  const [accounts, setAccounts] = useState<TradingAccount[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [showAccModal, setShowAccModal] = useState(false);
  const [showUserModal, setShowUserModal] = useState(false);

  const [accForm, setAccForm] = useState({
    name: "",
    exchange: "binance" as ExchangeId,
    market_type: "futures",
    mode: "paper",
    initial_capital: 25000,
    notes: "",
  });

  const [userForm, setUserForm] = useState({
    username: "",
    email: "",
    password: "",
    role: "operator",
  });

  const loadAll = useCallback(async () => {
    try {
      const [a, u] = await Promise.all([
        apiFetch<TradingAccount[]>("/accounts"),
        apiFetch<User[]>("/users"),
      ]);
      setAccounts(a);
      setUsers(u);
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/accounts", {
        method: "POST",
        body: JSON.stringify({
          ...accForm,
          initial_capital: Number(accForm.initial_capital),
        }),
      });
      setShowAccModal(false);
      setAccForm({
        name: "",
        exchange: "binance",
        market_type: "futures",
        mode: "paper",
        initial_capital: 25000,
        notes: "",
      });
      toast.success("新交易席位账户已创建并注入默认高流动性风控规则");
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const toggleAccountStatus = async (acc: TradingAccount) => {
    const nextStatus = acc.status === "active" ? "paused" : "active";
    try {
      await apiFetch(`/accounts/${acc.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: acc.name,
          mode: acc.mode,
          status: nextStatus,
          notes: acc.notes,
        }),
      });
      toast.success(
        nextStatus === "active"
          ? `账户「${acc.name}」已恢复交易`
          : `账户「${acc.name}」已暂停交易`
      );
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const switchAccountMode = async (acc: TradingAccount, mode: string) => {
    try {
      await apiFetch(`/accounts/${acc.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: acc.name,
          mode,
          status: acc.status,
          notes: acc.notes,
        }),
      });
      toast.success(`账户「${acc.name}」执行环境已切换为 ${mode.toUpperCase()}`);
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const deleteAccount = async (acc: TradingAccount) => {
    try {
      await apiFetch(`/accounts/${acc.id}`, { method: "DELETE" });
      toast.success(`账户「${acc.name}」已删除`);
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/users", {
        method: "POST",
        body: JSON.stringify(userForm),
      });
      setShowUserModal(false);
      setUserForm({ username: "", email: "", password: "", role: "operator" });
      toast.success("后台操作员帐号创建成功");
      loadAll();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">
            交易席位帐号与系统操作员管理
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            统一管理 Binance、OKX、Upbit、Gate.io、Bybit、Bitget 资金子账户（模拟盘 / 测试网 / 实盘）与后台管理员权限
          </p>
        </div>

        <div>
          {tab === "trading" ? (
            <Button
              size="sm"
              onClick={() => setShowAccModal(true)}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              新增交易所账户
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => setShowUserModal(true)}
              className="gap-1.5"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              新增系统操作员
            </Button>
          )}
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as "trading" | "operators")}
        className="space-y-5"
      >
        <TabsList>
          <TabsTrigger value="trading" className="gap-1.5 text-xs">
            <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
            交易所资金账户 ({accounts.length})
          </TabsTrigger>
          <TabsTrigger value="operators" className="gap-1.5 text-xs">
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            管理后台帐号 ({users.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="trading" className="mt-0">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {accounts.map((acc) => (
              <Card
                key={acc.id}
                className="flex flex-col justify-between shadow-2xs"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <ExchangeBadge exchange={acc.exchange} />
                        <Badge
                          variant="secondary"
                          className="font-mono text-[10px] uppercase"
                        >
                          {acc.market_type}
                        </Badge>
                      </div>
                      <CardTitle className="mt-2.5 text-base font-bold">
                        {acc.name}
                      </CardTitle>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[11px]",
                        acc.status === "active"
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : acc.status === "halted"
                          ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                          : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                      )}
                    >
                      {acc.status === "active"
                        ? "运行中"
                        : acc.status === "halted"
                        ? "已熔断"
                        : "已暂停"}
                    </Badge>
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 pb-4">
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/35 p-3 text-xs">
                    <div>
                      <div className="text-muted-foreground">当前总净值</div>
                      <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-foreground">
                        {formatUSD(acc.equity_usd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">可用保证金</div>
                      <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-sky-600 dark:text-sky-400">
                        {formatUSD(acc.available_margin)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">
                        累计已实现盈亏
                      </div>
                      <div
                        className={cn(
                          "mt-0.5 font-mono font-semibold tabular-nums",
                          acc.realized_pnl >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        )}
                      >
                        {formatUSD(acc.realized_pnl, true)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">
                        持仓 / API Key
                      </div>
                      <div className="mt-0.5 font-mono tabular-nums text-foreground">
                        {acc.open_positions} 笔 / {acc.api_key_count} 把
                      </div>
                    </div>
                  </div>

                  {acc.notes && (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {acc.notes}
                    </p>
                  )}
                </CardContent>

                <CardFooter className="flex items-center justify-between gap-2 border-t border-border pt-3.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">环境:</span>
                    <Select
                      value={acc.mode}
                      onValueChange={(val) => switchAccountMode(acc, val)}
                    >
                      <SelectTrigger
                        aria-label="切换账户执行环境"
                        className="h-8 w-[132px] text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="paper" className="text-xs">
                          Paper 模拟盘
                        </SelectItem>
                        <SelectItem value="testnet" className="text-xs">
                          Testnet 测试网
                        </SelectItem>
                        <SelectItem value="live" className="text-xs">
                          Live 实盘
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => toggleAccountStatus(acc)}
                      aria-label={
                        acc.status === "active" ? "暂停交易" : "恢复交易"
                      }
                    >
                      {acc.status === "active" ? (
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </Button>
                    <HoldToConfirmButton
                      size="sm"
                      duration={1000}
                      label="长按删除"
                      confirmedLabel="已删除"
                      onConfirm={() => deleteAccount(acc)}
                    />
                  </div>
                </CardFooter>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="operators" className="mt-0">
          <Card className="overflow-hidden shadow-2xs">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="text-xs">用户名</TableHead>
                  <TableHead className="text-xs">邮箱</TableHead>
                  <TableHead className="text-xs">角色权限</TableHead>
                  <TableHead className="text-xs">状态</TableHead>
                  <TableHead className="text-xs">最近登录时间</TableHead>
                  <TableHead className="text-xs">创建时间</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((u) => (
                  <TableRow key={u.id} className="text-xs">
                    <TableCell className="font-semibold text-foreground">
                      {u.username}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {u.email}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="secondary"
                        className="font-mono text-[11px]"
                      >
                        {u.role}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <span className="font-medium text-emerald-600 dark:text-emerald-400">
                        {u.status}
                      </span>
                    </TableCell>
                    <TableCell className="font-mono text-muted-foreground tabular-nums">
                      {formatDateTime(u.last_login_at)}
                    </TableCell>
                    <TableCell className="font-mono text-muted-foreground tabular-nums">
                      {formatDateTime(u.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Create Trading Account Dialog */}
      <Dialog open={showAccModal} onOpenChange={setShowAccModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>新增中心化交易所账户</DialogTitle>
            <DialogDescription>
              创建资金隔离席位并自动初始化高流动性币种风控参数。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateAccount} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="acc-name">账户名称</Label>
              <Input
                id="acc-name"
                value={accForm.name}
                onChange={(e) =>
                  setAccForm({ ...accForm, name: e.target.value })
                }
                placeholder="例如：Binance 趋势二号子账户…"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="acc-exchange">选择交易所</Label>
                <Select
                  value={accForm.exchange}
                  onValueChange={(v) =>
                    setAccForm({
                      ...accForm,
                      exchange: v as ExchangeId,
                      market_type: v === "upbit" ? "spot" : "futures",
                    })
                  }
                >
                  <SelectTrigger id="acc-exchange" className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXCHANGES.map((ex) => (
                      <SelectItem key={ex.id} value={ex.id} className="text-xs">
                        {ex.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="acc-market">账户市场类型</Label>
                <Select
                  value={accForm.market_type}
                  onValueChange={(v) =>
                    setAccForm({ ...accForm, market_type: v })
                  }
                >
                  <SelectTrigger id="acc-market" className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="futures" className="text-xs">
                      永续合约 (Futures)
                    </SelectItem>
                    <SelectItem value="unified" className="text-xs">
                      统一保证金 (Unified)
                    </SelectItem>
                    <SelectItem value="spot" className="text-xs">
                      现货 (Spot)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="acc-mode">执行模式</Label>
                <Select
                  value={accForm.mode}
                  onValueChange={(v) => setAccForm({ ...accForm, mode: v })}
                >
                  <SelectTrigger id="acc-mode" className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="paper" className="text-xs">
                      Paper 模拟盘
                    </SelectItem>
                    <SelectItem value="testnet" className="text-xs">
                      Testnet 测试网
                    </SelectItem>
                    <SelectItem value="live" className="text-xs">
                      Live 实盘
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="acc-capital">初始资金规模 (USD)</Label>
                <Input
                  id="acc-capital"
                  type="number"
                  value={accForm.initial_capital}
                  onChange={(e) =>
                    setAccForm({
                      ...accForm,
                      initial_capital: Number(e.target.value),
                    })
                  }
                  className="font-mono tabular-nums"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="acc-notes">备注说明</Label>
              <Input
                id="acc-notes"
                value={accForm.notes}
                onChange={(e) =>
                  setAccForm({ ...accForm, notes: e.target.value })
                }
                placeholder="选填策略用途说明…"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowAccModal(false)}
              >
                取消
              </Button>
              <Button type="submit">创建账户</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Operator User Dialog */}
      <Dialog open={showUserModal} onOpenChange={setShowUserModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>新增后台管理帐号</DialogTitle>
            <DialogDescription>
              为团队成员分配管理后台登录凭证与角色操作权限。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateUser} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor="op-username">登录用户名</Label>
              <Input
                id="op-username"
                autoComplete="off"
                value={userForm.username}
                onChange={(e) =>
                  setUserForm({ ...userForm, username: e.target.value })
                }
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="op-email">邮箱</Label>
              <Input
                id="op-email"
                type="email"
                autoComplete="off"
                value={userForm.email}
                onChange={(e) =>
                  setUserForm({ ...userForm, email: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="op-password">初始密码</Label>
              <Input
                id="op-password"
                type="password"
                autoComplete="new-password"
                value={userForm.password}
                onChange={(e) =>
                  setUserForm({ ...userForm, password: e.target.value })
                }
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="op-role">权限角色</Label>
              <Select
                value={userForm.role}
                onValueChange={(v) => setUserForm({ ...userForm, role: v })}
              >
                <SelectTrigger id="op-role" className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin" className="text-xs">
                    系统管理员 (admin)
                  </SelectItem>
                  <SelectItem value="risk_officer" className="text-xs">
                    风控专员 (risk_officer)
                  </SelectItem>
                  <SelectItem value="operator" className="text-xs">
                    量化交易员 (operator)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowUserModal(false)}
              >
                取消
              </Button>
              <Button type="submit">创建帐号</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
