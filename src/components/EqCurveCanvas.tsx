import { useEffect, useRef } from "react";
import { usePlayerStore } from "../store/usePlayerStore";
import { useSettingsStore } from "../store/useSettingsStore";

interface Props {
  responseCurve: number[];
  enabled: boolean;
}

const FREQ_LABELS = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];

export function EqCurveCanvas({ responseCurve, enabled }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visualizer = usePlayerStore((s) => s.visualizer);
  const status = usePlayerStore((s) => s.status);
  const currentSongId = usePlayerStore((s) => s.currentSong?.id ?? null);
  const theme = useSettingsStore((s) => s.settings.theme);
  const colorsRef = useRef({ accent: "#FF5A36", textMuted: "#666E7D" });

  useEffect(() => {
    const read = () => {
      const cs = getComputedStyle(document.documentElement);
      colorsRef.current = {
        accent: cs.getPropertyValue("--accent-primary").trim() || "#FF5A36",
        textMuted: cs.getPropertyValue("--text-muted").trim() || "#666E7D",
      };
    };
    read();
    const t = setTimeout(read, 250);
    return () => clearTimeout(t);
  }, [currentSongId, theme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const padX = 28;
    const padY = 16;
    const plotW = width - padX * 2;
    const plotH = height - padY * 2;

    const { accent, textMuted } = colorsRef.current;

    // Horizontal dB gridlines (+12, +6, 0, -6, -12)
    const dbTicks = [12, 6, 0, -6, -12];
    ctx.font = "10px Inter, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (const db of dbTicks) {
      const y = padY + ((12 - db) / 24) * plotH;
      ctx.strokeStyle = db === 0 ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.05)";
      ctx.lineWidth = db === 0 ? 1.2 : 1;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + plotW, y);
      ctx.stroke();

      ctx.fillStyle = textMuted;
      ctx.fillText(`${db > 0 ? `+${db}` : db}`, padX - 6, y);
    }

    // Vertical frequency markers
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let i = 0; i < FREQ_LABELS.length; i++) {
      const x = padX + (i / (FREQ_LABELS.length - 1)) * plotW;
      ctx.strokeStyle = "rgba(255,255,255,0.04)";
      ctx.beginPath();
      ctx.moveTo(x, padY);
      ctx.lineTo(x, padY + plotH);
      ctx.stroke();
    }

    // Live post-EQ spectrum bars behind the curve
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (status === "playing" && !reducedMotion && visualizer.bars.length > 0) {
      const bars = visualizer.bars;
      const barW = plotW / bars.length;
      for (let i = 0; i < bars.length; i++) {
        const bh = bars[i] * plotH * 0.88;
        const x = padX + i * barW;
        const y = padY + plotH - bh;
        ctx.fillStyle = enabled ? `${accent}26` : "rgba(154,162,177,0.14)";
        ctx.fillRect(x, y, Math.max(1.5, barW - 1.5), bh);
      }
    }

    // Draw analytical Biquad EQ frequency response curve
    if (responseCurve.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < responseCurve.length; i++) {
        const x = padX + (i / (responseCurve.length - 1)) * plotW;
        const db = Math.max(-15, Math.min(15, responseCurve[i]));
        const y = padY + ((12 - db) / 24) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = enabled ? accent : textMuted;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Subtle area fill under curve relative to 0 dB
      const zeroY = padY + plotH / 2;
      ctx.lineTo(padX + plotW, zeroY);
      ctx.lineTo(padX, zeroY);
      ctx.closePath();
      ctx.fillStyle = enabled ? `${accent}1E` : "rgba(154,162,177,0.06)";
      ctx.fill();
    }

    ctx.restore();
  }, [responseCurve, enabled, visualizer, status]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-[176px] rounded-[12px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
    />
  );
}
