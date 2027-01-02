// TimeTravel for a text file (Markdown, LaTeX, code), a whiteboard's or a space's: what a view of one keeps of it, and its item in the ⋯ menu.
// The history is the notebooks' own: patchflow patches in this browser's history database, written by the same store
// (web/notebook/stores.js), with its limits, its refusals, its telling the other tabs and its reset; nothing of it is
// sent anywhere. What keeps and shows it (log.ts, panel.ts) is a bundle of its own, fetched at the first change, or as
// TimeTravel is first shown: a file that is only read costs nothing, and keeps nothing.
//
// A version is made of what the person typed, half a second after the last key, as a notebook's; and of each change that
// came from elsewhere, with who made it where that is known.
import { singleEdit } from "../latex/posmap";
import type { Author } from "../workspace/author";
import { sameAccount } from "../workspace/owner";
import type { Look } from "./space-look";

/** Who a version is by, as it is kept with it: none, the person here. `at`: when, where that isn't when it was kept. */
export type By = { author?: Author; step?: "before" | "after"; elsewhere?: true; at?: number };
/** A text the file had before its history began, or while nobody had it open here. */
export type Earlier = { text: string; by: By & { at: number }; /** the copy of it that was shown while it was read */ copy?: true };
/** A text the file had: written over at `t`, or (`stays`) there from `t` on. `id`: none, it's the one the file has now. */
export type Had = { id?: number; t: number; text: string; by: By & { at: number }; stays?: true };
export type TextHistoryOptions = {
  /** the bundle (web/timetravel/main.ts) */
  module: string;
  /** what the history is kept under (null: none); asked for once, as it's first needed. `whose`: the account that what is
   *  typed here is of, which may be out again by then */
  key(whose: string | null): string | null | Promise<string | null>;
  /** done when what is kept under the key can be read (a rename under way) */
  ready?(): Promise<unknown>;
  /** whether the file is another one by now, with the same name; `leave`: called first, done when what is kept of the one
   *  before is written, and let go */
  another?(leave: () => Promise<void>): Promise<boolean>;
  /** who made this change that came from elsewhere, if that's known */
  who?(text: string): By | null | Promise<By | null>;
  /** what the file had before, since `ms` */
  earlier?(ms: number, after?: number): Promise<Earlier[]>;
  /** where every text the file has is known: those it had since `since`, whoever wrote them, in their order, and the one it
   *  has now; of those kept, the ones after the `after`th */
  had?(after: number, since: number): Promise<Had[]>;
  /** whether the file was read; not: what is shown is a copy this browser had of it, and nothing is written till then (sure()) */
  sure?(): boolean;
  name: string | (() => string);
  /** the text as it is now; null: not here yet */
  text(): string | null;
  /** whether it can be written in now; or why not */
  may(): boolean | string;
  /** Check before asking, then again under the workspace lock just before deleting; the last version of the file's that is
   *  kept elsewhere by then (own-files.ts lastKept), where that's known. */
  clearCheck?(): Promise<() => Promise<number | void>>;
  /** whether what is typed here is of the account whose file it is; not: no version is made of it */
  mine?(): boolean;
  /** an old text made the file's, as an edit of the person's; done when it is, or why it isn't */
  revert(text: string): void | Promise<string | void>;
  /** the panel put in its place, once */
  place(panel: HTMLElement): void;
  /** the panel is there (the file's own view isn't), or gone */
  shown(on: boolean): void;
  /** how the file looks (Markdown), and its source in colour */
  looks?(el: HTMLElement, text: string): void;
  source?(el: HTMLElement, text: string): void;
  /** a whiteboard's file: what shows it as it was, made as TimeTravel is shown */
  board?(): Look;
  /** a space's (space-form.ts): the same */
  space?(): Look;
  /** done when what is being written is in the text */
  settled?(): Promise<unknown>;
  say(text: string): void;
  /** what its versions that are saved elsewhere are called (My files' in Cloud, a host's saved folder's), null: none are; `open`: and shown */
  saved?(open?: boolean): string | null | Promise<string | null>;
};
export type TextHistory = {
  /** the text as it was read: what the next edit starts from. Nothing is kept of it */
  opened(text: string, /** as it was read */ at?: number): void;
  typed(text: string): void;
  /** `theirs`: what the other wrote, where `text` is that put together with what was typed here: a version too, before it. `asked`: when
   *  the file was asked for what came */
  came(text: string, theirs?: string, asked?: number): void;
  /** the file was written elsewhere, and has the text again that is known here: what it had between is asked for */
  stirred(): void;
  /** the file was read, and what it has told: what waited for that is written */
  sure(): void;
  /** what was typed is a version now */
  flush(): void;
  /** A host has no list of workspace versions. Remember a successful write on the change still waiting for the bundle. */
  writing(text: string): (current?: () => Promise<boolean>) => void;
  /** done once all of it so far is written, or can't be now: a view that may close next (close() is the end of it) */
  kept(): Promise<void>;
  readonly shown: boolean;
  show(on: boolean): Promise<void>;
  /** done once all of it is written */
  close(): Promise<void>;
};
/** A change on its way to a version: what differs from `base` (null: the text the one before it came to), so that typing where
 *  nothing can be fetched doesn't keep a whole file for every pause. `its`: made while the file's account was in; `by`: it came
 *  from elsewhere, and who made it. `at`: when it was typed, or came; `baseAt`: …the text before it. By that it's known whose a
 *  version is, where nobody was signed in (signed-in.ts whoMade), however long it waits to be written. */
export type Change = { base: string | null; from: number; to: number; insert: string; its: boolean; at: number; baseAt: number; save?: { sent?: number; at?: number; current?(): Promise<boolean>; done?(when: number): void }; by?: Promise<By | null>; asked?: number };
/** What keeps the versions of what is open, from its first change on, or as it's first shown (main.ts). */
export type Keeper = {
  take(l: Change[]): void;
  /** done once what it was given is written, or can't be now */
  kept(): Promise<void>;
  /** `text`: null, what the file has isn't known yet; `at`: since when that is its text; `still`: whether that is still asked for by then */
  show(on: boolean, text: string | null, at: number, still: () => boolean): Promise<void>;
  close(): Promise<void>;
};
/** The bundle (main.ts, which says that it is this). `ready`: options' ready(), asked at the first change; `shut`: the panel is
 *  no longer shown; whether it was. */
export type Bundle = { keeper(o: TextHistoryOptions, ready: Promise<unknown>, show: (on: boolean) => unknown, shut: () => boolean): Keeper; moreMenu: typeof import("./menu").moreMenu; lastKept: typeof import("./own-files").lastKept; ownHistory: typeof import("./own-files").ownHistory };

export type MenuLook = { button: string; menu: string; css?: string };
export const bundle = (module: string) => import(/* @vite-ignore */ module) as Promise<Bundle>;
const NOT_LOADED = "TimeTravel couldn't be loaded. Check the network, then try again.";
const AFTER_MS = 500; // (a notebook's: notebook.js's "change")

export function textHistory(o: TextHistoryOptions): TextHistory {
  let last: string | null = null, lastAt = 0; // (the text the versions so far come to, and since when)
  let now = "", nowAt = 0, nowIts = true, timer = 0, over = false, on = false;
  // (a place's is an account's own: one open since before that changed adds nothing, and what it had by then is still kept)
  const same = sameAccount(), opts: TextHistoryOptions = { ...o, key: () => o.key(same.whose()) };
  let ready: Promise<unknown> | null = null, keeper: Promise<Keeper> | null = null;
  /** what waits for the bundle, or for the file to be read, and the text it comes to (null: none does); kept for the next time if it can't be fetched now */
  const waiting: Change[] = [];
  let latest: Change["save"];
  let tail: string | null = null;
  const unsure = () => o.sure?.() === false;
  const send = async () => {
    // Take the moves already under way. A later rename may itself be waiting for this view to close.
    ready ??= Promise.resolve(o.ready?.()).catch(() => {});
    keeper ??= bundle(o.module).then((m) => m.keeper(opts, ready!, show, () => { const was = on; on = false; return was; })).catch((e) => { console.warn("history:", e); keeper = null; throw e; });
    const k = await keeper;
    if (!unsure() || over) { k.take(waiting.splice(0)); tail = null; }
    return k;
  };
  const change = (text: string, base: string, at: number, baseAt: number, its: boolean, by?: Change["by"], asked?: number) => {
    const { from, to, insert } = text === base ? { from: 0, to: 0, insert: 0 } : singleEdit(base, text)[0];
    latest = by ? undefined : {};
    waiting.push({ save: latest, base: tail === base ? null : base, from, to, insert: text.slice(from, from + insert), its, at, baseAt, by, asked });
    tail = text;
    if (!unsure()) send().catch(() => {});
  };
  const flush = () => {
    if (!timer) return;
    clearTimeout(timer); timer = 0;
    // (typed and undone: nothing, and the text is as old as it was)
    if (now === last) return;
    const base = last ?? "", baseAt = last === null ? nowAt : lastAt;
    last = now; lastAt = nowAt;
    if (base !== now) change(now, base, nowAt, baseAt, nowIts);
  };
  async function show(x: boolean) {
    if (over || x === on) return;
    if (x && o.settled) { await o.settled().catch(() => {}); if (over || on) return; }
    flush();
    // (what is typed and isn't the account's is no version as TimeTravel is shown either)
    const text = o.mine?.() === false ? last : o.text();
    if (x && text === null) return;
    on = x;
    const at = text === last ? lastAt : Date.now();
    try { await (await send()).show(x, unsure() ? null : text ?? "", at, () => on === x); }
    catch { if (x) { on = false; o.say(NOT_LOADED); } }
  }
  return {
    opened(text, at = Date.now()) {
      if (timer) return;
      if (text !== last) { last = text; lastAt = at; }
    },
    sure() { if (!over && last !== null && (on || waiting.length)) { const text = last, at = lastAt; void send().then((k) => k.show(on, text, at, () => on)).catch(() => {}); } },
    typed(text) {
      if (over || (!timer && text === last) || o.mine?.() === false) return;
      // (whose it is as it's typed, not half a second later)
      const its = same();
      if (timer && its !== nowIts) flush();
      now = text; nowAt = Date.now(); nowIts = its;
      clearTimeout(timer);
      timer = window.setTimeout(flush, AFTER_MS);
    },
    came(text, theirs, asked) {
      if (over) return;
      flush();
      for (const t of theirs === undefined ? [text] : [theirs, text]) {
        if (t === last) continue;
        const base = last, baseAt = lastAt, at = Date.now();
        last = t; lastAt = at;
        // (asked at once: who is at work now may not be, a moment later)
        const by = theirs === undefined || t === theirs ? Promise.resolve(o.who?.(t)).catch(() => null) : undefined;
        if (base !== null) change(t, base, at, baseAt, same(), by, asked);
      }
    },
    // (not in the middle of typing: what came meanwhile is asked for with the next version)
    stirred() { if (!over && !timer && last !== null && o.had) { change(last, last, Date.now(), lastAt, same(), Promise.resolve(null)); } },
    flush,
    writing(text) {
      flush();
      const e = text === last ? latest : undefined;
      if (e) e.sent = Date.now();
      return (current) => { if (e) { e.at = Date.now(); e.current = current; if (!over) e.done?.(e.at); } };
    },
    kept() {
      flush();
      return waiting.length || keeper || ready ? send().then((k) => k.kept()).catch(() => {}) : Promise.resolve();
    },
    get shown() { return on; },
    show,
    close() {
      flush();
      over = true;
      return ready || waiting.length ? send().then((k) => k.close()).catch(() => {}) : Promise.resolve();
    },
  };
}

/** The ⋯ at the end of a file's own line, with TimeTravel in its menu, where a notebook has it (menu.ts, in the bundle). */
export function moreButton(h: Pick<TextHistory, "shown" | "show">, o: { module: string; say(text: string): void }, cls: MenuLook): HTMLButtonElement {
  const b = Object.assign(document.createElement("button"), { type: "button", className: cls.button, textContent: "⋯", title: "More: TimeTravel", ariaLabel: "More", ariaHasPopup: "menu", ariaExpanded: "false" });
  b.onclick = (ev) => void bundle(o.module).then((m) => m.moreMenu(b, h, cls, ev.detail === 0), () => o.say(NOT_LOADED));
  return b;
}
