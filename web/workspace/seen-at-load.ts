// Which account was in here last as this page was loaded, by the number of that change (signed-in.ts): kept at once by a
// page whose files are opened by a chunk that comes much later (share-client/copy.ts), which is told it. Apart from
// signed-in.ts, for such a page is small.
export const COUNT_KEY = "sagebrush-signed-in-count";
export const seenAtLoad: string | null = (() => { try { return localStorage.getItem(COUNT_KEY); } catch { return null; } })();
