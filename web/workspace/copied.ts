// How the page says that a place's files come from its saved copy (locations.ts `copied`): in few words, with when.
import type { FileLocation } from "./locations";

export const agoWords = (t: number, now = Date.now()): string => {
  const s = Math.max(0, Math.round((now - t) / 1000));
  return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString();
};
/** What a file that can't be changed here says: from the saved copy, and when that was saved, where it is. */
export const readOnlyWords = (loc: FileLocation, path: string): string => {
  const c = loc.copied?.(path);
  return c ? `Read only · saved copy, ${agoWords(c.time)}` : "Read only";
};
/** the longest text shown here */
const SHOWN_MAX = 1 << 20;
/** "notes.txt" as it was: "notes 2026-12-24 14.05.11.txt" */
export function pastName(name: string, t: number): string {
  const d = new Date(t), two = (n: number) => String(n).padStart(2, "0"), dot = name.lastIndexOf(".");
  const at = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
  return dot > 0 ? `${name.slice(0, dot)} ${at}${name.slice(dot)}` : `${name} ${at}`;
}
/** Its text, or null: it isn't text, or too long to be shown. */
export function textOf(b: Uint8Array): string | null {
  if (b.length > SHOWN_MAX || b.includes(0)) return null;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return null; }
}
