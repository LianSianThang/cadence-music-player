import { useState } from "react";
import { Edit3, Power, RotateCcw, Save, Trash2 } from "lucide-react";
import { useEqStore } from "../store/useEqStore";
import { useUiStore } from "../store/useUiStore";
import { EqCurveCanvas } from "../components/EqCurveCanvas";

const LABELS_5 = ["60 Hz", "230 Hz", "910 Hz", "3.6 kHz", "14 kHz"];
const LABELS_10 = [
  "31 Hz",
  "62 Hz",
  "125 Hz",
  "250 Hz",
  "500 Hz",
  "1 kHz",
  "2 kHz",
  "4 kHz",
  "8 kHz",
  "16 kHz",
];

export function EqualizerView() {
  const settings = useEqStore((s) => s.settings);
  const responseCurve = useEqStore((s) => s.responseCurve);
  const presets = useEqStore((s) => s.presets);

  const setEnabled = useEqStore((s) => s.setEnabled);
  const setMode = useEqStore((s) => s.setMode);
  const setPreamp = useEqStore((s) => s.setPreamp);
  const setBand = useEqStore((s) => s.setBand);
  const reset = useEqStore((s) => s.reset);
  const applyPreset = useEqStore((s) => s.applyPreset);
  const saveCustomPreset = useEqStore((s) => s.saveCustomPreset);
  const renameCustomPreset = useEqStore((s) => s.renameCustomPreset);
  const deleteCustomPreset = useEqStore((s) => s.deleteCustomPreset);

  const pushToast = useUiStore((s) => s.pushToast);

  const [saveName, setSaveName] = useState("");
  const [showSavePrompt, setShowSavePrompt] = useState(false);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameText, setRenameText] = useState("");

  const labels = settings.mode === "5band" ? LABELS_5 : LABELS_10;
  const activePresetObj = presets.find(
    (p) => p.name.toLowerCase() === settings.activePreset.toLowerCase(),
  );

  const handleSavePreset = async () => {
    if (!saveName.trim()) return;
    try {
      const saved = await saveCustomPreset(saveName.trim());
      setSaveName("");
      setShowSavePrompt(false);
      pushToast({ title: `Saved EQ preset "${saved.name}"`, tone: "success" });
    } catch (e) {
      pushToast({ title: "Could not save preset", detail: String(e), tone: "error" });
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-5">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="heading-tight text-[22px] font-semibold text-[var(--text-primary)]">
            Graphic Equalizer
          </h1>
          <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
            Real-time 64-bit biquad DSP cascade with soft-knee anti-clipping limiter.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Enable/Disable */}
          <button
            type="button"
            onClick={() => void setEnabled(!settings.enabled)}
            aria-pressed={settings.enabled}
            className={`px-3.5 py-1.5 rounded-[9px] text-[12.5px] font-semibold flex items-center gap-2 border cadence-transition ${
              settings.enabled
                ? "bg-[var(--accent-primary)] border-transparent text-[var(--accent-contrast)]"
                : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
            }`}
          >
            <Power size={14} />
            {settings.enabled ? "EQ Enabled" : "Bypassed"}
          </button>

          {/* 5-Band / 10-Band Mode */}
          <div className="flex items-center p-1 rounded-[9px] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => void setMode("5band")}
              className={`px-2.5 py-1 rounded-[6px] text-[12px] font-medium cadence-transition ${
                settings.mode === "5band"
                  ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              5-Band
            </button>
            <button
              type="button"
              onClick={() => void setMode("10band")}
              className={`px-2.5 py-1 rounded-[6px] text-[12px] font-medium cadence-transition ${
                settings.mode === "10band"
                  ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              10-Band
            </button>
          </div>

          <button
            type="button"
            onClick={() => void reset()}
            className="px-3 py-1.5 rounded-[9px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-[12.5px] text-[var(--text-primary)] flex items-center gap-1.5 cadence-transition"
          >
            <RotateCcw size={13} />
            Reset
          </button>

          <button
            type="button"
            onClick={() => {
              setSaveName(
                activePresetObj && !activePresetObj.isBuiltin ? activePresetObj.name : "",
              );
              setShowSavePrompt(true);
            }}
            className="px-3 py-1.5 rounded-[9px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-[12.5px] text-[var(--text-primary)] flex items-center gap-1.5 cadence-transition"
          >
            <Save size={13} />
            Save Preset
          </button>
        </div>
      </div>

      {/* Save Custom Preset Inline Dialog */}
      {showSavePrompt && (
        <div className="p-3.5 rounded-[12px] bg-[var(--bg-surface)] border border-[var(--accent-primary)] flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            autoFocus
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleSavePreset();
              if (e.key === "Escape") setShowSavePrompt(false);
            }}
            placeholder="Custom preset name..."
            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-[8px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px] focus:outline-none focus:border-[var(--accent-primary)]"
          />
          <button
            type="button"
            onClick={() => void handleSavePreset()}
            className="px-4 py-1.5 rounded-[8px] bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-[12.5px] font-semibold"
          >
            Save Profile
          </button>
          <button
            type="button"
            onClick={() => setShowSavePrompt(false)}
            className="px-3 py-1.5 rounded-[8px] text-[12.5px] text-[var(--text-secondary)]"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Frequency Response Curve + Live Spectrum */}
      <div className="p-4 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
        <div className="flex items-center justify-between text-[12px]">
          <span className="section-micro">
            Frequency Response &amp; Live Output Spectrum (20 Hz – 20 kHz)
          </span>
          <span className="text-[var(--text-secondary)]">
            Active:{" "}
            <strong className="text-[var(--text-primary)]">{settings.activePreset}</strong>
          </span>
        </div>
        <EqCurveCanvas responseCurve={responseCurve} enabled={settings.enabled} />
      </div>

      {/* Preamp + Band Sliders */}
      <div className="p-5 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
        <div className="flex items-stretch gap-4 overflow-x-auto pb-1">
          {/* Preamp Column */}
          <div className="flex flex-col items-center justify-between pr-4 border-r border-[var(--border-subtle)] shrink-0">
            <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)]">
              Preamp
            </span>
            <div className="my-3">
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={settings.preampDb}
                onChange={(e) => void setPreamp(parseFloat(e.target.value))}
                onDoubleClick={() => void setPreamp(0)}
                title="Double-click to reset Preamp to 0 dB"
                className="eq-vertical"
              />
            </div>
            <span className="text-[11.5px] font-semibold tabular-nums text-[var(--accent-primary)]">
              {settings.preampDb > 0 ? `+${settings.preampDb.toFixed(1)}` : settings.preampDb.toFixed(1)}{" "}
              dB
            </span>
          </div>

          {/* Band Sliders */}
          <div
            className="flex-1 grid gap-2 min-w-[420px]"
            style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(48px, 1fr))` }}
          >
            {labels.map((label, idx) => {
              const val = settings.bandsDb[idx] ?? 0;
              return (
                <div key={label} className="flex flex-col items-center justify-between">
                  <span className="text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                    {label}
                  </span>
                  <div className="my-3">
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={val}
                      onChange={(e) => void setBand(idx, parseFloat(e.target.value))}
                      onDoubleClick={() => void setBand(idx, 0)}
                      title={`${label} — double-click to reset to 0 dB`}
                      className="eq-vertical"
                    />
                  </div>
                  <span
                    className={`text-[11.5px] font-medium tabular-nums ${
                      Math.abs(val) < 0.05
                        ? "text-[var(--text-muted)]"
                        : val > 0
                          ? "text-[var(--semantic-playing)]"
                          : "text-[var(--semantic-warning)]"
                    }`}
                  >
                    {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        <div className="mt-3 text-[11px] text-[var(--text-muted)]">
          Tip: Double-click any slider to reset that band to 0.0 dB. Changes apply instantaneously to
          active playback.
        </div>
      </div>

      {/* Built-in & Custom Presets */}
      <div className="p-4 rounded-[14px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
        <div className="section-micro">Presets</div>
        <div className="flex flex-wrap gap-2">
          {presets.map((preset) => {
            const isActive =
              settings.activePreset.toLowerCase() === preset.name.toLowerCase();
            return (
              <div
                key={preset.id}
                className={`inline-flex items-center rounded-[8px] border text-[12px] cadence-transition ${
                  isActive
                    ? "bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold"
                    : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                }`}
              >
                {renamingId === preset.id ? (
                  <input
                    type="text"
                    autoFocus
                    value={renameText}
                    onChange={(e) => setRenameText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && renameText.trim()) {
                        void renameCustomPreset(preset.id, renameText.trim());
                        setRenamingId(null);
                      }
                      if (e.key === "Escape") setRenamingId(null);
                    }}
                    onBlur={() => setRenamingId(null)}
                    className="px-2.5 py-1 bg-transparent focus:outline-none w-28 text-[var(--text-primary)]"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => void applyPreset(preset.name)}
                    className="px-3 py-1.5"
                  >
                    {preset.name}
                  </button>
                )}

                {!preset.isBuiltin && renamingId !== preset.id && (
                  <div className="flex items-center pr-1.5 gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(preset.id);
                        setRenameText(preset.name);
                      }}
                      title="Rename preset"
                      className="p-1 rounded hover:bg-[var(--surface-hover)]"
                    >
                      <Edit3 size={11} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteCustomPreset(preset.id)}
                      title="Delete preset"
                      className="p-1 rounded hover:bg-[var(--surface-hover)] hover:text-[var(--semantic-error)]"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
