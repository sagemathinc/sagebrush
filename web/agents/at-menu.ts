// The composer's @ menu: the person's agents, then files (the prototype's, page landing N6b; spec r1: "@ is how anyone points at a file"): typing @
// in the composer opens a list of files over the registered places: what's open beside the chat and what was opened
// lately first, then the files whose path matches what's typed (fuzzy: its letters in order, the file's name first),
// across every live place. ↑↓ move, Enter or Tab chooses, Escape closes the menu (and only the menu: never the turn
// running); a click chooses too. A file chosen is its canonical address (place:/path) in the text, which the composer
// and the chat show as a chip; the message sent has that plain text (in `backticks` where it needs them). An
// agent chosen is its name for messages in the text, @name, or @name@host for one on another host than the chat's:
// nothing is sent to it, the chat's own agent reads the name and may write to it. The list is made of DOM nodes and textContent; nothing in it is markup.
import { CLOUD_PLACE, placeOf, type Address } from "../workspace/address";
import { written } from "../workspace/address-text";
import { byRank, nameBeside } from "../workspace/agent-name";
import { fileIcon, icon } from "../workspace/icons";
import { insertText } from "../workspace/agent-chat/insert";

/** A file the menu may offer: its address (parsed, and its text as shown and inserted) and whether it's a folder. */
export type AtFile = { addr: Address; text: string; dir: boolean; why?: "open" | "recent" };
/** An agent the menu may offer: its name for messages, its chat's title, its host's name, and `text`, how it's written to
 *  from this chat: @name, or @name@host. `at`: when it was last at work. */
export type AtAgent = { name: string; title: string; host: string; text: string; at: number };
export interface AtHooks {
  /** the agents on the hosts connected now, working or not, but for the chat's own */
  agents?(): AtAgent[];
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

/** What the menu is for: the text around the caret, and how a choice is put in it (a textarea, or an editor that says so
 *  by "md-typed" and "md-moved" events, its AtField their detail). */
export interface AtField {
  el: HTMLElement;
  text(): string;
  /** the caret in text(), or null (a selection, or not in it) */
  caret(): number | null;
  put(start: number, end: number, text: string): void;
}
const plain = (ta: HTMLTextAreaElement): AtField => ({
  el: ta, text: () => ta.value, caret: () => (ta.selectionStart === ta.selectionEnd ? ta.selectionStart : null),
  put(start, end, text) {
    ta.focus();
    ta.setSelectionRange(start, end);
    // (as typing does, so Ctrl+Z gives the draft back; else set directly, and the editor told)
    const done = insertText(text) && ta.value.startsWith(text, start);
    if (!done) { ta.setRangeText(text, start, end, "end"); ta.dispatchEvent(new Event("input", { bubbles: true })); }
  },
});

const MAX = 12;
const SEP = /[\/\s._-]/;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** A text's letters: an emoji, a flag too, is one, however many characters it's made of. */
const lettersOf = (s: string) => (/^[\x00-\x7f]*$/.test(s) ? [...s] : [...graphemes.segment(s)].flatMap(({ segment: x }) => (EMOJI.test(x) ? [x] : [...x])));
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u;
/** Where the letters of the text last looked in begin (it's looked in a few times). */
let cut: { t: string; ends: Set<number> } = { t: "", ends: new Set() };
/** Where `q` is in `t` from `from` on, or -1: an emoji it begins or ends with never being a part of others (the US in
 *  Australia's flag and Sweden's), but for the beginning of one (a thumb in one with a skin color). */
function find(t: string, q: string, from: number): number {
  let at = t.indexOf(q, from);
  if (at < 0 || !EMOJI.test(q)) return at;
  const ls = lettersOf(q), a = EMOJI.test(ls[0]), z = EMOJI.test(ls.at(-1)!) && [...ls.at(-1)!].length > 1;
  if (cut.t !== t) cut = { t, ends: new Set([t.length, ...[...graphemes.segment(t)].map((x) => x.index)]) };
  const { ends } = cut;
  while (at >= 0 && ((a && !ends.has(at)) || (z && !ends.has(at + q.length)))) at = t.indexOf(q, at + 1);
  return at;
}

/** How well `q` matches `text`, or null if it doesn't: its letters in order, case aside. Higher is better: a match in
 *  the file's name over one in its folders, a run of letters together over scattered ones, at a word's start over its
 *  middle, a shorter path over a longer. An empty `q` matches everything, equally. */
export function fuzzyScore(q: string, text: string): number | null {
  if (!q) return 0;
  const ql = q.toLowerCase(), letters = lettersOf(ql), t = text.toLowerCase();
  const nameAt = t.lastIndexOf("/") + 1;
  // (the letters matched left to right, each as late a run as keeps the order: scored as they go)
  const scoreFrom = (from: number): number | null => {
    let score = 0, ti = from, run = 0;
    for (const c of letters) {
      const at = find(t, c, ti);
      if (at < 0) return null;
      run = at === ti && ti > from ? run + 1 : 0;
      score += 1 + run * 3 + (at === 0 || SEP.test(t[at - 1]) ? 4 : 0) + (at >= nameAt ? 2 : 0);
      ti = at + c.length;
    }
    return score;
  };
  // (the whole of it in the name: best; its letters in order in the name: next; anywhere as one run; else in order. Each
  //  further from the next than the rest of a score, and an open or recent file's place (rankFiles), can make up)
  const inName = find(t, ql, nameAt), whole = find(t, ql, 0), name = scoreFrom(inName >= 0 ? inName : nameAt);
  const s = inName >= 0 ? 1500 + (inName === nameAt ? 200 : 0) : name !== null ? 1000 : whole >= 0 ? 500 : 0;
  const f = name ?? scoreFrom(whole >= 0 ? whole : 0);
  if (f === null) return null;
  return s + Math.min(300, f) - Math.min(100, text.length / 4);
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

/** What the host `own` calls each other host in an agent's name, @name@host (host/src/messages/away.ts places()): the
 *  shortest that can mean no other. By id; without its own. */
export function hostsAs(own: string | undefined, hosts: readonly { id: string; name: string }[]): Map<string, string> {
  const names = (h: { id: string; name: string }) => { const n = placeOf(h.name); return [n, `${n}-${h.id.slice(0, 4)}`]; };
  const mine = hosts.find((h) => h.id === own), here = mine && placeOf(mine.name), l = hosts.filter((h) => h.id !== own);
  return new Map(l.map((h) => [h.id, names(h).find((n) => n !== here && !l.some((x) => x.id !== h.id && (x.id === n || names(x).includes(n)))) ?? h.id]));
}
const AGENTS = 8, AGENTS_FIRST = 4;
/** The menu's agents for what's typed: those whose name has it, the nearest first (as Search chats has them), then those
 *  whose title has it; nothing typed: the few last at work. */
export function rankAgents(q: string, all: AtAgent[]): AtAgent[] {
  const ql = q.toLowerCase(), late = [...all].sort((a, b) => b.at - a.at), nearer = byRank(q);
  if (!q) return late.slice(0, AGENTS_FIRST);
  const named = late.filter((a) => a.name.includes(ql)).sort((a, b) => nearer(a.name, b.name));
  return [...named, ...late.filter((a) => !a.name.includes(ql) && a.title.toLowerCase().includes(ql))].slice(0, AGENTS);
}
type Item = AtFile | AtAgent;
const isAgent = (x: Item): x is AtAgent => "name" in x;

/** The menu on the composer `box` (its fields are the textareas inside it, or an editor's own). */
export function mountAtMenu(box: HTMLElement, h: AtHooks) {
  let menu: HTMLDivElement | null = null, items: Item[] = [], on = 0, ta: AtField | null = null, chosen = false;
  // (the places' files, kept a little; asked again after)
  //  (`turn`: counts the changes to files told, so a list asked for before one is asked for again)
  let index: { at: number; list: AtFile[] } | null = null, asking: Promise<void> | null = null, turn = 0;
  // (the @word it's open for: where it starts, how much of the field comes after it, and the field and its caret as the
  //  list was drawn for them)
  let at: { start: number; after: number; text: string; caret: number } | null = null;
  const shut = () => { menu?.remove(); menu = null; items = []; at = null; };
  const word = () => {
    const c = ta?.caret() ?? null;
    if (!ta || c === null) return null;
    const before = ta.text().slice(0, c);
    const m = /(^|[\s(])@([^\s@`]{0,120})$/.exec(before);
    return m ? { start: before.length - m[2].length - 1, q: m[2] } : null;
  };
  /** The caret (or the text) moved since the list was drawn: drawn again for what's before the caret now, or closed. */
  const follow = () => {
    if (menu && ta && at && (ta.text() !== at.text || ta.caret() !== at.caret)) { on = 0; chosen = false; draw(); }
  };
  /** The file or agent in the @word's place, the whole word's, wherever in it the caret is. */
  const pick = (f: Item) => {
    if (!ta || !at) return shut();
    const { start, after } = at, end = ta.text().length - after, text = `${isAgent(f) ? f.text : written(f.text)} `;
    shut();
    ta.put(start, end, text);
  };
  const div = (cls: string, text: string) => Object.assign(document.createElement("div"), { className: cls, textContent: text });
  const fetchAll = () => {
    if (asking || (index && Date.now() - index.at < 15_000)) return;
    const n = turn, at = () => (n === turn ? Date.now() : 0);
    asking = h.all().then((list) => { index = { at: at(), list }; }, () => { index = { at: at(), list: [] }; }).finally(() => { asking = null; if (menu) draw(true); });
  };
  /** `keep`: the files may be others now, with the one the person went to with the arrows still chosen if it's there (else
   *  the best one is). */
  const draw = (keep = false) => {
    const w = word();
    if (!w || !ta) return shut();
    // (the caret moved back in the word: the rest of it is still the word's)
    const caret = ta.caret()!, text = ta.text(), end = at?.start === w.start ? text.length - at.after : caret;
    at = { start: w.start, after: text.length - (/^[^\s`]+$/.test(text.slice(caret, end)) ? end : caret), text, caret };
    fetchAll();
    const was = keep && chosen ? items[on]?.text : undefined;
    if (keep) on = 0;
    const agents = rankAgents(w.q, h.agents?.() ?? []), files = rankFiles(w.q, h.first(), index?.list ?? []);
    items = [...agents, ...files];
    if (was !== undefined) on = Math.max(0, items.findIndex((f) => f.text === was));
    on = Math.min(on, Math.max(0, items.length - 1));
    // (a press on the menu leaves the field its focus)
    menu ??= Object.assign(document.createElement("div"), { className: "at-menu", onmousedown: (ev: Event) => ev.preventDefault() });
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", agents.length ? "Agents and files" : "Files");
    // (without a file, the agents are answer enough)
    const rows: HTMLElement[] = [div("at-sec", agents.length ? "Agents" : "Files")], names = agents.map((a) => a.name);
    items.forEach((f, i) => {
      if (agents.length && i === agents.length) rows.push(div("at-sec", "Files"));
      const b = Object.assign(document.createElement("button"), { type: "button", className: `${isAgent(f) ? "at-agent" : "at-file"}${i === on ? " on" : ""}` });
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(i === on));
      b.dataset.addr = f.text;
      const named = document.createElement("b"), under = document.createElement("span");
      if (isAgent(f)) {
        // (its host where the name alone doesn't say which one it is, here or in what's written)
        const where = f.text !== `@${f.name}` || names.indexOf(f.name) !== names.lastIndexOf(f.name);
        named.append(icon("chat"), ` @${f.name}`);
        under.textContent = [nameBeside(f.title, f.name) || !where ? f.title : "", where ? f.host : ""].filter(Boolean).join(" · ");
      } else {
        const name = f.addr.path.split("/").pop() || "/";
        named.append(icon(f.dir ? "folder" : f.addr.place === CLOUD_PLACE ? "mine" : fileIcon(name)), ` ${name}`);
        under.textContent = `${h.label(f.addr.place)} · ${h.folder(f.addr)}${f.why ? ` · ${f.why}` : ""}`;
      }
      b.append(named, under);
      // (by a click: a swipe that scrolls the list, or a right click, chooses nothing)
      b.onclick = () => { follow(); if (items.includes(f)) pick(f); };
      rows.push(b);
    });
    if (!items.length) {
      const live = h.live();
      rows.push(div("at-hint", w.q ? (index ? "No file's path has that" : "Searching…") : live.length ? `Type to find a file in ${live.join(", ")}` : "No place is connected"));
    }
    menu.replaceChildren(...rows);
    if (!menu.isConnected) document.body.append(menu);
    const r = ta.el.getBoundingClientRect();
    menu.style.left = `${Math.round(r.left + scrollX)}px`;
    menu.style.top = `${Math.round(Math.max(8, r.top - Math.min(320, menu.offsetHeight) - 6) + scrollY)}px`;
    menu.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  };
  box.addEventListener("input", (e) => { if (e.target instanceof HTMLTextAreaElement) { ta = plain(e.target); on = 0; chosen = false; draw(); } });
  box.addEventListener("md-typed", (e) => { ta = (e as CustomEvent<AtField>).detail; on = 0; chosen = false; draw(); });
  box.addEventListener("md-moved", (e) => {
    const f = (e as CustomEvent<AtField>).detail;
    if (!menu) return;
    if (ta === f) follow();
    // (an editor that has taken the place of the box the @ was typed in: the menu is its)
    else if (!(ta?.el instanceof HTMLTextAreaElement && f.el.contains(ta.el))) { ta = f; at = null; draw(true); }
  });
  // (first, in the capture phase, while the menu is open: its keys are the menu's, not the editor's or the page's; an
  //  Escape here closes the menu and goes no further, so it never stops a running turn)
  box.addEventListener("keydown", (e) => {
    if (!menu || !ta?.el.contains(e.target as Node) || e.isComposing) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return shut(); }
    follow();
    if (!menu) return;
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) { e.preventDefault(); e.stopPropagation(); on = (on + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length; chosen = true; draw(); }
    else if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && items.length) { e.preventDefault(); e.stopPropagation(); pick(items[on]); }
  }, true);
  // (the caret moved elsewhere by a click or a key: the menu follows what's before it now)
  for (const type of ["pointerup", "keyup"]) box.addEventListener(type, () => setTimeout(follow, 0));
  box.addEventListener("focusout", () => setTimeout(() => { if (!box.contains(document.activeElement)) shut(); }, 150));
  /** The places changed: what was listed is kept only where `still` says it opens, and asked for again when next drawn. */
  const placesChanged = (still: (f: AtFile) => boolean) => {
    if (index) index = { at: 0, list: index.list.filter(still) };
    if (menu) draw();
  };
  /** Files changed: the list is asked for again, at once if the menu is open, else when next drawn; `f`: what it has till
   *  then, each made `f` of it. */
  const filesChanged = (f?: (x: AtFile) => AtFile) => {
    turn++;
    if (index) index = { at: 0, list: f ? index.list.map(f) : index.list };
    if (menu) draw(true);
  };
  return { shut, isOpen: () => !!menu, placesChanged, filesChanged };
}
