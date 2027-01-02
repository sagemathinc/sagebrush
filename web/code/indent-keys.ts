// Tab, Shift+Tab, Enter and Backspace in a file's text, where it's edited in a plain textarea (a file's own page, and beside
// a chat): as in the notebook's cells. Tab indents at the caret, or the lines something is selected in (never taking its place);
// Shift+Tab takes that back; Enter begins the next line as far in as this one, one level more after Python's colon. Each is one
// step for the browser's own Undo. Escape, and then Tab, leaves the field, as in a cell.

/** One level of indentation of the text `t`, in a file named `name`: as its first indented line has it, else by its kind. */
export function indentOf(t: string, name: string): string {
  if (/(^|\/)(gnu)?makefile$|\.(mk|go)$/i.test(name)) return "\t";
  const l = /^(?:\t| {2,8}(?=\S))/m.exec(t)?.[0];
  return !l ? "    " : l === "\t" ? l : l.length === 2 ? "  " : "    ";
}
// (as it was when a key here first asked, for as long as the text is edited: Tab itself may change the line it's seen by)
const steps = new WeakMap<HTMLTextAreaElement, string>();
function stepOf(ta: HTMLTextAreaElement, name: string): string {
  const had = steps.get(ta), one = had ?? indentOf(ta.value, name);
  if (!had && /^(\t| {2})/m.test(ta.value)) steps.set(ta, one);
  return one;
}
const put = (ta: HTMLTextAreaElement, a: number, b: number, t: string) => {
  ta.setSelectionRange(a, b);
  if (document.execCommand(t ? "insertText" : "delete", false, t)) return;
  ta.setRangeText(t, a, b, "end");
  ta.dispatchEvent(new Event("input", { bubbles: true }));
};
const left = new WeakSet<HTMLTextAreaElement>();
/** Does what `ev` asks in `ta`, the text of a file named `name`; whether it did (the key is then taken). */
export function indentKeys(ta: HTMLTextAreaElement, ev: KeyboardEvent, name: string): boolean {
  if (ta.readOnly || ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey) return false;
  const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd, from = s ? v.lastIndexOf("\n", s - 1) + 1 : 0, before = v.slice(from, s);
  // (Escape, and then Tab: on to the next thing of the page)
  const leave = left.has(ta);
  if (ev.key === "Escape") {
    left.add(ta);
    // (written in again later, as from View: Tab indents)
    ta.addEventListener("focus", () => left.delete(ta), { once: true });
  } else if (ev.key !== "Shift") left.delete(ta);
  if (ev.key === "Tab") {
    if (leave) return false;
    ev.preventDefault();
    const one = stepOf(ta, name);
    if (!ev.shiftKey && s === e) { put(ta, s, e, one); return true; }
    // (the last line isn't of the selection where that ends before its first letter)
    const end = v.indexOf("\n", e > s && v[e - 1] === "\n" ? e - 1 : e), to = end < 0 ? v.length : end, old = v.slice(from, to);
    const less = one === "\t" ? /^(\t| {1,4})/ : new RegExp(`^(\\t| {1,${one.length}})`);
    // (of several lines, one with nothing but spaces stays as it is, both ways)
    const many = old.includes("\n"), next = old.split("\n").map((l) => (many && !l.trim() ? l : ev.shiftKey ? l.replace(less, "") : l.trim() ? one + l : l)).join("\n");
    if (next === old) return true;
    put(ta, from, to, next);
    // (several lines: all of them selected; in one: what was)
    const by = next.length - old.length, at = (p: number) => Math.min(from + next.length, Math.max(from, p + by));
    if (many) ta.setSelectionRange(from, from + next.length); else ta.setSelectionRange(at(s), at(e));
    return true;
  }
  if (ev.key === "Enter" && !ev.shiftKey) {
    const its = /^[ \t]*/.exec(before)![0], more = /\.(py|pyw|pyx|sage)$/i.test(name) && /:\s*(#.*)?$/.test(before) ? stepOf(ta, name) : "";
    if (!its && !more) return false;
    ev.preventDefault();
    put(ta, s, e, "\n" + its + more);
    return true;
  }
  // (in the spaces a line begins with: back by one level)
  if (ev.key === "Backspace" && !ev.shiftKey && s === e && /^ +$/.test(before)) {
    const n = stepOf(ta, name).replace("\t", "    ").length;
    ev.preventDefault();
    put(ta, s - (before.length % n || n), s, "");
    return true;
  }
  return false;
}
