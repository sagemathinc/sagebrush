// The account's recovery code, replaced. The site has one code for a person (site-recovery.mjs), so a new one replaces it for
// everything it opens (its takers), each a change of its own that can fail: the new code counts once every one of them has
// it, and the old one is only then dead. Until then both are said to open what they do, over reloads too.
//
// - `begin` makes the code, for the person to save; nothing has changed yet, and the old one opens everything.
// - `finish` takes the code as typed or shown, and gives it to each taker that hasn't it. One that fails leaves the rest for
//   the next `finish`, with the same code.
// - What is kept here is each new key's public id, never the code: after a reload it is typed again. It names everything the
//   code is for, so a page that knows only some of it doesn't take the change for finished.
import { e2eCore } from "./core-ready.ts";

/** Something the code opens. */
export type CodeTaker = {
  /** what, in the page's words */
  readonly what: string;
  /** the public id of the key a code gives here */
  idOf(seed: Uint8Array): Promise<string>;
  /** the id of the key that opens it now */
  now(): Promise<string>;
  take(seed: Uint8Array): Promise<void>;
};
/** `ids`: each taker's new key, "" for one that has to have a new code, not known here which. `sent`: a taker was asked to take
 * it, or one before it, and didn't say that it hadn't: it may yet have that. */
export type CodeRecord = { role: "K"; created: number; ids: Record<string, string>; sent?: true };
/** where the record is, by account, among the pending ones (device-keys.ts) */
export const CODE_KEY = "K:";

export class RecoveryCodeError extends Error {
  constructor(readonly code: "other_code" | "none", message: string) { super(message); }
}

export class RecoveryCode {
  readonly #takers: readonly CodeTaker[];
  readonly #kept: RecoveryCodeStore;
  readonly #done: () => Promise<void>;
  /** the new keys last seen being put in use, for `drop` once they aren't any more */
  #seen: Record<string, string> = {};
  constructor(takers: readonly CodeTaker[], kept: RecoveryCodeStore, done: () => Promise<void>) { this.#takers = takers; this.#kept = kept; this.#done = done; }

  /** A new code, to save before `finish`. What an earlier one was for and isn't known here is still to be done. */
  begin(): Promise<string> {
    return this.#kept.alone(async () => {
      const E = e2eCore(), seed = E.newRecoverySeed();
      try {
        const ids = (this.#seen = await this.#ids(seed)), was = await this.#kept.get();
        for (const what of this.#others(was)) ids[what] = "";
        // (an earlier one that a taker may have, or have yet: the old one can't be said to be kept)
        await this.#kept.put({ role: "K", created: Date.now(), ids, ...(was?.sent ? { sent: true as const } : {}) });
        return E.showCode(E.codeOfSeed(seed));
      } finally { seed.fill(0); }
    });
  }
  async #ids(seed: Uint8Array): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const t of this.#takers) out[t.what] = await t.idOf(seed);
    return out;
  }
  /** Whether everything known here is opened by the keys `ids` now. */
  async #opens(ids: Record<string, string>): Promise<boolean> {
    for (const t of this.#takers) if ((await t.now()) !== ids[t.what]) return false;
    return true;
  }
  /** What the kept record is for besides what is known here. */
  #others(r: CodeRecord | undefined): string[] { return Object.keys(r?.ids ?? {}).filter((what) => !this.#takers.some((t) => t.what === what)); }

  /** What the new code opens (`has`) and what only the old one does, or isn't known here (`left`); null when no code is being
   * replaced. */
  status(): Promise<{ has: string[]; left: string[] } | null> { return this.#kept.alone(() => this.#status()); }
  async #status(): Promise<{ has: string[]; left: string[] } | null> {
    const r = await this.#kept.get();
    if (!r) return null;
    this.#seen = r.ids;
    const has: string[] = [], left = this.#others(r);
    for (const t of this.#takers) (r.ids[t.what] !== undefined && (await t.now()) === r.ids[t.what] ? has : left).push(t.what);
    if (left.length) return { has, left };
    await this.#end();
    return null;
  }

  /** The new code given to everything that hasn't it yet. Returns what is left, which isn't known here; with none, the new code
   * opens all, and the old one nothing. With nothing being replaced here (another tab finished it, or gave it up): the same if
   * this code opens everything known here, else `none`: this code isn't in use, and the one from before it is, or one made since. */
  finish(typed: string): Promise<string[]> {
    return this.#kept.alone(async () => {
      const seed = e2eCore().seedOfCode(typed) as Uint8Array;
      try {
        const was = await this.#kept.get(), ids = await this.#ids(seed);
        if (!was) {
          if (await this.#opens(ids)) return [];
          throw new RecoveryCodeError("none", "this recovery code isn't in use: the one from before it is, or one made since");
        }
        if (Object.entries(was.ids).some(([what, id]) => id !== "" && what in ids && ids[what] !== id)) throw new RecoveryCodeError("other_code", "that isn't the new recovery code");
        // (each one's new key is kept before any is asked to take it: also of one that wasn't known here as the code was made)
        const r: CodeRecord = { ...was, ids: { ...was.ids, ...ids } };
        await this.#kept.put(r);
        for (const t of this.#takers) if ((await t.now()) !== ids[t.what]) {
          await this.#kept.put({ ...r, sent: true });
          try { await t.take(seed); } catch (e) {
            if (!r.sent && NOT_TAKEN.includes(String((e as { code?: unknown })?.code))) await this.#kept.put(r);
            throw e;
          }
          r.sent = true;
        }
        const others = this.#others(r);
        if (!others.length) await this.#end();
        return others;
      } finally { seed.fill(0); }
    });
  }
  async #end() { await this.#done(); await this.#kept.put(null); }

  /** Keep the old code: only while nothing has the new one, or may have it yet (`dropped`). `used`: the new one is in use,
   * also where another tab finished it since it was begun or its `status` asked for here; `begun`: something has it, or may have
   * it yet, so it has to be finished; `none`: nothing is being replaced here, or not any more, and the new one seen here, if
   * any, isn't in use: the one from before it is, or one made since. */
  drop(): Promise<"dropped" | "used" | "begun" | "none"> {
    return this.#kept.alone(async () => {
      const r = await this.#kept.get();
      if (!r) return (await this.#opens(this.#seen)) ? "used" : "none";
      const s = await this.#status();
      if (!s) return "used";
      if (s.has.length || r.sent) return "begun";
      await this.#kept.put(null);
      return "dropped";
    });
  }
}
/** A taker's refusals that say that it hasn't taken the code, and won't. */
const NOT_TAKEN = ["sign_in", "stale", "no_epoch"];
/** `alone`: one at a time in this browser's tabs. */
type RecoveryCodeStore = { get(): Promise<CodeRecord | undefined>; put(r: CodeRecord | null): Promise<void>; alone<T>(f: () => Promise<T>): Promise<T> };
