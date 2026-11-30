"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  KeyRound,
  Plus,
  CheckCircle2,
  Trash2,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";
import {
  apiFetch,
  formatDateTime,
  getExchangeMeta,
} from "@/lib/api";
import { ExchangeAPIKey, TradingAccount } from "@/lib/types";
import { ExchangeBadge } from "@/components/ExchangeBadge";

export default function APIKeysPage() {
  const [keys, setKeys] = useState<ExchangeAPIKey[]>([]);
  const [accounts, setAccounts] = useState<TradingAccount[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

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
      setToast("API Key 已通过 AES-256-GCM 加密写入保险箱");
      loadData();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const handleVerify = async (keyId: string) => {
    setVerifyingId(keyId);
    setToast(null);
    try {
      const res = await apiFetch<{
        authenticated: boolean;
        signature_scheme: string;
        latency_ms: number;
        message: string;
      }>(`/api-keys/${keyId}/verify`, { method: "POST" });
      setToast(
        `[${res.signature_scheme}] 耗时 ${res.latency_ms}ms — ${res.message}`
      );
      loadData();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setVerifyingId(null);
    }
  };

  const handleDelete = async (keyId: string) => {
    if (!window.confirm("确认吊销并永久删除该交易所 API Key？")) return;
    try {
      await apiFetch(`/api-keys/${keyId}`, { method: "DELETE" });
      loadData();
    } catch (err) {
      alert((err as Error).message);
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white md:text-2xl">
            交易所 API Key 加密保险箱
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            支持 Binance、OKX、Upbit、Gate.io、Bybit、Bitget 原生签名协议校验，静态存储采用 AES-256-GCM 密封加密
          </p>
        </div>

        <button
          onClick={() => setShowModal(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-4 py-2 text-xs font-semibold text-white"
        >
          <Plus className="h-4 w-4" />
          绑定新 API Key
        </button>
      </div>

      {toast && (
        <div className="flex items-center justify-between rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-xs text-cyan-200">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-cyan-400" />
            <span>{toast}</span>
          </div>
          <button onClick={() => setToast(null)} className="text-slate-400">
            ✕
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {keys.map((k) => (
          <div
            key={k.id}
            className="rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <ExchangeBadge exchange={k.exchange} />
                  {k.is_testnet && (
                    <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-300">
                      Testnet / 模拟盘密钥
                    </span>
                  )}
                  {k.has_passphrase && (
                    <span className="rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] text-indigo-300">
                      含 Passphrase
                    </span>
                  )}
                </div>
                <h3 className="mt-2 text-sm font-bold text-white">{k.label}</h3>
                <div className="text-xs text-slate-400">
                  绑定账户：{k.account_name}
                </div>
              </div>

              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  k.status === "verified"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : k.status === "invalid"
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-cyan-500/15 text-cyan-300"
                }`}
              >
                {k.status === "verified"
                  ? "鉴权已验证"
                  : k.status === "invalid"
                  ? "鉴权失败"
                  : "已加密托管"}
              </span>
            </div>

            <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">脱敏公钥 (API Key)</span>
                <code className="font-mono text-cyan-300">
                  {k.api_key_masked}
                </code>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-slate-500">授权权限范围</span>
                <div className="flex gap-1">
                  {(k.permissions || []).map((p) => (
                    <span
                      key={p}
                      className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-300"
                    >
                      {p}
                    </span>
                  ))}
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-slate-500">IP 白名单</span>
                <span className="font-mono text-slate-300">
                  {k.ip_whitelist || "未限制"}
                </span>
              </div>
            </div>

            <div className="mt-3 text-[11px] text-slate-400">
              状态诊断：{k.verification_msg}
              {k.last_verified_at && (
                <span className="ml-2 text-slate-500">
                  ({formatDateTime(k.last_verified_at)})
                </span>
              )}
            </div>

            <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-800/80 pt-3">
              <button
                onClick={() => handleVerify(k.id)}
                disabled={verifyingId === k.id}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
              >
                {verifyingId === k.id ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                测试连接与签名鉴权
              </button>
              <button
                onClick={() => handleDelete(k.id)}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                吊销
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0d1527] p-6">
            <div className="flex items-center gap-2 text-base font-bold text-white">
              <KeyRound className="h-5 w-5 text-cyan-400" />
              录入交易所 API Key（AES-256-GCM 加密托管）
            </div>
            <form onSubmit={handleCreate} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-slate-300">关联交易账户</label>
                <select
                  value={form.account_id}
                  onChange={(e) =>
                    setForm({ ...form, account_id: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  required
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      [{a.exchange.toUpperCase()}] {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-slate-300">密钥备注标签</label>
                <input
                  type="text"
                  value={form.label}
                  onChange={(e) => setForm({ ...form, label: e.target.value })}
                  placeholder="例如：Binance 永续合约只读+交易密钥"
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-300">API Key</label>
                <input
                  type="text"
                  value={form.api_key}
                  onChange={(e) =>
                    setForm({ ...form, api_key: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-300">Secret Key</label>
                <input
                  type="password"
                  value={form.secret_key}
                  onChange={(e) =>
                    setForm({ ...form, secret_key: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
                  required
                />
              </div>

              {needsPassphrase && (
                <div>
                  <label className="mb-1 block text-amber-300">
                    API Passphrase（OKX / Bitget 必填口令）
                  </label>
                  <input
                    type="password"
                    value={form.passphrase}
                    onChange={(e) =>
                      setForm({ ...form, passphrase: e.target.value })
                    }
                    className="w-full rounded-xl border border-amber-500/40 bg-slate-900 px-3 py-2 font-mono text-white"
                    required
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-300">IP 白名单</label>
                  <input
                    type="text"
                    value={form.ip_whitelist}
                    onChange={(e) =>
                      setForm({ ...form, ip_whitelist: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-slate-300">
                    <input
                      type="checkbox"
                      checked={form.is_testnet}
                      onChange={(e) =>
                        setForm({ ...form, is_testnet: e.target.checked })
                      }
                    />
                    测试网 / 模拟盘密钥
                  </label>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-slate-300">权限标记</label>
                <div className="flex gap-3">
                  {["read", "spot", "futures"].map((p) => (
                    <label key={p} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={form.permissions.includes(p)}
                        onChange={() => togglePerm(p)}
                      />
                      <span className="uppercase text-slate-300">{p}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 px-5 py-2 font-semibold text-slate-950"
                >
                  加密保存密钥
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
