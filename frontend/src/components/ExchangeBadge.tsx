"use client";

import React from "react";
import { getExchangeMeta } from "@/lib/api";
import { useTheme } from "./ThemeProvider";

export function ExchangeBadge({
  exchange,
  size = "sm",
}: {
  exchange: string;
  size?: "xs" | "sm";
}) {
  const { theme } = useTheme();
  const meta = getExchangeMeta(exchange);
  const pad = size === "xs" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-xs";
  const dotColor =
    theme === "light" && meta.id === "okx"
      ? "#334155"
      : theme === "light" && meta.id === "binance"
      ? "#d97706"
      : meta.color;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border font-medium ${pad} ${meta.bgClass}`}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: dotColor }}
      />
      {meta.name}
    </span>
  );
}
