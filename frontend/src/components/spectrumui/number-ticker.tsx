/**
 * Spectrum UI — NumberTicker
 *
 * Mechanical rolling-digit odometer counter adapted from Spectrum UI's
 * `components/motion/number-ticker.tsx` for Framer Motion, with decimal,
 * sign, prefix/suffix, and reduced-motion support.
 */

"use client";

import React, { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

const DIGIT_HEIGHT_EM = 1.12;
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export interface NumberTickerProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  showPlusSign?: boolean;
  duration?: number;
  stagger?: number;
  className?: string;
}

export function NumberTicker({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  showPlusSign = false,
  duration = 0.65,
  stagger = 0.03,
  className,
}: NumberTickerProps) {
  const num = Number(value || 0);
  const absFormatted = useMemo(
    () =>
      Math.abs(num).toLocaleString("en-US", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }),
    [num, decimals],
  );

  const sign = num < 0 ? "-" : showPlusSign && num > 0 ? "+" : "";
  const fullPrefix = `${sign}${prefix}`;
  const glyphs = useMemo(() => {
    const chars = absFormatted.split("");
    return chars.map((char, i) => ({
      char,
      id: `g-${chars.length - 1 - i}`,
    }));
  }, [absFormatted]);

  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (entered) return;
    const t = window.setTimeout(
      () => setEntered(true),
      (duration + glyphs.length * stagger) * 1000,
    );
    return () => window.clearTimeout(t);
  }, [entered, duration, stagger, glyphs.length]);

  const readable = `${fullPrefix}${absFormatted}${suffix}`;

  return (
    <span className={cn("inline-flex items-center tabular-nums", className)}>
      <span className="sr-only">{readable}</span>
      <span aria-hidden="true" className="inline-flex items-center">
        {fullPrefix ? <span>{fullPrefix}</span> : null}
        {glyphs.map(({ char, id }, i) => {
          if (!/\d/.test(char)) {
            return (
              <span key={id} className="inline-block">
                {char}
              </span>
            );
          }
          return (
            <RollingDigit
              key={id}
              digit={Number(char)}
              delay={entered ? 0 : i * stagger}
              duration={duration}
            />
          );
        })}
        {suffix ? <span>{suffix}</span> : null}
      </span>
    </span>
  );
}

function RollingDigit({
  digit,
  delay,
  duration,
}: {
  digit: number;
  delay: number;
  duration: number;
}) {
  const shouldReduceMotion = useReducedMotion();
  return (
    <span
      className="relative inline-block overflow-hidden"
      style={{ height: `${DIGIT_HEIGHT_EM}em`, width: "1ch" }}
    >
      <motion.span
        initial={{ y: 0 }}
        animate={{ y: `-${digit * DIGIT_HEIGHT_EM}em` }}
        transition={
          shouldReduceMotion
            ? { duration: 0 }
            : { duration, delay, ease: EASE_OUT }
        }
        className="absolute inset-x-0 top-0 flex flex-col items-center will-change-transform"
      >
        {DIGITS.map((n) => (
          <span
            key={n}
            className="flex h-[1.12em] items-center justify-center leading-none"
          >
            {n}
          </span>
        ))}
      </motion.span>
    </span>
  );
}
