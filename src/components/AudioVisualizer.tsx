import { useEffect, useRef } from "react";
import type { VisualizerMode } from "../types";
import { usePlayerStore } from "../store/usePlayerStore";

interface Props {
  mode: VisualizerMode;
  height?: number;
}

export function AudioVisualizer({ mode, height = 140 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visualizer = usePlayerStore((s) => s.visualizer);
  const status = usePlayerStore((s) => s.status);

  useEffect(() => {
    if (mode === "off") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, h);

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const accent = getComputedStyle(document.documentElement)
      .getPropertyValue("--accent-primary")
      .trim() || "#FF5A36";
    const playingColor = getComputedStyle(document.documentElement)
      .getPropertyValue("--semantic-playing")
      .trim() || "#34D399";
    const mutedColor = getComputedStyle(document.documentElement)
      .getPropertyValue("--text-muted")
      .trim() || "#666E7D";

    const isActive = status === "playing" && !reducedMotion;

    if (mode === "bars") {
      const bars = visualizer.bars;
      const count = bars.length;
      const gap = 3;
      const barW = Math.max(2, (width - gap * (count - 1)) / count);
      for (let i = 0; i < count; i++) {
        const val = isActive ? bars[i] : 0.08;
        const barH = Math.max(3, val * (h - 12));
        const x = i * (barW + gap);
        const y = h - barH;
        const grad = ctx.createLinearGradient(0, y, 0, h);
        grad.addColorStop(0, accent);
        grad.addColorStop(1, "rgba(255, 255, 255, 0.14)");
        ctx.fillStyle = isActive ? grad : mutedColor;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, [3, 3, 0, 0]);
        ctx.fill();
      }
    } else if (mode === "analyzer") {
      const bars = visualizer.bars;
      const count = bars.length;
      // Subtle grid lines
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
        const y = h - 6 - val * (h - 16);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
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
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.restore();
  }, [mode, visualizer, status]);

  if (mode === "off") return null;

  return (
    <canvas
      ref={canvasRef}
      style={{ height: `${height}px` }}
      className="w-full rounded-[12px] bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)]"
    />
  );
}
