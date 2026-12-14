import ru from "./locales/ru.json";
import en from "./locales/en.json";
export type Locale = "ru" | "en";
const DICT: Record<Locale, any> = { ru, en };
const KEY = "underworld-card-locale";
/** Browser persistence; guarded because tests and Node may not expose localStorage. */
let storage: Storage | null = null;
try {
  if (typeof localStorage !== "undefined") storage = localStorage;
} catch {
  storage = null;
}
function readLocale(): Locale {
  try {
    return storage?.getItem(KEY) === "en" ? "en" : "ru";
  } catch {
    return "ru";
  }
}
let current: Locale = readLocale();
const listeners = new Set<(l: Locale) => void>();
export function getLocale(): Locale { return current; }
export function setLocale(l: Locale) {
  current = l;
  try { storage?.setItem(KEY, l); } catch { /* storage may be unavailable */ }
  listeners.forEach(fn => fn(l));
}
export function onLocale(fn: (l: Locale) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function t(key: string, vars?: Record<string, string | number>): string {
  const dig = (o: any) => key.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
  const read = (locale: Locale): string | undefined => {
    const value = dig(DICT[locale]);
    return typeof value === "string" && value.length > 0 ? value : undefined;
  };
  let s: string = read(current) ?? read("ru") ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
  return s;
}
export const factionName = (f: string) => t("faction." + f);
export const className = (c: string) => t("class." + c);
export const cardName = (id: string, fallback: string) => t("card." + id) === "card." + id ? fallback : t("card." + id);
export const traitName = (tr: string) => t("trait." + tr);
