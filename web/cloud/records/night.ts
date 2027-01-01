// One night of the records: everything the marks keep (marks.ts), read, cut into parts, encrypted before it leaves, and a
// signed list of the parts, written last.  Without that list a night doesn't count: one that fails leaves none.  Nothing
// calls this yet but its test: the site's own reads, store, schedule and encryption aren't here.

import { HOST_VOLUME_ID } from "../../workspace/e2e/volume-key.mjs";
import { firstLine, linesOf, looks, looksAgain, Opens, waiting, type Beside, type Buckets, type Keys, type Line, type Sizes, type Wait } from "./files.ts";
import { Whole } from "./marks.ts";
import { headOf, noteHeads, type Head } from "./word.ts";
import { noteRead } from "./read.ts";
import { behind, nextNumber, open, Place, type Key, type Said } from "./signed.ts";

export { raiseNumber } from "./signed.ts";

/** Where the records are read */
export interface Source {
  /** the accounts' hashes (what their objects are named by), and an account id's hash */
  accounts(): Promise<string[]>;
  hash(accountId: string): Promise<string>;
  /** an account's older documents' ids */
  documents(account: string): Promise<string[]>;
  /** a database's or an object's lines (marks.ts, lines), all of one moment */
  read(what: string): AsyncIterable<string>;
}
/** Where they go.  `add` refuses a name that is there; `get` refuses what is larger than `most` bytes, before it reads it */
export interface Store {
  add(name: string, bytes: Uint8Array): Promise<void>;
  get(name: string, most: number): Promise<Uint8Array | null>;
  /** every name that begins with this */
  names(prefix: string): Promise<string[]>;
  /** when it was stored, by the store's own clock */
  uploaded(name: string): Promise<Date>;
}
export interface Lock {
  /** the public key, and its fingerprint as the site's code has it: `fingerprint(recipient)` */
  recipient: string;
  fingerprint: string;
  encrypt(recipient: string, bytes: Uint8Array): Promise<Uint8Array>;
}
interface Part { name: string; bytes: number; sha256: string; lines: number }
/** What the night must hold: each database and object, with each of its tables and how many rows it had, none said as 0 */
interface Thing { what: string; tables: Record<string, number> }
/** What one part names and another hasn't, as things were made and removed while the night was read */
interface Between { what: string; why: "made" | "being made" | "gone" | "without its key" | "without its record" }
/** What the night says of people's files (files.ts), in parts that aren't encrypted, and of their keys */
interface Files { parts: Part[]; keys: Omit<Part, "lines"> }
/** files: null, if the night was written without them */
export interface List { ended: string; things: Thing[]; between: Between[]; parts: Part[]; files: Files | null }

/** Of all that was read, what names something else */
class Names {
  private accounts = new Set<string>();
  private volumes = new Map<string, boolean>();
  private made = new Set<string>();
  private deleting = new Set<string>();
  private keys = new Set<string>();
  private keysGone = new Set<string>();
  private docs = new Map<string, "read" | "named" | "deleted">();
  private inDatabase = new Set<string>();
  private read = new Set<string>();
  private listed = new Map<string, string[]>();
  row(what: string, table: string, row: Record<string, unknown>) {
    const [kind, a] = what.split(":"), id = (c: string) => { if (typeof row[c] !== "string" || !row[c]) throw new Error("a row without its name"); return row[c]; };
    if (kind === "own" && table === "volumes") { this.volumes.set(id("vid"), row.state === "creating"); this.listed.set(a, [...this.volumesOf(a), id("vid")]); }
    // (volume.ts: its owner is written once all of it is there; "deciding" is a sweep that hasn't decided)
    if (kind === "vol" && table === "meta" && row.k === "owner") this.made.add(a);
    if (kind === "vol" && table === "meta" && row.k === "deleting" && row.v !== "deciding") this.deleting.add(a);
    if (kind === "acct" && table === "e2e_volume_wraps" && !HOST_VOLUME_ID.test(id("vid"))) this.keys.add(id("vid"));
    if (kind === "acct" && table === "e2e_volumes_gone") this.keysGone.add(id("vid"));
    if (kind === "acct" && table === "docs") this.docs.set(`doc:${a}:${id("doc")}`, row.deleted === null ? "named" : "deleted");
    if (what === "db:share" && table === "accounts") this.inDatabase.add(id("account_id"));
  }
  thing(what: string) { this.read.add(what); if (what.startsWith("acct:")) this.accounts.add(what.slice(5)); }
  /** an account's volumes, as its own list just read names them */
  volumesOf(account: string): string[] { return this.listed.get(account) ?? []; }
  /** the documents an account's own object names that weren't read before it */
  later(account: string): string[] {
    return [...this.docs].filter(([d, s]) => s === "named" && d.startsWith(`doc:${account}:`) && !this.read.has(d)).map(([d]) => d);
  }
  /** `after`: those then read after it */
  async between(hash: Source["hash"], after: ReadonlySet<string>): Promise<Between[]> {
    const out: Between[] = [], add = (what: string, why: Between["why"]) => out.push({ what, why });
    for (const [v, creating] of this.volumes) {
      if (!this.read.has(`vol:${v}`)) throw new Error("a volume that is named wasn't read");
      // (its removal is written twice: by the volume as it begins, and by its account at the end, with its keys gone)
      if (this.deleting.has(v) || this.keysGone.has(v)) add(`vol:${v}`, "gone");
      else if (!this.made.has(v)) add(`vol:${v}`, creating ? "being made" : "without its record");
      else if (!this.keys.has(v)) add(`vol:${v}`, "without its key");
    }
    for (const v of this.keys) if (!this.volumes.has(v) && !this.keysGone.has(v)) add(`vol:${v}`, "made");
    for (const [d, s] of this.docs) if (s === "named" && !this.read.has(d)) throw new Error("a document that is named wasn't read");
    for (const d of this.read) if (d.startsWith("doc:")) { if (after.has(d)) add(d, "made"); else if (this.docs.get(d) !== "named") add(d, "gone"); }
    const now = new Set<string>();
    for (const id of this.inDatabase) now.add(await hash(id));
    for (const a of now) if (!this.accounts.has(a)) add(`acct:${a}`, "made");
    for (const a of this.accounts) if (!now.has(a)) add(`acct:${a}`, "gone");
    return out.sort((x, y) => (x.what < y.what ? -1 : x.what > y.what ? 1 : 0));
  }
}

/** Says in our own words what failed.  What the reads, the store or the encryption said isn't passed on: it may quote */
export class NightError extends Error {
  /** `person`: it won't end by itself, so whatever runs this tells a person the same day */
  constructor(message: string, readonly person = false) { super(message); }
}
/** What is outside: the store, the hash, the encryption.  `what` is said in place of its error */
export async function outside<T>(what: string, f: () => T | Promise<T>): Promise<T> {
  try { return await f(); } catch { throw new NightError(what); }
}
export async function step<T>(what: string, f: () => T | Promise<T>): Promise<T> {
  try { return await f(); } catch (e) { throw e instanceof NightError ? e : new NightError(what); }
}

const utf8 = (s: string) => new TextEncoder().encode(s);
export async function sha256(b: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>))].map((x) => x.toString(16).padStart(2, "0")).join("");
}
export const fingerprint = (recipient: string) => sha256(utf8(recipient));
/** (the number is in the name: whoever counts the nights sees one that is missing) */
const folder = (number: number) => `night/${String(number).padStart(12, "0")}`;
/** The largest list, encrypted: none larger is written, and none is opened */
export const LIST_MOST = 64 << 20;

/** Of the store's names, the nights: whole by their names (they have their list), begun and not finished, and, between the first and the last, those of which nothing is there */
export function nightsIn(names: string[]): { listed: number[]; begun: number[]; missing: number } {
  const all = new Map<number, boolean>();
  for (const n of names) { const m = /^night\/(\d{12})\/(.*)$/.exec(n); if (m) all.set(Number(m[1]), all.get(Number(m[1])) || m[2] === "list.age"); }
  const numbers = [...all.keys()].sort((a, b) => b - a);
  return { listed: numbers.filter((n) => all.get(n)), begun: numbers.filter((n) => !all.get(n)), missing: numbers.length ? numbers[0] - numbers[numbers.length - 1] + 1 - numbers.length : 0 };
}

/** A step of the night */
const part = <T>(what: string, f: () => T | Promise<T>) => step(`the night doesn't count: ${what}`, f);

export interface Written { number: number; at: string; list: List; keys: Keys | null; sizes: Sizes | null; lines: (() => AsyncGenerator<Line>) | null }
/**
 * Writes one night.  The order matters: an account's list of volumes, its volumes, its documents, then its own object, and
 * the databases last of all.  A volume's key is stored after the volume was made (server.ts asks the volume first), so
 * read this way round the key of a volume in the night is there too, unless it wasn't stored yet.  What was made or
 * removed meanwhile is named in the list (`between`), by what the site itself wrote down of it; a volume or a document that
 * is named and wasn't read ends the night.
 *
 * `files`: the site's buckets.  They are looked at before all of that: a key is stored before a HEAD needs it, so the keys of a
 * HEAD read now are among the rows read later.  `beside`: what compares each volume with its files, as they are listed.
 * `lines`: what the night says of the files, read back from the store; this side needs no key for it.
 */
export async function writeNight(o: {
  source: Source; store: Store; lock: Lock; db: Parameters<typeof nextNumber>[0]; signingKey: string; site: string;
  databases: string[]; files: Buckets | null; now?: () => Date; partBytes?: number; wait?: Wait; beside?: Beside;
}): Promise<Written> {
  // (first of all: another public key, and nothing is read or written)
  if ((await fingerprint(o.lock.recipient)) !== o.lock.fingerprint) throw new NightError("the records' public key isn't the one this release knows: nothing was written");
  if (!o.databases.includes("share")) throw new NightError("a night without the share database: nothing was written");
  const now = o.now ?? (() => new Date()), at = now().toISOString(), limit = o.partBytes ?? 4 << 20;
  const place = await part("the share database couldn't be asked", () => Place.take(o.db, "night"));
  if (!place) throw new NightError("the night doesn't count: another one is being written");
  try { return await oneNight(o, place, now, at, limit); } finally { await place.leave(); }
}
async function oneNight(o: Parameters<typeof writeNight>[0], place: Place, now: () => Date, at: string, limit: number): Promise<Written> {
  // (this side has no key to open a list, so their names say which there are; a night that was begun has used its own number up)
  const newest = async (but = 0) => { const { listed, begun } = nightsIn(await part("the nights in the store couldn't be listed", () => o.store.names("night/"))); return Math.max(0, ...[...listed, ...begun].filter((n) => n !== but)); };
  const before = await newest(), number = await part("there is no number for it", () => nextNumber(o.db, "night"));
  // (seen here only so that nothing is read in vain: it counts when it is signed)
  if (number <= before) throw new NightError(`the night doesn't count: ${behind(number, before)}`, true);
  const dir = folder(number), parts: Part[] = [], things: Thing[] = [];
  const names = new Names(), after = new Set<string>();
  let held: string[] = [], size = 0;
  const flush = async () => {
    if (!held.length) return;
    const bytes = await part("a part couldn't be encrypted", () => o.lock.encrypt(o.lock.recipient, utf8(held.join("\n") + "\n"))), name = `${dir}/part-${String(parts.length + 1).padStart(6, "0")}.age`;
    await part("a part couldn't be stored", () => o.store.add(name, bytes));
    parts.push({ name, bytes: bytes.length, sha256: await sha256(bytes), lines: held.length });
    held = []; size = 0;
  };
  const line = async (s: string) => {
    held.push(s);
    if ((size += s.length) >= limit) await flush();
  };
  const read = (what: string) => part(`one ${what.slice(0, what.indexOf(":") + 1)} couldn't be read whole`, async () => {
    const whole = new Whole();
    names.thing(what);
    await line(JSON.stringify({ from: what }));
    for await (const l of o.source.read(what)) {
      const r = whole.take(l);
      if (r) { names.row(what, r.table, r.row); opens.row(what, r.table, r.row); }
      await line(l);
    }
    const tables = whole.end();
    if (what === "db:share" && !("accounts" in tables)) throw new Error("not the share database");
    things.push({ what, tables });
  });
  let kept = Date.now();
  const heads: Head[] = [];
  // (so that no other night begins while this one goes on)
  const still = async () => { if (Date.now() - kept > 60_000) { kept = Date.now(); if (!(await part("the share database couldn't be asked", () => place.renew()))) throw new NightError("the night doesn't count: another one was begun meanwhile"); } };
  const opens = new Opens(!!o.files?.folders), sizes: Sizes = new Map(), strange = new Set<string>(), lookedAt: Part[] = [];
  const said = async (all: AsyncIterable<Line>) => {
    let some: string[] = [], size = 0;
    const out = async () => {
      if (!some.length) return;
      const bytes = utf8([firstLine(number, lookedAt.length + 1), ...some].join("\n") + "\n"), name = `${dir}/files-${String(lookedAt.length + 1).padStart(6, "0")}`;
      await part("what it says of the files couldn't be stored", () => o.store.add(name, bytes));
      lookedAt.push({ name, bytes: bytes.length, sha256: await sha256(bytes), lines: some.length });
      some = []; size = 0;
    };
    for await (const l of all) { const s = JSON.stringify(l), h = await headOf(l); if (h) heads.push(h); some.push(s); if ((size += s.length) >= limit) await out(); await still(); }
    await out();
  };
  if (o.files) await part("the site's files couldn't be looked at", () => said(looks(o.files!, strange, o.wait ?? waiting, sizes, o.beside)));
  for (const a of await part("the accounts couldn't be listed", () => o.source.accounts())) {
    await still();
    await read(`own:${a}`);
    for (const v of names.volumesOf(a)) await read(`vol:${v}`);
    for (const d of await part("an account's documents couldn't be listed", () => o.source.documents(a))) await read(`doc:${a}:${d}`);
    await read(`acct:${a}`);
    for (const d of names.later(a)) { after.add(d); await read(d); }
  }
  for (const d of o.databases) await read(`db:${d}`);
  await flush();
  const between = await part("its parts don't fit together", () => names.between((id) => o.source.hash(id), after));
  // (a restore would refuse it: storedThen)
  if (now().getTime() - Date.parse(at) > APART_MS) throw new NightError("the night doesn't count: it took more than a day");
  let files: Files | null = null, keys: Keys | null = null;
  if (o.files) {
    await part("the site's files couldn't be looked at", () => said(looksAgain(o.files!, o.wait ?? waiting)));
    keys = await part("its keys don't fit together", async () => { const there = new Map<string, string>(); for (const id of opens.accounts) there.set(id, await o.source.hash(id)); return opens.end(strange, number, lookedAt.length, Date.parse(at), there); });
    const bytes = utf8(JSON.stringify(keys)), name = `${dir}/keys`;
    await part("what it says of the keys couldn't be stored", () => o.store.add(name, bytes));
    files = { parts: lookedAt, keys: { name, bytes: bytes.length, sha256: await sha256(bytes) } };
  }
  const list: List = { ended: now().toISOString(), things, between, parts, files };
  const its = await part("it couldn't be signed", () => place.sign(o.signingKey, { v: 1, kind: "night", site: o.site, at, number }, JSON.stringify(list), () => newest(number)));
  if ("refused" in its) throw new NightError(`the night doesn't count: ${its.refused}`, its.person);
  const bytes = await part("its list couldn't be encrypted", () => o.lock.encrypt(o.lock.recipient, its.signed)), name = `${dir}/list.age`;
  if (bytes.length > LIST_MOST) throw new NightError("the night doesn't count: its list is larger than a restore opens");
  if (!place.sure) throw new NightError("the night doesn't count: it took too long, and another one may have been begun");
  try { await o.store.add(name, bytes); } catch {
    // (the answer may have been lost, not the list: what is there says it)
    let stored: Uint8Array | null;
    try { stored = await o.store.get(name, LIST_MOST); } catch { throw new NightError(`it isn't known whether night ${number} counts: its list may have been stored`); }
    if (!stored) throw new NightError("the night doesn't count: its list couldn't be stored");
    if (stored.length !== bytes.length || (await sha256(stored)) !== (await sha256(bytes))) throw new NightError(`the night doesn't count: another list lies in the place of night ${number}'s`);
  }
  // (it counts whether this is written or not: if it isn't, the site only remembers longer what was deleted)
  if (o.files) await noteRead(o.db, Date.parse(at)).catch(() => {});
  // (nor whether this is: then the second copy's word of this night says nothing to the site, and no old version is removed by it)
  if (keys) await noteHeads(o.db, number, heads, keys).catch(() => {});
  return { number, at, list, keys, sizes: o.files ? sizes : null, lines: files && filesSaid(o, number, files).lines };
}

/** keys: every key the site has signed with (signed.ts).  `decrypt` gives at most `most` bytes, else it refuses: what is encrypted may be anybody's */
export interface Reading { store: Store; decrypt(bytes: Uint8Array, most: number): Promise<Uint8Array>; keys: Key[]; site: string }
/** Encrypting only adds bytes: what comes out larger than what went in isn't ours */
export const opened = async (o: Pick<Reading, "decrypt">, name: string, b: Uint8Array): Promise<Uint8Array> => {
  const out = await outside(`${name} can't be decrypted with this key`, () => o.decrypt(b, b.length));
  if (out.length > b.length) throw new NightError(`${name} is larger than it may be`);
  return out;
};
export const fetched = async (o: Pick<Reading, "store">, name: string, most: number): Promise<Uint8Array | null> => {
  const b = await outside(`${name} couldn't be read from the store`, () => o.store.get(name, most));
  if (b && b.length > most) throw new NightError(`${name} is larger than it may be`);
  return b;
};

/** The most that may lie between the time that is signed and the time at which the store took it.  Whoever has a key that
 * ended signs an earlier time, but can't have stored it then */
const APART_MS = 24 * 3600_000;
export async function storedThen(o: Pick<Reading, "store">, name: string, signed: string): Promise<void> {
  const t = await outside(`the store couldn't say when it took ${name}`, async () => { const d = await o.store.uploaded(name); return d.toISOString(); });
  if (!(Math.abs(Date.parse(t) - Date.parse(signed)) <= APART_MS)) throw new NightError(`${name} is signed as of ${signed}, and the store took it on ${t}, more than a day apart`);
}

/** A night's list, checked: signed by a key of this site's while it was good, as a night, and for the number its folder says */
export async function nightList(o: Reading, number: number): Promise<Said & { list: List }> {
  const name = `${folder(number)}/list.age`, b = await fetched(o, name, LIST_MOST);
  if (!b) throw new Error(`night ${number} has no list: it was never finished`);
  const said = await open(o.keys, { kind: "night", site: o.site }, await opened(o, name, b));
  if (said.number !== number) throw new Error(`the list of night ${said.number} lies in the folder of night ${number}`);
  await storedThen(o, name, said.at);
  return Object.assign(said, { list: await outside(`${name} isn't a list`, () => JSON.parse(said.text)) });
}

/**
 * Its lines.  Each part is compared with the list before it is opened; then the parts must hold just the things the list
 * names, in its order, each table with its count of rows, and what one names and another hasn't must be as the list says.
 * It's known to be whole only once the last line was given: who uses it reads it to its end first.
 */
export async function* nightLines(o: Reading & Pick<Source, "hash">, number: number): AsyncGenerator<{ from: string; line: string }> {
  const { list } = await nightList(o, number), names = new Names(), after = new Set(list.between.filter((b) => b.why === "made" && b.what.startsWith("doc:")).map((b) => b.what));
  if (!list.things.some((t) => t.what === "db:share")) throw new Error("the night has no share database");
  let from = "", whole: Whole | null = null, i = 0;
  for (const p of list.parts) {
    const b = await fetched(o, p.name, p.bytes);
    if (!b || b.length !== p.bytes || (await sha256(b)) !== p.sha256) throw new Error(`${p.name} isn't the one its list names`);
    const lines = (await outside(`${p.name} isn't text`, async () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await opened(o, p.name, b)))).split("\n");
    if (lines.pop() !== "" || lines.length !== p.lines) throw new Error(`${p.name} isn't whole`);
    for (const l of lines) {
      if (!whole) {
        const want = list.things[i]?.what;
        if (!want || l !== JSON.stringify({ from: want })) throw new Error(`${p.name} holds something else than its list says`);
        from = want; whole = new Whole(); names.thing(from);
        continue;
      }
      const r = whole.take(l);
      if (r) names.row(from, r.table, r.row);
      yield { from, line: l };
      if (whole.done) {
        if (JSON.stringify(whole.end()) !== JSON.stringify(list.things[i].tables)) throw new Error(`${p.name} holds other tables or rows than its list says`);
        whole = null; i++;
      }
    }
  }
  if (whole || i !== list.things.length) throw new Error("the night isn't whole");
  if (JSON.stringify(await names.between((id) => outside("an account's hash couldn't be made", () => o.hash(id)), after)) !== JSON.stringify(list.between)) throw new Error("the night's parts don't fit together as its list says");
}

/** What a night says of people's files, by its list's own part of them: each compared with what that says first */
function filesSaid(o: Pick<Reading, "store">, number: number, files: Files): { keys: () => Promise<Keys>; lines: () => AsyncGenerator<Line> } {
  const text = async (p: Omit<Part, "lines">) => {
    const b = await fetched(o, p.name, p.bytes);
    if (!b || b.length !== p.bytes || (await sha256(b)) !== p.sha256) throw new NightError(`${p.name} is ${b ? "another one than" : "missing, and"} its list names${b ? "" : " it"}`);
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b);
  };
  return { async keys() {
    const keys = JSON.parse(await text(files.keys)) as Keys;
    if (keys.night !== number || keys.parts !== files.parts.length) throw new NightError(`${files.keys.name} is of another night`);
    return keys;
  }, async *lines() {
    for (const [i, p] of files.parts.entries()) { const l = linesOf(await text(p), number, i + 1); if (!l || l.length !== p.lines) throw new NightError(`${p.name} isn't whole, or of another night`); for (const x of l) yield JSON.parse(x) as Line; }
  } };
}
/** The same of a signed night, by its list (for which the key is needed) */
export async function nightFiles(o: Reading, number: number): Promise<{ said: Said & { list: List }; keys: Keys; lines: () => AsyncGenerator<Line> }> {
  const said = await nightList(o, number), { files } = said.list;
  if (!files) throw new NightError(`night ${number} says nothing of the files`);
  const { keys, lines } = filesSaid(o, number, files);
  return { said, keys: await keys(), lines };
}
