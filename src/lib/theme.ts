import { useSyncExternalStore } from "react";
import { THEME_KEY } from "@/lib/themeBoot";

// Dark or light ("Polished"), or whatever the system says. Remembered per
// device, like the record tones. "system" is stored as no value at all, so
// the CSS media query decides and there's nothing to keep in sync.

export type ThemePreference = "system" | "dark" | "light";

const THEME_EVENT = "loose-change:theme-changed";

function readTheme(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === "dark" || value === "light" ? value : "system";
  } catch {
    return "system";
  }
}

export function setTheme(theme: ThemePreference): void {
  try {
    if (theme === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Can't persist in this browser mode; it still applies until reload.
  }
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  window.dispatchEvent(new Event(THEME_EVENT));
}

function subscribeTheme(onChange: () => void): () => void {
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribeTheme, readTheme, () => "system");
}
