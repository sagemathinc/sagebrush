// An agent's versions of a board, kept in the board's own TimeTravel (api.ts BOARD_HISTORY_HOOK), from a page that doesn't
// show the board (the Agents page: a chunk of its own, agents/board-versions.js, fetched when an agent first changes a
// board). The history is opened for one write and closed after it; the board's own page hears of its versions as of any
// other tab's, and waits for them before it records the change it is shown (page.ts versionsSettled).
import { BoardHistory, versionText, type HistoryModule } from "./history";
import { cleanDoc } from "./doc";
import type { AuthoredHistory } from "../workspace/api";

/** The name in this browser of the document a board shows, which its history is kept under, by its key `k` (api.ts
 * BOARD_KEYS.document): the one its page made, or one made here as the page makes it (page.ts documentId), for the page
 * to find. */
export function boardDocumentId(k: string): string {
  const had = localStorage.getItem(k);
  if (had && /^[0-9a-f]{32}$/.test(had)) return had;
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  localStorage.setItem(k, id);
  return id;
}

export type BoardVersionsDeps = {
  /** the history's classes (the page's sagebrush-history.js) */
  mod: HistoryModule;
  /** where this browser keeps the name of the document the board shows (BOARD_KEYS.document) */
  key: string;
  /** boards' TimeTravel's database ("sagebrush-board-history") */
  db: IDBDatabase;
  IdbPatchStore: new (db: IDBDatabase, id: string, opts: { followPhase: true }) => unknown;
};

/** The board `ref`'s TimeTravel, for one write of an agent's. */
export async function openBoardVersions(ref: string, d: BoardVersionsDeps): Promise<AuthoredHistory> {
  const id = boardDocumentId(d.key);
  const h = await new BoardHistory(d.mod, new d.IdbPatchStore(d.db, `board:local:${ref}:${id}`, { followPhase: true })).init();
  // (as the board's page reads it: what it keeps as versions too)
  const read = (doc: unknown) => cleanDoc(JSON.parse(JSON.stringify(doc)));
  return {
    async keep(doc, meta) {
      // (another document in its place meanwhile, New board or Open…: that history went with the one before)
      if (boardDocumentId(d.key) !== id) throw new Error("the board was replaced by another meanwhile");
      await h.keep(read(doc), meta);
    },
    same: (a, b) => versionText(read(a)) === versionText(read(b)),
    close: () => h.close(),
  };
}
