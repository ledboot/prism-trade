import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Prism Trade | 多交易所 AI 量化交易与自学习管理平台",
  description:
    "支持 Binance、OKX、Upbit、Gate.io、Bybit、Bitget 的 AI 量化交易决策、风控管理、仓位定期回放与策略持续自学习系统",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN" className="dark">
      <body className="antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
