"use client";

import React from "react";
import { getExchangeMeta } from "@/lib/api";
import { cn } from "@/lib/utils";
import { ExchangeLogo } from "@/components/ExchangeLogo";

export function ExchangeBadge({
  exchange,
  size = "sm",
  className,
}: {
  exchange: string;
  size?: "xs" | "sm";
  className?: string;
}) {
  const meta = getExchangeMeta(exchange);
  const pad =
    size === "xs"
      ? "pl-1 pr-1.5 py-0.5 text-[10px] leading-tight"
      : "pl-1.5 pr-2 py-0.5 text-xs leading-tight";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border font-medium tracking-tight transition-colors",
        pad,
        meta.bgClass,
        className
      )}
    >
      <ExchangeLogo exchange={exchange} size={size === "xs" ? 13 : 15} />
      {meta.name}
    </span>
  );
}
