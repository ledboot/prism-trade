"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Layers,
  History,
  TrendingUp,
  Wallet,
  KeyRound,
  ShieldAlert,
  Cpu,
  BrainCircuit,
  PowerOff,
  LogOut,
  Activity,
  Menu,
  X,
  Sun,
  Moon,
} from "lucide-react";
import {
  apiFetch,
  clearToken,
  formatPct,
  formatPrice,
  getExchangeMeta,
  getToken,
} from "@/lib/api";
import { Ticker, User } from "@/lib/types";
import { useTheme } from "./ThemeProvider";

const NAV_ITEMS = [
  { href: "/", label: "整体概览", sub: "Overview", icon: LayoutDashboard },
  { href: "/positions", label: "仓位与交易台", sub: "Positions", icon: Layers },
  { href: "/trades", label: "交易历史记录", sub: "History", icon: History },
  { href: "/pnl", label: "盈亏归因分析", sub: "PnL Analytics", icon: TrendingUp },
  { href: "/accounts", label: "帐号管理", sub: "Accounts", icon: Wallet },
  { href: "/api-keys", label: "交易所 API Key", sub: "API Vault", icon: KeyRound },
  { href: "/risk", label: "帐号风控管理", sub: "Risk Engine", icon: ShieldAlert },
  { href: "/strategies", label: "策略与参数进化", sub: "Strategies", icon: Cpu },
  { href: "/ai-lab", label: "AI 决策与回放自学习", sub: "AI Replay Lab", icon: BrainCircuit },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [user, setUser] = useState<User | null>(null);
  const [tickers, setTickers] = useState<Ticker[]>([]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [killing, setKilling] = useState(false);
  const [syncPulse, setSyncPulse] = useState(false);

  const isLoginPage = pathname === "/login";

  useEffect(() => {
    if (isLoginPage) return;
    const tok = getToken();
    if (!tok) {
      router.replace("/login");
      return;
    }

    let cancelled = false;
    apiFetch<User>("/auth/me")
      .then((u) => {
        if (!cancelled) setUser(u);
      })
      .catch(() => {});

    const fetchTickers = () => {
      apiFetch<Ticker[]>("/market/tickers")
        .then((list) => {
          if (!cancelled) {
            setTickers(list);
            setSyncPulse(true);
            setTimeout(() => setSyncPulse(false), 600);
          }
        })
        .catch(() => {});
    };

    fetchTickers();
    const timer = setInterval(fetchTickers, 7000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isLoginPage, router]);

  if (isLoginPage) {
    return <>{children}</>;
  }

  const featuredTickers = [
    tickers.find((t) => t.exchange === "binance" && t.symbol === "BTC/USDT"),
    tickers.find((t) => t.exchange === "okx" && t.symbol === "ETH/USDT"),
    tickers.find((t) => t.exchange === "upbit" && t.symbol === "BTC/USDT"),
    tickers.find((t) => t.exchange === "gate" && t.symbol === "SOL/USDT"),
    tickers.find((t) => t.exchange === "bybit" && t.symbol === "SOL/USDT"),
    tickers.find((t) => t.exchange === "bitget" && t.symbol === "BNB/USDT"),
  ].filter(Boolean) as Ticker[];

  const handleGlobalKill = async () => {
    if (
      !window.confirm(
        "确认触发全局紧急熔断？该操作将暂停所有交易账户并按市价平掉全部未平仓头寸！"
      )
    ) {
      return;
    }
    setKilling(true);
    try {
      const res = await apiFetch<{ closed_positions: number }>(
        "/risk/kill-switch",
        {
          method: "POST",
          body: JSON.stringify({
            account_id: "all",
            reason: "顶部控制台触发全局一键熔断清仓",
          }),
        }
      );
      alert(`全局紧急熔断已生效，共强制平仓 ${res.closed_positions} 笔头寸。`);
      window.location.reload();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setKilling(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {}
    clearToken();
    router.replace("/login");
  };

  return (
    <div className="flex min-h-screen bg-[#060a13] text-slate-100">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-800/80 bg-[#090f1d] transition-transform lg:static lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-800/80 px-5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 via-blue-600 to-indigo-600 shadow-lg shadow-cyan-500/20">
              <BrainCircuit className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-wide text-white">
                PRISM TRADE
              </div>
              <div className="text-[11px] text-cyan-400/90">
                AI 量化与自学习中枢
              </div>
            </div>
          </div>
          <button
            className="text-slate-400 lg:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Supported CEX Strip */}
        <div className="border-b border-slate-800/60 px-4 py-2.5">
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Connected CEX Matrix
          </div>
          <div className="flex flex-wrap gap-1">
            {["Binance", "OKX", "Upbit", "Gate", "Bybit", "Bitget"].map((ex) => (
              <span
                key={ex}
                className="rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-300"
              >
                {ex}
              </span>
            ))}
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`group flex items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-all ${
                  active
                    ? "bg-gradient-to-r from-cyan-500/15 to-indigo-500/10 text-cyan-300 ring-1 ring-cyan-500/30"
                    : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon
                    className={`h-4 w-4 ${
                      active
                        ? "text-cyan-400"
                        : "text-slate-500 group-hover:text-slate-300"
                    }`}
                  />
                  <span className="font-medium">{item.label}</span>
                </div>
                <span className="text-[10px] text-slate-500">{item.sub}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/80 p-4">
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
              <span
                className={`h-2 w-2 rounded-full bg-emerald-400 ${
                  syncPulse ? "scale-125" : ""
                } transition-transform`}
              />
              自学习与风控引擎在线
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              实时盯市 · AI 多因子决策 · 定期仓位回放与参数自动演进
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-800/80 bg-[#070c18]/90 px-4 backdrop-blur md:px-6">
          <div className="flex items-center gap-3 overflow-hidden">
            <button
              className="rounded-lg border border-slate-800 p-2 text-slate-300 lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="hidden items-center gap-2 xl:flex">
              <Activity className="h-4 w-4 text-cyan-400" />
              <div className="flex items-center gap-2 overflow-x-auto">
                {featuredTickers.map((tk) => {
                  const meta = getExchangeMeta(tk.exchange);
                  const up = tk.change_24h_pct >= 0;
                  return (
                    <div
                      key={`${tk.exchange}-${tk.symbol}`}
                      className="flex items-center gap-2 rounded-lg border border-slate-800/90 bg-slate-900/70 px-2.5 py-1 text-xs"
                    >
                      <span
                        className="font-semibold"
                        style={{
                          color:
                            theme === "light" && meta.id === "okx"
                              ? "#334155"
                              : theme === "light" && meta.id === "binance"
                              ? "#d97706"
                              : meta.color,
                        }}
                      >
                        {meta.short}
                      </span>
                      <span className="text-slate-300">{tk.symbol}</span>
                      <span className="font-mono font-semibold text-white">
                        ${formatPrice(tk.last_price)}
                      </span>
                      <span
                        className={`font-mono text-[11px] ${
                          up ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {formatPct(tk.change_24h_pct)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-800"
              title={theme === "dark" ? "切换为浅色模式 (Light)" : "切换为深色模式 (Dark)"}
            >
              {theme === "dark" ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden md:inline">浅色</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-indigo-400" />
                  <span className="hidden md:inline">深色</span>
                </>
              )}
            </button>

            <button
              onClick={handleGlobalKill}
              disabled={killing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25 disabled:opacity-50"
              title="暂停所有账户并市价平掉全部仓位"
            >
              <PowerOff className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">全局紧急熔断</span>
            </button>

            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs">
              <span className="font-medium text-slate-200">
                {user?.username || "admin"}
              </span>
              <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] text-cyan-300">
                {user?.role || "admin"}
              </span>
              <button
                onClick={handleLogout}
                className="ml-1 text-slate-400 hover:text-rose-400"
                title="退出登录"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
