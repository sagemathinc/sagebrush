// The global memory's and board's part of the page (/agents/global.js, loaded by page/global.ts): the copy, what carries it to the
// person's hosts, and what answers the window and the agents.
import { signKey } from "../../workspace/hostlink/sign-key";
import { inOrder, isSigned, type Rec } from "../../../host/src/global/records";
import { openBoard } from "./board";
import { openCarry } from "../../../host/src/global/carry";
import { openCopy } from "./copy";
import { browserDb } from "./db";
import { openNotes } from "./notes";
import { openServe } from "./serve";
import { openTogether } from "./together";
import { openTools } from "./tools";

export async function openGlobal() {
  const db = browserDb(), chan = typeof BroadcastChannel === "function" ? new BroadcastChannel("sagebrush-global") : null;
  // (another tab's writes that come while this one still reads: read after)
  const early: [string[], unknown?][] = [];
  let heard = (ids: string[], went?: unknown) => { early.push([ids, went]); }, last: Promise<unknown> = Promise.resolve();
  if (chan) chan.onmessage = (e) => { if (Array.isArray(e.data)) heard(e.data.filter((x) => typeof x === "string")); else if (e.data?.went) heard([], e.data.went); };
  const copy = await openCopy({ db, signer: signKey, tell: (ids, went) => chan?.postMessage(went ? { went } : ids) });
  // (one after another, as they were told)
  heard = (ids, went) => { last = last.then(async () => { const l = ids.length ? await db.get(ids) : []; copy.heard(l, ids, l.length < ids.length ? await db.went() : undefined, went); }).catch(() => {}); };
  for (const x of early) heard(...x);
  const notes = openNotes(copy), carry = openCarry(copy), board = await openBoard(copy, notes, { peers: carry.peers, flush: carry.flush, told: db.told });
  return {
    copy, notes, board, carry, together: openTogether(copy), call: openServe(notes, board), tools: openTools(notes, board),
    /** whether something here was written in this browser (not what it says of its hosts by itself) */
    writtenHere: () => [...copy.rows()].some((r) => !r.from && r.rec.kind !== "host"),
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
