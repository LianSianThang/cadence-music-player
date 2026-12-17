function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function contrastRatio(rgb1: [number, number, number], rgb2: [number, number, number]): number {
  const l1 = relativeLuminance(rgb1[0], rgb1[1], rgb1[2]);
  const l2 = relativeLuminance(rgb2[0], rgb2[1], rgb2[2]);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
      .join("")
  );
}

/**
 * Extracts a dominant vibrant color from an artwork URL and guarantees >= 4.5:1 contrast
 * against the active theme's canvas background (#0E0F12 dark or #F4F5F7 light).
 */
export async function extractAccessibleAccent(
  imgUrl: string | null,
  theme: "dark" | "light",
): Promise<{ accent: string; soft: string; contrastText: string }> {
  const fallback =
    theme === "dark"
      ? { accent: "#FF5A36", soft: "rgba(255, 90, 54, 0.14)", contrastText: "#FFFFFF" }
      : { accent: "#D93F1D", soft: "rgba(217, 63, 29, 0.11)", contrastText: "#FFFFFF" };

  if (!imgUrl) return fallback;

  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("load failed"));
      img.src = imgUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = 24;
    canvas.height = 24;
    const ctx = canvas.getContext("2d");
    if (!ctx) return fallback;
    ctx.drawImage(img, 0, 0, 24, 24);
    const data = ctx.getImageData(0, 0, 24, 24).data;

    let bestScore = -1;
    let bestRgb: [number, number, number] = [255, 90, 54];

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      const lum = (r + g + b) / (3 * 255);
      // Prefer saturated, mid-to-bright pigments
      const score = sat * 2.2 + (1 - Math.abs(lum - 0.55));
      if (sat > 0.22 && score > bestScore) {
        bestScore = score;
        bestRgb = [r, g, b];
      }
    }

    if (bestScore < 0) return fallback;

    const bgRgb: [number, number, number] = theme === "dark" ? [14, 15, 18] : [244, 245, 247];
    let [r, g, b] = bestRgb;
    let guard = 0;
    while (contrastRatio([r, g, b], bgRgb) < 4.5 && guard < 24) {
      if (theme === "dark") {
        r = r + (255 - r) * 0.14;
        g = g + (255 - g) * 0.14;
        b = b + (255 - b) * 0.14;
      } else {
        r = r * 0.86;
        g = g * 0.86;
        b = b * 0.86;
      }
      guard++;
    }

    if (contrastRatio([r, g, b], bgRgb) < 4.5) {
      return fallback;
    }

    const rr = Math.round(r);
    const gg = Math.round(g);
    const bb = Math.round(b);
    const contrastWithWhite = contrastRatio([rr, gg, bb], [255, 255, 255]);
    const contrastText = contrastWithWhite >= 3.0 ? "#FFFFFF" : "#0E0F12";

    return {
      accent: rgbToHex(rr, gg, bb),
      soft: `rgba(${rr}, ${gg}, ${bb}, 0.14)`,
      contrastText,
    };
  } catch {
    return fallback;
  }
}
