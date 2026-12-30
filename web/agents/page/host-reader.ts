// What a person marks in a host's chat (its Turns view, stars, unread marks) goes into this browser's copy of the chat a
// moment later (host-agents.ts keep), in a database that a page going away can't wait for. What a page that goes hasn't
// kept yet is written here at once, with what was kept before it; the next page that has the chat takes it from here. So too the files it had just opened or closed there.
import type { Thread } from "../../workspace/agent-chat/events";
import { mergeReader, type ReaderState } from "../../workspace/agent-chat/reader-model";
import { merge, movedIn, type FileMark } from "../../workspace/hostlink/open-files";
import { HOST_READER, HOST_READS, notOthers, withWhose } from "../../workspace/hostlink/sign-out";

/** `base`: the marks as `page` last read or kept them; `mine`: as it left them; `files`: those open beside the chat, if not kept yet */
export type LeftMarks = { host: string; chat: string; page: string; base: ReaderState; mine: ReaderState; files?: FileMark[] };
const MAX = 50;
const read = (): LeftMarks[] => {
  try { const v = JSON.parse(localStorage.getItem(HOST_READER) ?? "[]"); return Array.isArray(v) ? v.filter((x) => notOthers(x) && typeof x?.host === "string" && typeof x.chat === "string") : []; } catch { return []; }
};
const write = (l: LeftMarks[]) => { try { if (l.length) localStorage.setItem(HOST_READER, JSON.stringify(l.slice(-MAX).map(withWhose))); else localStorage.removeItem(HOST_READER); } catch {} };

export function leaveMarks(l: LeftMarks[]) { if (l.length) write([...read(), ...l]); }
/** A chat's marks with those left for it, which are here no more. */
export function takeMarks(host: string, chat: string, now: ReaderState | undefined): ReaderState | undefined {
  const all = read(), its = all.filter((x) => x.host === host && x.chat === chat);
  if (!its.length) return now;
  write(all.filter((x) => !its.includes(x)));
  return its.reduce<ReaderState | undefined>((s, x) => mergeReader(x.base ?? {}, x.mine ?? {}, s ?? {}), now);
}
/** …and the files left for it (before takeMarks, with which they go). */
export function leftFiles(host: string, chat: string): FileMark[] | undefined {
  const its = read().filter((x) => x.host === host && x.chat === chat && Array.isArray(x.files));
  return its.length ? its.reduce<FileMark[]>((s, x) => merge(s, x.files!), []) : undefined;
}
/** A file moved meanwhile, there too. */
export function moveLeft(f: (t: Thread) => boolean) {
  const all = read();
  let any = false;
  for (const x of all) { const now = Array.isArray(x.files) ? movedIn(x.files, f, Date.now()) : null; if (now) { x.files = now; any = true; } }
  if (any) write(all);
}
/** A page that goes on after all (shown again from the browser's memory) has its own. */
export function dropMarks(page: string) { const all = read(), rest = all.filter((x) => x.page !== page); if (rest.length < all.length) write(rest); }

// The record by chat (HOST_READS), which some pages of the site read the marks from and write them to: while it's there, it has
// what's kept here too, so a chat's marks are the same whichever of the pages is opened next.
const RECORDED = 200;
type Recorded = Record<string, ReaderState>;
const recorded = (): Recorded | null => { try { const v = JSON.parse(localStorage.getItem(HOST_READS) ?? "null"); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; } };
/** each chat's marks in the record as this page last read or wrote them: what differs there since is another page's doing, and
 *  what differs here is this one's */
const seen = new Map<string, ReaderState>();
const entry = (all: Recorded | null, chat: string) => (all && Object.hasOwn(all, chat) && all[chat] ? mergeReader({}, all[chat], {}) : undefined);
/** A chat's marks `now` here with what other pages did to those in the record since this one last read it; `base`: the marks
 *  both began from, where it hasn't yet. */
export function withRecorded(chat: string, now: ReaderState | undefined, base: ReaderState = {}): ReaderState | undefined {
  const there = entry(recorded(), chat);
  if (!there) return now;
  const all = mergeReader(seen.get(chat) ?? base, now ?? {}, there);
  seen.set(chat, there);
  return all;
}
/** What this page last read or wrote of a chat's there. */
export const lastRecorded = (chat: string) => seen.get(chat);
/** A chat's marks as they're kept now, there too, with what other pages have done meanwhile. */
export function recordMarks(chat: string, now: ReaderState): ReaderState {
  const all = recorded();
  if (!all) return now;
  const there = entry(all, chat), next = there ? mergeReader(seen.get(chat) ?? {}, now, there) ?? {} : now;
  const { [chat]: was, ...rest } = all, { v: _v, w: _w, o: _o, u: _u, s: _s, ...more } = was ?? {};
  // (no room: without the chat's, which would be older than those kept with it)
  if (putRecorded({ ...rest, [chat]: { ...more, ...next } })) seen.set(chat, next); else { putRecorded(rest); seen.delete(chat); }
  return next;
}
/** A chat goes from this page (`all`: from the browser), and its marks there with it. */
export function dropRecorded(chat: string, all = false) {
  seen.delete(chat);
  const r = all ? recorded() : null;
  if (!r || !Object.hasOwn(r, chat)) return;
  delete r[chat];
  putRecorded(r);
}
function putRecorded(r: Recorded): boolean { try { localStorage.setItem(HOST_READS, JSON.stringify(Object.fromEntries(Object.entries(r).slice(-RECORDED)))); return true; } catch { return false; } }
