// The chat's Turns view (the reader: William, Dec 19, "a per turn view of agent threads. That's what I use 99% of the
// time in cocalc. It ensures I don't miss messages and keeps things more manageable"): its model, apart from any page
// that draws it. Pure: nothing here touches storage or the DOM.
//
// Provenance: ported in spirit from CoCalc's reader (cocalc-ai src/packages/frontend/chat/reader-model.ts and
// reader-turn-meta.ts, Copyright © 2026 Sagemath, Inc., MS-RSL, William Stein's own code, reused with his permission),
// rewritten for this page's thread (events.ts: the person's messages and the agent's turns as entries in order).
//
// An ITEM is one agent turn: the message that started it, what came into it while it ran (the person's steers) and its
// reply. A message no turn answers (a note, one still waiting) is an item of its own. A turn goes with the message it
// says it answers (turn.answers: Send now goes out before what was queued earlier, so their order in the chat isn't the
// order they ran in); one that doesn't say (a chat kept from before) takes the oldest message still waiting for one; a
// turn with none waiting is an item alone (the agent on its own).
//
// Each item has a STAMP, which changes whenever something new comes into it (a message, its turn, the turn's end): read
// is pinned to it, so it needs no clock, and two tabs (each applying the agent's events at its own moment) agree on it.
// An item is READ when its last activity is at or before the chat's watermark (a time: every item up to it was read),
// or it was opened at its current stamp, and it isn't marked unread again. STARS stay whatever comes later. (No
// archive: William, Dec 20, "I basically use read/unread as my signal for what I need to read, and also star things I
// need to come back to".)
//
// Its SUBJECT and PRIORITY are the agent's (a turn's `meta`, set by its turn_meta events where an agent has that tool;
// CoCalc's `cocalc agent turn`): without a subject, the reply's first line; without a priority, normal for a turn the
// person started, low for one the agent began on its own. An item that waits for the person (a permission prompt still
// open) is always high.
//
// The prototype's host items (a sensor's wake, a scheduled prompt, a proposal, another agent's message, a fresh run, a
// memory request, a sign-in) come with the host lanes, as their fields come into events.ts.
import { messageKey } from "./preface";
import { TURN_PRIORITIES, TURN_SUBJECT_MAX, type Thread, type Turn, type TurnMeta, type TurnPriority, type UserEntry } from "./events";

export type Entry = UserEntry | Turn;
export const entryKey = (e: Entry) => (e.kind === "turn" ? "t:" + e.turn_id : "u:" + messageKey(e.id));

/** The reader state kept on the chat's stored thread (`thread.reader`), merged across tabs by mergeReader. */
export interface ReaderState {
  /** the view chosen for this chat: "turns" or "log" (the continuous chat); absent, the default (viewOf) */
  v?: "turns" | "log";
  /** the watermark (ms, this browser's clock): every item whose last activity is at or before it is read */
  w?: number;
  /** opened: item id -> its stamp when last opened (the newest kept) */
  o?: Record<string, string>;
  /** marked unread again, oldest first */
  u?: string[];
  /** starred, oldest first */
  s?: string[];
}

export const READER_LIMITS = { opened: 1000, unread: 1000, starred: 1000 };
/** The watermark stays this far behind the oldest unread item: an item a little older, as another tab's clock saw it,
 *  is never read by the watermark alone (those are read by their stamp). */
export const WATERMARK_SLACK = 10_000;

/** What an agent said of its turn (its turn_meta tool; the types are events.ts's): a subject, one line of plain text; a
 *  priority, high (it needs the person), normal or low (for the record). Read from a turn's `meta` where an agent set
 *  one, checked here: a thread kept from before may hold anything. */
function metaOf(t: Turn): TurnMeta | undefined {
  const m = (t as Turn & { meta?: unknown }).meta as { subject?: unknown; priority?: unknown } | undefined;
  if (!m || typeof m !== "object") return undefined;
  const out: TurnMeta = {};
  if (typeof m.subject === "string" && m.subject.trim()) out.subject = Array.from(m.subject.replace(/\s+/g, " ").trim()).slice(0, TURN_SUBJECT_MAX).join("");
  if (typeof m.priority === "string" && (TURN_PRIORITIES as readonly string[]).includes(m.priority)) out.priority = m.priority as TurnPriority;
  return out;
}

export type Origin = "you" | "other" | "note" | "agent";

export interface ReaderItem {
  /** its first entry's key ("u:<message id>" or "t:<turn id>"): stable as the item grows */
  id: string;
  entries: Entry[];
  /** the message that started it (none: a turn the agent began on its own) */
  start?: UserEntry;
  turns: Turn[];
  /** its place in the list */
  index: number;
  /** its newest activity (ms): a message's time, its turn's start or end */
  last: number;
  /** when it began (ms) */
  time: number;
  /** changes whenever something new comes into it */
  stamp: string;
}

const isSteer = (u: UserEntry) => u.mode === "steer" && u.receipt !== "queued";
/** A message that never starts a turn: a note (a marker too). */
const noTurn = (u: UserEntry) => u.mode === "note";

/** The chat's items, in the order they began. */
export function readerItems(thread: Pick<Thread, "entries">): ReaderItem[] {
  const items: ReaderItem[] = [];
  const of = new Map<string, ReaderItem>(); // a turn's item, by turn id
  const steerTurn = new Map<string, string>(); // a steer drawn inside a turn: its turn id
  for (const e of thread.entries) if (e.kind === "turn") for (const p of e.parts) if (p.kind === "steer") steerTurn.set(p.id, e.turn_id);
  // (the messages a turn says it answers: no other turn takes them. A turn that says none (""), or one that isn't in
  //  this chat, is by itself; only one kept from before turns said it goes with the oldest message waiting)
  const users = new Set<string>(), answered = new Set<string>();
  for (const e of thread.entries) if (e.kind === "user") users.add(messageKey(e.id));
  for (const e of thread.entries) if (e.kind === "turn" && e.answers && users.has(messageKey(e.answers))) answered.add(messageKey(e.answers));
  // (a failed turn that was tried again answers what the turn after it does, if it doesn't say itself)
  const says = new Map<Turn, string | undefined>();
  let next: string | undefined;
  for (const e of [...thread.entries].reverse()) if (e.kind === "turn") {
    if (e.answers === undefined && e.retried && next && users.has(messageKey(next))) says.set(e, next);
    else says.set(e, (next = e.answers));
  }
  const byMessage = new Map<string, ReaderItem>();
  // (the messages whose host says which turn they ran in: all of one turn's together, by its id)
  const ran = new Map<string, ReaderItem>();
  // (the messages waiting for a turn, oldest first)
  const waiting: ReaderItem[] = [];
  /** The oldest message waiting: one that went out before one still queued here. */
  const takeWaiting = (): ReaderItem | undefined => {
    const k = waiting.findIndex((it) => it.start!.mode !== "queued");
    return waiting.splice(Math.max(0, k), 1)[0];
  };
  let lastTurn: ReaderItem | null = null;
  const add = (e: Entry): ReaderItem => {
    const it: ReaderItem = { id: entryKey(e), entries: [e], turns: [], index: items.length, last: 0, time: 0, stamp: "" };
    items.push(it);
    return it;
  };
  for (const e of thread.entries) {
    if (e.kind === "turn") {
      const answers = says.get(e), it = ran.get(e.turn_id) ?? (answers === undefined ? takeWaiting() : byMessage.get(messageKey(answers))) ?? add(e);
      if (it.entries[0] !== e) it.entries.push(e);
      it.turns.push(e);
      of.set(e.turn_id, it);
      lastTurn = it;
      continue;
    }
    // (a line across the chat (context cleared, agent switched): with what's before it)
    // (never counted as news: the person's own act)
    if (e.marker) { const prev = items.at(-1); if (prev) prev.entries.push(e); else add(e); continue; }
    if (isSteer(e)) {
      // (a steer: with the turn it went into, or the turn running as it came)
      const into = steerTurn.has(e.id) ? of.get(steerTurn.get(e.id)!) : lastTurn && !lastTurn.turns.at(-1)!.outcome ? lastTurn : e.receipt === "rejected" || e.settled ? lastTurn : null;
      if (into) { into.entries.push(e); continue; }
    }
    // (with the turns it was tried in before)
    const runs = e.ran ? [e.ran, ...(e.tried ?? [])] : [], its = runs.map((x) => ran.get(x) ?? of.get(x)).find((x) => x);
    if (its) for (const x of runs) if (!ran.has(x)) ran.set(x, its);
    if (its) { its.entries.push(e); byMessage.set(messageKey(e.id), its); continue; }
    const it = add(e);
    it.start = e;
    byMessage.set(messageKey(e.id), it);
    if (e.ran) for (const x of runs) ran.set(x, it);
    // (one marked not sent waits for the person, not for a turn; one the agent refused, for nothing)
    else if (!noTurn(e) && !e.unsent && e.receipt !== "rejected" && !answered.has(messageKey(e.id))) waiting.push(it);
  }
  for (const it of items) {
    let last = 0, time = Infinity, n = 0, lastKey = it.id;
    for (const e of it.entries) {
      if (e.kind === "user" && e.marker) continue;
      n++;
      lastKey = entryKey(e);
      const t = e.kind === "turn" ? Math.max(e.started || 0, e.finished || 0) : e.time || 0;
      if (t > last) last = t;
      const s = e.kind === "turn" ? e.started || 0 : e.time || 0;
      if (s && s < time) time = s;
    }
    it.last = last;
    it.time = Number.isFinite(time) ? time : last;
    const lt = it.turns.at(-1);
    it.stamp = `${n}.${it.turns.length}.${lt ? (lt.outcome ? "d" : "r") : "m"}.${lastKey}`;
    if (!it.start) {
      const u = it.entries.find((x): x is UserEntry => x.kind === "user" && !x.marker && !isSteer(x));
      if (u) it.start = u;
    }
  }
  return items;
}

// ---- what an item is

export function origin(it: ReaderItem): Origin {
  const s = it.start;
  if (!s) return "agent";
  return s.theirs ? "other" : s.mode === "note" ? "note" : "you";
}
export const ORIGIN_WORDS: Record<Origin, string> = { you: "You", other: "Someone else", note: "Note", agent: "The agent" };
/** Who started it, in a word or two. */
export const originLabel = (it: ReaderItem): string => ORIGIN_WORDS[origin(it)];

/** The first line of some Markdown worth reading, without the markup (code fences skipped). */
export function firstLine(text: string): string {
  let fenced = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("```") || line.startsWith("~~~")) { fenced = !fenced; continue; }
    if (fenced || !line) continue;
    const t = plain(line);
    if (t) return t;
  }
  return "";
}
function plain(line: string): string {
  return line
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^(#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(^|[^\w*])([*_])(?=\S)(.+?)(?<=\S)\2(?![\w*])/g, "$1$3")
    .replace(/\s+/g, " ")
    .trim();
}
/** The first sentence of some Markdown, one line, at most `max` characters. */
export function firstSentence(text: string, max = 200): string {
  const line = firstLine(text);
  const m = /^(.+?[.!?])(\s|$)/.exec(line);
  const s = m && m[1].length >= 6 && !/\b(e\.g|i\.e|etc|vs)\.$/i.test(m[1]) ? m[1] : line;
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

/** What started the item, one line: the message's first line. */
export const startLine = (it: ReaderItem): string => (it.start ? firstLine(it.start.text) : "");

/** The reply's text: the agent's last message in the item's last turn (all its parts, a steer may split it). Never an
 *  earlier turn's: that attempt was tried again. */
export function replyText(it: ReaderItem): string {
  const parts = it.turns.at(-1)?.parts ?? [], last = parts.findLast((p) => p.kind === "message" && !!p.text.trim());
  return last?.kind === "message" ? parts.map((p) => (p.kind === "message" && p.id === last.id ? p.text : "")).join("") : "";
}
/** A one-line summary of the reply: its first sentence. */
export const replyLine = (it: ReaderItem) => firstSentence(replyText(it));

export type ItemState = "running" | "away" | "error" | "interrupted" | "done" | "waiting" | "unsent" | "rejected" | "message";
export function itemState(it: ReaderItem): ItemState {
  const t = it.turns.at(-1);
  if (!t && it.start?.unsent) return "unsent";
  if (!t && it.start?.receipt === "rejected") return "rejected";
  if (!t) return it.start && !noTurn(it.start) ? "waiting" : "message";
  if (!t.outcome) return t.away ? "away" : "running";
  if (t.outcome === "error" || t.error) return "error";
  return t.outcome === "interrupted" ? "interrupted" : "done";
}
/** How long its turns ran (ms; one running: so far, at `now`), as the chat says it: without getting their model ready. */
export function itemDuration(it: ReaderItem, now = Date.now()): number {
  let ms = 0;
  for (const t of it.turns) if (t.started) ms += Math.max(0, (t.outcome ? t.finished ?? t.started : t.away ? t.started : now) - t.started - (t.prep_ms ?? 0));
  return ms;
}
/** Its turns' tokens, all kinds. */
export function itemTokens(it: ReaderItem): number {
  let n = 0;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0);
  for (const t of it.turns) if (t.usage) n += num(t.usage.input_tokens) + num(t.usage.output_tokens) + num(t.usage.cache_read_tokens) + num(t.usage.cache_write_tokens);
  return n;
}

/** Whether the item waits for the person: a permission prompt of a turn still running, not answered yet. */
export function needsYou(it: ReaderItem): boolean {
  for (const t of it.turns) {
    if (t.outcome || t.away) continue;
    for (const p of t.parts) if (p.kind === "attention" && Object.hasOwn(t.attention, p.id) && t.attention[p.id].state === "open") return true;
  }
  return false;
}

// ---- the agent's subject and priority

/** What the agent said of the item's turns (turn_meta): each turn's in order, the last one's fields winning. Never from
 *  a person's message: only turns carry it. */
export function itemMeta(it: ReaderItem): TurnMeta {
  const m: TurnMeta = {};
  for (const t of it.turns) { const tm = metaOf(t); if (tm?.subject) m.subject = tm.subject; if (tm?.priority) m.priority = tm.priority; }
  return m;
}
/** The item's priority: high while it needs the person; else what the agent said; else normal for a turn the person
 *  started (or a note of theirs), low for one the agent began on its own. */
export function itemPriority(it: ReaderItem): TurnPriority {
  if (needsYou(it)) return "high";
  const p = itemMeta(it).priority;
  if (p) return p;
  return origin(it) === "agent" ? "low" : "normal";
}

// ---- read, unread, starred

/** Marked by any of its entries' keys: a message with a mark of its own may since have gone into this item's turn. */
const marked = (it: ReaderItem, l: string[] | undefined) => !!l?.length && it.entries.some((e) => l.includes(entryKey(e)));
/** A list of marks without the item's. */
const unmarked = (it: ReaderItem, l: string[] | undefined) => { if (!l?.length) return []; const own = new Set([it.id, ...it.entries.map(entryKey)]); return l.filter((x) => !own.has(x)); };
export const isMarkedUnread = (it: ReaderItem, st: ReaderState | undefined) => marked(it, st?.u);
export function isRead(it: ReaderItem, st: ReaderState | undefined): boolean {
  if (isMarkedUnread(it, st)) return false;
  return (st?.w !== undefined && it.last <= st.w) || st?.o?.[it.id] === it.stamp;
}
export const isStarred = (it: ReaderItem, st: ReaderState | undefined) => marked(it, st?.s);

const cap = <T>(xs: T[], n: number) => (xs.length > n ? xs.slice(xs.length - n) : xs);
function capRec(r: Record<string, string>, n: number): Record<string, string> {
  const k = Object.keys(r);
  return k.length <= n ? r : Object.fromEntries(k.slice(k.length - n).map((x) => [x, r[x]]));
}
/** `r` with `k` set, put last (so the newest is kept longest). */
function withKey(r: Record<string, string> | undefined, k: string, v: string, n: number) {
  const { [k]: _old, ...rest } = r ?? {};
  return capRec({ ...rest, [k]: v }, n);
}
function withoutKey(r: Record<string, string> | undefined, k: string) {
  if (!r || !(k in r)) return r;
  const { [k]: _old, ...rest } = r;
  return Object.keys(rest).length ? rest : undefined;
}
/** The state without empty fields (and nothing it doesn't know). */
export function compact(st: ReaderState): ReaderState {
  const out: ReaderState = {};
  if (st.v) out.v = st.v;
  if (st.w !== undefined && Number.isFinite(st.w)) out.w = st.w;
  if (st.o && Object.keys(st.o).length) out.o = st.o;
  if (st.u?.length) out.u = st.u;
  if (st.s?.length) out.s = st.s;
  return out;
}

/** Of a chat whose latest turns are here only (`items`): whether all before them is read, by the watermark, which has
 *  passed the first of these. (Those marked unread are named one by one.) */
export const readBefore = (items: ReaderItem[], st: ReaderState | undefined) => !!items.length && st?.w !== undefined && items[0].last <= st.w;
/** …and none before them is marked unread: so what's unread here is all that is. */
export function allUnreadHere(items: ReaderItem[], st: ReaderState | undefined): boolean {
  if (!readBefore(items, st)) return false;
  const here = new Set(items.flatMap((it) => [it.id, ...it.entries.map(entryKey)]));
  return (st!.u ?? []).every((x) => here.has(x));
}

/** The watermark moved as far as it safely can: just behind the oldest item not read (all of them read: the newest
 *  item's last activity). Never back; and where only the latest turns are here (`part`), not over those before them, of
 *  which nothing is known. */
export function advance(items: ReaderItem[], st: ReaderState, part = false): ReaderState {
  if (part && !readBefore(items, st)) return st;
  let oldest = Infinity, newest = 0;
  for (const it of items) {
    if (it.last > newest) newest = it.last;
    if (!isRead(it, st) && it.last < oldest) oldest = it.last;
  }
  const to = oldest === Infinity ? newest : oldest - WATERMARK_SLACK;
  return to > (st.w ?? -Infinity) && to > 0 ? { ...st, w: to } : st;
}

/** Opened: read at its current stamp (no longer marked unread), and the watermark moved over what's read. */
export function markRead(items: ReaderItem[], it: ReaderItem, st: ReaderState = {}, part = false): ReaderState {
  const next: ReaderState = { ...st, u: unmarked(it, st.u), o: withKey(st.o, it.id, it.stamp, READER_LIMITS.opened) };
  return compact(advance(items, next, part));
}
/** Marked unread again: unread whatever the watermark, until it is opened. */
export function markUnread(it: ReaderItem, st: ReaderState = {}): ReaderState {
  return compact({ ...st, o: withoutKey(st.o, it.id), u: cap([...unmarked(it, st.u), it.id], READER_LIMITS.unread) });
}
/** Everything read: the watermark at `now` (or the newest item's activity, if later); the exceptions go. */
export function markAllRead(items: ReaderItem[], st: ReaderState = {}, now = Date.now()): ReaderState {
  const newest = items.reduce((m, it) => Math.max(m, it.last), 0);
  return compact({ ...st, w: Math.max(st.w ?? 0, now, newest), o: undefined, u: undefined });
}
export function setStarred(it: ReaderItem, on: boolean, st: ReaderState = {}): ReaderState {
  const s = unmarked(it, st.s);
  if (on) s.push(it.id);
  return compact({ ...st, s: cap(s, READER_LIMITS.starred) });
}

/** The view a chat opens in: its own choice, else the page's default: the continuous chat, unless the person set the
 *  page to open chats in the Turns view (William, Dec 20: off by default, "since it is very unfamiliar to most AI
 *  users"). */
export function viewOf(t: Pick<Thread, "reader">, turnsDefault = false): "turns" | "log" {
  const v = t.reader?.v;
  return v === "turns" || v === "log" ? v : turnsDefault ? "turns" : "log";
}

/** The next item after `index` (with step -1, before it) that matches. */
export function findItem<T>(items: T[], index: number, step: 1 | -1, matches: (it: T) => boolean = () => true): number | undefined {
  for (let i = index + step; i >= 0 && i < items.length; i += step) if (matches(items[i])) return i;
  return undefined;
}

// ---- two tabs' reader states, made one (thread-merge.ts)

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** A list three ways by its items: one either side took out since `base` is out, one either side put in is in.
 *  Without a base, the union. Theirs' order, then mine's new ones. */
function list3(base: string[] | undefined, mine: string[], theirs: string[]): string[] {
  const b = new Set(base ?? []), m = new Set(mine), t = new Set(theirs);
  const out = theirs.filter((x) => !(b.has(x) && !m.has(x)));
  for (const x of mine) if (!t.has(x) && !b.has(x)) out.push(x);
  return out;
}
/** How far on an item was at a stamp: its entries, its turns, whether the last of them had ended. */
const stampRank = (s: string): number[] => { const m = /^(\d+)\.(\d+)\.([mrd])\./.exec(s); return m ? [Number(m[1]), Number(m[2]), "mrd".indexOf(m[3])] : [-1]; };
/** The stamp further on (as far on: `a`): an item read at its end is read, whatever a tab still showing it running says. */
function furtherStamp(a: string, b: string): string {
  const x = stampRank(a), y = stampRank(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? -1) > (y[i] ?? -1) ? a : b;
  return a;
}
/** The stamps opened at, three ways by key: the side that changed a key since `base` wins it; both changed it: a value
 *  over a removal, and of two the further on (as far on: mine); without a base, the union (of two likewise, theirs). */
function rec3(base: Record<string, string> | undefined, mine: Record<string, string>, theirs: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const mv = Object.hasOwn(mine, k) ? mine[k] : undefined, tv = Object.hasOwn(theirs, k) ? theirs[k] : undefined;
    const bv = base && Object.hasOwn(base, k) ? base[k] : undefined;
    const v = mv === undefined || tv === undefined ? (!base || (mv !== bv && tv !== bv) ? mv ?? tv : mv === bv ? tv : mv)
      : !base ? furtherStamp(tv, mv) : mv === tv ? mv : mv === bv ? tv : tv === bv ? mv : furtherStamp(mv, tv);
    if (v !== undefined) out[k] = v;
  }
  return out;
}
/** A state as kept: only what it knows, each field of its type (a copy from another tab or a journal may hold
 *  anything); undefined if it isn't one. */
function clean(st: unknown): ReaderState | undefined {
  if (!st || typeof st !== "object") return undefined;
  const x = st as Record<string, unknown>;
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : undefined);
  const o = x.o && typeof x.o === "object" ? Object.fromEntries(Object.entries(x.o as object).filter(([, v]) => typeof v === "string")) : undefined;
  return compact({ v: x.v === "turns" || x.v === "log" ? x.v : undefined, w: typeof x.w === "number" ? x.w : undefined, o, u: strs(x.u), s: strs(x.s) });
}

/** One reader state from two tabs' (mine, theirs) and `base`, the copy this tab last read or wrote: the newest
 *  watermark; opened, unread marks and starred merged by item id, three ways (the side that changed an item
 *  since the base wins it; without a base, the union); the view three ways. Theirs exactly (the same object) when
 *  mine brings nothing new, so two tabs stop writing after one round. */
export function mergeReader(base0: unknown, mine0: unknown, theirs0: unknown): ReaderState | undefined {
  if (!mine0) return theirs0 as ReaderState | undefined;
  if (!theirs0 || same(mine0, theirs0)) return (theirs0 ?? mine0) as ReaderState | undefined;
  const base = clean(base0), mine = clean(mine0) ?? {}, theirs = clean(theirs0) ?? {};
  const out: ReaderState = {};
  const v = base ? (!same(mine.v, base.v) ? mine.v : theirs.v) : theirs.v ?? mine.v;
  if (v) out.v = v;
  const w = Math.max(mine.w ?? -Infinity, theirs.w ?? -Infinity);
  if (Number.isFinite(w)) out.w = w;
  const o = rec3(base?.o ?? (base ? {} : undefined), mine.o ?? {}, theirs.o ?? {});
  if (Object.keys(o).length) out.o = capRec(o, READER_LIMITS.opened);
  const u = list3(base?.u, mine.u ?? [], theirs.u ?? []);
  if (u.length) out.u = cap(u, READER_LIMITS.unread);
  const s = list3(base?.s, mine.s ?? [], theirs.s ?? []);
  if (s.length) out.s = cap(s, READER_LIMITS.starred);
  return same(out, theirs0) ? (theirs0 as ReaderState) : out;
}
