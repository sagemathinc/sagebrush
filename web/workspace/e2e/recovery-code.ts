// The account's recovery code, replaced. The site has one code for a person (site-recovery.mjs), so a new one replaces it for
// everything it opens (its takers), each a change of its own that can fail: the new code counts once every one of them has
// it, and the old one is only then dead. Until then both are said to open what they do, over reloads too.
//
// - `begin` makes the code, for the person to save; nothing has changed yet, and the old one opens everything.
// - `finish` takes the code as typed or shown, and gives it to each taker that hasn't it. One that fails leaves the rest for
//   the next `finish`, with the same code.
// - What is kept here is each new key's public id, never the code: after a reload it is typed again.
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
export type CodeRecord = { role: "K"; created: number; ids: Record<string, string> };
/** where the record is, by account, among the pending ones (device-keys.ts) */
export const CODE_KEY = "K:";

export class RecoveryCodeError extends Error {
  constructor(readonly code: "other_code" | "none", message: string) { super(message); }
}

export class RecoveryCode {
  readonly #takers: readonly CodeTaker[];
  readonly #kept: { get(): Promise<CodeRecord | undefined>; put(r: CodeRecord | null): Promise<void> };
  readonly #done: () => Promise<void>;
  constructor(takers: readonly CodeTaker[], kept: RecoveryCodeStore, done: () => Promise<void>) { this.#takers = takers; this.#kept = kept; this.#done = done; }

  /** A new code, to save before `finish`. */
  async begin(): Promise<string> {
    const E = e2eCore(), seed = E.newRecoverySeed();
    try {
      await this.#kept.put({ role: "K", created: Date.now(), ids: await this.#ids(seed) });
      return E.showCode(E.codeOfSeed(seed));
    } finally { seed.fill(0); }
  }
  async #ids(seed: Uint8Array): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const t of this.#takers) out[t.what] = await t.idOf(seed);
    return out;
  }

  /** What the new code opens (`has`) and what only the old one does (`left`); null when no code is being replaced. */
  async status(): Promise<{ has: string[]; left: string[] } | null> {
    const r = await this.#kept.get();
    if (!r) return null;
    const has: string[] = [], left: string[] = [];
    for (const t of this.#takers) (r.ids[t.what] !== undefined && (await t.now()) === r.ids[t.what] ? has : left).push(t.what);
    if (left.length) return { has, left };
    await this.#end();
    return null;
  }

  /** The new code given to everything that hasn't it yet. Returns once it opens all, and the old one nothing. */
  async finish(typed: string): Promise<void> {
    const seed = e2eCore().seedOfCode(typed) as Uint8Array;
    try {
      const r = await this.#kept.get();
      if (!r) throw new RecoveryCodeError("none", "no recovery code is being replaced here");
      const ids = await this.#ids(seed);
      if (Object.entries(r.ids).some(([what, id]) => what in ids && ids[what] !== id)) throw new RecoveryCodeError("other_code", "that isn't the new recovery code");
      for (const t of this.#takers) if ((await t.now()) !== ids[t.what]) await t.take(seed);
      await this.#end();
    } finally { seed.fill(0); }
  }
  async #end() { await this.#done(); await this.#kept.put(null); }

  /** Keep the old code: only while nothing has the new one. False when something does. */
  async drop(): Promise<boolean> {
    const s = await this.status();
    if (s?.has.length) return false;
    await this.#kept.put(null);
    return true;
  }
}
type RecoveryCodeStore = { get(): Promise<CodeRecord | undefined>; put(r: CodeRecord | null): Promise<void> };
