// Search over agent chats, on the Agents page (William, Dec 19: "search one agent chat thread (most important); search
// all agent chat threads on a host; search all agent chat threads"):
//   - Find in this chat (mountFindBar): Ctrl/Cmd+F while the chat has focus, or the header's search icon. The search is
//     the thread's stored entries (agent-chat/search.ts), never the DOM, so a chat of thousands of turns stays fast;
//     only the hits near the one shown are looked up in the DOM, highlighted (the CSS Custom Highlight API: no node is
//     changed), and scrolled to, a closed tool row opened for it.
//     Of a chat of which only a part is loaded (one on a host, looked at far back), the whole is searched where it is, and
//     a step past that part goes to the part with the next one.
//   - Search chats (mountChatsSearch): a box at the top of the Agents section (Ctrl/Cmd+Shift+F, or the heading's search
//     icon). It searches this browser's chats and those on the person's hosts (page/host-search.ts): at once what this
//     browser keeps of them, in the same list. What comes later joins it without moving what's there: a chat already
//     listed says how many more it has on its own line, and another goes below. A result opens its chat at its place.
// Snippets are plain text (textContent), never Markdown or HTML.
import type { Thread } from "../workspace/agent-chat/events";
import { byRank } from "../workspace/agent-name";
import { isNamed } from "../workspace/agent-chat/title";
import { untilLetGo } from "../workspace/agent-chat/held-key";
import { fieldsOf, matcher, searchThread, snippet, type Field, type FieldRef, type Hit, type SearchField, type SearchOptions } from "../workspace/agent-chat/search";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { cls?: string } = {}, ...kids: (Node | string)[]) => {
  const { cls, ...rest } = props;
  const e = Object.assign(document.createElement(tag), rest);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
};
const ICON = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>`;

let styled = false;
function style() {
  if (styled) return;
  styled = true;
  document.head.append(el("style", { id: "chat-search-styles", textContent: `
  ::highlight(sb-find) { background: light-dark(#fde68a, #372e05); color: inherit; }
  ::highlight(sb-find-cur) { background: #f59e0b; color: #000; }
  .sb-find-flash { outline: 2px solid light-dark(#f59e0b, #8c4e00); outline-offset: 2px; border-radius: 4px; }
  .sb-find { display: flex; align-items: center; gap: 6px; padding: 5px 16px; border-bottom: 1px solid var(--line); background: var(--card, #fff); flex: none; flex-wrap: wrap; }
  .sb-find[hidden] { display: none; }
  .sb-find input { flex: 1 1 160px; min-width: 120px; max-width: 360px; font: inherit; font-size: 14px; padding: 4px 8px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg, #fff); }
  .sb-find input:focus { outline: 2px solid var(--accent2); outline-offset: -1px; }
  .sb-find .sb-find-count { font-size: 12.5px; color: var(--muted); min-width: 64px; font-variant-numeric: tabular-nums; }
  .sb-find button { font: inherit; font-size: 13px; border: 1px solid var(--line); background: var(--card); border-radius: 7px; padding: 2px 8px; cursor: pointer; min-width: 28px; }
  .sb-find button[aria-pressed="true"] { background: var(--accent2); color: light-dark(#fff, #10140f); border-color: var(--accent2); }
  .sb-find button:disabled { opacity: .5; cursor: default; }
  .top button.sb-find-btn { border: 0; background: none; padding: 4px 6px; color: var(--muted); display: inline-flex; align-items: center; }
  .top button.sb-find-btn:hover { background: light-dark(rgba(0,0,0,.06), rgba(255,255,255,.081)); color: var(--ink); }
  .sb-cs-btn { border: 0; background: transparent; color: var(--muted); padding: 3px 6px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; }
  .sb-cs-btn:hover, .sb-cs-btn[aria-expanded="true"] { background: light-dark(rgba(0,0,0,.06), rgba(255,255,255,.081)); color: var(--ink); }
  .sb-cs { display: flex; flex-direction: column; gap: 6px; margin-bottom: 6px; flex: none; } .sb-cs-whole { min-height: 0; flex: 1 1 auto; }
  .sb-cs:not(.sb-cs-whole) > :is(.sb-cs-status, .sb-cs-results):empty { margin-top: -6px; }
  #threads[hidden] { display: none !important; }
  .sb-cs[hidden] { display: none; }
  .sb-cs-row { display: flex; flex: none; gap: 4px; align-items: center; }
  .sb-cs-row input[type=search] { flex: 1; min-width: 0; font: inherit; font-size: 14px; padding: 5px 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); }
  .sb-cs-row select { font: inherit; font-size: 12.5px; max-width: 100%; flex: 1; min-width: 0; border: 1px solid var(--line); border-radius: 7px; background: var(--card); padding: 2px 4px; }
  .sb-cs-row button { font: inherit; font-size: 12.5px; border: 1px solid var(--line); background: var(--card); border-radius: 7px; padding: 2px 7px; cursor: pointer; }
  .sb-cs-row button[aria-pressed="true"] { background: var(--accent2); color: light-dark(#fff, #10140f); border-color: var(--accent2); }
  .sb-cs-agents { flex: 0 1 auto; min-height: 60px; max-height: 60%; overflow: auto; border: 1px solid var(--line); border-radius: 9px; background: var(--card); }
  .sb-cs-agents[hidden] { display: none; } .sb-cs-agents .sb-cs-hit b, .sb-cs-agents .sb-cs-meta { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sb-cs-agents .sb-cs-all { color: var(--accent2); }
  .sb-cs-status { font-size: 12px; color: var(--muted); display: flex; flex-direction: column; gap: 1px; flex: none; max-height: 78px; overflow: auto; }
  .sb-cs-results { display: flex; flex-direction: column; gap: 8px; overflow: auto; scrollbar-gutter: stable; flex: 1 1 auto; min-height: 0; }
  .sb-cs-group { flex: none; border: 1px solid var(--line); border-radius: 9px; background: var(--card); overflow: hidden; }
  .sb-cs-status div { flex: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sb-cs-ghead { display: flex; align-items: center; gap: 5px; font-size: 13px; line-height: 20px; font-weight: 600; padding: 5px 8px; background: light-dark(rgba(0,0,0,.03), rgba(255,255,255,.0405)); border-bottom: 1px solid var(--line); white-space: nowrap; }
  .sb-cs-ghead > b { flex: 0 0 100%; white-space: normal; overflow-wrap: anywhere; } .sb-cs-ghead:has(> b) { flex-wrap: wrap; gap: 0 6px; }
  .sb-cs-ghead > span { flex: 0 1 auto; min-width: 40px; overflow: hidden; text-overflow: ellipsis; }
  .sb-cs-ghead > b ~ span { flex: 1 1 0; font-weight: 400; } .sb-cs-ghead > b ~ small { max-width: 50%; }
  .sb-cs-ghead small { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 400; color: var(--muted); }
  .sb-cs-ghead button { all: unset; flex: none; margin-left: auto; font-size: 12px; font-weight: 400; color: var(--accent2); cursor: pointer; padding: 0 3px; border-radius: 4px; }
  .sb-cs-ghead button:hover { text-decoration: underline; } .sb-cs-ghead button:focus-visible { outline: 2px solid var(--accent2); }
  .sb-cs-hit { all: unset; display: block; box-sizing: border-box; width: 100%; padding: 5px 8px; font-size: 12.5px; line-height: 1.4; cursor: pointer; overflow-wrap: anywhere; border-top: 1px solid var(--line); }
  .sb-cs-hit:first-of-type { border-top: 0; }
  .sb-cs-hit:hover, .sb-cs-hit:focus-visible { background: rgba(74,107,73,.08); }
  .sb-cs-hit:focus-visible { outline: 2px solid var(--accent2); outline-offset: -2px; }
  .sb-cs-hit[aria-busy] { cursor: progress; opacity: .6; }
  .sb-cs-hit mark { background: light-dark(#fde68a, #372e05); color: inherit; border-radius: 2px; }
  .sb-cs-hit .sb-cs-meta { display: block; color: var(--muted); font-size: 11.5px; }
  ` }));
}
/** The search icon (fixed markup, no text of anyone's in it). */
function iconButton(cls: string, title: string, label: string): HTMLButtonElement {
  const b = el("button", { type: "button", cls, title });
  b.innerHTML = ICON;
  b.setAttribute("aria-label", label);
  return b;
}

// ======== find in this chat

/** Older hosts reading a newer log count only the person's guidance when numbering pieces of a reply. */
type Piece = { piece?: number; beforeWakes?: boolean };

/** Where to go once the chat is drawn: a hit of a message, part and field (a result of Search chats). */
export type FindTarget = FieldRef & Piece & { /** that field or nothing: never another match of its entry */ exact?: boolean };

/** A field of a chat with matches (`n`), by its event's number in the chat's log. `piece`: of a message the person steered
 *  into, which part (0: before the first steer). */
export interface FarHit extends Piece { seq: number; entry: string; field: Field; key: string; piece: number; n: number }
/** A chat of which not all is loaded yet, or not all that its tools gave. `load`: null once it is, or why not. */
export interface Lacking { /** whether its host can be asked now */ there(): boolean; load(): Promise<string | null> }
/** A chat looked at far back, with only a part of it loaded: searched whole, by its host. */
export interface WholeChat {
  /** every field with a match, in the chat's order (`more`: there are more, or may be; `reading`: its host is still reading
   *  chats in, so the same again finds more); null: it couldn't be searched */
  find(query: string, o: SearchOptions): Promise<{ hits: FarHit[]; more: boolean; reading?: boolean } | null>;
  /** whether its host can be asked now */
  there(): boolean;
  /** the last event before the part shown */
  at(): number;
  /** the part around an event, loaded and drawn if it isn't; false: it couldn't be (and that was said) */
  go(seq: number): Promise<boolean>;
}

export interface FindBarOptions {
  /** the chat's header: the bar goes right after it */
  header: HTMLElement;
  /** where the header's search icon goes (the header's slot for the chat's own tools) */
  actions?: HTMLElement | null;
  /** the chat's scrolling log */
  log: HTMLElement;
  /** the chat shown (null: none, as with a task's view) */
  thread(): Thread | null;
  /** the whole chat, when `thread` is only a part of it */
  whole?(): WholeChat | null;
  /** what loads the rest of `thread`, when it's a chat of which not all is here: find then looks in all of it */
  lacking?(): Lacking | null;
  /** the node the page drew for an entry (a person's message by its id, a turn by its turn_id), if it drew one */
  node(entry: string): HTMLElement | null;
  /** whether an entry not drawn is further up than all that is */
  above?(entry: string): boolean;
  /** the chat is still being read: what isn't in it may come */
  reading?(): boolean;
  /** what was to be gone to isn't in the chat as it's shown: said */
  missing?(): void;
  /** an entry the page hasn't drawn (the Turns view shows one turn at a time): drawn now, if it can be (true) */
  reveal?(entry: string): boolean;
  /** whether Ctrl/Cmd+F is the chat's now (the chat is shown, and has focus) */
  active(e: KeyboardEvent): boolean;
  /** focus back to the chat as the bar closes */
  focusBack?(): void;
  /** the log is about to be scrolled to a match */
  going?(): void;
}

export interface FindBar {
  open(query?: string, o?: SearchOptions & { target?: FindTarget }): void;
  close(): void;
  /** the chat was drawn again (new events, another chat shown): the hits again, the current one kept */
  refresh(): void;
  isOpen(): boolean;
  state(): { open: boolean; query: string; count: number; capped: boolean; index: number; current: Hit | null; ms: number; thread: string | null };
}

const hasHighlights = () => typeof Highlight !== "undefined" && typeof CSS !== "undefined" && !!(CSS as unknown as { highlights?: unknown }).highlights;
const highlights = () => (CSS as unknown as { highlights: Map<string, unknown> }).highlights;

/** The text nodes of `root` (not in buttons, tags or a tool row's meta), as one string, and a range for any span of it.
 *  An address's chip (chips.ts) is the address as the message has it, what's searched, not the words on it: a span in
 *  it is the whole chip. Of a change to a file, what's searched is the file after it: neither its removed lines nor a
 *  line's sign. */
function textOf(root: HTMLElement) {
  const nodes: (Text | HTMLElement)[] = [], starts: number[] = [];
  let text = "";
  const skip = (n: Node) => { const a = n.parentElement?.closest("button, .tag, .meta, .dl.del, .dl.note"); return !!a && a !== root && root.contains(a); };
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (skip(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  for (let n: Node | null; (n = w.nextNode()); ) {
    const chip = n.parentElement?.closest<HTMLElement>(".sb-chip");
    if (chip && chip === nodes.at(-1)) continue;
    const line = !!n.parentElement?.matches(".diff > .dl");
    if (line && text) text += "\n";
    // (a line's sign is before where its node starts)
    nodes.push(chip ?? (n as Text)); starts.push(text.length - (line ? 1 : 0));
    if (line) { text += (n as Text).data.slice(1); continue; }
    text += chip ? chip.dataset.written ?? chip.dataset.addr ?? "" : (n as Text).data;
  }
  const at = (off: number, end: boolean): [Node, number] => {
    let lo = 0, hi = nodes.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] < off || (!end && starts[mid] === off)) lo = mid; else hi = mid - 1; }
    const x = nodes[lo];
    return x instanceof Text ? [x, off - starts[lo]] : [x, end ? x.childNodes.length : 0];
  };
  const range = (a: number, b: number) => { const r = document.createRange(); const [sn, so] = at(a, false), [en, eo] = at(b, true); r.setStart(sn, so); r.setEnd(en, eo); return r; };
  return { text, range };
}

/** Scroll every scrolling box from the match out to the log so the match is in view, near the middle. */
function scrollToRange(r: Range | HTMLElement, log: HTMLElement) {
  const start = r instanceof Range ? r.startContainer.parentElement : r;
  const boxes: HTMLElement[] = [];
  for (let p = start ?? null; p; p = p.parentElement) {
    const s = getComputedStyle(p);
    if ((p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(s.overflowY)) || (p.scrollWidth > p.clientWidth + 1 && /auto|scroll/.test(s.overflowX))) boxes.push(p);
    if (p === log) break;
  }
  if (!boxes.includes(log)) boxes.push(log);
  for (const b of boxes) {
    const rr = r.getBoundingClientRect(), br = b.getBoundingClientRect();
    if (b.scrollHeight > b.clientHeight + 1) b.scrollTop += rr.top - br.top - (b.clientHeight - Math.min(rr.height, b.clientHeight)) / 2;
    if (b.scrollWidth > b.clientWidth + 1 && (rr.left < br.left || rr.right > br.right)) b.scrollLeft += rr.left - br.left - b.clientWidth / 3;
  }
}

export function mountFindBar(o: FindBarOptions): FindBar {
  style();
  const input = el("input", { type: "search", placeholder: "Find in this chat", spellcheck: false, autocomplete: "off" });
  input.setAttribute("aria-label", "Find in this chat");
  const count = el("span", { cls: "sb-find-count" });
  count.setAttribute("role", "status");
  const prevB = el("button", { type: "button", textContent: "↑", title: "Previous match (Shift+Enter)" });
  const nextB = el("button", { type: "button", textContent: "↓", title: "Next match (Enter)" });
  const caseB = el("button", { type: "button", textContent: "Aa", title: "Match case" });
  const wordB = el("button", { type: "button", textContent: "ab", title: "Whole words only" });
  wordB.style.textDecoration = "underline";
  const closeB = el("button", { type: "button", textContent: "✕", title: "Close (Esc)" });
  prevB.setAttribute("aria-label", "Previous match"); nextB.setAttribute("aria-label", "Next match"); closeB.setAttribute("aria-label", "Close find");
  caseB.setAttribute("aria-pressed", "false"); wordB.setAttribute("aria-pressed", "false");
  const bar = el("div", { cls: "sb-find", hidden: true }, input, count, prevB, nextB, caseB, wordB, closeB);
  bar.setAttribute("role", "search");
  o.header.after(bar);
  if (o.actions) {
    const b = iconButton("sb-find-btn", "Find in this chat (Ctrl+F)", "Find in this chat");
    b.onclick = () => (bar.hidden ? api.open() : api.close());
    o.actions.append(b);
  }

  const opts: SearchOptions = { matchCase: false, wholeWord: false };
  let hits: Hit[] = [], capped = false, total = 0, idx = -1, ms = 0, query = "", threadId: string | null = null;
  let target: (FindTarget & { until: number; last?: boolean }) | null = null;
  // (till when the turn of the hit gone to is still to be opened, as it wasn't drawn yet when the person searched: in that
  //  chat only, for that query only, and not once they have done anything else on the page)
  let owed = 0;
  for (const type of ["pointerdown", "click", "keydown", "wheel", "popstate"]) addEventListener(type, (e) => { if (!(e.target instanceof Node && bar.contains(e.target))) owed = 0; }, { capture: true, passive: true });
  let domCache = new Map<HTMLElement, Range[]>();
  const opened = new Set<HTMLDetailsElement>();
  let flashEl: HTMLElement | null = null;

  const fieldEl = (h: Hit): HTMLElement | null => {
    const n = o.node(h.turn ?? h.entry);
    if (!n) return null;
    if (h.turn) return n.querySelector<HTMLElement>(`.inline-steer[data-steer="${CSS.escape(h.entry)}"] .bubble`) ?? n;
    if (h.kind === "user") return n.querySelector<HTMLElement>(":scope > .bubble") ?? n;
    const p = n.querySelector<HTMLElement>(`[data-part="${h.part}"]`);
    if (!p) return n;
    if (h.field === "summary") return p.querySelector<HTMLElement>(":scope > summary") ?? p;
    if (h.field === "body") return p.querySelector<HTMLElement>(":scope > pre.out, :scope > .diff") ?? p;
    return p;
  };
  const m = () => matcher(query, opts);
  /** The DOM's matches in a field's element, at most `need` of them. */
  const rangesIn = (e: HTMLElement, need: number): Range[] => {
    const have = domCache.get(e);
    if (have && (have.length >= need || (have as Range[] & { all?: boolean }).all)) return have;
    const f = m(), out: Range[] & { all?: boolean } = [];
    if (!f) return out;
    const t = textOf(e);
    let all = true;
    // (a few hundred past what's needed now: the hits around the current one are mostly in the same field)
    f(t.text, (a, b) => { out.push(t.range(a, b)); if (out.length >= need + 300) { all = false; return false; } });
    out.all = all;
    domCache.set(e, out);
    return out;
  };
  const rangeOf = (h: Hit): Range | null => {
    const e = fieldEl(h);
    if (!e) return null;
    // (a change's own field begins with its file's path, which isn't among its lines: that match has the field outlined)
    const x = h.field === "body" && e.matches(".diff") ? o.thread()?.entries.find((x) => x.kind === "turn" && x.turn_id === h.entry) : undefined;
    const path = x?.kind === "turn" ? x.tools[h.key]?.diff?.path : undefined;
    if (path !== undefined) {
      if (h.start < path.length) return null;
      let above = 0;
      m()?.(path, () => { above++; });
      return rangesIn(e, h.nth - above + 1)[h.nth - above] ?? null;
    }
    const rs = rangesIn(e, h.nth + 1);
    return rs.length ? rs[Math.min(h.nth, rs.length - 1)] : null;
  };

  // ---- a chat of which only a part is loaded
  type Far = { hits: FarHit[]; starts: number[]; total: number; more: boolean; reading: boolean };
  /** what the whole chat's search found, for a query (`got` undefined: not yet; null: it couldn't be searched; then `up`:
   *  whether its host was there, `tries`: how often it was asked again all the same) */
  type Asked = { key: string; got?: Far | null; asking?: boolean; go?: boolean; up?: boolean; tries: number };
  let far: Asked | null = null, going = 0, lost = false;
  const there = () => o.lacking?.() ?? o.whole?.() ?? null;
  const askFar = (go: boolean) => {
    const w = query ? there() : null, key = JSON.stringify([o.thread()?.id, query, opts]);
    if (!w) { far = null; return; }
    if (far?.key === key) { if (go && far.got === null) ask(far, true); return; }
    ask((far = { key, tries: 0 }), go);
  };
  const ask = (mine: Asked, go: boolean) => {
    // (asked for by the person while it's on its way: gone to as it comes)
    if (go) mine.go = true;
    // (as it loads, matches come one by one: which is the one to go to is known once it's all here)
    if (!hits.length && o.lacking?.()) lost = true;
    if (mine.asking) return;
    mine.asking = true;
    // (a moment later: a person still typing asks once)
    setTimeout(async () => {
      const all = far === mine ? o.lacking?.() : null, no = await all?.load().catch(() => "it failed");
      const r = far === mine && !all ? await o.whole?.()?.find(query, { ...opts }).catch(() => null) : null;
      const go = mine.go;
      mine.asking = mine.go = false;
      if (far !== mine || bar.hidden) return;
      // (all of it is here now: searched as any other; what came by itself is counted, not gone to)
      if (no === null) { far = null; if (go && lost) run("new", true); else run("keep"); return; }
      let total = 0;
      mine.got = r ? { hits: r.hits, more: r.more, reading: !!r.reading, starts: r.hits.map((h) => (total += h.n) - h.n), total } : null;
      if (!r) { mine.up = !!there()?.there(); later(mine); }
      // (its host hasn't read all of it in yet: asked again till it has)
      else if (r.reading) setTimeout(() => { if (far === mine && !bar.hidden && !mine.asking) ask(mine, go && !total); }, 2000);
      label();
      // (none in the part shown: the first one below it, else the last above it, as in a chat that's all here)
      if (go && !hits.length && mine.got?.hits.length) { const at = o.whole?.()?.at() ?? 0, k = mine.got.hits.findIndex((h) => h.seq > at); void goFar(mine.got.hits.at(k)!, k < 0 ? -1 : 1); }
    }, 120);
  };
  /** One that couldn't be: again once its host is back, or a few times if it's there. */
  const later = (mine: Asked) => void setTimeout(() => {
    if (far !== mine || bar.hidden || mine.got || mine.asking) return;
    const was = mine.up;
    mine.up = !!there()?.there();
    if (mine.up && (!was || mine.tries++ < 3)) ask(mine, false); else later(mine);
  }, 1000);
  /** Which part of its message a hit is in, as a steer split it. */
  const pieceOf = (h: Hit, beforeWakes = false): number => {
    const e = h.kind === "turn" && h.field === "text" ? o.thread()?.entries.find((x) => x.kind === "turn" && x.turn_id === h.entry) : undefined;
    if (e?.kind !== "turn") return 0;
    let piece = 0, wake = false, person = false;
    for (let i = h.part - 1; i >= 0; i--) {
      const p = e.parts[i];
      if (beforeWakes && p.kind === "steer") {
        if (o.thread()?.entries.some((u) => u.kind === "user" && u.id === p.id && u.marker === "woken")) wake = true;
        else person = true;
      }
      if (p.kind === "message" && p.id === h.key) {
        if (!wake || person) piece++;
        wake = person = false;
      }
    }
    return piece;
  };
  /** The chat's loaded only from inside this result's turn on, and has one part of its message: which, isn't known; it's
   *  the result's own, whose beginning is loaded. */
  const onlyPart = (g: FindTarget): boolean => {
    const e = o.whole?.()?.at() ? o.thread()?.entries.find((x) => x.kind === "turn") : undefined;
    return e?.kind === "turn" && e.turn_id === g.entry && e.parts.filter((p) => p.kind === "message" && p.id === g.key).length === 1;
  };
  const isAt = (f: FarHit, h: Hit) => f.entry === h.entry && f.field === h.field && f.key === h.key && f.piece === pieceOf(h, f.beforeWakes);
  /** The next field with a match past the last one here (`d` 1) or the first (-1), if that's one that isn't here. */
  const beyond = (d: number): FarHit | null => {
    const l = far?.got?.hits, p = l && idx >= 0 ? l.findIndex((f) => isAt(f, hits[idx])) : -1;
    if (!l || p < 0) return null;
    const next = l[(p + d + l.length) % l.length];
    return hits.some((h) => isAt(next, h)) ? null : next;
  };
  const goFar = async (f: FarHit, d: number) => {
    const mine = ++going, key = far?.key;
    if (!(await o.whole?.()?.go(f.seq)) || mine !== going || bar.hidden || (far && far.key !== key)) return;
    target = { entry: f.entry, field: f.field, key: f.key, piece: f.piece, beforeWakes: f.beforeWakes, last: d < 0, exact: true, until: Date.now() + 15_000 };
    run("new", true);
  };

  const label = () => {
    if (query && far) {
      const { got } = far, k = got && idx >= 0 ? got.hits.findIndex((f) => isAt(f, hits[idx])) : -1;
      count.textContent = got === undefined ? (!o.lacking?.() ? "…" : idx >= 0 ? `${idx + 1} of ${hits.length}…` : "Loading…") : !got ? (hits.length ? `${idx < 0 ? "" : `${idx + 1} of `}${hits.length} here` : "None here")
        : !got.total && !hits.length ? (got.reading ? "Loading…" : got.more ? "None so far" : "No results") : `${k >= 0 ? `${got.starts[k] + hits[idx].nth + 1} of ` : ""}${Math.max(got.total, hits.length)}${got.more ? "+" : ""}${k >= 0 ? "" : " found"}`;
      // (the only one can be gone to while it isn't the one shown)
      prevB.disabled = nextB.disabled = Math.max(hits.length, got?.total ?? 0) < (idx < 0 ? 1 : 2);
      return;
    }
    count.textContent = !query ? "" : target?.exact ? "…" : !hits.length ? "No results" : idx < 0 ? `${total}${capped ? "+" : ""} found` : `${hits[idx].ord + 1} of ${total}${capped ? "+" : ""}`;
    prevB.disabled = nextB.disabled = hits.length < (idx < 0 ? 1 : 2);
  };
  const unflash = () => { flashEl?.classList.remove("sb-find-flash"); flashEl = null; };
  /** Draw the hits. `go`: the person went to this one (typed, stepped, opened a result), so a turn the Turns view isn't
   *  showing is opened for it; never as the chat is only drawn again, which would undo their going back to the list. */
  const paint = (scroll: boolean, go = false) => {
    label();
    unflash();
    const all: Range[] = [];
    let cur: Range | null = null;
    if (idx >= 0) {
      const h = hits[idx];
      // (the Turns view shows one turn at a time: the one holding the hit, opened)
      if (go && !o.node(h.turn ?? h.entry) && o.reveal?.(h.turn ?? h.entry)) domCache = new Map();
      if (go) owed = o.node(h.turn ?? h.entry) ? 0 : Date.now() + 15_000;
      cur = rangeOf(h);
      // (the hits near the current one, all highlighted; the rest are a step away)
      for (let i = Math.max(0, idx - 150); i < Math.min(hits.length, idx + 150); i++) { const r = i === idx ? cur : rangeOf(hits[i]); if (r) all.push(r); }
      // (a closed tool row or detail holding it: opened, and closed again once the search moves on)
      const keep = new Set<HTMLDetailsElement>();
      const holder = cur ? cur.startContainer.parentElement : fieldEl(h);
      for (let p = holder; p && p !== o.log; p = p.parentElement) {
        if (p instanceof HTMLDetailsElement) {
          const sum = p.querySelector(":scope > summary");
          if (sum && holder && sum.contains(holder) && !p.hasAttribute("data-live")) continue;
          keep.add(p);
          if (!p.open) { p.open = true; opened.add(p); }
        }
        // (a long code block folded to its first lines: opened as the person goes to a match in it, and left so)
        else if (go && p.classList.contains("code-fold")) p.dispatchEvent(new Event("sb-unfold"));
      }
      for (const d of opened) if (!keep.has(d)) { d.open = false; opened.delete(d); }
      if (scroll) {
        const to = cur ?? fieldEl(h);
        if (to) { o.going?.(); scrollToRange(to, o.log); }
      }
      // (no match drawn to highlight (or no Custom Highlight API): the field is outlined instead)
      if (!cur || !hasHighlights()) { const e = fieldEl(h); if (e) { e.classList.add("sb-find-flash"); flashEl = e; } }
    }
    if (hasHighlights()) {
      const H = Highlight as unknown as new (...r: Range[]) => unknown;
      highlights().set("sb-find", new H(...all.filter((r) => r !== cur)));
      if (cur) highlights().set("sb-find-cur", new H(cur)); else highlights().delete("sb-find-cur");
    }
  };
  const clearPaint = () => {
    unflash();
    if (hasHighlights()) { highlights().delete("sb-find"); highlights().delete("sb-find-cur"); }
    for (const d of opened) d.open = false;
    opened.clear();
  };

  /** The first hit at or below the top of what the log shows (as a browser's find starts where you are); none below
   *  it (a chat is read from its end): the last one above it. */
  const firstInView = (): number => {
    const top = o.log.getBoundingClientRect().top;
    const topOf = (h: Hit) => o.node(h.turn ?? h.entry)?.getBoundingClientRect().bottom ?? (o.above?.(h.turn ?? h.entry) ? -Infinity : Infinity);
    let lo = 0, hi = hits.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (topOf(hits[mid]) >= top) hi = mid; else lo = mid + 1; }
    return lo < hits.length ? lo : hits.length - 1;
  };
  // (`part` false: wherever in its turn it is now, as more of the turn's beginning came)
  const same = (a: Hit, b: Hit, part = true) => a.entry === b.entry && (!part || a.part === b.part) && a.field === b.field && a.key === b.key && a.nth === b.nth;

  /** Search again. `how`: "new" (another query: from what's in view), "keep" (the same hit, if it's still there); `go`:
   *  the person's own act (see paint), which goes to the hit. */
  const run = (how: "new" | "keep", go = false) => {
    const t = o.thread();
    const was = idx >= 0 ? hits[idx] : null;
    domCache = new Map();
    const t0 = performance.now();
    if (!t || !query) { hits = []; capped = false; total = 0; }
    else { const r = searchThread(t, query, { ...opts, reach: target ?? (how === "keep" && was ? was : undefined) }); hits = r.hits; capped = r.capped; total = r.total; }
    ms = performance.now() - t0;
    threadId = t?.id ?? null;
    if (go) lost = false;
    askFar(go && !target);
    let scroll = go;
    if (target && hits.length) {
      // (its own field; else, the chat changed since, the same message or tool row; else its entry)
      const g = target, on = (h: Hit) => h.entry === g.entry || h.turn === g.entry;
      const field = (h: Hit) => on(h) && (!g.field || h.field === g.field) && (g.key === undefined || h.key === g.key);
      const part = (h: Hit) => field(h) && (g.part === undefined || h.part === g.part) && (g.piece === undefined || pieceOf(h, g.beforeWakes) === g.piece);
      let k = g.last ? hits.findLastIndex(part) : hits.findIndex(part);
      // (never the other side of a steer for an exact one)
      if (k < 0 && (!g.exact || g.piece === undefined || onlyPart(g))) k = g.last ? hits.findLastIndex(field) : hits.findIndex(field);
      if (k < 0 && !g.exact) k = hits.findIndex(on);
      if (k >= 0) { idx = k; target = null; lost = false; paint(true, true); return; }
    }
    if (target?.exact && query) {
      // (not there: nothing else is taken for it. It may still come; else that's said, and its entry shown, if it's there)
      idx = -1; owed = 0;
      if ((far?.got === undefined && o.lacking?.()) || (Date.now() < target.until && o.reading?.())) { paint(false); return; }
      const n = o.node(target.entry);
      target = null; lost = true;
      paint(false);
      if (n) scrollToRange(n, o.log);
      o.missing?.();
      return;
    }
    if (target && Date.now() > target.until) target = null;
    // (what was to be shown isn't there, or not yet: none is, till the person asks for one)
    if (lost) { idx = -1; owed = 0; paint(false); return; }
    if (!hits.length) { idx = -1; owed = 0; }
    else if (how === "keep" && was) {
      let k = hits.findIndex((h) => same(h, was));
      if (k < 0) k = hits.findIndex((h) => same(h, was, false));
      idx = k >= 0 ? k : Math.min(idx, hits.length - 1);
      // (the hit still to be gone to isn't there any more: not to another in its place)
      if (k < 0 && owed) { owed = 0; go = scroll = false; }
    }
    // (matches that came by themselves, where there were none: counted, not gone to)
    else { idx = firstInView(); scroll = go || how === "new"; }
    paint(scroll, go);
  };
  const step = (d: number) => {
    target = null; lost = false;
    // (the whole chat couldn't be searched: once more, as the person asks; or it's on its way)
    if (far && !far.got && (far.got === null || !hits.length)) ask(far, true);
    const next = !hits.length ? far?.got?.hits.at(d > 0 ? 0 : -1) : idx + d < 0 || idx + d >= hits.length ? beyond(d) : null;
    going++;
    if (next) { void goFar(next, d); return; }
    if (!hits.length) return;
    if (idx < 0) idx = d > 0 ? -1 : 0;
    idx = (idx + d + hits.length) % hits.length;
    paint(true, true);
  };

  let typing: ReturnType<typeof setTimeout> | undefined;
  input.oninput = () => { owed = 0; target = null; clearTimeout(typing); typing = setTimeout(() => { query = input.value; run("new", true); }, 60); };
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      // (Enter right after typing: the search first)
      if (input.value !== query) { clearTimeout(typing); query = input.value; run("new", true); if (!e.shiftKey) return; }
      step(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); api.close(); }
  };
  prevB.onclick = () => step(-1);
  nextB.onclick = () => step(1);
  const toggle = (b: HTMLButtonElement, k: "matchCase" | "wholeWord") => { opts[k] = !opts[k]; target = null; b.setAttribute("aria-pressed", String(opts[k])); run("new", true); input.focus(); };
  caseB.onclick = () => toggle(caseB, "matchCase");
  wordB.onclick = () => toggle(wordB, "wholeWord");
  closeB.onclick = () => api.close();

  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || !(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === "f" && !e.shiftKey) {
      if (!(bar.contains(e.target as Node) || o.active(e))) return;
      e.preventDefault();
      // (the words selected in the chat, as browsers do)
      const sel = getSelection()?.toString() ?? "";
      api.open(sel && sel.length < 200 && !sel.includes("\n") && o.log.contains(getSelection()!.anchorNode) ? sel : undefined);
    } else if (k === "g" && !bar.hidden) { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
  });
  addEventListener("keydown", (e) => { if (e.key === "F3" && !bar.hidden) { e.preventDefault(); step(e.shiftKey ? -1 : 1); } });

  let soon: ReturnType<typeof setTimeout> | undefined, waited: ReturnType<typeof setTimeout> | undefined;
  const api: FindBar = {
    open(q, oo) {
      bar.hidden = false;
      if (oo?.matchCase !== undefined) { opts.matchCase = oo.matchCase; caseB.setAttribute("aria-pressed", String(opts.matchCase)); }
      if (oo?.wholeWord !== undefined) { opts.wholeWord = oo.wholeWord; wordB.setAttribute("aria-pressed", String(opts.wholeWord)); }
      clearTimeout(waited);
      lost = false;
      if (oo?.target) {
        const mine = (target = { ...oo.target, until: Date.now() + 15_000 });
        if (mine.exact) waited = setTimeout(() => { if (target === mine) run("keep"); }, 15_100);
      }
      if (q !== undefined) input.value = q;
      input.focus();
      input.select();
      clearTimeout(typing);
      owed = 0;
      // (searched again even for the same words: the chat went on while the bar was closed)
      const how = input.value !== query || o.thread()?.id !== threadId || oo ? "new" : "keep";
      query = input.value;
      run(how, true);
    },
    close() {
      if (bar.hidden) return;
      bar.hidden = true;
      target = null;
      owed = 0;
      // (nor is what the whole chat was asked for waited for: opened again, it's asked anew)
      far = null; going++;
      // (a search still to come, of what was just typed or of the chat drawn again: not after this)
      clearTimeout(typing);
      clearTimeout(soon);
      clearPaint();
      o.focusBack?.();
    },
    refresh() {
      if (bar.hidden || !query) return;
      clearTimeout(soon);
      if (o.thread()?.id !== threadId) owed = 0;
      // (another chat shown: its hits from what's in view; the same chat drawn again: the same hit kept, and gone to if it
      //  wasn't drawn as it was searched for)
      soon = setTimeout(() => {
        // (nor is what was looked for in the last one looked for here)
        if (o.thread()?.id !== threadId) { owed = 0; target = null; lost = false; run("new"); return; }
        const till = owed;
        run("keep", Date.now() < till);
        // (not drawn yet: still only till then)
        if (owed) owed = till;
      }, o.thread()?.id !== threadId || Date.now() < owed ? 0 : 150);
    },
    isOpen: () => !bar.hidden,
    state: () => ({ open: !bar.hidden, query, count: hits.length, capped, index: idx, current: idx >= 0 ? hits[idx] : null, ms, thread: threadId }),
  };
  return api;
}

// ======== search chats

/** A title belongs to the chat itself, outside the messages searched by Find in this chat. */
type ChatField = SearchField | { kind: "title"; field: "title" | "name"; text: string; entry: ""; time: 0; part?: never; key?: never };

/** A result: a field of a chat with a match (its first match's snippet, how many: `more`, at least that many). `part`:
 *  where this browser has the chat; `piece`: which part of a message a steer split (0: the first); `seq`: its event's
 *  number in its host's log, where the host found it. */
export type ChatHit = Piece & { chat: string; title: string; t: number; entry: string; kind: ChatField["kind"]; part?: number; field: ChatField["field"]; key?: string; seq?: number; snippet: { text: string; start: number; end: number }; n: number; more?: true };
export type OpenHit = Piece & { source: string; chat: string; entry: string; part?: number; field: ChatField["field"]; key?: string; seq?: number; query: string; matchCase: boolean; wholeWord: boolean };
/** What a search of one place found. `cut`: the chats with more results than these; `more`: there are more. */
export type Found = { hits: ChatHit[]; cut: Set<string>; more: boolean };

/** One of the person's hosts, as a place to search (page/host-search.ts). */
export interface SearchPlace {
  id: string;
  name: string;
  /** what this browser has of its chats, searched now */
  here(query: string, o: SearchOptions): Found;
  /** its chats found by name, as they're named now: a name that only repeats a message isn't one, once that's known.
   *  `only`: of these chats, and then all there is */
  names(query: string, o: SearchOptions, only?: Set<string>): Found;
  /** what its chats are called now, by id: of those that are known to be there */
  titles(): Map<string, string>;
  /** the names of their agents for messages, with the @, by the chat's id */
  called?(): Map<string, string>;
  /** what's kept of them read for that, from now on: null once it is */
  ready(): Promise<void> | null;
  /** it couldn't be reached when last tried */
  away(): boolean;
  /** its own search, over every chat there but their names (`reading`: how much of them it has read into its index so far, 0 to 1, if
   *  not all; `unread`: how many of them it can't read to the end), once it's connected; else why not: it can't be reached, it's too old to be asked, it didn't answer, the
   *  words are too long for it, it couldn't */
  ask(query: string, o: SearchOptions, current?: () => boolean): Promise<(Found & { reading?: number; unread?: number }) | { none: "off" | "old" | "slow" | "long" | "failed"; why?: string }>;
}

export interface ChatsSearchOptions {
  /** the Agents heading's row: the search button goes there */
  head: HTMLElement;
  /** the Agents section's body: the search box goes at its top */
  body: HTMLElement;
  /** the chat list, hidden while results show */
  list: HTMLElement;
  /** this browser's chats */
  local(): Thread[];
  /** the person's hosts */
  places?(): SearchPlace[];
  /** the box's place on the page shown, if it's hidden (the section folded, the sidebar away): asked before it opens */
  show?(): void;
  /** the box closed: what was read for it may go */
  closed?(): void;
  /** Close this search once its hit opens, if the person hasn't started another search meanwhile. */
  open(h: OpenHit, closeSearch: () => void): void | Promise<void>;
  /** the agents that what's typed finds, the nearest first, by their names and where they are */
  agents?(typed: string): { id: string; name: string; note: string }[];
  /** one of them shown (false: it couldn't be) */
  openAgent?(id: string): Promise<boolean>;
}

const /** so many agents are listed before "more" */ AGENTS = 8, PER_CHAT = 50, PER_FIELD = 1000;
/** Chats searched, each given by its texts: a result per field with a match (its first match's snippet, how many). `cut`:
 *  the chats with more results than their PER_CHAT here; `more`: there are results past these (a chat's, or past `max`). */
export function searchFields(chats: Iterable<{ id: string; title: string; fields: Iterable<ChatField> }>, query: string, o: SearchOptions = {}, max = 300): Found {
  const m = matcher(query, o), hits: ChatHit[] = [], cut = new Set<string>();
  if (!m) return { hits, cut, more: false };
  for (const t of chats) {
    let inChat = 0;
    const pieces = new Map<string, number>();
    for (const f of t.fields) {
      const k = f.kind === "turn" && f.field === "text" ? `${f.entry}\n${f.key}` : "", piece = k ? pieces.get(k) ?? 0 : 0;
      if (k) pieces.set(k, piece + 1);
      let first: [number, number] | null = null, n = 0;
      m(f.text, (a, b) => { if (!first) first = [a, b]; return ++n <= PER_FIELD; });
      if (!first) continue;
      if (hits.length >= max) return { hits, cut, more: true };
      if (inChat >= PER_CHAT) { cut.add(t.id); break; }
      inChat++;
      hits.push({ chat: t.id, title: t.title, t: f.time, entry: f.entry, kind: f.kind, part: f.part, ...(piece ? { piece } : {}), field: f.field, key: f.key, snippet: snippet(f.text, first[0], first[1]), n: Math.min(n, PER_FIELD), ...(n > PER_FIELD ? { more: true as const } : {}) });
    }
  }
  return { hits, cut, more: cut.size > 0 };
}
export const titleField = (text: string): ChatField => ({ kind: "title", field: "title", text, entry: "", time: 0 });
/** …and its agent's name for messages, as it's written: @relay-tests */
export const nameField = (handle: string): ChatField => ({ kind: "title", field: "name", text: `@${handle}`, entry: "", time: 0 });
function* localFields(t: Thread): Generator<ChatField> {
  yield* fieldsOf(t);
  // A title the page made would repeat a message. Include the person's own, even before the first message.
  if (isNamed(t)) yield titleField(t.title);
}

/** This browser's own chats searched. */
export const searchLocal = (threads: Thread[], query: string, o: SearchOptions = {}, max = 300): Found =>
  searchFields((function* () { for (const t of threads) yield { id: t.id, title: t.title, fields: localFields(t) }; })(), query, o, max);

/** Where a search looked (this browser, or a host) and what it found there. */
type Source = { id: string; name: string; hits: ChatHit[]; cut: Set<string>; more: boolean; status: string; line: HTMLElement; away?: boolean; /** its line said again, by what's listed of it now */ tell?: () => void; /** the chats known to have been there since the search began */ known: Set<string> };
/** A chat's results as listed; `later`: those that came after it was. */
type Group = { src: Source; chat: string; title: string; /** its agent's @name */ called?: string; box: HTMLElement; hits: ChatHit[]; later: ChatHit[] };

export interface ChatsSearch {
  /** scope: "all", "browser" or a host's id */
  open(scope?: string, query?: string): void;
  close(): void;
  /** What's listed of a host that's gone (forgotten, signed out) goes at once, one that's new or back is searched too,
   *  and a chat is listed by the name it has now. */
  placesChanged(): void;
  state(): { open: boolean; scope: string; query: string; sources: { id: string; name: string; status: string; hits: number }[]; groups: { chat: string; source: string; hits: number; later: number }[] };
}

const ago = (t: number) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString(); };
const NONE = { off: "offline", old: "older version without search", slow: "didn't answer", long: "too many words", failed: "couldn't search" } as const;
const FIELD_WORD: Record<ChatField["field"], string> = { title: "title", name: "name", text: "", summary: "tool", body: "tool output" };

export function mountChatsSearch(o: ChatsSearchOptions): ChatsSearch {
  style();
  const btn = iconButton("sb-cs-btn", "Find an agent, or words in the chats (/ or Ctrl+Shift+F)", "Search chats");
  btn.setAttribute("aria-expanded", "false");
  // (at the end: a button that comes later, once a host is there, comes before it and doesn't move it)
  o.head.append(btn);
  const input = el("input", { type: "search", placeholder: "Agent, or words in chats", spellcheck: false, autocomplete: "off" });
  input.setAttribute("aria-label", "Search chats");
  const scope = el("select");
  scope.setAttribute("aria-label", "Where to search");
  const places = () => o.places?.() ?? [];
  /** Where to search: everywhere, here, or one of the hosts there are now. The one chosen gone: here, never another host
   *  (the words were for that one). */
  const scopes = () => {
    const now = [["all", "All chats"], ["browser", "In this browser"], ...places().map((p) => [p.id, `On ${p.name}`])];
    if (now.length === scope.options.length && now.every(([v, t], i) => scope.options[i].value === v && scope.options[i].text === t)) return;
    const was = scope.value;
    scope.replaceChildren(...now.map(([value, textContent]) => el("option", { value, textContent })));
    scope.value = !was ? "all" : now.some(([v]) => v === was) ? was : "browser";
  };
  scopes();
  const caseB = el("button", { type: "button", textContent: "Aa", title: "Match case" });
  const wordB = el("button", { type: "button", textContent: "ab", title: "Whole words only" });
  wordB.style.textDecoration = "underline";
  const closeB = el("button", { type: "button", textContent: "✕", title: "Close search (Esc)" });
  closeB.setAttribute("aria-label", "Close search");
  caseB.setAttribute("aria-pressed", "false"); wordB.setAttribute("aria-pressed", "false");
  const status = el("div", { cls: "sb-cs-status" });
  status.setAttribute("role", "status");
  const results = el("div", { cls: "sb-cs-results" }), agents = el("div", { cls: "sb-cs-agents", hidden: true });
  agents.setAttribute("aria-label", "Agents"); agents.setAttribute("role", "group");
  const box = el("div", { cls: "sb-cs", hidden: true }, el("div", { cls: "sb-cs-row" }, input, closeB), agents, el("div", { cls: "sb-cs-row" }, scope, caseB, wordB), status, results);
  box.setAttribute("role", "search");
  /** The list below, or what was found in its place: the box has the whole room only then, else just its own height. */
  const listed = (yes: boolean) => { o.list.hidden = !yes; box.classList.toggle("sb-cs-whole", !yes); };
  o.body.prepend(box);

  const opts = { matchCase: false, wholeWord: false };
  let query = "", sources: Source[] = [], groups = new Map<string, Group>(), asked = 0;

  const count = (s: Source) => `${s.hits.length}${s.more ? "+" : ""} result${s.hits.length === 1 ? "" : "s"}`;
  const say = (s: Source, status: string) => { s.status = status; s.line.textContent = `${s.name}: ${status}`; s.line.title = s.line.textContent; };
  /** A result by its place in its chat, however it was found. */
  const placeOf = (h: ChatHit) => `${h.entry}\n${h.field}\n${h.key ?? ""}\n${h.piece ?? 0}`;
  const hitRow = (src: Source, h: ChatHit) => {
    const s = h.snippet;
    const b = el("button", { type: "button", cls: "sb-cs-hit" },
      s.text.slice(0, s.start), el("mark", { textContent: s.text.slice(s.start, s.end) }), s.text.slice(s.end),
      el("span", { cls: "sb-cs-meta", textContent: [h.kind === "user" ? "message" : FIELD_WORD[h.field] || "agent", h.n > 1 ? `${h.n}${h.more ? "+" : ""} matches` : "", h.kind === "title" ? "" : ago(h.t)].filter(Boolean).join(" · ") }));
    b.dataset.entry = h.entry;
    b.onclick = async () => {
      // (its place may have to be read from its host first)
      b.setAttribute("aria-busy", "true");
      // Closing or running another search changes asked. The input can change before its search runs.
      const mine = asked, closeSearch = () => { if (mine === asked && input.value === query) api.close(); };
      try { await o.open({ source: src.id, chat: h.chat, entry: h.entry, part: h.part, piece: h.piece, beforeWakes: h.beforeWakes, field: h.field, key: h.key, seq: h.seq, query, ...opts }, closeSearch); } finally { b.removeAttribute("aria-busy"); }
    };
    return b;
  };
  /** A group's results and its heading: the chat, its host, and how many came later (a press shows them). */
  const drawGroup = (g: Group) => {
    const { src } = g, title = g.title || "Chat";
    const name = g.called && g.called !== `@${title}` ? g.called : "";
    const head = el("div", { cls: "sb-cs-ghead", title: [name, title, ...(src.id === "browser" ? [] : [src.name])].filter(Boolean).join(" · ") }, ...(name ? [el("b", { textContent: name })] : []), el("span", { textContent: title }));
    if (src.id !== "browser") head.append(el("small", { textContent: `· ${src.name}` }));
    if (src.cut.has(g.chat)) head.append(el("small", { textContent: src.id === "browser" ? `· the first ${g.hits.length}` : `· ${g.hits.length + g.later.length}+` }));
    if (g.later.length) {
      const n = g.later.length;
      head.append(el("button", { type: "button", textContent: `${n} more`, onclick: () => {
        const first = g.later[0];
        g.hits = [...g.hits, ...g.later].sort((a, b) => a.t - b.t);
        g.later = [];
        drawGroup(g);
        (g.box.children[1 + g.hits.indexOf(first)] as HTMLElement | undefined)?.focus();
      } }));
    }
    // (only the heading, when that's all that changed: a result being pressed stays the one it is)
    if (g.box.children.length === 1 + g.hits.length) g.box.firstElementChild!.replaceWith(head);
    else g.box.replaceChildren(head, ...g.hits.map((h) => hitRow(src, h)));
  };
  /** What was found in a place joins the list: nothing that's in it moves. A chat's later results are counted on its own
   *  line; chats not listed yet go below, the one with the newest result first. */
  const join = (found: { src: Source; r: Found }[]) => {
    const fresh = new Map<string, Group>(), changed = new Set<Group>(), called = new Map(places().map((p) => [p.id, p.called?.()]));
    for (const { src, r } of found) {
      for (const c of r.cut) src.cut.add(c);
      src.more ||= r.more;
      for (const h of r.hits) {
        const k = `${src.id}\n${h.chat}`, g = groups.get(k);
        if (g) {
          if ([...g.hits, ...g.later].some((x) => placeOf(x) === placeOf(h))) continue;
          // (its only result went: this one is in its place)
          (g.hits.length ? g.later : g.hits).push(h); changed.add(g);
        } else {
          const n = fresh.get(k);
          if (n) n.hits.push(h);
          else {
            const box = el("div", { cls: "sb-cs-group" });
            box.dataset.chat = h.chat; box.dataset.source = src.id;
            fresh.set(k, { src, chat: h.chat, title: h.title, called: called.get(src.id)?.get(h.chat), box, hits: [h], later: [] });
          }
        }
        src.hits.push(h);
      }
    }
    for (const g of changed) drawGroup(g);
    const newest = (g: Group) => g.hits.reduce((t, h) => Math.max(t, h.t), 0);
    // (an agent found by its name is what was looked for: first, the one called just that, then those whose name begins so)
    const nameOf = (g: Group) => g.hits.find((h) => h.field === "name")?.snippet.text.slice(1) ?? "", nearer = byRank(query);
    for (const [k, g] of [...fresh].sort(([, a], [, b]) => { const x = nameOf(a), y = nameOf(b); return (x && y ? nearer(x, y) : +!!y - +!!x) || newest(b) - newest(a); })) { groups.set(k, g); drawGroup(g); results.append(g.box); }
  };

  /** A host's results joined by its chats' names as they are now, which may have come, changed or gone since the search
   *  began. A chat that's gone leaves the list; one it never had in its list (made there just now) stays. */
  const joinNamed = (p: SearchPlace, src: Source, r?: Found) => {
    const titles = p.titles(), gone = (chat: string) => src.known.has(chat) && !titles.has(chat);
    for (const id of titles.keys()) src.known.add(id);
    for (const [k, g] of groups) if (g.src === src && gone(g.chat)) { g.box.remove(); groups.delete(k); src.cut.delete(g.chat); }
    src.hits = src.hits.filter((h) => !gone(h.chat));
    // (the names of the chats listed, each looked at itself: what's found of all of them ends somewhere)
    const listed = new Set([...[...groups.values()].filter((g) => g.src === src).map((g) => g.chat), ...(r?.hits ?? []).map((h) => h.chat)]);
    const named = p.names(query, opts), its = p.names(query, opts, listed), as = (h: ChatHit) => `${h.chat}\n${h.field}\n${h.field === "name" ? h.snippet.text : h.title}`, now = new Set(its.hits.map(as)), stale = (h: ChatHit) => h.kind === "title" && !now.has(as(h));
    const less = [...groups.values()].filter((g) => g.src === src && [...g.hits, ...g.later].some(stale));
    if (less.length) src.hits = src.hits.filter((h) => !stale(h));
    for (const g of less) { g.hits = g.hits.filter((h) => !stale(h)); g.later = g.later.filter((h) => !stale(h)); if (!g.hits.length) g.hits = g.later.splice(0); g.box.replaceChildren(); }
    // (the names first, as each was before)
    join([{ src, r: named }, { src, r: its }, ...(r ? [{ src, r: { ...r, hits: r.hits.filter((h) => !gone(h.chat) && !stale(h)) } }] : [])]);
    for (const g of less) if (g.hits.length) drawGroup(g); else { g.box.remove(); groups.delete(`${src.id}\n${g.chat}`); }
    const called = p.called?.();
    for (const g of groups.values()) {
      const title = g.src === src ? titles.get(g.chat) : undefined;
      if (title !== undefined && (title !== g.title || called?.get(g.chat) !== g.called)) { g.title = title; g.called = called?.get(g.chat); drawGroup(g); }
    }
  };

  const newSource = (id: string, name: string): Source => { const s: Source = { id, name, hits: [], cut: new Set(), more: false, status: "", line: el("div"), known: new Set() }; sources.push(s); return s; };
  /** A host's own search; its line says how it's going, and one that can't be asked says so there. */
  const askHost = (p: SearchPlace, src: Source) => {
    // A new search of this host alone also retires its earlier answer and any pending index check.
    const mine = asked, now = () => mine === asked && sources.includes(src) && src.tell === tell, q = query, how = { ...opts };
    src.away = p.away();
    for (const id of p.titles().keys()) src.known.add(id);
    // (never "0 results" of chats that weren't searched)
    const not = (none: keyof typeof NONE, why?: string) => (n: string) => `${NONE[none]}${why ? ` (${why})` : ""}, ${src.hits.length ? `${n} kept here` : "not searched"}`;
    let words = src.away ? not("off") : (n: string) => (src.hits.length ? `${n}, searching…` : "searching…");
    const tell = src.tell = () => say(src, words(count(src)));
    tell();
    // (some of what's kept still being read: searched again once it is)
    void p.ready()?.then(() => { if (!now()) return; joinNamed(p, src, p.here(q, how)); tell(); });
    const ask = async (): Promise<void> => {
      const r = await p.ask(q, how, now);
      if (!now()) return;
      if ("none" in r) { if (r.none === "off") src.away = true; joinNamed(p, src); words = not(r.none, r.why); }
      else {
        joinNamed(p, src, r);
        const { reading, unread = 0 } = r;
        words = (n) => `${n}${reading === undefined ? "" : `, still reading its chats (${Math.floor(reading * 100)}%)`}${unread ? `, ${unread} chat${unread === 1 ? "" : "s"} couldn't be read` : ""}`;
        if (reading !== undefined) setTimeout(() => { if (now()) void ask(); }, 2000);
      }
      tell();
    };
    // (a moment later: a person still typing asks once)
    setTimeout(() => { if (now()) void ask(); }, 120);
  };

  /** The agents what's typed finds, at each letter, with nothing asked of a host. */
  let allOf = "";
  const drawAgents = () => {
    const typed = input.value, l = scope.value === "all" ? o.agents?.(typed) ?? [] : [], n = allOf === typed || l.length <= AGENTS + 1 ? l.length : AGENTS;
    agents.hidden = !l.length;
    // (one that stays as it is stays in the page too: it may be pressed just now, or have the focus)
    const had = new Map([...agents.children].map((b) => [(b as HTMLElement).dataset.is, b as HTMLElement]));
    const its = l.slice(0, n).map((a) => {
      const is = JSON.stringify([a.id, a.name, a.note]), was = had.get(is);
      if (was) return was;
      const b = el("button", { type: "button", cls: "sb-cs-hit" }, el("b", { textContent: a.name }), el("span", { cls: "sb-cs-meta", textContent: a.note }));
      b.dataset.agent = a.id; b.dataset.is = is; b.title = `${a.name}\n${a.note}`;
      b.onclick = async () => { if (await o.openAgent?.(a.id)) { input.value = ""; api.close(); } };
      return b;
    });
    if (n < l.length) {
      const is = `${l.length - n} more`, more = had.get(is) ?? el("button", { type: "button", cls: "sb-cs-hit sb-cs-all", textContent: is, onclick: () => { allOf = input.value; drawAgents(); (agents.children[AGENTS] as HTMLElement | undefined)?.focus(); } });
      more.dataset.is = is; its.push(more);
    }
    for (const b of had.values()) if (!its.includes(b)) b.remove();
    its.forEach((b, at) => { if (agents.children[at] !== b) agents.insertBefore(b, agents.children[at] ?? null); });
  };
  const run = () => {
    drawAgents();
    query = input.value;
    asked++;
    sources = []; groups = new Map();
    results.replaceChildren(); status.replaceChildren();
    if (!query.trim()) { listed(true); return; }
    listed(false);
    scopes();
    // (every place at once: this browser's chats, and what it keeps of each host's; the first drawing is all of them, the
    //  chat with the newest result first)
    const at = scope.value, q = query, how = { ...opts }, first: { src: Source; r: Found }[] = [];
    if (at === "all" || at === "browser") first.push({ src: newSource("browser", "This browser"), r: searchLocal(o.local(), q, how) });
    const hosts = places().filter((p) => at === "all" || at === p.id).map((p) => ({ p, src: newSource(p.id, p.name) }));
    for (const { p, src } of hosts) first.push({ src, r: p.here(q, how) });
    join(first);
    status.replaceChildren(...sources.map((s) => s.line));
    for (const s of sources) say(s, count(s));
    // (then each host's own search, all asked at once, none waiting for another)
    for (const { p, src } of hosts) askHost(p, src);
  };

  let typing: ReturnType<typeof setTimeout> | undefined;
  // (the words as they were, changed and back: what was found stays, a result being pressed too)
  // (none left: the results go at once, as the list is there again)
  input.oninput = () => { drawAgents(); const none = !input.value.trim(); listed(none); clearTimeout(typing); if (none) now(); else typing = setTimeout(now, 150); };
  input.onkeydown = (e) => {
    // (never the Enter or the arrows of an input method choosing a word)
    if (e.isComposing) return;
    // (the nearest agent; none: the words are searched for)
    if (e.key === "Enter") { e.preventDefault(); clearTimeout(typing); const first = agents.querySelector<HTMLElement>("[data-agent]"); if (first && !agents.hidden) first.click(); else run(); }
  };
  /** What was typed searched for at once, unless it has been. */
  const now = () => { clearTimeout(typing); if (input.value !== query) run(); };
  // (Down and Up go through the results, from the words and back to them; Enter opens the one they're on)
  box.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    // (from any of its buttons too, as ✕'s title says)
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); api.close(); return; }
    const down = e.key === "ArrowDown", from = e.target as HTMLElement;
    if ((!down && e.key !== "ArrowUp") || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !(from === input || results.contains(from) || agents.contains(from))) return;
    e.preventDefault();
    if (from === input) now();
    const hits = [...(agents.hidden ? [] : agents.querySelectorAll<HTMLElement>(".sb-cs-hit")), ...results.querySelectorAll<HTMLElement>(".sb-cs-hit")];
    const at = from === input ? -1 : hits.findIndex((h) => h === from || !!(h.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_PRECEDING));
    // (from a chat's "3 more", in its heading: `at` is the result just below it)
    const to = from === input || hits[at] === from ? at + (down ? 1 : -1) : down ? at : at - 1;
    if (from === input && !down) return;
    if (to < 0) input.focus(); else hits[Math.min(to, hits.length - 1)]?.focus();
  });
  scope.onchange = () => run();
  const toggle = (b: HTMLButtonElement, k: "matchCase" | "wholeWord") => { opts[k] = !opts[k]; b.setAttribute("aria-pressed", String(opts[k])); run(); };
  caseB.onclick = () => toggle(caseB, "matchCase");
  wordB.onclick = () => toggle(wordB, "wholeWord");
  closeB.onclick = () => api.close();
  btn.onclick = () => (box.hidden ? api.open() : api.close());
  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || !(e.ctrlKey || e.metaKey) || !e.shiftKey || e.key.toLowerCase() !== "f") return;
    e.preventDefault();
    api.open();
  });
  // ("/" too, where nobody is typing)
  document.addEventListener("keydown", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (e.key !== "/" || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || !box.hidden || t?.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), iframe, .xterm, [role=application]") || [...document.querySelectorAll("dialog[open], [role=dialog], [role=alertdialog]")].some((x) => x.checkVisibility())) return;
    e.preventDefault();
    api.open();
  });

  const api: ChatsSearch = {
    open(sc, q) {
      o.show?.();
      box.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      scopes();
      // (what's kept of the hosts' chats, read while the person begins to type)
      for (const p of places()) void p.ready();
      if (sc && [...scope.options].some((x) => x.value === sc)) scope.value = sc;
      if (q !== undefined) input.value = q;
      input.focus();
      input.select();
      // (with no words too: nothing of an earlier search is left)
      run();
    },
    close() {
      // (the keyboard was in what goes: on the button that opens it again)
      const had = box.contains(document.activeElement);
      box.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      clearTimeout(typing);
      asked++;
      listed(true);
      if (had) { btn.focus(); untilLetGo(); }
      o.closed?.();
    },
    placesChanged() {
      if (!box.hidden) drawAgents();
      const now = new Set(["browser", ...places().map((p) => p.id)]);
      for (const [k, g] of groups) if (!now.has(g.src.id)) { g.box.remove(); groups.delete(k); }
      for (const s of sources) if (!now.has(s.id)) s.line.remove();
      sources = sources.filter((s) => now.has(s.id));
      const was = scope.value;
      scopes();
      // (only that one was searched, and it's gone)
      if (scope.value !== was && !box.hidden) { run(); return; }
      if (box.hidden || !query.trim()) return;
      for (const p of places()) {
        const its = sources.find((s) => s.id === p.id);
        if (its) {
          joinNamed(p, its);
          if (its.away && !p.away()) askHost(p, its);
          else { its.away = p.away(); its.tell?.(); }
          continue;
        }
        if (scope.value !== "all" && scope.value !== p.id) continue;
        const src = newSource(p.id, p.name);
        status.append(src.line);
        join([{ src, r: p.here(query, opts) }]);
        askHost(p, src);
      }
    },
    state: () => ({
      open: !box.hidden, scope: scope.value, query,
      sources: sources.map((s) => ({ id: s.id, name: s.name, status: s.status, hits: s.hits.length })),
      groups: [...results.querySelectorAll<HTMLElement>(".sb-cs-group")].map((g) => ({ chat: g.dataset.chat!, source: g.dataset.source!, hits: g.querySelectorAll(".sb-cs-hit").length, later: groups.get(`${g.dataset.source}\n${g.dataset.chat}`)?.later.length ?? 0 })),
    }),
  };
  return api;
}
