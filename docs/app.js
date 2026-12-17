const RELEASES = {
  winInstaller: {
    url: "https://github.com/LianSianThang/cadence-music-player/releases/download/v1.0.0/Cadence_1.0.0_x64-setup.exe",
    label: "Download for Windows",
    file: "Cadence_1.0.0_x64-setup.exe",
    meta: "Windows 10 / 11 (x64) · 4.3 MB Installer",
  },
  winPortable: {
    url: "https://github.com/LianSianThang/cadence-music-player/releases/download/v1.0.0/cadence.exe",
    label: "Download Portable (.exe)",
    file: "cadence.exe",
    meta: "Windows 10 / 11 (x64) · 17.0 MB",
  },
  macDmg: {
    url: "https://github.com/LianSianThang/cadence-music-player/releases/download/v1.0.0/Cadence_1.0.0_universal.dmg",
    label: "Download for macOS",
    file: "Cadence_1.0.0_universal.dmg",
    meta: "macOS 10.15+ (Apple Silicon & Intel) · 11.9 MB",
  },
  macAppZip: {
    url: "https://github.com/LianSianThang/cadence-music-player/releases/download/v1.0.0/Cadence_universal_macos.app.zip",
    label: "Download App Archive (.zip)",
    file: "Cadence_universal_macos.app.zip",
    meta: "macOS 10.15+ Universal · 11.8 MB",
  },
};

const EQ_PRESETS = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "Bass Boost": [6.5, 5.5, 4.0, 2.0, 0.5, 0, 0, 0, 0, 0],
  Vocal: [-2.0, -1.5, -0.5, 1.5, 3.5, 4.0, 3.5, 2.0, 0.5, -0.5],
  Electronic: [5.5, 4.5, 2.0, 0, -1.5, 1.0, 0.5, 2.5, 4.5, 5.0],
  Rock: [4.5, 3.5, 2.0, 0.5, -1.0, -0.5, 1.5, 3.0, 4.0, 4.5],
};

function detectPlatform() {
  const ua = (navigator.userAgent || "").toLowerCase();
  const plat = (navigator.platform || "").toLowerCase();
  if (plat.includes("mac") || ua.includes("macintosh")) {
    return "mac";
  }
  return "win";
}

function updateHeroDownload(os) {
  const btn = document.getElementById("hero-primary-btn");
  const btnText = document.getElementById("hero-primary-label");
  const meta = document.getElementById("hero-os-meta");
  const switchBtn = document.getElementById("hero-os-switch");

  if (!btn || !btnText || !meta || !switchBtn) return;

  const target = os === "mac" ? RELEASES.macDmg : RELEASES.winInstaller;
  btn.setAttribute("href", target.url);
  btn.setAttribute("data-filename", target.file);
  btnText.textContent = target.label;
  meta.textContent = target.meta;
  switchBtn.textContent = os === "mac" ? "Need Windows instead?" : "Need macOS instead?";
  switchBtn.dataset.nextOs = os === "mac" ? "win" : "mac";
}

function renderEqPreset(name) {
  const gains = EQ_PRESETS[name] || EQ_PRESETS.Flat;
  const pills = document.querySelectorAll(".preset-pill");
  pills.forEach((p) => {
    p.classList.toggle("active", p.getAttribute("data-preset") === name);
  });

  // Update visual bars
  const fills = document.querySelectorAll(".eq-band-fill");
  fills.forEach((el, idx) => {
    const db = gains[idx] ?? 0;
    const pct = Math.max(8, Math.min(100, ((db + 12) / 24) * 100));
    el.style.height = `${pct}%`;
  });

  // Update smooth SVG curve across 520x112 viewBox
  const pathEl = document.getElementById("eq-curve-path");
  const areaEl = document.getElementById("eq-curve-area");
  if (!pathEl || !areaEl) return;

  const w = 520;
  const h = 112;
  const padX = 16;
  const padY = 14;
  const plotW = w - padX * 2;
  const plotH = h - padY * 2;

  const pts = gains.map((db, i) => {
    const x = padX + (i / (gains.length - 1)) * plotW;
    const y = padY + ((12 - db) / 24) * plotH;
    return [x, y];
  });

  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const cx = (x0 + x1) / 2;
    d += ` C ${cx.toFixed(1)} ${y0.toFixed(1)}, ${cx.toFixed(1)} ${y1.toFixed(1)}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }

  const zeroY = (padY + plotH / 2).toFixed(1);
  pathEl.setAttribute("d", d);
  areaEl.setAttribute(
    "d",
    `${d} L ${pts[pts.length - 1][0].toFixed(1)} ${zeroY} L ${pts[0][0].toFixed(1)} ${zeroY} Z`,
  );
}

function showDownloadToast(filename) {
  const toast = document.getElementById("dl-toast");
  const nameEl = document.getElementById("dl-toast-file");
  if (!toast || !nameEl) return;
  nameEl.textContent = filename;
  toast.classList.add("visible");
  clearTimeout(window.__dlToastTimer);
  window.__dlToastTimer = setTimeout(() => {
    toast.classList.remove("visible");
  }, 5000);
}

document.addEventListener("DOMContentLoaded", () => {
  const initialOs = detectPlatform();
  updateHeroDownload(initialOs);
  renderEqPreset("Electronic");

  const switchBtn = document.getElementById("hero-os-switch");
  if (switchBtn) {
    switchBtn.addEventListener("click", () => {
      updateHeroDownload(switchBtn.dataset.nextOs === "mac" ? "mac" : "win");
    });
  }

  document.querySelectorAll(".preset-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      renderEqPreset(pill.getAttribute("data-preset") || "Flat");
    });
  });

  document.querySelectorAll("[data-filename]").forEach((link) => {
    link.addEventListener("click", () => {
      const file = link.getAttribute("data-filename") || "Cadence";
      showDownloadToast(file);
    });
  });
});
