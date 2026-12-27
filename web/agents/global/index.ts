// The global memory's and board's part of the page (/agents/global.js, loaded by page/global.ts): the copy, what carries it to the
// person's hosts, and what answers the window and the agents.
import { signKey } from "../../workspace/hostlink/sign-key";
import { COPY_ASK, COPY_WHOSE, copyOf } from "../../workspace/hostlink/sign-out";
import { check, inOrder, isSigned, type Rec } from "../../../host/src/global/records";
import { openBoard } from "./board";
import { openCarry } from "../../../host/src/global/carry";
import { openCopy } from "./copy";
import { browserDb } from "./db";
import { openNotes } from "./notes";
import { openServe } from "./serve";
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
function beginIn(db: ReturnType<typeof browserDb>): Promise<() => void> {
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
const mine = (r: { from?: string; rec: Rec }) => !r.from && r.rec.kind !== "host";

export async function openGlobal() {
  const db = browserDb(), chan = typeof BroadcastChannel === "function" ? new BroadcastChannel("sagebrush-global") : null;
  // (another tab's writes that come while this one still reads: read after)
  const early: [string[], unknown?][] = [];
  let heard = (ids: string[], went?: unknown) => { early.push([ids, went]); }, last: Promise<unknown> = Promise.resolve();
  if (chan) chan.onmessage = (e) => { if (Array.isArray(e.data)) heard(e.data.filter((x) => typeof x === "string")); else if (e.data?.went) heard([], e.data.went); };
  const copy = await openCopy({ db, signer: signKey, tell: (ids, went) => chan?.postMessage(went ? { went } : ids), begin: () => beginIn(db) });
  // (one after another, as they were told)
  heard = (ids, went) => { last = last.then(async () => copy.heard(ids.length ? await db.get(ids) : [], went)).catch(() => {}); };
  for (const x of early) heard(...x);
  const notes = openNotes(copy), carry = openCarry(copy), board = await openBoard(copy, notes, { peers: carry.peers, flush: carry.flush, told: db.told });
  return {
    copy, notes, board, carry, together: openTogether(copy), call: openServe(notes, board), tools: openTools(notes, board),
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
        none();
        return false;
      };
      return locks ? await locks.request(WRITES, { signal: AbortSignal.timeout(8000) }, look) : look();
    },
    /** …how many notes and posts, and the words of each: what's signed as the person's first (their yes makes that their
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
      return { notes, posts: all.length - notes, words: all.map((r) => (r.kind === "note" ? String(r.data.description) : [r.data.title, String(r.data.text).trim()].filter(Boolean).join(": "))) };
    },
    /** The person says that what was written here is theirs: also what a key this browser had before signed. */
    async keepAsMine() { for (const key of new Set([...copy.rows()].filter((r) => !r.from && isSigned(r.rec.by)).map((r) => (r.rec.by as { key: string }).key))) if (key !== copy.key) await copy.vouch(key, true); },
    stop() { carry.stop(); copy.stop(); chan?.close(); },
  };
}
export type GlobalPart = Awaited<ReturnType<typeof openGlobal>>;
