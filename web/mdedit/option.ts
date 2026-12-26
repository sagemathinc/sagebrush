// Whether Markdown is written in the new editor (web/mdedit): it is where the Agents page is the new one (asked of
// workspace/ui-next-read.ts, whichever is the default), its boards and notebooks too, and elsewhere once turned on. ?editor=new turns it on,
// ?editor=plain off, both kept for this browser. Read as the page loads, before a page changes its own address. A touch
// screen keeps the plain editors.
import { uiNextOn } from "../workspace/ui-next-read";

const KEY = "sagebrush-md-editor", SOURCE = "sagebrush-md-source";
try {
  const q = new URLSearchParams(location.search).get("editor");
  if (q === "new" || q === "plain") localStorage.setItem(KEY, q === "new" ? "1" : "0");
} catch {}
export function mdWanted(): boolean {
  try { return (localStorage.getItem(KEY) ?? (uiNextOn() ? "1" : "0")) === "1" && !matchMedia("(pointer: coarse)").matches; } catch { return false; }
}
const failed = new Map<string, number>();
/** The editor's script. One that couldn't be fetched is asked for by another address the next time: some browsers
 *  keep the first one's failure for as long as the page is open. */
export function fetchEditor<T>(url: string): Promise<T> {
  const n = failed.get(url) ?? 0;
  return import(n ? `${url}${url.includes("?") ? "&" : "?"}again=${n}` : url).catch((e) => { failed.set(url, n + 1); throw e; });
}
/** Whether it shows the Markdown itself, as plain text: as the person last chose, wherever that was. */
export function mdSource(): boolean { try { return localStorage.getItem(SOURCE) === "1"; } catch { return false; } }
export function keepSource(on: boolean) { try { if (on) localStorage.setItem(SOURCE, "1"); else localStorage.removeItem(SOURCE); } catch {} dispatchEvent(new Event(CHOSEN)); }
/** Told when it's chosen anywhere in this page, or in another tab. */
export function onSource(f: () => void) { addEventListener(CHOSEN, f); addEventListener("storage", (e) => { if (e.key === SOURCE || e.key === null) f(); }); }
const CHOSEN = "sb-md-source";
