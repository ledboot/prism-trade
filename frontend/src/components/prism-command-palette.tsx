"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Search,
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
  Sun,
  Moon,
  Laptop,
  Sparkles,
  CornerDownLeft,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/api";
import { toast } from "sonner";

export interface PrismCommandItem {
  id: string;
  title: string;
  description: string;
  category: "量化终端导航" | "快捷量化指令" | "界面外观主题";
  icon: React.ReactNode;
  action: () => void;
}

export function PrismCommandPalette({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const shouldReduceMotion = useReducedMotion();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const items: PrismCommandItem[] = useMemo(
    () => [
      {
        id: "nav-overview",
        title: "概览 (Portfolio Overview)",
        description: "查看六大交易所净值、K线指标与 AI 决策快照",
        category: "量化终端导航",
        icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />,
        action: () => router.push("/"),
      },
      {
        id: "nav-positions",
        title: "仓位与交易台 (Positions & Order Ticket)",
        description: "管理未平仓头寸、修改止盈止损、提交委托工单",
        category: "量化终端导航",
        icon: <Layers className="h-4 w-4" aria-hidden="true" />,
        action: () => router.push("/positions"),
      },
      {
        id: "nav-trades",
        title: "交易历史记录 (Trade Ledger)",
        description: "筛选全量成交记录并导出 CSV 审计报表",
        category: "量化终端导航",
        icon: <History className="h-4 w-4" aria-hidden="true" />,
        action: () => router.push("/trades"),
      },
      {
        id: "nav-pnl",
        title: "盈亏归因分析 (PnL Analytics)",
        description: "按交易所、策略、账户与多空维度拆解绩效",
        category: "量化终端导航",
        icon: <TrendingUp className="h-4 w-4" aria-hidden="true" />,
        action: () => router.push("/pnl"),
      },
      {
        id: "nav-accounts",
        title: "帐号管理 (Trading Accounts & Operators)",
        description: "配置 Binance/OKX/Upbit/Gate/Bybit/Bitget 席位与操作员",
        category: "量化终端导航",
        icon: <Wallet className="h-4 w-4" aria-hidden="true" />,
        action: () => router.push("/accounts"),
      },
      {
        id: "nav-apikeys",
        title: "交易所 API Key 保险箱 (AES-256 Vault)",
        description: "管理与校验六大交易所加密签名密钥",
        category: "量化终端导航",
        icon: <KeyRound className="h-4 w-4" aria-hidden="true" />,
        action: () => router.push("/api-keys"),
      },
      {
        id: "nav-risk",
        title: "帐号风控管理 (Risk Engine & Kill-Switch)",
        description: "配置杠杆、敞口、高流动性白名单与熔断规则",
        category: "量化终端导航",
        icon: <ShieldAlert className="h-4 w-4" aria-hidden="true" />,
        action: () => router.push("/risk"),
      },
      {
        id: "nav-strategies",
        title: "策略与参数进化 (Strategies & Versions)",
        description: "执行实时 AI 决策并查看参数版本迭代 Diff",
        category: "量化终端导航",
        icon: <Cpu className="h-4 w-4" aria-hidden="true" />,
        action: () => router.push("/strategies"),
      },
      {
        id: "nav-hft-macro",
        title: "高频套利 & 美股财报宏观台 (HFT · RTH · Macro)",
        description: "Crypto 跨所 Lead-Lag、CEX 美股盘中 RTH 做市套利、美股财报与宏观 AI 自动下单",
        category: "量化终端导航",
        icon: <Radar className="h-4 w-4" aria-hidden="true" />,
        action: () => router.push("/hft-macro"),
      },
      {
        id: "nav-ailab",
        title: "AI 决策 (AI Replay Lab)",
        description: "查看仓位复盘报告、自学习经验记忆库与 AI 交易决策追踪",
        category: "量化终端导航",
        icon: <BrainCircuit className="h-4 w-4" aria-hidden="true" />,
        action: () => router.push("/ai-lab"),
      },
      {
        id: "nav-settings-ai-models",
        title: "设置 · AI 大模型接入配置 (AI Model Providers)",
        description: "管理 Gemini 4、Antigravity、DeepSeek、Claude、OpenAI 推理端点与默认模型",
        category: "量化终端导航",
        icon: <Settings className="h-4 w-4" aria-hidden="true" />,
        action: () => router.push("/settings/ai-models"),
      },
      {
        id: "act-replay",
        title: "立即触发仓位回放与策略自学习进化",
        description: "扫描最新仓位 MFE/MAE 并提炼经验规则写入记忆库",
        category: "快捷量化指令",
        icon: <Sparkles className="h-4 w-4 text-sky-500" aria-hidden="true" />,
        action: async () => {
          toast.promise(
            apiFetch<{ overall_grade: string; lessons_extracted: number }>(
              "/ai/replays/trigger",
              { method: "POST", body: JSON.stringify({}) }
            ),
            {
              loading: "正在回放最新仓位并提炼自学习经验…",
              success: (rep) =>
                `回放完成（评级 ${rep.overall_grade}），新增 ${rep.lessons_extracted} 条经验规则`,
              error: (e) => e.message,
            }
          );
        },
      },
      {
        id: "theme-light",
        title: "切换为浅色模式 (Light Theme)",
        description: "高对比度白底纸面视觉风格",
        category: "界面外观主题",
        icon: <Sun className="h-4 w-4" aria-hidden="true" />,
        action: () => setTheme("light"),
      },
      {
        id: "theme-dark",
        title: "切换为深色模式 (Dark Theme)",
        description: "低眩光深空黑曜石盘面风格",
        category: "界面外观主题",
        icon: <Moon className="h-4 w-4" aria-hidden="true" />,
        action: () => setTheme("dark"),
      },
      {
        id: "theme-system",
        title: "跟随系统外观 (System Theme)",
        description: "自动同步操作系统日夜模式",
        category: "界面外观主题",
        icon: <Laptop className="h-4 w-4" aria-hidden="true" />,
        action: () => setTheme("system"),
      },
    ],
    [router, setTheme]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [isOpen]);

  const execute = useCallback(
    (item?: PrismCommandItem) => {
      if (!item) return;
      onClose();
      item.action();
    },
    [onClose]
  );

  useEffect(() => {
    if (!isOpen) return;
    itemRefs.current[selectedIndex]?.scrollIntoView({ block: "nearest" });
  }, [isOpen, selectedIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((p) => (filtered.length ? (p + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((p) =>
          filtered.length ? (p - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === "Enter") {
        e.preventDefault();
        execute(filtered[selectedIndex]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, filtered, selectedIndex, execute, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[13vh]"
          role="dialog"
          aria-modal="true"
          aria-label="全局快捷命令面板"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
          />

          <motion.div
            initial={
              shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -8 }
            }
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={
              shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: -6 }
            }
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl"
          >
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索页面、交易所、AI 复盘指令或主题切换…"
                aria-label="命令搜索输入框"
                className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                ESC
              </kbd>
            </div>

            <div
              role="listbox"
              aria-label="快捷指令列表"
              className="max-h-[380px] overflow-y-auto overscroll-contain p-2"
            >
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground">
                  未找到匹配的命令或模块…
                </div>
              ) : (
                filtered.map((item, idx) => {
                  const active = idx === selectedIndex;
                  return (
                    <button
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => execute(item)}
                      className={cn(
                        "flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25",
                        active
                          ? "bg-accent text-accent-foreground"
                          : "text-foreground/85 hover:bg-accent/60"
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
                          {item.icon}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-foreground">
                            {item.title}
                          </div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {item.description}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="hidden rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline">
                          {item.category}
                        </span>
                        {active && (
                          <CornerDownLeft
                            className="h-3.5 w-3.5 text-muted-foreground"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
