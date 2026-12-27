// The global memory's and board's part of the page (/agents/global.js, loaded by page/global.ts): the copy, what carries it to the
// person's hosts, and what answers the window and the agents.
import { type SignKey, signKey } from "../../workspace/hostlink/sign-key";
import { inOrder, isSigned, type Rec } from "../../../host/src/global/records";
import { openBoard } from "./board";
import { openCarry, type Peer, type Reply } from "../../../host/src/global/carry";
import { openCopy } from "./copy";
import { inBrowser, newPageId } from "./db";
import { openGate } from "./gate";
import { openNotes } from "./notes";
import { openServe } from "./serve";
import { storedIn, type Use } from "./stored";
import { openTogether } from "./together";
import { openTools } from "./tools";

/** What it's made of: the browser's own, but for the tests. `told`: it's over for good (gate.ts), so it's to be opened anew. */
export type PartOptions = { use: Use; newId: () => string; signer: () => Promise<SignKey>; chan: Pick<BroadcastChannel, "postMessage" | "close" | "onmessage"> | null; told?: () => void };
export const openGlobal = (told?: () => void) => openPart({ use: inBrowser, newId: newPageId, signer: signKey, chan: typeof BroadcastChannel === "function" ? new BroadcastChannel("sagebrush-global") : null, told });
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
  const copy = await openCopy({ db, signer, tell, gate }).catch((e) => { gate.close(); chan?.close(); throw e; });
  const notes = openNotes(copy), carry = openCarry(copy), board = await openBoard(copy, notes, { peers: carry.peers, flush: carry.flush, told: db.told, tell: () => tell([]) });
  // (what can't be read now is read by and by: it's not certain who is signed in for a moment, say, and then it is)
  let later: ReturnType<typeof setTimeout> | undefined, wait = 1000;
  heard = (ids, afresh) => { copy.heard(ids, afresh).then(() => { wait = 1000; return board.heard(); }, () => { if (gate.over()) return; clearTimeout(later); later = setTimeout(() => heard([], true), wait); wait = Math.min(2 * wait, 60_000); }); };
  for (const x of early) heard(...x);
  const serve = openServe(notes, board), tools = openTools(notes, board);
  return {
    /** whether it may be used now; for good not: it's opened anew */
    open: gate.open, over: gate.over,
    copy, notes, board, together: openTogether(copy),
    carry: { ...carry, met: (p: Peer) => carry.met(host(p)) },
    call: (method: string, p?: unknown): Promise<Reply> => gate.through(() => serve(method, p)).catch((e) => ({ error: { code: -32603, message: `it couldn't be done in this browser: ${(e as Error).message}` } })),
    tools: { ...tools, call: (...a: Parameters<typeof tools.call>) => gate.through(() => tools.call(...a)), started: (...a: Parameters<typeof tools.started>) => gate.open() && tools.started(...a) },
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
    stop() { gate.close(); clearTimeout(later); carry.stop(); copy.stop(); chan?.close(); },
  };
}
export type GlobalPart = Awaited<ReturnType<typeof openGlobal>>;
