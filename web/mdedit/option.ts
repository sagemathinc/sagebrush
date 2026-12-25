// Whether Markdown is written in the new editor (web/mdedit): it is in the Agents page's next UI (`sb-ui`, kept in this
// browser: agents/page/ui-flag.ts), its boards and notebooks too, and elsewhere once turned on. ?editor=new turns it on,
// ?editor=plain off, both kept for this browser. Read as the page loads, before a page changes its own address. A touch
// screen keeps the plain editors.
const KEY = "sagebrush-md-editor", SOURCE = "sagebrush-md-source";
try {
  const q = new URLSearchParams(location.search).get("editor");
  if (q === "new" || q === "plain") localStorage.setItem(KEY, q === "new" ? "1" : "0");
} catch {}
export function mdWanted(): boolean {
  try { return (localStorage.getItem(KEY) ?? (localStorage.getItem("sb-ui") === "next" ? "1" : "0")) === "1" && !matchMedia("(pointer: coarse)").matches; } catch { return false; }
}
/** Whether it shows the Markdown itself, as plain text: as the person last chose, wherever that was. */
export function mdSource(): boolean { try { return localStorage.getItem(SOURCE) === "1"; } catch { return false; } }
export function keepSource(on: boolean) { try { if (on) localStorage.setItem(SOURCE, "1"); else localStorage.removeItem(SOURCE); } catch {} }
