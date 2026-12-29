// The reader's own files, for a shared collection's page (view.ts, book links B1): the workspace, in a chunk of its own
// (/sagebrush-share-copy.js), fetched only when the reader's first edit makes a copy, or a copy is there to open. The
// page itself stays as small as before for a reader who only reads and runs.
// It follows who is signed in here (account.ts): `page` is what the page does as it lets go of the files.
import { followFiles, type OpenFiles } from "../workspace/account";
import { Workspace, WorkspaceError } from "../workspace/api";
import { filesBound, filesLocked, LOCKED_WHY, othersHere, othersSince, OTHERS_WHY, seenThen } from "../workspace/signed-in";
/** Whether another account than the files' was in since the page was loaded: this chunk may come much later than that, and
 *  what was typed before it can't be told from what is typed now. */
const others = (seen: string | null) => { const of = filesBound(); return othersHere() || (of !== null && othersSince(seenThen(seen), of)); };
/** `seen`: the page's own seenAtLoad. */
export async function openWorkspace(page?: OpenFiles & { seen: string | null }): Promise<Workspace> {
  const ws = await Workspace.open();
  // (signed out while they were opening: as if it had been before, and they may be asked for again. The page isn't loaded
  //  again for it: until they are open it has nothing of them, and what is typed in it would go)
  const why = filesLocked() ? LOCKED_WHY : (page ? others(page.seen) : othersHere()) ? OTHERS_WHY : "";
  if (why === OTHERS_WHY) page?.close(why);
  if (why) { ws.letGo(why); throw new WorkspaceError("locked", why); }
  followFiles({ ...page, others: () => ws.others, close(why) { page?.close(why); ws.letGo(why); } });
  return ws;
}
export * from "./notebook-copy";
