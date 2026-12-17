import { useEffect } from "react";
import { usePlayerStore } from "../store/usePlayerStore";
import { useUiStore } from "../store/useUiStore";

export function useKeyboardShortcuts(onFocusSearch?: () => void) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.ctrlKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        useUiStore.getState().setActiveTab("library");
        setTimeout(() => onFocusSearch?.(), 30);
        return;
      }

      if (isInput) return;

      const player = usePlayerStore.getState();
      const ui = useUiStore.getState();

      if (e.code === "Space") {
        e.preventDefault();
        void player.togglePlayPause();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        if (e.altKey || e.ctrlKey) {
          void player.next();
        } else {
          const step = e.shiftKey ? 15000 : 5000;
          void player.seek(Math.min(player.durationMs, player.positionMs + step));
        }
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        if (e.altKey || e.ctrlKey) {
          void player.previous();
        } else {
          const step = e.shiftKey ? 15000 : 5000;
          void player.seek(Math.max(0, player.positionMs - step));
        }
      } else if (e.code === "ArrowUp") {
        e.preventDefault();
        void player.setVolume(player.volume + 0.05);
      } else if (e.code === "ArrowDown") {
        e.preventDefault();
        void player.setVolume(player.volume - 0.05);
      } else if (e.key.toLowerCase() === "m") {
        void player.toggleMute();
      } else if (e.key.toLowerCase() === "s") {
        void player.toggleShuffle();
      } else if (e.key.toLowerCase() === "r") {
        void player.cycleRepeat();
      } else if (e.key.toLowerCase() === "e") {
        ui.setActiveTab("equalizer");
      } else if (e.key.toLowerCase() === "n") {
        ui.setActiveTab("now-playing");
      } else if (e.key.toLowerCase() === "q") {
        ui.toggleQueue();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onFocusSearch]);
}
