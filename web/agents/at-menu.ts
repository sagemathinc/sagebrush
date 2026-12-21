// The composer's @ files menu (the prototype's, page landing N6b; spec r1: "@ is how anyone points at a file"): typing @
// in the composer opens a list of files over the registered places: what's open beside the chat and what was opened
// lately first, then the files whose path matches what's typed (fuzzy: its letters in order, the file's name first),
// across every live place. ↑↓ move, Enter or Tab chooses, Escape closes the menu (and only the menu: never the turn
// running); a click chooses too. A file chosen is its canonical address (place:/path) in the text, which the composer
// and the chat show as a chip; the message sent has that plain text. Never "@name". The list is made of DOM nodes and
// textContent; nothing in it is markup.
import type { Address } from "../workspace/address";

/** A file the menu may offer: its address (parsed, and its text as shown and inserted) and whether it's a folder. */
export type AtFile = { addr: Address; text: string; dir: boolean; why?: "open" | "recent" };
export interface AtHooks {
  /** what's open beside the chat, then the files opened lately, newest first (deduplicated by the menu) */
  first(): AtFile[];
  /** every file the places list (the Files tree's index of them); asked again at most every few seconds */
  all(): Promise<AtFile[]>;
  /** the places a file can be found in now, by name, for the hint */
  live(): string[];
  /** the place as a person reads it */
  label(place: string): string;
  /** a path's folder as shown */
  folder(a: Address): string;
}

const MAX = 12;
const SEP = /[\/\s._-]/;

/** How well `q` matches `text`, or null if it doesn't: its letters in order, case aside. Higher is better: a match in
 *  the file's name over one in its folders, a run of letters together over scattered ones, at a word's start over its
 *  middle, a shorter path over a longer. An empty `q` matches everything, equally. */
export function fuzzyScore(q: string, text: string): number | null {
  if (!q) return 0;
  const ql = q.toLowerCase(), t = text.toLowerCase();
  const nameAt = t.lastIndexOf("/") + 1;
  // (the letters matched left to right, each as late a run as keeps the order: scored as they go)
  const scoreFrom = (from: number): number | null => {
    let score = 0, ti = from, run = 0;
    for (let qi = 0; qi < ql.length; qi++) {
      const c = ql[qi];
      let at = t.indexOf(c, ti);
      if (at < 0) return null;
      run = at === ti && qi > 0 ? run + 1 : 0;
      score += 1 + run * 3 + (at === 0 || SEP.test(t[at - 1]) ? 4 : 0) + (at >= nameAt ? 2 : 0);
      ti = at + 1;
    }
    return score;
  };
  // (the whole of it in the name: best; anywhere as one run: next; else in order)
  const inName = t.indexOf(ql, nameAt), whole = t.indexOf(ql);
  let s = inName >= 0 ? 1000 + (inName === nameAt ? 200 : 0) : whole >= 0 ? 500 : 0;
  const f = scoreFrom(inName >= 0 ? inName : whole >= 0 ? whole : 0);
  if (f === null) return null;
  s += f;
  return s - Math.min(100, text.length / 4);
}

/** The menu's files for what's typed: the first ones (open, recent) in their order when nothing's typed; else every
 *  match, best first, the open and recent ones ahead of an equal match; each address once, at most MAX. */
export function rankFiles(q: string, first: AtFile[], all: AtFile[]): AtFile[] {
  const seen = new Set<string>(), out: { f: AtFile; s: number; i: number }[] = [];
  let i = 0;
  for (const f of [...first, ...all]) {
    if (seen.has(f.text)) continue;
    seen.add(f.text);
    const s = fuzzyScore(q, f.text);
    if (s === null) { i++; continue; }
    if (!q && !f.why) continue;
    out.push({ f, s: s + (f.why === "open" ? 30 : f.why === "recent" ? 20 : 0), i: i++ });
  }
  if (q) out.sort((a, b) => b.s - a.s || a.i - b.i);
  return out.slice(0, MAX).map((x) => x.f);
}

/** The menu on the composer `box` (its fields are the textareas inside it). */
export function mountAtMenu(box: HTMLElement, h: AtHooks) {
  let menu: HTMLDivElement | null = null, items: AtFile[] = [], on = 0, ta: HTMLTextAreaElement | null = null;
  // (the places' files, kept a little; asked again after)
  let index: { at: number; list: AtFile[] } | null = null, asking: Promise<void> | null = null;
  const shut = () => { menu?.remove(); menu = null; items = []; };
  const word = () => {
    if (!ta || ta.selectionStart !== ta.selectionEnd) return null;
    const before = ta.value.slice(0, ta.selectionStart ?? 0);
    const m = /(^|[\s(])@([^\s@`]{0,120})$/.exec(before);
    return m ? { start: before.length - m[2].length - 1, q: m[2] } : null;
  };
  const put = (text: string) => {
    const w = word();
    if (!ta || !w) return shut();
    const end = ta.selectionStart ?? w.start;
    ta.value = ta.value.slice(0, w.start) + text + ta.value.slice(end);
    const at = w.start + text.length;
    ta.setSelectionRange(at, at);
    shut();
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    ta.focus();
  };
  // (a path with a space in it: in backticks, so the whole of it is the address)
  const pick = (f: AtFile) => put(`${/\s/.test(f.text) ? "`" + f.text + "`" : f.text} `);
  const div = (cls: string, text: string) => Object.assign(document.createElement("div"), { className: cls, textContent: text });
  const fetchAll = () => {
    if (asking || (index && Date.now() - index.at < 15_000)) return;
    asking = h.all().then((list) => { index = { at: Date.now(), list }; }, () => { index = { at: Date.now(), list: [] }; }).finally(() => { asking = null; if (menu) draw(); });
  };
  const draw = () => {
    const w = word();
    if (!w || !ta) return shut();
    fetchAll();
    items = rankFiles(w.q, h.first(), index?.list ?? []);
    on = Math.min(on, Math.max(0, items.length - 1));
    menu ??= Object.assign(document.createElement("div"), { className: "at-menu" });
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", "Files");
    const rows: HTMLElement[] = [div("at-sec", "Files")];
    items.forEach((f, i) => {
      const b = Object.assign(document.createElement("button"), { type: "button", className: `at-file${i === on ? " on" : ""}` });
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(i === on));
      b.dataset.addr = f.text;
      const name = f.addr.path.split("/").pop() || "/";
      b.append(
        Object.assign(document.createElement("b"), { textContent: `${f.dir ? "📁" : f.addr.place === "cloud" ? "☁" : "📄"} ${name}` }),
        Object.assign(document.createElement("span"), { textContent: `${h.label(f.addr.place)} · ${h.folder(f.addr)}${f.why ? ` · ${f.why}` : ""}` }),
      );
      // (chosen as it's pressed, the field keeping its focus)
      b.onpointerdown = (ev) => { ev.preventDefault(); pick(f); };
      rows.push(b);
    });
    if (!items.length) {
      const live = h.live();
      rows.push(div("at-hint", w.q ? (index ? "No file's path has that" : "Searching…") : live.length ? `Type to find a file in ${live.join(", ")}` : "No place is connected"));
    }
    menu.replaceChildren(...rows);
    if (!menu.isConnected) document.body.append(menu);
    const r = ta.getBoundingClientRect();
    menu.style.left = `${Math.round(r.left + scrollX)}px`;
    menu.style.top = `${Math.round(Math.max(8, r.top - Math.min(320, menu.offsetHeight) - 6) + scrollY)}px`;
    menu.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  };
  box.addEventListener("input", (e) => { if (e.target instanceof HTMLTextAreaElement) { ta = e.target; on = 0; draw(); } });
  // (first, in the capture phase, while the menu is open: its keys are the menu's, not the editor's or the page's; an
  //  Escape here closes the menu and goes no further, so it never stops a running turn)
  box.addEventListener("keydown", (e) => {
    if (!menu || !(e.target instanceof HTMLTextAreaElement) || e.isComposing) return;
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) { e.preventDefault(); e.stopPropagation(); on = (on + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length; draw(); }
    else if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && items.length) { e.preventDefault(); e.stopPropagation(); pick(items[on]); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); }
  }, true);
  // (the caret moved elsewhere by a click: the menu follows what's before it now)
  box.addEventListener("pointerup", () => setTimeout(() => { if (menu) draw(); }, 0));
  box.addEventListener("focusout", () => setTimeout(() => { if (!box.contains(document.activeElement)) shut(); }, 150));
  return { shut, isOpen: () => !!menu };
}
