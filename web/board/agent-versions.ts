// An agent's versions of a board, kept in the board's own TimeTravel (api.ts BOARD_HISTORY_HOOK), from a page that doesn't
// show the board (the Agents page: a chunk of its own, agents/board-versions.js, fetched when an agent first changes a
// board). The history is opened for one write and closed after it; the board's own page hears of its versions as of any
// other tab's, and waits for them before it records the change it is shown (page.ts versionsSettled).
import { BoardHistory, versionText, type HistoryModule } from "./history";
import { cleanDoc, formatError, isBoard } from "./doc";
import { Images, keepInBrowser, nameOf } from "./images";
import type { BoardAuthoredHistory } from "../workspace/api";

/** The name in this browser of the document a board shows, which its history is kept under, by its key `k` (api.ts
 * BOARD_KEYS.document), if it has one. */
const documentNamed = (k: string): string | null => { const had = localStorage.getItem(k); return had && /^[0-9a-f]{32}$/.test(had) ? had : null; };

/** The pictures a document carries, named as the board's page names them; `kept`: each in this browser's store before the
 *  document says only its name, or an error, as a version without its bytes couldn't show it again. */
class Pictures extends Images {
  constructor(private kept: boolean) { super(); }
  override async put(blob: Blob): Promise<string> {
    const name = await nameOf(blob);
    if (this.kept && !(await keepInBrowser(blob, name))) throw new Error("a picture in it couldn't be kept in this browser");
    return name;
  }
}

export type BoardVersionsDeps = {
  /** the history's classes (the page's sagebrush-history.js) */
  mod: HistoryModule;
  /** where this browser keeps the name of the document the board shows (BOARD_KEYS.document) */
  key: string;
  /** boards' TimeTravel's database ("sagebrush-board-history") */
  db: IDBDatabase;
  IdbPatchStore: new (db: IDBDatabase, id: string, opts: { followPhase: true }) => object;
};

/** The board `ref`'s TimeTravel, for one write of an agent's. */
export async function openBoardVersions(ref: string, d: BoardVersionsDeps): Promise<BoardAuthoredHistory> {
  // (its document's name: the one its page made, or one made here as the page makes it (page.ts documentId), kept with
  // the first version, for the page to find)
  const named = documentNamed(d.key), id = named ?? [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const store = new d.IdbPatchStore(d.db, `board:local:${ref}:${id}`, { followPhase: true });
  const h = await new BoardHistory(d.mod, store).init();
  let fresh = named === null;
  // (as the board's page reads it, and keeps it as versions: a picture carried in it kept in this browser under its
  // content's name, and only named in the version)
  const read = async (doc: unknown, kept: boolean) => { const b = cleanDoc(JSON.parse(JSON.stringify(doc))); await new Pictures(kept).absorb(b); return b; };
  return {
    store,
    async keep(doc, meta) {
      const b = await read(doc, true), now = documentNamed(d.key);
      // (another document in its place meanwhile, New board or Open…, or none: that history went with the one before)
      if (now !== (fresh ? null : id)) throw new Error("the board was replaced by another meanwhile");
      if (fresh) { localStorage.setItem(d.key, id); fresh = false; }
      await h.keep(b, meta);
    },
    same: async (a, b) => versionText(await read(a, false)) === versionText(await read(b, false)),
    unread: (doc) => (isBoard(doc) ? formatError(doc) : "a board is {nodes: [...]}, or {pages: [...]} of those"),
    caughtUp: () => h.caughtUp(),
    close() { h.close(); },
  };
}
