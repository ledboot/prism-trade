import React from "react";
import { getExchangeMeta } from "@/lib/api";

export function ExchangeBadge({
  exchange,
  size = "sm",
}: {
  exchange: string;
  size?: "xs" | "sm";
}) {
  const meta = getExchangeMeta(exchange);
  const pad = size === "xs" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-xs";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border font-medium ${pad} ${meta.bgClass}`}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: meta.color }}
      />
      {meta.name}
    </span>
  );
}
