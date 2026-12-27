// An open model's settings under the composer: ONE quiet line (its name, where it runs, its temperature and steps,
// what's left of its key) that opens a menu (lineMenu): another model, one more, and "Model settings…", a dialog where each is changed (William, Dec 20: the row of
// boxed menus was "ugly and huge and cluttered ... Maybe some very minimal compact version of it, and click for a modal
// to adjust each parameter"). The line warns, in one short amber word each, only when it matters: a key that has
// expired or expires within a day, less than a fifth of its credit left, providers that may train on the prompts.
// Used for a chat's model in this browser (open-model.ts drawOptions) and for a chat on a host, whatever its agent (page/host-agents.ts drawLineOf).
import { focusBack } from "../../workspace/focus-back";
import { rowOf, rows } from "../page/runs-on";
import type { KeyInfo } from "./core-backends";

/** How much a model's answers vary, and the most steps of a turn, as they're chosen: the same words for a model in the page
 *  and on a host. 0 steps: no limit. */
export const TEMPERATURES = [0, 0.3, 0.7, 1], STEPS = [12, 24, 50, 100, 200, 500, 0];
export const TEMPERATURE_NOTE = "0 gives the steadiest answers; higher ones vary more.";
export const STEPS_NOTE = "The most model steps in one turn before it must answer. Unlimited: until it answers, you press Stop, or your key's limit is reached.";
/** The choices, one chosen already that isn't among them (an older page's, say) in its place. */
const withOne = (all: number[], n: number) => (all.includes(n) ? all : [...all.filter((x) => x && x < n), n, ...all.filter((x) => !x || x > n)]);
export const temperatureRows = (n: number) => (TEMPERATURES.includes(n) ? TEMPERATURES : [...TEMPERATURES, n].sort((a, b) => a - b)).map((x) => ({ v: String(x), t: String(x) }));
export const stepRows = (n: number) => withOne(STEPS, n).map((x) => ({ v: String(x), t: x ? String(x) : "Unlimited" }));
export const stepWords = (n: number) => (n ? `${n} steps` : "∞ steps");

const DAY = 86_400_000;
/** The line's warnings (nothing for the defaults: training not allowed, a key with time and credit left). */
export function lineWarnings(o: { keyInfo?: KeyInfo | null; allowCollection?: boolean; now?: number }): string[] {
  const w: string[] = [], now = o.now ?? Date.now(), i = o.keyInfo;
  if (i?.expires) {
    const t = Date.parse(i.expires);
    if (Number.isFinite(t)) { if (t <= now) w.push("key expired"); else if (t - now <= DAY) w.push("key expires soon"); }
  }
  if (i && i.limit !== null && i.limit > 0 && i.remaining !== null) {
    if (i.remaining <= 0) w.push("no credit left");
    else if (i.remaining < 0.2 * i.limit) w.push("credit low");
  }
  if (o.allowCollection) w.push("may train on prompts");
  return w;
}
/** What's left of a key, short ("$1.73 left"); nothing for a key with no limit (the dialog says that). */
export const leftWords = (i: KeyInfo | null | undefined) => (i && i.limit !== null && i.remaining !== null ? `$${Math.max(0, i.remaining).toFixed(2)} left` : "");
(globalThis as any).__sbOmLineWarnings = lineWarnings;
(globalThis as any).__sbOmLeftWords = leftWords;

const GEAR = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7"/><circle cx="10.5" cy="4.5" r="1.5"/><circle cx="5.5" cy="11.5" r="1.5"/></svg>`;

let styled = false;
function style() {
  if (styled) return; styled = true;
  const s = document.createElement("style");
  s.textContent = `
  #agent-opts:has(> .om-line) { gap: 0; } #agent-opts > .om-level { font-size: 12.5px; margin-right: 8px; flex: none; }
  .om-line { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; max-width: 100%; min-width: 0; font-size: 12.5px; line-height: 1.7; color: var(--muted, #6b6a63); cursor: pointer; white-space: nowrap; padding: 0 6px; border-radius: 6px; }
  .om-line:hover, .om-line:focus-visible { color: var(--ink, #24231f); background: light-dark(rgba(0,0,0,.045), rgba(255,255,255,.0607)); }
  .om-line:focus-visible { outline: 2px solid var(--accent2, #4a6b49); outline-offset: 1px; }
  .om-line .om-l-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .om-line .om-l-warn { flex: none; margin-left: 8px; color: light-dark(#a3530f, #d99060); font-weight: 600; }
  .om-line .om-l-gear { flex: none; display: inline-flex; margin-left: 7px; }
  @media (max-width: 640px) { .om-line .om-l-where, .om-line .om-l-bit { display: none; } }
  .om-menu { position: fixed; z-index: 60; box-sizing: border-box; min-width: 240px; max-width: min(360px, calc(100vw - 16px)); overflow-y: auto; overscroll-behavior: contain; padding: 6px; background: var(--card, #fff); color: var(--ink, #24231f); border: 1px solid var(--line, #e3e0d6); border-radius: 12px; box-shadow: 0 8px 28px #0000002a; font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
  .om-menu [role=group] + [role=group] { border-top: 1px solid var(--line, #e3e0d6); margin-top: 5px; padding-top: 5px; }
  .om-menu h4 { margin: 0; padding: 3px 10px 2px; font-size: 12px; font-weight: 600; color: var(--muted, #6b6a63); }
  .om-menu button { all: unset; box-sizing: border-box; display: flex; gap: 6px; width: 100%; padding: 6px 10px; border-radius: 8px; cursor: pointer; overflow-wrap: anywhere; }
  .om-menu button::before { content: ""; flex: none; width: 16px; } .om-menu button[aria-checked="true"]::before { content: "✓"; }
  .om-menu button:hover, .om-menu button:focus { background: var(--side, #f3f1ea); }
  .om-menu button:focus-visible { outline: 2px solid var(--accent2, #4a6b49); outline-offset: -2px; }
  .om-menu p { margin: 5px 0 0; padding: 6px 10px 3px; border-top: 1px solid var(--line, #e3e0d6); font-size: 12.5px; color: var(--muted, #6b6a63); }
  @media (pointer: coarse) { .om-menu button { padding: 11px 10px; font-size: 15px; } }
  dialog.om-set-dlg { border: 1px solid var(--line, #e3e0d6); border-radius: 12px; padding: 0; width: min(460px, calc(100vw - 24px)); background: var(--card, #fff); color: var(--ink, #24231f); box-shadow: 0 12px 40px rgba(0,0,0,.18); font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
  dialog.om-set-dlg::backdrop { background: rgba(20,20,15,.3); }
  .om-set-head { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px 10px 18px; }
  .om-set-head h2 { margin: 0; font-size: 16px; font-weight: 650; }
  .om-set-x { all: unset; cursor: pointer; width: 30px; height: 30px; display: grid; place-items: center; border-radius: 7px; color: var(--muted, #6b6a63); font-size: 20px; line-height: 1; }
  .om-set-x:hover, .om-set-x:focus-visible { background: light-dark(rgba(0,0,0,.06), rgba(255,255,255,.081)); color: var(--ink, #24231f); }
  .om-set-sec { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 2px 14px; padding: 11px 18px; border-top: 1px solid var(--line, #e3e0d6); }
  .om-set-sec:last-child { padding-bottom: 16px; }
  .om-set-sec h3 { margin: 0; padding-top: 5px; font-size: 13px; font-weight: 600; color: var(--muted, #6b6a63); }
  .om-set-body { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .om-set-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 30px; }
  .om-set-val { min-width: 0; overflow-wrap: anywhere; }
  .om-set-note { margin: 0; font-size: 12.5px; color: var(--muted, #6b6a63); }
  .om-set-dlg select, .om-set-dlg .om-change { font: inherit; font-size: 13.5px; padding: 4px 8px; border: 1px solid var(--line, #e3e0d6); border-radius: 7px; background: var(--card, #fff); color: inherit; cursor: pointer; }
  .om-set-dlg .om-change { flex: none; }
  .om-set-dlg label { display: flex; gap: 8px; align-items: flex-start; cursor: pointer; }
  .om-set-dlg label input { margin: 3px 0 0; flex: none; }
  .om-set-dlg p { margin: 0; }
  .om-set-dlg .om-keyinfo { font-size: inherit; color: inherit; }
  .om-set-dlg .om-warn, .om-set-dlg .om-keyinfo.om-warn { color: light-dark(#a3530f, #d99060); }
  @media (max-width: 640px) {
    dialog.om-set-dlg { width: 100vw; max-width: 100vw; margin: auto 0 0; border-radius: 14px 14px 0 0; border-left: 0; border-right: 0; border-bottom: 0; }
    .om-set-sec { grid-template-columns: minmax(0, 1fr); }
    .om-set-sec h3 { padding-top: 0; }
  }`;
  document.head.append(s);
}

export type LineParts = {
  /** its label ("gpt-oss-20b · OpenRouter"): the first part is the name, shown on a phone too */
  label: string;
  /** short facts after it ("temp 0", "12 steps", "$1.73 left"); empty ones are left out */
  bits: string[];
  warns: string[];
  /** the model's thinking levels, beside the line as Claude's and Codex's are: none for a model that has none */
  level?: { of: string[]; usual: string; chosen?: string; set: (v: string) => void };
  /** which chat it's of (a late repaint of another chat's line never lands) */
  chat: string;
};
/** The line, drawn into `box` (the composer's #agent-opts); a click opens its menu. */
export function drawLine(box: HTMLElement, p: LineParts, open: () => void): HTMLButtonElement {
  style();
  // (the same line again (the page redraws as an answer streams): the button kept, so a click on it, pressed while a
  //  redraw comes, still lands)
  const sig = JSON.stringify([p.chat, p.label, p.bits.filter(Boolean), p.warns, p.level?.of, p.level?.usual]);
  const word = (v: string) => (v === "none" ? "Off" : v[0].toUpperCase() + v.slice(1));
  const tune = (s: HTMLSelectElement | null) => { if (!s || !p.level) return; const { chosen, of, usual, set } = p.level; s.value = chosen && of.includes(chosen) ? rowOf(chosen, usual) : ""; s.onchange = () => set(s.value); };
  const was = box.querySelector<HTMLButtonElement>(":scope > .om-line");
  if (was && was.dataset.sig === sig) { was.onclick = open; tune(box.querySelector(":scope > .om-level")); box.hidden = false; return was; }
  const span = (cls: string, text: string) => Object.assign(document.createElement("span"), { className: cls, textContent: text });
  const [name, ...where] = p.label.split(" · ");
  const b = Object.assign(document.createElement("button"), { type: "button", className: "om-line" });
  b.dataset.chat = p.chat;
  b.dataset.sig = sig;
  b.setAttribute("aria-label", `Model and settings: ${[p.label, ...p.bits.filter(Boolean)].join(", ")}`);
  b.setAttribute("aria-haspopup", "menu");
  const bits = p.bits.filter(Boolean);
  b.title = `${[p.label, ...bits].join(" · ")}${p.warns.length ? ` (${p.warns.join(", ")})` : ""}: change the model, or its settings`;
  const text = span("om-l-text", "");
  text.append(span("om-l-name", name), ...(where.length ? [span("om-l-where", ` · ${where.join(" · ")}`)] : []), ...bits.map((x) => span("om-l-bit", ` · ${x}`)));
  const gear = span("om-l-gear", ""); gear.innerHTML = GEAR;
  b.append(text, ...p.warns.map((w) => span("om-l-warn", w)), gear);
  b.onclick = open;
  const s = p.level ? Object.assign(document.createElement("select"), { className: "om-level" }) : null;
  if (s) { s.title = "Thinking level"; s.setAttribute("aria-label", "Thinking level"); for (const r of rows(p.level!.of.map((v) => ({ v, t: word(v) })), { v: p.level!.usual, t: word(p.level!.usual) }, "")) s.append(new Option(r.t, r.v)); tune(s); }
  const on = !!was && document.activeElement === was;
  box.replaceChildren(...(s ? [s] : []), b);
  if (on) b.focus({ preventScroll: true });
  box.hidden = false;
  return b;
}
/** The line now in `box` if it's this chat's. */
export const lineOf = (box: HTMLElement, chat: string) => { const b = box.querySelector<HTMLButtonElement>(":scope > .om-line"); return b && b.dataset.chat === chat ? b : null; };

export type MenuPart = { title?: string; rows: { t: string; /** one of several, and whether it's the one chosen */ on?: boolean; run: () => void }[] };
let shut: (() => void) | null = null;
/** What the line opens, just above it (`at`: the line as it is now): the models, one of them marked, and what else there is
 *  to choose; `note`, under it all. ↑ and ↓ move in it, Enter chooses, and Escape or a press elsewhere closes it. */
export function lineMenu(at: () => HTMLElement | null, parts: MenuPart[], note: string): void {
  style();
  if (shut) return shut();
  const menu = document.createElement("div");
  menu.className = "om-menu"; menu.setAttribute("role", "menu"); menu.setAttribute("aria-label", "Model and settings");
  for (const p of parts) {
    if (!p.rows.length) continue;
    const g = document.createElement("div"); g.setAttribute("role", "group");
    if (p.title) { g.setAttribute("aria-label", p.title); g.append(Object.assign(document.createElement("h4"), { textContent: p.title })); }
    for (const r of p.rows) {
      const b = Object.assign(document.createElement("button"), { type: "button", textContent: r.t, tabIndex: -1 });
      b.setAttribute("role", r.on === undefined ? "menuitem" : "menuitemradio");
      if (r.on !== undefined) b.setAttribute("aria-checked", String(r.on));
      b.onclick = () => { shut?.(); at()?.focus({ preventScroll: true }); if (!r.on) r.run(); };
      g.append(b);
    }
    menu.append(g);
  }
  if (note) menu.append(Object.assign(document.createElement("p"), { textContent: note }));
  const place = () => {
    const r = at()?.getBoundingClientRect();
    if (!r?.width) return shut?.();
    menu.style.bottom = `${innerHeight - r.top + 4}px`; menu.style.maxHeight = `${Math.max(120, r.top - 12)}px`;
    menu.style.left = `${Math.max(8, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`;
  };
  const away = (e: Event) => { const t = e.target as Node; if (!menu.contains(t) && !at()?.contains(t)) shut?.(); };
  shut = () => { shut = null; menu.remove(); removeEventListener("pointerdown", away, true); removeEventListener("resize", place); at()?.setAttribute("aria-expanded", "false"); };
  menu.addEventListener("keydown", (e) => {
    // (Escape closes this, and stops no turn)
    e.stopPropagation();
    const all = [...menu.querySelectorAll("button")], i = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === "ArrowDown" ? all[(i + 1) % all.length] : e.key === "ArrowUp" ? all[(i + all.length - 1) % all.length] : e.key === "Home" ? all[0] : e.key === "End" ? all.at(-1) : null;
    if (to) { e.preventDefault(); to.focus(); }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); shut?.(); at()?.focus({ preventScroll: true }); }
  });
  document.body.append(menu);
  at()?.setAttribute("aria-expanded", "true");
  place();
  addEventListener("pointerdown", away, true); addEventListener("resize", place);
  (menu.querySelector<HTMLElement>('[aria-checked="true"]') ?? menu.querySelector("button"))?.focus();
}

export type Section = { title: string; body: (Node | string)[]; cls?: string };
/** The "Model settings" dialog, and the page's own Settings (page/settings.ts): its sections, each a title and its controls (which apply at once); closed by Esc, a
 *  click outside it, × or Done, focus then back on the line, unless it's somewhere by then. */
export function settingsDialog(sections: Section[], returnTo: () => HTMLElement | null, title = "Model settings"): HTMLDialogElement {
  style();
  document.querySelector("dialog.om-set-dlg")?.remove();
  const d = document.createElement("dialog");
  d.className = "om-set-dlg";
  d.setAttribute("aria-labelledby", "om-set-title");
  const head = document.createElement("div"); head.className = "om-set-head";
  const h = Object.assign(document.createElement("h2"), { id: "om-set-title", textContent: title });
  const x = Object.assign(document.createElement("button"), { type: "button", className: "om-set-x", textContent: "×", title: "Close" });
  x.setAttribute("aria-label", "Close");
  x.onclick = () => d.close();
  head.append(h, x);
  d.append(head);
  for (const s of sections) {
    const sec = document.createElement("section"); sec.className = `om-set-sec${s.cls ? ` ${s.cls}` : ""}`;
    const body = document.createElement("div"); body.className = "om-set-body";
    body.append(...s.body);
    sec.append(Object.assign(document.createElement("h3"), { textContent: s.title }), body);
    d.append(sec);
  }
  // (a click on the backdrop: outside the dialog's box)
  d.addEventListener("click", (e) => { if (e.target !== d) return; const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); });
  d.addEventListener("keydown", (e) => e.stopPropagation());
  d.addEventListener("close", () => { d.remove(); focusBack(returnTo); });
  document.body.append(d);
  d.showModal();
  return d;
}
/** A row: its value (or control) on the left, more controls on the right. */
export function row(...kids: (Node | string)[]): HTMLElement { const r = document.createElement("div"); r.className = "om-set-row"; r.append(...kids); return r; }
export function note(text: string, cls = ""): HTMLElement { return Object.assign(document.createElement("p"), { className: `om-set-note${cls ? ` ${cls}` : ""}`, textContent: text }); }
export function tick(cls: string, label: string, on: boolean, set: (v: boolean) => void): HTMLLabelElement {
  const c = Object.assign(document.createElement("input"), { type: "checkbox", checked: on, className: cls });
  c.onchange = () => set(c.checked);
  const l = document.createElement("label"); l.append(c, Object.assign(document.createElement("span"), { textContent: label }));
  return l;
}
