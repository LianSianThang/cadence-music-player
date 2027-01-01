import { useEffect, useRef, useState } from "react";
import type { VisualizerMode } from "../types";
import { usePlayerStore } from "../store/usePlayerStore";
import { useSettingsStore } from "../store/useSettingsStore";

interface Props {
  mode: VisualizerMode;
  height?: number | "fill";
  className?: string;
}

export function AudioVisualizer({ mode, height = 140, className = "" }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visualizer = usePlayerStore((s) => s.visualizer);
  const status = usePlayerStore((s) => s.status);
  const currentSongId = usePlayerStore((s) => s.currentSong?.id ?? null);
  const theme = useSettingsStore((s) => s.settings.theme);
  const [sizeTick, setSizeTick] = useState(0);
  const colorsRef = useRef({
    accent: "#FF5A36",
    playing: "#34D399",
    muted: "#666E7D",
    reducedMotion: false,
  });

  useEffect(() => {
    const readColors = () => {
      const cs = getComputedStyle(document.documentElement);
      colorsRef.current = {
        accent: cs.getPropertyValue("--accent-primary").trim() || "#FF5A36",
        playing: cs.getPropertyValue("--semantic-playing").trim() || "#34D399",
        muted: cs.getPropertyValue("--text-muted").trim() || "#666E7D",
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      };
    };
    readColors();
    // Re-read shortly after song change once dynamic accent finishes extracting
    const t = setTimeout(readColors, 250);
    return () => clearTimeout(t);
  }, [currentSongId, theme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => setSizeTick((n) => n + 1));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [mode]);

  useEffect(() => {
    if (mode === "off") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (width <= 0 || h <= 0) return;

    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, h);

    const { accent, playing: playingColor, muted: mutedColor, reducedMotion } = colorsRef.current;

    const isActive = status === "playing" && !reducedMotion;

    if (mode === "bars") {
      const bars = visualizer.bars;
      const count = bars.length;
      const gap = 4;
      const padX = 12;
      const padY = 12;
      const usableW = Math.max(40, width - padX * 2);
      const usableH = Math.max(24, h - padY * 2);
      const barW = Math.max(2, (usableW - gap * (count - 1)) / count);
      if (isActive) {
        const grad = ctx.createLinearGradient(0, padY, 0, h - padY);
        grad.addColorStop(0, accent);
        grad.addColorStop(1, "rgba(255, 255, 255, 0.14)");
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = mutedColor;
      }
      for (let i = 0; i < count; i++) {
        const val = isActive ? bars[i] : 0.06;
        const barH = Math.max(4, val * usableH);
        const x = padX + i * (barW + gap);
        const y = h - padY - barH;
        ctx.fillRect(x, y, barW, barH);
      }
    } else if (mode === "analyzer") {
      const bars = visualizer.bars;
      const count = bars.length;
      ctx.strokeStyle = "rgba(255,255,255,0.06)";
      ctx.lineWidth = 1;
      for (let g = 1; g < 4; g++) {
        const gy = (h / 4) * g;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
        ctx.stroke();
      }

      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const x = (i / (count - 1)) * width;
        const val = isActive ? bars[i] : 0.05;
        const y = h - 10 - val * (h - 24);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.lineTo(width, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      const fillGrad = ctx.createLinearGradient(0, 0, 0, h);
      fillGrad.addColorStop(0, `${accent}44`);
      fillGrad.addColorStop(1, `${accent}04`);
      ctx.fillStyle = fillGrad;
      ctx.fill();
    } else if (mode === "waveform") {
      const wf = visualizer.waveform;
      const midY = h / 2;
      ctx.strokeStyle = "rgba(255,255,255,0.07)";
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < wf.length; i++) {
        const x = (i / (wf.length - 1)) * width;
        const amp = isActive ? wf[i] : 0;
        const y = midY - amp * (h * 0.44);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = playingColor;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    ctx.restore();
  }, [mode, visualizer, status, sizeTick]);

  if (mode === "off") return null;

  return (
    <canvas
      ref={canvasRef}
      style={height === "fill" ? undefined : { height: `${height}px` }}
      className={`w-full rounded-[14px] bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)] ${
        height === "fill" ? "h-full" : ""
      } ${className}`}
    />
  );
}
