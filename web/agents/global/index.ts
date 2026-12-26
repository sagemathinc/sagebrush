// The global memory's and board's part of the page (/agents/global.js, loaded by page/global.ts): the copy, what carries it to the
// person's hosts, and what answers the window and the agents.
import { signKey } from "../../workspace/hostlink/sign-key";
import { isSigned } from "../../../host/src/global/records";
import { openBoard } from "./board";
import { openCarry } from "./carry";
import { openCopy } from "./copy";
import { browserDb } from "./db";
import { openNotes } from "./notes";
import { openServe } from "./serve";
import { openTools } from "./tools";

export async function openGlobal() {
  const db = browserDb(), chan = typeof BroadcastChannel === "function" ? new BroadcastChannel("sagebrush-global") : null;
  // (another tab's writes that come while this one still reads: read after)
  const early: string[] = [];
  let heard = (ids: string[]) => { early.push(...ids); };
  if (chan) chan.onmessage = (e) => { if (Array.isArray(e.data)) heard(e.data.filter((x) => typeof x === "string")); };
  const copy = await openCopy({ db, signer: signKey, tell: (ids) => chan?.postMessage(ids) });
  heard = (ids) => void db.get(ids).then((l) => copy.heard(l), () => {});
  if (early.length) heard(early);
  const notes = openNotes(copy), carry = openCarry(copy), board = await openBoard(copy, notes, { peers: carry.peers, flush: carry.flush, told: db.told });
  return {
    copy, notes, board, carry, call: openServe(notes, board), tools: openTools(notes, board),
    /** whether something here was written in this browser */
    writtenHere: () => [...copy.rows()].some((r) => !r.from),
    /** The person says that what was written here is theirs: also what a key this browser had before signed. */
    async keepAsMine() { for (const key of new Set([...copy.rows()].filter((r) => !r.from && isSigned(r.rec.by)).map((r) => (r.rec.by as { key: string }).key))) if (key !== copy.key) await copy.vouch(key, true); },
    stop() { carry.stop(); copy.stop(); chan?.close(); },
  };
}
export type GlobalPart = Awaited<ReturnType<typeof openGlobal>>;
