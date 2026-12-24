// A row of buttons for the editor, for a page that wants one: styles, headings, lists, a text color, a file, and the
// Markdown itself. Where it goes, whether it shows, and Send are the page's. The buttons never take the focus.
import type { Editor } from "./editor.ts";

// (the key, what is on the button, its title; null: a gap)
const TOOLS: ([string, string, string] | null)[] = [["strong", "B", "Bold"], ["em", "I", "Italic"], ["u", "U", "Underline (Ctrl+U)"], ["del", "S", "Strikethrough"], ["color", "A", "Text color"], ["code", "<>", "Code"], null,
  ["h2", "H", "Heading"], ["bullet", "•", "List"], ["number", "1.", "Numbered list"], ["task", "☑", "Tasks"], ["space", "↕", "Space between list items, or none (Ctrl+Shift+L)"], ["quote", "❝", "Quote"], ["block", "{ }", "Code block"], ["math", "∑", "Formula"], ["link", "🔗", "Link"], ["file", "📎", "Add a picture or file"]];
const MARKS = ["strong", "em", "u", "del", "code"], COLORS = ["darkred", "red", "darkorange", "goldenrod", "green", "teal", "blue", "purple"];
const el = (tag: string, cls = "", ...kids: any[]): any => { const e = document.createElement(tag); e.className = cls; e.append(...kids); return e; };
const button = (text: any, title: string, f: () => void) => { const b = el("button", "", text); b.type = "button"; b.title = title; b.setAttribute("aria-label", title); b.onmousedown = (e) => e.preventDefault(); b.onclick = f; return b; };

/** Does what the button `k` does. */
export function press(e: Editor, k: string, at?: HTMLElement) {
  if (k === "source") { e.focus(); e.setRaw(!e.ta); return; }
  if (e.ta && k !== "file") return;
  const slot = e.m.slot;
  e.focus();
  if (slot) e.toSlot(slot);
  if (MARKS.includes(k)) e.edit("mark", (m) => m.toggle(k));
  else if (k === "color") { if (at) colors(e, at); }
  else if (k === "space") e.edit("space", (m) => m.space());
  else if (k === "link") e.askLink();
  else if (k === "math") e.edit("math", (m) => { m.fill(); const t = m.a !== m.f ? m.T.slice(m.lo, m.hi) : "x"; m.erase(); const p = m.a; m.cut([[p, p, `$${t}$`]]); m.a = p + 1; m.f = p + 1 + t.length; });
  else if (k === "file") { const i = el("input"); i.type = "file"; i.multiple = true; i.onchange = () => e.pasted({ files: i.files, getData: () => "" }); i.click(); }
  else e.edit("block", (m) => m.block(k === "block" ? "code" : k));
}

let open: (() => void) | null = null;
function colors(e: Editor, at: HTMLElement) {
  if (open) return open();
  const p = el("div", "me-colors"), now = e.m.colourAt(), r = at.getBoundingClientRect(), gone = new AbortController(), signal = gone.signal;
  const close = (open = () => { p.remove(); gone.abort(); open = null; }), set = (c: string | null) => { close(); e.focus(); e.edit("color", (m) => m.colour(c)); };
  p.onmousedown = (x) => { if (x.target.tagName !== "INPUT") x.preventDefault(); };
  const pick = el("input");
  pick.type = "color"; pick.value = /^#[\da-f]{6}$/i.test(now ?? "") ? now : "#8b0000"; pick.onchange = () => set(pick.value);
  COLORS.forEach((c, i) => { const b = button("", c, () => set(c)); b.className = "me-sw" + (c === now ? " me-on" : ""); b.style.setProperty("--c", c); p.append(b); if (i === 3) p.append(button("No color", "No color", () => set(null))); });
  p.append(el("label", "", "Other…", pick));
  document.body.append(p);
  p.style.left = Math.max(4, Math.min(r.left, innerWidth - p.offsetWidth - 8)) + "px";
  p.style.top = (r.top > p.offsetHeight + 60 ? r.top - p.offsetHeight - 6 : r.bottom + 6) + "px";
  addEventListener("mousedown", (x) => { if (!p.contains(x.target) && !at.contains(x.target as Node)) close(); }, { capture: true, signal });
  addEventListener("keydown", (x) => { if (x.key === "Escape") { x.preventDefault(); x.stopPropagation(); } close(); }, { capture: true, signal });
}

/** The row, for the editor `which()` says (null: none now). `which` isn't asked before then: call
 *  `refresh` from its `onSelect` and `onMode`. With the
 *  class `me-slim` it shows nothing, or while the Markdown itself is shown, the way back from it. */
export function buttons(which: () => Editor | null): { el: HTMLElement; refresh(): void } {
  const row = el("div", "me-tools"), press1 = (k: string, b: HTMLElement) => { const e = which(); if (e) { press(e, k, b); refresh(); } };
  row.setAttribute("role", "toolbar"); row.setAttribute("aria-label", "Formatting");
  for (const t of TOOLS) {
    if (!t) { row.append(el("i")); continue; }
    const b = button(el("span", "", t[1]), t[2], () => press1(t[0], b));
    b.dataset.k = t[0];
    row.append(b);
  }
  const source = button("Markdown", "The Markdown itself (Ctrl+Shift+M)", () => press1("source", source));
  source.dataset.k = "source";
  row.append(source);
  const refresh = () => {
    const e = which(), rich = e && !e.ta;
    for (const b of row.querySelectorAll("[data-k]")) {
      const k = b.dataset.k, on = !!e && (k === "source" ? !!e.ta : !!rich && (MARKS.includes(k) ? e.m.has(k) : k === "space" && !!e.m.spaced()));
      b.classList.toggle("me-on", on);
      if (MARKS.includes(k) || k === "source") b.setAttribute("aria-pressed", String(on));
      if (k === "color") b.style.setProperty("--c", (rich && e.m.colourAt()) || "darkred");
    }
  };
  return { el: row, refresh };
}
