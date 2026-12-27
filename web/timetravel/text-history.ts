// TimeTravel for a text file (Markdown, LaTeX, code), or a whiteboard's: what a view of one keeps of it, and its item in the ⋯ menu.
// The history is the notebooks' own: patchflow patches in this browser's history database, written by the same store
// (web/notebook/stores.js), with its limits, its refusals, its telling the other tabs and its reset; nothing of it is
// sent anywhere. What keeps and shows it (log.ts, panel.ts) is a bundle of its own, fetched at the first change, or as
// TimeTravel is first shown: a file that is only read costs nothing, and keeps nothing.
//
// A version is made of what the person typed, half a second after the last key, as a notebook's; and of each change that
// came from elsewhere, with who made it where that is known.
import type { Author } from "../workspace/author";

/** Who a version is by, as it is kept with it: none, the person here. `at`: when, where that isn't when it was kept. */
export type By = { author?: Author; step?: "before" | "after"; elsewhere?: true; at?: number };
/** A text the file had before its history began, or while nobody had it open here. */
export type Earlier = { text: string; by: By & { at: number } };
export type TextHistoryOptions = {
  /** the bundle (web/timetravel/main.ts) */
  module: string;
  /** what the history is kept under (null: none); asked for once, as it's first needed */
  key(): string | null | Promise<string | null>;
  /** done when what is kept under the key can be read (a rename under way) */
  ready?(): Promise<unknown>;
  /** who made this change that came from elsewhere, if that's known */
  who?(text: string): By | null | Promise<By | null>;
  /** what the file had before, since `ms` */
  earlier?(ms: number): Promise<Earlier[]>;
  name: string;
  /** the text as it is now; null: not here yet */
  text(): string | null;
  /** whether it can be written in now */
  may(): boolean;
  /** an old text made the file's, as an edit of the person's */
  revert(text: string): void;
  /** the panel put in its place, once */
  place(panel: HTMLElement): void;
  /** the panel is there (the file's own view isn't), or gone */
  shown(on: boolean): void;
  /** how the file looks (Markdown), and its source in colour */
  looks?(el: HTMLElement, text: string): void;
  source?(el: HTMLElement, text: string): void;
  /** a whiteboard's file: what shows it as it was, made as TimeTravel is shown */
  board?(): { el: HTMLElement; show(text: string): void; end(): void };
  /** done when what is being written is in the text */
  settled?(): Promise<unknown>;
  say(text: string): void;
  /** what its versions that are saved elsewhere are called (My files' in Cloud, a host's saved folder's), null: none are; `open`: and shown */
  saved?(open?: boolean): string | null | Promise<string | null>;
};
export type TextHistory = {
  /** the text as it was read: what the next edit starts from. Nothing is kept of it */
  opened(text: string): void;
  typed(text: string): void;
  came(text: string): void;
  /** what was typed is a version now */
  flush(): void;
  readonly shown: boolean;
  show(on: boolean): Promise<void>;
  /** done once all of it is written */
  close(): Promise<void>;
};
type Kept = import("./main").Kept;

export type MenuLook = { button: string; menu: string; css?: string };
export const bundle = (module: string) => import(/* @vite-ignore */ module) as Promise<typeof import("./main")>;
const NOT_LOADED = "TimeTravel couldn't be loaded. Check the network, then try again.";
const AFTER_MS = 500; // (a notebook's: notebook.js's "change")

export function textHistory(o: TextHistoryOptions): TextHistory {
  let last: string | null = null; // (the text the versions so far come to)
  let now = "", timer = 0, over = false, on = false;
  let kept: Promise<Kept | null> | null = null, turn: Promise<unknown> | null = null;
  const load = () => (kept ??= (async () => {
    const key = await o.key();
    if (key === null) return null;
    const m = await bundle(o.module);
    return m.keep(key, o, (x) => show(x));
  })().catch((e) => { console.warn("history:", e); kept = null; throw e; }));
  // (one at a time, in the order they happened)
  const then = (f: (k: Kept) => unknown) => {
    // Wait for moves already under way. A later rename may itself be waiting for this view to close.
    const p = (turn ?? o.ready?.() ?? Promise.resolve()).then(load).then((k) => k && f(k));
    turn = p.catch(() => {});
    return p;
  };
  const flush = () => {
    if (!timer) return;
    clearTimeout(timer); timer = 0;
    const base = last ?? "", text = now;
    last = text;
    if (base !== text) void then((k) => k.typed(text, base)).catch(() => {});
  };
  async function show(x: boolean) {
    if (over || x === on) return;
    if (x && o.settled) { await o.settled().catch(() => {}); if (over || on) return; }
    flush();
    const text = o.text();
    if (x && text === null) return;
    on = x;
    try { await then((k) => (on === x ? k.show(x, text ?? "") : undefined)); }
    catch { if (x) { on = false; o.say(NOT_LOADED); } }
  }
  return {
    opened(text) { if (!timer) last = text; },
    typed(text) {
      if (over || (!timer && text === last)) return;
      now = text;
      clearTimeout(timer);
      timer = window.setTimeout(flush, AFTER_MS);
    },
    came(text) {
      if (over) return;
      flush();
      if (text === last) return;
      const base = last;
      last = text;
      // (asked at once: who is at work now may not be, a moment later)
      const by = Promise.resolve(o.who?.(text)).catch(() => null);
      if (base !== null) void then(async (k) => k.came(text, base, (await by) ?? { elsewhere: true })).catch(() => {});
    },
    flush,
    get shown() { return on; },
    show,
    close() {
      flush();
      over = true;
      if (!kept || !turn) return Promise.resolve();
      return turn.then(() => kept).then((k) => k?.close()).catch(() => {});
    },
  };
}

/** The ⋯ at the end of a file's own line, with TimeTravel in its menu, where a notebook has it (menu.ts, in the bundle). */
export function moreButton(h: Pick<TextHistory, "shown" | "show">, o: { module: string; say(text: string): void }, cls: MenuLook): HTMLButtonElement {
  const b = Object.assign(document.createElement("button"), { type: "button", className: cls.button, textContent: "⋯", title: "More: TimeTravel" });
  b.setAttribute("aria-label", "More"); b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false");
  b.onclick = (ev) => void bundle(o.module).then((m) => m.moreMenu(b, h, cls, ev.detail === 0), () => o.say(NOT_LOADED));
  return b;
}
