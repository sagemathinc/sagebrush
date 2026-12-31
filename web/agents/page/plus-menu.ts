// The message box's + (the next UI): one small menu, "Attach files…" and "What it may use…", the second with a few words
// on what's on. What it may use opens a sheet: for an agent in this browser, each place in Files with Off, Read, and
// Read and write (page/may-use.ts, which the agents' tools ask); for a chat on a host, what its agent there may do
// (`hostUse`, host-agents.ts). Every choice applies as it's made. Nothing here stands under the message box, and the
// words an agent writes never reach this module.
import { focusBack } from "../../workspace/focus-back";
import { locations, onLocations } from "../../workspace/locations";
import { hooks, type MayUseRow } from "./hooks";
import { canChange, chosen, isForNew, least, LEVELS, MINE, onMayUse, placesOf, setPlace, useForNew, type Level } from "./may-use";

const WORDS: Record<Level, string> = { off: "Off", read: "Read", write: "Read and write" };
type Row = { id: string; label: string; sort: string; change: boolean };
/** The places there are: this browser's files first, whether or not they are open yet. */
function rows(): Row[] {
  const all = locations().map((l) => ({ id: l.id, label: l.id === MINE ? "My files" : l.label, sort: l.kind === "browser" ? "" : l.kind === "machine" ? "host" : "Cloud", change: canChange(l) }));
  return [all.find((r) => r.id === MINE) ?? { id: MINE, label: "My files", sort: "", change: true }, ...all.filter((r) => r.id !== MINE)];
}
const levelOf = (chat: string, r: Row): Level => least(r.change ? "write" : "read", chosen(placesOf(chat), r.id));
/** What's on, in a few words: "My files: read, moon: read". */
export function placesWords(chat: string): string {
  const on = rows().map((r) => ({ r, l: levelOf(chat, r) })).filter((x) => x.l !== "off");
  return on.length ? on.slice(0, 2).map((x) => `${x.r.label}: ${WORDS[x.l].toLowerCase()}`).join(", ") + (on.length > 2 ? `, ${on.length - 2} more` : "") : "Nothing";
}

/** What a chat on a host is given to choose from (page/host-may.ts): what's chosen, in a few words, and its choices. */
export type HostUse = { words: string; draw(into: HTMLElement): () => void };
export type PlusDeps = {
  chat(): string;
  /** "Attach files…": the file picker, as + did by itself */
  attach(): void;
  /** the chat's agent is one of this browser's, or none is chosen yet: its places are for it */
  here(chat: string): boolean;
  /** a chat on a host: its choice there; null: not one, or there is none for its agent */
  hostUse?(chat: string): HostUse | null;
};

const CSS = `
#plus-menu { position: absolute; left: 8px; bottom: 52px; z-index: 30; box-sizing: border-box; min-width: 250px; max-width: calc(100% - 16px); background: var(--card); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 8px 28px #0000002a; padding: 6px; display: flex; flex-direction: column; gap: 2px; }
.composer #plus-menu button { text-align: left; border: 0; background: transparent; padding: 8px 12px; border-radius: 8px; font: inherit; cursor: pointer; min-height: 38px; }
.composer #plus-menu button:hover, .composer #plus-menu button:focus { background: var(--side); }
#plus-menu .d { display: block; font-size: 13px; color: var(--muted); margin-top: 2px; line-height: 1.35; overflow-wrap: anywhere; }
dialog.use-dlg { box-sizing: border-box; width: min(470px, calc(100vw - 24px)); max-height: min(780px, calc(100dvh - 32px)); padding: 0; border: 1px solid var(--line); border-radius: 12px; background: var(--card); color: var(--ink); box-shadow: 0 12px 40px rgba(0,0,0,.25); font-size: 14.5px; line-height: 1.45; }
dialog.use-dlg[open] { display: flex; flex-direction: column; }
dialog.use-dlg::backdrop { background: rgba(20,20,15,.3); }
.use-dlg .use-head { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 12px 14px 8px 18px; }
.use-dlg h2 { margin: 0; outline: 0; font-size: 16px; font-weight: 650; }
.use-dlg .use-x { all: unset; cursor: pointer; width: 32px; height: 32px; display: grid; place-items: center; border-radius: 7px; color: var(--muted); font-size: 20px; line-height: 1; }
.use-dlg .use-x:hover { background: var(--side); color: var(--ink); }
.use-dlg .use-x:focus-visible, .use-dlg .use-new:focus-visible { outline: 2px solid var(--accent2); outline-offset: 1px; }
.use-dlg .use-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 18px; }
.use-dlg fieldset, .use-dlg .use-tick { box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; gap: 12px; min-width: 0; margin: 0; padding: 7px 0; border: 0; border-top: 1px solid var(--line); min-height: 48px; }
.use-dlg fieldset.use-all { font-weight: 600; }
.use-dlg fieldset > legend { float: left; padding: 0; min-width: 0; flex: 1; overflow-wrap: anywhere; }
.use-dlg legend small { color: var(--muted); font-weight: 400; margin-left: 2px; }
.use-dlg .use-seg { flex: none; display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; font-weight: 400; font-size: 13.5px; }
.use-dlg .use-seg label { position: relative; padding: 5px 11px; cursor: pointer; }
.use-dlg .use-seg label + label { border-left: 1px solid var(--line); }
.use-dlg .use-seg input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: inherit; }
.use-dlg .use-seg label:has(input:checked) { background: var(--accent2); color: light-dark(#fff, #10140f); }
.use-dlg .use-seg label:has(input:focus-visible) { outline: 2px solid var(--ink); outline-offset: -3px; }
.use-dlg .use-seg label:has(input:disabled) { color: var(--muted); opacity: .5; cursor: default; }
.use-dlg fieldset.use-pick { display: block; padding: 10px 0 6px; }
.use-dlg .use-pick > legend { width: 100%; font-weight: 600; margin-bottom: 2px; }
.use-dlg .use-pick > legend + label { clear: both; }
.use-dlg .use-pick label { display: flex; gap: 10px; align-items: baseline; padding: 6px 0; cursor: pointer; }
.use-dlg .use-pick input { width: 16px; height: 16px; margin: 0; flex: none; position: relative; top: 2px; accent-color: var(--accent2); }
.use-dlg .use-pick small { display: block; color: var(--muted); font-size: 13px; }
.use-dlg .use-tick { cursor: pointer; } .use-dlg .use-tick input { width: 18px; height: 18px; margin: 0 4px; flex: none; }
.use-dlg .use-row { clear: both; display: flex; align-items: center; gap: 8px; padding: 4px 0; }
.use-dlg .use-row > .use-at, .use-dlg .use-row > input { flex: 1; min-width: 0; overflow-wrap: anywhere; font: inherit; width: auto; height: auto; top: 0; }
.use-dlg .use-row > input { padding: 5px 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: inherit; }
dialog.use-dlg [hidden] { display: none !important; }
.use-dlg .use-note { margin: 0; padding: 8px 0; color: var(--muted); font-size: 13px; border-top: 1px solid var(--line); }
.use-dlg .use-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 18px 14px; border-top: 1px solid var(--line); min-height: 34px; }
.use-dlg .use-new { font: inherit; font-size: 13.5px; padding: 5px 11px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: inherit; cursor: pointer; flex: none; }
.use-dlg .use-new[aria-disabled="true"] { color: var(--muted); cursor: default; }
.use-dlg .use-more { flex: none; padding: 0 18px 4px; }
.use-dlg .use-said { color: var(--muted); font-size: 13px; text-align: right; }
@media (max-width: 640px) {
  dialog.use-dlg { width: 100vw; max-width: 100vw; max-height: 85dvh; margin: auto 0 0; border-radius: 14px 14px 0 0; border-left: 0; border-right: 0; border-bottom: 0; }
  .use-dlg .use-foot { padding-bottom: max(14px, env(safe-area-inset-bottom)); }
}
@media (pointer: coarse) { .use-dlg .use-seg label { padding: 11px; } .use-dlg .use-x, .use-dlg .use-new { min-height: 42px; } .composer #plus-menu button { min-height: 46px; } }`;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/** (never round from the last to the first, or back: the ends are as far apart as choices get) */
const noWrap = (i: HTMLInputElement, all: HTMLInputElement[]) => (e: KeyboardEvent) => {
  const back = e.key === "ArrowLeft" || e.key === "ArrowUp", on = e.key === "ArrowRight" || e.key === "ArrowDown", free = all.filter((x) => !x.disabled);
  if ((back && free[0] === i) || (on && free.at(-1) === i)) e.preventDefault();
};
/** Choices under each other, with a line about each. */
export function choiceList(o: { name: string; label: string; choices: { value: string; label: string; about: string }[]; set(v: string): void }): { el: HTMLFieldSetElement; show(v: string | null): void } {
  const inputs: HTMLInputElement[] = [];
  const f = el("fieldset", { className: "use-pick" }, el("legend", { textContent: o.label }), ...o.choices.map((c) => {
    const i = el("input", { type: "radio", name: `use-${o.name}`, value: c.value });
    i.onchange = () => { if (i.checked) o.set(c.value); };
    i.onkeydown = noWrap(i, inputs);
    inputs.push(i);
    return el("label", {}, i, el("span", {}, c.label, " ", el("small", { textContent: c.about })));
  }));
  return { el: f, show: (v) => { for (const i of inputs) i.checked = i.value === v; } };
}

/** One row of choices, one of them chosen (or none): radio buttons, so the arrow keys move among them (never round from
 *  the last to the first: that would open everything on the way to Off). */
export function choiceRow<T extends string>(o: { name: string; label: string; sort?: string; cls?: string; choices: { value: T; label: string; disabled?: string }[]; set(v: T): void }): { el: HTMLFieldSetElement; show(v: T | null): void } {
  const inputs: HTMLInputElement[] = [];
  const seg = el("span", { className: "use-seg" }, ...o.choices.map((c) => {
    const i = el("input", { type: "radio", name: `use-${o.name}`, value: c.value, disabled: !!c.disabled });
    i.onchange = () => { if (i.checked) o.set(c.value); };
    i.onkeydown = noWrap(i, inputs);
    inputs.push(i);
    return el("label", { ...(c.disabled ? { title: c.disabled } : {}) }, i, c.label);
  }));
  const f = el("fieldset", { className: o.cls ?? "" }, el("legend", {}, o.label, ...(o.sort ? [" ", el("small", { textContent: o.sort })] : [])), seg);
  return { el: f, show: (v) => { for (const i of inputs) i.checked = i.value === v; } };
}

/** The sheet's frame: its title, ✕, a body that scrolls and a foot; closed with Escape, ✕ or a press outside it. */
function sheet(title: string, closed: () => void) {
  document.querySelector<HTMLDialogElement>("dialog.use-dlg")?.close();
  const d = el("dialog", { className: "use-dlg" });
  d.setAttribute("aria-labelledby", "use-title");
  const x = el("button", { type: "button", className: "use-x", textContent: "✕", title: "Close" });
  x.setAttribute("aria-label", "Close");
  x.onclick = () => d.close();
  const list = el("div", { className: "use-list" }), foot = el("div", { className: "use-foot" });
  d.append(el("div", { className: "use-head" }, el("h2", { id: "use-title", textContent: title, tabIndex: -1, autofocus: true }), x), list, foot);
  d.onpointerdown = (e) => { if (e.target !== d) return; const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close(); };
  // (its keys are its own: Escape here never stops a turn)
  d.addEventListener("keydown", (e) => e.stopPropagation());
  d.addEventListener("close", () => { d.remove(); closed(); });
  document.body.append(d);
  return { d, list, foot };
}

const extra = (chat: string): MayUseRow[] => hooks.mayUse.filter((r) => r.shows?.(chat) ?? true);
/** The rows other parts of the page add (hooks.ts mayUse), each on or off. */
function ticks(chat: string, into: HTMLElement): () => void {
  const xs = extra(chat).map((r) => {
    const i = el("input", { type: "checkbox" });
    // (one that couldn't be kept shows as it still is)
    i.onchange = () => { r.set(chat, i.checked); i.checked = r.on(chat); };
    into.append(el("label", { className: "use-tick" }, el("span", { textContent: r.label }), i));
    return () => { i.checked = r.on(chat); };
  });
  const show = () => { for (const f of xs) f(); };
  show();
  return show;
}

/** What a chat's agents in this browser may use, place by place. */
function placesSheet(chat: string, closed: () => void) {
  const said = el("span", { className: "use-said" });
  said.setAttribute("role", "status");
  const say = (ok: boolean) => { said.textContent = ok ? "" : "Couldn't be saved: it holds until this page closes."; };
  const s = sheet("What it may use", () => { offs.forEach((f) => f()); closed(); });
  const fresh = el("button", { type: "button", className: "use-new", textContent: "Use for new chats" });
  let drawn = "", shows: (() => void)[] = [];
  const known = () => rows().map((r) => r.id);
  const show = () => {
    for (const f of shows) f();
    showMore();
    const same = isForNew(chat, known());
    fresh.setAttribute("aria-disabled", String(same));
    fresh.textContent = same ? "Used for new chats" : "Use for new chats";
  };
  const draw = () => {
    const rs = rows(), key = JSON.stringify(rs);
    if (key !== drawn) {
      // (a place that came or went meanwhile: the focus stays on the choice it was on)
      const at = document.activeElement instanceof HTMLInputElement && s.d.contains(document.activeElement) ? document.activeElement : null, was = at && [at.name, at.value];
      drawn = key;
      const pick = (l: Level) => ({ value: l, label: WORDS[l] });
      const all = choiceRow<Level>({ name: "all", label: "All places", cls: "use-all", choices: LEVELS.map(pick), set: (l) => { say(setPlace(chat, null, l, known())); } });
      const each = rs.map((r) => ({ r, c: choiceRow<Level>({ name: r.id, label: r.label, sort: r.sort, choices: LEVELS.map((l) => ({ ...pick(l), ...(l === "write" && !r.change ? { disabled: "Agents can't change files there yet" } : {}) })), set: (l) => { say(setPlace(chat, r.id, l, known())); } }) }));
      s.list.replaceChildren(all.el, ...each.map((x) => x.c.el));
      if (rs.some((r) => !r.change)) s.list.append(el("p", { className: "use-note", textContent: "Cloud and your computers can only be read from here for now." }));
      shows = [() => { const p = placesOf(chat); all.show(p && "all" in p ? p.all : null); }, ...each.map((x) => () => x.c.show(levelOf(chat, x.r)))];
      if (was) [...s.d.querySelectorAll<HTMLInputElement>("input")].find((i) => i.name === was[0] && i.value === was[1])?.focus();
    }
    show();
  };
  fresh.onclick = () => { if (fresh.getAttribute("aria-disabled") === "true") return; const ok = useForNew(chat, hooks.chats()); say(ok); show(); };
  s.foot.append(fresh, said);
  // (the rows after "Use for new chats", which is the places' alone)
  const more = el("div", { className: "use-more" }), showMore = ticks(chat, more);
  if (more.childElementCount) s.d.append(more);
  const offs = [onLocations(draw), onMayUse(draw)];
  draw();
  s.d.showModal();
}
/** What a chat's agent on a host may do there. */
export function hostSheet(chat: string, use: HostUse, closed: () => void) {
  const s = sheet("What it may do", () => { off(); closed(); });
  s.foot.remove();
  const box = el("div");
  s.list.append(box);
  const off = use.draw(box);
  s.d.showModal();
}

/** What the agent of the chat shown may do (on a host) or use (in this browser), as + has it; null: + has only files there. */
export let mayUse: () => { host: boolean; open: () => void } | null = () => null;
/** The menu, on +. */
export function mountPlus(button: HTMLButtonElement, d: PlusDeps) {
  document.head.append(el("style", { textContent: CSS }));
  let menu: HTMLElement | null = null;
  button.setAttribute("aria-label", "Attach files, and what the agent may use");
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  const close = (back: boolean) => {
    if (!menu) return;
    menu.remove(); menu = null;
    button.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", keys, true);
    if (back) button.focus();
  };
  const outside = (e: Event) => { if (!menu?.contains(e.target as Node) && !button.contains(e.target as Node)) close(false); };
  // (first, and taken: an Escape that closes the menu stops no turn; the arrows move in it, Tab leaves it)
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return close(true); }
    if (!menu!.contains(document.activeElement)) return;
    const bs = [...menu!.querySelectorAll("button")], i = bs.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === "ArrowDown" ? (i + 1) % bs.length : e.key === "ArrowUp" ? (i + bs.length - 1) % bs.length : e.key === "Home" ? 0 : e.key === "End" ? bs.length - 1 : -1;
    if (to >= 0) { e.preventDefault(); bs[to].focus(); }
    else if (e.key === "Tab") close(true);
  };
  const back = () => focusBack(() => button);
  mayUse = () => {
    const chat = d.chat(), host = d.hostUse?.(chat) ?? null;
    return host ? { host: true, open: () => hostSheet(chat, host, back) } : d.here(chat) ? { host: false, open: () => placesSheet(chat, back) } : null;
  };
  // (the caret, and a phone's keyboard, stay as they are until something is chosen)
  button.onmousedown = (e) => e.preventDefault();
  button.onclick = (e) => {
    if (menu) return close(true);
    const chat = d.chat(), host = d.hostUse?.(chat) ?? null, here = !host && d.here(chat);
    // (nothing to choose but files, as with an agent the person paired, which has its own dialog)
    if (!host && !here) return d.attach();
    menu = el("div", { id: "plus-menu" });
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Attach, and what it may use");
    const item = (label: string, words: string, run: () => void) => {
      const b = el("button", { type: "button" }, el("span", { textContent: label }), ...(words ? [el("span", { className: "d", textContent: words })] : []));
      b.setAttribute("role", "menuitem");
      b.onclick = () => { close(false); run(); };
      menu!.append(b);
    };
    item("Attach files…", "", d.attach);
    if (host) item("What it may do…", host.words, () => hostSheet(chat, host, back));
    else item("What it may use…", placesWords(chat), () => placesSheet(chat, back));
    button.after(menu);
    button.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", keys, true);
    if (e.detail === 0 || !matchMedia("(pointer: coarse)").matches) menu.querySelector("button")!.focus();
  };
}
