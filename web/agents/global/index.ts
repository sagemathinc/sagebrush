// The global memory's and board's part of the page (/agents/global.js, loaded by page/global.ts): the copy, what carries it to the
// person's hosts, and what answers the window and the agents.
import { signKey } from "../../workspace/hostlink/sign-key";
import { COPY_ASK, COPY_WHOSE, copyWaits } from "../../workspace/hostlink/sign-out";
import { check, inOrder, isSigned, type Rec } from "../../../host/src/global/records";
import { openBoard } from "./board";
import { openCarry } from "./carry";
import { openCopy } from "./copy";
import { browserDb } from "./db";
import { openNotes } from "./notes";
import { openServe } from "./serve";
import { openTools } from "./tools";

/** Held, shared, by each change from the moment it's asked for (the click) till it's in the storage. */
const WRITES = "sb-global-writes", locks = typeof navigator === "undefined" ? undefined : navigator.locks;
/** When the look began that last found nothing written here before the sign-in: by the clock, by this page's own, and which
 *  page. Set with the lock held, so a change either is in the storage by then or finds this. */
const SETTLED = "sb-global-settled", PAGE = Math.random().toString(36).slice(2), exact = () => performance.timeOrigin + performance.now();
/** …and a change that was asked for before that (its click may still have waited in this page) has them asked after all. */
function askAgain(at: number, own: number) {
  try {
    const [t, t1, page] = (localStorage.getItem(SETTLED) ?? "").split(" "), late = page === PAGE ? Number(t1) - own : Number(t) + 5 - at;
    // (more than a minute: the clock was put back since)
    if (!page || !(late > 0 && late < 60_000) || localStorage.getItem(COPY_WHOSE) !== null) return;
    localStorage.setItem(COPY_WHOSE, "1");
    window.dispatchEvent(new Event(COPY_ASK));
  } catch {}
}
/** (one that waited for the copy to open: when it was asked for, by performance.now) */
let from: number | undefined;
function begin(): Promise<() => void> {
  // (the click's own time: its handler may run, and draw, a while after)
  const ago = Math.max(0, performance.now() - (from ?? (globalThis.event?.timeStamp || Infinity))), at = Date.now() - ago, own = exact() - ago;
  return new Promise((began) => {
    if (!locks) { askAgain(at, own); return began(() => {}); }
    locks.request(WRITES, { mode: "shared" }, () => new Promise<void>((end) => { askAgain(at, own); began(end); })).catch(() => began(() => {}));
  });
}

export async function openGlobal() {
  const db = browserDb(), chan = typeof BroadcastChannel === "function" ? new BroadcastChannel("sagebrush-global") : null;
  // (another tab's writes that come while this one still reads: read after)
  const early: string[] = [];
  let heard = (ids: string[]) => { early.push(...ids); };
  if (chan) chan.onmessage = (e) => { if (Array.isArray(e.data)) heard(e.data.filter((x) => typeof x === "string")); };
  const copy = await openCopy({ db, signer: signKey, tell: (ids) => chan?.postMessage(ids), begin });
  heard = (ids) => void db.get(ids).then((l) => copy.heard(l), () => {});
  if (early.length) heard(early);
  const notes = openNotes(copy), carry = openCarry(copy, undefined, () => !copyWaits()), board = await openBoard(copy, notes, { peers: carry.peers, flush: carry.flush, told: db.told });
  return {
    copy, notes, board, carry, call: openServe(notes, board), tools: openTools(notes, board),
    /** What is called right after this was asked for at `at` (performance.now). */
    since(at: number) { from = at; setTimeout(() => { if (from === at) from = undefined; }, 0); },
    /** whether something here was written in this browser */
    writtenHere: () => [...copy.rows()].some((r) => !r.from),
    /** …as the storage has it once all that was being written as this is asked, in any tab, is in it. `none`: called if
     *  there's nothing, before anything more is written. Throws if it can't be told. */
    async written(none: () => void) {
      const at = `${Date.now()} ${exact()} ${PAGE}`;
      const look = async () => {
        if ((await db.load()).rows.some((r) => !r.from && check(r.rec).ok)) return true;
        try { localStorage.setItem(SETTLED, at); } catch {}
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
