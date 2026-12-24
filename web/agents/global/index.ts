// The global memory's and board's part of the page (/agents/global.js, loaded by page/global.ts): the copy, what carries it to the
// person's hosts, and what answers the windows.
import { signKey } from "../../workspace/hostlink/sign-key";
import { openBoard } from "./board";
import { openCarry } from "./carry";
import { openCopy } from "./copy";
import { browserDb } from "./db";
import { openNotes } from "./notes";
import { openServe } from "./serve";

export async function openGlobal() {
  const db = browserDb(), chan = typeof BroadcastChannel === "function" ? new BroadcastChannel("sagebrush-global") : null;
  // (another tab's writes that come while this one still reads: read after)
  const early: string[] = [];
  let heard = (ids: string[]) => { early.push(...ids); };
  if (chan) chan.onmessage = (e) => { if (Array.isArray(e.data)) heard(e.data.filter((x) => typeof x === "string")); };
  const copy = await openCopy({ db, signer: signKey, tell: (ids) => chan?.postMessage(ids) });
  heard = (ids) => void db.get(ids).then((l) => copy.heard(l), () => {});
  if (early.length) heard(early);
  const notes = openNotes(copy), carry = openCarry(copy), board = openBoard(copy, notes, { peers: carry.peers, flush: carry.flush });
  return { copy, notes, board, carry, call: openServe(notes, board), stop() { carry.stop(); copy.stop(); chan?.close(); } };
}
export type GlobalPart = Awaited<ReturnType<typeof openGlobal>>;
