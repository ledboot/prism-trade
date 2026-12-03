"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  BrainCircuit,
  Lock,
  ShieldCheck,
  ArrowRight,
  AlertCircle,
  Eye,
  EyeOff,
} from "lucide-react";
import { setToken, EXCHANGES } from "@/lib/api";
import { ThemeToggle } from "@/components/theme-toggle";
import { ExchangeBadge } from "@/components/ExchangeBadge";
import { BeamCard } from "@/components/spectrumui/beam-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("prism2026!");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "登录失败");
      }
      setToken(data.token);
      toast.success("欢迎回来，已进入 Prism Trade 量化控制中枢");
      router.replace("/");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-4">
      {/* Subtle Architectural Grid Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-grid-zinc-500/10 [mask-image:radial-gradient(ellipse_at_center,black_38%,transparent_82%)] dark:bg-grid-zinc-400/10"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-36 left-1/2 h-80 w-[34rem] -translate-x-1/2 rounded-full bg-sky-500/10 blur-3xl dark:bg-sky-500/15"
      />

      {/* Top-Right Spectrum UI Theme Switcher */}
      <div className="absolute right-5 top-5 z-20">
        <ThemeToggle />
      </div>

      <div className="relative z-10 w-full max-w-[440px] animate-fade-up">
        <BeamCard
          size="md"
          colorVariant="ocean"
          eyebrow="PRISM TRADE QUANT OS · V2.0"
          className="p-7 shadow-xl sm:p-8"
        >
          <div className="mt-1 flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-foreground text-background shadow-sm">
              <BrainCircuit className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-foreground">
                Prism Trade 量化管理后台
              </h1>
              <p className="mt-0.5 text-xs text-muted-foreground">
                多交易所 AI 实时决策 · 风控熔断 · 仓位回放自学习系统
              </p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-1.5">
            {EXCHANGES.map((cex) => (
              <ExchangeBadge key={cex.id} exchange={cex.id} size="xs" />
            ))}
          </div>

          {error && (
            <Alert variant="destructive" className="mt-5 py-2.5">
              <AlertCircle className="h-4 w-4" aria-hidden="true" />
              <AlertDescription className="text-xs">{error}</AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <Label htmlFor="login-username" className="text-xs">
                管理员帐号
              </Label>
              <Input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="输入管理员用户名…"
                required
              />
            </div>

            <div>
              <Label htmlFor="login-password" className="text-xs">
                登录密码
              </Label>
              <div className="relative">
                <Input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="输入安全口令…"
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="mt-2 h-10 w-full gap-2 font-semibold"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              {loading ? "正在验证身份…" : "登录量化管理后台"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>

          <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-border bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
            <div>
              默认初始管理员帐号：
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                admin
              </code>{" "}
              /{" "}
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                prism2026!
              </code>
              。交易所 API Key 全程经 AES-256-GCM 静态加密存储。
            </div>
          </div>
        </BeamCard>
      </div>
    </div>
  );
}
