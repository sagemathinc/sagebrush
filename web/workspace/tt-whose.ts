// What is kept here of a place's files (TimeTravel's versions, by historyOf in agents/notebook-chrome.ts) is kept for the account
// it was made by: each has its own history of a file, by a name with that account in it (notebook/stores.js).
import { historiesOf, historyOfAccount, settleHistory } from "../notebook/stores.js";
import { accountHash } from "../sync-protocol/protocol";
import { ownerNow, whoMade } from "./signed-in";
import { kindOf } from "./tt-store";

/** An account as the names have it ("": nobody signed in). */
export const hashOf = async (who: string | null): Promise<string> => (who ? accountHash(who) : "");
// (both in the site's folder, and what asks for them is in agents/)
const SITE = new URL("../", import.meta.url), site = (name: string) => import(/* @vite-ignore */ new URL(name, SITE).href);
const TEXT = { primaryKeys: ["type"], stringCols: ["text"] };
/** history.js parted, for the kind of file it is. */
const parted = async (id: string, ...a: [any[], Map<string, string | null>, string[]]) => {
  const kind = kindOf(id);
  return (await site("sagebrush-history.js")).parted(...a, kind === "notebook" ? undefined : kind === "board" ? (await site("sagebrush-tt.js")).BOARD.schema : TEXT);
};
/** The name of `who`'s history of a file, once what is kept of it with no account named has gone to those it's of. */
export async function settled(db: IDBDatabase, id: string, who: string | null): Promise<string> {
  const w = await hashOf(who);
  // (nobody's yet is theirs only while they are in)
  await settleHistory(db, id, () => (ownerNow() === who ? w : ""), whoMade, (...a) => parted(id, ...a));
  return historyOfAccount(w, id);
}
/** The same for all under `id` (a place's, `place:<place>:`). */
export async function settledUnder(db: IDBDatabase, id: string, who: string | null): Promise<void> {
  for (const x of new Set((await historiesOf(db, id, true)).map((h) => h.id))) await settled(db, x, who);
}
