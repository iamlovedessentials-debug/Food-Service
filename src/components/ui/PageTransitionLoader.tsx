import React, { useEffect, useState } from 'react';
import { GENERATED_ASSETS } from '../../types';
import { safeImageUrl } from '../../utils/format';

interface PageTransitionLoaderProps {
  logoUrl?: string;
  onComplete: () => void;
}

const BRAND_PREFIX = 'FOOD SERVICE';
const FULL_TEXT = 'FOOD SERVICE – We Make People Satisfied';
const TYPE_INTERVAL_MS = 45;
const HOLD_AFTER_COMPLETE_MS = 650;

export function PageTransitionLoader({ logoUrl, onComplete }: PageTransitionLoaderProps) {
  const [typedLength, setTypedLength] = useState(0);
  const resolvedLogo = safeImageUrl(logoUrl) || GENERATED_ASSETS.brandLogo;

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setTypedLength(FULL_TEXT.length);
      const t = window.setTimeout(onComplete, 450);
      return () => window.clearTimeout(t);
    }

    let current = 0;
    let holdTimer: number | undefined;
    const interval = window.setInterval(() => {
      current += 1;
      setTypedLength(current);
      if (current >= FULL_TEXT.length) {
        window.clearInterval(interval);
        holdTimer = window.setTimeout(onComplete, HOLD_AFTER_COMPLETE_MS);
      }
    }, TYPE_INTERVAL_MS);

    return () => {
      window.clearInterval(interval);
      if (holdTimer) window.clearTimeout(holdTimer);
    };
  }, [onComplete]);

  const displayed = FULL_TEXT.slice(0, typedLength);
  const brandPart = displayed.slice(0, BRAND_PREFIX.length);
  const restPart = displayed.length > BRAND_PREFIX.length ? displayed.slice(BRAND_PREFIX.length) : '';
  const progressPct = Math.round((typedLength / FULL_TEXT.length) * 100);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={FULL_TEXT}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#0B1120] px-6 text-center"
    >
      <div className="w-16 h-16 rounded-2xl overflow-hidden border border-[#D4AF37]/40 bg-[#0F172A] mb-7 flex items-center justify-center">
        <img
          src={resolvedLogo}
          alt="Food Service"
          className="w-full h-full object-contain"
        />
      </div>

      <h1 className="text-xl sm:text-3xl font-semibold tracking-wide min-h-[2.5rem] flex items-center justify-center flex-wrap">
        <span className="font-bold tracking-[0.12em] text-[#E5C158]">{brandPart}</span>
        <span className="text-slate-200 font-normal tracking-normal">{restPart}</span>
        <span aria-hidden="true" className="fs-typewriter-cursor" />
      </h1>

      <div className="mt-6 w-56 sm:w-72 h-[2px] rounded-full bg-[#1E293B] overflow-hidden">
        <div
          className="h-full bg-[#D4AF37]"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
}
