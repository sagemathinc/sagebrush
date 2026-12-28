// What keeps a text file's history and shows it: the bundle text-history.ts fetches (/agents/timetravel.js, and
// /sagebrush-latex-timetravel.js for the LaTeX editor).
import { IdbPatchStore, onHistoryRefused, openBoardHistoryDb, openHistoryDb, renamedHistory } from "../notebook/stores.js";
import { lf } from "../workspace/line-ends";
import { TextLog, type HistoryModule } from "./log";
import type { Bundle, By, Change, Had, Keeper, TextHistoryOptions } from "./text-history";

export { moreMenu } from "./menu";
export { ownHistory } from "./own-files";

type Is<T extends Bundle> = T;
export type This = Is<typeof import("./main")>;
const SITE = new URL(/\/agents\/[^/]*$/.test(import.meta.url) ? "../" : "./", import.meta.url);

/** One history, open, and what shows it. */
type Kept = {
  typed(text: string, base: string, at: number, baseAt: number): Promise<void>;
  came(text: string, base: string, by: By, at: number, baseAt: number, asked?: number): Promise<void>;
  show(on: boolean, text: string | null, at: number): Promise<void>;
  close(): Promise<void>;
};
/** What keeps the versions of what a view has open (text-history.ts): each change in turn, as it happened. */
export function keeper(o: TextHistoryOptions, ready: Promise<unknown>, show: (on: boolean) => unknown, shut: () => boolean, /** (another in its place, for a test) */ open = keep): Keeper {
  let placed = false, kept: Promise<Kept | null> | null = null;
  const load = () => (kept ??= (async () => {
    const key = await o.key();
    if (key === null) return null;
    placed = key.startsWith("of:");
    return open(key, o, show);
  })().catch((e) => { console.warn("history:", e); kept = null; throw e; }));
  const leave = async () => {
    const k = await kept?.catch(() => null);
    kept = null;
    if (shut()) await k?.show(false, "", 0);
    await k?.close();
  };
  // (what isn't a version yet: they stay here, in order, where the history can't be opened now. `at`: the text those before them
  //  came to, `tail`: the one they come to)
  const waiting: (Change & { other?: boolean })[] = [];
  let at = "", tail: string | null = null;
  // (a text's line ends are "\n", as its editor shows them, whoever wrote it)
  const shown = o.board || o.space ? (t: string) => t : lf;
  const made = (e: Change, before: string) => { const base = e.base ?? before; return [base, base.slice(0, e.from) + e.insert + base.slice(e.to)] as const; };
  const drain = async () => {
    for (let e; (e = waiting[0]); ) {
      const [base, text] = made(e, at);
      // (another file: none of this is a change to the one before, and its own versions are its history's)
      if (e.by) e.other ??= await Promise.resolve(o.another?.(leave)).then((x) => !!x, () => true);
      const k = e.other ? null : await load();
      waiting.shift(); at = text;
      if (k && (e.its || !placed)) try { await (e.by ? k.came(shown(text), shown(base), (await e.by) ?? { elsewhere: true }, e.at, e.baseAt, e.asked) : k.typed(shown(text), shown(base), e.at, e.baseAt)); } catch (x) { console.warn("history:", x); }
    }
    tail = null;
  };
  // (one at a time, in the order they happened)
  let turn: Promise<unknown> = ready;
  const then = <T>(f: () => Promise<T>): Promise<T> => { const p = turn.then(f); turn = p.catch(() => {}); return p; };
  return {
    take(l) {
      for (const e of l) { const text = made(e, tail ?? at)[1]; if (e.base !== null && e.base === tail) e.base = null; waiting.push(e); tail = text; }
      if (l.length) void then(drain).catch(() => {});
    },
    show: (on, text, at, still) => then(async () => { await drain(); const k = await load(); if (still()) await k?.show(on, text === null ? null : shown(text), at); }),
    close: () => then(async () => { try { await drain(); } finally { await (await kept?.catch(() => null))?.close(); } }),
  };
}

async function keep(key: string, o: TextHistoryOptions, show: (on: boolean) => unknown): Promise<Kept> {
  const shows = () => import(/* @vite-ignore */ new URL("sagebrush-tt.js", SITE).href) as Promise<typeof import("./view")>;
  // (a board's: in the board page's own database, as it keeps them)
  const [mod, db, form] = await Promise.all([import(/* @vite-ignore */ new URL("sagebrush-history.js", SITE).href) as Promise<HistoryModule>, o.board ? openBoardHistoryDb() : openHistoryDb(), o.board || o.space ? shows().then((m) => (o.board ? m.BOARD : m.SPACE)) : undefined]);
  let why = db ? "" : "TimeTravel needs this browser's storage, which is not available here.";
  // (what a refused version says, while TimeTravel is shown: notebook/stores.js)
  const off = onHistoryRefused((w: string) => { why = w; view?.draw(); });
  const read = () => new TextLog(mod, new IdbPatchStore(db, key, { followPhase: true }), form).init();
  let log = await read().catch((e) => { if (form || !/primary key/.test(String(e))) throw e; return null; });
  // (a notebook's, brought under a text file's name before the two were kept apart: beside it from now on, stores.js renamedHistory)
  if (!log || (log.head() === null && log.versions().length)) {
    await log?.close();
    await new IdbPatchStore(db, key).renameTo(renamedHistory(".ipynb", ".ipynb", key), "beside");
    log = await read();
  }
  // (the panel is a bundle of its own, sagebrush-tt.js: a file nobody looks back in needs none of it)
  let view: ReturnType<typeof import("./view").panel> | null = null, over = false;
  const panel = async () => {
    const m = await shows();
    if (!over) view ??= m.panel(log, o, { key, why: () => why || log.problem, close: () => show(false) });
  };
  // (first, what the file had while nobody had it open here: its agents' changes, then the text as it was opened)
  let begun: Promise<void> | null = null, since = 0, after = 0;
  const had = async (): Promise<Had[]> => (await o.had?.(after, since).catch((e) => { console.warn("history:", e); return []; })) ?? [];
  /** How many of `l` the file had before the text that was read, `text`, after it was asked for at `asked`: the first with
   *  that text from then on is it, or it's one written since. */
  const before = (l: Had[], text: string, asked: number) => {
    let i = l.findIndex((e) => e.t >= asked);
    if (i < 0) i = l.length;
    if (l[i - 1]?.stays) i--;
    const n = l.slice(i).findIndex((e) => log.same(e.text, text));
    return n < 0 ? l.length : i + n;
  };
  /** Each text the file had is a version, also one that this view never had: these, in their turn. */
  const take = async (l: Had[]) => { for (const e of l) { await log.had(e.text, e.by); if (e.id !== undefined) after = e.id; } };
  const begin = (text: string, at: number) => (begun ??= (async () => {
    since = at;
    const last = log.versions().at(-1), l = (await o.earlier?.(last?.ms ?? 0).catch(() => [])) ?? [], all = await had(), n = before(all, text, at);
    // (what is open isn't what the file has, and had as it was read: text that was never saved, put back as the page loaded again)
    const now = n === all.length ? all.find((e) => !e.id && e.t <= at) : undefined, first = n < all.length || now ? all.slice(0, n) : [];
    // (those made since it was opened: they come here too, each in its turn. The copy this browser had of it: none of its own
    //  where it's known already, and nobody's change where it's the first)
    for (const e of l) if ((e.by.at <= at || first.some((x) => x.by.author && x.by.at === e.by.at && x.text === e.text)) && (!e.copy || !log.has(e.text))) await log.came(e.text, e.copy && log.head() === null ? { at: e.by.at } : e.by, at);
    after = first.reduce((n, e) => e.id ?? n, after);
    await log.begin((now ?? { text }).text, (await Promise.resolve(o.who?.((now ?? { text }).text)).catch(() => null)) ?? null, now?.by.at ?? at);
    if (now) await log.typed(text, now.text, at);
  })().catch((e) => console.warn("history:", e)));
  return {
    async typed(text, base, at, baseAt) { await begin(base, baseAt); await log.typed(text, base, at); },
    async came(text, base, by, at, baseAt, asked = at) {
      const as = log.same(text, base);
      // (written, and as it was all along: no reason to begin a history)
      if (as && !begun) { since = baseAt; if ((await had()).every((e) => log.same(e.text, base))) return; }
      await begin(base, baseAt);
      const l = await had();
      if (as) return take(l);
      await take(l.slice(0, before(l, text, asked)));
      await log.had(text, by, at);
    },
    async show(on, text, at) { if (on) await Promise.all([(async () => { if (text !== null) { await begin(text, at); await take(await had()); } })(), panel()]); view?.show(on); },
    async close() { over = true; if (begun) await take(await had()); off(); view?.close(); await log.close(); db?.close(); },
  };
}
