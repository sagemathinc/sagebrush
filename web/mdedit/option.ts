// Whether the person has turned the new Markdown editor on: ?editor=new, kept for this browser; ?editor=plain turns it
// off again. Read as the page loads, before a page changes its own address. A touch screen keeps the plain editors.
const KEY = "sagebrush-md-editor";
try {
  const q = new URLSearchParams(location.search).get("editor");
  if (q === "new") localStorage.setItem(KEY, "1"); else if (q === "plain") localStorage.removeItem(KEY);
} catch {}
export function mdWanted(): boolean {
  try { return localStorage.getItem(KEY) === "1" && !matchMedia("(pointer: coarse)").matches; } catch { return false; }
}
