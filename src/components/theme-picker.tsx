"use client";

import { useEffect, useSyncExternalStore } from "react";
import { applyTheme, readThemeChoice, THEME_EVENT, type ThemeChoice } from "@/lib/theme";

const OPTIONS: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: "Automatisch" },
  { value: "light", label: "Hell" },
  { value: "dark", label: "Dunkel" },
];

function subscribe(cb: () => void) {
  window.addEventListener(THEME_EVENT, cb);
  return () => window.removeEventListener(THEME_EVENT, cb);
}

/** Auswahl Hell / Dunkel / Automatisch (wie das Gerät) – gilt nur für dieses Gerät */
export function ThemePicker() {
  const choice = useSyncExternalStore(subscribe, readThemeChoice, () => "system" as ThemeChoice);
  useEffect(() => {
    // bei „Automatisch“ mit dem Gerät mitwechseln
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => readThemeChoice() === "system" && applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return (
    <fieldset>
      <legend className="mb-1">Darstellung</legend>
      <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup" aria-label="Darstellung">
        {OPTIONS.map((o) => (
          <label key={o.value} className={`flex min-h-11 cursor-pointer items-center px-4 font-semibold ${choice === o.value ? "bg-brand-700 text-white" : "bg-white text-ink hover:bg-slate-100"}`}>
            <input
              type="radio"
              name="theme"
              value={o.value}
              className="sr-only"
              checked={choice === o.value}
              onChange={() => {
                applyTheme(o.value);
              }}
            />
            {o.label}
          </label>
        ))}
      </div>
      <p className="mt-1 text-sm text-muted">Gilt nur für dieses Gerät. Ausdrucke bleiben immer hell.</p>
    </fieldset>
  );
}
