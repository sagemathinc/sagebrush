// The global memory's and board's part of the page (/agents/global.js, loaded by page/global.ts): the copy, what carries it to the
// person's hosts, and what answers the window and the agents.
import { type Away, awayOf, notAway } from "../../workspace/hostlink/put-away";
import { type SignKey, signKey } from "../../workspace/hostlink/sign-key";
import { asideAway, BEGUN, COPY_ASK, COPY_WHOSE, copyOf } from "../../workspace/hostlink/sign-out";
import { check, inOrder, isSigned, type Rec } from "../../../host/src/global/records";
import { openBoard } from "./board";
import { openCarry, type Peer, type Reply } from "../../../host/src/global/carry";
import { openCopy, type Row } from "./copy";
import { inBrowser, newPageId } from "./db";
import { openGate } from "./gate";
import { type History, openHistory } from "./history";
import { openMarks } from "./marks";
import { openNotes } from "./notes";
import { openOrders } from "./orders";
import { openProjects } from "./projects";
import { openServe } from "./serve";
import { storedIn, type Use } from "./stored";
import { openTogether } from "./together";
import { openTools } from "./tools";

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

/** Written in this browser, by the person or an agent (not what the page says of their hosts by itself). */
const mine = (r: { from?: string; rec: Rec }) => !r.from && r.rec.kind !== "host" && r.rec.kind !== "order";

/** What it's made of: the browser's own, but for the tests. `told`: it's over for good (gate.ts), so it's to be opened anew. */
/** `ids`: the records; `what`: in words. */
export type Joined = { ids: string[]; what: string };
export type PartOptions = { use: Use; newId: () => string; signer: () => Promise<SignKey>; chan: Pick<BroadcastChannel, "postMessage" | "close" | "onmessage"> | null; told?: () => void; away?: AwayHere };
/** What was put away for an account as it was signed out here: read, and said to be back (hostlink/put-away.ts). */
type AwayHere = { of(id: string): Promise<Away[]>; back(id: string, read: Away[]): Promise<unknown> };
export const openGlobal = (told?: () => void) => openPart({ use: inBrowser, newId: newPageId, signer: signKey, chan: typeof BroadcastChannel === "function" ? new BroadcastChannel("sagebrush-global") : null, told, away: { of: async (id) => { await asideAway(); return awayOf(id); }, back: notAway } });
export async function openPart(o: PartOptions) {
  // (before anything of it is read)
  const gate = openGate(o.told), db = storedIn(o.use, o.newId, gate), chan = o.chan;
  // ---- the ways out, each by the gate: the person's signature, a call to a host, an answer to a window or an agent
  const signer = async (): Promise<SignKey> => { const k = await o.signer(); return { key: k.key, sign: (t) => gate.through(() => k.sign(t)) }; };
  const host = (p: Peer): Peer => ({ id: p.id, call: (m, x) => gate.through(() => p.call(m, x, gate.open)) });
  // (another tab's writes that come while this one still reads: read after)
  const early: [string[], boolean][] = [];
  let heard = (ids: string[], afresh: boolean) => { early.push([ids, afresh]); };
  // (a tab with an earlier version of this page says what went to make room in its own way)
  if (chan) chan.onmessage = (e) => { if (Array.isArray(e.data)) heard(e.data.filter((x) => typeof x === "string"), false); else if (e.data?.went) heard([], true); };
  const tell = (ids: string[]) => { if (!gate.over()) chan?.postMessage(ids); };
  const copy = await openCopy({ db, signer, tell, gate, begin: () => beginIn(db) }).catch((e) => { gate.close(); chan?.close(); throw e; });
  const notes = openNotes(copy), carry = openCarry(copy), board = await openBoard(copy, notes, { peers: carry.peers, flush: carry.flush, told: db.told, tell: () => tell([]) });
  // (what can't be read now is read by and by: it's not certain who is signed in for a moment, say, and then it is)
  let later: ReturnType<typeof setTimeout> | undefined, wait = 1000;
  heard = (ids, afresh) => { copy.heard(ids, afresh).then(() => { wait = 1000; return board.heard(); }, () => { if (gate.over()) return; clearTimeout(later); later = setTimeout(() => heard([], true), wait); wait = Math.min(2 * wait, 60_000); }); };
  for (const x of early) heard(...x);
  const marks = openMarks(copy);
  let history: History | null = null;
  const serve = openServe(notes, board), tools = openTools(notes, board);
  return {
    /** whether it may be used now; for good not: it's opened anew */
    open: gate.open, over: gate.over,
    copy, notes, board, marks, projects: openProjects(copy), orders: openOrders(copy),
    /** what they opened; `name`: what this browser is called there */
    historyOf: (name: string) => (history ??= openHistory(copy, { name })),
    together: openTogether(copy),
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
      return locks ? await locks.request(WRITES, { signal: AbortSignal.timeout(8000) }, look) : look();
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
    /** What the copy says of its beginning (hostlink/first-account.ts). */
    begun: () => inBrowser(false, (s) => s.meta.get(BEGUN)),
    /** What became the account's by itself at a sign-in: kept, for the line that says so and takes it back (null: none, or no more). */
    joined: (next?: Joined | null): Promise<Joined | null> => gate.through(() => inBrowser(next !== undefined, async (s) => { if (next === undefined) return ((await s.meta.get("joined")) as Joined | undefined) ?? null; if (next) s.meta.put(next, "joined"); else s.meta.delete("joined"); return next; })),
    /** …the records written here, as it's asked. */
    mineNow: () => [...copy.rows()].filter(mine).map((r) => r.id),
    /** What was put away as the account `id` was signed out here is back: it's that account's copy, so once it's settled that
     *  nothing in it waits for an answer. First it's kept here, then it isn't kept there. */
    async takeBack(id: string) {
      const l = (await o.away?.of(id)) ?? [];
      if (!l.length) return;
      gate.ask();
      const here = await copy.bring(l.map((x) => x.row as Row));
      await o.away!.back(id, l.filter((x) => here.has(x.id)));
    },
    stop() { history?.stop(); gate.close(); clearTimeout(later); carry.stop(); copy.stop(); chan?.close(); },
  };
}
export type GlobalPart = Awaited<ReturnType<typeof openGlobal>>;
