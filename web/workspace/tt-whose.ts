// What is kept here of a place's files (TimeTravel's versions, by historyOf in agents/notebook-chrome.ts) is kept for the account
// it was made by: whoever has the place here has its own.
import { historiesFor } from "../notebook/stores.js";
import { accountHash } from "../sync-protocol/protocol";
import { inHereAt, ownerNow } from "./signed-in";

/** Seen to before anything under `key` (a history's, or what a place's all begin with) is read, sent or gets another name.
 *  Rejects when it couldn't be: then nothing of it is. */
export async function ours(db: IDBDatabase, key: string): Promise<void> {
  const of = /^place:.+?:(?=\/|$)/s.exec(key)?.[0], id = ownerNow();
  if (of) await historiesFor(db, of, id ? await accountHash(id) : "", inHereAt);
}
