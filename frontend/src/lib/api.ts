import { ExchangeId } from "./types";

export const EXCHANGES: {
  id: ExchangeId;
  name: string;
  short: string;
  color: string;
  bgClass: string;
  needsPassphrase: boolean;
}[] = [
  {
    id: "binance",
    name: "Binance",
    short: "BN",
    color: "#F0B90B",
    bgClass:
      "bg-amber-500/10 text-amber-700 border-amber-500/25 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
    needsPassphrase: false,
  },
  {
    id: "okx",
    name: "OKX",
    short: "OKX",
    color: "#71717A",
    bgClass:
      "bg-zinc-500/10 text-zinc-800 border-zinc-500/25 dark:bg-zinc-400/15 dark:text-zinc-200 dark:border-zinc-400/30",
    needsPassphrase: true,
  },
  {
    id: "upbit",
    name: "Upbit",
    short: "UP",
    color: "#0284C7",
    bgClass:
      "bg-sky-500/10 text-sky-700 border-sky-500/25 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30",
    needsPassphrase: false,
  },
  {
    id: "gate",
    name: "Gate.io",
    short: "GT",
    color: "#6366F1",
    bgClass:
      "bg-indigo-500/10 text-indigo-700 border-indigo-500/25 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30",
    needsPassphrase: false,
  },
  {
    id: "bybit",
    name: "Bybit",
    short: "BB",
    color: "#EA580C",
    bgClass:
      "bg-orange-500/10 text-orange-700 border-orange-500/25 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30",
    needsPassphrase: false,
  },
  {
    id: "bitget",
    name: "Bitget",
    short: "BG",
    color: "#0D9488",
    bgClass:
      "bg-teal-500/10 text-teal-700 border-teal-500/25 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/30",
    needsPassphrase: true,
  },
];

export function getExchangeMeta(ex: string) {
  const found = EXCHANGES.find((e) => e.id === ex?.toLowerCase());
  return (
    found || {
      id: "binance" as ExchangeId,
      name: ex?.toUpperCase() || "MULTI",
      short: ex?.slice(0, 3).toUpperCase() || "CEX",
      color: "#71717A",
      bgClass:
        "bg-muted text-muted-foreground border-border",
      needsPassphrase: false,
    }
  );
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("prism_token");
}

export function setToken(token: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem("prism_token", token);
}

export function clearToken() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("prism_token");
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
    credentials: "include",
    cache: "no-store",
  });

  if (res.status === 401 && typeof window !== "undefined") {
    if (!window.location.pathname.startsWith("/login")) {
      clearToken();
      window.location.href = "/login";
    }
    throw new Error("登录状态已失效，请重新登录");
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export function formatUSD(val?: number | null, showSign = false): string {
  const n = Number(val || 0);
  const abs = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (n < 0) return `-$${abs}`;
  if (showSign && n > 0) return `+$${abs}`;
  return `$${abs}`;
}

export function formatPrice(val?: number | null): string {
  const n = Number(val || 0);
  if (Math.abs(n) >= 1000) {
    return n.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (Math.abs(n) >= 1) {
    return n.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    });
  }
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 4,
    maximumFractionDigits: 6,
  });
}

export function formatPct(val?: number | null, showSign = true): string {
  const n = Number(val || 0);
  const s = n.toFixed(2) + "%";
  if (showSign && n > 0) return `+${s}`;
  return s;
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function formatDuration(totalSeconds?: number | null): string {
  if (totalSeconds === undefined || totalSeconds === null || Number.isNaN(totalSeconds)) {
    return "-";
  }
  const secs = Math.max(0, Math.floor(totalSeconds));
  if (secs < 60) return `${secs}秒`;
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  const remSecs = secs % 60;
  if (days > 0) {
    if (hours > 0 && minutes > 0) return `${days}天${hours}小时${minutes}分`;
    if (hours > 0) return `${days}天${hours}小时`;
    if (minutes > 0) return `${days}天${minutes}分`;
    return `${days}天`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}小时${minutes}分` : `${hours}小时`;
  }
  return remSecs > 0 ? `${minutes}分${remSecs}秒` : `${minutes}分`;
}

export function regimeLabel(regime: string): { text: string; cls: string } {
  switch (regime) {
    case "trending_up":
      return {
        text: "多头趋势",
        cls: "bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
      };
    case "trending_down":
      return {
        text: "空头趋势",
        cls: "bg-rose-500/10 text-rose-700 border-rose-500/25 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30",
      };
    case "high_volatility":
      return {
        text: "高波动剧震",
        cls: "bg-amber-500/10 text-amber-700 border-amber-500/25 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
      };
    default:
      return {
        text: "区间震荡",
        cls: "bg-sky-500/10 text-sky-700 border-sky-500/25 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30",
      };
  }
}
