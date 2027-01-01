// The second copy's word to the site, after each night: which volumes it has whole, and which of their packs it has read in full
// as they lie in the site's bucket.  The site removes old versions of a volume only after it (../sync/old-versions.ts): so it can
// hold a deletion back, and no word means that nothing goes.
//   - The night writes down each HEAD it found, in the site's own database (noteHeads).  The copier names a HEAD by its hash
//     alone; its number, its account and its line come from there, never from the copier.
//   - The copier signs with a key of its own, of which the site has the public half (say).
//   - The site checks that and passes it on to the volume's object (hear).
// It asks first which volumes wait for it at all, and names the packs of those alone.  `mark`: what a volume's object gives for as
// long as what it was told counts; with another one all of it is said anew.

import { hashIn, isFolder, isVolume, unb64, type Keys, type Line } from "./files.ts";
import { NightError, outside, sha256, step } from "./night.ts";
import { open, sign, type Db, type Key } from "./signed.ts";
import { VOLUME_ID } from "../../workspace/e2e/volume-key.mjs";

const HEX64 = /^[0-9a-f]{64}$/, LINE = /^[A-Za-z0-9_-]{1,64}$/;
/** how many nights' HEADs the site keeps */
const NIGHTS = 14;
const ROWS = 100;

/** A HEAD the night can use: by its volume, its hash and its number */
export type Head = [volume: string, sha256: string, generation: number];
export async function headOf(l: Line): Promise<Head | null> {
  if (!isVolume(l) || l.why || !l.head) return null;
  const b = unb64(l.head);
  return [l.volume, await sha256(b), (JSON.parse(new TextDecoder().decode(b)) as { generation: number }).generation];
}
/** The night's HEADs into the site's database, once the night counts.  (Each value is of a form that needs no quoting) */
export async function noteHeads(db: Db, night: number, heads: Head[], keys: Keys): Promise<void> {
  const account = new Map(keys.volumes.filter((v) => v[2] === "yes").map((v) => [v[0], v[1]])), line = new Map(keys.lines), rows: string[] = [];
  for (const [v, sha, generation] of heads) {
    const a = account.get(v), l = line.get(v) ?? "1";
    if (!a || isFolder(v) || !VOLUME_ID.test(v) || !HEX64.test(a) || !HEX64.test(sha) || !LINE.test(l) || !Number.isSafeInteger(generation) || generation < 0) continue;
    rows.push(`(${night}, '${v}', '${a}', '${sha}', ${generation}, '${l}')`);
  }
  for (let i = 0; i < rows.length; i += ROWS) await db.prepare(`INSERT OR REPLACE INTO copy_heads (night, volume, account, head, generation, line) VALUES ${rows.slice(i, i + ROWS).join(", ")} RETURNING night`).first();
  // (and those of an account that was deleted while this night ran: its purge took the ones that were there)
  await db.prepare(`DELETE FROM copy_heads WHERE night <= ${night - NIGHTS} OR account IN (SELECT account_hash FROM tombstones) RETURNING night`).first();
}

/** What is said of one volume.  `read`: packs that were read in full and were what their names say, with the etag and the time, in ms,
 * that the bucket gave.  `all`, with the mark they were said under: these were the last, and the copy has all that this HEAD needs */
export interface Of { volume: string; head: string; read: [id: string, etag: string, at: number][]; all?: string }
/** null: the site knows no such HEAD, or the volume takes nothing.  `waits`: it has a use for its packs' names */
export type Answer = { mark: string; waits: boolean; copied: boolean } | null;
const VOLUMES = 100, PACKS = 1000, BYTES = 1 << 20, FRESH_MS = 10 * 60_000;

/** The copier's half.  `lines`: the night's; `read`: the volumes of which every file was read; `post`: takes one signed word to the
 * site and brings its answer.  `told`: how many volumes were told to the end;
 * `faults`: how many volumes and files of that night aren't in the copy; the site says that number to a person.  `hold`: whether the site holds deletions back; an answer that doesn't say it is a yes.
 * `none`: those of which the site took nothing: deleted since, or something is wrong there */
export async function say(o: { key: string; site: string; now: () => Date; post: (word: Uint8Array) => Promise<unknown> }, night: number, lines: () => AsyncIterable<Line>, read: ReadonlySet<string>, faults = 0): Promise<{ told: number; none: string[]; hold: boolean }> {
  const send = async (volumes: Of[]): Promise<Answer[]> => {
    sent = true;
    const word = await sign(o.key, { v: 1, kind: "copied", site: o.site, at: o.now().toISOString(), number: night }, JSON.stringify({ volumes, faults }));
    const a = (await step("the site took no word", () => o.post(word))) as { answers?: unknown; hold?: unknown } | null, l = a?.answers;
    if (!Array.isArray(l) || l.length !== volumes.length || !l.every((x) => x === null || (typeof x?.mark === "string" && typeof x.waits === "boolean" && typeof x.copied === "boolean"))) throw new NightError("the site's answer can't be read");
    if (a!.hold !== false) hold = true;
    return l as Answer[];
  };
  const wait = new Map<string, string>(), none: string[] = [];
  let some: Of[] = [], told = 0, sent = false, hold = false;
  const ask = async () => { if (some.length) (await send(some)).forEach((a, i) => { if (!a) none.push(some[i].volume); else if (a.waits) wait.set(some[i].volume, a.mark); }); some = []; };
  for await (const l of lines()) {
    const h = isVolume(l) && read.has(l.volume) && !isFolder(l.volume) ? await headOf(l) : null;
    if (h && some.push({ volume: h[0], head: h[1], read: [] }) === VOLUMES) await ask();
  }
  await ask();
  if (wait.size) for await (const l of lines()) {
    if (!isVolume(l) || !wait.has(l.volume)) continue;
    const [volume, head] = (await headOf(l))!, packs = l.files.filter((f) => f[0].startsWith("data/") && hashIn(f[0])).map((f): Of["read"][number] => [hashIn(f[0])!, f[2], f[3]]);
    // (a mark that changed while it was told: once more from the beginning, and then it's for the next night)
    let mark: string | undefined = wait.get(volume), done = false;
    for (let i = 0; i < 2 && mark !== undefined; i++) {
      const was: string = mark;
      for (let at = 0; mark === was && at < packs.length; at += PACKS) mark = (await send([{ volume, head, read: packs.slice(at, at + PACKS) }]))[0]?.mark;
      // ("all" is said only when each of them was taken, and the site takes it only under the mark that counts now)
      if (mark !== was) continue;
      const [a] = await send([{ volume, head, read: [], all: was }]);
      if ((done = !!a?.copied)) break;
      mark = a?.mark;
    }
    if (done) told++; else if (mark === undefined) none.push(volume);
  }
  // (a night of which nothing has to be told is told too: by this the site knows that the copier runs)
  if (!sent) await send([]);
  return { told, none, hold };
}

/** A volume's object, as far as this needs it (../sync/volume.ts) */
export interface Told {
  trimRead(a: { owner: string; line: string; read: { id: string; etag: string; at: number }[] }): Promise<{ mark: string; waits?: boolean } | null>;
  trimCopied(a: { owner: string; line: string; generation: number }): Promise<boolean>;
}
const fits = (x: unknown): x is { volumes: Of[]; faults: number } => {
  const l = (x as { volumes?: unknown } | null)?.volumes, n = (x as { faults?: unknown } | null)?.faults;
  return Number.isSafeInteger(n) && (n as number) >= 0 && Array.isArray(l) && l.length <= VOLUMES && l.every((v: Of) => typeof v?.volume === "string" && VOLUME_ID.test(v.volume) && typeof v.head === "string" && HEX64.test(v.head) && (v.all === undefined || typeof v.all === "string") && Array.isArray(v.read)
    && v.read.every((p) => Array.isArray(p) && p.length === 3 && typeof p[0] === "string" && HEX64.test(p[0]) && typeof p[1] === "string" && p[1].length <= 128 && Number.isSafeInteger(p[2]))) && l.reduce((n: number, v: Of) => n + v.read.length, 0) <= PACKS;
};
async function tell(to: Told, v: Of, h: { account: string; generation: number; line: string }): Promise<Answer> {
  const of = { owner: h.account, line: h.line }, a = await to.trimRead({ ...of, read: v.read.map(([id, etag, at]) => ({ id, etag, at })) });
  // (a volume that doesn't say whether it waits is told all)
  return a && { mark: a.mark, waits: a.waits ?? true, copied: v.all !== undefined && v.all === a.mark && (await to.trimCopied({ ...of, generation: h.generation })) };
}
/** The site's half.  `keys`: the copier's, and nobody else's; none, and nothing is heard */
export async function hear(o: { keys: Key[]; site: string; now: () => Date; shut: () => Promise<boolean>; db: Db; volume: (vid: string) => Told }, word: Uint8Array): Promise<{ answers: Answer[]; faults: number }> {
  if (word.length > BYTES) throw new NightError("the word is longer than it may be");
  const said = await outside("the word isn't the second copy's", () => open(o.keys, { kind: "copied", site: o.site }, word));
  // (one that was kept back says nothing of today: the site may have been put back since)
  if (!(Math.abs(o.now().getTime() - Date.parse(said.at)) <= FRESH_MS)) throw new NightError("the word is too old, or a clock is wrong");
  const x = await outside("the word can't be read", () => JSON.parse(said.text) as unknown);
  if (!fits(x)) throw new NightError("the word can't be read");
  if (await o.shut().catch(() => true)) throw new NightError("the site is shut");
  const answers: Answer[] = [];
  for (const v of x.volumes) {
    const h = (await o.db.prepare(`SELECT account, generation, line FROM copy_heads WHERE night = ${said.number} AND volume = '${v.volume}' AND head = '${v.head}'`).first()) as { account: string; generation: number; line: string } | null;
    // (one whose object fails holds up nobody else's: nothing of it goes that night)
    answers.push(h && (await tell(o.volume(v.volume), v, h).catch(() => null)));
  }
  return { answers, faults: x.faults };
}
