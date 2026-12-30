// Two of the account's browsers compared by six digits (compare.mjs), in the page. `Shown` is the browser to be confirmed
// (N): it alone has the digits to show, once its person pressed there. `Asked` is the one that confirms (E): the person
// types them, and it says whether they're right. What E's page is given never has the digits in it.
//
//   N  const run = await Shown.start(keys); const { digits } = await run.digits(); … await run.ended(); / run.cancel()
//   E  const run = await Asked.start(keys, idOfN, { answered }); await run.check(typed) → right | wrong | start_again | ended
//
// - Three typings for a run, then it's over; another one begins with a press on both sides.
// - Three runs for one N, after which this browser compares with it no more; five a day whoever it's with. Counted here, in
//   one step, before N hears anything from E: a run that was dropped counts.
// - E may not have come in through N, nor after the same recovery code; and where it came in after another one, only if it was
//   itself let in (`answered`, the caller's to say).
// - Right means right for the key chain as it stands: where that moved on meanwhile, both start again.
// - Nothing is kept of the digits, and nothing done with "right" here: that's the caller's.
import { sameOrigin, type ChainDevice, type DeviceKeys, type Transport } from "./device-keys.ts";
import { b64, random, unb64, verifyStrict } from "./core/sealed-prims.mjs";
import { newId } from "../fleet/core/bytes.mjs";
import { COMPARE, COMPARE_KINDS, compareCommit, compareDigits, compareHash, compareSigned, compareText, readCompare } from "./compare.mjs";

export const COMPARE_RULES = Object.freeze({ typings: 3, runsForOne: 3, runsADay: 5, dayMs: 24 * 3600_000, runMs: 10 * 60_000, pollMs: 1500 });

type Keys = Pick<DeviceKeys, "account" | "site" | "device" | "chain" | "devices">;
type Opts = { t?: Transport; signal?: AbortSignal; pollMs?: number };
/** `unavailable`: this site has no comparing. `only_remove`, `tomorrow`: no more runs with that one, or today. `through`,
 *  `same_code`, `unanswered`: this browser isn't one that may confirm that one. `start_again`: the key chain moved on, or
 *  somebody else answered. */
export type CompareCode = "unavailable" | "gone" | "through" | "same_code" | "unanswered" | "only_remove" | "tomorrow" | "limit" | "start_again" | "ended" | "cancelled" | "mismatch" | "server";
export class CompareError extends Error {
  constructor(readonly code: CompareCode, message: string, /** `tomorrow`: from when on there are runs again */ readonly until?: number) { super(message); }
}

const BASE = "/api/sync/v1/e2e/compare";
const over = () => new CompareError("ended", "this comparison is over; start again on both sides");
const mismatch = () => new CompareError("mismatch", "the other browser's message isn't valid; start again on both sides");
const again = () => new CompareError("start_again", "the account's browsers changed meanwhile; start again on both sides");

async function post(t: Transport, m: Record<string, unknown> & { session: string; step: number }): Promise<void> {
  const r = await t("POST", `${BASE}/${m.session}/${m.step}`, { msg: compareText(m) });
  if (r.status === 201) return;
  const e = r.json.error;
  if (e === "missing") throw over();
  if (e === "conflict" || e === "exists") throw again();
  if (e === "limit") throw new CompareError("limit", "two comparisons are going on in this account; try again in ten minutes");
  if (r.status === 404) throw new CompareError("unavailable", "this site can't compare browsers");
  throw new CompareError("server", `the message couldn't be sent (${r.status})`);
}
/** (a read that was refused for being one too many is as one that found nothing yet) */
async function read(t: Transport, session: string, step: 1 | 2 | 3): Promise<string | null> {
  const r = await t("GET", `${BASE}/${session}/${step}`);
  if (r.status === 200) return typeof r.json.msg === "string" ? r.json.msg : null;
  if (r.status === 429) return null;
  if (r.status === 404) throw over();
  throw new CompareError("server", `the message couldn't be read (${r.status})`);
}
const end = (t: Transport, session: string) => void Promise.resolve().then(() => t("POST", `${BASE}/${session}/end`)).catch(() => {});

/** `look` until it has something, for as long as a run lasts. A cancel ends it at once. */
async function until<T>(o: Opts, till: number, look: () => Promise<T | null>): Promise<T> {
  const gone = () => new CompareError("cancelled", "the comparison was cancelled");
  const orGone = <V>(p: Promise<V>): Promise<V> => {
    const s = o.signal;
    if (!s) return p;
    return new Promise((ok, no) => {
      const stop = () => no(gone());
      if (s.aborted) stop(); else s.addEventListener("abort", stop, { once: true });
      p.then(ok, no).finally(() => s.removeEventListener("abort", stop));
    });
  };
  for (;;) {
    if (o.signal?.aborted) throw gone();
    const v = await orGone(look());
    if (v !== null) return v;
    if (Date.now() >= till) throw over();
    await orGone(new Promise((ok) => setTimeout(ok, o.pollMs ?? COMPARE_RULES.pollMs)));
  }
}

/** The key chain read afresh: where it stands, and the account's devices, those removed too. */
async function now(keys: Keys) {
  const list = await keys.devices({ removed: true }), view = await keys.chain();
  return { head: view.head, generation: view.generation, all: new Map(list.map((x) => [x.device.id, x.device])) };
}
type Now = Awaited<ReturnType<typeof now>>;
const current = (at: Now, id: string): ChainDevice | null => { const d = at.all.get(id); return d && d.removed === null && COMPARE_KINDS.includes(d.kind) ? d : null; };
/** Those it was let in by, one after the other, the nearest first. */
function before(at: Now, d: ChainDevice): ChainDevice[] {
  const out: ChainDevice[] = [];
  for (let x: ChainDevice | undefined = d; x?.by && !out.some((y) => y.id === x!.by); ) { x = at.all.get(x.by); if (x) out.push(x); }
  return out;
}
/** The one that came in with the code, of those that did or were let in since by one; null: `d` is neither. */
const codeRoot = (at: Now, d: ChainDevice): string | null => (d.code ? [d, ...before(at, d)].findLast((x) => x.code)!.id : null);

const bind = (keys: Keys, at: Now) => ({ what: COMPARE, aud: keys.site, account: keys.account, generation: at.generation, head: at.head });
const signed = async (keys: Keys, m: Record<string, unknown>): Promise<Record<string, any> & { session: string; step: number }> => ({ ...m, sig: b64(await keys.device.sign(compareSigned(m))) }) as never;
/** Whether `m` is for this account and the chain as it stands, and signed by `d`. */
const good = async (keys: Keys, at: Now, d: ChainDevice, m: Record<string, any>): Promise<boolean> =>
  Object.entries(bind(keys, at)).every(([k, v]) => m[k] === v) && m.device === d.id && (await verifyStrict(d.sign, compareSigned(m), unb64(m.sig, 64)));

/** Whether this site has comparing at all. */
export async function canCompare(t: Transport = sameOrigin): Promise<boolean> {
  const r = await t("GET", BASE);
  if (r.status === 200) return Array.isArray(r.json.waiting);
  if (r.status === 404) return false;
  throw new CompareError("server", `whether this site can compare browsers couldn't be asked (${r.status})`);
}

// ---- the browser to be confirmed

/** A run on the browser to be confirmed. Only for a press of its person's there. */
export class Shown {
  #nonce: Uint8Array;
  #over = false;
  private constructor(private readonly keys: Keys, private readonly first: Record<string, any> & { session: string }, nonce: Uint8Array, private readonly till: number, private readonly o: Opts) { this.#nonce = nonce; }
  static async start(keys: Keys, o: Opts = {}): Promise<Shown> {
    const at = await now(keys), session = newId(), nonce = random(32);
    if (!current(at, keys.device.id)) throw new CompareError("gone", "this browser isn't one of the account's");
    const first = await signed(keys, { ...bind(keys, at), step: 1, session, device: keys.device.id, commit: await compareCommit(session, keys.device.id, nonce) });
    try { await post(o.t ?? sameOrigin, first); } catch (e) { end(o.t ?? sameOrigin, session); throw e; }
    return new Shown(keys, first, nonce, Date.now() + COMPARE_RULES.runMs, o);
  }
  get #t(): Transport { return this.o.t ?? sameOrigin; }
  /** The digits to show, once the other browser's person pressed there; and which browser that is, as the chain has it. */
  async digits(): Promise<{ digits: string; by: { id: string; name: string } }> {
    try {
      const { session } = this.first, second = await until(this.o, this.till, async () => { const m = await read(this.#t, session, 2); return m === null ? null : parsed(2, m); });
      const at = await now(this.keys);
      if (at.head !== this.first.head) throw again();
      const e = current(at, second.device), n = current(at, this.keys.device.id);
      if (!n) throw again();
      if (!e || e.id === n.id || second.session !== session || second.first !== (await compareHash(this.first)) || !(await good(this.keys, at, e, second))) throw mismatch();
      const digits = await compareDigits({ first: this.first as never, second, nonce: this.#nonce, n, e });
      if (this.#over) throw new CompareError("cancelled", "the comparison was cancelled");
      await post(this.#t, { what: COMPARE, step: 3, session, nonce: b64(this.#nonce) });
      return { digits, by: { id: e.id, name: e.name } };
    } catch (e) { this.cancel(); throw e; }
  }
  /** Resolves once the run is over, on either side: the digits go from the page then. */
  async ended(): Promise<void> {
    try { await until(this.o, this.till, async () => { await read(this.#t, this.first.session, 1); return null; }); }
    catch (e) { if (!(e instanceof CompareError) || (e.code !== "ended" && e.code !== "cancelled")) throw e; }
    this.cancel();
  }
  cancel(): void {
    if (this.#over) return;
    this.#over = true;
    this.#nonce.fill(0);
    end(this.#t, this.first.session);
  }
}
function parsed(step: 1 | 2 | 3, text: string): Record<string, any> { try { return readCompare(step, text); } catch { throw mismatch(); } }

// ---- the browser that confirms

export type Checked =
  | { state: "right" }
  /** `left`: how many typings are left */
  | { state: "wrong"; left: number }
  /** not six digits: it doesn't count */
  | { state: "not_six" }
  /** the account's browsers changed meanwhile */
  | { state: "start_again" }
  /** the run is over: what may come next with that browser */
  | { state: "ended"; next: "start_again" | "tomorrow" | "only_remove" };

/** The runs begun here: in the store of begun records, one row for the account. */
type Runs = { role: "D"; at: number[]; with: Record<string, number> };
const none = (): Runs => ({ role: "D", at: [], with: {} });
const rowOf = (account: string) => `D:${account}`;
const lately = (r: Runs, at: number) => r.at.filter((x) => at - x < COMPARE_RULES.dayMs);
const refused = (r: Runs, id: string, at: number): CompareError | null => {
  if (Object.hasOwn(r.with, id) && r.with[id] >= COMPARE_RULES.runsForOne) return new CompareError("only_remove", "that browser wasn't confirmed three times over: it can only be removed");
  const l = lately(r, at);
  return l.length >= COMPARE_RULES.runsADay ? new CompareError("tomorrow", "too many comparisons in this browser today", l[l.length - COMPARE_RULES.runsADay] + COMPARE_RULES.dayMs) : null;
};
/** In one step: `f` on the row, and what it gives kept, if anything. */
async function runs<T>(account: string, mode: IDBTransactionMode, f: (r: Runs) => { keep?: Runs; gives: T }): Promise<T> {
  // (the store is there: this browser has a device in it)
  const d = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  try {
    return await new Promise<T>((ok, no) => {
      const tx = d.transaction("pending", mode, { durability: "strict" }), s = tx.objectStore("pending"), q = s.get(rowOf(account));
      let gives: T;
      q.onsuccess = () => { try { const x = f((q.result as Runs | undefined) ?? none()); gives = x.gives; if (x.keep) s.put(x.keep, rowOf(account)); } catch (e) { no(e); tx.abort(); } };
      tx.oncomplete = () => ok(gives);
      tx.onerror = tx.onabort = () => no(tx.error ?? new Error("the count of comparisons couldn't be kept"));
    });
  } finally { d.close(); }
}
const count = (account: string, id: string) => runs(account, "readwrite", (r) => {
  const at = Date.now(), no = refused(r, id, at);
  return no ? { gives: no } : { keep: { role: "D", at: [...lately(r, at), at], with: { ...r.with, [id]: (Object.hasOwn(r.with, id) ? r.with[id] : 0) + 1 } }, gives: null };
}).then((no) => { if (no) throw no; });

type AskOpts = Opts & {
  /** asked only where this browser came in after a recovery code itself: whether another of the account's let it in since */
  answered?: () => boolean | Promise<boolean> };

/** Why this browser can't confirm browser `id` now; null: it can. Counts nothing, and doesn't ask the site. */
export async function whyNot(keys: Keys, id: string, o: AskOpts = {}): Promise<CompareError | null> {
  return refusal(keys, await now(keys), id, o);
}
async function refusal(keys: Keys, at: Now, id: string, o: AskOpts): Promise<CompareError | null> {
  const e = current(at, keys.device.id), n = current(at, id);
  if (!e || !n || e.id === n.id) return new CompareError("gone", "that isn't one of the account's other browsers any more");
  if (before(at, e).some((x) => x.id === n.id)) return new CompareError("through", "this browser was let in by that one, or by one that it let in");
  if (e.code && codeRoot(at, e) === codeRoot(at, n)) return new CompareError("same_code", "both came in after the same recovery code");
  if (e.code && !(await o.answered?.())) return new CompareError("unanswered", "this browser came in after a recovery code, and wasn't confirmed itself");
  return runs(keys.account, "readonly", (r) => ({ gives: refused(r, id, Date.now()) }));
}

/** A run on the browser that confirms. */
export class Asked {
  #digits: string | null;
  #left = COMPARE_RULES.typings;
  #next: "start_again" | "tomorrow" | "only_remove" = "start_again";
  private constructor(private readonly keys: Keys, private readonly first: Record<string, any>, digits: string, private readonly n: ChainDevice, private readonly till: number, private readonly t: Transport) { this.#digits = digits; }
  /** Begin with browser `id`, for a press of the person's here; it goes on once they pressed there too. */
  static async start(keys: Keys, id: string, o: AskOpts = {}): Promise<Asked> {
    const t = o.t ?? sameOrigin, till = Date.now() + COMPARE_RULES.runMs;
    const no = await whyNot(keys, id, o);
    if (no) throw no;
    const session = await until(o, till, async () => {
      const r = await t("GET", BASE);
      if (r.status === 404) throw new CompareError("unavailable", "this site can't compare browsers");
      if (r.status === 429) return null;
      if (r.status !== 200 || !Array.isArray(r.json.waiting)) throw new CompareError("server", `the other browser couldn't be asked for (${r.status})`);
      return (r.json.waiting as { session: string; device: string }[]).findLast((x) => x?.device === id)?.session ?? null;
    });
    // (whatever stops it from here on, the other side hears that it's over)
    try {
      const text = await read(t, session, 1);
      if (text === null) throw mismatch();
      // (everything is looked at again: this may have waited for minutes)
      const first = parsed(1, text), at = await now(keys), why = await refusal(keys, at, id, o);
      if (why) throw why;
      const n = current(at, id)!, e = current(at, keys.device.id)!;
      if (first.head !== at.head) throw again();
      if (first.session !== session || !(await good(keys, at, n, first))) throw mismatch();
      await count(keys.account, id);
      const second = await signed(keys, { ...bind(keys, at), step: 2, session, device: e.id, first: await compareHash(first), nonce: b64(random(32)) });
      await post(t, second);
      const third = await until(o, till, async () => { const m = await read(t, session, 3); return m === null ? null : parsed(3, m); });
      const nonce = unb64(third.nonce, 32);
      if (third.session !== session || (await compareCommit(session, n.id, nonce)) !== first.commit) throw mismatch();
      return new Asked(keys, first, await compareDigits({ first, second, nonce, n, e }), n, till, t);
    } catch (x) { end(t, session); throw x; }
  }
  /** What the person typed. Fails, and counts nothing, where the key chain couldn't be read. */
  async check(typed: string): Promise<Checked> {
    const six = typed.replace(/[\s-]/g, "");
    if (this.#digits === null) return { state: "ended", next: this.#next };
    if (!/^[0-9]{6}$/.test(six)) return { state: "not_six" };
    if (Date.now() >= this.till) return this.#stop();
    // (before the digits are looked at, so that an answer never says anything of them where it isn't good)
    const at = await now(this.keys), n = current(at, this.n.id);
    // (from here on in one step: two typings at once are two of the three)
    if (this.#digits === null) return { state: "ended", next: this.#next };
    if (at.head !== this.first.head || !n || !current(at, this.keys.device.id)) { this.cancel(); return { state: "start_again" }; }
    this.#left--;
    if (six === this.#digits) { this.cancel(); return { state: "right" }; }
    return this.#left > 0 ? { state: "wrong", left: this.#left } : this.#stop();
  }
  async #stop(): Promise<Checked> {
    this.cancel();
    const no = await runs(this.keys.account, "readonly", (r) => ({ gives: refused(r, this.n.id, Date.now()) }));
    this.#next = no ? (no.code as "tomorrow" | "only_remove") : "start_again";
    return { state: "ended", next: this.#next };
  }
  /** Over, the digits gone. */
  cancel(): void {
    if (this.#digits === null) return;
    this.#digits = null;
    end(this.t, this.first.session);
  }
}
