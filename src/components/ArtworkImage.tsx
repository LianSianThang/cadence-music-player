import { Disc3 } from "lucide-react";
import { useState } from "react";
import { artworkToUrl } from "../lib/tauri";

interface Props {
  path: string | null | undefined;
  alt?: string;
  sizeClass?: string;
  radiusClass?: string;
  iconSize?: number;
}

export function ArtworkImage({
  path,
  alt = "Album artwork",
  sizeClass = "w-10 h-10",
  radiusClass = "rounded-[6px]",
  iconSize = 18,
}: Props) {
  const [failed, setFailed] = useState(false);
  const url = !failed ? artworkToUrl(path) : null;

  if (url) {
    return (
      <img
        src={url}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className={`${sizeClass} ${radiusClass} object-cover shrink-0 border border-[var(--border-subtle)] bg-[var(--bg-elevated)]`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} ${radiusClass} shrink-0 flex items-center justify-center border border-[var(--border-subtle)] bg-gradient-to-br from-[var(--bg-elevated)] to-[var(--bg-surface)] text-[var(--text-muted)]`}
    >
      <Disc3 size={iconSize} strokeWidth={1.6} />
    </div>
  );
}
