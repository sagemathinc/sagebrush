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
  /** …whether the code whose first key here is `id` opens it although `now` is another: a recovery with a code puts a new key in,
   * and the code stays. With the code itself (`seed`), that it does now; without, that it did once. */
  has?(id: string, seed?: Uint8Array): Promise<boolean>;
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
  /** the new keys last read or kept here as being put in use, for `drop` once they aren't any more: what each is for that was
   * known by then, so it may name only some of what the code opens */
  #seen: Record<string, string> = {};
  constructor(takers: readonly CodeTaker[], kept: RecoveryCodeStore, done: () => Promise<void>) { this.#takers = takers; this.#kept = kept; this.#done = done; }

  /** What is kept of a code being replaced; its new keys are remembered here. */
  async #get(): Promise<CodeRecord | undefined> {
    const r = await this.#kept.get();
    if (r) this.#seen = r.ids;
    return r;
  }
  async #put(r: CodeRecord): Promise<void> { await this.#kept.put(r); this.#seen = r.ids; }

  /** A new code, to save before `finish`. What an earlier one was for and isn't known here is still to be done. */
  begin(): Promise<string> {
    return this.#kept.alone(async () => {
      const E = e2eCore(), seed = E.newRecoverySeed();
      try {
        const ids = await this.#ids(seed), was = await this.#get();
        for (const what of this.#others(was)) ids[what] = "";
        // (an earlier one that a taker may have, or have yet: the old one can't be said to be kept)
        await this.#put({ role: "K", created: Date.now(), ids, ...(was?.sent ? { sent: true as const } : {}) });
        return E.showCode(E.codeOfSeed(seed));
      } finally { seed.fill(0); }
    });
  }
  async #ids(seed: Uint8Array): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const t of this.#takers) out[t.what] = await t.idOf(seed);
    return out;
  }
  /** Whether `t` has the code whose first key there is `id` (CodeTaker.has). */
  async #has(t: CodeTaker, id: string | undefined, seed?: Uint8Array): Promise<boolean> {
    return !!id && ((await t.now()) === id || !!(await t.has?.(id, seed)));
  }
  /** What is known here and isn't opened by the keys `ids` now. */
  async #without(ids: Record<string, string>, seed?: Uint8Array): Promise<string[]> {
    const out: string[] = [];
    for (const t of this.#takers) if (!(await this.#has(t, ids[t.what], seed))) out.push(t.what);
    return out;
  }
  /** What the kept record is for besides what is known here. */
  #others(r: CodeRecord | undefined): string[] { return Object.keys(r?.ids ?? {}).filter((what) => !this.#takers.some((t) => t.what === what)); }

  /** What the new code opens (`has`) and what only the old one does, or isn't known here (`left`); null when no code is being
   * replaced. */
  status(): Promise<{ has: string[]; left: string[] } | null> { return this.#kept.alone(() => this.#status()); }
  async #status(): Promise<{ has: string[]; left: string[] } | null> {
    const r = await this.#get();
    if (!r) return null;
    const has: string[] = [], left = this.#others(r);
    for (const t of this.#takers) ((await this.#has(t, r.ids[t.what])) ? has : left).push(t.what);
    if (left.length) return { has, left };
    // (whether it's still the one in use is known only where its first key is)
    let now = true;
    for (const t of this.#takers) now &&= (await t.now()) === r.ids[t.what];
    await this.#end(now);
    return null;
  }

  /** The new code given to everything that hasn't it yet. Returns what is left, which isn't known here; with none, the new code
   * opens all, and the old one nothing. With nothing being replaced here (another tab finished it, or gave it up): what this code
   * doesn't open of what is known here; `none` only if that is all of it: this code isn't in use, and the one from before it is,
   * or one made since. */
  finish(typed: string): Promise<string[]> {
    return this.#kept.alone(async () => {
      const seed = e2eCore().seedOfCode(typed) as Uint8Array;
      try {
        const was = await this.#get(), ids = await this.#ids(seed);
        if (!was) {
          const left = await this.#without(ids, seed);
          if (left.length < this.#takers.length) return left;
          throw new RecoveryCodeError("none", "this recovery code isn't in use: the one from before it is, or one made since");
        }
        if (Object.entries(was.ids).some(([what, id]) => id !== "" && what in ids && ids[what] !== id)) throw new RecoveryCodeError("other_code", "that isn't the new recovery code");
        // (each one's new key is kept before any is asked to take it: also of one that wasn't known here as the code was made)
        const r: CodeRecord = { ...was, ids: { ...was.ids, ...ids } };
        await this.#put(r);
        for (const t of this.#takers) if (!(await this.#has(t, ids[t.what], seed))) {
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
  async #end(now = true) { if (now) await this.#done(); await this.#kept.put(null); }

  /** Keep the old code: only while nothing has the new one, or may have it yet (`dropped`). `used`: the new one is in use,
   * also where another tab finished it since this one began it, tried it, or read of it: then anything that it opens says so,
   * since not all it was for need be known here; `begun`: something has it, or may have it yet, so it has to be finished;
   * `none`: nothing is being replaced here, or not any more, and the new one seen here, if any, opens nothing: the one from
   * before it is in use, or one made since. */
  async drop(): Promise<"dropped" | "used" | "begun" | "none"> {
    // (read before its turn comes too: another tab may be finishing it)
    await this.#get();
    return this.#kept.alone(async () => {
      const r = await this.#get();
      if (!r) return (await this.#without(this.#seen)).length < this.#takers.length ? "used" : "none";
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
