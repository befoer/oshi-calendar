import { useLayoutEffect, useSyncExternalStore } from "react";

export type Theme = "system" | "light" | "dark";
const root = document.documentElement;
const media = window.matchMedia("(prefers-color-scheme: dark)");

function subscribe(listener: () => void) {
  window.addEventListener("kano-theme-changed", listener);
  media.addEventListener("change", listener);
  return () => {
    window.removeEventListener("kano-theme-changed", listener);
    media.removeEventListener("change", listener);
  };
}
function hostMode() {
  const host = root.dataset.kanoMode;
  return host === "dark" || host === "light"
    ? host
    : media.matches
      ? "dark"
      : "light";
}
export function useResolvedTheme(theme: Theme) {
  const kano = useSyncExternalStore(subscribe, hostMode);
  return theme === "system" ? kano : theme;
}
export function useTheme(theme: Theme) {
  const resolved = useResolvedTheme(theme);
  useLayoutEffect(() => {
    root.dataset.theme = resolved;
  }, [resolved]);
}
