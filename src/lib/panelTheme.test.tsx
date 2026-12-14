import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { PANEL_THEME_KEY, usePanelTheme } from "./panelTheme";

describe("modo escuro do painel", () => {
  it("liga no <html>, guarda a escolha e sai ao deixar o painel", () => {
    localStorage.removeItem(PANEL_THEME_KEY);
    const { result, unmount } = renderHook(() => usePanelTheme());
    expect(result.current[0]).toBe("light");
    act(() => result.current[1]());
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem(PANEL_THEME_KEY)).toBe("dark");
    unmount();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    const again = renderHook(() => usePanelTheme());
    expect(again.result.current[0]).toBe("dark");
    again.unmount();
  });
});
