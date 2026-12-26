// Hell-/Dunkelmodus: Auswahl wird pro Gerät im Browser gespeichert ("hell" | "dunkel" | "system").

export type ThemeChoice = "system" | "light" | "dark";
export const THEME_KEY = "theme";
export const THEME_EVENT = "themechange";

/** Läuft im <head> vor dem ersten Zeichnen und setzt die Klasse „dark“ am <html>. */
export const THEME_INIT_SCRIPT = `(function(){try{var c=localStorage.getItem("${THEME_KEY}");var d=c==="dark"||(c!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);}catch(e){}})();`;

export function readThemeChoice(): ThemeChoice {
  try {
    const c = localStorage.getItem(THEME_KEY);
    return c === "light" || c === "dark" ? c : "system";
  } catch {
    return "system";
  }
}

export function applyTheme(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    /* Speicher gesperrt: gilt nur bis zum Neuladen */
  }
  const dark = choice === "dark" || (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  window.dispatchEvent(new Event(THEME_EVENT));
}
