"use client";

import React from "react";
import { cn } from "@/lib/utils";

export function ExchangeLogo({
  exchange,
  size = 16,
  className,
}: {
  exchange: string;
  size?: number;
  className?: string;
}) {
  const id = exchange?.toLowerCase();

  switch (id) {
    case "binance":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={cn("shrink-0", className)}
        >
          <rect width="24" height="24" rx="6" fill="#181A20" />
          <path
            d="M12 3.4L17.2 8.6L15.1 10.7L12 7.6L8.9 10.7L6.8 8.6L12 3.4Z"
            fill="#F0B90B"
          />
          <path
            d="M12 20.6L6.8 15.4L8.9 13.3L12 16.4L15.1 13.3L17.2 15.4L12 20.6Z"
            fill="#F0B90B"
          />
          <path
            d="M5.5 9.9L7.6 12L5.5 14.1L3.4 12L5.5 9.9Z"
            fill="#F0B90B"
          />
          <path
            d="M18.5 9.9L20.6 12L18.5 14.1L16.4 12L18.5 9.9Z"
            fill="#F0B90B"
          />
          <path
            d="M12 9.8L14.2 12L12 14.2L9.8 12L12 9.8Z"
            fill="#F0B90B"
          />
        </svg>
      );

    case "okx":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={cn("shrink-0", className)}
        >
          <rect
            width="24"
            height="24"
            rx="6"
            className="fill-zinc-900 dark:fill-zinc-100"
          />
          <g className="fill-white dark:fill-zinc-950">
            <rect x="4.5" y="4.5" width="5" height="5" rx="0.6" />
            <rect x="14.5" y="4.5" width="5" height="5" rx="0.6" />
            <rect x="9.5" y="9.5" width="5" height="5" rx="0.6" />
            <rect x="4.5" y="14.5" width="5" height="5" rx="0.6" />
            <rect x="14.5" y="14.5" width="5" height="5" rx="0.6" />
          </g>
        </svg>
      );

    case "upbit":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={cn("shrink-0", className)}
        >
          <rect width="24" height="24" rx="6" fill="#093687" />
          <path
            d="M6.8 6.8V13.4C6.8 16.1 8.8 18 11.4 18C14 18 16 16.1 16 13.4V9.4"
            stroke="#FFFFFF"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            d="M13.3 11.2L16 7.8L18.7 11.2"
            stroke="#38BDF8"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "gate":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={cn("shrink-0", className)}
        >
          <rect width="24" height="24" rx="6" fill="#EEF2FF" className="dark:fill-[#131B3A]" />
          {/* 3/4 Gate Blue Ring */}
          <path
            d="M12 4.5A7.5 7.5 0 1 0 19.5 12H15.8A3.8 3.8 0 1 1 12 8.2V4.5Z"
            fill="#2354E6"
          />
          {/* Top-right Mint Accent Block */}
          <path d="M12 8.2H19.5V12H12V8.2Z" fill="#17E6A1" />
        </svg>
      );

    case "bybit":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={cn("shrink-0", className)}
        >
          <rect width="24" height="24" rx="6" fill="#17181E" />
          <path
            d="M5.5 6.5H11C12.8 6.5 14 7.5 14 9.1C14 10.2 13.3 11.1 12.3 11.5C13.6 11.9 14.4 12.9 14.4 14.3C14.4 16.2 13 17.5 10.9 17.5H5.5V6.5ZM8.1 8.6V10.8H10.5C11.2 10.8 11.6 10.3 11.6 9.7C11.6 9 11.2 8.6 10.5 8.6H8.1ZM8.1 12.8V15.3H10.7C11.5 15.3 12 14.8 12 14.1C12 13.3 11.5 12.8 10.7 12.8H8.1Z"
            fill="#FFFFFF"
          />
          <rect x="16.2" y="6.5" width="2.6" height="11" rx="1.2" fill="#F7A600" />
        </svg>
      );

    case "bitget":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={cn("shrink-0", className)}
        >
          <rect width="24" height="24" rx="6" fill="#00F0FF" />
          <path
            d="M11.3 5.5L5.8 11L11.3 16.5H8.1L4 12.4C3.4 11.8 3.4 10.9 4 10.3L8.8 5.5H11.3Z"
            fill="#0D1117"
          />
          <path
            d="M12.7 18.5L18.2 13L12.7 7.5H15.9L20 11.6C20.6 12.2 20.6 13.1 20 13.7L15.2 18.5H12.7Z"
            fill="#0D1117"
          />
        </svg>
      );

    default:
      return (
        <span
          aria-hidden="true"
          style={{ width: size, height: size }}
          className={cn(
            "inline-flex shrink-0 items-center justify-center rounded bg-muted font-mono text-[9px] font-bold text-muted-foreground",
            className
          )}
        >
          {exchange?.slice(0, 2).toUpperCase() || "EX"}
        </span>
      );
  }
}
