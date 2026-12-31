// The global memory's and board's part of the page (/agents/global.js, loaded by page/global.ts): the copy, what carries it to the
// person's hosts, and what answers the window and the agents.
import { type SignKey, signKey } from "../../workspace/hostlink/sign-key";
import { BY_ITSELF, COPY_ASK, COPY_WHOSE, copyOf } from "../../workspace/hostlink/sign-out";
import { othersEver, signedInSince } from "../../workspace/signed-in";
import { check, inOrder, isSigned, type Rec } from "../../../host/src/global/records";
import { openBoard } from "./board";
import { openCarry, type Peer, type Reply } from "../../../host/src/global/carry";
import { openCopy, type Row } from "./copy";
import { inBrowser, newPageId } from "./db";
import { openGate } from "./gate";
import { type History, keyOf, openHistory } from "./history";
import { openMarks } from "./marks";
import { openNotes } from "./notes";
import { openOrders } from "./orders";
import { openProjects } from "./projects";
import { openServe } from "./serve";
import { storedIn, type Use } from "./stored";
import { openTogether } from "./together";
import { openTools } from "./tools";
import { findBookmark } from "../../../host/src/tools/find-bookmark";
import { seenIn } from "../../../host/src/global/marks";

/** Held, shared, by each change from the moment it's asked for (the click) till it's in the storage. */
const WRITES = "sb-global-writes", locks = typeof navigator === "undefined" ? undefined : navigator.locks;
const PAGE = Math.random().toString(36).slice(2), exact = () => performance.timeOrigin + performance.now();
/** (one that waited for the copy to open: when it was asked for, by performance.now) */
let from: number | undefined;
/** A change begins. One that was asked for before the look that last found nothing written here (its click may still have
 *  waited in this page) has them asked after all. That look's time is kept with the lock held, so a change either is in the
 *  storage by then or finds it; and in the database, for one tab's localStorage may be behind another's. */
function beginIn(db: ReturnType<typeof storedIn>): Promise<() => void> {
  // (the click's own time: its handler may run, and draw, a while after)
  const ago = Math.max(0, performance.now() - (from ?? (globalThis.event?.timeStamp || Infinity))), at = Date.now() - ago, own = exact() - ago;
  const ask = async () => {
    try {
      const l = await db.settled(), late = !l ? 0 : l.page === PAGE ? l.own - own : l.at + 5 - at;
      // (more than a minute: the clock was put back since)
      if (!(late > 0 && late < 60_000) || copyOf() !== null) return;
      // (what this tab still sees may be the mark that was just taken away: another value, so that the other tabs hear of it)
      localStorage.setItem(COPY_WHOSE, localStorage.getItem(COPY_WHOSE) === "1" ? "again" : "1");
      window.dispatchEvent(new Event(COPY_ASK));
    } catch {}
  };
  return new Promise((began) => {
    if (!locks) return void ask().then(() => began(() => {}));
    locks.request(WRITES, { mode: "shared" }, async () => { await ask(); await new Promise<void>((end) => began(end)); }).catch(() => began(() => {}));
  });
}

/** Written in this browser, by the person or an agent (not what the page says of their hosts by itself, nor what they opened). */
const mine = (r: { from?: string; rec: Rec }) => !r.from && r.rec.kind !== "host" && !BY_ITSELF.has(r.rec.kind);

/** What it's made of: the browser's own, but for the tests. `told`: it's over for good (gate.ts), so it's to be opened anew. */
export type PartOptions = { use: Use; newId: () => string; signer: () => Promise<SignKey>; chan: Pick<BroadcastChannel, "postMessage" | "close" | "onmessage"> | null; told?: () => void; /** the keys of the person's other browsers, by the account */ theirs?: () => string[] };
export const openGlobal = (told?: () => void, theirs?: () => string[]) => openPart({ use: inBrowser, newId: newPageId, signer: signKey, chan: typeof BroadcastChannel === "function" ? new BroadcastChannel("sagebrush-global") : null, told, theirs });
export async function openPart(o: PartOptions) {
  // (before anything of it is read)
  const gate = openGate(o.told), db = storedIn(o.use, o.newId, gate), chan = o.chan;
  // ---- the ways out, each by the gate: the person's signature, a call to a host, an answer to a window or an agent
  const signer = async (): Promise<SignKey> => { const k = await o.signer(); return { key: k.key, sign: (t) => gate.through(() => k.sign(t)) }; };
  // (at hand, for a press of Send: that waits for nothing)
  let key: SignKey | null = null;
  void signer().then((k) => { key = k; }, () => {});
  const host = (p: Peer): Peer => ({ id: p.id, call: (m, x) => gate.through(() => p.call(m, x, gate.open)) });
  // (another tab's writes that come while this one still reads: read after)
  const early: [string[], boolean][] = [];
  let heard = (ids: string[], afresh: boolean) => { early.push([ids, afresh]); };
  // (a tab with an earlier version of this page says what went to make room in its own way)
  if (chan) chan.onmessage = (e) => { if (Array.isArray(e.data)) heard(e.data.filter((x) => typeof x === "string"), false); else if (e.data?.went) heard([], true); };
  const tell = (ids: string[]) => { if (!gate.over()) chan?.postMessage(ids); };
  const copy = await openCopy({ db, signer, theirs: o.theirs, tell, gate, begin: () => beginIn(db) }).catch((e) => { gate.close(); chan?.close(); throw e; });
  const notes = openNotes(copy), carry = openCarry(copy), board = await openBoard(copy, notes, { peers: carry.peers, flush: carry.flush, told: db.told, tell: () => tell([]) });
  // (what can't be read now is read by and by: it's not certain who is signed in for a moment, say, and then it is)
  let later: ReturnType<typeof setTimeout> | undefined, wait = 1000;
  heard = (ids, afresh) => { copy.heard(ids, afresh).then(() => { wait = 1000; return board.heard(); }, () => { if (gate.over()) return; clearTimeout(later); later = setTimeout(() => heard([], true), wait); wait = Math.min(2 * wait, 60_000); }); };
  for (const x of early) heard(...x);
  const marks = openMarks(copy);
  let history: History | null = null;
  const serve = openServe(notes, board), tools = openTools(notes, board, (a) => findBookmark(a, { marks: marks.all(), seen: history?.all() ?? seenIn(copy.all(), Date.now(), keyOf) }));
  /** What was opened here while nobody was signed in is the account's that signs in: nothing is asked for that alone. Where
   *  another account was signed in here before, it's nobody's, and goes; a computer that has it already gets an empty list in
   *  its place. (What waits for an account that is known, copyOf, is that one's.) */
  const dropVisits = async () => {
    if (!othersEver()) return;
    const since = signedInSince(), its = (r: Row) => !r.from && BY_ITSELF.has(r.rec.kind) && r.got < since;
    await copy.turn(async () => {
      const had = new Map([...copy.rows()].filter((r) => its(r) && r.rec.kind === "seen").map((r) => [r.rec.of, r.rec.data as { device: object }]));
      if (had.size) await copy.makeAll([...had].map(([of, d]) => ({ kind: "seen", of, data: { device: d.device, items: [] }, by: "person" })), true);
    });
    await copy.leaveOut(its);
  };
  return {
    dropVisits,
    /** whether it may be used now; for good not: it's opened anew */
    open: gate.open, over: gate.over,
    copy, notes, board, marks, projects: openProjects(copy), orders: openOrders(copy),
    /** what they opened; `name`: what this browser is called there */
    historyOf: (name: string) => (history ??= openHistory(copy, { name })),
    together: openTogether(copy),
    /** the key the person's messages are signed with (hostlink/press.ts); null: not had yet, or this is shut */
    words: () => (gate.open() ? key : null),
    carry: { ...carry, met: (p: Peer) => carry.met(host(p)) },
    call: (method: string, p?: unknown): Promise<Reply> => gate.through(() => serve(method, p)).catch((e) => ({ error: { code: -32603, message: `it couldn't be done in this browser: ${(e as Error).message}` } })),
    tools: { ...tools, call: (...a: Parameters<typeof tools.call>) => gate.through(() => tools.call(...a)), started: (...a: Parameters<typeof tools.started>) => gate.open() && tools.started(...a) },
    /** What is called right after this was asked for at `at` (performance.now). */
    since(at: number) { from = at; setTimeout(() => { if (from === at) from = undefined; }, 0); },
    /** whether something here was written in this browser */
    writtenHere: () => [...copy.rows()].some(mine),
    /** …as the storage has it once all that was being written as this is asked, in any tab, is in it. `none`: called if
     *  there's nothing, before anything more is written. Throws if it can't be told. */
    async written(none: () => void) {
      const at = { at: Date.now(), own: exact(), page: PAGE };
      const look = async () => {
        if ((await db.load()).rows.some((r) => mine(r) && check(r.rec).ok)) return true;
        try { await db.settled(at); } catch {}
        // (another account came in meanwhile: nothing is settled by this)
        gate.ask();
        none();
        return false;
      };
      // (outside the lock: it's a change like any, and would wait for that. Before, so that nothing of it is ever shown; and
      //  after, for what another tab was writing)
      const nobodys = copyOf() === null;
      if (nobodys) await dropVisits();
      const is = locks ? await locks.request(WRITES, { signal: AbortSignal.timeout(8000) }, look) : await look();
      if (nobodys) await dropVisits();
      return is;
    },
    /** …how many notes, posts and bookmarks, the projects' names, and the words of each: what's signed as the person's first (their yes makes that their
     *  word), and the newest first. */
    here() {
      const l = [...copy.rows()].map((r) => ({ from: r.from, at: r.since ?? r.got, id: r.id, ...r.rec })).filter((r) => !r.from && (r.kind === "note" || r.kind === "post"));
      const each = new Map<string, (typeof l)[number]>(), signed = (r: { by: Rec["by"] }) => Number(isSigned(r.by));
      // (of each its latest version, as its records say: a signed one if there is any)
      for (const r of l) {
        const k = `${r.of} ${r.data.post ?? ""}`, was = each.get(k);
        if (!was || signed(r) > signed(was) || (signed(r) === signed(was) && inOrder([copy.get(was.id)!, copy.get(r.id)!], copy.of(r.of))[1].id === r.id)) each.set(k, r);
      }
      const all = [...each.values()].sort((a, b) => signed(b) - signed(a) || b.at - a.at), notes = all.filter((r) => r.kind === "note").length;
      return { notes, posts: all.length - notes, bookmarks: marks.all().length, projects: [...openProjects(copy).all().values()].map((p) => p.name), words: all.map((r) => (r.kind === "note" ? String(r.data.description) : [r.data.title, String(r.data.text).trim()].filter(Boolean).join(": "))) };
    },
    /** The person says that what was written here is theirs: also what a key this browser had before signed. */
    async keepAsMine() { for (const key of new Set([...copy.rows()].filter((r) => !r.from && isSigned(r.rec.by)).map((r) => (r.rec.by as { key: string }).key))) if (key !== copy.key) await copy.vouch(key, true); },
    stop() { history?.stop(); gate.close(); clearTimeout(later); carry.stop(); copy.stop(); chan?.close(); },
  };
}
export type GlobalPart = Awaited<ReturnType<typeof openGlobal>>;
