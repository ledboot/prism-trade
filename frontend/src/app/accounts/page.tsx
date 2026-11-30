"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, Pause, Play, UserPlus, Users, Wallet } from "lucide-react";
import {
  apiFetch,
  EXCHANGES,
  formatDateTime,
  formatUSD,
} from "@/lib/api";
import { ExchangeId, TradingAccount, User } from "@/lib/types";
import { ExchangeBadge } from "@/components/ExchangeBadge";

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
      loadAll();
    } catch (err) {
      alert((err as Error).message);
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
      loadAll();
    } catch (err) {
      alert((err as Error).message);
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
      loadAll();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const deleteAccount = async (acc: TradingAccount) => {
    if (!window.confirm(`确定删除账户「${acc.name}」及其关联数据？`)) return;
    try {
      await apiFetch(`/accounts/${acc.id}`, { method: "DELETE" });
      loadAll();
    } catch (err) {
      alert((err as Error).message);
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
      loadAll();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white md:text-2xl">
            交易席位帐号与系统操作员管理
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            统一管理 Binance、OKX、Upbit、Gate.io、Bybit、Bitget 资金子账户（模拟盘/测试网/实盘）与后台管理员权限
          </p>
        </div>

        <div className="flex items-center gap-2">
          {tab === "trading" ? (
            <button
              onClick={() => setShowAccModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-4 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              新增交易所账户
            </button>
          ) : (
            <button
              onClick={() => setShowUserModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-4 py-2 text-xs font-semibold text-white"
            >
              <UserPlus className="h-4 w-4" />
              新增系统操作员
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-800 pb-3">
        <button
          onClick={() => setTab("trading")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
            tab === "trading"
              ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/30"
              : "text-slate-400 hover:bg-slate-800"
          }`}
        >
          <Wallet className="h-4 w-4" />
          交易所资金账户 ({accounts.length})
        </button>
        <button
          onClick={() => setTab("operators")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
            tab === "operators"
              ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/30"
              : "text-slate-400 hover:bg-slate-800"
          }`}
        >
          <Users className="h-4 w-4" />
          管理后台帐号 ({users.length})
        </button>
      </div>

      {tab === "trading" ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {accounts.map((acc) => (
            <div
              key={acc.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0b1222] p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <ExchangeBadge exchange={acc.exchange} />
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                        {acc.market_type}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-bold text-white">
                      {acc.name}
                    </h3>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      acc.status === "active"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : acc.status === "halted"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-amber-500/15 text-amber-300"
                    }`}
                  >
                    {acc.status === "active"
                      ? "运行中"
                      : acc.status === "halted"
                      ? "已熔断"
                      : "已暂停"}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-900/70 p-3 text-xs">
                  <div>
                    <div className="text-slate-500">当前总净值</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-white">
                      {formatUSD(acc.equity_usd)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">可用保证金</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-cyan-300">
                      {formatUSD(acc.available_margin)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">累计已实现盈亏</div>
                    <div
                      className={`mt-0.5 font-mono font-semibold ${
                        acc.realized_pnl >= 0
                          ? "text-emerald-400"
                          : "text-rose-400"
                      }`}
                    >
                      {formatUSD(acc.realized_pnl, true)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">持仓 / API Key</div>
                    <div className="mt-0.5 font-mono text-slate-300">
                      {acc.open_positions} 笔 / {acc.api_key_count} 把
                    </div>
                  </div>
                </div>

                {acc.notes && (
                  <p className="mt-3 text-xs text-slate-400">{acc.notes}</p>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-500">执行环境:</span>
                  <select
                    value={acc.mode}
                    onChange={(e) => switchAccountMode(acc, e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200"
                  >
                    <option value="paper">Paper 模拟盘</option>
                    <option value="testnet">Testnet 测试网</option>
                    <option value="live">Live 实盘</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => toggleAccountStatus(acc)}
                    className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white"
                    title={acc.status === "active" ? "暂停交易" : "恢复交易"}
                  >
                    {acc.status === "active" ? (
                      <Pause className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    onClick={() => deleteAccount(acc)}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-400 hover:bg-rose-500/20"
                    title="删除账户"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0b1222]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/70 text-slate-400">
              <tr>
                <th className="px-4 py-3">用户名</th>
                <th className="px-4 py-3">邮箱</th>
                <th className="px-4 py-3">角色权限</th>
                <th className="px-4 py-3">状态</th>
                <th className="px-4 py-3">最近登录时间</th>
                <th className="px-4 py-3">创建时间</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3 font-semibold text-white">
                    {u.username}
                  </td>
                  <td className="px-4 py-3 text-slate-300">{u.email}</td>
                  <td className="px-4 py-3">
                    <span className="rounded bg-cyan-500/20 px-2 py-0.5 text-cyan-300">
                      {u.role}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-emerald-400">{u.status}</td>
                  <td className="px-4 py-3 font-mono text-slate-400">
                    {formatDateTime(u.last_login_at)}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-500">
                    {formatDateTime(u.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Trading Account Modal */}
      {showAccModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0d1527] p-6">
            <h3 className="text-base font-bold text-white">新增中心化交易所账户</h3>
            <form onSubmit={handleCreateAccount} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-slate-300">账户名称</label>
                <input
                  type="text"
                  value={accForm.name}
                  onChange={(e) =>
                    setAccForm({ ...accForm, name: e.target.value })
                  }
                  placeholder="例如：Binance 趋势二号子账户"
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-300">选择交易所</label>
                  <select
                    value={accForm.exchange}
                    onChange={(e) =>
                      setAccForm({
                        ...accForm,
                        exchange: e.target.value as ExchangeId,
                        market_type:
                          e.target.value === "upbit" ? "spot" : "futures",
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  >
                    {EXCHANGES.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">账户市场类型</label>
                  <select
                    value={accForm.market_type}
                    onChange={(e) =>
                      setAccForm({ ...accForm, market_type: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  >
                    <option value="futures">永续合约 (Futures)</option>
                    <option value="unified">统一保证金 (Unified)</option>
                    <option value="spot">现货 (Spot)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-300">执行模式</label>
                  <select
                    value={accForm.mode}
                    onChange={(e) =>
                      setAccForm({ ...accForm, mode: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  >
                    <option value="paper">Paper 模拟盘</option>
                    <option value="testnet">Testnet 测试网</option>
                    <option value="live">Live 实盘</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-300">
                    初始资金规模 (USD)
                  </label>
                  <input
                    type="number"
                    value={accForm.initial_capital}
                    onChange={(e) =>
                      setAccForm({
                        ...accForm,
                        initial_capital: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-slate-300">备注说明</label>
                <input
                  type="text"
                  value={accForm.notes}
                  onChange={(e) =>
                    setAccForm({ ...accForm, notes: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAccModal(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 px-5 py-2 font-semibold text-slate-950"
                >
                  创建账户
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Operator User Modal */}
      {showUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0d1527] p-6">
            <h3 className="text-base font-bold text-white">新增后台管理帐号</h3>
            <form onSubmit={handleCreateUser} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-slate-300">登录用户名</label>
                <input
                  type="text"
                  value={userForm.username}
                  onChange={(e) =>
                    setUserForm({ ...userForm, username: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">邮箱</label>
                <input
                  type="email"
                  value={userForm.email}
                  onChange={(e) =>
                    setUserForm({ ...userForm, email: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">密码</label>
                <input
                  type="password"
                  value={userForm.password}
                  onChange={(e) =>
                    setUserForm({ ...userForm, password: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-300">权限角色</label>
                <select
                  value={userForm.role}
                  onChange={(e) =>
                    setUserForm({ ...userForm, role: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                >
                  <option value="admin">系统管理员 (admin)</option>
                  <option value="risk_officer">风控专员 (risk_officer)</option>
                  <option value="operator">量化交易员 (operator)</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowUserModal(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-cyan-500 px-5 py-2 font-semibold text-slate-950"
                >
                  创建帐号
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
