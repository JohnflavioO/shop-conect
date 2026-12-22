/** Escolha do visitante sobre medição, guardada no navegador dele. */
export type ConsentChoice = "granted" | "denied";

export const CONSENT_KEY = "bewe-analytics-consent";

export function getConsent(): ConsentChoice | null {
  try {
    const value = typeof window === "undefined" ? null : window.localStorage.getItem(CONSENT_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}
