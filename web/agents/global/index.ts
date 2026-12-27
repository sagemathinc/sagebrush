// The global memory's and board's part of the page (/agents/global.js, loaded by page/global.ts): the copy, what carries it to the
// person's hosts, and what answers the window and the agents.
import { signKey } from "../../workspace/hostlink/sign-key";
import { isSigned } from "../../../host/src/global/records";
import { openBoard } from "./board";
import { openCarry } from "../../../host/src/global/carry";
import { openCopy } from "./copy";
import { browserDb } from "./db";
import { type History, keyOf, openHistory } from "./history";
import { openMarks } from "./marks";
import { openNotes } from "./notes";
import { openOrders } from "./orders";
import { openOutside } from "./outside";
import { openProjects } from "./projects";
import { openServe } from "./serve";
import { openTogether } from "./together";
import { openTools } from "./tools";
import { findBookmark } from "../../../host/src/tools/find-bookmark";
import { seenIn } from "../../../host/src/global/marks";

export async function openGlobal(theirs?: () => string[]) {
  const db = browserDb(), chan = typeof BroadcastChannel === "function" ? new BroadcastChannel("sagebrush-global") : null;
  // (another tab's writes that come while this one still reads: read after)
  const early: string[] = [];
  let heard = (ids: string[]) => { early.push(...ids); };
  if (chan) chan.onmessage = (e) => { if (Array.isArray(e.data)) heard(e.data.filter((x) => typeof x === "string")); };
  const copy = await openCopy({ db, signer: signKey, theirs, tell: (ids) => chan?.postMessage(ids) });
  heard = (ids) => void db.get(ids).then((l) => copy.heard(l), () => {});
  if (early.length) heard(early);
  const notes = openNotes(copy), carry = openCarry(copy), board = await openBoard(copy, notes, { peers: carry.peers, flush: carry.flush, told: db.told });
  const marks = openMarks(copy);
  let history: History | null = null;
  return {
    copy, notes, board, carry, projects: openProjects(copy), orders: openOrders(copy), marks, /** what they opened; `name`: what this browser is called there */ historyOf: (name: string) => (history ??= openHistory(copy, { name })), together: openTogether(copy), outside: openOutside(copy), call: openServe(notes, board), tools: openTools(notes, board, (a) => findBookmark(a, { marks: marks.all(), seen: history?.all() ?? seenIn(copy.all(), Date.now(), keyOf) })),
    /** whether something here was written in this browser (not what it says of its hosts by itself, nor how its list
     *  is sorted, which has nothing to read and is worth no question) */
    writtenHere: () => [...copy.rows()].some((r) => !r.from && r.rec.kind !== "host" && r.rec.kind !== "order"),
    /** …how many notes, posts and bookmarks, and the words of each: what's signed as the person's first (their yes makes that their
     *  word), and the newest first. */
    here() {
      const l = [...copy.rows()].map((r) => ({ from: r.from, at: r.since ?? r.got, ...r.rec })).filter((r) => !r.from && (r.kind === "note" || r.kind === "post")).sort((a, b) => Number(isSigned(b.by)) - Number(isSigned(a.by)) || b.at - a.at);
      const each = new Map<string, (typeof l)[number]>();
      for (const r of l) { const k = `${r.of} ${r.data.post ?? ""}`; if (!each.has(k)) each.set(k, r); }
      const all = [...each.values()], notes = all.filter((r) => r.kind === "note").length;
      return { notes, posts: all.length - notes, projects: [...openProjects(copy).all().values()].map((p) => p.name), bookmarks: marks.all().length, words: all.map((r) => (r.kind === "note" ? String(r.data.description) : [r.data.title, String(r.data.text).trim()].filter(Boolean).join(": "))) };
    },
    /** The person says that what was written here is theirs: also what a key this browser had before signed. */
    async keepAsMine() { for (const key of new Set([...copy.rows()].filter((r) => !r.from && isSigned(r.rec.by)).map((r) => (r.rec.by as { key: string }).key))) if (key !== copy.key) await copy.vouch(key, true); },
    stop() { history?.stop(); carry.stop(); copy.stop(); chan?.close(); },
  };
}
export type GlobalPart = Awaited<ReturnType<typeof openGlobal>>;
