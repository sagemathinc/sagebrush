/** What a page's notebook sync is told by the notebooks open in it, as index.html's are (journal.js DOC_SYNC): one was
 *  saved, one hasn't arrived yet. */
export type DocTell = { saved: (id: string) => void; pull: (id: string) => void };
let on!: (t: DocTell) => void;
/** Once notebooks' contents sync on this page (page-sync.ts), if they ever do. */
export const docTell = new Promise<DocTell>((r) => { on = r; });
export const docsSyncHere = (t: DocTell) => on(t);
