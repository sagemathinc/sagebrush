// The Agents page: what the person has read of the chats on their hosts, and the view each is in (thread.reader,
// ../../workspace/agent-chat/reader-model.ts). This browser's own chats have it kept with them; a host doesn't know it,
// and the copy of its chat here is let go now and then, so it's a record of its own: the same after a reload and in the
// other tabs. By chat, the one changed last at the end; it goes with the chat, its host, and at a sign-out (sign-out.ts).
import type { Thread } from "../../workspace/agent-chat/events";
import { compact, mergeReader, readerItems, type ReaderState } from "../../workspace/agent-chat/reader-model";
import { HOST_READS, isHostChat } from "../../workspace/hostlink/sign-out";

const MOST = 200;
/** each thread's state as this tab last read or wrote it, and which change of the record that was */
const had = new WeakMap<Thread, { st: ReaderState | undefined; n: number }>();
let n = 0;
const all = (): Record<string, ReaderState> => { try { const v = JSON.parse(localStorage.getItem(HOST_READS) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const own = (l: Record<string, ReaderState>, id: string) => (Object.hasOwn(l, id) ? l[id] : undefined);

/** Chat `t`, with what's kept of it, if it's on a host: looked up once, and again after another tab changed the record. */
export function withReads(t: Thread): Thread {
  const was = had.get(t);
  if (!isHostChat(t.id) || was?.n === n) return t;
  // (first: the record's own, for what the chat's copy here has may be from before it)
  const theirs = own(all(), t.id), st = was ? mergeReader(was.st, t.reader, theirs) : theirs ?? t.reader;
  if (st) t.reader = st;
  had.set(t, { st: theirs, n });
  return t;
}
/** What was read of `t`, or its view, has changed: kept, with what the other tabs say. */
export function keepReads(t: Thread) {
  const l = all(), st = mergeReader(had.get(t)?.st, t.reader, own(l, t.id));
  if (!st) return;
  // (the items the watermark covers are read by it alone: only the others' stamps are kept)
  const w = st.w, past = new Set(w === undefined ? [] : readerItems(t).filter((it) => it.last <= w).map((it) => it.id));
  const kept = compact({ ...st, o: st.o && Object.fromEntries(Object.entries(st.o).filter(([id]) => !past.has(id))) });
  t.reader = kept;
  had.set(t, { st: kept, n });
  delete l[t.id];
  write({ ...l, [t.id]: kept });
}
export function forgetReads(...ids: string[]) {
  const l = all();
  if (!ids.some((id) => Object.hasOwn(l, id))) return;
  for (const id of ids) delete l[id];
  write(l);
}
// (no room, or no storage: this tab has it till it's closed)
function write(l: Record<string, ReaderState>) { try { localStorage.setItem(HOST_READS, JSON.stringify(Object.fromEntries(Object.entries(l).slice(-MOST)))); } catch {} }

/** `f`, whenever another tab changed the record. */
export function onReads(f: () => void) { addEventListener("storage", (e) => { if (e.key === HOST_READS) { n++; f(); } }); }
