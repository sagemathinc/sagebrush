// What keeps a text file's history and shows it: the bundle text-history.ts fetches (/agents/timetravel.js, and
// /sagebrush-latex-timetravel.js for the LaTeX editor).
import { IdbPatchStore, onHistoryRefused, openBoardHistoryDb, openHistoryDb, renamedHistory } from "../notebook/stores.js";
import { lf } from "../workspace/line-ends";
import { TextLog, type HistoryModule, type Mark } from "./log";
import type { Bundle, By, Change, Had, Keeper, TextHistoryOptions } from "./text-history";

export { moreMenu } from "./menu";
export { lastKept, ownHistory } from "./own-files";

type Is<T extends Bundle> = T;
export type This = Is<typeof import("./main")>;
const SITE = new URL(/\/agents\/[^/]*$/.test(import.meta.url) ? "../" : "./", import.meta.url);

/** One history, open, and what shows it. */
type Kept = {
  /** `next`: when the change after it was typed, if one waits already; `asked`: it's put together with what the file had, asked for then */
  typed(text: string, base: string, at: number, baseAt: number, next?: number, asked?: number, save?: Change["save"]): Promise<void>;
  written?(text: string, base: string, typed: number, when: number, current?: () => Promise<boolean>): Promise<void>;
  came(text: string, base: string, by: By, at: number, baseAt: number, asked?: number, /** put together with what was typed here, which comes next */ both?: boolean): Promise<void>;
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
      if (!k || (!e.its && placed)) continue;
      try {
        if (e.by) await k.came(shown(text), shown(base), (await e.by) ?? { elsewhere: true }, e.at, e.baseAt, e.asked, e.asked !== undefined && !!waiting[0] && !waiting[0].by && waiting[0].asked === e.asked);
        else {
          // A host write can land after another tab cleared the version we made at the keystroke.
          // The workspace's own files already have this information in their list of writes.
          const typed = e.at, save = e.save;
          if (!o.had && save && save.at === undefined) save.done = (when) => {
            void then(async () => { if (await kept === k) await k.written?.(shown(text), shown(base), typed, when, save.current); }).catch((x) => console.warn("history:", x));
          };
          await k.typed(shown(text), shown(base), typed, e.baseAt, waiting[0]?.by ? undefined : waiting[0]?.at, e.asked, e.save);
        }
      } catch (x) { console.warn("history:", x); }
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
    kept: () => then(drain),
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
  // A Clear, in whichever tab, forgets what was before it, and nothing here may bring that back: not what the workspace kept
  // (`after`: its last version by then), nor what this tab still holds. What is written is written only while there was no
  // other Clear (stores.js), and else done again, as from after it.
  let mark: Mark | null = null, held: string | null = null;
  const turn = async (f: (m: Mark) => Promise<unknown>) => {
    for (;;) {
      await log.look();
      const m = log.mark;
      if (m !== mark) { mark = m; held = null; after = m.upTo ?? 0; since = m.upTo === undefined ? m.at : 0; }
      await f(m);
      if (log.mark === m) return;
    }
  };
  const had = async (after0 = after, since0 = since): Promise<Had[]> => (await o.had?.(after0, since0).catch((e) => { console.warn("history:", e); return []; })) ?? [];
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
  const take = async (l: Had[], m: Mark) => { for (const e of l) { await log.had(e.text, e.by, undefined, m); if (e.id !== undefined) after = e.id; } };
  /** …and a change told of only after that isn't one more: read from `asked` on, and taken already. (Had again since, it's still to be taken) */
  const taken = async (text: string, asked: number, pending?: Had[]) => {
    if (!after || (pending ?? await had()).some((e) => log.same(e.text, text))) return false;
    return (await had(0, asked)).some((e) => e.id !== undefined && e.id <= after && log.same(e.text, text));
  };
  const begin = (text: string, at: number, m: Mark) => (begun ??= (async () => {
    if (at > m.at) since = at;
    const last = log.versions().at(-1), l = ((await o.earlier?.(last?.ms ?? 0, m.upTo).catch(() => [])) ?? []).filter((e) => !e.copy || e.by.at > m.at), all = await had(), n = before(all, text, at);
    // (what is open isn't what the file has, and had as it was read: text that was never saved, put back as the page loaded again)
    const now = n === all.length ? all.find((e) => !e.id && e.t <= at) : undefined, first = n < all.length || now ? all.slice(0, n) : [];
    // (those made since it was opened: they come here too, each in its turn. The copy this browser had of it: none of its own
    //  where it's known already, and nobody's change where it's the first)
    for (const e of l) if ((e.by.at <= at || first.some((x) => x.by.author && x.by.at === e.by.at && x.text === e.text)) && (!e.copy || !log.has(e.text))) await log.came(e.text, e.copy && log.head() === null ? { at: e.by.at } : e.by, at, m);
    after = first.reduce((n, e) => e.id ?? n, after);
    // (the text as it was opened, before another tab's Clear: forgotten too. One made here before the file was read, only a
    //  copy of it being shown, isn't)
    if (now || at > m.at || log.own === m || log.head() === null) await log.begin((now ?? { text }).text, (await Promise.resolve(o.who?.((now ?? { text }).text)).catch(() => null)) ?? null, Math.max(now?.by.at ?? at, m.at), m);
    if (now) await log.typed(text, now.text, Math.max(at, m.at), m);
  })().catch((e) => console.warn("history:", e)).then(() => { if (log.mark !== m) begun = null; }));
  return {
    typed: (text, base, at, baseAt, next, asked, save) => turn(async (m) => {
      await begin(base, baseAt, m);
      if (asked !== undefined && (await taken(text, asked))) return;
      // (typed before the Clear, and not a version by then. The last of those may not be saved yet: it's what the file is about to
      //  have, on what it had. One that was saved is forgotten like the others)
      const from = held ?? base;
      if (at <= m.at) {
        // A write can have reached the host before Clear even if its reply only arrives later. A conditional
        // write on an older base can't go over a different text that is already there at Clear.
        if (save?.sent !== undefined && save.sent <= m.at) {
          if (save.at !== undefined && save.at <= m.at) { held = null; return; }
          // A different writer may even have put the original text back before clearing. For
          // a late reply check the actual version. An outstanding write will call written.
          if (m.upTo === undefined && !o.had) {
            const head = log.head();
            if (save.at === undefined || (head !== null && !log.same(head, from)) ||
                (save.current && !await save.current().catch(() => false))) { held = null; return; }
          }
        }
        if (m.upTo !== undefined && (await had(0, at)).some((e) => e.id !== undefined && e.id <= m.upTo! && log.same(e.text, text))) { held = null; return; }
        if (next !== undefined && next <= m.at) { held = from; return; }
      }
      await log.typed(text, from, Math.max(at, m.at), m);
      if (log.mark === m) held = null;
    }),
    written: (text, base, typed, when, current) => turn(async (m) => {
      // A delayed reply alone does not prove that the write is new. It must have been on the
      // text left at Clear, with no other change since then.
      if (typed > m.at || when <= m.at || log.earlier() || log.versions().length !== 1) return;
      const head = log.head();
      if (head !== null && log.same(head, base) && (!current || await current().catch(() => false))) await log.typed(text, base, when, m);
    }),
    came: (text, base, by, at, baseAt, asked = at, both = false) => turn(async (m) => {
      held = null;
      const as = log.same(text, base);
      // (written, and as it was all along: no reason to begin a history)
      if (as && !begun) { since = Math.max(since, baseAt); if ((await had()).every((e) => log.same(e.text, base))) return; }
      await begin(base, baseAt, m);
      const l = await had();
      // (from before the Clear: whoever cleared it had it, or is told of it after)
      if (as || at <= m.at || (asked < m.at && log.own !== m)) return take(l, m);
      if (await taken(text, asked, l)) return take(l, m);
      const n = before(l, text, asked);
      await take(l.slice(0, n), m);
      // (what was typed here on it may be a version already, and it, another tab's, the one before that)
      await log.had(text, by, at, m, !both || (baseAt > m.at && n === l.length));
    }),
    async show(on, text, at) { if (on) await Promise.all([(async () => { if (text !== null) await turn(async (m) => { await begin(text, at, m); await take(await had(), m); }); })(), panel()]); view?.show(on); },
    async close() { over = true; if (begun) await turn(async (m) => take(await had(), m)); off(); view?.close(); await log.close(); db?.close(); },
  };
}
