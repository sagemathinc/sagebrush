// One saved folder into the second copy at once, ahead of the night: for one that its person puts away from their disk, which
// goes only once the second copy says that it has that very version.
//   - The site writes down the folder as it lies in its bucket, and its rows, as a night does: `folder/NUMBER/files`, for the
//     copier, and `folder/NUMBER/list.age`, signed and encrypted, last (writeFolder).  One without its list doesn't count.
//   - The copier looks for new ones every minute or so, copies the files, then those two, and says so with a word of its own
//     (copyFolders).  It only adds, so a night may be running beside it; the next night has the folder like any other.
//   - The site checks the word: this folder with this HEAD, by its hash (hearFolder).
//   - A restore takes those that were written after its night began, as that night may not know them (foldersSince).
// Nothing calls this yet but its test.

import { differs, isShut, kept, names, store, type Copy, type Hash, type Nights } from "./copier.ts";
import { again, beside, Failing, firstLine, isFolder, isVolume, linesOf, look, unb64, volumeBucket, volumePlace, waiting, type Buckets, type FileLine, type Line, type PlaceLine, type VolumeLine, type Wait } from "./files.ts";
import { plain, SHARE } from "./marks.ts";
import { fetched, fingerprint, LIST_MOST, NightError, opened, outside, sha256, step, storedThen, type Lock, type Reading, type Store } from "./night.ts";
import { each } from "./releases.ts";
import { keepRight, stillRight, type Early } from "./soon.ts";
import { nextNumber, open, Place, sign, type Db, type Key } from "./signed.ts";

type Row = Record<string, unknown>;
/** Its rows: the share database's, and its password as it's sealed for the account, in the account's own object */
export interface Rows { drive: Row; wraps: Row[] }
interface List { volume: string; account: string; files: { bytes: number; sha256: string }; rows: Rows }

const utf8 = (s: string) => new TextEncoder().encode(s), dir = (n: number) => `folder/${String(n).padStart(12, "0")}/`, HEX64 = /^[0-9a-f]{64}$/, WORD = 4096, FRESH_MS = 10 * 60_000;
/** Those with their list, the newest first; and the highest number of any */
function numbers(all: string[]): { listed: number[]; top: number } {
  const n = (r: RegExp) => all.flatMap((x) => { const m = r.exec(x); return m ? [Number(m[1])] : []; });
  return { listed: n(/^folder\/(\d{12})\/list\.age$/).sort((a, b) => b - a), top: n(/^folder\/(\d{12})\//).reduce((a, b) => Math.max(a, b), 0) };
}

/** The site's half.  `rows`: asked after the files were looked at, with the hash of its account.  `head`: the version that is held; another one in the bucket, and nothing is written.
 * null: another one is being written just now, and this is asked again in a moment */
export async function writeFolder(o: {
  buckets: Buckets; volume: string; head: string; rows(): Promise<{ account: string } & Rows>; store: Store; lock: Lock; db: Db; signingKey: string; site: string; now?: () => Date; wait?: Wait;
}): Promise<{ number: number } | null> {
  if ((await fingerprint(o.lock.recipient)) !== o.lock.fingerprint) throw new NightError("the records' public key isn't the one this release knows: nothing was written");
  const b = o.buckets[volumeBucket(o.volume)], wait = o.wait ?? waiting, now = o.now ?? (() => new Date());
  if (!isFolder(o.volume) || !b) throw new NightError("that isn't a saved folder");
  const place = await outside("the share database couldn't be asked", () => Place.take(o.db, "folder"));
  if (!place) return null;
  try {
    const at = now().toISOString(), line = await look(b, o.volume, [], wait, new Failing("the folder"), new Map()), small = await beside(b, o.volume, wait);
    if (line.why || !line.head) throw new NightError(`the folder can't be copied: ${line.why ?? "it has no HEAD"}`);
    if ((await sha256(unb64(line.head))) !== o.head) throw new NightError("the folder has another version than the one that is held");
    const { account, drive, wraps } = await outside("its rows couldn't be read", () => o.rows());
    if (drive.volume !== o.volume || !HEX64.test(account) || !wraps.every((w) => w.vid === o.volume)) throw new NightError("these rows are another folder's");
    if (drive.deleting != null || drive.goes != null) throw new NightError("its deletion was asked for");
    const out = (r: Row, without: object = {}) => Object.fromEntries(Object.entries(r).filter(([c]) => !Object.hasOwn(without, c)).map(([c, v]) => [c, plain(v as Parameters<typeof plain>[0])]));
    const ways = (SHARE.host_drives as { without: Record<string, string> }).without;
    const newest = async () => numbers(await outside("the store couldn't be listed", () => o.store.names("folder/"))).top;
    const number = await outside("there is no number for it", () => nextNumber(o.db, "folder"));
    const files = utf8([firstLine(number, 1), JSON.stringify(line), ...small.map((s) => JSON.stringify(s))].join("\n") + "\n");
    const list: List = { volume: o.volume, account, files: { bytes: files.length, sha256: await sha256(files) }, rows: { drive: out(drive, ways), wraps: wraps.map((w) => out(w)) } };
    const its = await outside("it couldn't be signed", () => place.sign(o.signingKey, { v: 1, kind: "folder", site: o.site, at, number }, JSON.stringify(list), newest));
    if ("refused" in its) throw new NightError(`the folder wasn't written down: ${its.refused}`, its.person);
    const sealed = await outside("it couldn't be encrypted", () => o.lock.encrypt(o.lock.recipient, its.signed));
    if (files.length > LIST_MOST || sealed.length > LIST_MOST) throw new NightError("the folder's list is larger than a restore opens");
    await outside("it couldn't be stored", () => o.store.add(`${dir(number)}files`, files));
    await outside("it couldn't be stored", () => o.store.add(`${dir(number)}list.age`, sealed));
    return { number };
  } finally { await place.leave(); }
}

/** What its unencrypted file says: the folder, then its small files */
function said(b: Uint8Array, number: number): { line: VolumeLine; small: PlaceLine[] } {
  const l = linesOf(new TextDecoder("utf-8", { fatal: true }).decode(b), number, 1)?.map((x) => JSON.parse(x) as Line), [line, ...small] = l ?? [];
  if (!line || !isVolume(line) || !isFolder(line.volume) || !line.head || line.why || !Array.isArray(line.files) || small.some(isVolume)) throw new NightError(`${dir(number)}files isn't whole, or of another folder`);
  return { line, small: small as PlaceLine[] };
}

/** What the copier's word says that it read.  `sum`: the SHA-256 of a text with a line for each file that lies under the folder's place in the
 * store, needed by its version or not: "<SHA-256 of the bytes that were read> <length> <name>\n", by the names' bytes ("HEAD", "repo/config",
 * "repo/data/ab/…").  So its computer, which alone can open the version, makes the same text and sees that nothing is missing in it.
 * `from`: when the reading began */
export interface WasRead { sum: string; files: number; bytes: number; from: string }
/** Of the hold (../store/held.ts), as it was read before the first of them and after the last: its id, when the volume was made (with the volume's
 * own id that is its life), and the number that HEAD gives its version.  A folder that nothing holds: "" and null */
export interface OfHold { hold: string; made: number | null; generation: number | null }
/** What the site is told: all of it is signed.  `word`: the signed bytes themselves, for its computer, which knows the copier's public key by itself */
export interface Heard extends WasRead, OfHold { number: number; word: Uint8Array }
const size = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
/** What was read and found right of a folder that waits: by its name, the sum and the length */
export type Right = Map<number, { from: string; sums: Map<string, [sum: string, size: number]> }>;
export async function readText(sums: Iterable<[name: string, [sum: string, size: number]]>): Promise<{ sum: string; files: number; bytes: number }> {
  const l = [...sums].map(([name, [sum, size]]) => ({ by: utf8(name), line: `${sum} ${size} ${name}\n`, size }));
  l.sort((a, b) => { for (let i = 0; i < a.by.length && i < b.by.length; i++) if (a.by[i] !== b.by[i]) return a.by[i] - b.by[i]; return a.by.length - b.by.length; });
  return { sum: await sha256(utf8(l.map((x) => x.line).join(""))), files: l.length, bytes: l.reduce((n, x) => n + x.size, 0) };
}
const HOLDS = "_sb/held/", HOLD = /^[0-9a-f]{32}$/;
/** what the copy has of the copier's words that the site has answered: names only */
const told = (n: number) => `here/${String(n).padStart(12, "0")}`;
/**
 * The copier's half: every new one, the oldest first.  One that can't be copied whole waits for the next time, and the others go
 * on.  Its word is for every file that the store has of the folder: each is read there and compared by the bytes that came, also
 * one that the copy has since an earlier save, which is only not sent again.  Which files the version needs is in its sealed index:
 * whether they are all there only its computer can say.  `post`: takes the word to the site and brings its answer, true or false; it's
 * sent again until there is one.  `early`: what was read while the folder arrived (soon.ts).  `right`: by its number, what of one that waits was read and found right, so that the next try goes on from there.
 * One that was taken back, or is held anew, since the site wrote its list: that list is over, and no word goes out for it
 */
export async function copyFolders(o: { buckets: Buckets; nights: Nights; files: Copy; records: Copy; hash: Hash; lock: Lock; shut: () => Promise<boolean>; wait?: Wait; say: { key: string; site: string; now: () => Date; post(word: Uint8Array): Promise<unknown> }; right?: Right; early?: Early }): Promise<{ copied: string[]; waits: { number: number; why: string }[] }> {
  const wait = o.wait ?? waiting, out = { copied: [] as string[], waits: [] as { number: number; why: string }[] };
  const { listed } = numbers(await outside("the site's folders couldn't be listed", () => again(wait, () => o.nights.names("folder/")))), done = await names(o.files, "here/", wait), left = listed.filter((n) => !done.has(told(n))).reverse();
  if (!left.length) return out;
  const there = await names(o.records, "folder/", wait), right: Right = o.right ?? new Map();
  for (const n of right.keys()) if (!left.includes(n)) right.delete(n);
  for (const n of left) {
    if (await isShut(o)) throw new NightError("the site is shut, or doesn't say that it isn't: nothing was copied");
    try {
      const get = async (name: string) => { const b = await outside(`${name} couldn't be read`, () => again(wait, () => o.nights.get(name, LIST_MOST))); if (!b) throw new NightError(`${name} isn't there any more`); return b; };
      const files = await get(`${dir(n)}files`), { line, small } = said(files, n), of = volumeBucket(line.volume), from = o.buckets[of];
      if (!from) throw new NightError("this copier can't reach the store of people's folders");
      const own = volumePlace(line.volume), had = right.get(n), was = had ?? (o.early && (await stillRight(o, line.volume, o.early))) ?? { from: o.say.now().toISOString(), sums: new Map<string, [string, number]>() }; right.set(n, was);
      // (only what this list names)
      if (!had) { const all = new Map(line.files.map((f) => [f[0], f[1]])); for (const [name, [, size]] of was.sums) if (all.get(name) !== size) was.sums.delete(name); }
      const bytesOf = (name: string) => outside(`${name} couldn't be read from the site`, () => again(wait, async () => { const x = (await from.get(name)) as { arrayBuffer(): Promise<ArrayBuffer> } | null; return x && new Uint8Array(await x.arrayBuffer()); }));
      const mark = small.find((s) => s.place === HOLDS)?.files.find((f) => f[0] === line.volume), same = async (): Promise<Uint8Array | null> => { const b = await bytesOf(HOLDS + line.volume); return b && !(await differs(o.hash, HOLDS, mark!, b)) ? b : null; };
      const over = async () => { await store(o.files, told(n), new Uint8Array(0), wait); right.delete(n); };
      const sum = await sha256(unb64(line.head!));
      let held: OfHold = { hold: "", made: null, generation: null };
      if (mark) {
        const b = await same();
        if (!b) { await over(); continue; }
        const h = await outside("what holds it can't be read", () => JSON.parse(new TextDecoder().decode(b)) as { hold?: unknown; created?: unknown; generation?: unknown; sum?: unknown; state?: unknown } | null);
        if (typeof h?.hold !== "string" || !HOLD.test(h.hold) || !size(h.created) || !(h.generation === null || size(h.generation))) throw new NightError("what holds it can't be read");
        // (held for another version than its list's, or not any more)
        if (h.sum !== sum || (h.state !== "begun" && h.state !== "final")) { await over(); continue; }
        held = { hold: h.hold, made: h.created, generation: h.generation };
      }
      {
        const have = await names(o.files, own, wait);
        const all = [...line.files.map((f) => ({ place: own, f, size: f[1] })), ...small.flatMap((s) => s.files.filter((f) => f !== mark).map((f) => ({ place: s.place, f, size: f[1] })))];
        await each(all, async ({ place, f }) => {
          const to = kept(place, f), name = place === own ? f[0] : `/${place}${f[0]}`;
          // (what is remembered says that it was read; that the copy has it is asked anew, as the word says that too)
          if (was.sums.has(name) && (to.sealed || have.get(to.name) === f[1])) return;
          const bytes = await bytesOf(place + f[0]);
          const bad = bytes ? await differs(o.hash, place, f, bytes) : "was gone";
          if (bad) throw new NightError(`${f[0]} ${bad}`);
          if (to.sealed || have.get(to.name) !== f[1]) await store(o.files, to.name, to.sealed ? await outside("a file couldn't be encrypted", () => o.lock.encrypt(o.lock.recipient, bytes!)) : bytes!, wait);
          // (of the bytes that came, never what the name says)
          was.sums.set(name, [await sha256(bytes!), bytes!.length]);
        });
        // (HEAD last, as it is the one that says which version this is)
        const head = await bytesOf(`${own}HEAD`), meant = unb64(line.head!);
        if (!head || head.length !== meant.length || !head.every((x, i) => x === meant[i])) throw new NightError(`HEAD ${head ? "was changed" : "was gone"}`);
        was.sums.set("HEAD", [await sha256(head), head.length]);
        for (const [name, b] of [[`${dir(n)}files`, files], [`${dir(n)}list.age`, await get(`${dir(n)}list.age`)]] as const) if (!there.has(name)) await store(o.records, name, b, wait);
      }
      if (mark) {
        const b = await same();
        if (!b) { await over(); continue; }
        await store(o.files, kept(HOLDS, mark).name, kept(HOLDS, mark).sealed ? await outside("a file couldn't be encrypted", () => o.lock.encrypt(o.lock.recipient, b)) : b, wait);
      }
      out.copied.push(line.volume);
      const read: WasRead = { ...(await readText([...was.sums].filter(([name]) => name[0] !== "/"))), from: was.from };
      const word = await sign(o.say.key, { v: 1, kind: "here", site: o.say.site, at: o.say.now().toISOString(), number: n }, JSON.stringify({ folder: line.volume, head: sum, ...held, written: true, read }));
      if (typeof (await step("the site took no word", () => o.say.post(word))) !== "boolean") throw new NightError("the site's answer can't be read");
      await store(o.files, told(n), new Uint8Array(0), wait);
      right.delete(n); if (o.early) keepRight(o.early, line.volume, was.from, line.files, was.sums, o.say.now().getTime());
    } catch (e) { out.waits.push({ number: n, why: e instanceof NightError ? e.message : "something failed" }); }
  }
  return out;
}

/** The site's half of the word.  `keys`: the copier's alone.  `here`: whether that folder is held with this very HEAD (its sha256) and by this
 * very hold, and if it is, that is written down with what was read, in one step; what it gives is the answer.  `number`: the list's */
export async function hearFolder(o: { keys: Key[]; site: string; now: () => Date; shut: () => Promise<boolean>; here(folder: string, head: string, read: Heard): Promise<boolean> }, word: Uint8Array): Promise<boolean> {
  if (word.length > WORD) throw new NightError("the word is longer than it may be");
  const it = await outside("the word isn't the second copy's", () => open(o.keys, { kind: "here", site: o.site }, word));
  if (!(Math.abs(o.now().getTime() - Date.parse(it.at)) <= FRESH_MS)) throw new NightError("the word is too old, or a clock is wrong");
  const x = await outside("the word can't be read", () => JSON.parse(it.text) as { folder?: unknown; head?: unknown; written?: unknown; read?: Partial<WasRead> } & { [K in keyof OfHold]?: unknown } | null), r = x?.read;
  if (typeof x?.folder !== "string" || !isFolder(x.folder) || typeof x.head !== "string" || !HEX64.test(x.head)) throw new NightError("the word can't be read");
  if (x.written !== true || typeof x.hold !== "string" || !(x.hold === "" ? x.made === null && x.generation === null : HOLD.test(x.hold) && size(x.made) && (x.generation === null || size(x.generation)))) throw new NightError("the word doesn't say what holds it");
  if (typeof r?.sum !== "string" || !HEX64.test(r.sum) || !size(r.files) || !size(r.bytes) || typeof r.from !== "string" || !/^\d{4}-\d\d-\d\dT[\d:.]{12}Z$/.test(r.from) || !(Date.parse(r.from) <= Date.parse(it.at))) throw new NightError("the word doesn't say what was read");
  if (await o.shut().catch(() => true)) throw new NightError("the site is shut");
  return (await o.here(x.folder, x.head, { hold: x.hold, made: x.made as number | null, generation: x.generation as number | null, sum: r.sum, files: r.files, bytes: r.bytes, from: r.from, number: it.number, word })) === true;
}

export interface OneFolder { number: number; at: string; account: string; line: VolumeLine; small: PlaceLine[]; rows: Rows }
/** For a restore: of each folder the newest that was written after this time, each checked as a night is.  One that can't be used is said */
export async function foldersSince(o: Reading, at: string, tell: string[]): Promise<OneFolder[]> {
  const out = new Map<string, OneFolder>();
  for (const n of numbers(await outside("the copy's folders couldn't be listed", () => o.store.names("folder/"))).listed) {
    try {
      const name = `${dir(n)}list.age`, b = await fetched(o, name, LIST_MOST);
      if (!b) throw new NightError(`${name} isn't there any more`);
      const bytes = await opened(o, name, b), it = await outside(`${name} isn't signed by this site`, () => open(o.keys, { kind: "folder", site: o.site }, bytes));
      if (it.number !== n) throw new NightError(`${name} is of another number`);
      // (the numbers are signed in their order, so all the others are older)
      if (it.at <= at) break;
      await storedThen(o, name, it.at);
      const list = await outside(`${name} can't be read`, () => JSON.parse(it.text) as List), f = await fetched(o, `${dir(n)}files`, list.files.bytes);
      if (!f || f.length !== list.files.bytes || (await sha256(f)) !== list.files.sha256) throw new NightError(`${dir(n)}files is ${f ? "another one than" : "missing, and"} its list names${f ? "" : " it"}`);
      const { line, small } = said(f, n);
      if (line.volume !== list.volume) throw new NightError(`${dir(n)}files is of another folder`);
      if (!out.has(line.volume)) out.set(line.volume, { number: n, at: it.at, account: list.account, line, small, rows: list.rows });
    } catch (e) { tell.push(`One folder that was put away since that night can't be used: ${e instanceof NightError ? e.message : `folder/${n} can't be read`}.`); }
  }
  return [...out.values()].sort((a, b) => a.number - b.number);
}

/** Its rows into what a restore writes, as each database or object is about to be closed.  Gives what doesn't fit, by folder; `alone`: those the account's recovery code doesn't open */
export class FolderRows {
  readonly bad = new Map<string, string>(); readonly alone = new Set<string>();
  private wrapped = new Set<string>();
  constructor(private folders: OneFolder[], private value: (v: unknown) => null | number | string | Uint8Array) {}
  into(what: string, db: { run(sql: string, v?: (null | number | string | Uint8Array)[]): void; all(sql: string): Row[] }) {
    const put = (how: string, table: string, r: Row) => { const c = Object.keys(r); db.run(`${how} INTO ${table} (${c.map((x) => `"${x.replaceAll('"', '""')}"`).join(", ")}) VALUES (${c.map(() => "?").join(", ")})`, c.map((x) => this.value(r[x]))); };
    for (const f of this.folders) if (what === `acct:${f.account}`) {
      const epoch = db.all("SELECT epoch FROM e2e_head")[0]?.epoch;
      for (const w of f.rows.wraps) put("INSERT OR REPLACE", "e2e_volume_wraps", w);
      if (epoch === undefined || !f.rows.wraps.some((w) => w.recipient_kind === "account-epoch" && w.recipient_id === String(epoch))) this.alone.add(f.line.volume);
      this.wrapped.add(f.line.volume);
    }
    if (what === "db:share") {
      const people = new Set(db.all("SELECT account_id FROM accounts").map((r) => r.account_id));
      for (const f of this.folders) {
        const v = f.line.volume;
        if (!this.wrapped.has(v) || !people.has(f.rows.drive.account_id)) { this.bad.set(v, "its account isn't in this night"); continue; }
        // (all of it or nothing: where another folder has its place, that one stays)
        db.run("SAVEPOINT folder");
        try { db.run("DELETE FROM host_drives WHERE volume = ?", [v]); put("INSERT", "host_drives", f.rows.drive); } catch { db.run("ROLLBACK TO folder"); this.bad.set(v, "its row doesn't fit into this night's records: its computer has another folder there"); }
        db.run("RELEASE folder");
      }
    }
  }
}
