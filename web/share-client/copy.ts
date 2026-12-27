// The reader's own files, for a shared collection's page (view.ts, book links B1): the workspace, in a chunk of its own
// (/sagebrush-share-copy.js), fetched only when the reader's first edit makes a copy, or a copy is there to open. The
// page itself stays as small as before for a reader who only reads and runs.
// It follows who is signed in here (account.ts): `page` is what the page does as it lets go of the files.
import { followFiles, type OpenFiles } from "../workspace/account";
import { Workspace } from "../workspace/api";
export async function openWorkspace(page?: OpenFiles): Promise<Workspace> {
  followFiles();
  const ws = await Workspace.open();
  followFiles({ ...page, others: () => ws.others, close(why) { page?.close(why); ws.letGo(why); } });
  return ws;
}
