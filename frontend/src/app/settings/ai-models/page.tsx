"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Bot,
  CheckCircle2,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { apiFetch, formatDateTime } from "@/lib/api";
import { AIProvider } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AnimatedSwitch } from "@/components/spectrumui/animated-switch";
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
import { Skeleton } from "@/components/ui/skeleton";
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

const PROVIDER_PRESETS: Record<
  string,
  { name: string; base_url: string; model_name: string }
> = {
  gemini: {
    name: "Google Gemini 4 量化推理模型",
    base_url: "https://generativelanguage.googleapis.com/v1beta",
    model_name: "gemini-4-hydrogen",
  },
  deepseek: {
    name: "DeepSeek 量化推理模型",
    base_url: "https://api.deepseek.com/v1",
    model_name: "deepseek-chat",
  },
  anthropic: {
    name: "Anthropic Claude 量化推理模型",
    base_url: "https://api.anthropic.com",
    model_name: "claude-3-7-sonnet-latest",
  },
  openai: {
    name: "OpenAI 兼容推理模型",
    base_url: "https://api.openai.com/v1",
    model_name: "gpt-4o-mini",
  },
  custom: {
    name: "Antigravity 本机订阅额度桥接 (agy CLI)",
    base_url: "http://host.docker.internal:8090/v1",
    model_name: "gemini-4-hydrogen-low",
  },
};

const PROVIDER_TYPE_LABELS: Record<AIProvider["provider_type"], string> = {
  ensemble: "内置集成引擎",
  openai: "OpenAI 兼容",
  deepseek: "DeepSeek",
  anthropic: "Anthropic Claude",
  gemini: "Google Gemini",
  custom: "自定义 / 桥接",
};

const GEMINI_QUICK_MODELS = [
  "gemini-4-hydrogen",
  "gemini-4-carbon",
  "gemini-4-neon",
  "gemini-3.8-flash",
];

const ANTIGRAVITY_QUICK_MODELS = [
  "gemini-4-hydrogen-low",
  "gemini-4-carbon-high",
  "gemini-4-neon-high",
  "claude-sonnet-5-5-high",
];

interface ProviderFormState {
  id: string;
  name: string;
  provider_type: AIProvider["provider_type"];
  base_url: string;
  model_name: string;
  api_key: string;
  temperature: number;
  max_tokens: number;
  is_default: boolean;
  enabled: boolean;
}

const DEFAULT_FORM: ProviderFormState = {
  id: "",
  name: "DeepSeek / OpenAI 量化推理模型",
  provider_type: "openai",
  base_url: "https://api.openai.com/v1",
  model_name: "gpt-4o-mini",
  api_key: "",
  temperature: 0.2,
  max_tokens: 2048,
  is_default: true,
  enabled: true,
};

export default function AIModelSettingsPage() {
  const [providers, setProviders] = useState<AIProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [showProvModal, setShowProvModal] = useState(false);
  const [provForm, setProvForm] = useState<ProviderFormState>(DEFAULT_FORM);

  const loadProviders = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    try {
      const list = await apiFetch<AIProvider[]>("/ai/providers");
      setProviders(list);
    } catch (e) {
      toast.error((e as Error).message || "加载 AI 大模型配置失败");
    } finally {
      setLoading(false);
      if (isManualRefresh) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadProviders();
  }, [loadProviders]);

  const openCreateModal = () => {
    setProvForm({
      ...DEFAULT_FORM,
      is_default: providers.length === 0,
    });
    setShowProvModal(true);
  };

  const openEditModal = (p: AIProvider) => {
    setProvForm({
      id: p.id,
      name: p.name,
      provider_type: p.provider_type,
      base_url: p.base_url || "",
      model_name: p.model_name,
      api_key: "",
      temperature: p.temperature ?? 0.2,
      max_tokens: p.max_tokens || 2048,
      is_default: p.is_default,
      enabled: p.enabled,
    });
    setShowProvModal(true);
  };

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const payload = {
        ...(provForm.id ? { id: provForm.id } : {}),
        name: provForm.name.trim(),
        provider_type: provForm.provider_type,
        base_url: provForm.base_url.trim(),
        model_name: provForm.model_name.trim(),
        api_key: provForm.api_key.trim(),
        temperature: Number.isFinite(provForm.temperature)
          ? provForm.temperature
          : 0.2,
        max_tokens: Number.isFinite(provForm.max_tokens)
          ? Math.max(256, Math.round(provForm.max_tokens))
          : 2048,
        is_default: provForm.is_default,
        enabled: provForm.is_default ? true : provForm.enabled,
      };
      await apiFetch("/ai/providers", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setShowProvModal(false);
      toast.success(
        provForm.id
          ? "AI 大模型配置已更新并加密保存"
          : "AI 大模型推理端点配置已加密保存"
      );
      loadProviders();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefaultProvider = async (
    p: AIProvider,
    nextModel?: string
  ) => {
    try {
      await apiFetch("/ai/providers", {
        method: "POST",
        body: JSON.stringify({
          ...p,
          model_name: nextModel || p.model_name,
          is_default: true,
          enabled: true,
        }),
      });
      toast.success(
        `已切换默认 AI 引擎为：${p.name} (${nextModel || p.model_name})`
      );
      loadProviders();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleTestProvider = async (id: string) => {
    setTestingId(id);
    const toastId = toast.loading("正在向 AI 推理网关发送连通性与延迟探针…");
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(
        `/ai/providers/${id}/test`,
        {
          method: "POST",
        }
      );
      loadProviders();
      if (res.ok) {
        toast.success(res.message, { id: toastId });
      } else {
        toast.error(res.message, { id: toastId });
      }
    } catch (err) {
      toast.error((err as Error).message, { id: toastId });
    } finally {
      setTestingId(null);
    }
  };

  const handleDeleteProvider = async (p: AIProvider) => {
    try {
      await apiFetch(`/ai/providers/${p.id}`, { method: "DELETE" });
      toast.success(`已移除 AI 大模型配置：${p.name}`);
      loadProviders();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const defaultProvider = providers.find((p) => p.is_default);
  const enabledCount = providers.filter((p) => p.enabled).length;
  const isEditing = Boolean(provForm.id);

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">
            AI 大模型接入配置
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            统一管理量化决策、仓位回放复盘与美股财报宏观分析所调用的大模型推理端点，支持
            Gemini 4、Antigravity、DeepSeek、Claude 与 OpenAI 兼容网关
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadProviders(true)}
            disabled={refreshing}
            className="gap-1.5 text-xs"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
              aria-hidden="true"
            />
            刷新列表
          </Button>
          <Button
            size="sm"
            onClick={openCreateModal}
            className="gap-1.5 text-xs"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            接入外部 AI 大模型
          </Button>
        </div>
      </div>

      {/* Overview Strip */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
        <Card className="shadow-2xs">
          <CardContent className="flex items-start justify-between gap-3 p-4">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-muted-foreground">
                当前默认主引擎
              </div>
              <div className="mt-1 truncate text-sm font-bold text-foreground">
                {defaultProvider ? defaultProvider.name : "未设置默认引擎"}
              </div>
              <div className="mt-0.5 truncate font-mono text-[11px] text-sky-600 dark:text-sky-400">
                {defaultProvider ? defaultProvider.model_name : "请指定一个默认模型"}
              </div>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/50 text-sky-600 dark:text-sky-400">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-2xs">
          <CardContent className="flex items-start justify-between gap-3 p-4">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-muted-foreground">
                已配置推理端点
              </div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-foreground">
                {providers.length}
                <span className="ml-1.5 font-sans text-xs font-normal text-muted-foreground">
                  个端点（{enabledCount} 个已启用）
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                支持一键切换默认模型与延迟探针校验
              </div>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/50 text-indigo-600 dark:text-indigo-400">
              <Server className="h-4 w-4" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-2xs">
          <CardContent className="flex items-start justify-between gap-3 p-4">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-muted-foreground">
                密钥安全托管
              </div>
              <div className="mt-1 text-sm font-bold text-foreground">
                AES-256-GCM 密封加密
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                API Key 仅服务端解密调用，前端全程脱敏展示
              </div>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/50 text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Providers Grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[0, 1].map((idx) => (
            <Card key={idx} className="shadow-2xs">
              <CardHeader className="space-y-2 pb-3">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-5 w-52" />
                <Skeleton className="h-3.5 w-44" />
              </CardHeader>
              <CardContent className="pb-4">
                <Skeleton className="h-24 w-full rounded-xl" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : providers.length === 0 ? (
        <Card className="border-dashed shadow-2xs">
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-border bg-muted/50 text-muted-foreground">
              <Bot className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="mt-3 text-sm font-semibold text-foreground">
              尚未配置 AI 大模型推理端点
            </h2>
            <p className="mt-1 max-w-md text-xs text-muted-foreground">
              添加 Google Gemini 4、Antigravity 桥接、DeepSeek、Claude 或 OpenAI
              兼容端点，用于驱动实时策略决策与定期仓位复盘。
            </p>
            <Button
              size="sm"
              onClick={openCreateModal}
              className="mt-4 gap-1.5 text-xs"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              立即接入 AI 大模型
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {providers.map((p) => (
            <Card
              key={p.id}
              className={cn(
                "flex flex-col justify-between shadow-2xs transition-colors",
                p.is_default && "border-emerald-500/35",
                !p.enabled && "opacity-70"
              )}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant="secondary"
                        className="font-mono text-[10px] uppercase"
                      >
                        {PROVIDER_TYPE_LABELS[p.provider_type] ||
                          p.provider_type}
                      </Badge>
                      {p.is_default && (
                        <Badge
                          variant="outline"
                          className="border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
                        >
                          默认主引擎
                        </Badge>
                      )}
                      {!p.enabled && (
                        <Badge
                          variant="outline"
                          className="border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                        >
                          已停用
                        </Badge>
                      )}
                    </div>
                    <CardTitle className="mt-2.5 text-sm font-bold">
                      {p.name}
                    </CardTitle>
                    <div className="mt-1 font-mono text-xs text-muted-foreground tabular-nums">
                      Model: {p.model_name} · Temp: {p.temperature} · Max:{" "}
                      {p.max_tokens || 2048}
                    </div>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 pb-4 text-xs">
                {p.base_url?.includes(":8090") && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">
                      Antigravity 模型秒切:
                    </span>
                    {ANTIGRAVITY_QUICK_MODELS.map((m) => (
                      <button
                        type="button"
                        key={m}
                        onClick={() => handleSetDefaultProvider(p, m)}
                        className={cn(
                          "cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25",
                          p.model_name === m
                            ? "border-foreground bg-foreground text-background"
                            : "border-border bg-muted/50 text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-1.5 rounded-xl border border-border bg-muted/35 p-3 text-[11px] text-muted-foreground">
                  <div className="font-mono break-all">
                    Endpoint: {p.base_url || "内置本地推理"}
                  </div>
                  <div className="font-mono">
                    API Key: {p.api_key_masked || "内置免密钥 / 未填写"}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <span className="font-medium text-sky-700 dark:text-sky-300">
                      状态：{p.status_msg || "已配置"}
                    </span>
                    {p.last_tested_at && (
                      <span className="font-mono text-[10px] tabular-nums opacity-80">
                        最近检测：{formatDateTime(p.last_tested_at)}
                      </span>
                    )}
                  </div>
                </div>
              </CardContent>

              <CardFooter className="flex flex-wrap items-center justify-end gap-2 border-t border-border/80 py-3.5">
                {!p.is_default && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => handleSetDefaultProvider(p)}
                  >
                    设为默认
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1 text-xs"
                  onClick={() => openEditModal(p)}
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  编辑
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1 text-xs"
                  disabled={testingId === p.id}
                  onClick={() => handleTestProvider(p.id)}
                >
                  {testingId === p.id ? (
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
                  测试连通性
                </Button>
                {!p.is_default && p.provider_type !== "ensemble" && (
                  <HoldToConfirmButton
                    size="sm"
                    duration={1000}
                    label="长按删除"
                    confirmedLabel="已删除"
                    onConfirm={() => handleDeleteProvider(p)}
                  />
                )}
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      {/* Provider Add / Edit Dialog */}
      <Dialog open={showProvModal} onOpenChange={setShowProvModal}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {isEditing ? "编辑 AI 大模型推理端点" : "配置 AI 大模型推理端点"}
            </DialogTitle>
            <DialogDescription>
              支持 Google Gemini 4、Antigravity 本机订阅额度桥接、OpenAI、DeepSeek
              与 Claude。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveProvider} className="space-y-5 text-xs">
            <div>
              <Label htmlFor="pv-name">配置名称</Label>
              <Input
                id="pv-name"
                value={provForm.name}
                onChange={(e) =>
                  setProvForm({ ...provForm, name: e.target.value })
                }
                placeholder="例如：DeepSeek 量化决策主模型"
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pv-type">接口协议类型</Label>
                <Select
                  value={provForm.provider_type}
                  disabled={provForm.provider_type === "ensemble"}
                  onValueChange={(pt) => {
                    const nextType = pt as AIProvider["provider_type"];
                    const preset = PROVIDER_PRESETS[nextType];
                    setProvForm((prev) => ({
                      ...prev,
                      provider_type: nextType,
                      ...(!isEditing && preset ? preset : {}),
                      ...(!isEditing && nextType === "custom"
                        ? { api_key: "prism-agy-local-bridge-2026" }
                        : {}),
                    }));
                  }}
                >
                  <SelectTrigger id="pv-type" className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {provForm.provider_type === "ensemble" && (
                      <SelectItem value="ensemble" className="text-xs">
                        内置量化集成引擎 (ensemble)
                      </SelectItem>
                    )}
                    <SelectItem value="openai" className="text-xs">
                      OpenAI 兼容接口
                    </SelectItem>
                    <SelectItem value="deepseek" className="text-xs">
                      DeepSeek
                    </SelectItem>
                    <SelectItem value="anthropic" className="text-xs">
                      Anthropic Claude
                    </SelectItem>
                    <SelectItem value="gemini" className="text-xs">
                      Google Gemini (API Key)
                    </SelectItem>
                    <SelectItem value="custom" className="text-xs">
                      Antigravity 订阅额度 / 本地端点
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pv-model">模型标识</Label>
                <Input
                  id="pv-model"
                  value={provForm.model_name}
                  onChange={(e) =>
                    setProvForm({ ...provForm, model_name: e.target.value })
                  }
                  className="font-mono"
                  required
                />
                {provForm.provider_type === "gemini" && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {GEMINI_QUICK_MODELS.map((m) => (
                      <button
                        type="button"
                        key={m}
                        onClick={() =>
                          setProvForm({ ...provForm, model_name: m })
                        }
                        className={cn(
                          "cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25",
                          provForm.model_name === m
                            ? "border-foreground bg-foreground text-background"
                            : "border-border bg-muted text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
                {provForm.provider_type === "custom" && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {ANTIGRAVITY_QUICK_MODELS.map((m) => (
                      <button
                        type="button"
                        key={m}
                        onClick={() =>
                          setProvForm({ ...provForm, model_name: m })
                        }
                        className={cn(
                          "cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/25",
                          provForm.model_name === m
                            ? "border-foreground bg-foreground text-background"
                            : "border-border bg-muted text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pv-url">API Base URL</Label>
              <Input
                id="pv-url"
                value={provForm.base_url}
                onChange={(e) =>
                  setProvForm({ ...provForm, base_url: e.target.value })
                }
                placeholder="https://api.openai.com/v1"
                className="font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pv-key">API Key（AES-256-GCM 加密存储）</Label>
              <Input
                id="pv-key"
                type="password"
                autoComplete="new-password"
                value={provForm.api_key}
                onChange={(e) =>
                  setProvForm({ ...provForm, api_key: e.target.value })
                }
                placeholder={
                  isEditing
                    ? "留空则保持当前已加密保存的 API Key 不变"
                    : "输入厂商 API Key（本地内置引擎可留空）"
                }
                className="font-mono"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pv-temp">采样温度 (Temperature)</Label>
                <Input
                  id="pv-temp"
                  type="number"
                  min={0}
                  max={2}
                  step={0.05}
                  value={provForm.temperature}
                  onChange={(e) =>
                    setProvForm({
                      ...provForm,
                      temperature: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pv-max-tokens">最大输出 Token</Label>
                <Input
                  id="pv-max-tokens"
                  type="number"
                  min={256}
                  max={32768}
                  step={256}
                  value={provForm.max_tokens}
                  onChange={(e) =>
                    setProvForm({
                      ...provForm,
                      max_tokens: parseInt(e.target.value, 10) || 2048,
                    })
                  }
                  className="font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <div className="flex items-center gap-2.5">
                <AnimatedSwitch
                  size="sm"
                  checked={provForm.is_default}
                  onCheckedChange={(checked) =>
                    setProvForm({
                      ...provForm,
                      is_default: checked,
                      enabled: checked ? true : provForm.enabled,
                    })
                  }
                  label="设为全局默认 AI 决策与复盘模型"
                />
                <span className="text-xs text-foreground">
                  设为全局默认 AI 决策与复盘模型
                </span>
              </div>

              {isEditing && !provForm.is_default && (
                <div className="flex items-center gap-2.5">
                  <AnimatedSwitch
                    size="sm"
                    checked={provForm.enabled}
                    onCheckedChange={(checked) =>
                      setProvForm({ ...provForm, enabled: checked })
                    }
                    label="启用该推理端点"
                  />
                  <span className="text-xs text-foreground">启用该推理端点</span>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowProvModal(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "保存中…" : "保存配置"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
