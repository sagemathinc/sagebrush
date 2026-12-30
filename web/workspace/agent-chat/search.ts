// Search in one chat ("search one agent chat thread (most important)"): a pure function over the thread's entries, never
// the DOM, so a chat of thousands of turns and megabytes of tool output is searched as text, and the page then draws or
// scrolls to the hit. What's searched is what the chat shows as text: the person's messages (and steers, where the turn
// shows them), the agent's messages, and each tool row's line (its name and summary) and its body (output). Its
// thinking, cards and artifacts aren't.
//
// The Turns view (reader.ts) reuses it: filterTurns(thread, query) is the turns (and messages) that match, in order.
import { asText, codeLine, type Thread, type Turn, type UserEntry } from "./events";

export interface SearchOptions {
  /** exact case (default: case doesn't matter) */
  matchCase?: boolean;
  /** whole words only: the match neither starts nor ends inside a word */
  wholeWord?: boolean;
  /** at most this many hits (default 10,000); `capped` says there were more */
  max?: number;
  /** a field whose hits are in the result even past `max` (the one a result of Search chats opens; the hit shown) */
  reach?: FieldRef;
}

/** Where a field's text is: the person's or the agent's words, a tool row's line (name and summary) or its body. */
export type Field = "text" | "summary" | "body";

/** A field by its place: a turn's part too, as one message's text is several parts where a steer split it. */
export type FieldRef = { entry: string; part?: number; field?: Field; key?: string };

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
  /** its place among all the matches of the chat (0 first): past `max`, not its index in the result */
  ord: number;
}

/** `total`: the matches counted, all of them unless `capped` (then there are at least that many). */
export interface SearchResult { hits: Hit[]; capped: boolean; total: number }

/** A tool row's line, as the chat shows it: a terminal's command, else the tool's name and what it worked on. */
export const toolLine = (t: { tool: string; name?: string; summary?: string }) => (t.tool === "terminal" ? t.summary ?? t.name ?? "" : `${t.name ?? t.tool} ${t.summary ?? ""}`);

function userField(u: UserEntry, turn?: string): SearchField {
  return { entry: u.id, kind: "user", part: -1, time: u.time, ...(turn ? { turn } : {}), field: "text", key: "", text: asText(u.text) };
}

/** Every searchable text of the thread, in the order the chat shows them (a steer inside the turn it went into). */
export function* fieldsOf(thread: Thread): Generator<SearchField> {
  const users = new Map<string, UserEntry>();
  for (const e of thread.entries) if (e.kind === "user") users.set(e.id, e);
  const inline = new Set<string>();
  for (const e of thread.entries) if (e.kind === "turn") for (const p of e.parts) if (p.kind === "steer" && users.has(p.id)) inline.add(p.id);
  for (const e of thread.entries) {
    // (a line that says what woke the agent isn't a message: neither this nor the host's search of its chats has it)
    if (e.kind === "user") { if (!inline.has(e.id) && e.marker !== "woken" && e.marker !== "notice") yield userField(e); continue; }
    yield* turnFields(e, users);
  }
}

function* turnFields(t: Turn, users: Map<string, UserEntry>): Generator<SearchField> {
  const base = { entry: t.turn_id, kind: "turn" as const, time: t.started };
  // (a call started again has another part: one row, where it first came, as the view draws it)
  const calls = new Set<string>();
  for (let i = 0; i < t.parts.length; i++) {
    const p = t.parts[i];
    if (p.kind === "message") yield { ...base, part: i, field: "text", key: p.id, text: asText(p.text) };
    else if (p.kind === "tool") {
      const c = Object.hasOwn(t.tools, p.call) ? t.tools[p.call] : undefined;
      if (!c || calls.has(p.call)) continue;
      calls.add(p.call);
      yield { ...base, part: i, field: "summary", key: p.call, text: asText(toolLine(c.tool === "run_python" && !c.summary?.trim() ? { ...c, summary: codeLine(c.input) } : c)) };
      const body = c.diff ? `${c.diff.path}\n${c.diff.after}` : c.output;
      if (body) yield { ...base, part: i, field: "body", key: p.call, text: asText(body) };
    } else if (p.kind === "steer") {
      const u = users.get(p.id);
      if (u && u.marker !== "woken") yield userField(u, t.turn_id);
    }
  }
}

// ---- matching

const WORD = /[\p{L}\p{N}_]/u;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whether a word's letter ends just before `i`, or begins at `i` (whole letters: 𝑥 is two code units). */
const wordBefore = (s: string, i: number) => i > 0 && WORD.test(/[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(s.slice(Math.max(0, i - 2), i)) ? s.slice(i - 2, i) : s[i - 1]);
const wordAt = (s: string, i: number) => i < s.length && WORD.test(String.fromCodePoint(s.codePointAt(i)!));

/** Where to look on after a match that isn't whole words: one may begin within it ("into to to" has "to to"). */
const nextIn = (s: string, i: number) => i + (s.codePointAt(i)! > 0xffff ? 2 : 1);

export type Matcher = (text: string, each: (start: number, end: number) => boolean | void) => void;

/** A query's matcher: calls `each` with every match's offsets in a text, in order, until `each` returns false. */
export function matcher(query: string, o: SearchOptions = {}): Matcher | null {
  if (!query) return null;
  // (case as Unicode folds it, the regular expression's own: σ, ς and Σ are one letter, which lower-casing the two texts
  //  misses; and as fast over megabytes)
  const re = new RegExp(escapeRe(query), o.matchCase ? "gu" : "giu");
  return (text, each) => {
    re.lastIndex = 0;
    for (let m; (m = re.exec(text)); ) {
      const a = m.index, b = a + m[0].length;
      if (o.wholeWord && (wordBefore(text, a) || wordAt(text, b))) { re.lastIndex = nextIn(text, a); continue; }
      if (each(a, b) === false) return;
    }
  };
}

/** The same matches a step at a time, for a caller that can't stay with one long text: each match, and null after every
 *  `step` characters looked through (at least 3: a letter may be two). */
export function* matches(text: string, query: string, o: SearchOptions = {}, step = 16_384): Generator<[number, number] | null> {
  if (!query) return;
  const re = new RegExp(escapeRe(query), o.matchCase ? "gu" : "giu"), over = 2 * query.length;
  /** (never between the two halves of one letter) */
  const whole = (i: number) => (i > 0 && i < text.length && /[\uDC00-\uDFFF]/.test(text[i]) && /[\uD800-\uDBFF]/.test(text[i - 1]) ? i - 1 : i);
  for (let at = 0; ; ) {
    const end = whole(Math.min(text.length, at + step + over)), part = text.slice(at, end);
    let done = at;
    re.lastIndex = 0;
    for (let m; (m = re.exec(part)); ) {
      const a = at + m.index, b = a + m[0].length;
      if (o.wholeWord && (wordBefore(text, a) || wordAt(text, b))) { re.lastIndex = (done = nextIn(text, a)) - at; continue; }
      done = b;
      yield [a, b];
    }
    if (end >= text.length) return;
    yield null;
    // (a match over the end of this step is found in the next)
    at = Math.max(done, whole(end - over));
  }
}

/** The hits of `query` in the thread, in the order the chat shows them. */
export function searchThread(thread: Thread, query: string, o: SearchOptions = {}): SearchResult {
  const m = matcher(query, o), max = o.max ?? 10_000, hits: Hit[] = [], to = o.reach;
  if (!m) return { hits, capped: false, total: 0 };
  let capped = false, total = 0, reached = !to;
  for (const f of fieldsOf(thread)) {
    const want = !reached && f.entry === to!.entry && (to!.part === undefined || f.part === to!.part) && (to!.field === undefined || f.field === to!.field) && (to!.key === undefined || f.key === to!.key);
    let nth = 0;
    m(f.text, (start, end) => {
      if (want ? nth >= max : hits.length >= max) {
        capped = true;
        // (past the cap, only counted, on to the field asked for)
        if (want || reached) return false;
        total++;
        return;
      }
      hits.push({ entry: f.entry, kind: f.kind, part: f.part, field: f.field, key: f.key, ...(f.turn ? { turn: f.turn } : {}), start, end, nth: nth++, ord: total++ });
    });
    if (want) reached = true;
    if (capped && reached) break;
  }
  return { hits, capped, total };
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
