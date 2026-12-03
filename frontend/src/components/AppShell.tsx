"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { toast } from "sonner";
import {
  type LucideIcon,
  LayoutDashboard,
  Layers,
  History,
  TrendingUp,
  Wallet,
  KeyRound,
  ShieldAlert,
  Cpu,
  BrainCircuit,
  Radar,
  Settings,
  Bot,
  PowerOff,
  LogOut,
  Activity,
  Menu,
  Search,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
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
import { ExchangeLogo } from "@/components/ExchangeLogo";
import { PrismCommandPalette } from "@/components/prism-command-palette";
import { HoldToConfirmButton } from "@/components/spectrumui/hold-to-confirm";
import { KbdCombo } from "@/components/spectrumui/kbd-key";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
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

interface NavSubItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

type NavItem =
  | {
      type: "link";
      href: string;
      label: string;
      icon: LucideIcon;
    }
  | {
      type: "group";
      id: string;
      label: string;
      icon: LucideIcon;
      children: NavSubItem[];
    };

const NAV_ITEMS: NavItem[] = [
  { type: "link", href: "/", label: "概览", icon: LayoutDashboard },
  { type: "link", href: "/positions", label: "仓位与交易台", icon: Layers },
  { type: "link", href: "/trades", label: "交易历史记录", icon: History },
  { type: "link", href: "/pnl", label: "盈亏归因分析", icon: TrendingUp },
  { type: "link", href: "/accounts", label: "帐号管理", icon: Wallet },
  { type: "link", href: "/api-keys", label: "交易所密钥保险箱", icon: KeyRound },
  { type: "link", href: "/risk", label: "帐号风控管理", icon: ShieldAlert },
  { type: "link", href: "/strategies", label: "策略与参数进化", icon: Cpu },
  { type: "link", href: "/hft-macro", label: "高频套利与财报宏观", icon: Radar },
  { type: "link", href: "/ai-lab", label: "AI 决策", icon: BrainCircuit },
  {
    type: "group",
    id: "settings",
    label: "设置",
    icon: Settings,
    children: [
      {
        href: "/settings/ai-models",
        label: "AI 大模型接入配置",
        icon: Bot,
      },
    ],
  },
];

const SIDEBAR_STORAGE_KEY = "prism_sidebar_collapsed";
const SIDEBAR_GROUPS_STORAGE_KEY = "prism_sidebar_expanded_groups";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const shouldReduceMotion = useReducedMotion();
  const [user, setUser] = useState<User | null>(null);
  const [tickers, setTickers] = useState<Ticker[]>([]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(
    (): Record<string, boolean> =>
      pathname.startsWith("/settings") ? { settings: true } : {}
  );
  const [cmdOpen, setCmdOpen] = useState(false);
  const [killing, setKilling] = useState(false);

  const isLoginPage = pathname === "/login";

  useEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1") {
        setCollapsed(true);
      }
      const rawGroups = localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY);
      if (rawGroups) {
        const parsed = JSON.parse(rawGroups) as Record<string, boolean>;
        if (parsed && typeof parsed === "object") {
          setExpandedGroups((prev) => ({ ...parsed, ...prev }));
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    for (const item of NAV_ITEMS) {
      if (
        item.type === "group" &&
        item.children.some((child) => pathname.startsWith(child.href))
      ) {
        setExpandedGroups((prev) =>
          prev[item.id] ? prev : { ...prev, [item.id]: true }
        );
      }
    }
  }, [pathname]);

  const toggleNavGroup = useCallback((groupId: string) => {
    setExpandedGroups((prev) => {
      const next = { ...prev, [groupId]: !prev[groupId] };
      try {
        localStorage.setItem(SIDEBAR_GROUPS_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const toggleSidebar = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebar]);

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

  const renderSidebarContent = (
    isCollapsed: boolean,
    layoutScope: "desktop" | "mobile",
    onNavigate?: () => void
  ) => (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-sidebar-border",
          isCollapsed ? "justify-center px-2" : "justify-between px-4"
        )}
      >
        <Link
          href="/"
          onClick={onNavigate}
          aria-label="棱镜量化交易首页"
          className="flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background shadow-xs transition-transform duration-150 hover:scale-105">
            <BrainCircuit className="h-5 w-5" aria-hidden="true" />
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-foreground">
                棱镜量化中枢
              </div>
              <div className="truncate text-[11px] text-muted-foreground">
                多所智能决策与自学习
              </div>
            </div>
          )}
        </Link>
      </div>

      {/* Navigation Links */}
      <nav
        aria-label="主导航菜单"
        className={cn(
          "flex-1 space-y-1 overflow-y-auto py-4",
          isCollapsed ? "px-2" : "px-3"
        )}
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;

          if (item.type === "group") {
            const hasActiveChild = item.children.some((child) =>
              pathname.startsWith(child.href)
            );
            const isExpanded = Boolean(expandedGroups[item.id]);

            if (isCollapsed) {
              return (
                <DropdownMenu key={item.id}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={item.label}
                          className={cn(
                            "group relative mx-auto flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25",
                            hasActiveChild
                              ? "font-semibold text-accent-foreground"
                              : "text-muted-foreground hover:bg-accent/45 hover:text-foreground"
                          )}
                        >
                          {hasActiveChild && (
                            <motion.span
                              layoutId={`prism-sidebar-pill-${layoutScope}`}
                              aria-hidden="true"
                              transition={
                                shouldReduceMotion
                                  ? { duration: 0 }
                                  : { type: "spring", stiffness: 380, damping: 30 }
                              }
                              className="pointer-events-none absolute inset-0 rounded-xl border border-border bg-accent shadow-2xs"
                            />
                          )}
                          <motion.span
                            whileTap={!shouldReduceMotion ? { scale: 0.96 } : undefined}
                            transition={{ type: "spring", stiffness: 420, damping: 28 }}
                            className="relative z-10 flex items-center justify-center"
                          >
                            <Icon
                              aria-hidden="true"
                              className={cn(
                                "h-4 w-4 shrink-0 transition-colors",
                                hasActiveChild
                                  ? "text-sky-600 dark:text-sky-400"
                                  : "text-muted-foreground group-hover:text-foreground"
                              )}
                            />
                          </motion.span>
                        </button>
                      </DropdownMenuTrigger>
                    </TooltipTrigger>
                    <TooltipContent side="right" sideOffset={8} className="text-xs">
                      <span className="font-medium">{item.label}</span>
                    </TooltipContent>
                  </Tooltip>
                  <DropdownMenuContent
                    side="right"
                    align="start"
                    sideOffset={10}
                    className="w-52"
                  >
                    <DropdownMenuLabel className="text-xs">
                      {item.label}
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {item.children.map((child) => {
                      const ChildIcon = child.icon;
                      const childActive = pathname.startsWith(child.href);
                      return (
                        <DropdownMenuItem
                          key={child.href}
                          onClick={() => {
                            router.push(child.href);
                            onNavigate?.();
                          }}
                          className={cn(
                            "cursor-pointer text-xs",
                            childActive && "bg-accent font-semibold text-accent-foreground"
                          )}
                        >
                          <ChildIcon
                            aria-hidden="true"
                            className={cn(
                              "mr-2 h-3.5 w-3.5",
                              childActive
                                ? "text-sky-600 dark:text-sky-400"
                                : "text-muted-foreground"
                            )}
                          />
                          {child.label}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              );
            }

            const panelId = `sidebar-group-${item.id}-${layoutScope}`;

            return (
              <div key={item.id} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => toggleNavGroup(item.id)}
                  aria-expanded={isExpanded}
                  aria-controls={panelId}
                  className={cn(
                    "group relative flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25",
                    hasActiveChild
                      ? "font-semibold text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent/45 hover:text-foreground"
                  )}
                >
                  {hasActiveChild && !isExpanded && (
                    <motion.span
                      layoutId={`prism-sidebar-pill-${layoutScope}`}
                      aria-hidden="true"
                      transition={
                        shouldReduceMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 380, damping: 30 }
                      }
                      className="pointer-events-none absolute inset-0 rounded-xl border border-border bg-accent shadow-2xs"
                    />
                  )}
                  <motion.span
                    whileHover={!shouldReduceMotion ? { x: 2 } : undefined}
                    whileTap={!shouldReduceMotion ? { scale: 0.98 } : undefined}
                    transition={{ type: "spring", stiffness: 420, damping: 28 }}
                    className="relative z-10 flex min-w-0 items-center gap-3"
                  >
                    <Icon
                      aria-hidden="true"
                      className={cn(
                        "h-4 w-4 shrink-0 transition-colors",
                        hasActiveChild
                          ? "text-sky-600 dark:text-sky-400"
                          : "text-muted-foreground group-hover:text-foreground"
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </motion.span>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "relative z-10 h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200",
                      isExpanded ? "rotate-0" : "-rotate-90"
                    )}
                  />
                </button>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      id={panelId}
                      initial={
                        shouldReduceMotion
                          ? { opacity: 1 }
                          : { height: 0, opacity: 0 }
                      }
                      animate={
                        shouldReduceMotion
                          ? { opacity: 1 }
                          : { height: "auto", opacity: 1 }
                      }
                      exit={
                        shouldReduceMotion
                          ? { opacity: 0 }
                          : { height: 0, opacity: 0 }
                      }
                      transition={
                        shouldReduceMotion
                          ? { duration: 0 }
                          : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
                      }
                      className="overflow-hidden"
                    >
                      <div className="ml-5 mt-1 space-y-0.5 border-l border-sidebar-border/80 pl-2.5 pb-1">
                        {item.children.map((child) => {
                          const ChildIcon = child.icon;
                          const childActive = pathname.startsWith(child.href);
                          return (
                            <Link
                              key={child.href}
                              href={child.href}
                              onClick={onNavigate}
                              aria-current={childActive ? "page" : undefined}
                              className={cn(
                                "group relative flex items-center rounded-lg px-2.5 py-2 text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25",
                                childActive
                                  ? "font-semibold text-accent-foreground"
                                  : "text-muted-foreground hover:bg-accent/45 hover:text-foreground"
                              )}
                            >
                              {childActive && (
                                <motion.span
                                  layoutId={`prism-sidebar-pill-${layoutScope}`}
                                  aria-hidden="true"
                                  transition={
                                    shouldReduceMotion
                                      ? { duration: 0 }
                                      : {
                                          type: "spring",
                                          stiffness: 380,
                                          damping: 30,
                                        }
                                  }
                                  className="pointer-events-none absolute inset-0 rounded-lg border border-border bg-accent shadow-2xs"
                                />
                              )}
                              <motion.span
                                whileHover={
                                  !shouldReduceMotion ? { x: 2 } : undefined
                                }
                                whileTap={
                                  !shouldReduceMotion ? { scale: 0.98 } : undefined
                                }
                                transition={{
                                  type: "spring",
                                  stiffness: 420,
                                  damping: 28,
                                }}
                                className="relative z-10 flex min-w-0 items-center gap-2.5"
                              >
                                <ChildIcon
                                  aria-hidden="true"
                                  className={cn(
                                    "h-3.5 w-3.5 shrink-0 transition-colors",
                                    childActive
                                      ? "text-sky-600 dark:text-sky-400"
                                      : "text-muted-foreground group-hover:text-foreground"
                                  )}
                                />
                                <span className="truncate">{child.label}</span>
                              </motion.span>
                            </Link>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          }

          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);

          const linkEl = (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              aria-label={isCollapsed ? item.label : undefined}
              className={cn(
                "group relative flex items-center rounded-xl text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25",
                isCollapsed
                  ? "mx-auto h-10 w-10 justify-center"
                  : "px-3 py-2.5",
                active
                  ? "font-semibold text-accent-foreground"
                  : "text-muted-foreground hover:bg-accent/45 hover:text-foreground"
              )}
            >
              {active && (
                <motion.span
                  layoutId={`prism-sidebar-pill-${layoutScope}`}
                  aria-hidden="true"
                  transition={
                    shouldReduceMotion
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 380, damping: 30 }
                  }
                  className="pointer-events-none absolute inset-0 rounded-xl border border-border bg-accent shadow-2xs"
                />
              )}
              <motion.span
                whileHover={
                  !shouldReduceMotion && !isCollapsed ? { x: 2 } : undefined
                }
                whileTap={!shouldReduceMotion ? { scale: 0.98 } : undefined}
                transition={{ type: "spring", stiffness: 420, damping: 28 }}
                className={cn(
                  "relative z-10 flex items-center",
                  isCollapsed ? "justify-center" : "min-w-0 gap-3"
                )}
              >
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "h-4 w-4 shrink-0 transition-colors",
                    active
                      ? "text-sky-600 dark:text-sky-400"
                      : "text-muted-foreground group-hover:text-foreground"
                  )}
                />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </motion.span>
            </Link>
          );

          if (!isCollapsed) return linkEl;

          return (
            <Tooltip key={item.href}>
              <TooltipTrigger asChild>{linkEl}</TooltipTrigger>
              <TooltipContent side="right" sideOffset={8} className="text-xs">
                <span className="font-medium">{item.label}</span>
              </TooltipContent>
            </Tooltip>
          );
        })}
      </nav>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:border focus:border-border focus:bg-background focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-foreground focus:shadow-lg"
      >
        跳转至主内容
      </a>
      {/* Desktop Collapsible Architectural Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 border-r border-sidebar-border transition-[width] duration-200 ease-out lg:block",
          collapsed ? "w-16" : "w-60"
        )}
      >
        <div className="sticky top-0 h-screen overflow-hidden">
          {renderSidebarContent(collapsed, "desktop")}
        </div>
      </aside>

      {/* Mobile Accessible Drawer via Spectrum UI Sheet */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-64 p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>量化管理后台导航菜单</SheetTitle>
            <SheetDescription>切换量化管理后台功能模块</SheetDescription>
          </SheetHeader>
          {renderSidebarContent(false, "mobile", () => setMobileOpen(false))}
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
          <div className="flex min-w-0 items-center gap-2.5">
            {/* Mobile Drawer Trigger */}
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8 shrink-0 lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="打开导航侧边栏"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </Button>

            {/* Desktop Collapse / Expand Sidebar Trigger */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="hidden h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground lg:inline-flex"
                  onClick={toggleSidebar}
                  aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
                  aria-expanded={!collapsed}
                >
                  {collapsed ? (
                    <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                {collapsed ? "展开侧边栏 (⌘B)" : "收起侧边栏 (⌘B)"}
              </TooltipContent>
            </Tooltip>

            <Separator
              orientation="vertical"
              className="hidden h-4 lg:block"
            />

            {/* Live High-Liquidity Ticker Strip */}
            <div className="hidden items-center gap-2 overflow-hidden xl:flex">
              <Activity
                className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400"
                aria-hidden="true"
              />
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto py-1">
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
                      className="flex shrink-0 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2 py-1 text-xs shadow-2xs transition-colors hover:border-foreground/20"
                    >
                      <ExchangeLogo exchange={tk.exchange} size={15} />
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
              className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border border-border bg-muted/50 px-2.5 text-xs text-muted-foreground transition-[background-color,color,transform] duration-150 hover:bg-accent hover:text-foreground active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25"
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
                  交易所密钥保险箱
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push("/ai-lab")}>
                  <BrainCircuit className="mr-2 h-4 w-4" aria-hidden="true" />
                  AI 决策
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => router.push("/settings/ai-models")}
                >
                  <Bot className="mr-2 h-4 w-4" aria-hidden="true" />
                  AI 大模型接入配置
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

        <main id="main-content" className="min-w-0 flex-1 overflow-x-clip p-3.5 sm:p-5 md:p-6 lg:p-7">
          {children}
        </main>
      </div>
    </div>
  );
}
