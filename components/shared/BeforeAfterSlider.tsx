"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { MoveHorizontal } from "lucide-react";

export interface BeforeAfterSliderProps {
  beforeUrl: string;
  afterUrl: string;
  beforeLabel?: string;
  afterLabel?: string;
  aspectClassName?: string;
  afterBackdropStyle?: React.CSSProperties;
}

export function BeforeAfterSlider({
  beforeUrl,
  afterUrl,
  beforeLabel = "Original",
  afterLabel = "Processed",
  aspectClassName = "max-h-[56vh]",
  afterBackdropStyle,
}: BeforeAfterSliderProps) {
  const [position, setPosition] = useState(50);
  const [dragging, setDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const updateFromClientX = useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.max(0, Math.min(100, pct)));
  }, []);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => updateFromClientX(e.clientX);
    const onTouch = (e: TouchEvent) => {
      if (e.touches[0]) updateFromClientX(e.touches[0].clientX);
    };
    const onUp = () => setDragging(false);

    window.addEventListener("mousemove", onMove);
    window.addEventListener("touchmove", onTouch, { passive: true });
    window.addEventListener("mouseup", onUp);
    window.addEventListener("touchend", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("touchmove", onTouch);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("touchend", onUp);
    };
  }, [dragging, updateFromClientX]);

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      role="slider"
      aria-label="Before and after comparison slider"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(position)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") setPosition((p) => Math.max(0, p - 2));
        if (e.key === "ArrowRight") setPosition((p) => Math.min(100, p + 2));
      }}
      onMouseDown={(e) => {
        setDragging(true);
        updateFromClientX(e.clientX);
      }}
      onTouchStart={(e) => {
        setDragging(true);
        if (e.touches[0]) updateFromClientX(e.touches[0].clientX);
      }}
      className="group relative select-none touch-none rounded-xl overflow-hidden border border-white/15 hover:border-cyan-400/45 bg-checkerboard cursor-ew-resize focus:outline-none focus:ring-2 focus:ring-cyan-400/60 transition-colors"
      style={afterBackdropStyle}
    >
      {/* After (full base layer) */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={afterUrl}
        alt={afterLabel}
        draggable={false}
        className={`w-full ${aspectClassName} object-contain mx-auto block pointer-events-none`}
      />

      {/* Before (clipped top layer — uses matching checkerboard so transparency compares cleanly) */}
      <div
        className="absolute inset-0 overflow-hidden pointer-events-none bg-checkerboard"
        style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={beforeUrl}
          alt={beforeLabel}
          draggable={false}
          className={`w-full h-full ${aspectClassName} object-contain mx-auto block`}
        />
      </div>

      {/* Divider Line & Handle */}
      <div
        className="absolute inset-y-0 w-0.5 bg-cyan-300 shadow-[0_0_14px_rgba(34,211,238,0.85)] pointer-events-none"
        style={{ left: `${position}%` }}
      >
        <div
          className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black border-2 border-cyan-400 text-cyan-300 flex items-center justify-center transition-transform duration-150 ${
            dragging
              ? "scale-110 shadow-[0_0_24px_rgba(34,211,238,0.95)]"
              : "group-hover:scale-105 shadow-xl"
          }`}
        >
          <MoveHorizontal className="w-4 h-4" />
        </div>
      </div>

      {/* Live Split Percentage Readout */}
      <div
        className={`absolute bottom-2.5 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-black/90 border border-white/20 text-[11px] font-mono text-white/85 pointer-events-none transition-opacity duration-200 ${
          dragging ? "opacity-100 border-cyan-400/60 text-cyan-300" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        {Math.round(position)}% Split · Drag or ←/→
      </div>

      {/* Badges */}
      <div className="absolute top-2.5 left-2.5 sm:top-3 sm:left-3 max-w-[44%] truncate px-2.5 py-1 rounded-md bg-black/90 border border-white/20 text-xs font-mono text-white pointer-events-none">
        {beforeLabel}
      </div>
      <div className="absolute top-2.5 right-2.5 sm:top-3 sm:right-3 max-w-[44%] truncate px-2.5 py-1 rounded-md bg-black/90 border border-cyan-400/50 text-xs font-mono text-cyan-300 pointer-events-none">
        {afterLabel}
      </div>
    </div>
  );
}
