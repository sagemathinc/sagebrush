// A host's folder saved in Cloud (host/docs/drive.md), on the page: what each connected host says of it (drive.status,
// drive.changed), as the few words on the host's line in Files; the dialog that turns it on for a folder, once its size
// is said, off again, and puts a copy back on a host; and what this browser keeps so the copy opens while the host is off
// (copy-access.ts, given by the host over its own connection). Only where this site has a place for it (/api/drive/v1/hosts), asked once a host
// that can save is connected, and once a signed-in page opens. Where the account has a key chain, what opens a copy is
// kept under it too (copy-keys.ts), so the copies of hosts that this browser isn't paired with open here as well: each is
// a place of its own in Files (`savedElsewhere`, host-files.ts). The copy itself is read by the host's Files location (host-location.ts, host-copy.ts).
import { agoWords } from "../../workspace/copied";
import { accessStore, type AccessStore, type CopyAccess } from "../../workspace/hostlink/copy-access";
import { copyKeys, type CopyKeys, type Sealed } from "../../workspace/hostlink/copy-keys";
import { DRIVE_API, hostCopy, type HostCopy } from "../../workspace/hostlink/host-copy";
import { hostRecords, type HostRecord } from "../../workspace/hostlink/hosts";
import { copyHidden, HOSTS_FORGOTTEN, inDoubt } from "../../workspace/hostlink/sign-out";
import { signedInAgain, signInAgainUrl } from "../../workspace/sign-in-again";
import { sizeText } from "../../workspace/files-tree";
import { toast } from "./dom";
import { type HostLink, linkOf, openLink } from "./host-live";
import { onForgot } from "./forgot";
import { accountHere, onAccount } from "./account-here";

type Left = { big: number; bigBytes: number; other: number; unreadable: number; folders: number; full?: number; fullFiles?: number; names: { path: string; why: string }[] };
type Status = {
  on: boolean; state: "off" | "paused" | "saving" | "saved" | "changed" | "offline" | "stopped"; why?: string; full?: { path: string; files: number }[]; folder?: string; site?: string; volume?: string; git?: boolean; skip?: string[];
  saved?: { time: number; files: number; bytes: number; left: Left } | null; progress?: { files: number; bytes: number; ofFiles: number; ofBytes: number };
  restore?: { folder: string; state: "running" | "done" | "stopped"; why?: string; progress?: Status["progress"]; done?: { files: number; bytes: number; had: number; kept: number; missing?: number; names: string[]; settings?: number; setting?: string } };
};
const access = accessStore();
/** what opens a copy here: what its host gave this browser, or else what's sealed under the account's keys. Of the second
 *  only how new it was is ever written here */
const opens: AccessStore = {
  ...access,
  async get(host) {
    const own = await access.get(host), at = has?.hosts.find((h) => h.host === host)?.volume;
    // (a copy made since this browser met the host: what the host gave opens the one before)
    const a = own && (!at || at === own.volume) ? own : byKeys.get(host) ?? own;
    // (and what any tab has seen of this very copy since)
    if (!a) return null;
    const m = await access.marked(host);
    return m?.volume === a.volume ? { ...latest(a, m), about: true } : a;
  },
  async saw(host, a) {
    const k = byKeys.get(host);
    if (!k || k.volume !== a.volume) return access.saw(host, a);
    if (a.at === undefined || (k.at ?? -Infinity) > a.at) return;
    byKeys.set(host, { ...k, generation: Math.max(k.generation, a.generation), at: a.at });
    await access.mark(host, { volume: a.volume, generation: a.generation, at: a.at, name: names.get(host) ?? "" });
  },
};
/** What opens a copy, with the newest that's known of it: its number, and the time, each the greater. */
const latest = (a: CopyAccess, ...known: (Pick<CopyAccess, "generation" | "at"> | null | undefined)[]): CopyAccess => {
  const at = Math.max(...[a, ...known].map((k) => k?.at ?? -Infinity));
  return { ...a, generation: Math.max(...[a, ...known].map((k) => k?.generation ?? 0)), ...(at === -Infinity ? {} : { at }) };
};
/** the copies opened with the account's keys, while they are here; and what each host is called, as its copy says */
const byKeys = new Map<string, CopyAccess>(), names = new Map<string, string>();
/** …and those that wait: their key isn't sealed again since a browser was removed (e2e/volume-keys.ts), and was never seen here */
const waiting = new Set<string>();
/** how it went to seal what opens each host's copy for the account's other browsers and the recovery code */
const sealed = new Map<string, { volume: string; how: Sealed }>();
let keysFor: { account: string; keys: CopyKeys } | null = null;
/** The account's keys, for its hosts' copies; null: nobody is signed in, as far as is known. */
function theKeys(): CopyKeys | null {
  const account = accountHere();
  if (!account) return (keysFor = null);
  if (keysFor?.account !== account) { dropByKeys(); keysFor = { account, keys: copyKeys({ account, chunk: () => import(/* @vite-ignore */ new URL("../sagebrush-e2e.js", import.meta.url).href) }) }; }
  return keysFor.keys;
}
/** Seal what opens a host's copy, as the host gave it, under the account's keys (nothing without them). Which volume is
 *  this host's is for the site to say, and the host: both, or nothing is sealed. Without a sign-in confirmed lately it
 *  waits for one: tried again as the page is loaded, as the account's keys come, and as the host is connected anew. */
async function sealFor(host: string, a: Pick<CopyAccess, "volume" | "password">): Promise<void> {
  const k = theKeys(), was = sealed.get(host);
  if (!k || copyHidden() || (was?.volume === a.volume && (was.how === "sealed" || was.how === "other"))) return;
  if ((await askSite())?.hosts.find((h) => h.host === host)?.volume !== a.volume || theKeys() !== k || copyHidden()) return;
  const how = await k.seal(host, a.volume, a.password);
  if (theKeys() === k) { sealed.set(host, { volume: a.volume, how }); tell(); }
}
/** …for each paired host whose copy this browser opens. */
async function sealAll() { for (const r of hostRecords()) { const a = await access.get(r.id).catch(() => null); if (a) await sealFor(r.id, a); } }
if (typeof window !== "undefined") onAccount.add(() => void sealAll().catch((e) => console.warn("saved in Cloud: keys", e)));
/** Every copy the site has of this account's hosts that no host gave this browser, opened with the account's keys. The hosts of those that aren't paired here, with a copy to show; null: the site didn't say. */
export async function savedElsewhere(): Promise<HostRecord[] | null> {
  const k = theKeys(), there = k ? await askSite() : null;
  // (signed out meanwhile, or another account in: nothing of this one's is kept or shown)
  const over = () => theKeys() !== k || copyHidden();
  if (there === undefined) return null;
  if (over()) return [];
  const paired = new Set(hostRecords().map((r) => r.id)), out: HostRecord[] = [];
  for (const h of [...byKeys.keys()]) if (!there?.hosts.some((x) => x.host === h)) { byKeys.delete(h); names.delete(h); }
  waiting.clear();
  for (const { host, volume } of there?.hosts ?? []) {
    const own = await access.get(host);
    if (own?.volume === volume) { byKeys.delete(host); if (paired.has(host)) continue; }
    let password: string | null = null;
    try { password = await k!.open(host, volume); } catch (e) { if ((e as { why?: string })?.why === "older_epoch_unseen") waiting.add(host); console.warn("saved in Cloud: keys", e); }
    if (over()) return [];
    if (password === null) {
      byKeys.delete(host);
      // (its place is there, to say so)
      if (waiting.has(host) && !paired.has(host)) out.push({ id: host, name: names.get(host) ?? ((await access.marked(host))?.name || "A host"), key: "", paired: 0 });
      continue;
    }
    const mark = await access.marked(host);
    if (over()) return [];
    // (the time last seen is of any copy of this host's: one it made later is later. The number is this copy's own)
    const of = (k: Pick<CopyAccess, "volume" | "generation" | "at"> | null | undefined) => k && { at: k.at, generation: k.volume === volume ? k.generation : 0 };
    byKeys.set(host, latest({ volume, password, folder: "", home: "", generation: 0 }, of(byKeys.get(host)), of(mark), of(own)));
    const copy = copyOf(host), found = await copy.look().catch(() => null), about = copy.about(), older = copy.older();
    copy.forget();
    if (over()) return [];
    if (about) { names.set(host, about.name); await access.mark(host, { volume, generation: about.generation, at: about.at, name: about.name }).catch(() => {}); folders.set(host, { folder: about.folder, home: about.home }); }
    else if (mark?.name && !names.has(host)) names.set(host, mark.name);
    // (one that's older than was seen here, or doesn't say whose it is, is a place too, that opens nothing: it isn't kept quiet)
    if (!paired.has(host) && (found || older)) out.push({ id: host, name: names.get(host) || "A host", key: "", paired: 0 });
  }
  tell();
  return out;
}
/** What a copy is put back with: where it goes is its own word, where it was opened without the host. */
async function opened(host: string): Promise<CopyAccess | null> {
  const a = await opens.get(host), f = folders.get(host);
  return a && !a.folder ? (f ? { ...a, ...f } : null) : a;
}
/** Signed out, or the hosts forgotten: nothing opened with the account's keys stays. */
export function dropByKeys() { for (const h of byKeys.keys()) folders.delete(h); byKeys.clear(); names.clear(); waiting.clear(); sealed.clear(); keysFor = null; site = null; }
/** The copies the site has, in a word: whether they're others than before. */
export const sitesHosts = (): string => (has?.hosts ?? []).map((h) => h.host + h.volume).sort().join();
/** Which copy of a host's the account's keys open here now; "": none. */
export const keyedCopy = (host: string): string => byKeys.get(host)?.volume ?? "";
/** The host of a copy that's open here without it, as its record; null: none. */
export const savedHost = (host: string): HostRecord | null => (byKeys.has(host) && !hostRecords().some((r) => r.id === host) ? { id: host, name: names.get(host) || "A host", key: "", paired: 0 } : null);
/** the folder of each host's copy that this browser opens, and its home folder */
const folders = new Map<string, { folder: string; home: string }>();
const states = new Map<string, { status: Status; home: string }>();
/** told when what's known of a host's saving changed */
export const onDrive = new Set<() => void>();
const tell = () => { for (const f of [...onDrive]) try { f(); } catch {} };
// (when it was saved is said as minutes ago)
setInterval(() => { if (document.visibilityState === "visible") tell(); }, 60_000);

/** While nobody is signed in here, or it isn't certain who is, a saved copy is neither read, changed nor deleted, whatever
 *  was open or on its way before: this stops it, with the words for it. */
export function onlyOwner(): void { if (copyHidden()) throw new Error(inDoubt() ? "Checking who is signed in here. Try again in a moment." : "Sign in first."); }
/** …asked before it, and before what it gave is anybody's. */
const owners = <A extends unknown[], T>(f: (...a: A) => Promise<T>) => async (...a: A): Promise<T> => { onlyOwner(); const r = await f(...a); onlyOwner(); return r; };
/** What lets go of each copy that's open here. */
const openCopies = new Set<() => void>();
/** The host's saved copy, for its Files location. */
export function copyOf(host: string): HostCopy {
  const c = hostCopy(host, opens, () => import(/* @vite-ignore */ new URL("../sagebrush-cloud.js", import.meta.url).href));
  // (let go of while it was on its way: what it gave is nobody's)
  let turn = 0;
  const ours = <A extends unknown[], T>(f: (...a: A) => Promise<T>) => owners(async (...a: A): Promise<T> => { const t = turn; openCopies.add(forget); const r = await f(...a); if (t !== turn) throw new Error("The saved copy isn't open here any more."); return r; });
  const forget = () => { turn++; openCopies.delete(forget); c.forget(); };
  return { ...c, forget, look: ours(c.look), list: ours(c.list), read: ours(c.read), version: ours(c.version), earlier: ours(c.earlier), readPast: ours(c.readPast),
    about: () => (copyHidden() ? null : c.about()), older: () => (copyHidden() ? false : c.older() || (waiting.has(host) ? "waits" : false)) };
}
/** Only these hosts' copies can still be opened here. */
export const keepCopies = (hosts: Set<string>) => access.keepOnly(hosts);

// ---- the site's part
type Site = { limit: number; hosts: { host: string; volume: string; on: boolean }[] };
let site: Promise<Site | null | undefined> | null = null, has: Site | null = null;
/** What the site has of this account's hosts; null: it says it has no place for them, or not for this account;
 *  undefined: it didn't say, so what was known of it stays, and nothing may be concluded. */
function askSite(again = false): Promise<Site | null | undefined> {
  if (again) site = null;
  return (site ??= fetch(DRIVE_API + "hosts", { credentials: "same-origin" }).then(async (r) => {
    if ([401, 403, 404].includes(r.status)) return null;
    const s = r.ok ? ((await r.json()) as Site) : undefined;
    return Array.isArray(s?.hosts) ? s : undefined;
  }).catch(() => undefined).then((s) => { if (s === undefined) site = null; else has = s; tell(); return s; }));
}
// (another account's hosts may be here next: what the site has of them is asked anew)
if (typeof window !== "undefined") window.addEventListener(HOSTS_FORGOTTEN, () => { for (const f of [...openCopies]) f(); site = has = null; folders.clear(); states.clear(); keptFor.clear(); dropByKeys(); });
const SILENT = "The site didn't answer. Try again.";
async function post(what: string, host: string, more: { grant?: string } = {}): Promise<any> {
  onlyOwner();
  const r = await fetch(DRIVE_API + what, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ host, ...more }) });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 401 ? "Sign in first." : String(v?.error ?? `The site answered ${r.status}.`));
  return v;
}

// ---- the hosts' part
/** A call's result. An error with `unsure`: no answer came, so it may have been done, or may still be. */
async function call<T>(L: HostLink, method: string, params: unknown = {}, ms?: number): Promise<T> {
  if (!L.client) throw new Error(`${L.record.name} isn't connected.`);
  const r = await L.client.call(method, params, ms);
  if (r.result === undefined) throw Object.assign(new Error(r.error?.message ?? `${L.record.name} didn't answer.`), { code: r.error?.code, unsure: !r.error && !r.unsent });
  return r.result as T;
}
/** Whether the host reaches this site by the address the browser has for it (an older host can't say: taken as yes). */
const reaches = (L: HostLink) => call<{ reached: boolean }>(L, "drive.reach", { site: location.origin }).then((r) => r.reached, (e: { code?: number }) => { if (e.code === -32601) return true; throw e; });
const unreached = (name: string, so: string) => `${name} can't reach this site at ${location.origin}, so it can't ${so}.`;
/** the host's home folder, asked once a connection */
const homes = new WeakMap<HostLink, { gen: number; home: Promise<string> }>();
function homeOf(L: HostLink): Promise<string> {
  let h = homes.get(L);
  if (h?.gen !== L.gen) { h = { gen: L.gen, home: call<{ home: string }>(L, "fs.home").then((r) => r.home) }; homes.set(L, h); h.home.catch(() => homes.delete(L)); }
  return h.home;
}
/** the copy each host's access was kept for here, since it was last connected */
const keptFor = new Map<string, string>();
/** What the host says of its saving, and once it saves here: what opens the copy, kept. */
async function heard(L: HostLink, status: Status) {
  // (the home folder first: several of these may wait for it at once, and go on in the order they came)
  const id = L.record.id, home = await homeOf(L);
  states.set(id, { status, home });
  tell();
  const copy = JSON.stringify([status.volume, status.folder]);
  if (!status.volume || status.site !== location.origin || keptFor.get(id) === copy) return;
  keptFor.set(id, copy);
  // (not got, or not kept: with the next word of the host's)
  try {
    const a = await call<{ volume: string; password: string; folder: string; generation: number; at?: number }>(L, "drive.access"), had = await access.get(id);
    await access.put(id, { volume: a.volume, password: a.password, folder: a.folder, home, generation: a.generation, ...(a.at === undefined ? {} : { at: a.at }) });
    // (this browser may have seen a later one than the last save that ended)
    if (had) await access.saw(id, had);
    folders.set(id, { folder: a.folder, home });
    void sealFor(id, a).catch((e) => console.warn("saved in Cloud: keys", e));
  } catch (e) { if (keptFor.get(id) === copy) keptFor.delete(id); throw e; }
}
/** Follow a host's saving; returns the end of it. */
export function followDrive(record: HostRecord): () => void {
  const L = linkOf(record);
  let gen = -1, over = false;
  const ask = () => {
    if (over) return;
    if (!L.client || L.gen === gen) { tell(); return; }
    gen = L.gen;
    // (asked anew at each connection: an older host has no such verb, and nothing is said of it)
    const had = states.get(record.id);
    states.delete(record.id); keptFor.delete(record.id);
    call<Status>(L, "drive.status").then((s) => { void askSite(); return heard(L, s); }, (e: { unsure?: boolean }) => { if (had) tell(); if (e.unsure) { gen = -1; setTimeout(ask, 10_000); } }).catch((e) => console.warn("saved in Cloud:", e));
  };
  const notify = (method: string, params: unknown) => { if (method === "drive.changed" && params) void heard(L, params as Status).catch((e) => console.warn("saved in Cloud:", e)); };
  L.state.add(ask); L.notify.add(notify);
  ask();
  // (its copy can be seen to while it's off, too)
  void access.get(record.id).then((a) => { if (a) { if (!folders.has(record.id)) folders.set(record.id, { folder: a.folder, home: a.home }); void askSite(); } });
  return () => { over = true; L.state.delete(ask); L.notify.delete(notify); states.delete(record.id); };
}

const WHY: Record<string, string> = {
  gone: "the folder isn't there", empty: "the folder is empty now", many: "too many files", "other-host": "another host saves there", password: "its key doesn't open the copy",
  restore: "the rest of its copy isn't back in the folder yet", broken: "the copy can't be read", ended: "it was turned off on this site", full: "Cloud is full", room: "the host's disk is full", error: "it didn't work; trying again",
};
const WHY_BACK: Record<string, string> = {
  gone: "that folder can't be used", many: "too many files", password: "its key doesn't open the copy", broken: "the copy can't be read", room: "there isn't enough room on the disk",
  ended: "Cloud gives no more access to it", offline: "Cloud can't be reached", error: "it didn't work",
};
/** The most a host's list of what's left out may have (host/src/drive/walk.ts). */
const SKIP_MAX = 100;
const percent = (p?: Status["progress"]) => (p?.ofBytes ? ` ${Math.min(99, Math.floor((100 * p.bytes) / p.ofBytes))}%` : "");
/** …in which folders, when these are why. */
const inThese = (full?: { path: string; files: number }[]) => (full?.length ? ` right in ${full.slice(0, 3).map((f) => (f.path || "the folder itself") + (f.files ? ` (${f.files.toLocaleString("en")})` : "")).join(", ")}${full.length > 3 ? ` and ${full.length - 3} more` : ""}` : "");
/** A host's saving in a few words. */
function words(s: Status): string {
  if (s.state === "paused") return "saving in Cloud paused";
  if (s.state === "stopped") return `not saved in Cloud: ${WHY[s.why ?? "error"] ?? WHY.error}${s.why === "many" ? inThese(s.full) : ""}`;
  if (!s.saved) return s.state === "offline" ? "not saved in Cloud yet: trying again" : `saving in Cloud…${percent(s.progress)}`;
  if (s.state === "saving" && (s.progress?.ofBytes ?? 0) > 20_000_000) return `saving in Cloud…${percent(s.progress)}`;
  return `saved in Cloud ${agoWords(s.saved.time)}`;
}
/** what's sealed isn't there yet, and may be */
const NOT_YET = new Set<Sealed>(["sign_in", "failed"]);
/** The host's line in Files, while it's connected and its folder is saved; null: nothing to say (also of a folder that is
 *  saved, where the site has no place for it). */
export function driveLine(host: string): string | null {
  if (!has) return null;
  const s = states.get(host)?.status;
  if (s?.restore?.state === "running") return `restoring…${percent(s.restore.progress)}`;
  return s?.on ? words(s) + (NOT_YET.has(sealed.get(host)?.how!) ? " · only for browsers paired with it" : "") : null;
}
/** Whether the folder's saving can be seen to from here: the site has a place for it, and the host can, or has one. */
export const driveHere = (host: string): boolean => !!has && (states.has(host) || has.hosts.some((h) => h.host === host));
/** Whether there's a copy, or its folder is being saved. */
export const driveKept = (host: string): boolean => !!has && (driveOn(host) || has.hosts.some((h) => h.host === host));
/** A path of the host's Files as an absolute one, if its saved folder has it in it and there's a copy; else null. */
export function driveHas(host: string, path: string): string | null {
  const f = folders.get(host), abs = f && long("~" + path, f.home);
  return abs && driveKept(host) && abs.startsWith(f.folder === "/" ? "/" : f.folder + "/") ? abs : null;
}
export const driveOn = (host: string): boolean => !!states.get(host)?.status.on;

// ---- the dialog
export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
export const button = (text: string, run: (b: HTMLButtonElement) => unknown, primary = false) => { const b = el("button", { type: "button", textContent: text, className: primary ? "primary" : "" }); b.onclick = () => void run(b); return b; };
const many = (n: number, one: string, more = one + "s") => `${n.toLocaleString("en")} ${n === 1 ? one : more}`;
function leftWords(l: Left): string {
  const x = [l.folders ? many(l.folders, "folder") + " a program makes again or you left out" : "", l.full ? `${many(l.fullFiles ?? 0, "file")} in ${many(l.full, "folder")} with too many` : "", l.big ? many(l.big, "file") + " over 64 MB" : "", l.other ? many(l.other, "link") : "", l.unreadable ? `${l.unreadable} that can't be read` : ""].filter(Boolean);
  return x.length ? `Left out: ${x.join(", ")}.` : "";
}
function leftNode(l: Left | undefined): HTMLElement {
  const text = l ? leftWords(l) : "";
  if (!l?.names.length) return el("p", { className: "muted small sb-drive-left", textContent: text });
  return el("details", { className: "muted small sb-drive-left" }, el("summary", { textContent: text }), ...l.names.map((n) => el("div", { textContent: n.path })));
}
/** how long sending takes. (The lists of a copy are some 400 bytes a file: with small files, most of it) */
const took = (files: number, bytes: number, rate = 1_000_000) => { const m = (bytes + 400 * files) / rate / 60; return m < 1 ? "under a minute" : m < 90 ? `about ${Math.round(m)} min` : m < 2880 ? `about ${Math.round(m / 60)} h` : `about ${Math.round(m / 1440)} days`; };

/** A path on a host as its person writes it, and back. */
const short = (p: string, home: string) => (p === home ? "~" : home !== "/" && p.startsWith(home + "/") ? "~" + p.slice(home.length) : p);
const long = (p: string, home: string) => (p === "~" ? home : p.startsWith("~/") ? (home === "/" ? "" : home) + p.slice(1) : p);
function backWords(r: NonNullable<Status["restore"]>, home: string): string {
  const to = short(r.folder, home), d = r.done;
  if (r.state === "running") return `Restoring to ${to}…${percent(r.progress)}`;
  if (r.state === "stopped") return `Restoring to ${to} stopped: ${WHY_BACK[r.why ?? "error"] ?? WHY_BACK.error}. Restore it again to go on from there.`;
  return `Restored to ${to}: ${many(d?.files ?? 0, "file")}.${d?.had ? ` ${many(d.had, "file")} had been there already.` : ""}${d?.kept ? ` ${many(d.kept, "file")} not restored, the first: ${d.names[0]}.${d.missing ? ` ${d.missing.toLocaleString("en")} of them can't be written there.` : ""}${d.kept > (d.missing ?? 0) ? " What was there is as it was." : ""}` : ""}${d?.settings ? ` ${many(d.settings, "file")} left out, the first: ${d.setting}. A home folder's settings aren't restored.` : ""}`;
}

/** The saving of a host's folder: turned on for one (`path`, in its Files), or seen to. */
export function openDriveDialog(record: HostRecord, path?: string) {
  if (copyHidden()) return;
  const L = linkOf(record), id = record.id;
  const over = new AbortController();
  const d = el("dialog", { className: "arts-dlg sb-drive-dlg" });
  const body = el("div"), msg = el("p", { className: "sb-hosts-msg", role: "status" });
  const close = button("Close", () => d.close()), row = el("div", { className: "row" });
  d.append(body, msg, row);
  document.body.append(d);
  let back = false;
  let choosing = path !== undefined && !driveOn(id), closed = false;
  const say = (t: string) => { msg.textContent = t; };
  const fail = (e: unknown) => say(String((e as Error)?.message ?? e).slice(0, 300));
  /** `run`, its button off till it's over */
  const doing = (run: () => Promise<unknown>) => async (b: HTMLButtonElement) => { b.disabled = true; say(""); try { onlyOwner(); await run(); } catch (e) { fail(e); } finally { b.disabled = false; } };
  const set = async (method: string, params: unknown = {}) => { await heard(L, await call<Status>(L, method, params)); };

  function choose() {
    const st = states.get(id), home = st?.home ?? "/";
    // (a folder of the home folder's, "/" that itself; "//srv/data": one elsewhere)
    const abs = (p: string) => (p === "/" ? home : p.startsWith("//") ? p.slice(1) : (home === "/" ? "" : home) + p), shown = (p: string) => (p === "/" ? "The home folder" : p.startsWith("//") ? p.slice(1) : "~" + p);
    const listed = (f: string) => (f === home ? "/" : home === "/" ? f : f.startsWith(home + "/") ? f.slice(home.length) : "/" + f);
    const pick = el("select", { ariaLabel: "Folder" }), git = el("input", { type: "checkbox" }), size = el("p", { className: "sb-drive-size", role: "status", textContent: "Counting…" });
    const add = (p: string) => { if (![...pick.options].some((o) => o.value === p)) pick.append(el("option", { value: p, textContent: shown(p) })); };
    if (path && path !== "/") add(path);
    add("/");
    // (the folder that's saved has too many files by now: the same one again, and what to leave out of it)
    const now = st?.status, at = now?.why === "many" && now.folder && path === undefined ? listed(now.folder) : null;
    if (at !== null) { add(at); pick.value = at; git.checked = !!now!.git; }
    type What = { folder: string; git: boolean; skip: string[] };
    let left = leftNode(undefined), asked = 0, reached = false, skip: string[] = at === null ? [] : now!.skip ?? [];
    /** more files than can be saved: which folders to leave out */
    const fewer = el("div", { className: "sb-drive-fewer" });
    /** what was counted, and may be saved: that, and nothing chosen since */
    let counted: What | null = null;
    const submit = async (what: What) => {
      const { folder, git, skip } = what, there = await askSite(true);
      if (!there) throw new Error(there === null ? "This site has no place for it now." : SILENT);
      const g = await post("hosts", id) as { volume: string; grant: string; made?: boolean };
      let s: Status;
      // (longer than the host takes to ask the site for its first access)
      try { s = await call<Status>(L, "drive.on", { folder, site: location.origin, volume: g.volume, grant: g.grant, git, skip }, 45_000); }
      catch (e) {
        if (!(e as { unsure?: boolean }).unsure) {
          // (the host said no: this grant isn't left on here, and a place made for it just now, with nothing in it, goes)
          await post(g.made === true ? "hosts/delete" : "hosts/off", id, { grant: g.grant }).catch(() => {});
          void askSite(true);
          throw e;
        }
        // (no answer: it may be saving by now, so nothing is ended or deleted; the host is asked how it is)
        const now = await call<Status>(L, "drive.status").catch(() => null);
        if (!now?.on || now.volume !== g.volume || now.folder !== folder) throw new Error(`${record.name} didn't answer. Look here again in a minute.`);
        s = now;
      }
      // (the site first: it says that this copy is this host's, before what opens it is sealed)
      await askSite(true);
      await heard(L, s).catch((e) => console.warn("saved in Cloud:", e));
      choosing = false; draw();
    };
    const save = button("Save in Cloud", async (b) => {
      const what = counted;
      if (!what) return;
      // (nothing else is chosen while it's asked for)
      pick.disabled = git.disabled = true;
      await doing(() => submit(what))(b);
      pick.disabled = git.disabled = false;
      b.disabled = !counted;
    }, true);
    const measure = async () => {
      const n = ++asked;
      const what = { folder: abs(pick.value), git: git.checked, skip };
      counted = null; save.disabled = true; size.textContent = "Counting…"; fewer.replaceChildren();
      try {
        if (!reached && !(await reaches(L))) { if (n === asked && !closed) noWay(); return; }
        reached = true;
        if (n !== asked || closed) return;
        const r = await call<{ files: number; bytes: number; left: Left; stopped: string | null; counted?: boolean; most?: number; full?: { path: string; files: number }[]; leave?: { rule: string; files: number }[] }>(L, "drive.look", what, 60_000);
        if (n !== asked || closed) return;
        const over = !!has && r.bytes > has.limit, room = skip.length + (r.leave?.length || 1) <= SKIP_MAX, out = room ? r.leave ?? [] : [], none = !r.files && !!r.left.full && !out.length;
        const than = r.most !== undefined && r.files > r.most, why = than ? `At most ${r.most!.toLocaleString("en")} can be saved` : r.full?.length ? `Too many files${inThese(r.full)}` : "Too many files to save";
        size.textContent = none ? "Too many files right in this folder: choose another."
          : r.stopped === "files" ? `${r.most ? `${r.counted ? "" : "More than "}${many(r.files, "file")}, ${sizeText(r.bytes)}. ` : ""}${why}${out.length ? (r.counted ? ". The rest fits without:" : ". The largest:") : room ? ": choose a smaller folder." : `. ${SKIP_MAX} names and folders are left out already, and that's the most: choose a smaller folder.`}`
          : `${r.stopped ? "More than " : ""}${many(r.files, "file")}, ${sizeText(r.bytes)}. ${over ? `There's room for ${sizeText(has!.limit)}.` : `Sending it takes ${r.stopped ? "more than " : ""}${took(r.files, r.bytes)}, at 1 MB/s at most.`}`;
        const l = leftNode(r.left); left.replaceWith(l); left = l;
        if (out.length) fewer.replaceChildren(...out.map((x) => el("div", { textContent: `${x.rule.replace(/^\/|\/$/g, "")}: ${many(x.files, "file")}` })), el("div", { className: "row" }, button(out.length === 1 ? "Leave it out" : "Leave them out", () => { skip = [...skip, ...out.map((x) => x.rule)]; void measure(); })));
        counted = over || none || r.stopped === "files" ? null : what;
        save.disabled = !counted;
      } catch (e) { if (n === asked && !closed) size.textContent = String((e as Error).message ?? e).slice(0, 200); }
    };
    // (the saved one chosen again: as it's saved)
    pick.onchange = () => { const its = at !== null && pick.value === at; skip = its ? now!.skip ?? [] : []; if (its) git.checked = !!now!.git; void measure(); };
    git.onchange = () => void measure();
    body.replaceChildren(el("h3", { textContent: "Save a folder in Cloud" }), el("p", { textContent: `Its files then open here when ${record.name} is off too. They're encrypted on the host.` }),
      el("p", {}, el("label", {}, "Folder ", pick)), el("p", {}, el("label", {}, git, " Include .git folders"), el("br"), el("small", { className: "muted", textContent: "Without them, commits you haven't pushed are only on the host." })), size, fewer, left);
    row.replaceChildren(button("Cancel", () => d.close()), " ", save);
    void measure();
    void call<{ entries: { name: string; kind: string; target?: string }[] }>(L, "fs.list", { path: home }).then((r) => { for (const e of r.entries) if (e.kind === "dir" && !e.name.startsWith(".")) add("/" + e.name); }, () => {});
  }
  /** the host can't save to this site: only that is said */
  function noWay() {
    body.replaceChildren(el("h3", { textContent: "Save a folder in Cloud" }), el("p", { role: "status", textContent: unreached(record.name, "save there") }));
    row.replaceChildren(button("Try again", () => choose()), " ", close);
  }
  /** a copy put back: on which host, in which folder */
  async function putBack() {
    let a = await opened(id);
    if (!a && back && !closed) {
      // (a host of the account's that this browser never met: the account's keys open its copy, a moment after the page's start)
      body.replaceChildren(el("h3", { textContent: `Restore the copy of ${record.name}` }), el("p", { role: "status", textContent: "One moment…" }));
      row.replaceChildren(button("Cancel", () => { back = false; draw(); }));
      await savedElsewhere().catch((e) => console.warn("saved in Cloud: keys", e));
      a = await opened(id);
    }
    if (!back || closed) return;
    const can = hostRecords().filter((r) => states.has(r.id) && linkOf(r).client);
    const on = el("select", { ariaLabel: "Host" }), to = el("input", { type: "text", ariaLabel: "Folder", spellcheck: false });
    for (const r of can) on.append(el("option", { value: r.id, textContent: r.name }));
    on.value = can.some((r) => r.id === id) ? id : (can[0]?.id ?? "");
    const homeOf = () => states.get(on.value)?.home ?? "/";
    // (on the same host beside the folder itself, or into it when its files are what's missing; on another where it was)
    const lacks = ["gone", "empty", "restore"].includes(states.get(id)?.status.why ?? "");
    const suggest = () => { if (a) to.value = on.value === id && lacks ? short(a.folder, a.home) : a.folder === a.home ? `~/${record.name} restored` : short(a.folder, a.home) + (on.value === id ? " restored" : ""); };
    on.onchange = suggest; suggest();
    const go = button("Restore", doing(async () => {
      const host = can.find((r) => r.id === on.value)!, folder = long(to.value.trim(), homeOf()), T = linkOf(host);
      if (!folder.startsWith("/")) throw new Error("Type a folder, such as ~/restored.");
      if (!(await reaches(T))) throw new Error(unreached(host.name, "restore from there"));
      const g = await post("hosts/restore", id) as { volume: string; grant: string };
      if (g.volume !== a!.volume) throw new Error("This browser can't open that copy: it's from after this browser last met the host.");
      await heard(T, await call<Status>(T, "drive.restore", { folder, site: location.origin, volume: g.volume, grant: g.grant, password: a!.password, generation: a!.generation, at: a!.at }));
      if (host.id !== id) { d.close(); openDriveDialog(host); } else { back = false; draw(); }
    }), true);
    const why = !a ? `This browser can't open the copy: it has to connect to ${record.name} once first.` : !can.length ? "No host is connected to restore it to." : "";
    go.disabled = !!why;
    body.replaceChildren(el("h3", { textContent: `Restore the copy of ${record.name}` }), ...(why ? [el("p", { textContent: why })] : [
      el("p", {}, el("label", {}, "To ", on)), el("p", {}, el("label", {}, "Folder ", to)), el("p", { textContent: "Files already there are never replaced." })]));
    row.replaceChildren(button("Cancel", () => { back = false; draw(); }), " ", go);
  }
  /** who else opens the copy, where the account has keys for it */
  function keysNode(there: Site["hosts"][number] | undefined): Node[] {
    const k = there && sealed.get(id)?.how, note = (t: string, ...more: Node[]) => [el("p", { className: "muted small sb-drive-keys" }, t, ...more)];
    if (!k || k === "none") return [];
    if (k === "sealed") return note("Your other browsers and your recovery code open this copy too.");
    if (k === "other") return note("Your recovery code doesn't open this copy, only browsers paired with the host do. To change that, delete the copy and save the folder again.");
    const again = async () => { const a = await access.get(id); if (a) await sealFor(id, a); if (NOT_YET.has(sealed.get(id)?.how!)) throw new Error(sealed.get(id)?.how === "sign_in" ? "You haven't signed in again yet." : "That didn't work. Try again in a minute."); };
    return note("Only browsers paired with the host open this copy yet, not your recovery code. ", button(k === "sign_in" ? "Sign in again" : "Try again", doing(async () => {
      if (k === "sign_in") { window.open(signInAgainUrl(), "_blank"); say("Sign in in the new tab. It goes on here by itself."); await signedInAgain(over.signal); say(""); }
      if (!closed) await again();
    })));
  }
  function see() {
    const st = states.get(id), s = st?.status, there = has?.hosts.find((h) => h.host === id);
    const at = el("p", { className: "sb-drive-state", role: "status" }), n = s?.saved;
    const shown = s?.folder && st ? (s.folder === st.home ? "The home folder" : s.folder.startsWith(st.home + "/") ? "~" + s.folder.slice(st.home.length) : s.folder) : "";
    at.textContent = s ? (s.on ? `${shown}: ${words(s)}.` : s.volume ? `${shown}: off. The copy stays, read only.` : "Off.") : record.key ? `${record.name} is off. Its saved copy is read only.` : `${record.name} isn't paired with this browser. Its saved copy is read only.`;
    body.replaceChildren(el("h3", { textContent: `${record.name} in Cloud` }), at, el("p", { className: "sb-drive-size", textContent: n ? `${many(n.files, "file")}, ${sizeText(n.bytes)}.` : "" }), leftNode(n?.left),
      ...keysNode(there),
      ...(s?.restore && st ? [el("p", { className: "sb-drive-back", role: "status", textContent: backWords(s.restore, st.home) })] : []));
    const acts: HTMLButtonElement[] = [];
    if (s?.on) {
      if (s.state === "stopped" && s.why === "empty") acts.push(button("Save it empty", doing(() => set("drive.save", { emptied: true }))));
      else if (s.state === "stopped" && s.why === "restore") {
        // (what isn't back leaves the copy then: asked again before it does)
        let sure = false;
        if (s.restore?.state !== "running") acts.push(button("Save it as it is", (b) => { if (sure) return doing(() => set("drive.save", { emptied: true }))(b); sure = true; b.textContent = "Leave the rest out of the copy"; }));
      } else if (s.state !== "paused") acts.push(button("Save now", doing(() => set("drive.save"))));
      acts.push(button(s.state === "paused" ? "Go on" : "Pause", doing(() => set("drive.set", { paused: s.state !== "paused" }))));
    }
    if (s && L.client) acts.push(button(s.on ? (s.state === "stopped" && s.why === "many" ? "Leave some out…" : "Another folder…") : "Turn on…", () => { choosing = true; draw(); }));
    if (s?.on || there?.on) acts.push(button("Turn off", doing(async () => {
      // (the site first: that ends the host's access, whatever the host says; the host is told whatever the site says)
      const known = await askSite(true);
      let no: unknown = known === undefined ? new Error(SILENT) : null;
      if (known?.hosts.some((h) => h.host === id)) await post("hosts/off", id).catch((e) => { no = e; });
      if (L.client && s?.on) await set("drive.off");
      await askSite(true); draw();
      if (no) throw no;
    })));
    if (s?.restore?.state === "running" && L.client) acts.push(button("Stop restoring", doing(() => set("drive.restoreStop"))));
    if (there) {
      acts.push(button("Restore…", () => { back = true; draw(); }));
      let sure = false;
      const del = button("Delete the copy", (b) => {
        if (!sure) { sure = true; b.textContent = "Delete it for good"; return; }
        return doing(async () => {
          if (L.client && s?.on) await set("drive.off");
          const r = await post("hosts/delete", id);
          await access.drop(id); byKeys.delete(id); sealed.delete(id);
          await askSite(true);
          toast(r.done ? "The saved copy is deleted." : "The saved copy is being deleted.", 3000);
          d.close();
        })(b);
      });
      acts.push(del);
    }
    row.replaceChildren(...acts.flatMap((b) => [b, " "]), close);
  }
  /** what's drawn, but for what changes while it's open: the words */
  let key = "";
  function draw() {
    if (closed) return;
    const s = states.get(id)?.status, now = JSON.stringify([choosing || back, s, s && words(s), has?.hosts.find((h) => h.host === id), sealed.get(id), !!L.client]);
    if (now === key || ((choosing || back) && key.startsWith("[true"))) return;
    key = now;
    if (back) void putBack();
    else if (choosing) { if (L.client) choose(); else { choosing = false; draw(); } } else see();
  }
  const forgotten = () => d.close();
  onDrive.add(draw);
  window.addEventListener(HOSTS_FORGOTTEN, forgotten);
  d.addEventListener("close", () => { closed = true; over.abort(); onDrive.delete(draw); window.removeEventListener(HOSTS_FORGOTTEN, forgotten); d.remove(); });
  if (!choosing && states.has(id) && !states.get(id)!.status.volume && !states.get(id)!.status.restore) choosing = true;
  draw();
  d.showModal();
  if (!L.client && record.key) void openLink(record);
}

// (a host forgotten here: its copy stays in the account, and this browser can't open it any more; asked, not decided)
onForgot.add((h) => void (async () => {
  const now = await askSite(true), s = now === undefined ? has : now;
  if (copyHidden() || !s?.hosts.some((x) => x.host === h.id)) return;
  const kept = sealed.get(h.id)?.how === "sealed";
  const d = el("dialog", { className: "arts-dlg sb-drive-dlg" }), msg = el("p", { className: "sb-hosts-msg", role: "status" });
  d.append(el("h3", { textContent: "Delete its saved copy too?" }), el("p", { textContent: kept ? `The folder of ${h.name} saved in Cloud stays, and opens here read only.` : `The folder of ${h.name} saved in Cloud can't be opened in this browser any more. Another browser paired with the host still can.` }), msg,
    el("div", { className: "row" }, button("Keep it", () => d.close()), " ", button("Delete it", async (b) => { b.disabled = true; try { await post("hosts/delete", h.id); await askSite(true); d.close(); } catch (e) { b.disabled = false; msg.textContent = String((e as Error).message ?? e); } })));
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  d.showModal();
})().catch(() => {}));
