// A site put back from the second copy alone: one night's records, the HEADs of that very night, and the files those need,
// never the newest of each.  All of it goes into a place that isn't anybody's site yet (`Into`: a folder beside it), and
// becomes one only once this has ended well.  Whoever made the copy isn't trusted: the night's list is signed, it names
// its parts and what it says of the files by their hashes, and those name each file by its own.
//
// What is damaged or missing is said in words.  Of the records, anything: it stops.  Of a volume: that volume is left out,
// without a HEAD, which the site takes for a broken one and never for an empty one; the others go on.
// Nothing calls this yet but its test.

import { back, differs, kept, type Hash } from "./copier.ts";
import { isVolume, single, unb64, volumeBucket, volumePlace, type Buckets, type FileLine, type VolumeLine } from "./files.ts";
import { FolderRows, foldersSince } from "./folder.ts";
import { RESTORE_SETS, RESTORE_WRITES } from "./marks.ts";
import { fetched, NightError, nightFiles, nightLines, nightsIn, opened, outside, type Reading, type Source } from "./night.ts";
import { each } from "./releases.ts";
import { headOf } from "./word.ts";
import { fate, newestStanding, shareHash, versionHash } from "./standing.ts";

type Value = null | number | string | Uint8Array;
export interface Sql { run(sql: string, values?: Value[]): void; all(sql: string): Record<string, unknown>[] }
export interface Into {
  /** a database, as this release's migrations make it, without a row of anybody's; an object's: empty */
  open(what: string): Promise<Sql>;
  close(what: string): Promise<void>;
  file(bucket: keyof Buckets, key: string, bytes: Uint8Array): Promise<void>;
}
/** The copy, with the key that only reads */
export interface Files { names(prefix: string): AsyncIterable<{ name: string; size: number }>; get(name: string, most: number): Promise<Uint8Array | null> }

export interface PutBack {
  night: number; at: string; accounts: number; volumes: string[]; files: number;
  /** what isn't there again, and an earlier night in which the volume is whole, if there is one */
  damaged: { volume: string; why: string; earlier: number | null }[]; missing: string[];
  tell: string[];
}

const quoted = (s: string) => `"${s.replaceAll('"', '""')}"`;
const value = (v: unknown): Value => (v !== null && typeof v === "object" ? unb64((v as { b64: string }).b64) : (v as Value));

/**
 * `night`: which one; null, the newest that the copy has whole.  `earlier`: of these volumes the HEAD and files of an earlier
 * night, as a person chose.  `agree`: a person's yes to what must be asked.  `mark`: tells people's browsers that the site
 * was put back, from the time the night began (portable/backup/restored.ts); a site that can't say so isn't put back.
 */
export async function putBack(o: Reading & Pick<Source, "hash"> & {
  files: Files; md5: Hash["md5"]; into: Into; night: number | null; earlier?: Record<string, number>; now?: () => Date;
  agree(questions: string[]): Promise<boolean>; mark(time: number): Promise<void>;
}): Promise<PutBack> {
  const now = (o.now ?? (() => new Date()))(), tell: string[] = [];
  const { listed: nights, begun, missing: gaps } = nightsIn(await outside("the copy's nights couldn't be listed", () => o.store.names("night/")));
  if (!nights.length) throw new NightError("the copy has no finished night");
  const night = o.night ?? nights[0];
  const it = await nightFiles(o, night), { list } = it.said;
  if (nights[0] > night) tell.push(`Night ${nights[0]} is newer than this one, ${night}.`);
  if (begun.length) tell.push(`Begun and never finished: night ${begun.join(", ")}.`);
  if (gaps) tell.push(`${gaps} night${gaps === 1 ? " is" : "s are"} missing by the numbers.`);
  tell.push(`This is the site as of ${it.said.at}. A file deleted after that is there again; one changed after that is kept twice once a browser that has it comes back.`);

  // who may be let in and what may be shown, before a row is written
  const standing = await newestStanding({ ...o, names: await outside("the hours' lists couldn't be listed", () => o.store.names("standing/")), now, night: { at: it.said.at, ended: list.ended } });
  tell.push(...standing.tell);

  // the records, whole: nightLines compares each part, and says at its end whether all of them fit
  // (folders that were put away after the night began: only the copy may have them now)
  const since = await foldersSince(o, it.said.at, tell), have = new Map<string, number>();
  await outside("the copy's files couldn't be listed", async () => { for await (const x of o.files.names("")) have.set(x.name, x.size); });
  // (of which volumes the copy has all the files, by the nights)
  const whole = new Set([...have.keys()].map((n) => /^heads\/([^/]+\/\d{12})-/.exec(n)?.[1])), hasAll = (v: string, n: number) => whole.has(`${v}/${String(n).padStart(12, "0")}`);
  // (one that was taken back and saved again before the night looked at it: the night's is the newer one, with its row)
  if (since.length) for await (const l of it.lines()) {
    const i = isVolume(l) ? since.findIndex((f) => f.line.volume === l.volume) : -1, [its, then] = i < 0 ? [] : [await headOf(l), await headOf(since[i].line)];
    if (its && then && its[2] > then[2] && hasAll(its[0], night)) since.splice(i, 1);
  }
  const rows = new FolderRows(since, value), share = await write(o, night, now, rows);
  const made = (rows: Record<string, unknown>[], hash: (id: string) => Promise<string>) => Promise.all(rows.map(async (r) => ({ id: r.id as string, hash: await hash(r.id as string), created: r.created as number })));
  const accounts = await made(share.all("SELECT account_id AS id, created FROM accounts"), (id) => o.hash(id)), shares = await made(share.all("SELECT id, created FROM collections"), shareHash);
  const f = fate(standing.said, standing.list, { accounts, shares }), ask = [...standing.ask, ...f.ask];
  tell.push(...f.numbers);
  if (ask.length && !(await o.agree(ask))) throw new NightError("the restore stops here, as it wasn't agreed to");
  await settle(o, share, now, f, accounts, shares);

  // the files of the volumes, each HEAD after all of its volume's
  const out: PutBack = { night, at: it.said.at, accounts: accounts.length, volumes: [], files: 0, damaged: [], missing: [], tell }, keys = new Map(it.keys.volumes.map((v) => [v[0], v]));
  /** Its bytes, as the line says; or why not */
  const read = async (place: string, line: FileLine): Promise<Uint8Array | string> => {
    const k = kept(place, line), size = have.get(k.name);
    if (size === undefined) return `${line[0]} is missing in the copy`;
    // (an encrypted one is larger than what is in it, by little)
    let b = await fetched({ store: { ...o.store, get: (n, most) => o.files.get(n, most) } }, k.name, k.sealed ? Math.min(size, line[1] + Math.floor(line[1] / 256) + 4096) : line[1]).catch((e) => (e as Error).message);
    if (b === null) return `${line[0]} is missing in the copy`;
    if (typeof b === "string") return b;
    if (k.sealed) { try { b = await opened(o, k.name, b); } catch (e) { return (e as Error).message; } }
    const bad = await differs({ md5: o.md5 }, place, line, b);
    return bad ? `${line[0]} ${bad}` : b;
  };
  /** (one that a folder put away since has brought already isn't written again) */
  const placed = new Set<string>(), file = async (bucket: keyof Buckets, key: string, b: Uint8Array) => { if (placed.has(`${bucket} ${key}`)) return; placed.add(`${bucket} ${key}`); await o.into.file(bucket, key, b); out.files++; };
  /** A volume from one night's line: null, all of it is there now, its HEAD last */
  const volume = async (l: VolumeLine, from: number | null): Promise<string | null> => {
    if (l.why || !l.head) return l.why ?? "it has no HEAD";
    if (from !== null && !hasAll(l.volume, from)) return `night ${from} hasn't all its files in the copy`;
    const bad: string[] = [], place = volumePlace(l.volume), bucket = volumeBucket(l.volume);
    await each(l.files.map((x) => ({ x, size: x[1] })), async ({ x }) => {
      const b = await read(place, x);
      if (typeof b === "string") bad.push(b); else await file(bucket, place + x[0], b);
    });
    if (bad.length) return `${bad.sort()[0]}${bad.length > 1 ? `, and ${bad.length - 1} more` : ""}`;
    await o.into.file(bucket, `${place}HEAD`, unb64(l.head));
    return null;
  };
  const chosen = new Map(Object.entries(o.earlier ?? {})), deleted = new Set(it.keys.deleted.filter(([v, at]) => !have.has(back(v, at))).map((d) => d[0])), left = new Map(keys);
  const one = async (l: VolumeLine, from: number) => {
    const key = keys.get(l.volume);
    left.delete(l.volume);
    if (deleted.has(l.volume)) return;
    const why = !key ? "its keys aren't in this night's records" : key[2] !== "yes" ? key[2] : await volume(l, from);
    if (why) out.damaged.push({ volume: l.volume, why, earlier: null }); else out.volumes.push(l.volume);
  };
  // (what says that a folder is held counts its changes: of two, the later one, whichever of the lists it is from)
  const holds = new Map<string, { n: number; b: Uint8Array }>(), hold = (volume: string, b: Uint8Array) => { const n = ((): number => { try { const x = (JSON.parse(new TextDecoder().decode(b)) as { n?: unknown }).n; return Number.isSafeInteger(x) ? (x as number) : 0; } catch { return 0; } })(); if (n >= (holds.get(volume)?.n ?? -1)) holds.set(volume, { n, b }); };
  const small = async (bucket: keyof Buckets, place: string, x: FileLine) => { const b = await read(place, x); if (typeof b === "string") out.missing.push(place + b); else if (place === HELD) hold(x[0], b); else await file(bucket, place + x[0], b); };
  // first those put away since: as they were then, else as the night has them
  const again = new Set<string>();
  for (const f of since) {
    const v = f.line.volume;
    if (chosen.has(v)) continue;
    // (where the night has one to fall back to: all of it is read first, so that nothing of the newer one is left beside that)
    const bad: string[] = [];
    if (keys.has(v) && !rows.bad.has(v)) await each(f.line.files.map((x) => ({ x, size: x[1] })), async ({ x }) => { const b = await read(volumePlace(v), x); if (typeof b === "string") bad.push(b); });
    const why = rows.bad.get(v) ?? bad.sort()[0] ?? (await volume(f.line, null));
    if (!why) for (const l of f.small) for (const x of l.files) await small(volumeBucket(v), l.place, x);
    left.delete(v); if (!keys.has(v)) keys.set(v, [v, f.account, "yes"]); else if (why) left.set(v, keys.get(v)!);
    if (!why) { again.add(v); out.volumes.push(v); tell.push(`Folder ${v} was put away after this night began, and is there as of ${f.at}. If it was deleted after that, it's there again.`); }
    else if (left.has(v)) tell.push(`Folder ${v} can't be put back as it was put away on ${f.at}: ${why}. It is as this night has it.`);
    else out.damaged.push({ volume: v, why, earlier: null });
  }
  const seen = new Set<string>();
  for await (const l of it.lines()) {
    if (isVolume(l)) { if (!chosen.has(l.volume) && !again.has(l.volume)) await one(l, night); continue; }
    const bucket = single().find(([, p]) => p === l.place)?.[0];
    if (!bucket) throw new NightError("the night names a place this release doesn't know");
    await each(l.files.filter((x) => { const n = kept(l.place, x).name; return !seen.has(n) && !!seen.add(n); }).map((x) => ({ x, size: x[1] })), ({ x }) => small(bucket, l.place, x));
  }
  for (const [v, h] of holds) await file("folders", HELD + v, h.b);
  for (const from of new Set(chosen.values())) {
    if (from >= night) throw new NightError(`night ${from} isn't earlier than ${night}`);
    for await (const l of (await nightFiles(o, from)).lines()) if (isVolume(l) && chosen.get(l.volume) === from) { await one(l, from); if (out.volumes.includes(l.volume)) tell.push(`Volume ${l.volume} is as of night ${from}.`); }
  }
  for (const [v] of left) if (!deleted.has(v)) out.damaged.push({ volume: v, why: "its files aren't in the night: it was made while the night was read, or they are gone", earlier: null });

  // for each that isn't there, the newest night before in which it is whole
  for (const n of nights.filter((x) => x < night)) {
    const open = new Map(out.damaged.filter((d) => d.earlier === null && keys.get(d.volume)?.[2] === "yes").map((d) => [d.volume, d]));
    if (!open.size) break;
    let then: Awaited<ReturnType<typeof nightFiles>>;
    try { then = await nightFiles(o, n); } catch { continue; }
    try {
      for await (const l of then.lines()) {
        const d = isVolume(l) && open.get(l.volume);
        if (!d || !isVolume(l) || l.why || !hasAll(l.volume, n)) continue;
        let good = true;
        for (const x of l.files) if (typeof (await read(volumePlace(l.volume), x)) === "string") { good = false; break; }
        if (good) d.earlier = n;
      }
    } catch { /* (that night's own files are damaged: an older one is looked at) */ }
  }
  out.damaged.sort((a, b) => (a.volume < b.volume ? -1 : 1)); out.missing.sort(); out.volumes.sort();
  for (const d of out.damaged) tell.push(`Volume ${d.volume} isn't there: ${d.why}. ${d.earlier === null ? "No earlier night of the copy has it whole." : `Night ${d.earlier} has it whole: it can be taken from there.`}`);
  if (out.missing.length) tell.push(`${out.missing.length} single file${out.missing.length === 1 ? " isn't" : "s aren't"} there: ${out.missing.join(", ")}.`);
  // (their keys are back with the records: only the files aren't, and no night has them)
  const hosts = it.keys.hosts.filter((v) => !deleted.has(v) && !again.has(v));
  if (hosts.length) tell.push(`${hosts.length} saved folder${hosts.length === 1 ? "" : "s"} of people's own computers ${hosts.length === 1 ? "isn't" : "aren't"} there: that night didn't look at ${hosts.length === 1 ? "its" : "their"} files.`);
  const alone = out.volumes.filter((v) => (again.has(v) ? rows.alone.has(v) : it.keys.unsealed.includes(v)));
  if (alone.length) tell.push(`${alone.length} saved folder${alone.length === 1 ? "" : "s"} can be opened only by ${alone.length === 1 ? "its own computer" : "their own computers"}, not with a recovery code: ${alone.join(", ")}.`);
  // (without its mark the site takes such a folder for one that its computer still has)
  const loose = share.all("SELECT volume FROM host_drives WHERE held IS NOT NULL").map((r) => r.volume as string).filter((v) => !holds.has(v)).sort();
  if (loose.length) tell.push(`Look at these before the site is opened: ${loose.join(", ")}. They were put away from their computers, so this may be the only copy, and what holds them isn't there.`);
  tell.push(...standStill(share, out.volumes, accounts));
  await o.into.close("db:share");
  // (the time at which the night began: what a browser saw after it, it may still have)
  await o.mark(Date.parse(it.said.at));
  return out;
}

/** Where the store says that a folder is held */
const HELD = "_sb/held/";
/** A saved folder's deletion doesn't go on by itself after a restore, whether it was asked for or begun: without `put_back` it
 * stands still until its person presses anew (hostdrive/server.ts).  And of a folder whose files are there again none was begun.  `there`: the volumes that were put back; `accounts`: those of this night.  A closed account's
 * folder belongs to nobody any more: its deletion isn't ended, it stands still too, and somebody of ours lets it go on */
function standStill(share: Sql, there: string[], accounts: { id: string; hash: string }[]): string[] {
  // (`budget`: the limit that the store was told, whose own counts begin anew: it's told again)
  share.run("UPDATE host_drives SET put_back = NULL, budget = NULL");
  const closed = new Set([...share.all("SELECT account_hash AS a FROM tombstones"), ...share.all("SELECT account_hash AS a FROM purges WHERE kind = 'admin' OR (kind <> 'collection' AND status <> 'done')")].map((r) => r.a)), whose = new Set(accounts.filter((a) => !closed.has(a.hash)).map((a) => a.id));
  const rows = share.all("SELECT volume, account_id FROM host_drives WHERE deleting IS NOT NULL"), nobodys = new Set(rows.filter((r) => !whose.has(r.account_id as string)).map((r) => r.volume as string));
  const back = new Set(there), begun = rows.map((r) => r.volume as string).filter((v) => back.has(v) && !nobodys.has(v));
  // (a computer has one folder: where a newer one of its took the place, a person decides)
  for (const v of begun) share.run("UPDATE OR IGNORE host_drives SET deleting = NULL, asked = NULL, goes = NULL, press = NULL, put_back = NULL WHERE volume = ?", [v]);
  const gone = new Set(share.all("SELECT volume FROM host_drives WHERE deleting IS NOT NULL").map((r) => r.volume as string)), part = [...gone].filter((v) => !back.has(v) && !nobodys.has(v)).sort(), again = begun.filter((v) => !gone.has(v)).sort(), out: string[] = [];
  if (again.length) out.push(`Somebody had these deleted, and they are there again, as nothing of them was gone yet: ${again.join(", ")}. Their people must be told, and press once more.`);
  // (the site makes a begun deletion with a day a press again, with "Keep it": not for one of which nothing whole is there)
  for (const v of [...part, ...nobodys]) share.run("UPDATE host_drives SET goes = NULL WHERE volume = ?", [v]);
  if (nobodys.size) out.push(`These belong to accounts that were closed, and their deletion was begun: ${[...nobodys].sort().join(", ")}. It stands still until somebody of ours has looked and lets it go on; else their files stay for good.`);
  if (part.length) out.push(`The deletion of these was begun, and no whole copy of them is there: ${part.join(", ")}. It stands still until somebody has looked.`);
  const still = begun.filter((v) => gone.has(v)).sort();
  if (still.length) out.push(`Look at these before the site is opened: ${still.join(", ")}. Their deletion was begun, their files are there again, and their computer has a newer folder. Until somebody decides, their deletion stands still.`);
  return out;
}

/** The night's rows, each database and object by itself; gives the share database, still open */
async function write(o: Parameters<typeof putBack>[0], night: number, now: Date, rows: FolderRows): Promise<Sql> {
  // (its HEADs count from the night's on, so a number is reached again that another HEAD had: each volume gets another line of them,
  //  and what was said or signed of a number on the old one counts for nothing)
  const line = `b${now.getTime().toString(36)}`;
  let what = "", db: Sql | null = null, share: Sql | null = null, insert = "", table = "";
  const done = async () => {
    if (!db) return;
    if (what === "db:fleet") end(db);
    rows.into(what, db);
    if (db.all("PRAGMA foreign_key_check").length) throw new NightError(`the rows of one ${what.slice(0, what.indexOf(":") + 1)} don't fit together`);
    if (what.startsWith("vol:")) {
      db.run("INSERT INTO meta (k, v) VALUES ('line', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", [line]);
      // (the number of the HEAD it wrote last, and of one it was writing: those of then may be others than this HEAD's)
      db.run("DELETE FROM meta WHERE k IN ('top', 'trying')");
    }
    db.run("COMMIT");
    if (what === "db:share") share = db; else await o.into.close(what);
    db = null;
  };
  for await (const { from, line: row } of nightLines(o, night)) {
    if (from !== what) { await done(); what = from; db = await o.into.open(from); db.run("PRAGMA foreign_keys = OFF"); db.run("BEGIN IMMEDIATE"); }
    const l = JSON.parse(row) as unknown[] | { table?: string; columns?: string[]; sql?: string }, to: Sql = db!;
    if (Array.isArray(l)) { to.run(insert, l.map(value)); continue; }
    if (typeof l.table !== "string" || !l.columns || !l.sql) continue;
    table = l.table;
    // (a database's tables are this release's; an object makes its own again, with what it adds since, when it's first used)
    if (what.startsWith("db:")) {
      const has = new Set(to.all(`SELECT name FROM pragma_table_info('${table.replaceAll("'", "''")}')`).map((c) => c.name));
      if (!l.columns.every((c) => has.has(c))) throw new NightError(`this release's ${table} isn't as the night has it: use the release of that day, or a newer one`);
      to.run(`DELETE FROM ${quoted(table)}`);
    } else to.run(l.sql);
    const more = RESTORE_WRITES[table] && what.startsWith("acct:") ? RESTORE_WRITES[table] : {}, cs = l.columns.map(quoted);
    insert = `WITH r (${cs.join(", ")}) AS (VALUES (${cs.map(() => "?").join(", ")})) INSERT INTO ${quoted(table)} (${[...cs, ...Object.keys(more).map(quoted)].join(", ")}) SELECT ${[...cs, ...Object.values(more)].join(", ")} FROM r`;
  }
  await done();
  if (!share) throw new NightError("the night has no share database");
  return share;
}
/** A computer isn't let in by what the night has (RESTORE_ENDS, marks.ts): its row stays, so that its id and its numbers are
 * never used again */
function end(fleet: Sql) {
  fleet.run("UPDATE fleet_hosts SET revoked = 1");
  // (a pairing that was open would certify a computer)
  fleet.run("UPDATE fleet_pairings SET expires_ms = 0 WHERE fleet IS NULL");
}

/** Nobody is signed in, what isn't on the list is shut, and nothing that was shared is shown before somebody has said so */
async function settle(o: Parameters<typeof putBack>[0], db: Sql, now: Date, f: ReturnType<typeof fate>, accounts: { id: string; hash: string }[], shares: { id: string; hash: string }[]) {
  const at = Math.floor(now.getTime() / 1000), ids = (all: { id: string; hash: string }[], hashes: string[]) => { const h = new Set(hashes); return all.filter((x) => h.has(x.hash)).map((x) => x.id); };
  db.run("BEGIN IMMEDIATE");
  db.run("UPDATE accounts SET generation = generation + 1");
  for (const id of ids(accounts, [...f.accounts.blocked, ...f.accounts.shut, ...f.accounts.held])) db.run("UPDATE accounts SET disabled = ? WHERE account_id = ? AND disabled IS NULL", [at, id]);
  // (why each is down, for whoever looks at them: those that were only waiting for their owner are told from the others)
  const why = { open: "restored", held: "restored", shut: "restored: ended since", taken: null } as const;
  for (const k of ["open", "held", "shut", "taken"] as const) for (const id of ids(shares, f.shares[k])) db.run("UPDATE collections SET taken_at = ?, taken_why = COALESCE(taken_why, ?) WHERE id = ? AND taken_at IS NULL", [at, why[k], id]);
  if (f.refused.length) {
    const refused = new Set(f.refused);
    for (const v of db.all("SELECT DISTINCT collection, hash FROM versions WHERE state <> 'refused'")) if (refused.has(await versionHash(v.collection as string, v.hash as string))) db.run("UPDATE versions SET state = 'refused', state_at = ? WHERE collection = ? AND hash = ?", [at, v.collection as string, v.hash as string]);
  }
  for (const sql of RESTORE_SETS) db.run(sql);
  db.run("COMMIT");
}
