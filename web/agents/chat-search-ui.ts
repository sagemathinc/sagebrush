// Search over agent chats, on the Agents page (William, Dec 19: "search one agent chat thread (most important); search
// all agent chat threads on a host; search all agent chat threads"):
//   - Find in this chat (mountFindBar): Ctrl/Cmd+F while the chat has focus, or the header's search icon. The search is
//     the thread's stored entries (agent-chat/search.ts), never the DOM, so a chat of thousands of turns stays fast;
//     only the hits near the one shown are looked up in the DOM, highlighted (the CSS Custom Highlight API: no node is
//     changed), and scrolled to, a closed tool row opened for it.
//   - Search chats (mountChatsSearch): a box at the top of the Agents section (Ctrl/Cmd+Shift+F, or the heading's search
//     icon). It searches this browser's chats, and those of each place it's given (`places`: the person's hosts,
//     page/search-hosts.ts), whose results join the list as they come. A result opens its chat at its place.
// Snippets are plain text (textContent), never Markdown or HTML.
import type { Thread } from "../workspace/agent-chat/events";
import { fieldsOf, matcher, searchThread, snippet, type Field, type FieldRef, type Hit, type SearchOptions } from "../workspace/agent-chat/search";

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
  ::highlight(sb-find) { background: #fde68a; color: inherit; }
  ::highlight(sb-find-cur) { background: #f59e0b; color: #000; }
  .sb-find-flash { outline: 2px solid #f59e0b; outline-offset: 2px; border-radius: 4px; }
  .sb-find { display: flex; align-items: center; gap: 6px; padding: 5px 16px; border-bottom: 1px solid var(--line); background: var(--card, #fff); flex: none; flex-wrap: wrap; }
  .sb-find[hidden] { display: none; }
  .sb-find input { flex: 1 1 160px; min-width: 120px; max-width: 360px; font: inherit; font-size: 14px; padding: 4px 8px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg, #fff); }
  .sb-find input:focus { outline: 2px solid var(--accent2); outline-offset: -1px; }
  .sb-find .sb-find-count { font-size: 12.5px; color: var(--muted); min-width: 64px; font-variant-numeric: tabular-nums; }
  .sb-find button { font: inherit; font-size: 13px; border: 1px solid var(--line); background: var(--card); border-radius: 7px; padding: 2px 8px; cursor: pointer; min-width: 28px; }
  .sb-find button[aria-pressed="true"] { background: var(--accent2); color: #fff; border-color: var(--accent2); }
  .sb-find button:disabled { opacity: .5; cursor: default; }
  .top button.sb-find-btn { border: 0; background: none; padding: 4px 6px; color: var(--muted); display: inline-flex; align-items: center; }
  .top button.sb-find-btn:hover { background: rgba(0,0,0,.06); color: var(--ink); }
  .sb-cs-btn { border: 0; background: transparent; color: var(--muted); padding: 3px 6px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; }
  .sb-cs-btn:hover, .sb-cs-btn[aria-expanded="true"] { background: rgba(0,0,0,.06); color: var(--ink); }
  .sb-cs { display: flex; flex-direction: column; gap: 6px; margin-bottom: 6px; min-height: 0; flex: 1 1 auto; }
  #threads[hidden] { display: none !important; }
  .sb-cs[hidden] { display: none; }
  .sb-cs-row { display: flex; gap: 4px; align-items: center; }
  .sb-cs-row input[type=search] { flex: 1; min-width: 0; font: inherit; font-size: 14px; padding: 5px 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); }
  .sb-cs-row select { font: inherit; font-size: 12.5px; max-width: 100%; flex: 1; min-width: 0; border: 1px solid var(--line); border-radius: 7px; background: var(--card); padding: 2px 4px; }
  .sb-cs-row button { font: inherit; font-size: 12.5px; border: 1px solid var(--line); background: var(--card); border-radius: 7px; padding: 2px 7px; cursor: pointer; }
  .sb-cs-row button[aria-pressed="true"] { background: var(--accent2); color: #fff; border-color: var(--accent2); }
  .sb-cs-status { font-size: 12px; color: var(--muted); display: flex; flex-direction: column; gap: 1px; }
  .sb-cs-results { display: flex; flex-direction: column; gap: 8px; overflow: auto; flex: 1 1 auto; min-height: 0; }
  .sb-cs-group { flex: none; border: 1px solid var(--line); border-radius: 9px; background: var(--card); overflow: hidden; }
  .sb-cs-ghead { font-size: 13px; font-weight: 600; padding: 5px 8px; background: rgba(0,0,0,.03); border-bottom: 1px solid var(--line); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sb-cs-ghead small { font-weight: 400; color: var(--muted); }
  .sb-cs-hit { all: unset; display: block; box-sizing: border-box; width: 100%; padding: 5px 8px; font-size: 12.5px; line-height: 1.4; cursor: pointer; overflow-wrap: anywhere; border-top: 1px solid var(--line); }
  .sb-cs-hit:first-of-type { border-top: 0; }
  .sb-cs-hit:hover, .sb-cs-hit:focus-visible { background: rgba(74,107,73,.08); }
  .sb-cs-hit mark { background: #fde68a; color: inherit; border-radius: 2px; }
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

/** Where to go once the chat is drawn: a hit of a message, part and field (a result of Search chats). */
export type FindTarget = FieldRef;

export interface FindBarOptions {
  /** the chat's header: the bar goes right after it */
  header: HTMLElement;
  /** where the header's search icon goes (the header's slot for the chat's own tools) */
  actions?: HTMLElement | null;
  /** the chat's scrolling log */
  log: HTMLElement;
  /** the chat shown (null: none, as with a task's view) */
  thread(): Thread | null;
  /** the node the page drew for an entry (a person's message by its id, a turn by its turn_id), if it drew one */
  node(entry: string): HTMLElement | null;
  /** an entry the page hasn't drawn (the Turns view shows one turn at a time): drawn now, if it can be (true) */
  reveal?(entry: string): boolean;
  /** whether Ctrl/Cmd+F is the chat's now (the chat is shown, and has focus) */
  active(e: KeyboardEvent): boolean;
  /** focus back to the chat as the bar closes */
  focusBack?(): void;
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
 *  it is the whole chip. */
function textOf(root: HTMLElement) {
  const nodes: (Text | HTMLElement)[] = [], starts: number[] = [];
  let text = "";
  const skip = (n: Node) => { const a = n.parentElement?.closest("button, .tag, .meta"); return !!a && a !== root && root.contains(a); };
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (skip(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  for (let n: Node | null; (n = w.nextNode()); ) {
    const chip = n.parentElement?.closest<HTMLElement>(".sb-chip");
    if (chip && chip === nodes.at(-1)) continue;
    nodes.push(chip ?? (n as Text)); starts.push(text.length);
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
  let target: (FindTarget & { until: number }) | null = null;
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
    const rs = rangesIn(e, h.nth + 1);
    return rs.length ? rs[Math.min(h.nth, rs.length - 1)] : null;
  };

  const label = () => {
    count.textContent = !query ? "" : !hits.length ? "No results" : `${hits[idx].ord + 1} of ${total}${capped ? "+" : ""}`;
    prevB.disabled = nextB.disabled = hits.length < 2;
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
          if (sum && holder && sum.contains(holder)) continue;
          keep.add(p);
          if (!p.open) { p.open = true; opened.add(p); }
        }
      }
      for (const d of opened) if (!keep.has(d)) { d.open = false; opened.delete(d); }
      if (scroll) {
        if (cur) scrollToRange(cur, o.log);
        else { const e = fieldEl(h); if (e) scrollToRange(e, o.log); }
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
    const topOf = (h: Hit) => o.node(h.turn ?? h.entry)?.getBoundingClientRect().bottom ?? Infinity;
    let lo = 0, hi = hits.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (topOf(hits[mid]) >= top) hi = mid; else lo = mid + 1; }
    return lo < hits.length ? lo : hits.length - 1;
  };
  const same = (a: Hit, b: Hit) => a.entry === b.entry && a.part === b.part && a.field === b.field && a.key === b.key && a.nth === b.nth;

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
    let scroll = go;
    if (target && hits.length) {
      // (its own field; else, the chat changed since, the same message or tool row; else its entry)
      const g = target, on = (h: Hit) => h.entry === g.entry || h.turn === g.entry;
      const field = (h: Hit) => on(h) && (!g.field || h.field === g.field) && (g.key === undefined || h.key === g.key);
      let k = hits.findIndex((h) => field(h) && (g.part === undefined || h.part === g.part));
      if (k < 0) k = hits.findIndex(field);
      if (k < 0) k = hits.findIndex(on);
      if (k >= 0) { idx = k; target = null; paint(true, true); return; }
    }
    if (target && Date.now() > target.until) target = null;
    if (!hits.length) { idx = -1; owed = 0; }
    else if (how === "keep" && was) {
      const k = hits.findIndex((h) => same(h, was));
      idx = k >= 0 ? k : Math.min(idx, hits.length - 1);
      // (the hit still to be gone to isn't there any more: not to another in its place)
      if (k < 0 && owed) { owed = 0; go = scroll = false; }
    }
    else { idx = firstInView(); scroll = true; }
    paint(scroll, go);
  };
  const step = (d: number) => {
    if (!hits.length) return;
    idx = (idx + d + hits.length) % hits.length;
    paint(true, true);
  };

  let typing: ReturnType<typeof setTimeout> | undefined;
  input.oninput = () => { owed = 0; clearTimeout(typing); typing = setTimeout(() => { query = input.value; run("new", true); }, 60); };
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
  const toggle = (b: HTMLButtonElement, k: "matchCase" | "wholeWord") => { opts[k] = !opts[k]; b.setAttribute("aria-pressed", String(opts[k])); run("new", true); input.focus(); };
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

  let soon: ReturnType<typeof setTimeout> | undefined;
  const api: FindBar = {
    open(q, oo) {
      bar.hidden = false;
      if (oo?.matchCase !== undefined) { opts.matchCase = oo.matchCase; caseB.setAttribute("aria-pressed", String(opts.matchCase)); }
      if (oo?.wholeWord !== undefined) { opts.wholeWord = oo.wholeWord; wordB.setAttribute("aria-pressed", String(opts.wholeWord)); }
      if (oo?.target) target = { ...oo.target, until: Date.now() + 15_000 };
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
        if (o.thread()?.id !== threadId) { owed = 0; run("new"); return; }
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

/** A result: a field of a chat with a match (its first match's snippet, how many: `more`, at least that many; `by`: whose
 *  text it is, where that's neither the person nor the agent). */
export type ChatHit = { chat: string; title: string; t: number; entry: string; kind: "user" | "turn"; part: number; field: Field; key?: string; snippet: { text: string; start: number; end: number }; n: number; more?: true; by?: string };
/** `source`: where it was found ("browser", or a place's id), `hit`: as it was given. */
export type OpenHit = { source: string; hit: ChatHit; chat: string; entry: string; part: number; field: Field; key?: string; query: string; matchCase: boolean; wholeWord: boolean };

/** What a place found. `status`: that in words, after its name; `missed`: it wasn't searched, and `status` says why. */
export type Found = { hits: ChatHit[]; status: string; missed?: true };
/** Another place with chats, searched beside this browser's. `scope`: its words in the menu of where to search (without:
 *  not in it); `search`: tells what it found, as often as that changes. */
export interface SearchPlace { id: string; name: string; scope?: string; search(query: string, o: SearchOptions, tell: (f: Found) => void): void }

export interface ChatsSearchOptions {
  /** the Agents heading's row: the search button goes there */
  head: HTMLElement;
  /** the Agents section's body: the search box goes at its top */
  body: HTMLElement;
  /** the chat list, hidden while results show */
  list: HTMLElement;
  /** this browser's chats */
  local(): Thread[];
  /** the other places there are now */
  places?(): SearchPlace[];
  /** the box's place on the page shown, if it's hidden (the section folded, the sidebar away): asked before it opens */
  show?(): void;
  open(h: OpenHit): void;
}

const PER_CHAT = 50, PER_FIELD = 1000;
/** This browser's own chats searched: a result per field with a match (its first match's snippet, how many). `cut`: the
 *  chats with more results than their PER_CHAT here; `more`: there are results past these (a chat's, or past `max`). */
export function searchLocal(threads: Thread[], query: string, o: SearchOptions = {}, max = 300): { hits: ChatHit[]; cut: Set<string>; more: boolean } {
  const m = matcher(query, o), hits: ChatHit[] = [], cut = new Set<string>();
  if (!m) return { hits, cut, more: false };
  for (const t of threads) {
    let inChat = 0;
    for (const f of fieldsOf(t)) {
      let first: [number, number] | null = null, n = 0;
      m(f.text, (a, b) => { if (!first) first = [a, b]; return ++n <= PER_FIELD; });
      if (!first) continue;
      if (hits.length >= max) return { hits, cut, more: true };
      if (inChat >= PER_CHAT) { cut.add(t.id); break; }
      inChat++;
      hits.push({ chat: t.id, title: t.title, t: f.time, entry: f.entry, kind: f.kind, part: f.part, field: f.field, key: f.key, snippet: snippet(f.text, first[0], first[1]), n: Math.min(n, PER_FIELD), ...(n > PER_FIELD ? { more: true as const } : {}) });
    }
  }
  return { hits, cut, more: cut.size > 0 };
}

/** Where a search looked (this browser, another place) and what it found there. */
type Source = Found & { id: string; name: string; cut: Set<string> };

export interface ChatsSearch {
  /** scope: "all", "browser" or a place's id */
  open(scope?: string, query?: string): void;
  close(): void;
  /** the places may be others now: searched again, and nothing kept of one that's gone */
  changed(): void;
  state(): { open: boolean; scope: string; query: string; sources: { id: string; name: string; status: string; hits: number }[]; groups: { chat: string; source: string; hits: number }[] };
}

const ago = (t: number) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString(); };
const FIELD_WORD: Record<Field, string> = { text: "", summary: "tool", body: "tool output" };

export function mountChatsSearch(o: ChatsSearchOptions): ChatsSearch {
  style();
  const btn = iconButton("sb-cs-btn", "Search chats (Ctrl+Shift+F)", "Search chats");
  btn.setAttribute("aria-expanded", "false");
  o.head.insertBefore(btn, o.head.children[1] ?? null);
  const input = el("input", { type: "search", placeholder: "Search chats", spellcheck: false, autocomplete: "off" });
  input.setAttribute("aria-label", "Search chats");
  const scope = el("select");
  scope.setAttribute("aria-label", "Where to search");
  const scopes = (places: SearchPlace[] = []) => {
    const was = scope.value;
    scope.replaceChildren(...[["all", "All chats"], ["browser", "In this browser"], ...places.flatMap((p) => (p.scope ? [[p.id, p.scope]] : []))].map(([value, textContent]) => el("option", { value, textContent })));
    scope.value = [...scope.options].some((x) => x.value === was) ? was : "all";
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
  const results = el("div", { cls: "sb-cs-results" });
  const box = el("div", { cls: "sb-cs", hidden: true }, el("div", { cls: "sb-cs-row" }, input, closeB), el("div", { cls: "sb-cs-row" }, scope, caseB, wordB), status, results);
  box.setAttribute("role", "search");
  o.body.prepend(box);

  const opts = { matchCase: false, wholeWord: false };
  let query = "", sources: Source[] = [];
  // (the searches so far: what a place says of one before the last is dropped)
  let runs = 0;

  const draw = () => {
    status.replaceChildren(...sources.map((s) => el("div", { textContent: `${s.name}${s.missed ? "" : ":"} ${s.status}` })));
    // (the keyboard on a result as others come: it stays on it)
    const on = results.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;
    // (each chat's results together, the chat with the newest first)
    const groups = new Map<string, { src: Source; chat: string; title: string; hits: ChatHit[]; t: number }>();
    for (const s of sources) for (const h of s.hits) {
      const k = `${s.id}\n${h.chat}`;
      const g = groups.get(k) ?? { src: s, chat: h.chat, title: h.title, hits: [], t: 0 };
      g.hits.push(h); g.t = Math.max(g.t, h.t);
      groups.set(k, g);
    }
    const sorted = [...groups.values()].sort((a, b) => b.t - a.t);
    results.replaceChildren(...sorted.map((g) => {
      const head = el("div", { cls: "sb-cs-ghead", title: g.title }, g.title || "Chat");
      if (g.src.id !== "browser") { head.prepend(el("small", { textContent: `${g.src.name} · ` })); head.title = `${g.src.name} · ${head.title}`; }
      if (g.src.cut.has(g.chat)) head.append(el("small", { textContent: ` · the first ${g.hits.length}` }));
      const box = el("div", { cls: "sb-cs-group" }, head);
      box.dataset.chat = g.chat;
      box.dataset.source = g.src.id;
      for (const h of g.hits) {
        const s = h.snippet;
        const b = el("button", { type: "button", cls: "sb-cs-hit" },
          s.text.slice(0, s.start), el("mark", { textContent: s.text.slice(s.start, s.end) }), s.text.slice(s.end),
          el("span", { cls: "sb-cs-meta", textContent: [h.by ?? (h.kind === "user" ? "message" : FIELD_WORD[h.field] || "agent"), h.n > 1 ? `${h.n}${h.more ? "+" : ""} matches` : "", ago(h.t)].filter(Boolean).join(" · ") }));
        b.dataset.entry = h.entry;
        b.dataset.key = JSON.stringify([g.src.id, h.chat, h.entry, h.part, h.field]);
        b.onclick = () => o.open({ source: g.src.id, hit: h, chat: h.chat, entry: h.entry, part: h.part, field: h.field, key: h.key, query, ...opts });
        box.append(b);
      }
      return box;
    }));
    if (on) [...results.querySelectorAll<HTMLElement>(".sb-cs-hit")].find((b) => b.dataset.key === on)?.focus({ preventScroll: true });
  };

  const run = () => {
    query = input.value;
    sources = [];
    const mine = ++runs, places = o.places?.() ?? [];
    scopes(places);
    if (!query.trim()) { results.replaceChildren(); status.replaceChildren(); o.list.hidden = false; return; }
    o.list.hidden = true;
    if (scope.value === "all" || scope.value === "browser") {
      const { hits, cut, more } = searchLocal(o.local(), query, opts);
      sources.push({ id: "browser", name: "This browser", hits, cut, status: `${hits.length}${more ? "+" : ""} result${hits.length === 1 ? "" : "s"}` });
    }
    const asked = places.filter((p) => scope.value === "all" || scope.value === p.id).map((p) => {
      const s: Source = { id: p.id, name: p.name, hits: [], cut: new Set(), status: "searching…" };
      sources.push(s);
      return () => p.search(query, { ...opts }, (f) => { if (mine === runs) { Object.assign(s, { missed: undefined }, f); draw(); } });
    });
    draw();
    for (const f of asked) f();
  };

  let typing: ReturnType<typeof setTimeout> | undefined;
  input.oninput = () => { clearTimeout(typing); typing = setTimeout(run, 300); };
  input.onkeydown = (e) => {
    if (e.key === "Enter") { e.preventDefault(); clearTimeout(typing); run(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); api.close(); }
  };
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

  const api: ChatsSearch = {
    open(sc, q) {
      o.show?.();
      box.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      scopes(o.places?.());
      if (sc && [...scope.options].some((x) => x.value === sc)) scope.value = sc;
      if (q !== undefined) input.value = q;
      input.focus();
      input.select();
      if (input.value.trim()) run();
    },
    close() {
      box.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      clearTimeout(typing);
      o.list.hidden = false;
    },
    changed() {
      if (!box.hidden) { run(); return; }
      runs++;
      sources = [];
      results.replaceChildren(); status.replaceChildren();
    },
    state: () => ({
      open: !box.hidden, scope: scope.value, query,
      sources: sources.map((s) => ({ id: s.id, name: s.name, status: s.status, hits: s.hits.length })),
      groups: [...results.querySelectorAll<HTMLElement>(".sb-cs-group")].map((g) => ({ chat: g.dataset.chat!, source: g.dataset.source!, hits: g.querySelectorAll(".sb-cs-hit").length })),
    }),
  };
  return api;
}
