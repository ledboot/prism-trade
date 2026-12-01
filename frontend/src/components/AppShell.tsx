"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { toast } from "sonner";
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
  Search,
  ChevronDown,
  Sparkles,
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
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/theme-toggle";
import { PrismCommandPalette } from "@/components/prism-command-palette";
import { HoldToConfirmButton } from "@/components/spectrumui/hold-to-confirm";
import { KbdCombo } from "@/components/spectrumui/kbd-key";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const NAV_ITEMS = [
  { href: "/", label: "整体概览", sub: "Overview", icon: LayoutDashboard },
  { href: "/positions", label: "仓位与交易台", sub: "Positions", icon: Layers },
  { href: "/trades", label: "交易历史记录", sub: "History", icon: History },
  { href: "/pnl", label: "盈亏归因分析", sub: "Analytics", icon: TrendingUp },
  { href: "/accounts", label: "帐号管理", sub: "Accounts", icon: Wallet },
  { href: "/api-keys", label: "交易所 API Key", sub: "API Vault", icon: KeyRound },
  { href: "/risk", label: "帐号风控管理", sub: "Risk", icon: ShieldAlert },
  { href: "/strategies", label: "策略与参数进化", sub: "Strategies", icon: Cpu },
  {
    href: "/ai-lab",
    label: "AI 决策与回放自学习",
    sub: "AI Lab",
    icon: BrainCircuit,
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const [user, setUser] = useState<User | null>(null);
  const [tickers, setTickers] = useState<Ticker[]>([]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [killing, setKilling] = useState(false);
  const [syncPulse, setSyncPulse] = useState(false);

  const isLoginPage = pathname === "/login";

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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
    if (killing) return;
    setKilling(true);
    try {
      const res = await apiFetch<{ closed_positions: number }>(
        "/risk/kill-switch",
        {
          method: "POST",
          body: JSON.stringify({
            account_id: "all",
            reason: "顶部控制台长按触发全局一键熔断清仓",
          }),
        }
      );
      toast.success(
        `全局紧急熔断已生效，已强制平仓 ${res.closed_positions} 笔活跃头寸`
      );
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setKilling(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {}
    clearToken();
    toast.info("已安全退出量化管理后台");
    router.replace("/login");
  };

  const renderSidebarContent = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-sidebar-border px-5">
        <Link
          href="/"
          onClick={onNavigate}
          className="flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-foreground text-background shadow-xs">
            <BrainCircuit className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-sm font-bold tracking-tight text-foreground">
              PRISM TRADE
              <span className="rounded bg-muted px-1 py-0.2 font-mono text-[9px] font-medium text-muted-foreground">
                v2.0
              </span>
            </div>
            <div className="text-[11px] text-muted-foreground">
              AI 量化与自学习中枢
            </div>
          </div>
        </Link>
      </div>

      {/* Connected CEX Matrix */}
      <div className="border-b border-sidebar-border px-4 py-3">
        <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          <span>6-CEX Liquidity Matrix</span>
          <span className="font-mono text-emerald-600 dark:text-emerald-400">
            Tier-1 Only
          </span>
        </div>
        <div className="flex flex-wrap gap-1">
          {["Binance", "OKX", "Upbit", "Gate.io", "Bybit", "Bitget"].map(
            (ex) => (
              <span
                key={ex}
                className="rounded-md border border-border/80 bg-muted/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
              >
                {ex}
              </span>
            )
          )}
        </div>
      </div>

      {/* Navigation Links */}
      <nav
        aria-label="主导航菜单"
        className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3"
      >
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
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group flex items-center justify-between rounded-xl px-3 py-2 text-[13px] transition-all",
                active
                  ? "bg-accent text-accent-foreground font-semibold shadow-2xs ring-1 ring-border"
                  : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "h-4 w-4 shrink-0 transition-colors",
                    active
                      ? "text-sky-600 dark:text-sky-400"
                      : "text-muted-foreground group-hover:text-foreground"
                  )}
                />
                <span className="truncate">{item.label}</span>
              </div>
              <span className="ml-2 shrink-0 font-mono text-[10px] text-muted-foreground/80">
                {item.sub}
              </span>
            </Link>
          );
        })}
      </nav>

      {/* Engine Status Footer */}
      <div className="border-t border-sidebar-border p-3.5">
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
          <div className="flex items-center justify-between text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={cn(
                  "h-2 w-2 rounded-full bg-emerald-500 transition-transform duration-300",
                  syncPulse && "scale-125"
                )}
              />
              自学习与风控引擎在线
            </span>
            <Sparkles className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            主流币高流动性白名单 · AI 多因子决策 · 仓位回放与参数自动演进
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Architectural Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-sidebar-border lg:block">
        <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
      </aside>

      {/* Mobile Accessible Drawer via Spectrum UI Sheet */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Prism Trade 导航菜单</SheetTitle>
            <SheetDescription>切换量化管理后台功能模块</SheetDescription>
          </SheetHeader>
          {renderSidebarContent(() => setMobileOpen(false))}
        </SheetContent>
      </Sheet>

      {/* Global Command Palette (⌘K) */}
      <PrismCommandPalette
        isOpen={cmdOpen}
        onClose={() => setCmdOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Command Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-md md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0 lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="打开导航侧边栏"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </Button>

            {/* Live High-Liquidity Ticker Strip */}
            <div className="hidden items-center gap-2 overflow-hidden xl:flex">
              <Activity
                className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400"
                aria-hidden="true"
              />
              <div className="flex items-center gap-1.5 overflow-x-auto py-1">
                {featuredTickers.map((tk) => {
                  const meta = getExchangeMeta(tk.exchange);
                  const up = tk.change_24h_pct >= 0;
                  const isLight = resolvedTheme === "light";
                  const shortColor =
                    isLight && meta.id === "okx"
                      ? "#27272a"
                      : !isLight && meta.id === "okx"
                      ? "#e4e4e7"
                      : isLight && meta.id === "binance"
                      ? "#d97706"
                      : meta.color;
                  return (
                    <div
                      key={`${tk.exchange}-${tk.symbol}`}
                      className="flex shrink-0 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2.5 py-1 text-xs shadow-2xs"
                    >
                      <span
                        className="font-semibold"
                        style={{ color: shortColor }}
                      >
                        {meta.short}
                      </span>
                      <span className="text-muted-foreground">{tk.symbol}</span>
                      <span className="font-mono font-semibold tabular-nums text-foreground">
                        ${formatPrice(tk.last_price)}
                      </span>
                      <span
                        className={cn(
                          "font-mono text-[11px] tabular-nums font-medium",
                          up
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        )}
                      >
                        {formatPct(tk.change_24h_pct)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Action Controls */}
          <div className="flex shrink-0 items-center gap-2">
            {/* Command Palette Trigger with Spectrum UI 3D Keycaps */}
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="打开全局快捷命令面板"
              className="inline-flex h-8 items-center gap-2 rounded-full border border-border bg-muted/50 px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">快捷指令…</span>
              <span className="hidden sm:inline-flex">
                <KbdCombo keys="meta+k" size="sm" listen={false} />
              </span>
            </button>

            {/* Spectrum UI 3-Way Sliding Theme Toggle */}
            <ThemeToggle />

            <Separator orientation="vertical" className="hidden h-5 sm:block" />

            {/* Spectrum UI Hold-to-Confirm Global Emergency Kill-Switch */}
            <div className="hidden sm:block">
              <HoldToConfirmButton
                size="sm"
                duration={1400}
                disabled={killing}
                label="长按全局熔断"
                confirmedLabel="全局已熔断"
                icon={<PowerOff className="h-3.5 w-3.5" />}
                onConfirm={handleGlobalKill}
              />
            </div>

            {/* Operator Profile Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 rounded-full px-2.5 text-xs"
                >
                  <span className="font-medium text-foreground">
                    {user?.username || "admin"}
                  </span>
                  <Badge
                    variant="secondary"
                    className="h-4 px-1.5 text-[10px] font-mono uppercase"
                  >
                    {user?.role || "admin"}
                  </Badge>
                  <ChevronDown
                    className="h-3.5 w-3.5 text-muted-foreground"
                    aria-hidden="true"
                  />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="text-xs">
                  量化操作员会话
                  <div className="mt-0.5 font-mono text-[11px] font-normal text-muted-foreground">
                    {user?.username || "admin"} · {user?.role || "admin"}
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => router.push("/accounts")}>
                  <Wallet className="mr-2 h-4 w-4" aria-hidden="true" />
                  交易账户与席位管理
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push("/api-keys")}>
                  <KeyRound className="mr-2 h-4 w-4" aria-hidden="true" />
                  交易所 API Key 保险箱
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push("/ai-lab")}>
                  <BrainCircuit className="mr-2 h-4 w-4" aria-hidden="true" />
                  AI 回放与模型配置
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleLogout}
                  className="text-rose-600 focus:text-rose-600 dark:text-rose-400 dark:focus:text-rose-400"
                >
                  <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
                  退出登录
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 lg:p-7">{children}</main>
      </div>
    </div>
  );
}
