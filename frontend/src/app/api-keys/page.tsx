"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  KeyRound,
  Plus,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import {
  apiFetch,
  formatDateTime,
  getExchangeMeta,
} from "@/lib/api";
import { ExchangeAPIKey, TradingAccount } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { HoldToConfirmButton } from "@/components/spectrumui/hold-to-confirm";
import { AnimatedSwitch } from "@/components/spectrumui/animated-switch";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export default function APIKeysPage() {
  const [keys, setKeys] = useState<ExchangeAPIKey[]>([]);
  const [accounts, setAccounts] = useState<TradingAccount[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const [form, setForm] = useState({
    account_id: "",
    label: "",
    api_key: "",
    secret_key: "",
    passphrase: "",
    ip_whitelist: "0.0.0.0/0",
    permissions: ["read", "spot", "futures"],
    is_testnet: false,
  });

  const loadData = useCallback(async () => {
    try {
      const [kList, aList] = await Promise.all([
        apiFetch<ExchangeAPIKey[]>("/api-keys"),
        apiFetch<TradingAccount[]>("/accounts"),
      ]);
      setKeys(kList);
      setAccounts(aList);
      if (!form.account_id && aList.length > 0) {
        setForm((f) => ({ ...f, account_id: aList[0].id }));
      }
    } catch (e) {
      console.error(e);
    }
  }, [form.account_id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedAccount = accounts.find((a) => a.id === form.account_id);
  const needsPassphrase = selectedAccount
    ? getExchangeMeta(selectedAccount.exchange).needsPassphrase
    : false;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api-keys", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          exchange: selectedAccount?.exchange || "binance",
        }),
      });
      setShowModal(false);
      setForm((f) => ({
        ...f,
        label: "",
        api_key: "",
        secret_key: "",
        passphrase: "",
      }));
      toast.success("API Key 已通过 AES-256-GCM 密封加密写入保险箱");
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleVerify = async (keyId: string) => {
    setVerifyingId(keyId);
    try {
      const res = await apiFetch<{
        authenticated: boolean;
        signature_scheme: string;
        latency_ms: number;
        message: string;
      }>(`/api-keys/${keyId}/verify`, { method: "POST" });
      toast.success(
        `[${res.signature_scheme}] 耗时 ${res.latency_ms}ms — ${res.message}`
      );
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setVerifyingId(null);
    }
  };

  const handleDelete = async (keyId: string) => {
    try {
      await apiFetch(`/api-keys/${keyId}`, { method: "DELETE" });
      toast.success("已永久吊销并移除该交易所 API Key");
      loadData();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const togglePerm = (perm: string) => {
    setForm((f) => ({
      ...f,
      permissions: f.permissions.includes(perm)
        ? f.permissions.filter((p) => p !== perm)
        : [...f.permissions, perm],
    }));
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">
            交易所 API Key 加密保险箱
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            支持 Binance、OKX、Upbit、Gate.io、Bybit、Bitget 原生签名协议校验，静态存储采用 AES-256-GCM 密封加密
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => setShowModal(true)}
          className="gap-1.5"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          绑定新 API Key
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {keys.map((k) => (
          <Card key={k.id} className="flex flex-col justify-between shadow-2xs">
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ExchangeBadge exchange={k.exchange} />
                    {k.is_testnet && (
                      <Badge
                        variant="outline"
                        className="border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                      >
                        Testnet / 模拟盘密钥
                      </Badge>
                    )}
                    {k.has_passphrase && (
                      <Badge
                        variant="outline"
                        className="border-indigo-500/30 bg-indigo-500/10 text-[10px] text-indigo-700 dark:text-indigo-300"
                      >
                        含 Passphrase
                      </Badge>
                    )}
                  </div>
                  <CardTitle className="mt-2.5 text-sm font-bold">
                    {k.label}
                  </CardTitle>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    绑定账户：{k.account_name}
                  </div>
                </div>

                <Badge
                  variant="outline"
                  className={cn(
                    "shrink-0 text-[11px]",
                    k.status === "verified"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : k.status === "invalid"
                      ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                      : "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                  )}
                >
                  {k.status === "verified"
                    ? "鉴权已验证"
                    : k.status === "invalid"
                    ? "鉴权失败"
                    : "已加密托管"}
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="space-y-3 pb-4">
              <div className="rounded-xl border border-border bg-muted/35 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">
                    脱敏公钥 (API Key)
                  </span>
                  <code className="font-mono font-medium text-sky-600 dark:text-sky-400">
                    {k.api_key_masked}
                  </code>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">授权权限范围</span>
                  <div className="flex flex-wrap gap-1">
                    {(k.permissions || []).map((p) => (
                      <Badge
                        key={p}
                        variant="secondary"
                        className="px-1.5 py-0 font-mono text-[10px] uppercase"
                      >
                        {p}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">IP 白名单</span>
                  <span className="font-mono text-foreground">
                    {k.ip_whitelist || "未限制"}
                  </span>
                </div>
              </div>

              <div className="text-[11px] leading-relaxed text-muted-foreground">
                状态诊断：{k.verification_msg}
                {k.last_verified_at && (
                  <span className="ml-2 font-mono tabular-nums opacity-80">
                    ({formatDateTime(k.last_verified_at)})
                  </span>
                )}
              </div>
            </CardContent>

            <CardFooter className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border/80 py-3.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleVerify(k.id)}
                disabled={verifyingId === k.id}
                className="h-8 gap-1.5 text-xs"
              >
                {verifyingId === k.id ? (
                  <RefreshCw
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2
                    className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                )}
                测试连接与签名鉴权
              </Button>
              <HoldToConfirmButton
                size="sm"
                duration={1000}
                label="长按吊销"
                confirmedLabel="已吊销"
                onConfirm={() => handleDelete(k.id)}
              />
            </CardFooter>
          </Card>
        ))}
      </div>

      {/* Create API Key Dialog */}
      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound
                className="h-4 w-4 text-sky-600 dark:text-sky-400"
                aria-hidden="true"
              />
              录入交易所 API Key（AES-256-GCM 加密托管）
            </DialogTitle>
            <DialogDescription>
              密钥仅在后端内存签名时解密，数据库落盘全程使用 AES-256-GCM 密文封装。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreate} className="space-y-5 text-xs">
            <div>
              <Label htmlFor="vault-acc">关联交易账户</Label>
              <Select
                value={form.account_id}
                onValueChange={(v) => setForm({ ...form, account_id: v })}
              >
                <SelectTrigger id="vault-acc" className="text-xs">
                  <SelectValue placeholder="选择关联交易账户" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id} className="text-xs">
                      [{a.exchange.toUpperCase()}] {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vault-label">密钥备注标签</Label>
              <Input
                id="vault-label"
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                placeholder="例如：Binance 永续合约只读+交易密钥…"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vault-apikey">API Key</Label>
              <Input
                id="vault-apikey"
                autoComplete="off"
                spellCheck={false}
                value={form.api_key}
                onChange={(e) => setForm({ ...form, api_key: e.target.value })}
                className="font-mono"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vault-secret">Secret Key</Label>
              <Input
                id="vault-secret"
                type="password"
                autoComplete="new-password"
                value={form.secret_key}
                onChange={(e) =>
                  setForm({ ...form, secret_key: e.target.value })
                }
                className="font-mono"
                required
              />
            </div>

            {needsPassphrase && (
              <div className="space-y-1.5">
                <Label
                  htmlFor="vault-pass"
                  className="text-amber-600 dark:text-amber-400"
                >
                  API Passphrase（OKX / Bitget 必填口令）
                </Label>
                <Input
                  id="vault-pass"
                  type="password"
                  autoComplete="new-password"
                  value={form.passphrase}
                  onChange={(e) =>
                    setForm({ ...form, passphrase: e.target.value })
                  }
                  className="font-mono"
                  required
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="vault-ip">IP 白名单</Label>
                <Input
                  id="vault-ip"
                  value={form.ip_whitelist}
                  onChange={(e) =>
                    setForm({ ...form, ip_whitelist: e.target.value })
                  }
                  className="font-mono"
                />
              </div>
              <div className="flex items-end pb-2">
                <div className="flex items-center gap-2.5">
                  <AnimatedSwitch
                    size="sm"
                    checked={form.is_testnet}
                    onCheckedChange={(checked) =>
                      setForm({ ...form, is_testnet: checked })
                    }
                    label="切换测试网或模拟盘密钥"
                  />
                  <span className="text-xs text-foreground">
                    测试网 / 模拟盘密钥
                  </span>
                </div>
              </div>
            </div>

            <div>
              <Label>权限标记</Label>
              <div className="flex flex-wrap gap-2">
                {["read", "spot", "futures"].map((p) => {
                  const active = form.permissions.includes(p);
                  return (
                    <button
                      type="button"
                      key={p}
                      onClick={() => togglePerm(p)}
                      className={cn(
                        "cursor-pointer rounded-xl border px-3 py-1.5 font-mono text-xs uppercase transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25",
                        active
                          ? "border-foreground bg-foreground text-background shadow-xs"
                          : "border-input bg-muted/25 text-muted-foreground hover:bg-accent hover:text-foreground"
                      )}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowModal(false)}
              >
                取消
              </Button>
              <Button type="submit">加密保存密钥</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
