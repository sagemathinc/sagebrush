// The second copy of our published programs (the bucket sagebrush-releases), all but dev/: into another provider's bucket,
// each file once, under its name and the hash of its bytes: releases/NAME/SHA256.  So a file that changed is a second file
// there, and the copy never overwrites one, and never deletes one.  A run ends with a list, releases-lists/TIME.json: each
// name with the hash it has now, and how it was served.  A run that couldn't copy everything writes no list, and the next
// one goes on from what is there.  putBack goes by the newest list.
// Who wrote a list isn't known: nobody signs it, and whoever can add to the copy can write one that is newer.  So putBack takes
// from it only where a file lies.  That a file is ours is said by an engine's id, among those of the site's releases, by the
// host's signature, or, of data and modules, by the hash in its name (`proven`).  Every other one is left for a person.  Nor
// does a list say how a file is served (`servedAs` does: a page of somebody else's would else be one at our address), or
// which engine a site uses: the site's own release does.
// Nothing calls this yet but its test.

import { engineIdText, isManifest } from "../../engine-id.mts";
import { LIST_MOST, NightError, outside, sha256 } from "./night.ts";

type Served = Record<string, string>;
interface Found { key: string; size: number; etag: string; uploaded: Date }
interface Body extends Found { httpMetadata?: object; body?: { cancel(): Promise<void> }; arrayBuffer(): Promise<ArrayBuffer> }
/** What is asked of a bucket: PortableS3Bucket (../portable/r2-s3.ts) and R2's own have it.  There is no delete here, and
 * every put is one that only writes where nothing is (null: something is); that a store keeps to it is tried first (`proved`) */
export interface From { list(o: { prefix?: string; cursor?: string }): Promise<{ objects: Found[]; truncated: boolean; cursor?: string }>; get(key: string): Promise<Body | object | null> }
export interface Into extends From { put(key: string, bytes: Uint8Array, o: { httpMetadata: Served; onlyIf: { etagDoesNotMatch: "*" } }): Promise<object | null> }

/** `gone`: when a run first found that the bucket no longer has it */
interface Entry { sha256: string; size: number; etag: string; uploaded: string; served: Served; gone?: string }
interface Listed { kind: "releases"; at: string; count: number; files: [name: string, entry: Entry][]; end: "releases" }

const FILES = "releases/", LISTS = "releases-lists/", LIST = /^releases-lists\/(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)\.json$/, HASH = /^[0-9a-f]{64}$/;
const listName = (at: string) => `${LISTS}${at.replace(/[:.]/g, "-")}.json`;
const kept = (name: string, hash: string) => `${FILES}${name}/${hash}`;
/** dev/ is what a build left for a try, and is made again by the next */
const copied = (name: string) => !name.startsWith("dev/");
/** The host's first: those are signed by hand, and can't be built again without that */
const first = (name: string) => name.startsWith("host/");
/** These name other files: put back after all of those */
const names = (name: string) => /(^|\/)(manifest\.json|SHA256SUMS)$|^latest$/.test(name);
/** So many files at once, and of so many bytes together: a larger one goes alone */
const AT_ONCE = 8, BYTES_AT_ONCE = 64 << 20;
const LOOKS = 8;
const ABSENT = { onlyIf: { etagDoesNotMatch: "*" } } as const;

async function whole(b: From, prefix: string, what: string): Promise<Found[]> {
  const out: Found[] = [], seen = new Set<string>();
  for (let cursor: string | undefined; ; ) {
    const page = await outside(`${what} couldn't be listed`, () => b.list({ prefix, ...(cursor ? { cursor } : {}) }));
    for (const f of page.objects) { if (seen.has(f.key)) throw new NightError(`${what} couldn't be listed whole`); seen.add(f.key); out.push(f); }
    if (!page.truncated) return out;
    if (!page.cursor || page.cursor === cursor) throw new NightError(`${what} couldn't be listed whole`);
    cursor = page.cursor;
  }
}
/** The first that fails ends it, once those under way are done */
export async function each<F extends { size: number }>(all: Iterable<F>, f: (x: F) => Promise<void>): Promise<void> {
  const running = new Set<Promise<void>>(), bad: unknown[] = [];
  let bytes = 0;
  for (const x of all) {
    while (running.size && (running.size >= AT_ONCE || bytes + x.size > BYTES_AT_ONCE)) await Promise.race(running);
    if (bad.length) break;
    bytes += x.size;
    const one: Promise<void> = f(x).catch((e) => void bad.push(e)).then(() => { bytes -= x.size; running.delete(one); });
    running.add(one);
  }
  await Promise.all(running);
  if (bad.length) throw bad[0];
}
/** Null: it isn't there, or isn't as large as it should be (then it isn't read) */
async function bytesOf(b: From, name: string, size: number, what: string): Promise<{ found: Body; bytes: Uint8Array } | null> {
  return outside(`${what} couldn't be read`, async () => {
    const found = (await b.get(name)) as Body | null;
    if (!found) return null;
    if (found.size !== size) { await found.body?.cancel(); return null; }
    const bytes = new Uint8Array(await found.arrayBuffer());
    if (bytes.length !== size) throw new Error("cut");
    return { found, bytes };
  });
}
/**
 * Before anything is written: that the store keeps to "only where nothing is".  On one name of its own, the same each time,
 * as nothing here deletes: what is there must refuse other bytes, and still be there.
 */
async function proved(b: Into, name: string, what: string): Promise<void> {
  const two = ["first", "second"].map((t) => new TextEncoder().encode(t)), put = (bytes: Uint8Array) => b.put(name, bytes, { httpMetadata: { contentType: "text/plain" }, ...ABSENT });
  const read = async () => { const f = (await b.get(name)) as Body | null; return f && new TextDecoder().decode(await f.arrayBuffer()); };
  const kept = await outside(`it couldn't be tried whether ${what} keeps what is there: nothing was written`, async () => {
    await put(two[0]);
    const is = await read(), refused = (await put(two[is === "first" ? 1 : 0])) === null;
    return is !== null && refused && (await read()) === is;
  });
  if (!kept) throw new NightError(`${what} writes over what is there, though told not to: nothing was written but ${name}`);
}

function checked(l: Listed, at: string): Listed {
  const entry = (e: Entry) => e && HASH.test(e.sha256) && Number.isSafeInteger(e.size) && e.size >= 0 && typeof e.etag === "string" && !Number.isNaN(Date.parse(e.uploaded)) && !!e.served && typeof e.served === "object" && (e.gone === undefined || typeof e.gone === "string");
  if (l?.kind !== "releases" || l.end !== "releases" || listName(l.at) !== at || !Array.isArray(l.files) || l.count !== l.files.length) throw new Error("not a list");
  if (!l.files.every((f, i) => Array.isArray(f) && typeof f[0] === "string" && copied(f[0]) && (i === 0 || l.files[i - 1][0] < f[0]) && entry(f[1]))) throw new Error("not a list");
  return l;
}
/** The newest list that is one.  `lists`: how many there are, usable or not */
async function newestList(copy: From, tell: string[]): Promise<{ list: Listed | null; last: string; lists: number }> {
  const names = (await whole(copy, LISTS, "the copy's lists")).filter((f) => LIST.test(f.key)).sort((a, b) => (a.key < b.key ? 1 : -1));
  for (const f of names) {
    if (f.size > LIST_MOST) { tell.push(`${f.key} is larger than it may be: not used.`); continue; }
    const got = await bytesOf(copy, f.key, f.size, f.key);
    try { return { list: checked(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(got!.bytes)), f.key), last: names[0].key, lists: names.length }; } catch { tell.push(`${f.key} isn't a whole list: not used.`); }
  }
  return { list: null, last: names[0]?.key ?? "", lists: names.length };
}

/**
 * Copies what the copy lacks, and writes the list.  `added`: files that are new in the copy; `tell`: what a person should
 * hear.  What is unchanged since the last list (its ETag, size and time) and is in the copy isn't read again.
 */
export async function copyReleases(o: { from: From; copy: Into; now?: () => Date }): Promise<{ at: string; files: number; bytes: number; added: number; tell: string[] }> {
  await proved(o.copy, "releases-check/create-only", "the copy");
  const tell: string[] = [], before = await newestList(o.copy, tell), old = new Map(before.list?.files), now = new Map<string, Entry>();
  const there = new Map((await whole(o.copy, FILES, "the copy")).map((f) => [f.key, f.size]));
  const same = (e: Entry | undefined, f: Found) => !!e && e.etag === f.etag && e.size === f.size && e.uploaded === f.uploaded.toISOString();
  let added = 0;
  const one = async (f: Found) => {
    const known = old.get(f.key), was = there.get(known ? kept(f.key, known.sha256) : "");
    if (same(known, f) && was === f.size) { const { gone: _, ...e } = known!; now.set(f.key, e); return; }
    const got = await bytesOf(o.from, f.key, f.size, f.key);
    // (replaced or removed since it was listed: the next look finds what it is)
    if (!got || got.found.etag !== f.etag) return;
    const hash = await sha256(got.bytes), name = kept(f.key, hash), size = there.get(name), served = { ...got.found.httpMetadata } as Served;
    if (size !== undefined && size !== f.size) throw new NightError(`${name} in the copy has another size than its bytes should: nothing was overwritten, and a person must look`);
    if (size === undefined) {
      if (await outside(`${f.key} couldn't be stored in the copy`, () => o.copy.put(name, got.bytes, { httpMetadata: served, ...ABSENT }))) added++;
      else {
        // (another run put it there meanwhile, or somebody else)
        const is = await bytesOf(o.copy, name, f.size, name);
        if (!is || (await sha256(is.bytes)) !== hash) throw new NightError(`${name} in the copy has other bytes than its name says: nothing was overwritten, and a person must look`);
      }
      there.set(name, f.size);
    }
    now.set(f.key, { sha256: hash, size: f.size, etag: f.etag, uploaded: f.uploaded.toISOString(), served });
  };
  // Until all is copied and two looks, one after the other, find the same: a look takes many requests, and one alone can see
  // an old manifest and no longer its files.  What two found alike was so in the moment between them
  let files: Found[] = [];
  for (let look = 1, last = ""; ; look++) {
    files = (await whole(o.from, "", "the published files")).filter((f) => copied(f.key));
    if (!files.length) throw new NightError("no published files were found: is it the right bucket?");
    const seen = JSON.stringify(files.map((f) => [f.key, f.etag, f.size, f.uploaded])), missing = files.filter((f) => !same(now.get(f.key), f));
    if (!missing.length && seen === last) break;
    if (look >= LOOKS) throw new NightError("the published files changed all the while: no list was written, run it again");
    last = seen;
    await each(missing.filter((f) => first(f.key)), one);
    await each(missing.filter((f) => !first(f.key)), one);
  }
  const at = (o.now?.() ?? new Date()).toISOString(), name = listName(at), has = new Set(files.map((f) => f.key));
  if (name <= before.last) throw new NightError(`the copy has a list of a later time (${before.last}): one of the clocks is wrong, and no list was written`);
  const gone = [...old].filter(([k]) => !has.has(k)), newly = gone.filter(([, e]) => !e.gone).length;
  if (newly) tell.push(`${newly} files are no longer published. The copy keeps them.`);
  const all = [...files.map((f): [string, Entry] => [f.key, now.get(f.key)!]), ...gone.map(([k, e]): [string, Entry] => [k, { ...e, gone: e.gone ?? at }])].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const bytes = new TextEncoder().encode(JSON.stringify(checked({ kind: "releases", at, count: all.length, files: all, end: "releases" }, name)));
  if (bytes.length > LIST_MOST) throw new NightError("the list is larger than putBack reads: it wasn't written");
  if (!(await outside("the list couldn't be stored, or its answer was lost", () => o.copy.put(name, bytes, { httpMetadata: { contentType: "application/json" }, ...ABSENT })))) throw new NightError("another run wrote its list at the same time: this one's wasn't");
  return { at, files: files.length, bytes: files.reduce((n, f) => n + f.size, 0), added, tell };
}

/** Whose files are ours, given by whoever puts them back, never read from the copy */
export interface Ours {
  /** the keys that sign the host's releases today, and the one that signs which those are (host/src/release/key.ts): raw, in base64 */
  signing: string[]; recovery: string;
  /** the ids of the engines in the site's releases, as those have them: anybody can make an engine with a right id */
  engines: string[];
  /** what a person has compared, or built again: names with the hash of their bytes, and the type to serve one as whose name doesn't say it */
  compared?: [name: string, sha256: string, contentType?: string][];
}
/** How a file is served, by its name alone, as whoever publishes it does (scripts/, host/release/).  Null: not known here, so a
 * person says it.  A page is never here */
const TYPES: Record<string, string> = { json: "application/json", wasm: "application/wasm", tzif: "application/octet-stream", tgz: "application/octet-stream", xz: "application/octet-stream", zip: "application/octet-stream", sh: "text/plain; charset=utf-8", sig: "text/plain; charset=utf-8", sha256: "text/plain; charset=utf-8" };
function servedAs(name: string): Served | null {
  const base = name.slice(name.lastIndexOf("/") + 1), ending = /\.([a-z0-9]+)$/.exec(base)?.[1] ?? "";
  if (name === "latest") return { contentType: "text/plain", cacheControl: "max-age=60" };
  if (name === "install.sh" || name === "remote.sh") return { contentType: "text/plain", cacheControl: "max-age=300" };
  if (base === "SHA256SUMS") return { contentType: "text/plain; charset=utf-8" };
  if (/^host\/[^/]+\/sagebrush-host-\d+\.\d+\.\d+-[a-z0-9]+-[a-z0-9]+$/.test(name)) return { contentType: "application/octet-stream" };
  if (!Object.hasOwn(TYPES, ending)) return null;
  return { contentType: TYPES[ending], ...(name.startsWith("wasm/sha256/") ? { cacheControl: "public, max-age=31536000, immutable" } : {}) };
}
/** The zone data an engine names is published once for all engines (web/engines.ts, SHARED) */
const ZONES = /^lib\/tzdata\/(?:index-)?[0-9a-f]{64}\.(?:tzif|json)$/;
/** Data and modules only, so that no page or script gets here by its name.  A library's chunk, by 16 digits of its hash or all 64 (web/lib-chunks.mts, web/tzdata-chunks.mts), and a module (scripts/wasm-publish.mjs) */
const HASHED = /^(?:lib\/.*[./-]([0-9a-f]{64}|[0-9a-f]{16})\.(?:json|tzif)|wasm\/sha256\/([0-9a-f]{64})\.wasm)$/;
/** No manifest, signature or script is larger; one that is isn't read, and is left for a person */
const SMALL = 4 << 20;
const some = (x: string[]) => x.slice(0, 5).join(", ") + (x.length > 5 ? ` and ${x.length - 5} more` : "");
const only = (o: object, keys: string) => Object.keys(o).sort().join() === keys;

async function signedBy(keys: string[], sig: Uint8Array, bytes: Uint8Array): Promise<boolean> {
  const text = new TextDecoder().decode(sig).trim(), raw = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  if (!/^[A-Za-z0-9+/]{86}==$/.test(text)) return false;
  for (const k of keys) if (await crypto.subtle.verify("Ed25519", await crypto.subtle.importKey("raw", raw(k), "Ed25519", false, ["verify"]), raw(text), bytes as Uint8Array<ArrayBuffer>)) return true;
  return false;
}
/** What belongs together at the end: these, in this order, once all that they name is there with its own bytes */
interface Last { files: string[]; named: string[]; /** named, but the copy hasn't them with the bytes they should have */ wrong?: string[] }
/** What a release must have before `latest` names it (.github/workflows/release.yml) */
const TARGETS = ["x86_64-unknown-linux-gnu.xz", "aarch64-unknown-linux-gnu.xz", "x86_64-apple-darwin.xz", "aarch64-apple-darwin.xz", "x86_64-pc-windows-msvc.zip"].map((t) => `sagebrush-${t}`);
/**
 * Which of the listed files are ours, and how each is served.  An engine: its id is one of those given and, worked out anew from
 * its manifest, its folder's name (so its files are served as the manifest says, which the id covers); and every file its manifest names is there with that hash; one that isn't whole isn't put back at all.  A
 * channel of the host: its manifest is signed, and every program it names is there with that hash.  Each file's bytes are
 * compared with the hash used here before they are put back.
 */
async function proven(copy: From, files: [string, Entry][], ours: Ours, tell: string[]): Promise<{ yes: Map<string, Served>; last: Last[] }> {
  const last: Last[] = [], all = new Map(files), yes = new Map<string, Served>(), is = (name: string, hash: string, size = all.get(name)?.size) => all.get(name)?.sha256 === hash && all.get(name)!.size === size;
  const add = (name: string) => { const how = servedAs(name); if (how) yes.set(name, how); return !!how; };
  const small = async (name: string): Promise<Uint8Array | null> => {
    const e = all.get(name);
    if (!e || e.size > SMALL) return null;
    const got = await bytesOf(copy, kept(name, e.sha256), e.size, `${name} in the copy`);
    return got && (await sha256(got.bytes)) === e.sha256 ? got.bytes : null;
  };
  const json = (b: Uint8Array | null): any => { try { return b && JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b)); } catch { return null; } };
  for (const [name, e] of files) { const h = HASHED.exec(name); if (h && e.sha256.startsWith(h[1] ?? h[2])) add(name); }
  const strange: string[] = [], given = new Set(ours.engines);
  for (const id of given) if (!all.has(`engine/${id}/manifest.json`)) tell.push(`Engine ${id} isn't put back: the copy doesn't have it.`);
  for (const [name] of files) {
    const id = /^engine\/([^/]+)\/manifest\.json$/.exec(name)?.[1];
    if (id === undefined) continue;
    if (!given.has(id)) { strange.push(id); continue; }
    const m = json(await small(name)), dir = `engine/${id}/`;
    // (a field that the id doesn't cover would be anybody's)
    const right = isManifest(m) && m.id === id && only(m, "api,files,format,id") && Object.values(m.files).every((d) => only(d, "headers,sha256,size")) && (await sha256(new TextEncoder().encode(engineIdText(m.api, m.files)))).slice(0, 20) === id;
    if (!right) { tell.push(`Engine ${id} isn't put back: its manifest isn't the one its name was made from.`); continue; }
    const named = Object.entries((m as { files: Record<string, { sha256: string; size: number; headers: Record<string, string> }> }).files), lacks = named.filter(([f, d]) => !is(dir + f, d.sha256, d.size) && !(ZONES.test(f) && is(f, d.sha256, d.size)));
    if (lacks.length) { tell.push(`Engine ${id} isn't put back: ${lacks.length} of its ${named.length} files are missing or are others.`); continue; }
    const at = named.map(([f, d]) => (is(dir + f, d.sha256, d.size) ? dir + f : f));
    add(name);
    for (const [i, [f, d]] of named.entries()) if (at[i] === dir + f) yes.set(at[i], { contentType: d.headers["Content-Type"] ?? "application/octet-stream" });
    last.push({ files: [name], named: at });
  }
  if (strange.length) tell.push(`${strange.length} engines aren't put back, as they aren't among the site's releases given: ${some(strange)}.`);
  for (const channel of new Set(files.map(([n]) => /^host\/([^/]+)\//.exec(n)?.[1]).filter((c) => c !== undefined))) {
    const at = (f: string) => `host/${channel}/${f}`, pair = async (f: string, sig: string, keys: string[]) => { const b = await small(at(f)), g = await small(at(sig)); return b && g && (await signedBy(keys, g, b)) ? b : null; };
    if (await pair("keys.json", "keys.sig", [ours.recovery])) { const files = [at("keys.sig"), at("keys.json")]; for (const f of files) add(f); last.push({ files, named: [] }); }
    const script = await pair("install.sh", "install.sh.sig", ours.signing), sum = await small(at("install.sh.sha256"));
    if (script) {
      const files = [at("install.sh.sig"), ...(sum && new TextDecoder().decode(sum) === `${await sha256(script)}  install.sh\n` ? [at("install.sh.sha256")] : []), at("install.sh")];
      for (const f of files) add(f);
      last.push({ files, named: [] });
    }
    const m = json(await pair("manifest.json", "manifest.sig", ours.signing)), programs = Object.values(m?.files ?? {}) as { name: string; sha256: string; size: number }[];
    if (m?.format !== "sagebrush-host-release" || m.channel !== channel || !programs.length || !programs.every((p) => is(at(p.name), p.sha256, p.size))) { tell.push(`The host's ${channel} release isn't put back: it isn't signed by our key for this channel, or a program it names is missing or another.`); continue; }
    const signed = [at("manifest.sig"), at("manifest.json")], named = programs.map((p) => at(p.name));
    if (!named.every((n) => servedAs(n))) { tell.push(`The host's ${channel} release isn't put back: it names a program by a name that isn't one's.`); continue; }
    for (const f of [...signed, ...named]) add(f);
    last.push({ files: signed, named });
  }
  const untold: string[] = [];
  for (const [name, hash, contentType] of ours.compared ?? []) if (is(name, hash) && !yes.has(name)) { if (contentType) yes.set(name, { ...servedAs(name), contentType }); else if (!add(name)) untold.push(name); }
  if (untold.length) tell.push(`Compared, but not put back, as nobody said how they are served: ${some(untold)}.`);
  // What a person compared and names other files.  A release's SHA256SUMS: what it lists, with those hashes; `latest`: a
  // release that has its SHA256SUMS and all it lists, each target among them; a manifest, of which nothing is known: all of its folder
  const text = async (name: string) => new TextDecoder().decode((await small(name)) ?? undefined);
  const sums = async (name: string): Promise<{ named: string[]; wrong: string[] }> => {
    const of = name.slice(0, name.lastIndexOf("/") + 1), lines = (await text(name)).split("\n").filter(Boolean).map((l) => /^([0-9a-f]{64}) [ *]([^/]+)$/.exec(l));
    const named = lines.map((m) => (m ? of + m[2] : name)), wrong = named.filter((n, i) => !lines[i] || !is(n, lines[i]![1]));
    return { named, wrong: lines.length ? wrong : [name] };
  };
  const placed = new Set(last.flatMap((l) => [...l.files, ...l.named]));
  for (const [name] of files) if (yes.has(name) && !placed.has(name) && names(name)) {
    if (name === "latest") {
      const list = `releases/${(await text(name)).trim()}/SHA256SUMS`, s = await sums(list);
      last.push({ files: [name], named: [list, ...s.named], wrong: [...s.wrong, ...TARGETS.map((t) => list.replace(/SHA256SUMS$/, t)).filter((t) => !s.named.includes(t))] });
    } else if (name.endsWith("SHA256SUMS")) last.push({ files: [name], ...(await sums(name)) });
    else last.push({ files: [name], named: files.map(([n]) => n).filter((n) => n.startsWith(name.slice(0, name.lastIndexOf("/") + 1)) && !names(n)) });
  }
  return { yes, last };
}
/** What lies in the bucket under this name */
async function standing(b: From, name: string, e: Entry): Promise<"nothing" | "it" | "another"> {
  if (!(await outside(`${name} couldn't be read`, async () => { const f = (await b.get(name)) as Body | null; await f?.body?.cancel(); return f; }))) return "nothing";
  const is = await bytesOf(b, name, e.size, name);
  return is && (await sha256(is.bytes)) === e.sha256 ? "it" : "another";
}

/**
 * From the copy alone into a bucket: every file of the newest list that wasn't gone and is ours, one at a time, in the order in which
 * they were published, and what names other files after all of them, once they are there.  `person`: what nothing says to be ours, with its hash.  It
 * isn't put back: a person compares it with what they have, or builds it again, and gives it as `compared` the next time.
 * Nothing that is there is overwritten: `other` are the names under which it has other bytes.  What names one of those (an engine's
 * manifest, the host's) isn't written either, nor a file whose signature is there for another.  It can be run again after it stopped.
 */
export async function putBack(o: { copy: From; into: Into; ours: Ours }): Promise<{ at: string; files: number; put: number; other: string[]; person: [name: string, sha256: string][]; tell: string[] }> {
  const tell: string[] = [], other: string[] = [], { list, lists } = await newestList(o.copy, tell);
  if (!list) throw new NightError(lists ? "none of the copy's lists can be used" : "the copy has no list");
  await proved(o.into, "dev/create-only", "the bucket");
  const listed = list.files.filter(([, e]) => !e.gone), { yes, last } = await proven(o.copy, listed, o.ours, tell);
  const atLast = new Set(last.flatMap((l) => l.files)), entries = new Map(listed);
  const files = listed.filter(([n]) => yes.has(n) && !atLast.has(n)).sort(([a, x], [b, y]) => Date.parse(x.uploaded) - Date.parse(y.uploaded) || (a < b ? -1 : 1));
  const gone = list.count - listed.length, person = listed.filter(([n]) => !yes.has(n)).map(([n, e]): [string, string] => [n, e.sha256]);
  if (gone) tell.push(`${gone} files were no longer published on ${list.at}: they're in the copy, and weren't put back.`);
  if (person.length) tell.push(`${person.length} files weren't put back: nothing here says that they are ours. A person compares them, or builds them again.`);
  let put = 0;
  const there = new Set<string>();
  const one = async (name: string, e: Entry): Promise<boolean> => {
    const got = await bytesOf(o.copy, kept(name, e.sha256), e.size, `${name} in the copy`);
    if (!got || (await sha256(got.bytes)) !== e.sha256) throw new NightError(`${name} is ${got ? "damaged" : "missing, or of another size,"} in the copy: ${put} files were put back before it`);
    if (await outside(`${name} couldn't be stored`, () => o.into.put(name, got.bytes, { httpMetadata: yes.get(name)!, ...ABSENT }))) put++;
    else if ((await standing(o.into, name, e)) !== "it") { other.push(name); return false; }
    there.add(name);
    return true;
  };
  for (const [name, e] of files) await one(name, e);
  const when = (l: Last) => Date.parse(entries.get(l.files.at(-1)!)!.uploaded);
  for (const l of last.sort((a, b) => +(a.files[0] === "latest") - +(b.files[0] === "latest") || when(a) - when(b))) {
    const lacks = [...new Set([...(l.wrong ?? []), ...l.named.filter((n) => !there.has(n))])], others: string[] = [];
    for (const n of l.files) if ((await standing(o.into, n, entries.get(n)!)) === "another") others.push(n);
    other.push(...others);
    if (lacks.length || others.length) { tell.push(`${l.files.at(-1)} isn't put back${l.files.length > 1 ? ", nor what belongs to it" : ""}: these aren't in the bucket with the right bytes: ${some([...lacks, ...others])}.`); continue; }
    for (const n of l.files) if (!(await one(n, entries.get(n)!))) break;
  }
  return { at: list.at, files: yes.size, put, other, person, tell };
}
