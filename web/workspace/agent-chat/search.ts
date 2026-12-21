// Search in one chat ("search one agent chat thread (most important)"): a pure function over the thread's entries, never
// the DOM, so a chat of thousands of turns and megabytes of tool output is searched as text, and the page then draws or
// scrolls to the hit. What's searched is what the chat shows as text: the person's messages (and steers, where the turn
// shows them), the agent's messages, and each tool row's line (its name and summary) and its body (output). Its
// thinking, cards and artifacts aren't.
//
// The Turns view (reader.ts) reuses it: filterTurns(thread, query) is the turns (and messages) that match, in order.
import type { Thread, Turn, UserEntry } from "./events";

export interface SearchOptions {
  /** exact case (default: case doesn't matter) */
  matchCase?: boolean;
  /** whole words only: the match neither starts nor ends inside a word */
  wholeWord?: boolean;
  /** at most this many hits (default 10,000); `capped` says there were more */
  max?: number;
}

/** Where a field's text is: the person's or the agent's words, a tool row's line (name and summary) or its body. */
export type Field = "text" | "summary" | "body";

/** One searchable text of the chat, in the order the chat shows them. */
export interface SearchField {
  /** the entry, as the page keys it: a person's message's id, a turn's turn_id */
  entry: string;
  kind: "user" | "turn";
  /** a turn's part index (turn.parts), or -1 for a message of the person's on its own */
  part: number;
  field: Field;
  /** what in the part: a message's id, a tool call's id */
  key: string;
  /** a steer drawn inside a turn: that turn */
  turn?: string;
  text: string;
  time: number;
}

export interface Hit {
  entry: string;
  kind: "user" | "turn";
  part: number;
  field: Field;
  key: string;
  turn?: string;
  /** offsets in the field's text */
  start: number;
  end: number;
  /** this hit's place among the hits of its field (0 first) */
  nth: number;
}

export interface SearchResult { hits: Hit[]; capped: boolean }

/** A tool row's line, as the chat shows it: a terminal's command, else the tool's name and what it worked on. */
export const toolLine = (t: { tool: string; name?: string; summary?: string }) => (t.tool === "terminal" ? t.summary ?? t.name ?? "" : `${t.name ?? t.tool} ${t.summary ?? ""}`);

function userField(u: UserEntry, turn?: string): SearchField {
  return { entry: u.id, kind: "user", part: -1, time: u.time, ...(turn ? { turn } : {}), field: "text", key: "", text: u.text };
}

/** Every searchable text of the thread, in the order the chat shows them (a steer inside the turn it went into). */
export function* fieldsOf(thread: Thread): Generator<SearchField> {
  const users = new Map<string, UserEntry>();
  for (const e of thread.entries) if (e.kind === "user") users.set(e.id, e);
  const inline = new Set<string>();
  for (const e of thread.entries) if (e.kind === "turn") for (const p of e.parts) if (p.kind === "steer" && users.has(p.id)) inline.add(p.id);
  for (const e of thread.entries) {
    if (e.kind === "user") { if (!inline.has(e.id)) yield userField(e); continue; }
    yield* turnFields(e, users);
  }
}

function* turnFields(t: Turn, users: Map<string, UserEntry>): Generator<SearchField> {
  const base = { entry: t.turn_id, kind: "turn" as const, time: t.started };
  for (let i = 0; i < t.parts.length; i++) {
    const p = t.parts[i];
    if (p.kind === "message") yield { ...base, part: i, field: "text", key: p.id, text: p.text };
    else if (p.kind === "tool") {
      const c = Object.hasOwn(t.tools, p.call) ? t.tools[p.call] : undefined;
      if (!c) continue;
      yield { ...base, part: i, field: "summary", key: p.call, text: toolLine(c) };
      const body = c.diff ? `${c.diff.path}\n${c.diff.after}` : c.output;
      if (body) yield { ...base, part: i, field: "body", key: p.call, text: body };
    } else if (p.kind === "steer") {
      const u = users.get(p.id);
      if (u) yield userField(u, t.turn_id);
    }
  }
}

// ---- matching

const WORD = /[\p{L}\p{N}_]/u;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// (the lower-case copy of a long text, kept: a chat's 8 MB of tool output isn't lower-cased again at every keystroke)
const lowered = new Map<string, string>();
let loweredChars = 0;
function lower(s: string): string {
  if (s.length < 4096) return s.toLowerCase();
  let l = lowered.get(s);
  if (l === undefined) {
    if (loweredChars > 64e6) { lowered.clear(); loweredChars = 0; }
    l = s.toLowerCase();
    lowered.set(s, l);
    loweredChars += s.length;
  }
  return l;
}

export type Matcher = (text: string, each: (start: number, end: number) => boolean | void) => void;

/** A query's matcher: calls `each` with every match's offsets in a text, in order, until `each` returns false. */
export function matcher(query: string, o: SearchOptions = {}): Matcher | null {
  if (!query) return null;
  const q = o.matchCase ? query : query.toLowerCase();
  const word = (text: string, a: number, b: number) => !o.wholeWord || ((a === 0 || !WORD.test(text[a - 1])) && (b >= text.length || !WORD.test(text[b])));
  const re = new RegExp(escapeRe(query), o.matchCase ? "gu" : "giu");
  return (text, each) => {
    if (!text) return;
    const hay = o.matchCase ? text : lower(text);
    // (a text whose lower case is of another length (a few letters lower-case to two): offsets from the text itself)
    if (hay.length !== text.length) {
      re.lastIndex = 0;
      for (let m; (m = re.exec(text)); ) {
        if (!m[0].length) { re.lastIndex++; continue; }
        if (word(text, m.index, m.index + m[0].length) && each(m.index, m.index + m[0].length) === false) return;
      }
      return;
    }
    for (let i = hay.indexOf(q); i >= 0; i = hay.indexOf(q, i + q.length)) if (word(text, i, i + q.length) && each(i, i + q.length) === false) return;
  };
}

/** The hits of `query` in the thread, in the order the chat shows them. */
export function searchThread(thread: Thread, query: string, o: SearchOptions = {}): SearchResult {
  const m = matcher(query, o), max = o.max ?? 10_000, hits: Hit[] = [];
  if (!m) return { hits, capped: false };
  let capped = false;
  for (const f of fieldsOf(thread)) {
    let nth = 0;
    m(f.text, (start, end) => {
      if (hits.length >= max) { capped = true; return false; }
      hits.push({ entry: f.entry, kind: f.kind, part: f.part, field: f.field, key: f.key, ...(f.turn ? { turn: f.turn } : {}), start, end, nth: nth++ });
    });
    if (capped) break;
  }
  return { hits, capped };
}

/** The ids of the entries (messages and turns) with a hit; a steer's hit also counts for the turn it went into. */
export function matchingEntries(thread: Thread, query: string, o: SearchOptions = {}): Set<string> {
  const m = matcher(query, o), out = new Set<string>();
  if (!m) return out;
  for (const f of fieldsOf(thread)) {
    if (out.has(f.entry) && (!f.turn || out.has(f.turn))) continue;
    m(f.text, () => { out.add(f.entry); if (f.turn) out.add(f.turn); return false; });
  }
  return out;
}

/** The Turns view's filter: the thread's entries (the person's messages and the turns) that match, in order. An empty
 *  query: all of them. */
export function filterTurns(thread: Thread, query: string, o: SearchOptions = {}): (UserEntry | Turn)[] {
  if (!query) return thread.entries.slice();
  const ids = matchingEntries(thread, query, o);
  return thread.entries.filter((e) => ids.has(e.kind === "user" ? e.id : e.turn_id));
}

/** A match in its context, as one line of plain text (whitespace collapsed, cut with "…"): the snippet and where the
 *  match is in it. */
export function snippet(text: string, start: number, end: number, radius = 60): { text: string; start: number; end: number } {
  const flat = (s: string) => s.replace(/\s+/g, " ");
  let a = Math.max(0, start - radius), b = Math.min(text.length, end + radius);
  // (not cutting a surrogate pair in two)
  if (a > 0 && /[\uDC00-\uDFFF]/.test(text[a])) a--;
  if (b < text.length && /[\uDC00-\uDFFF]/.test(text[b])) b++;
  const before = (a > 0 ? "…" : "") + flat(text.slice(a, start)).replace(/^ /, "");
  const hit = flat(text.slice(start, end));
  const after = flat(text.slice(end, b)) + (b < text.length ? "…" : "");
  return { text: before + hit + after, start: before.length, end: before.length + hit.length };
}
