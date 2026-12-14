import { useEffect, useState } from "react";

/** Modo do painel do lojista, guardado neste navegador. Vitrine e Central ficam sempre claras. */
export type PanelTheme = "light" | "dark";
export const PANEL_THEME_KEY = "sc-panel-theme";

export function readPanelTheme(): PanelTheme {
  try {
    return localStorage.getItem(PANEL_THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

/**
 * Liga a classe .dark no <html> enquanto o painel está aberto (vale também para janelas e menus
 * flutuantes) e tira ao sair dele.
 */
export function usePanelTheme(): [PanelTheme, () => void] {
  const [theme, setTheme] = useState<PanelTheme>("light");
  useEffect(() => setTheme(readPanelTheme()), []);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
    return () => {
      root.classList.remove("dark");
      root.style.colorScheme = "";
    };
  }, [theme]);
  const toggle = () =>
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(PANEL_THEME_KEY, next);
      } catch {
        /* sem armazenamento: vale só nesta visita */
      }
      return next;
    });
  return [theme, toggle];
}
