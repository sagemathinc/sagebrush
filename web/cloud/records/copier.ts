// The nightly copy of people's files into another provider's store, and of the records beside them.  It runs on a machine
// of its own.  It can read the site's buckets and the night's files that aren't encrypted (files.ts); in the copy it can
// list, add and hide, and nothing else: it reads nothing there and has no way to delete.
//
// Nothing in the copy is ever written over.  A file named by its content lies under its name; any other under its name and
// its MD5 (`kept`), so another content is another file.  What a volume's HEAD needs is there once `heads/VOLUME/NIGHT-ACCOUNT` is,
// which is written after all of it; so the names alone say of each volume which nights are good, and a run that was cut
// short is begun again and goes on from there.
//
// Hiding starts the clock of the store's own deletion, where that is switched on.  Only what the site's own records say it
// removed is hidden, never a file for being missing (`toHide`): whole volumes, and what people shared and no longer do; and
// never much without a person's word.  While the site is shut nothing is copied and nothing hidden.
//
// A file that can't be read or stored, tried a few times, costs its volume that night's HEAD, or is said as missing; and the
// records go up whatever the files do.  Only when many fail does the copying of files stop, and the run says that it failed.
//
// Folders of people's own computers that are saved on the site (hostdrive) are copied where the site gives their store
// (`buckets.folders`); where it doesn't, that is said each night.
// Nothing calls this yet but its test.

import { again, Failing, hashIn, inVolume, isFolder, isVolume, linesOf, single, unb64, volumeBucket, volumePlace, waiting, type Buckets, type FileLine, type Keys, type Line, type Wait } from "./files.ts";
import { NightError, nightsIn, outside, sha256, type Lock } from "./night.ts";
import { say } from "./word.ts";
import { each } from "./releases.ts";

/** The copy, with just what the copier's key may do.  `hide`: the name is no longer listed; its bytes stay */
export interface Copy {
  names(prefix: string): AsyncIterable<{ name: string; size: number }>;
  add(name: string, bytes: Uint8Array): Promise<void>;
  hide(name: string): Promise<void>;
  /** whether this store, asked now, keeps what is hidden or written again.  In one that doesn't, hiding deletes */
  keeps(): Promise<boolean>;
}
/** The nights as the site wrote them */
export interface Nights { names(prefix: string): Promise<string[]>; get(name: string, most: number): Promise<Uint8Array | null> }

const folder = (night: number) => `night/${String(night).padStart(12, "0")}/`, MOST = 256 << 20;
const headName = (volume: string, night: number, account: string) => `heads/${volume}/${String(night).padStart(12, "0")}-${account}`;
const HEAD = /^heads\/([^/]+)\/(\d{12})-([^/]*)$/;
/** Where a file lies in the copy.  `sealed`: encrypted here before it leaves, as no browser has done it */
export function kept(place: string, [name, , etag]: FileLine): { name: string; sealed: boolean } {
  const volume = inVolume(place);
  return { name: volume && hashIn(name) ? place + name : `${place}${name}/${encodeURIComponent(etag)}${volume ? "" : ".age"}`, sealed: !volume };
}
/** The other way: what a name in the copy is called at the site.  Null: no file of people's */
function siteName(name: string): string | null {
  const v = /^(?:v|vols)\/[^/]+\/(.+)$/.exec(name);
  if (!v && !single().some(([, p]) => name.startsWith(p))) return null;
  return v && hashIn(v[1]) ? name : name.slice(0, name.lastIndexOf("/"));
}
export const plainMd5 = (etag: string) => (/^[0-9a-f]{32}$/.test(etag) ? etag : null);

export interface Hash { md5(b: Uint8Array): string | Promise<string> }
/** Whether these are the bytes the line means: by the hash in the name, else by the MD5 the bucket gave.  Null: they are */
export async function differs(h: Hash, place: string, [name, size, etag]: FileLine, bytes: Uint8Array): Promise<string | null> {
  if (bytes.length !== size) return "has another size";
  const sha = inVolume(place) ? hashIn(name) : null;
  if (sha) return (await sha256(bytes)) === sha ? null : "isn't what its name says";
  const md5 = plainMd5(etag);
  // (one that was stored in parts has no MD5 of the whole: the site stores none so)
  return !md5 ? "has no sum to compare it with" : (await h.md5(bytes)) === md5 ? null : "was changed";
}

const read = (o: { nights: Nights; wait?: Wait }, n: string) => outside(`${n} couldn't be read`, () => again(o.wait ?? waiting, () => o.nights.get(n, MOST)));
const listNights = (o: { nights: Nights; wait?: Wait }, prefix: string) => outside("the nights couldn't be listed", () => again(o.wait ?? waiting, () => o.nights.names(prefix)));
/** What the unencrypted files of one of the site's nights say, whole: `keys`, the last of them, says how many there are */
async function nightOf(o: { nights: Nights; wait?: Wait }, night: number): Promise<{ names: string[]; lines: () => AsyncGenerator<Line>; keys: Keys } | null> {
  const names = (await listNights(o, folder(night))).sort(), parts = names.filter((n) => /\/files-\d{6}$/.test(n));
  if (!names.includes(`${folder(night)}list.age`) || !names.includes(`${folder(night)}keys`)) return null;
  const text = async (n: string) => { const b = await read(o, n); if (!b) throw new NightError(`${n} isn't there any more`); return new TextDecoder("utf-8", { fatal: true }).decode(b); };
  const keys = await outside(`night ${night}'s keys can't be read`, async () => { const k = JSON.parse(await text(`${folder(night)}keys`)) as Keys; if (k.end !== "keys") throw new Error(); return k; });
  if (keys.night !== night) throw new NightError(`${folder(night)}keys is of another night`);
  if (parts.length !== keys.parts || !parts.every((n, i) => n.endsWith(`files-${String(i + 1).padStart(6, "0")}`))) throw new NightError(`night ${night} lacks a part of what it says of the files`);
  return { names, keys, async *lines() {
    for (const [i, p] of parts.entries()) {
      const lines = linesOf(await text(p), night, i + 1);
      if (!lines) throw new NightError(`${p} isn't whole, or of another night`);
      for (const l of lines) yield await outside(`${p} can't be read`, () => JSON.parse(l) as Line);
    }
  } };
}

export interface Copied {
  night: number; added: number;
  /** volumes of which the site was told to the end that they are here (word.ts), and which waited for that */
  told: number;
  /** volumes that have their HEAD in the copy, and those that haven't: what is missing, by name */
  whole: string[]; without: { volume: string; why: string }[];
  /** those of `whole` of which every file was read here from the site's bucket to its end, and was what its name or its sum says, as
   * it lies there by the night's own list: its etag and its time.  Tonight, or in an earlier night if it is the same since */
  read: string[];
  /** single files that couldn't be copied */
  missing: string[];
  /** volumes that a new browser opens only after an older one was there: as on the site */
  late: number;
  hidden: string[];
  /** more than a night may hide of one of the site's stores: nothing of it was, until a person has looked at these names and
   * gives `yes` */
  held: { names: string[]; yes: string }[];
  /** what a person must hear today */
  tell: string[];
}

/**
 * Copies the newest night the site has finished.  `mayHide`: a person has said that a real restore from the copy has
 * worked; without it nothing is hidden.  `shut`: whether the site is shut now; no answer is a yes.  `say`: the way to tell the site what is here now; without it the
 * site removes no old versions.  `yes`: a person's word for lists that were held back (`held`), and for no others.
 */
export async function copyNight(o: { buckets: Buckets; nights: Nights; files: Copy; records: Copy; lock: Lock; hash: Hash; shut: () => Promise<boolean>; /** whether the site holds deletions back, asked in place of its answer to `say` */ holds?: () => Promise<boolean>; mayHide: boolean; say?: Parameters<typeof say>[0]; yes?: string[]; wait?: Wait }): Promise<Copied> {
  const wait = o.wait ?? waiting;
  if ((await sha256(new TextEncoder().encode(o.lock.recipient))) !== o.lock.fingerprint) throw new NightError("the records' public key isn't the one this release knows: nothing was copied");
  if (await isShut(o)) throw new NightError("the site is shut, or doesn't say that it isn't: nothing was copied");
  const { listed, begun } = nightsIn(await listNights(o, "night/")), night = listed[0];
  if (!night) throw new NightError("the site has no finished night");
  const out: Copied = { night, added: 0, told: 0, whole: [], read: [], without: [], missing: [], late: 0, hidden: [], held: [], tell: [] };
  // (whatever went wrong with the files: the records first, then that is said)
  let failed: unknown = null, last: (() => Promise<void>) | undefined, holds: unknown;
  try { last = await filesOf(o, night, listed, out, wait); } catch (e) { failed = e; }
  await recordsOf(o, night, wait);
  if (failed) throw failed instanceof NightError ? new NightError(`the records of night ${night} are in the copy, but not all its files: ${failed.message}`) : failed;
  if (o.say) try { const it = await nightOf(o, night); if (it) {
    const { told, none, hold } = await say(o.say, night, it.lines, new Set(out.read), out.without.length + out.missing.length);
    out.told = told; holds = hold;
    if (none.length) out.tell.push(`The site took no word of ${none.length} volume${none.length === 1 ? "" : "s"}, deleted since or not: ${none.slice(0, 5).join(", ")}${none.length > 5 ? ", …" : ""}.`);
  } }
  catch (e) { out.tell.push(`The site couldn't be told what the copy has, so it removes no old versions by this night: ${(e as Error).message}.`); }
  // (last, as only the site's answer says that it doesn't hold deletions back: after its records were put back they name less than there is)
  if (last && o.holds) holds = await o.holds().catch(() => true);
  if (last && holds !== false) out.tell.push("The site holds deletions back, as its records were put back from an earlier time, or doesn't say that it doesn't: nothing is hidden tonight.");
  else await last?.();
  if (begun[0] > night) out.tell.push(`Night ${begun[0]} was begun and not finished: this is night ${night}.`);
  return out;
}

export const isShut = (o: { shut: () => Promise<boolean> }) => o.shut().then((s) => s !== false, () => true);
/** Into the copy; and if that fails, seen first whether it's there: a lost answer isn't stored twice */
export async function store(c: Copy, name: string, bytes: Uint8Array, wait: Wait): Promise<void> {
  let first = true;
  await outside(`${name} couldn't be stored in the copy`, () => again(wait, async () => {
    if (!first) for await (const f of c.names(name)) if (f.name === name && f.size === bytes.length) return;
    first = false;
    await c.add(name, bytes);
  }));
}
/** The records, their list last; and the hours' lists */
async function recordsOf(o: Parameters<typeof copyNight>[0], night: number, wait: Wait): Promise<void> {
  const there = await names(o.records, "night/", wait), list = `${folder(night)}list.age`, all = (await listNights(o, folder(night))).sort();
  const bring = async (n: string) => { if (!there.has(n)) { const b = await read(o, n); if (!b) throw new NightError(`${n} isn't there any more`); await store(o.records, n, b, wait); } };
  if (!all.includes(list)) throw new NightError(`${list} isn't there any more`);
  for (const n of all) if (n !== list) await bring(n);
  await bring(list);
  await copyHours({ ...o, wait });
}
/** The hours' lists that aren't in the copy yet, and how many those were: each hour, whatever the nights do */
export async function copyHours(o: { nights: Nights; records: Copy; wait?: Wait }): Promise<number> {
  const wait = o.wait ?? waiting, there = await names(o.records, "standing/", wait), left = (await listNights(o, "standing/")).filter((n) => !there.has(n)).sort();
  for (const n of left) { const b = await read(o, n); if (!b) throw new NightError(`${n} isn't there any more`); await store(o.records, n, b, wait); }
  return left.length;
}

async function filesOf(o: Parameters<typeof copyNight>[0], night: number, listed: number[], out: Copied, wait: Wait): Promise<(() => Promise<void>) | undefined> {
  const it = await nightOf(o, night), failing = new Failing("the files");
  if (!it) throw new NightError(`night ${night} says nothing of the files`);
  if (it.keys.strange.length) out.tell.push(`Not copied, as nobody has decided on it: ${it.keys.strange.join(", ")}.`);

  const have = await names(o.files, "", wait), opens = new Map(it.keys.volumes.map(([v, account, why, late]) => [v, { account, why, late }]));
  const before = await readBefore(o, night, listed, opens, have, out.tell), changed: string[] = [];
  /** One file into the copy.  Why it couldn't be, or null.  One of a volume that is in the copy already is read again where it isn't
   * the same as when it was read last: `unread` is told why it wasn't, or what is wrong with it now; its copy is as good as before */
  const copy = async (of: keyof Buckets, place: string, line: FileLine, unread?: (why: string) => void): Promise<string | null> => {
    const to = kept(place, line), there = have.get(to.name);
    if (there !== undefined && !to.sealed && there !== line[1]) return `${line[0]} has another size in the copy`;
    if (there !== undefined && !unread) return null;
    const why = await bring(of, place, line, to, there !== undefined);
    if (there === undefined || !why) return why;
    unread!(why);
    return null;
  };
  const bring = async (of: keyof Buckets, place: string, line: FileLine, to: ReturnType<typeof kept>, there: boolean): Promise<string | null> => {
    const from = o.buckets[of];
    if (!from) throw new NightError("the night says what is in the store of people's folders, and this copier can't reach it");
    let bytes: Uint8Array | null;
    try {
      bytes = await again(wait, async () => {
        const f = (await from.get(place + line[0])) as { size: number; arrayBuffer(): Promise<ArrayBuffer> } | null;
        return f && new Uint8Array(await f.arrayBuffer());
      });
    } catch { failing.one(false); return `${line[0]} couldn't be read from the site`; }
    if (!bytes) return `${line[0]} was gone`;
    const bad = await differs(o.hash, place, line, bytes);
    if (bad && there) changed.push(place + line[0]);
    if (bad) return `${line[0]} ${bad}`;
    if (there) { failing.one(true); return null; }
    if (!(await add(to.name, to.sealed ? await outside("a file couldn't be encrypted", () => o.lock.encrypt(o.lock.recipient, bytes)) : bytes))) return `${line[0]} couldn't be stored in the copy`;
    out.added++;
    return null;
  };
  const add = async (name: string, bytes: Uint8Array): Promise<boolean> => {
    let ok = true;
    try { await store(o.files, name, bytes, wait); have.set(name, bytes.length); } catch { ok = false; }
    failing.one(ok);
    return ok;
  };

  const seen = new Set<string>(), here = new Set<string>();
  for await (const l of it.lines()) {
    if (isVolume(l)) here.add(l.volume);
    const place = isVolume(l) ? volumePlace(l.volume) : l.place, bad: string[] = [], of = isVolume(l) ? volumeBucket(l.volume) : single().find(([, p]) => p === place)?.[0];
    if (!of) throw new NightError(`night ${night} names a place nobody copies`);
    // (a single file is in the night twice, from before the records and after)
    const files = l.files.filter((f) => isVolume(l) || (!seen.has(kept(place, f).name) && seen.add(kept(place, f).name)));
    const was = isVolume(l) ? before.get(l.volume) : undefined, unread: string[] = [], again = (f: FileLine) => (!isVolume(l) || was === "tonight" || was?.get(f[0]) === same(f) ? undefined : (why: string) => void unread.push(why));
    await each(files.map((f) => ({ f, size: f[1] })), async ({ f }) => { const why = await copy(of, place, f, again(f)); if (why) bad.push(why); });
    bad.sort();
    if (!isVolume(l)) { out.missing.push(...bad.map((b) => place + b)); continue; }
    const key = opens.get(l.volume), why = l.why ?? (!key ? "its keys aren't in the records" : key.why !== "yes" ? key.why : bad.length ? `${bad[0]}${bad.length > 1 ? `, and ${bad.length - 1} more` : ""}` : null);
    if (why) { out.without.push({ volume: l.volume, why }); continue; }
    const name = headName(l.volume, night, key!.account);
    // (first: a HEAD without this says that all of it was read)
    const note = notRead(l.volume, night), stored = have.has(name) || ((!unread.length || have.has(note) || (await add(note, new Uint8Array(0)))) && (await add(name, unb64(l.head!))));
    if (!stored) { out.without.push({ volume: l.volume, why: "its HEAD couldn't be stored in the copy" }); continue; }
    if (key!.late) out.late++;
    out.whole.push(l.volume);
    if (!unread.length && !have.has(note)) out.read.push(l.volume);
  }
  // (a volume that is to be deleted has none by right; not one that was brought back since)
  const deleted = new Set(it.keys.deleted.filter(([v, at]) => !have.has(back(v, at))).map((d) => d[0]));
  out.without = out.without.filter((w) => !deleted.has(w.volume));

  // a volume that had no HEAD the night before either is said aloud, and so is one that vanished
  const nightsWith = headsIn(have);
  for (const w of out.without) if (!nightsWith.get(w.volume)?.has(night - 1)) out.tell.push(`Volume ${w.volume} has no good copy for two nights or more: ${w.why}.`);
  if (changed.length) out.tell.push(`${changed.length} file${changed.length === 1 ? "" : "s"} in the site's bucket ${changed.length === 1 ? "isn't what it was: its copy is" : "aren't what they were: their copies are"} as before: ${changed.sort().slice(0, 5).join(", ")}${changed.length > 5 ? ", …" : ""}.`);
  if (out.missing.length) out.tell.push(`${out.missing.length} single file${out.missing.length === 1 ? "" : "s"} couldn't be copied: ${out.missing.slice(0, 5).join(", ")}${out.missing.length > 5 ? ", …" : ""}.`);
  if (it.keys.unsealed.length) out.tell.push(`${it.keys.unsealed.length} saved folder${it.keys.unsealed.length === 1 ? "" : "s"} can't be opened with a recovery code, only by ${it.keys.unsealed.length === 1 ? "its own computer" : "their own computers"}.`);
  if (it.keys.hosts.length) out.tell.push(`${it.keys.hosts.length} saved folder${it.keys.hosts.length === 1 ? " isn't" : "s aren't"} copied: the night didn't look at ${it.keys.hosts.length === 1 ? "its" : "their"} files.`);
  // a deletion that doesn't come to its end is said each night: somebody asked for it
  const accounts = new Map(it.keys.volumes.map(([v, a]) => [v, new Set([a])])), stuck = [...words(it.keys, here, nightsWith, accounts)].filter(([v, l]) => here.has(v) && l.some((w) => w.stuck)).map(([v]) => v).sort();
  if (stuck.length) out.tell.push(`The deletion of ${stuck.length} volume${stuck.length === 1 ? "" : "s"} was begun more than 7 days ago, and files are still there: ${stuck.join(", ")}.`);
  // (one whose copying stopped never gets here, and one that couldn't read or write down all that was said of deletions isn't
  // done either: nothing is hidden on its word, and the next begins where the last one that was done ended)
  const missed = await remember(o, night, listed, have, nightsWith, add);
  if (missed) { out.tell.push(`What the nights say of deletions couldn't all be read and written down (${missed}): nothing is hidden tonight.`); return; }
  if (!have.has(done(night))) await add(done(night), new Uint8Array(0));
  const hide = await toHide(o, night, it, have, nightsWith);
  await tellVanished(night, hide.vanished, have, nightsWith, out.tell, add);
  // (the site removes nothing of a volume but the whole of it, so what is missing was lost)
  if (hide.lost.length) out.tell.push(`${hide.lost.length} file${hide.lost.length === 1 ? "" : "s"} of volumes that are there ${hide.lost.length === 1 ? "isn't" : "aren't"} in the site's bucket any more, though nothing removes ${hide.lost.length === 1 ? "it: its copy stays" : "them: their copies stay"}: ${hide.lost.slice(0, 5).join(", ")}${hide.lost.length > 5 ? ", …" : ""}.`);
  // (what people shared they may remove, and the site writes that down: where it hasn't, none is hidden, and a person hears how many)
  if (hide.shared && !have.has(told(night, "shared")) && ![...have.keys()].some((n) => { const m = TOLD.exec(n); return m?.[1] === "shared" && night - Number(m[2]) < WEEK; })) {
    out.tell.push(`${hide.shared} single file${hide.shared === 1 ? "" : "s"} of the copy ${hide.shared === 1 ? "isn't" : "aren't"} in the site's bucket any more, and no record says that ${hide.shared === 1 ? "it was" : "they were"} removed: ${hide.shared === 1 ? "its copy stays" : "their copies stay"}.`);
    await add(told(night, "shared"), new Uint8Array(0));
  }
  if (!o.mayHide || !hide.names.length) return;
  return async () => {
    if (await isShut(o)) { out.tell.push("The site was shut meanwhile, or doesn't say that it isn't: nothing is hidden tonight."); return; }
    const all = [...have.keys()], sizes = all.filter((n) => ofFolders(n)).length;
    for (const folders of [false, true]) {
      const names = hide.names.filter((n) => ofFolders(n) === folders);
      if (names.length) await hideOf(o, night, folders, { names, of: folders ? sizes : all.length - sizes, volumes: hide.whole.filter((v) => isFolder(v) === folders).length }, have, out, add);
      // (before the limit is reached, so that nobody is surprised by it)
      const gone = lately(have, night, folders).volumes;
      if (gone >= HIDE_SOON && !out.held.length) out.tell.push(`${folders ? "Saved folders" : "Volumes of My files"} hidden whole in the last ${HIDE_NIGHTS} nights: ${gone} of the ${HIDE_VOLUMES} that may go without a person's word.`);
    }
  };
}
/** Hides these, of one of the site's two stores: the limits are each store's own, as each can be emptied by itself */
async function hideOf(o: Parameters<typeof copyNight>[0], night: number, folders: boolean, hide: { names: string[]; of: number; volumes: number }, have: Have, out: Copied, add: Add): Promise<void> {
  // More than this, and nothing is hidden before a person has looked, whatever the records say: whoever emptied our
  // bucket, or our records, would empty the copy too, at once or a little each night
  const was = lately(have, night, folders), own = hide.names.filter((n) => !NOTE.test(n)).length, files = was.files + own, volumes = was.volumes + hide.volumes, yes = await sha256(new TextEncoder().encode([night, ...hide.names].join("\n")));
  const over = files > Math.max(HIDE_FEW, hide.of * HIDE_SHARE) || volumes > HIDE_VOLUMES;
  if (over && !o.yes?.includes(yes)) {
    out.held.push({ names: hide.names, yes });
    out.tell.push(`${own} of the copy's ${hide.of} files${folders ? " of saved folders" : ""}, ${hide.volumes} whole volume${hide.volumes === 1 ? "" : "s"} among them, would be hidden: with the last nights' ${files} files and ${volumes} volumes, more than may go without a person's word. None was. A person must look at their names first; the yes for just these, tonight, is ${yes}.`);
    return;
  }
  // (asked each night, before the first; no answer is a no)
  if (hide.names.length && (await o.files.keeps().catch(() => false)) !== true) { out.tell.push(`It can't be seen that the copy's store keeps what is hidden: none of ${hide.names.length} files was hidden.`); return; }
  const count = `hidden/${folders ? "folders/" : ""}${twelve(night)}-${was.times + 1}-${own}-${hide.volumes}${over ? "-yes" : ""}`;
  if (!(await add(count, new Uint8Array(0)))) { out.tell.push(`It couldn't be written down how many files are hidden tonight: none of ${hide.names.length} was.`); return; }
  for (const n of hide.names) { await outside(`${n} couldn't be hidden`, () => o.files.hide(n)); out.hidden.push(n); }
}

const same = (f: FileLine) => `${f[1]} ${f[2]} ${f[3]}`;
/** Of each volume, its files as they were when all of them had been read: in the last night that has its HEAD here and no
 * `unread`.  "tonight": that is this one, in a run before this.  A volume without one is read whole again */
async function readBefore(o: { nights: Nights; wait?: Wait }, night: number, listed: number[], volumes: Map<string, { account: string }>, have: Have, tell: string[]): Promise<Map<string, Map<string, string> | "tonight">> {
  const out = new Map<string, Map<string, string> | "tonight">(), when = new Map<number, Set<string>>(), there = new Set(listed);
  for (const [v, heads] of headsIn(have)) {
    if (!volumes.has(v)) continue;
    if (heads.has(night)) { out.set(v, "tonight"); continue; }
    const last = Math.max(0, ...[...heads.keys()].filter((n) => n < night && there.has(n) && !have.has(notRead(v, n))));
    if (last) when.set(last, (when.get(last) ?? new Set<string>()).add(v));
  }
  for (const [n, vs] of when) {
    // (a night that can't be read any more costs time, not the copy)
    const its = new Map<string, Map<string, string>>();
    try { for await (const l of (await nightOf(o, n))?.lines() ?? []) if (isVolume(l) && vs.has(l.volume)) its.set(l.volume, new Map(l.files.map((f) => [f[0], same(f)]))); } catch (e) { tell.push(`Night ${n} can't be read any more, so the files of ${vs.size} volume${vs.size === 1 ? "" : "s"} were read anew: ${(e as Error).message}.`); continue; }
    for (const [v, files] of its) out.set(v, files);
  }
  return out;
}

export async function names(c: Copy, prefix: string, wait: Wait): Promise<Map<string, number>> {
  return outside("the copy couldn't be listed", () => again(wait, async () => { const all = new Map<string, number>(); for await (const f of c.names(prefix)) all.set(f.name, f.size); return all; }));
}
/** Of each volume, the nights whose HEAD the copy has */
function headsIn(have: Iterable<[string, number]>): Heads {
  const out = new Map<string, Map<number, string>>();
  for (const [n] of have) { const m = HEAD.exec(n); if (m) out.set(m[1], (out.get(m[1]) ?? new Map<number, string>()).set(Number(m[2]), m[3])); }
  return out;
}

const twelve = (night: number) => String(night).padStart(12, "0");
/** What the copy's own small files say, by their names alone.  `deleted/VOLUME/NIGHT-AT`: that night's records said that the
 * volume was deleted, at that time.  `back/VOLUME/AT`: files of it were in the bucket in a later night, so that deletion no
 * longer counts, ever; another one has another time.  `done/NIGHT`: that night's files were gone through to the end.
 * `unread/VOLUME/NIGHT`: that night's HEAD is good in the copy, but not every file was read again that had to be.
 * `unshared/one/NAME/NIGHT-AT`, `…/all/BEGINNING/…`: as `deleted`, of a single file, or of all of a closed account; `shared/…/AT`: as `back`.
 * `hidden/NIGHT-TIME-FILES-VOLUMES`, of saved folders `hidden/folders/…`: so many were to go then, the first time that night, the second, …, `-yes`: by a person's word.  `told/…`: when a person heard of it */
const mark = (volume: string, night: number, at: number) => `deleted/${volume}/${twelve(night)}-${at}`, MARK = /^deleted\/([^/]+)\/(\d{12})-(\d+)$/;
export const back = (volume: string, at: number | string) => `back/${volume}/${at}`, BACK = /^back\/([^/]+)\/(\d+)$/;
const done = (night: number) => `done/${twelve(night)}`, DONE = /^done\/(\d{12})$/, HIDDEN = /^hidden\/(folders\/)?(\d{12})-\d+-(\d+)-(\d+)(-yes)?$/;
const TOLD = /^told\/(?:([^/]+)\/)?(\d{12})$/, told = (night: number, volume?: string) => `told/${volume ? `${volume}/` : ""}${twelve(night)}`;
const notRead = (volume: string, night: number) => `unread/${volume}/${twelve(night)}`;
type Unshared = [name: string, at: number, all?: "all"];
const ofGone = ([name, , all]: Unshared) => (all ? `all/${name.replace(/\/$/, "")}` : `one/${name}`);
const FILE_MARK = /^unshared\/((?:one|all)\/.+)\/(\d{12})-(\d+)$/, FILE_BACK = /^shared\/((?:one|all)\/.+)\/(\d+)$/, NOTE = /^(?:un)?shared\//;
const fileBack = (what: string, at: number | string) => `shared/${what}/${at}`;
/** What a single file may be called in these: by itself, or by its account's beginning */
const calls = (name: string) => [`one/${name}`, `all/${name.split("/", 2).join("/")}`];
const fileMarks = (have: Have) => [...have.keys()].map((n) => FILE_MARK.exec(n)).filter((m) => m !== null).map((m) => ({ what: m[1], night: Number(m[2]), at: Number(m[3]) }));
type Have = Map<string, number>; type Heads = Map<string, Map<number, string>>; type Add = (name: string, bytes: Uint8Array) => Promise<boolean>;
const newest = (heads: Heads, volume: string) => Math.max(0, ...(heads.get(volume)?.keys() ?? []));
const marks = (have: Have) => [...have.keys()].map((n) => MARK.exec(n)).filter((m) => m !== null).map((m) => ({ volume: m[1], night: Number(m[2]), at: Number(m[3]) }));

/** The volumes whose deletion counts */
const marked = (have: Have, heads: Heads) => new Set(marks(have).filter((m) => !have.has(back(m.volume, m.at)) && m.night >= newest(heads, m.volume)).map((m) => m.volume));
/** `late`: by then all its files should be gone: at once where the word was written after the last one, else two days on.
 * `stuck`: it was begun a week ago, and nothing says that it was ended.  `ended`: the record says that the last file was gone */
interface Word { at: number; own: boolean; late: boolean; stuck: boolean; ended: boolean }
const LONG_MS = 2 * 24 * 3600_000, STUCK_MS = 7 * 24 * 3600_000;
/** Of each volume that a night calls deleted, or its account closed, the times of that */
function words(k: Keys, all: Iterable<string>, heads: Heads, accounts: Map<string, Set<string>>): Map<string, Word[]> {
  const out = new Map<string, Word[]>(), say = (v: string, at: number, own: boolean, late: boolean, stuck: boolean, ended: boolean) => void out.set(v, [...(out.get(v) ?? []), { at, own, late, stuck, ended }]);
  for (const [v, at, gone] of k.deleted) say(v, at, true, k.began > (gone ? at : at + LONG_MS), !gone && k.began > at + STUCK_MS, !!gone);
  // (the end of a closing is a word of its own, in ms: from then on its files should be gone, and a night that began before may
  //  still have seen the last of them.  Once it has ended, that it was begun long ago says nothing more)
  const ended = new Set(k.closed.filter((c) => c[2]).map((c) => c[0]));
  const closed = new Map<string, Word[]>(); for (const [a, at, gone] of k.closed) if (gone || !ended.has(a)) closed.set(a, [...(closed.get(a) ?? []), gone ? { at: at * 1000, own: true, late: k.began >= (at + 1) * 1000, stuck: false, ended: true } : { at, own: false, late: k.began > at * 1000 + LONG_MS, stuck: k.began > at * 1000 + STUCK_MS, ended: false }]);
  if (closed.size) for (const v of all) for (const a of new Set([...(heads.get(v)?.values() ?? []), ...(accounts.get(v) ?? [])])) for (const w of closed.get(a) ?? []) say(v, w.at, w.own, w.late, w.stuck, w.ended);
  return out;
}
/**
 * What the nights since the last one that was done here say of deletions, night by night: written down as empty files, since the
 * site forgets it one day, a night may fail, or no word to hide have been given yet.  A word is for one deletion alone.  Where a later
 * night has files of that volume again, it is void for good, though the records may go on saying it: the site was put back,
 * or somebody brought the files back, and if they are lost later the copy may have the only ones.
 * It alone hides nothing: the volume must also be gone from the site's bucket.  Returns what couldn't be read or stored, or null.
 */
async function remember(o: { nights: Nights; wait?: Wait }, night: number, listed: number[], have: Have, heads: Heads, add: Add): Promise<string | null> {
  let missed: string | null = null;
  const last = Math.max(0, ...[...have.keys()].map((n) => Number(DONE.exec(n)?.[1] ?? 0)).filter((n) => n < night)), said: { n: number; keys: Keys; here: Set<string>; files: Set<string> }[] = [];
  for (const n of [...listed].sort((a, b) => a - b)) {
    if (n > night || (n < last && n !== night - 1)) continue;
    const here = new Set<string>(), files = new Set<string>();
    try {
      const it = await nightOf(o, n);
      if (!it) { missed ??= `night ${n} says nothing of the files`; continue; }
      for await (const l of it.lines()) if (isVolume(l)) here.add(l.volume); else for (const f of l.files) for (const c of calls(l.place + f[0])) files.add(c);
      said.push({ n, keys: it.keys, here, files });
    } catch (e) { missed ??= (e as Error).message; }
  }
  const accounts = new Map<string, Set<string>>(), all = volumesIn(have), write = async (name: string) => { if (!have.has(name) && !(await add(name, new Uint8Array(0)))) missed ??= `${name} couldn't be stored in the copy`; };
  for (const { keys } of said) for (const [v, a] of keys.volumes) accounts.set(v, (accounts.get(v) ?? new Set<string>()).add(a));
  const copied = new Set<string>(); for (const n of have.keys()) { const name = OF.test(n) ? null : siteName(n); if (name) for (const c of calls(name)) copied.add(c); }
  for (const [i, { n, keys, here, files }] of said.entries()) {
    // (single files, and all of a closed account: the same, by their own names.  One seen that night and gone before its end counts)
    for (const m of fileMarks(have)) if (m.night < n && files.has(m.what)) await write(fileBack(m.what, m.at));
    const marked = new Set(fileMarks(have).map((m) => fileBack(m.what, m.at)));
    for (const g of keys.unshared) {
      const what = ofGone(g), at = g[1];
      if (!copied.has(what)) continue;
      if (files.has(what) && keys.began >= at + 1000) await write(fileBack(what, at));
      else if (!marked.has(fileBack(what, at)) && !have.has(fileBack(what, at))) await write(`unshared/${what}/${twelve(n)}-${at}`);
    }
    for (const m of marks(have)) if (m.night < n && here.has(m.volume)) await write(back(m.volume, m.at));
    const known = new Set(marks(have).map((m) => back(m.volume, m.at)));
    for (const [v, l] of words(keys, all, heads, accounts)) for (const { at, own, late, ended } of all.has(v) ? l : []) {
      // (still called deleted, and whole again with its keys; or its files are there, though they weren't the night before, or
      //  should long be gone: it was brought back before this was first read)
      if (newest(heads, v) > n || (own && newest(heads, v) === n) || (here.has(v) && (late || (i > 0 && !said[i - 1].here.has(v))))) await write(back(v, at));
      // (a saved folder's deletion is known to have ended: one that was only begun hides nothing)
      else if ((ended || !isFolder(v)) && !known.has(back(v, at)) && !have.has(back(v, at))) await write(mark(v, n, at));
    }
  }
  return missed;
}
/** (the store's own small files of a folder go with it) */
const OF = /^(?:v|vols|heads|unread|_sb\/places|_sb\/volumes|_sb\/held)\/([^/]+?)(?:\.json)?\//;
/** Whether a name in the copy is of the store of people's folders */
const ofFolders = (name: string) => /^(?:vols|_sb|(?:heads|unread|deleted|back|told)\/v_[a-z2-7]{22})\//.test(name);
const volumesIn = (have: Iterable<[string, number]>) => new Set([...have].map(([n]) => OF.exec(n)?.[1]).filter((v) => v !== undefined));

/** So much may be hidden in a night, and in the last 14 nights that were done taken together, without a person's word */
const HIDE_FEW = 200, HIDE_SHARE = 0.05, HIDE_VOLUMES = 10, HIDE_SOON = 7, HIDE_NIGHTS = 14, WEEK = 7;
/** What was to go in those nights, and earlier in this one if it is made again: also what it hadn't come to; so a person may be
 * asked once too often.  What a person said yes to isn't counted again */
function lately(have: Have, night: number, folders: boolean): { files: number; volumes: number; times: number } {
  const nights = new Set([...have.keys()].map((n) => Number(DONE.exec(n)?.[1] ?? 0)).filter((n) => n && n !== night).sort((a, b) => b - a).slice(0, HIDE_NIGHTS - 1)).add(night), out = { files: 0, volumes: 0, times: 0 };
  for (const [n] of have) { const m = HIDDEN.exec(n); if (!m || !!m[1] !== folders) continue; if (Number(m[2]) === night) out.times++; if (!m[5] && nights.has(Number(m[2]))) { out.files += Number(m[3]); out.volumes += Number(m[4]); } }
  return out;
}
/**
 * What the site removed: volumes that neither this night nor the one before has, by their numbers, one after the other, and both
 * gone through here to the end; and only if the site's own records said that they were deleted, or their account closed
 * (`remember`).  Single files that people shared, the same way: by the site's own record of each.  Everything else stays, however long it is missing, and a person is told.
 * `whole`: the volumes that go; `vanished`: those that stay; `lost`: files of volumes that are still there; `shared`: how many
 * single files the site hasn't got any more.
 */
async function toHide(o: { nights: Nights; wait?: Wait }, night: number, now: NonNullable<Awaited<ReturnType<typeof nightOf>>>, have: Have, heads: Heads): Promise<{ names: string[]; whole: string[]; vanished: string[]; lost: string[]; shared: number }> {
  const before = have.has(done(night)) && have.has(done(night - 1)) ? await nightOf(o, night - 1) : null, out: string[] = [];
  if (!before) return { names: out, whole: [], vanished: [], lost: [], shared: 0 };
  const live = new Set<string>(), volumes = new Set<string>(), dead = marked(have, heads), said = new Set([...now.keys.deleted.map(([v, at]) => back(v, at)), ...now.keys.closed.flatMap(([, at]) => [at, at * 1000])]);
  for (const n of [before, now]) for await (const l of n.lines()) {
    if (isVolume(l)) volumes.add(l.volume);
    // (by the site's own name: one that was written anew is still there, and its older content stays beside it)
    for (const f of l.files) live.add((isVolume(l) ? volumePlace(l.volume) : l.place) + f[0]);
  }
  // (a word of theirs is of use while the copy has such a file)
  const fileMark = fileMarks(have).filter((m) => !have.has(fileBack(m.what, m.at))), unshared = new Set(fileMark.map((m) => m.what)), holds = new Set<string>();
  for (const n of have.keys()) { const name = OF.test(n) ? null : siteName(n); if (name) for (const c of calls(name)) holds.add(c); }
  // (a word that is void, as the volume was brought back, explains nothing that is missing)
  const begun = new Set(now.keys.deleted.filter(([v, at]) => !have.has(back(v, at))).map((d) => d[0])), left = volumesIn(have), vanished = new Set<string>(), whole = new Set<string>(), lost = new Set<string>(), shared = new Set<string>();
  for (const [n] of have) {
    // (what was written down of a volume goes once nothing of it is left and the records no longer say it)
    const d = MARK.exec(n), b = BACK.exec(n);
    if (d || b) { const v = (d ?? b)![1]; const at = Number(d ? d[3] : b![2]); if (!left.has(v) && !volumes.has(v) && !said.has(back(v, at)) && !said.has(at)) out.push(n); continue; }
    const own = FILE_MARK.exec(n) ?? FILE_BACK.exec(n);
    if (own) { if (!holds.has(own[1])) out.push(n); continue; }
    const m = OF.exec(n), name = siteName(n);
    if (name && live.has(name)) continue;
    // (a name of another kind is nobody's to hide)
    if (!m) { if (name && calls(name).some((c) => unshared.has(c))) out.push(n); else if (name) shared.add(name); continue; }
    const v = m[1];
    // (one whose deletion was begun loses its files by it)
    if (volumes.has(v)) { if (name && !begun.has(v)) lost.add(name); }
    else if (dead.has(v)) { out.push(n); whole.add(v); }
    else vanished.add(v);
  }
  return { names: out.sort(), whole: [...whole], vanished: [...vanished].sort(), lost: [...lost].sort(), shared: shared.size };
}
/** Volumes that vanished and that nobody called deleted: said when one is new, and every seventh night, in one list */
async function tellVanished(night: number, vanished: string[], have: Have, heads: Heads, tell: string[], add: Add): Promise<void> {
  if (!vanished.length) return;
  const when = new Map<string, number>(); for (const n of have.keys()) { const m = TOLD.exec(n); if (m) when.set(m[1] ?? "", Math.max(when.get(m[1] ?? "") ?? 0, Number(m[2]))); }
  const fresh = vanished.filter((v) => !((when.get(v) ?? 0) > newest(heads, v)) && !have.has(told(night, v))), last = when.get("") ?? 0;
  if (!fresh.length && last !== night && night - last < WEEK) return;
  const news = fresh.length && fresh.length < vanished.length ? ` New: ${fresh.join(", ")}.` : "";
  tell.push(`${vanished.length} volume${vanished.length === 1 ? " isn't" : "s aren't"} in the site's bucket any more, and the records don't say that ${vanished.length === 1 ? "it was" : "they were"} deleted: ${vanished.length === 1 ? "its copy stays" : "their copies stay"}: ${vanished.join(", ")}.${news}`);
  for (const n of [told(night), ...fresh.map((v) => told(night, v))]) if (!have.has(n)) await add(n, new Uint8Array(0));
}
