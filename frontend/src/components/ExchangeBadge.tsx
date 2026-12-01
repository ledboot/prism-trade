"use client";

import React from "react";
import { useTheme } from "next-themes";
import { getExchangeMeta } from "@/lib/api";
import { cn } from "@/lib/utils";

export function ExchangeBadge({
  exchange,
  size = "sm",
  className,
}: {
  exchange: string;
  size?: "xs" | "sm";
  className?: string;
}) {
  const { resolvedTheme } = useTheme();
  const meta = getExchangeMeta(exchange);
  const pad =
    size === "xs"
      ? "px-1.5 py-0.5 text-[10px] leading-tight"
      : "px-2 py-0.5 text-xs leading-tight";
  const isLight = resolvedTheme === "light";
  const dotColor =
    isLight && meta.id === "okx"
      ? "#27272a"
      : !isLight && meta.id === "okx"
      ? "#e4e4e7"
      : isLight && meta.id === "binance"
      ? "#d97706"
      : meta.color;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border font-medium tracking-tight transition-colors",
        pad,
        meta.bgClass,
        className
      )}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: dotColor }}
      />
      {meta.name}
    </span>
  );
}
