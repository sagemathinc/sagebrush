// How many turns of each chat are unread, and what's read (chats/turn-book.ts, chats/read-marks.ts; docs/chats.md):
//   chat.turns {chats: [conversation, …]} → {chats: [counts], reading: [conversation, …], failed: [conversation, …]}
//   chat.read {conversation, rev?, ranges?, unread?, was?} → the counts, with what's read; the person's pages and apps only
//   chat.reads <the same>: told to every client when it changes
import { CHAT_ID_RE, type ConversationLog } from "../chats/log.ts";
import type { ReadMarks } from "../chats/read-marks.ts";
import type { TurnBook } from "../chats/turn-book.ts";
import { countTurns, lineUnread, type OldMarks, type TurnLine } from "../../../web/workspace/agent-chat/turn-lines.ts";
import { ERR } from "../protocol.ts";
import { int, obj, VerbError, type VerbTable } from "../verbs.ts";

/** in one question; and in one call, of ranges and of a browser's old marks (it keeps at most 1,000 of each kind) */
const MAX_CHATS = 50, MAX_RANGES = 5000, MAX_MARKS = 2000;
const KEY_RE = /^[ut]:[^\u0000-\u0020\u007f]{1,200}$/;
const bad = (m: string) => new VerbError(ERR.BAD_PARAMS, m);
const convOf = (c: unknown) => { if (typeof c !== "string" || !CHAT_ID_RE.test(c)) throw bad("conversation: a conversation's id"); return c; };
const keyOf = (k: unknown, what: string) => { if (typeof k !== "string" || !KEY_RE.test(k)) throw bad(`${what}: an item's key, "u:<message>" or "t:<turn>"`); return k; };

function wasOf(v: unknown): OldMarks | undefined {
  if (v === undefined) return undefined;
  const o = obj(v), out: OldMarks = {};
  if (o.w !== undefined) { if (typeof o.w !== "number" || !Number.isFinite(o.w)) throw bad("was.w: a time"); out.w = o.w; }
  if (o.u !== undefined) { if (!Array.isArray(o.u) || o.u.length > MAX_MARKS) throw bad(`was.u: at most ${MAX_MARKS} items' keys`); out.u = o.u.map((k) => keyOf(k, "was.u")); }
  if (o.o !== undefined) {
    const l = Object.entries(obj(o.o));
    if (l.length > MAX_MARKS || l.some(([, s]) => typeof s !== "string" || s.length > 300)) throw bad(`was.o: at most ${MAX_MARKS} items' stamps`);
    out.o = Object.fromEntries(l.map(([k, s]) => [keyOf(k, "was.o"), s as string]));
  }
  return out;
}
function rangesOf(v: unknown): [number, number][] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > MAX_RANGES || v.some((r) => !Array.isArray(r) || r.length !== 2 || !r.every(Number.isSafeInteger) || r[0] < 1 || r[0] > r[1])) throw bad(`ranges: at most ${MAX_RANGES} pairs of the log's numbers, [from, to]`);
  return v as [number, number][];
}

export function registerTurnVerbs(t: VerbTable, o: { get: (id: string) => ConversationLog | null; book: TurnBook; marks: ReadMarks; tell: (params: Record<string, unknown>) => void }) {
  const counts = (id: string, l: ConversationLog, lines: readonly TurnLine[]) => {
    const r = o.marks.reads(l);
    return { conversation: id, ...countTurns(lines, (n) => lineUnread(n, r)), last: l.last, rev: r.rev, ...(r.unknown ? { unknown: true } : {}) };
  };
  t.register({
    name: "chat.turns",
    params: (raw) => { const c = obj(raw).chats; if (!Array.isArray(c) || c.length > MAX_CHATS) throw bad(`chats: at most ${MAX_CHATS} conversations' ids`); return [...new Set(c.map(convOf))]; },
    // (one that isn't here, or not any more, is no error)
    handler: async (ids) => {
      const a = await o.book.ask(ids);
      return { chats: [...a.lines].flatMap(([id, lines]) => { const l = o.get(id); return l ? [counts(id, l, lines)] : []; }), reading: a.reading, failed: a.unread };
    },
  });
  t.register({
    name: "chat.read",
    params: (raw) => { const p = obj(raw); return { conversation: convOf(p.conversation), rev: int(p, "rev", { def: 0 }), ranges: rangesOf(p.ranges), unread: p.unread === undefined ? undefined : keyOf(p.unread, "unread"), was: wasOf(p.was) }; },
    handler: async ({ conversation: id, ...call }, ctx) => {
      // (a program is one an agent can run, and what it called read would be hidden from the person)
      if (ctx.peer.kind !== "browser" && ctx.peer.kind !== "app") throw new VerbError(ERR.NOT_ALLOWED, "what's read is for the person's pages to say");
      if (!o.get(id)) throw bad("no such conversation here");
      const a = await o.book.ask([id], 10_000), l = o.get(id), lines = a.lines.get(id);
      if (!l) throw bad("no such conversation here");
      if (!lines) throw new VerbError(ERR.NOT_ALLOWED, a.unread.length ? "this chat's log can't be read" : "this chat is still being read: try again in a moment");
      let changed: boolean;
      try { changed = o.marks.read(l, lines, call); } catch (e) { throw new VerbError(ERR.NOT_ALLOWED, (e as Error).message); }
      const r = o.marks.reads(l), out = { ...counts(id, l, lines), ranges: r.ranges, marked: r.marked };
      if (changed) o.tell(out);
      return out;
    },
  });
}
