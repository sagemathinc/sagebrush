// The editor's one menu, for a page that wants it behind a button of its own (a small "…"): styles, a text color,
// headings, lists, a formula, a link, and the Markdown itself, each with its key. All of them work in the source view too.
// The page puts the button where it likes and calls `menu` when it's pressed.
import type { Editor } from "./editor.ts";

const MAC = /Mac|iPhone|iPad/.test(navigator.platform), CTRL = MAC ? "⌘" : "Ctrl+", SHIFT = MAC ? "⇧⌘" : "Ctrl+Shift+";
// (the name Model.act knows it by, what it says, its key; null: a line between)
const ITEMS: ([string, string, string] | null)[] = [["strong", "Bold", CTRL + "B"], ["em", "Italic", CTRL + "I"], ["u", "Underline", CTRL + "U"], ["del", "Strikethrough", SHIFT + "X"], ["code", "Code", CTRL + "E"], ["color", "Text color…", ""], null,
  ["h2", "Heading", MAC ? "⌃⌥2" : "Ctrl+Alt+2"], ["bullet", "List", SHIFT + "8"], ["number", "Numbered list", SHIFT + "7"], ["task", "Checklist", SHIFT + "9"], ["space", "Space between items", SHIFT + "L"], ["quote", "Quote", SHIFT + "."], ["block", "Code block", ""], ["math", "Formula", ""], ["link", "Link…", CTRL + "K"], ["file", "Picture or file…", ""], null,
  ["source", "Show the Markdown", SHIFT + "M"]];
const MARKS = ["strong", "em", "u", "del", "code"], COLORS = ["darkred", "red", "darkorange", "goldenrod", "green", "teal", "blue", "purple"];
const PICTURES = "image/" + "*"; // (in two parts: test/tsc-web.test.ts takes the two signs together for a comment's start)
const el = (tag: string, cls = "", ...kids: any[]): any => { const e = document.createElement(tag); e.className = cls; e.append(...kids); return e; };
const button = (text: any, title: string, f: () => void) => { const b = el("button", "", text); b.type = "button"; if (title) { b.title = title; b.setAttribute("aria-label", title); } b.tabIndex = -1; b.onmousedown = (e) => e.preventDefault(); b.onclick = f; return b; };

/** Does what the item `k` does; `at`: where the colors open. */
export function press(e: Editor, k: string, at?: HTMLElement, accept = "") {
  const slot = e.m.slot;
  e.focus();
  if (k === "source") return e.setRaw(!e.ta);
  if (slot && !e.ta) e.toSlot(slot);
  if (k === "color") { if (at) colors(e, at); }
  else if (k === "file") { const i = el("input"); i.type = "file"; i.multiple = true; i.accept = accept; i.onchange = () => e.pasted({ files: i.files, getData: () => "" }); i.click(); }
  else e.act(k);
}

let open: { close(): void; at: HTMLElement } | null = null;
/** `p`, open at the button `at` until something in it is chosen, a press elsewhere, Escape, any key that isn't for it, or
 *  the editor's end. While it's open its keys (the arrows, Enter, Escape) go nowhere else, nor does any key
 *  pressed with the focus in it. */
function popup(e: Editor, at: HTMLElement, p: HTMLElement, byKey: boolean) {
  open?.close();
  const gone = new AbortController(), signal = gone.signal, all = () => [...p.querySelectorAll("button")];
  const close = () => { p.remove(); gone.abort(); at.setAttribute("aria-expanded", "false"); if (open?.at === at) open = null; };
  open = { close, at };
  at.setAttribute("aria-expanded", "true");
  p.onmousedown = (x) => { if ((x.target as Element).tagName !== "INPUT") x.preventDefault(); }; // (the caret stays in the text)
  document.body.append(p);
  const r = at.getBoundingClientRect();
  p.style.left = Math.max(4, Math.min(r.left, innerWidth - p.offsetWidth - 8)) + "px";
  p.style.top = Math.max(4, r.top > p.offsetHeight + 8 || r.top > innerHeight - r.bottom ? r.top - p.offsetHeight - 6 : r.bottom + 6) + "px";
  if (byKey) all()[0]?.focus();
  e.gone.signal.addEventListener("abort", close, { signal });
  addEventListener("mousedown", (x) => { if (!p.contains(x.target as Node) && !at.contains(x.target as Node)) close(); }, { capture: true, signal });
  addEventListener("keydown", (x) => {
    if (/^(Shift|Control|Alt|Meta)$/.test(x.key)) return;
    const take = () => { x.preventDefault(); x.stopImmediatePropagation(); }, bs = all(), i = bs.indexOf(document.activeElement as any), n = bs.length;
    const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i < 0 ? n - 1 : i - 1, ArrowLeft: i < 0 ? n - 1 : i - 1, Home: 0, End: n - 1 }[x.key];
    if (x.key === "Escape") { take(); close(); e.focus(); }
    else if (to !== undefined && !x.ctrlKey && !x.metaKey && !x.altKey) { take(); bs[(to + n) % n].focus(); }
    else if (i >= 0 && (x.key === "Enter" || x.key === " ")) { take(); bs[i].click(); }
    else if (x.key === "Tab") { take(); close(); e.focus(); }
    else if (!p.contains(document.activeElement)) close(); // (typing goes on)
    else x.stopImmediatePropagation(); // (nor the page's: on a board Delete would delete the note being written, Ctrl+Z undo an earlier step)
  }, { capture: true, signal });
  return close;
}

function colors(e: Editor, at: HTMLElement, byKey = false) {
  const p = el("div", "me-colors"), now = e.m.colourAt();
  const set = (c: string | null) => { close(); e.focus(); e.act("color", c); };
  const pick = el("input");
  pick.type = "color"; pick.value = /^#[\da-f]{6}$/i.test(now ?? "") ? now : "#8b0000"; pick.onchange = () => set(pick.value);
  COLORS.forEach((c, i) => { const b = button("", c, () => set(c)); b.className = "me-sw" + (c === now ? " me-on" : ""); b.style.setProperty("--c", c); p.append(b); if (i === 3) p.append(button("No color", "No color", () => set(null))); });
  p.append(el("label", "", "Other…", pick));
  const close = popup(e, at, p, byKey);
}

/** The button that shows the Markdown itself, as plain text, and the text as it looks again: one click either way. */
export function plain(): HTMLButtonElement & { of(e: Editor | null): void } {
  let e: Editor | null = null;
  const b = Object.assign(document.createElement("button"), { type: "button", className: "me-plain", textContent: "Markdown", title: `Show the Markdown (${SHIFT}M)` });
  b.onmousedown = (x) => x.preventDefault(); // (the caret stays in the text)
  b.onclick = () => { if (e) press(e, "source"); };
  return Object.assign(b, { of(x: Editor | null) { e = x; b.setAttribute("aria-pressed", String(!!x?.ta)); } });
}
/** Opens the menu for `e` at the button `at`, or closes it if it's open there. `byKey`: the button was pressed with a key,
 *  so the first item gets the focus. `file`: false leaves out "Picture or file…" where the page has a button of its own
 *  for that, "Picture…" is for a page that takes pictures only; one that takes no files has none anyway. */
export function menu(e: Editor, at: HTMLElement, { byKey = false, file = true }: { byKey?: boolean; file?: boolean | "Picture…" } = {}) {
  if (open?.at === at) return open.close();
  e.readRaw();
  const p = el("div", "me-menu"), m = e.m, spaced = m.spaced();
  p.setAttribute("role", "menu"); p.setAttribute("aria-label", "Formatting");
  for (const t of ITEMS) {
    if (!t) { p.append(el("hr")); continue; }
    const [k, text, key] = t;
    if ((k === "file" && !(file && e.o.addFile)) || (k === "space" && spaced === null)) continue;
    const on = k === "source" ? !!e.ta : MARKS.includes(k) ? m.has(k) : k === "space" ? !!spaced : null;
    const b = button(el("span", "", k === "file" && typeof file === "string" ? file : text), "", () => { const key = p.contains(document.activeElement); close(); if (k === "color") { e.focus(); colors(e, at, key); } else press(e, k, at, typeof file === "string" ? PICTURES : ""); });
    b.dataset.k = k;
    b.append(el("kbd", "", key));
    b.setAttribute("role", on === null ? "menuitem" : "menuitemcheckbox");
    if (on !== null) b.setAttribute("aria-checked", String(on));
    p.append(b);
  }
  const close = popup(e, at, p, byKey);
}
