// What keeps a text file's history and shows it: the bundle text-history.ts fetches (/agents/timetravel.js, and
// /sagebrush-latex-timetravel.js for the LaTeX editor).
import { IdbPatchStore, onHistoryRefused, openBoardHistoryDb, openHistoryDb } from "../notebook/stores.js";
import { TextLog, type HistoryModule } from "./log";
import type { By, TextHistoryOptions } from "./text-history";

export { moreMenu } from "./menu";
export { ownHistory } from "./own-files";

export type Kept = {
  typed(text: string, base: string): Promise<void>;
  came(text: string, base: string, by: By): Promise<void>;
  show(on: boolean, text: string): Promise<void>;
  close(): Promise<void>;
};
const SITE = new URL(/\/agents\/[^/]*$/.test(import.meta.url) ? "../" : "./", import.meta.url);

export async function keep(key: string, o: TextHistoryOptions, show: (on: boolean) => unknown): Promise<Kept> {
  const shows = () => import(/* @vite-ignore */ new URL("sagebrush-tt.js", SITE).href) as Promise<typeof import("./view")>;
  // (a board's: in the board page's own database, as it keeps them)
  const [mod, db, form] = await Promise.all([import(/* @vite-ignore */ new URL("sagebrush-history.js", SITE).href) as Promise<HistoryModule>, o.board ? openBoardHistoryDb() : openHistoryDb(), o.board ? shows().then((m) => m.BOARD) : undefined]);
  let why = db ? "" : "TimeTravel needs this browser's storage, which is not available here.";
  // (what a refused version says, while TimeTravel is shown: notebook/stores.js)
  const off = onHistoryRefused((w: string) => { why = w; view?.draw(); });
  const log = await new TextLog(mod, new IdbPatchStore(db, key, { followPhase: true }), form).init();
  // (the panel is a bundle of its own, sagebrush-tt.js: a file nobody looks back in needs none of it)
  let view: ReturnType<typeof import("./view").panel> | null = null, over = false;
  const panel = async () => {
    const m = await shows();
    if (!over) view ??= m.panel(log, o, { key, why: () => why || log.problem, close: () => show(false) });
  };
  // (first, what the file had while nobody had it open here: its agents' changes, then the text as it was opened)
  let begun: Promise<void> | null = null;
  const begin = (text: string) => (begun ??= (async () => {
    const last = log.versions().at(-1);
    for (const e of (await o.earlier?.(last?.ms ?? 0).catch(() => [])) ?? []) await log.came(e.text, e.by);
    await log.begin(text, (await Promise.resolve(o.who?.(text)).catch(() => null)) ?? null);
  })().catch((e) => console.warn("history:", e)));
  return {
    async typed(text, base) { await begin(base); await log.typed(text, base); },
    async came(text, base, by) { await begin(base); await log.came(text, by); },
    async show(on, text) { if (on) await Promise.all([begin(text), panel()]); view?.show(on); },
    async close() { over = true; off(); view?.close(); await log.close(); db?.close(); },
  };
}
