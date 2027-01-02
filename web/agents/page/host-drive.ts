// A host's folder saved in Cloud (host/docs/drive.md), on the page: what each connected host says of it (drive.status,
// drive.changed), as the few words on the host's line in Files; the dialog that turns it on for a folder, once its size
// is said, off again, and puts a copy back on a host; and what this browser keeps so the copy opens while the host is off
// (copy-access.ts, given by the host over its own connection). Only where this site has a place for it (/api/drive/v1/hosts), asked once a host
// that can save is connected, and once a signed-in page opens. Where the account has a key chain, what opens a copy is
// kept under it too (copy-keys.ts), so the copies of hosts that this browser isn't paired with open here as well: each is
// a place of its own in Files (`savedElsewhere`, host-files.ts). The copy itself is read by the host's Files location (host-location.ts, host-copy.ts).
import { agoWords } from "../../workspace/copied";
import { accessStore, type AccessStore, type CopyAccess } from "../../workspace/hostlink/copy-access";
import { later, nameOf, type Seen, withSeen } from "../../workspace/hostlink/copy-seen";
import { copyKeys, type CopyKeys, type Ready, type Sealed } from "../../workspace/hostlink/copy-keys";
import { docSyncOrigin } from "../../workspace/doc-sync-switch";
import { beforeSaving, type Do, readySays, type Says, saysNode, sealSays, SETTING_UP, tooOld, WAITS } from "./first-save";
import { DRIVE_API, driveAsk, NotDevice, saysWhich } from "../../workspace/hostlink/drive-ask";
import { pageDevice } from "../../workspace/cloud-device";
import { hostCopy, type HostCopy } from "../../workspace/hostlink/host-copy";
import { hostRecords, type HostRecord } from "../../workspace/hostlink/hosts";
import { copyHidden, HOSTS_FORGOTTEN, inDoubt } from "../../workspace/hostlink/sign-out";
import { signedInAgain, signInAgainUrl } from "../../workspace/sign-in-again";
import { sizeText } from "../../workspace/files-tree";
import { tooNewWords } from "../../workspace/too-new";
import { toast } from "./dom";
import type { FileLocation } from "../../workspace/locations";
import { readingWords, type Room, roomOf, roomSize, roomWords, tightWords } from "../../workspace/cloud-room";
import { openAbout } from "../../../host/src/drive/about";
import { type Away, goneBlock, goneLine } from "./drive-gone";
import { type Big, bigWords, type Half, largeLine, type OnItsWay } from "./drive-large";
import { type Made, madeBlock, type Said } from "./drive-made";
import { type HostLink, linkOf, openLink } from "./host-live";
import { button, el } from "./view-bits";
import { onForgot } from "./forgot";
import { accountHere, onAccount } from "./account-here";

type Left = { empty?: number; big: number; bigBytes: number; bigs?: Big[]; moments?: boolean; out?: { why: string; n: number; paths: string[] }[]; other: number; unreadable: number; folders: number; git?: number; full?: number; fullFiles?: number; names: { path: string; why: string }[] };
type Status = {
  /** it can wait with a new copy until the recovery code opens that: `why` "seal" */
  seals?: boolean;
  /** ("key") the site's own address, if the computer was given another */
  address?: string;
  on: boolean; state: "off" | "paused" | "saving" | "saved" | "changed" | "offline" | "stopped"; why?: string; full?: { path: string; files: number }[]; whose?: string; mixed?: true; away?: Away; made?: Made; said?: Said; folder?: string; site?: string; volume?: string; git?: boolean; skip?: string[];
  saved?: { time: number; files: number; bytes: number; left: Left; half?: Half[] } | null; progress?: { files: number; bytes: number; ofFiles: number; ofBytes: number; large?: OnItsWay };
  restore?: { folder: string; state: "running" | "done" | "stopped"; why?: string; /** it gives way to others on the line; none: that computer can't */ gentle?: boolean; progress?: Status["progress"]; done?: { files: number; bytes: number; had: number; beside?: number; besideAs?: string; kept: number; missing?: number; names: string[]; settings?: number; setting?: string; bare?: true; unfinished?: true; mended?: number; partial?: number; part?: string }; /** ("older": which one it is) */ asks?: { snapshot: string; time?: number; volume: string } };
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
    byKeys.set(host, latest(k, a));
    // (what a browser that was removed may have written says nothing of what's to be there: it isn't remembered)
    if (looked.has(host)) return;
    await access.mark(host, { volume: a.volume, generation: a.generation, at: a.at, ...(a.snapshot ? { snapshot: a.snapshot } : {}), name: names.get(host) ?? "" });
  },
};
/** What opens a copy, with the newest that's known of it. */
const latest = (a: CopyAccess, ...known: (Seen | null | undefined)[]): CopyAccess => withSeen(a, known.reduce<Seen>((x, y) => later(x, y), a));
/** the copies opened with the account's keys, while they are here; and what each host is called, as its copy says */
const byKeys = new Map<string, CopyAccess>(), names = new Map<string, string>();
/** …and those that wait: their key isn't sealed again since a browser was removed (e2e/volume-keys.ts), and was never seen here */
const waiting = new Set<string>();
/** …of those, the ones the person looks at all the same (openWaitingCopy), while this page is open: read only, as whoever was removed has that key too */
const looked = new Map<string, { volume: string; password: string }>();
/** the copies that don't say which folder they are */
const bare = new Set<string>();
/** Such a copy is shown: a removed browser may have changed it. */
export const driveLooked = (host: string): boolean => looked.has(host) && looked.get(host)!.volume === byKeys.get(host)?.volume;
/** how it went to seal what opens each host's copy for the account's other browsers and the recovery code */
const sealed = new Map<string, { volume: string; password: string; how: Sealed }>();
let keysFor: { account: string; keys: CopyKeys } | null = null;
/** whether the account has a recovery code, as this browser knows it; undefined: not asked yet */
let kit: Ready | undefined, kitAt = 0;
/** at a computer's words, which it says for each step of a save: asked at once, and then once in so many ms for all that come meanwhile */
const KIT_MS = 5000;
let kitWaits: ReturnType<typeof setTimeout> | undefined;
function kitSoon(): void {
  const ms = kitAt + KIT_MS - Date.now();
  if (kit === "ready" || kitWaits !== undefined) return;
  if (ms <= 0) return void askKit();
  kitWaits = setTimeout(() => { kitWaits = undefined; if (kit !== "ready") void askKit(); }, ms);
}
async function askKit(): Promise<void> {
  kitAt = Date.now();
  const k = theKeys(), r = k ? await k.ready() : undefined;
  if (theKeys() === k && r !== kit) { kit = r; tell(); }
}
/** Why the recovery code can't open a host's copy; null: it can, or nothing here says that it can't. "elsewhere": another browser of theirs has to see to it */
type Shut = "no_code" | "unsaved" | "sign_in" | "failed" | "other" | "elsewhere";
function shut(host: string): Shut | null {
  const at = has?.hosts.find((h) => h.host === host), was = sealed.get(host), how = was && (!at?.volume || was.volume === at.volume) ? was.how : undefined;
  if (kit === "no_code" || kit === "unsaved") return kit;
  if (how === "sign_in" || how === "failed" || how === "other") return how;
  return how !== "sealed" && at?.opens === false ? "elsewhere" : null;
}
const SHUT: Record<Shut, string> = { no_code: "but you have no recovery code for it yet", unsaved: "but you haven't saved your recovery code yet", sign_in: "but your recovery code can't open it yet", failed: "but your recovery code can't open it yet", elsewhere: "but your recovery code can't open it yet", other: "but your recovery code can't open it" };
/** A saved copy that the recovery code can't open is never said to be saved, and no more */
export const savedShut = (host: string): boolean => { const s = states.get(host)?.status; return !!(s?.on || s?.saved) && s.why !== "seal" && shut(host) !== null; };
/** The account's keys, for its hosts' copies; null: nobody is signed in, as far as is known. */
export function theKeys(): CopyKeys | null {
  const account = accountHere();
  if (!account) return (keysFor = null);
  if (keysFor?.account !== account) { dropByKeys(); keysFor = { account, keys: copyKeys({ account, chunk: () => import(/* @vite-ignore */ new URL("../sagebrush-e2e.js", import.meta.url).href) }) }; }
  return keysFor.keys;
}
/** Seal what opens a host's copy, as the host gave it, under the account's keys (nothing without them). Which volume is
 *  this host's is for the site to say, and the host: both, or nothing is sealed. Without a sign-in confirmed lately it
 *  waits for one: tried again as the page is loaded, as the account's keys come, and as the host is connected anew. */
async function sealFor(host: string, a: Pick<CopyAccess, "volume" | "password">, waits?: HostLink): Promise<void> {
  const k = theKeys(), was = sealed.get(host);
  if (!k || copyHidden()) return;
  // (a copy can get another password under the same name: what was sealed for the one before says nothing of this one)
  const done = was?.volume === a.volume && was.password === a.password ? was.how : null;
  if (done === "sealed" && waits) return begin(waits, a.volume);
  if (done === "sealed" || done === "other") return;
  if ((await askSite())?.hosts.find((h) => h.host === host)?.volume !== a.volume || theKeys() !== k || copyHidden()) return;
  const how = await k.seal(host, a.volume, a.password);
  if (theKeys() !== k) return;
  sealed.set(host, { volume: a.volume, password: a.password, how }); tell();
  if (how === "sealed" && waits) await begin(waits, a.volume);
}
/** The computer waits with a new copy until the recovery code opens it (drive.on's `seal`): told once the password that it has now is sealed for
 *  the account's keys, and then it saves.  The site forgets a grant that nobody used for 15 minutes: unless this page turned the saving on just now,
 *  the computer gets a new one with it, and without one it's told nothing.  One tab at a time, each looking again whether it still waits: a
 *  new grant ends the unused one before it. */
async function begin(L: HostLink, volume: string): Promise<void> {
  const id = L.record.id, waits = (s?: Status) => !!L.client && s?.why === "seal" && s.volume === volume;
  if (!waits(states.get(id)?.status)) return;
  await oneTab(`sagebrush-drive-begin ${id}`, async () => {
    if (!waits(await call<Status>(L, "drive.status"))) return;
    const on = turnedOn.get(id), fresh = on?.volume === volume && Date.now() - on.at < FRESH_MS;
    const g = fresh ? null : await post("hosts", id) as { volume: string; grant: string };
    if (g && g.volume !== volume) throw new Error("This copy isn't the one in Cloud any more.");
    await heard(L, await call<Status>(L, "drive.sealed", { volume, ...(g ? { grant: g.grant } : {}) }));
  });
}
/** what this page turned on itself, and when */
const turnedOn = new Map<string, { volume: string; at: number }>(), FRESH_MS = 10 * 60_000;
export const oneTab = <T>(name: string, run: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request(name, run) as Promise<T> : run());
/** What this browser has of the host's copy, sealed if it isn't yet; while the host waits for that, with what it gives now. */
async function sealNow(host: string): Promise<void> {
  const st = states.get(host);
  if (st?.L.client && st.status.why === "seal") return heard(st.L, st.status);
  const a = await access.get(host);
  if (a) await sealFor(host, a);
}
/** This site is one of ours: a folder is saved there only once the recovery code opens it. */
const OURS = docSyncOrigin(location.origin);
/** The places of the copies in Files, looked at anew (set by host-files.ts). */
export const placesAnew = { run: async (): Promise<void> => {} };
/** The page's way to the account's browsers and its recovery code, where it has one now (my-files.ts, set by files.ts). */
export const keysWay: { open: () => (() => void) | null } = { open: () => null };
/** …for each paired host whose copy this browser opens. */
async function sealAll() { await askKit(); for (const r of hostRecords()) await sealNow(r.id).catch((e) => console.warn("saved in Cloud: keys", e)); }
if (typeof window !== "undefined") onAccount.add(() => void sealAll().catch((e) => console.warn("saved in Cloud: keys", e)));
/** Every copy the site has of this account's hosts that no host gave this browser, opened with the account's keys. The hosts of those that aren't paired here, with a copy to show; null: the site didn't say. */
export async function savedElsewhere(): Promise<HostRecord[] | null> {
  const k = theKeys(), there = k ? await askSite() : null;
  // (signed out meanwhile, or another account in: nothing of this one's is kept or shown)
  const over = () => theKeys() !== k || copyHidden();
  if (there === undefined || there?.short === "now") return null;
  if (over()) return [];
  const paired = new Set(hostRecords().map((r) => r.id)), out: HostRecord[] = [];
  for (const h of [...byKeys.keys()]) if (!there?.hosts.some((x) => x.host === h)) { byKeys.delete(h); names.delete(h); }
  waiting.clear(); bare.clear();
  for (const { host, volume, opens: can } of there?.hosts ?? []) {
    // (nothing of it is for this browser)
    if (!volume) { byKeys.delete(host); continue; }
    const own = await access.get(host);
    if (own?.volume === volume) { byKeys.delete(host); if (paired.has(host)) continue; }
    let password: string | null = null;
    try {
      password = await k!.open(host, volume); looked.delete(host);
    } catch (e) {
      if ((e as { why?: string })?.why === "older_epoch_unseen") { const l = looked.get(host); if (l?.volume === volume) password = l.password; else waiting.add(host); }
      if (password === null) console.warn("saved in Cloud: keys", e);
    }
    if (over()) return [];
    if (password === null) {
      byKeys.delete(host);
      // (its place is there, to say so)
      if ((waiting.has(host) || can === false) && !paired.has(host)) out.push({ id: host, name: names.get(host) ?? ((await access.marked(host))?.name || "A computer"), key: "", paired: 0 });
      continue;
    }
    const mark = await access.marked(host);
    if (over()) return [];
    // (the time last seen is of any copy of this host's: one it made later is later. The number is this copy's own)
    const of = (k: (Seen & { volume: string }) | null | undefined) => (k?.volume === volume ? k : k && { at: k.at, generation: 0 });
    byKeys.set(host, latest({ volume, password, folder: "", home: "", generation: 0 }, of(byKeys.get(host)), of(mark), of(own)));
    const copy = copyOf(host), unsaid = { by: null as unknown }, found = await copy.look().catch((e) => { unsaid.by = e; return null; }), about = copy.about(), older = copy.older();
    copy.forget();
    if (over()) return [];
    if (about) { names.set(host, about.name); if (!looked.has(host)) await access.mark(host, { volume, generation: about.generation, at: about.at, name: about.name }).catch(() => {}); folders.set(host, { folder: about.folder, home: about.home }); }
    else { if (older === "unsaid") bare.add(host); if (mark?.name && !names.has(host)) names.set(host, mark.name); }
    // (one that's older than was seen here, or doesn't say whose it is, is a place too, that opens nothing: it isn't kept quiet; and one that can't be read now stays a place)
    if (!paired.has(host) && (found || older || (unsaid.by && !(unsaid.by instanceof NotDevice)))) out.push({ id: host, name: names.get(host) || "A computer", key: "", paired: 0 });
  }
  tell();
  return out;
}
/** Whether the account's recovery code is saved, as far as this browser can tell. */
export const codeReady = async (): Promise<Ready> => (await theKeys()?.ready()) ?? "failed";
/** The account's saved folders that this browser may open, by their hosts' names, paired here or not: `bytes`, what a copy takes with its
 *  older versions, where the site says it. Null: it isn't known now (the site didn't say, or this browser hasn't the account's keys). */
export async function savedCopies(): Promise<{ host: string; volume: string; name: string; bytes?: number }[] | null> {
  const k = theKeys();
  if (!k || (await savedElsewhere()) === null || theKeys() !== k || copyHidden() || has?.short) return null;
  const paired = new Map(hostRecords().map((r) => [r.id, r.name]));
  return (has?.hosts ?? []).flatMap(({ host, volume, bytes }) => (volume ? [{ host, volume, name: paired.get(host) || names.get(host) || "A computer", ...(typeof bytes === "number" ? { bytes } : {}) }] : []));
}
/** What a copy is put back with: where it goes is its own word, where it was opened without the host. */
async function opened(host: string): Promise<CopyAccess | null> {
  const a = await opens.get(host), f = folders.get(host);
  return a && !a.folder ? (f ? { ...a, ...f } : bare.has(host) ? a : null) : a;
}
/** Signed out, or the hosts forgotten: nothing opened with the account's keys stays. */
export function dropByKeys() { for (const h of byKeys.keys()) folders.delete(h); byKeys.clear(); names.clear(); waiting.clear(); looked.clear(); bare.clear(); sealed.clear(); keysFor = null; site = null; }
/** The copies the site has, in a word: whether they're others than before. */
export const sitesHosts = (): string => (has?.hosts ?? []).map((h) => h.host + (h.volume ?? "")).sort().join();
/** Which copy of a host's the account's keys open here now; "": none. */
export const keyedCopy = (host: string): string => byKeys.get(host)?.volume ?? "";
/** The host of a copy that's open here without it, as its record; null: none. */
export const savedHost = (host: string): HostRecord | null => (byKeys.has(host) && !hostRecords().some((r) => r.id === host) ? { id: host, name: names.get(host) || "A computer", key: "", paired: 0 } : null);
/** the site's routes for the copies, as this browser: all but "off", which needs only the sign-in */
export const asked = driveAsk(pageDevice);
/** the code that opens a copy */
export const cloudChunk = () => import(/* @vite-ignore */ new URL("../sagebrush-cloud.js", import.meta.url).href);
/** the folder of each host's copy that this browser opens, and its home folder */
const folders = new Map<string, { folder: string; home: string }>();
const states = new Map<string, { status: Status; home: string; L: HostLink }>();
export { button, el };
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
  const c = hostCopy(host, opens, cloudChunk, asked);
  // (let go of while it was on its way: what it gave is nobody's)
  let turn = 0;
  const ours = <A extends unknown[], T>(f: (...a: A) => Promise<T>) => owners(async (...a: A): Promise<T> => { const t = turn; openCopies.add(forget); const r = await f(...a); if (t !== turn) throw new Error("The saved copy isn't open here any more."); return r; });
  const forget = () => { turn++; openCopies.delete(forget); c.forget(); };
  return { ...c, forget, look: ours(c.look), list: ours(c.list), read: ours(c.read), version: ours(c.version), earlier: ours(c.earlier), readPast: ours(c.readPast),
    about: () => (copyHidden() ? null : c.about()), older: () => (copyHidden() ? false : c.older() || (waiting.has(host) ? "waits" : false)), asks: () => (copyHidden() ? null : c.asks()) };
}
/** Only these hosts' copies can still be opened here. */
export const keepCopies = (hosts: Set<string>) => access.keepOnly(hosts);

// ---- the site's part
/** `room`: the whole account's, and `bytes`: what a host's copy takes of it, where the site says so. */
type Site = { limit: number; /** how many days pass between "Delete the copy" and the deleting; none: it's deleted at once */ days?: number; hosts: { host: string; volume?: string; on: boolean; bytes?: number; /** whether the site has what opens it for the account's keys as they are now; none: it can't say */ opens?: boolean; /** "removed": its saving ended as a browser was removed from the account */ ended?: string; /** the person asked for it to be deleted, and the day it goes (seconds); `stands`: only after another press */ asked?: number; goes?: number; stands?: true; /** the person kept it, after they had asked for that (seconds; said for some weeks) */ kept?: number; /** false: files may be missing from it (`doubt`), or the site couldn't look just now (none) */ whole?: boolean; doubt?: number }[]; room?: Room;
  /** older copies, each apart from the one that is saved to now: `aside` names it beside its host, in every question about it */
  aside?: { host: string; folder?: string; aside: number; volume?: string; goes?: number; stands?: true; kept?: number }[];
  /** the list doesn't say which copies they are: this browser isn't one of the account's devices ("device"), or that couldn't be shown now */
  short?: "device" | "now" };
let site: Promise<Site | null | undefined> | null = null, has: Site | null = null;
/** What the site has of this account's hosts; null: it says it has no place for them, or not for this account;
 *  undefined: it didn't say, so what was known of it stays, and nothing may be concluded. A `short` list still says whether there's a
 *  copy, and whether it's on: "Turn off" is there in every browser that is signed in. */
function askSite(again = false): Promise<Site | null | undefined> {
  if (again) site = null;
  if (site) return site;
  // (an earlier question's answer may come after this one's: it changes nothing then)
  let why: unknown;
  const mine: Promise<Site | null | undefined> = (site = asked(DRIVE_API + "hosts", {}, { enough: saysWhich, without: (e) => { why = e; } }).then(async (r) => {
    if ([401, 403, 404].includes(r.status)) return null;
    ahead = Date.parse(r.headers.get("date") ?? "") - Date.now() || 0;
    const s = r.ok ? ((await r.json()) as Site) : undefined;
    return Array.isArray(s?.hosts) ? (why === undefined ? { ...s, room: roomOf(s.room) } : { ...s, room: roomOf(s.room), short: why instanceof NotDevice ? "device" as const : "now" as const }) : undefined;
  }).catch(() => undefined).then((s) => {
    if (site !== mine) return s;
    // (a short list is good for this once, and the site is asked again the next time.  Which copies they are stays as it was known, where it can't be said only for now)
    if (s?.short) site = null;
    if (s?.short === "now") { const had = has; has = { ...s, hosts: s.hosts.map((h) => ({ ...h, volume: had?.hosts.find((x) => x.host === h.host)?.volume })) }; }
    else if (s === undefined) site = null; else has = s;
    tell(); return s;
  }));
  return mine;
}
// (another account's hosts may be here next: what the site has of them is asked anew)
if (typeof window !== "undefined") window.addEventListener(HOSTS_FORGOTTEN, () => { for (const f of [...openCopies]) f(); site = has = null; folders.clear(); states.clear(); keptFor.clear(); turnedOn.clear(); dropByKeys(); });
/** how far the site's clock is ahead of this browser's */
let ahead = 0;
const SILENT = "The site didn't answer. Try again.";
/** How many days the site waits before it deletes a copy, by its own word alone; 0: none that it says. */
const waitDays = (): number => (Number.isSafeInteger(has?.days) && has!.days! > 0 ? has!.days! : 0);
/** "Delete the copy": the site ends the saving, and removes the copy on the day it names, unless the person keeps it till then. `done`: it's gone, or
 *  going, already. `waits`: after how many days it goes, as the person was told. */
async function pressDelete(host: string, waits: number, aside?: number): Promise<{ done?: boolean; asked?: number; goes?: number }> {
  const k = theKeys(), known = (s: Site | null | undefined) => (aside === undefined ? s?.hosts.find((h) => h.host === host) : s?.aside?.find((h) => h.host === host && h.aside === aside))?.volume;
  // (the site may be another one than when that was said: put back to before, or a page left open)
  if (waits) { if (!(await askSite(true))) throw new Error(SILENT); if (waitDays() < waits) throw new Error("Nothing was deleted: the site would delete the copy sooner now than was said. Close this and look again."); }
  // (what's signed names the copy: where the site's list had none for this browser, it's asked once more)
  const volume = known(has) ?? (k ? known(await askSite(true)) : undefined);
  if (k && !volume) throw new Error(SILENT);
  const signed = k && volume ? await k.press(volume, Math.floor((Date.now() + ahead) / 1000)) : null;
  return await post("hosts/delete", host, { ...signed, ...(aside === undefined ? {} : { aside }) });
}
const dayOf = (s: number) => new Date(s * 1000).toLocaleDateString(undefined, { dateStyle: "long" });
/** What's said of a copy that is to go; null: it isn't. */
const goingWords = (h: Site["hosts"][number] | undefined): string | null => (h?.goes === undefined ? null
  : h.stands ? `You asked to delete this copy${h.asked ? ` on ${dayOf(h.asked)}` : ""}. It stays until you say so again.`
  : `This copy will be deleted on ${dayOf(h.goes)}. Until then you can open and restore it, or keep it.`);
/** What is said of a copy that may lack files: never that it's saved. null: nothing stands against it. */
const doubtWords = (h: Site["hosts"][number] | undefined): { line: string; text: string } | null => (h?.whole !== false ? null
  : h.doubt === undefined ? { line: "can't tell now whether its copy in Cloud is whole", text: "It couldn't be checked just now whether this copy is whole. Look here again later, and don't rely on it alone until then." }
  : { line: "its copy in Cloud may not be whole", text: "This copy may not be whole: some of its files may be missing. Don't rely on it alone, and don't delete the folder it's from." });
export const driveDoubt = (host: string): boolean => !!doubtWords(has?.hosts.find((h) => h.host === host));
/** The host's access ends at the site, whatever this browser knows of its copies; none there: it has none. */
export const offAtSite = (host: string): Promise<void> => post("hosts/off", host).then(() => {}, (e) => { const s = (e as { status?: number }).status; if (e instanceof TypeError || (s !== undefined && s >= 500)) throw new Error(SILENT); if (s !== 404) throw e; });
export async function post(what: string, host: string, more: { folder?: string; grant?: string; at?: number; signer?: string; sig?: string; aside?: number; beside?: true } = {}): Promise<any> {
  onlyOwner();
  const r = await (what === "hosts/off" ? fetch : asked)(DRIVE_API + what, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ host, ...more }) });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(v?.error === "fresh_auth_required" ? "Sign in again first." : r.status === 401 ? "Sign in first." : (v?.code === "new" && tooNewWords(v, "delete a saved copy")) || (v?.code === "beside" && typeof v.until === "number" && `An older copy is still there until ${dayOf(v.until)}. A new one can begin after that.`) || String(v?.error ?? `The site answered ${r.status}.`)), { status: r.status, fresh: v?.error === "fresh_auth_required" });
  return v;
}

// ---- the hosts' part
/** A call's result. An error with `unsure`: no answer came, so it may have been done, or may still be. */
export async function call<T>(L: HostLink, method: string, params: unknown = {}, ms?: number): Promise<T> {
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
  kitSoon();
  const id = L.record.id, home = await homeOf(L), only = states.get(id)?.status.why === "reading";
  states.set(id, { status, home, L });
  // (the plan has ended, or there's one again: the site has the rest of it. A computer that can't reach the site doesn't know: asked again, too)
  if (only !== (status.why === "reading") || (status.state === "offline" && has?.room?.reading_only)) void askSite(true);
  tell();
  const copy = JSON.stringify([status.volume, status.folder]), waits = status.why === "seal";
  if (!status.volume || status.site !== location.origin || (keptFor.get(id) === copy && !waits)) return;
  keptFor.set(id, copy);
  // (not got, or not kept: with the next word of the host's)
  try {
    const a = await call<{ volume: string; password: string; folder: string; generation: number; at?: number; snapshot?: string }>(L, "drive.access"), had = await access.get(id);
    await access.put(id, { volume: a.volume, password: a.password, folder: a.folder, home, generation: a.generation, ...(a.at === undefined ? {} : { at: a.at, ...(a.snapshot ? { snapshot: { id: a.snapshot, at: a.at } } : {}) }) });
    // (this browser may have seen a later one than the last save that ended: by its time, where the host tells one)
    if (had && (a.at === undefined || had.at !== undefined)) await access.saw(id, had);
    folders.set(id, { folder: a.folder, home });
    if (waits) await sealFor(id, a, L);
    else void sealFor(id, a).catch((e) => console.warn("saved in Cloud: keys", e));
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
  gone: "the folder isn't there", empty: "the folder is empty now", many: "too many files", "other-host": "another computer saves there", password: "its key doesn't open the copy",
  restore: "the rest of its copy isn't back in the folder yet", broken: "the copy can't be read", costly: "its key file asks for more memory or work than that computer's program gives it", ended: "it was turned off on this site", reading: "your account has no plan now", key: "this site doesn't take that computer's signature", full: "Cloud is full", room: "that computer's disk is full", error: "it didn't work; trying again",
};
const WHY_BACK: Record<string, string> = {
  gone: "that folder can't be used", many: "too many files", password: "its key doesn't open the copy", broken: "the copy can't be read", costly: "its key file asks for more memory or work than that computer's program gives it", room: "there isn't enough room on the disk: up to 1 GB of it stays free",
  older: "Cloud has an older copy than the last one that was saved, or another one", moved: "that copy isn't the one in Cloud any more",
  ended: "Cloud gives no more access to it", offline: "Cloud can't be reached", error: "it didn't work",
};
/** The most a host's list of what's left out may have (host/src/drive/walk.ts). */
const SKIP_MAX = 100;
const percent = (p?: Status["progress"]) => (p?.ofBytes ? ` ${Math.min(99, Math.floor((100 * p.bytes) / p.ofBytes))}%` : "");
/** …in which folders, when these are why. */
const inThese = (full?: { path: string; files: number }[]) => (full?.length ? ` right in ${full.slice(0, 3).map((f) => (f.path || "the folder itself") + (f.files ? ` (${f.files.toLocaleString("en")})` : "")).join(", ")}${full.length > 3 ? ` and ${full.length - 3} more` : ""}` : "");
/** Whether nothing new is saved for want of a plan. (An older host knows only that the site gives it no access now) */
const reading = (s: Status) => s.on && ((s.state === "stopped" && s.why === "reading") || (s.state === "offline" && s.site === location.origin && !!has?.room?.reading_only));
/** A host's saving in a few words. */
function words(s: Status): string {
  // (`mixed`: some files in the copy are new and others still from before, so it isn't said to be saved)
  if (s.state === "paused") return `saving in Cloud paused${s.mixed ? ", not finished" : ""}`;
  const not = s.mixed ? "not finished in Cloud" : "not saved in Cloud";
  if (s.state === "stopped" && s.why === "seal") return WAITS;
  if (reading(s)) return s.saved && !s.mixed ? `saved in Cloud ${agoWords(s.saved.time)}, nothing new since: ${WHY.reading}` : `${not}: ${WHY.reading}`;
  if (s.state === "stopped") return `${not}: ${s.why === "full" && s.whose === "computer" ? "it has reached the most you set for its computer" : s.why === "key" && s.address ? `this site's own address is ${s.address}: open Sagebrush there and turn saving on` : WHY[s.why ?? "error"] ?? WHY.error}${s.why === "many" ? inThese(s.full) : ""}`;
  if (s.state === "saving" && s.progress?.large && !s.mixed) return largeLine(s.progress.large);
  if (!s.saved || s.mixed) return s.state === "offline" ? `${not} yet: trying again` : s.state === "changed" && s.mixed ? `${not} yet` : `saving in Cloud…${percent(s.progress)}`;
  if (s.state === "saving" && (s.progress?.ofBytes ?? 0) > 20_000_000) return `saving in Cloud…${percent(s.progress)}`;
  return `saved in Cloud ${agoWords(s.saved.time)}${goneLine(s.away)}${s.saved.left?.big ? ` (without ${many(s.saved.left.big, "file")} over 64 MB)` : ""}`;
}
/** …as a sentence in its dialog: how far a save is, in full. */
function dialogWords(s: Status): string {
  const p = s.progress, w = words(s);
  return p?.ofBytes && w.startsWith("saving in Cloud…") ? `saving in Cloud: ${sizeText(p.bytes)} of ${sizeText(p.ofBytes)}.` : /…$/.test(w) ? w : w + ".";
}
/** what's sealed isn't there yet, and may be */
const NOT_YET = new Set<Sealed>(["sign_in", "failed"]);
const STILL: Record<Shut, string> = { no_code: "You have no recovery code yet.", unsaved: "Your recovery code isn't saved yet.", sign_in: "Sign in again, so that your recovery code opens this copy.", failed: "That didn't work. Try again in a minute.", other: "Your recovery code doesn't open this copy.", elsewhere: "Your recovery code can't open this copy yet." };
/** The host's line in Files, while it's connected and its folder is saved; null: nothing to say (also of a folder that is
 *  saved, where the site has no place for it). */
export function driveLine(host: string): string | null {
  if (!has) return null;
  const s = states.get(host)?.status, copy = has.hosts.find((h) => h.host === host);
  if (copy?.goes !== undefined && !copy.stands && !s?.on) return `its copy in Cloud will be deleted on ${dayOf(copy.goes)}`;
  if (s?.restore?.state === "running") return `restoring…${percent(s.restore.progress)}`;
  const doubt = doubtWords(copy);
  if (doubt) return doubt.line;
  if (!s?.on) return null;
  const no = s.why === "seal" ? null : shut(host), said = words(s);
  // (first, as a long line is cut off at its end; when it was saved stands in the dialog)
  return !no ? said : s.state === "saved" || said.startsWith("saved in Cloud") ? `saved, ${SHUT[no]}${goneLine(s.away).replace(/^, but /, "; ")}` : `${said} · ${SHUT[no].slice(4)}`;
}
/** Of a host's copy that nothing in this browser opens, and that the site says the account's keys don't open either: why it isn't shown; else null. */
export const onlyPaired = (host: string): string | null => (has?.hosts.some((h) => h.host === host && h.volume && h.opens === false) && !folders.has(host) && !byKeys.has(host) ? "only a browser or computer paired with it can open its copy in Cloud; the recovery kit can't yet" : null);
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
const many = (n: number, one: string, more = one + "s") => `${n.toLocaleString("en")} ${n === 1 ? one : more}`;
function leftWords(l: Left): string {
  const git = Math.min(l.git ?? 0, l.folders), x = [git ? many(git, ".git folder") : "", l.folders > git ? many(l.folders - git, "folder") + " a program makes again or you left out" : "", l.full ? `${many(l.fullFiles ?? 0, "file")} in ${many(l.full, "folder")} with too many` : "", l.other ? many(l.other, "link") : "", l.empty ? many(l.empty, "empty folder") + ", for which a copy has no room" : "", l.unreadable ? `${l.unreadable} that can't be read` : ""].filter(Boolean);
  return x.length ? `Left out: ${x.join(", ")}.` : "";
}
/** Files over 64 MB that aren't in the copy, by name and size: what fills a disk */
function bigNode(l: Left | undefined, half?: Half[]): HTMLElement[] {
  if (!l?.big) return [];
  const { text, lines } = bigWords(l, half);
  return [el("details", { className: "sb-drive-big" }, el("summary", { textContent: text }), ...lines.map((textContent) => el("div", { textContent })))];
}
/** everything else that isn't in the copy, by reason and by name */
const OUT: Record<string, [string, string]> = {
  git: [".git folder", ".git folders"], made: ["folder a program makes again", "folders a program makes again"], rule: ["file or folder you left out", "files and folders you left out"], setting: ["setting of the home folder", "settings of the home folder"],
  own: ["folder of Sagebrush's own", "folders of Sagebrush's own"], junk: ["file such as .DS_Store", "files such as .DS_Store"], other: ["link", "links"], unreadable: ["that can't be read", "that can't be read"], full: ["folder with too many files", "folders with too many files"],
};
function outNode(out: NonNullable<Left["out"]>): HTMLElement {
  const words = (o: { why: string; n: number }) => many(o.n, ...(OUT[o.why] ?? ["other", "others"]) as [string, string]);
  return el("details", { className: "muted small sb-drive-left" }, el("summary", { textContent: `Not in the copy: ${out.map(words).join(", ")}.` }),
    ...out.map((o) => el("div", {}, el("b", { textContent: words(o) }), ...o.paths.map((p) => el("div", { textContent: p })), ...(o.n > o.paths.length ? [el("div", { textContent: `and ${(o.n - o.paths.length).toLocaleString("en")} more` })] : []))));
}
const leftNode = (l: Left | undefined, half?: Half[]): HTMLElement => el("div", {}, ...bigNode(l, half), l?.out?.length ? outNode(l.out) : otherNode(l));
function otherNode(l: Left | undefined): HTMLElement {
  const text = l ? leftWords(l) : "", names = l?.names.filter((n) => n.why !== "big") ?? [];
  if (!names.length) return el("p", { className: "muted small sb-drive-left", textContent: text });
  return el("details", { className: "muted small sb-drive-left" }, el("summary", { textContent: text }), ...names.map((n) => el("div", { textContent: n.path })));
}
/** how long sending takes. (The lists of a copy are some 400 bytes a file: with small files, most of it) */
const took = (files: number, bytes: number, rate = 1_000_000) => { const m = (bytes + 400 * files) / rate / 60; return m < 1 ? "under a minute" : m < 90 ? `about ${Math.round(m)} min` : m < 2880 ? `about ${Math.round(m / 60)} h` : `about ${Math.round(m / 1440)} days`; };

const whenLong = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });

/** A path on a host as its person writes it, and back. */
const short = (p: string, home: string) => (p === home ? "~" : home !== "/" && p.startsWith(home + "/") ? "~" + p.slice(home.length) : p);
const long = (p: string, home: string) => (p === "~" ? home : p.startsWith("~/") ? (home === "/" ? "" : home) + p.slice(1) : p);
function backWords(r: NonNullable<Status["restore"]>, home: string): string {
  const to = short(r.folder, home), d = r.done;
  if (r.state === "running") return `Restoring to ${to}…${percent(r.progress)}`;
  if (r.state === "stopped" && r.why === "older") return `Nothing was restored to ${to}: ${WHY_BACK.older}.${r.asks?.time === undefined ? "" : ` It's from ${whenLong(r.asks.time)}.`}`;
  if (r.state === "stopped") return `Restoring to ${to} stopped: ${WHY_BACK[r.why ?? "error"] ?? WHY_BACK.error}. Restore it again to go on from there. An older copy needs another new folder.`;
  return `Restored to ${to}: ${many(d?.files ?? 0, "file")}.${d?.beside ? ` ${many(d.beside, "file")} beside one that's empty here, the first: ${d.besideAs}.` : ""}${d?.had ? ` ${many(d.had, "file")} had been there already.` : ""}${d?.kept ? ` ${many(d.kept, "file")} not restored, the first: ${d.names[0]}.${d.missing ? ` ${d.missing.toLocaleString("en")} of them can't be written there.` : ""}${d.kept > (d.missing ?? 0) ? " What was there is as it was." : ""}` : ""}${d?.settings ? ` ${many(d.settings, "file")} left out, the first: ${d.setting}. A home folder's settings aren't restored.` : ""}${d?.unfinished ? " The last save of this copy wasn't finished: files may be missing." : ""}${d?.bare ? ` This copy may have been saved without its empty folders.${d.mended ? ` Those a repository needs were made again, in ${many(d.mended, "repository", "repositories")}.` : ""}` : d?.mended ? ` Empty folders that a repository needs were made again, in ${many(d.mended, "repository", "repositories")}.` : ""}${d?.partial ? ` ${many(d.partial, "repository", "repositories")} not complete in the copy, left as saved, the first: ${d.part}.` : ""}`;
}

/** The saving of a host's folder: turned on for one (`path`, in its Files), or seen to. `older`: its copy put back though it isn't the newest known,
 *  that one alone, on the host `on` first. */
export function openDriveDialog(record: HostRecord, path?: string, older?: { snapshot: string; time?: number; on: string }) {
  if (copyHidden()) return;
  const L = linkOf(record), id = record.id;
  const over = new AbortController();
  const d = el("dialog", { className: "arts-dlg sb-drive-dlg" });
  const body = el("div"), msg = el("p", { className: "sb-hosts-msg", role: "status" });
  const close = button("Close", () => d.close()), row = el("div", { className: "row" });
  d.append(body, msg, row);
  document.body.append(d);
  let back = !!older;
  let choosing = path !== undefined && !driveOn(id) && !goingWords(has?.hosts.find((h) => h.host === id)), closed = false;
  const say = (t: string) => { msg.textContent = t; };
  const fail = (e: unknown) => say(String((e as Error)?.message ?? e).slice(0, 300));
  /** What stands in the way of the first save here; null: nothing.  Asked as a folder is chosen, and once more as "Save in Cloud" is pressed. */
  const inTheWay = async (): Promise<Says | null> => {
    if (!OURS) return null;
    // (an older host, which has no such verb or doesn't say that it can wait, would save at once)
    const s = await call<Status>(L, "drive.status").catch((e) => { if ((e as { code?: number }).code === -32601) return null; throw e; });
    if (!s?.seals) return { text: tooOld(record.name), act: { label: "Try again", does: "again" } };
    const k = theKeys();
    return readySays(k ? await k.ready() : "failed");
  };
  /** the page's own way to the browsers and the recovery code; false: it has none now, and it's said where one begins */
  const toKeys = () => { const go = keysWay.open(); say(""); if (go) go(); else say("Open My files on this page first: that's where you get your recovery code."); return !!go; };
  /** `run`, its button off till it's over */
  const doing = (run: () => Promise<unknown>) => async (b: HTMLButtonElement) => { b.disabled = true; say(""); try { onlyOwner(); await run(); } catch (e) { fail(e); } finally { b.disabled = false; } };
  const set = async (method: string, params: unknown = {}) => { await heard(L, await call<Status>(L, method, params)); };

  /** the site ended this host's access when a browser was removed, and it hasn't been turned on again since */
  const endedHere = (s: Status | undefined) => has?.hosts.find((h) => h.host === id)?.ended === "removed" && !(s?.on && s.state !== "stopped");
  /** the next copy begins beside the one that is being deleted */
  let beside = false;
  function choose() {
    const st = states.get(id), home = st?.home ?? "/";
    // (a folder of the home folder's, "/" that itself; "//srv/data": one elsewhere)
    const abs = (p: string) => (p === "/" ? home : p.startsWith("//") ? p.slice(1) : (home === "/" ? "" : home) + p), shown = (p: string) => (p === "/" ? "The home folder" : p.startsWith("//") ? p.slice(1) : "~" + p);
    const listed = (f: string) => (f === home ? "/" : home === "/" ? f : f.startsWith(home + "/") ? f.slice(home.length) : "/" + f);
    const pick = el("select", { ariaLabel: "Folder" }), git = el("input", { type: "checkbox" }), size = el("p", { className: "sb-drive-size", role: "status", textContent: "Counting…" });
    const add = (p: string) => { if (![...pick.options].some((o) => o.value === p)) pick.append(el("option", { value: p, textContent: shown(p) })); };
    if (path && path !== "/") add(path);
    add("/");
    // (the folder that's saved has too many files by now, or its saving was ended with a removed browser: the same one again,
    //  and what to leave out of it)
    const now = st?.status, at = (now?.why === "many" || endedHere(now)) && now?.folder && path === undefined ? listed(now.folder) : null;
    if (at !== null) { add(at); pick.value = at; git.checked = !!now!.git; }
    type What = { folder: string; git: boolean; skip: string[] };
    let left = leftNode(undefined), asked = 0, reached = false, skip: string[] = at === null ? [] : now!.skip ?? [];
    /** more files than can be saved: which folders to leave out */
    const fewer = el("div", { className: "sb-drive-fewer" });
    /** what was counted, and may be saved: that, and nothing chosen since */
    let counted: What | null = null;
    /** whether nothing stands in the way of saving; until that is known, something does */
    let free = false;
    /** on a site of somebody's own: whether the account has a recovery code */
    let own: Ready | null = null;
    const before = el("div", { className: "sb-drive-before" });
    const stands = (s: Says | null) => {
      free = !s; save.disabled = !free || !counted;
      if (!s) return before.replaceChildren(el("p", { textContent: beforeSaving(!OURS, record.name, own) }));
      before.replaceChildren(saysNode(s, (does) => {
        if (does === "again") return look();
        // (what they do there is asked about when they say so)
        if (toKeys()) before.replaceChildren(saysNode({ text: s.text, act: { label: "Go on", does: "again" } }, look));
      }));
    };
    const look = async () => {
      free = false; save.disabled = true; say("");
      before.replaceChildren(el("p", { className: "muted", role: "status", textContent: OURS ? "Checking your recovery code…" : "" }));
      let s: Says | null;
      try { s = await inTheWay(); if (!OURS) own = (await theKeys()?.ready()) ?? null; } catch (e) { s = { text: String((e as Error)?.message ?? e).slice(0, 300), act: { label: "Try again", does: "again" } }; }
      if (!closed) stands(s);
    };
    const submit = async (what: What) => {
      const no = await inTheWay();
      if (no) return stands(no);
      const { folder, git, skip } = what, there = await askSite(true);
      // (this browser and the computer each know what opens ONE copy, the newest: the older one is opened by the account's keys alone then)
      const before = there?.hosts.find((h) => h.host === id);
      // (kept meanwhile, on another page say: what was chosen here was for a new, empty copy, and never goes into that one. No copy at all: this one is new)
      const keptOne = () => { beside = choosing = false; draw(true); throw new Error("Nothing was begun: the older copy isn't being deleted any more, so there's no new one beside it. What stands here is as it is now."); };
      if (beside && before && (before.goes === undefined || before.stands)) keptOne();
      if (beside && !before) beside = false;
      if (beside && !(before!.volume && await theKeys()?.open(id, before!.volume).catch(() => null))) throw new Error("Your account's keys don't open the older copy, so nobody could open it once a new one begins. Restore it first, or wait until it's deleted.");
      if (!there) throw new Error(there === null ? "This site has no place for it now." : SILENT);
      // (asked for all the same, the site might give a new grant in place of the one that goes on once there's a plan)
      if (there.room?.reading_only) throw new Error(readingWords(there.room, record.name, false, false));
      // (what was saved before goes on until the host uses the new grant: said, when it comes to nothing)
      const was = states.get(id), its = was?.status.on && was.status.folder ? short(was.status.folder, was.home) : null;
      const kept = (e: unknown, so = `Nothing was changed: ${its} is still being saved.`) => (its === null ? e : new Error(`${so} ${String((e as Error)?.message ?? e).replace(/[:,]( so)? nothing is saved$/, "").replace(/[^.]$/, "$&.")}`));
      const asked0 = Date.now(), g = await post("hosts", id, beside ? { beside: true } : {}).catch((e) => { throw kept(e); }) as { volume: string; grant: string; made?: boolean };
      if (beside && !g.made) { await offAtSite(id).catch(() => {}); await askSite(true); keptOne(); }
      let s: Status;
      // (longer than the host takes to ask the site for its first access)
      try { s = await call<Status>(L, "drive.on", { folder, site: location.origin, volume: g.volume, grant: g.grant, git, skip, ...(OURS ? { seal: true } : {}) }, 45_000); }
      catch (e) {
        if (!(e as { unsure?: boolean }).unsure) {
          // (the host said no: this grant isn't left on here, and a place made for it just now, with nothing in it, goes)
          // (a computer that used the grant before it said no: that place isn't deleted without the person, but the grant ends)
          const off = () => post("hosts/off", id, { grant: g.grant }).catch(() => null), r = g.made === true ? await post("hosts/delete", id, { grant: g.grant }).catch(off) : await off();
          void askSite(true);
          throw !r ? e : r.kept ? kept(e) : kept(e, "Saving is off now: turn it on again.");
        }
        // (no answer: it may be saving by now, so nothing is ended or deleted; the host is asked how it is)
        const now = await call<Status>(L, "drive.status").catch(() => null);
        if (!now?.on || now.volume !== g.volume || now.folder !== folder) throw new Error(`${record.name} didn't answer. Look here again in a minute.`);
        s = now;
      }
      turnedOn.set(id, { volume: g.volume, at: asked0 });
      // (the site first: it says that this copy is this host's, before what opens it is sealed)
      await askSite(true);
      await heard(L, s).catch((e) => console.warn("saved in Cloud:", e));
      choosing = beside = false; draw();
    };
    const save = button("Save in Cloud", async (b) => {
      const what = counted;
      if (!what) return;
      // (nothing else is chosen while it's asked for)
      pick.disabled = git.disabled = true;
      await doing(() => submit(what))(b);
      pick.disabled = git.disabled = false;
      b.disabled = !counted || !free;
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
        const most = Math.min(has?.limit ?? Infinity, has?.room?.computer_max ?? Infinity), over = r.bytes > most, only = !!has?.room?.reading_only, own = has?.hosts.find((h) => h.host === id), room = skip.length + (r.leave?.length || 1) <= SKIP_MAX, out = room ? r.leave ?? [] : [], none = !r.files && !!r.left.full && !out.length;
        const than = r.most !== undefined && r.files > r.most, why = than ? `At most ${r.most!.toLocaleString("en")} can be saved` : r.full?.length ? `Too many files${inThese(r.full)}` : "Too many files to save";
        size.textContent = none ? "Too many files right in this folder: choose another."
          : r.stopped === "files" ? `${r.most ? `${r.counted ? "" : "More than "}${many(r.files, "file")}, ${sizeText(r.bytes)}. ` : ""}${why}${out.length ? (r.counted ? ". The rest fits without:" : ". The largest:") : room ? ": choose a smaller folder." : `. ${SKIP_MAX} names and folders are left out already, and that's the most: choose a smaller folder.`}`
          : `${r.stopped ? "More than " : ""}${many(r.files, "file")}, ${sizeText(r.bytes)}. ${only ? readingWords(has!.room, record.name, false, false) : over ? `There's room for ${sizeText(most)}.` : `Sending it takes ${r.stopped ? "more than " : ""}${took(r.files, r.bytes)}, at 1 MB/s at most.${has?.room && !r.stopped ? ` ${tightWords(has.room, r.bytes, own ? own.bytes : 0)}`.trimEnd() : ""}`}`;
        const l = leftNode(r.left); left.replaceWith(l); left = l;
        if (out.length) fewer.replaceChildren(...out.map((x) => el("div", { textContent: `${x.rule.replace(/^\/|\/$/g, "")}: ${many(x.files, "file")}` })), el("div", { className: "row" }, button(out.length === 1 ? "Leave it out" : "Leave them out", () => { skip = [...skip, ...out.map((x) => x.rule)]; void measure(); })));
        counted = over || only || none || r.stopped === "files" ? null : what;
        save.disabled = !counted || !free;
      } catch (e) { if (n === asked && !closed) size.textContent = String((e as Error).message ?? e).slice(0, 200); }
    };
    // (the saved one chosen again: as it's saved)
    pick.onchange = () => { const its = at !== null && pick.value === at; skip = its ? now!.skip ?? [] : []; if (its) git.checked = !!now!.git; void measure(); };
    git.onchange = () => void measure();
    body.replaceChildren(el("h3", { textContent: beside ? "Begin a new copy in Cloud" : "Save a folder in Cloud" }), ...(beside ? [el("p", { className: "sb-drive-beside", textContent: `This begins a new, empty copy. The older one stays as it is until ${dayOf(has?.hosts.find((h) => h.host === id)?.goes ?? 0)}: until then you can restore or keep it.` })] : []), el("p", { textContent: `Its files then open here when ${record.name} is off too. They're encrypted there first.` }),
      el("p", {}, el("label", {}, "Folder ", pick)), el("p", {}, el("label", {}, git, " Include .git folders"), el("br"), el("small", { className: "muted", textContent: `Without them, commits you haven't pushed are only on ${record.name}.` })), el("p", { className: "muted small", textContent: "What you delete from the folder leaves the copy a day later. If it's much, you're asked first." }), size, fewer, left, before);
    row.replaceChildren(button("Cancel", () => { if (!beside) return d.close(); beside = choosing = false; draw(true); }), " ", save);
    void measure(); void look();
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
    const on = el("select", { ariaLabel: "Computer" }), to = el("input", { type: "text", ariaLabel: "Folder", spellcheck: false });
    for (const r of can) on.append(el("option", { value: r.id, textContent: r.name }));
    on.value = [older?.on, id].find((h) => can.some((r) => r.id === h)) ?? can[0]?.id ?? "";
    const homeOf = () => states.get(on.value)?.home ?? "/";
    // (on the same host beside the folder itself, or into it when its files are what's missing; on another where it was)
    const lacks = ["gone", "empty", "restore"].includes(states.get(id)?.status.why ?? "") || !!states.get(id)?.status.away?.kept || !!states.get(id)?.status.away?.asks;
    const suggest = () => { if (a) to.value = !a.folder ? `~/${record.name} restored` : on.value === id && lacks && !older ? short(a.folder, a.home) : a.folder === a.home ? `~/${record.name} restored` : short(a.folder, a.home) + (on.value === id || older ? " restored" : ""); };
    on.onchange = suggest; suggest();
    const go = button("Restore", doing(async () => {
      const host = can.find((r) => r.id === on.value)!, folder = long(to.value.trim(), homeOf()), T = linkOf(host);
      if (!folder.startsWith("/")) throw new Error("Type a folder, such as ~/restored.");
      if (!(await reaches(T))) throw new Error(unreached(host.name, "restore from there"));
      const g = await post("hosts/restore", id) as { volume: string; grant: string };
      if (g.volume !== a!.volume) throw new Error("This browser can't open that copy: it's from after this browser last connected to that computer.");
      await heard(T, await call<Status>(T, "drive.restore", { folder, site: location.origin, volume: g.volume, grant: g.grant, password: a!.password, generation: a!.generation, at: a!.at, ...(nameOf(a!) ? { snapshot: nameOf(a!) } : {}), ...(older ? { older: older.snapshot } : {}) }));
      if (host.id !== id) { d.close(); openDriveDialog(host); } else { back = false; older = undefined; draw(); }
    }), true);
    if (older) go.textContent = "Restore the older copy";
    const why = !a ? `This browser can't open the copy: it has to connect to ${record.name} once first.` : !can.length ? "No computer is connected to restore it to." : "";
    go.disabled = !!why;
    body.replaceChildren(el("h3", { textContent: `Restore ${older ? "an older" : "the"} copy of ${record.name}` }), ...(why ? [el("p", { textContent: why })] : [
      el("p", {}, el("label", {}, "To ", on)), el("p", {}, el("label", {}, "Folder ", to)), el("p", { textContent: older ? "Choose a new or an empty folder." : "Files already there are never replaced." })]));
    if (a && !why && !older && (driveLooked(id) || !a.folder)) body.firstElementChild!.after(el("p", { className: "sb-drive-older", textContent: driveLooked(id) ? `${CHANGED} Choose a new folder.` : "This copy doesn't say which folder it's from, nor when. It may be older than one that was saved before." }));
    if (older && !why) body.firstElementChild!.after(el("p", { className: "sb-drive-older", textContent: `Cloud has this copy${older.time === undefined ? "" : `, from ${whenLong(older.time)}`}, but a newer or another one was seen before. What was saved in that one may be missing here.` }));
    row.replaceChildren(button("Cancel", () => { back = false; older = undefined; draw(); }), " ", go);
  }
  /** the older copies that lie apart: what becomes of each, and what can be done about it */
  function asideNodes(): Node[] {
    return (has?.aside ?? []).filter((h) => h.host === id && !h.folder).flatMap((x) => {
      const text = x.goes === undefined ? `An older copy is kept${x.kept ? `, since ${dayOf(x.kept)}` : ""}. Nothing new is saved to it.` : x.stands ? "You asked to delete an older copy. It stays until you say so again." : `An older copy will be deleted on ${dayOf(x.goes)}. Until then you can restore it, or keep it.`;
      const at = { aside: x.aside }, again = async () => { await askSite(true); draw(true); };
      const del = button("Delete it", (b) => { const n = waitDays(); b.replaceWith(button("Delete the older copy", doing(async () => { await pressDelete(id, n, x.aside); await again(); }))); say(`Delete the older copy with all its versions? ${n ? `It's deleted after ${many(n, "day")}, and until then you can keep it.` : "It's deleted at once, for good."}`); });
      return [el("p", { className: "sb-drive-aside", textContent: text }), el("div", { className: "row" }, button("Restore the older copy…", (b) => backAside(x, b)), " ", ...(x.goes === undefined || x.stands ? [del] : []), ...(x.goes === undefined ? [] : [" ", button("Keep the older copy", doing(async () => { await post("hosts/keep", id, at); await again(); say("The older copy stays."); }))]))];
    });
  }
  /** One of them, put back into a new or an empty folder: what opens it is with the account's keys alone. */
  const backAside = (x: NonNullable<Site["aside"]>[number], b: HTMLButtonElement) => doing(async () => {
    const at = x.volume === undefined ? null : await theKeys()?.open(id, x.volume), password = at ?? null;
    if (!password) throw new Error("This browser can't open that copy. Try one that is approved for your account.");
    const r = await asked(`${DRIVE_API}object?host=${encodeURIComponent(id)}&aside=${x.aside}&key=HEAD`, { cache: "no-store" });
    if (!r.ok) throw new Error(`The copy can't be read now (${r.status}).`);
    const h = (await r.json()) as { snapshot: string; about?: string }, about = typeof h.about === "string" ? await openAbout(password, { host: id, snapshot: h.snapshot }, h.about) : null;
    const can = hostRecords().filter((c) => states.has(c.id) && linkOf(c).client), on = el("select", { ariaLabel: "Computer" }), to = el("input", { type: "text", ariaLabel: "Folder", spellcheck: false, value: about && about.folder !== about.home ? `${short(about.folder, about.home)} older copy` : `~/${record.name} older copy` });
    if (closed) return;
    for (const c of can) on.append(el("option", { value: c.id, textContent: c.name }));
    if (can.some((c) => c.id === id)) on.value = id;
    const go = button("Restore the older copy", doing(async () => {
      const host = can.find((c) => c.id === on.value)!, folder = long(to.value.trim(), states.get(on.value)?.home ?? "/"), T = linkOf(host);
      if (!folder.startsWith("/")) throw new Error("Type a folder, such as ~/restored.");
      if (!(await reaches(T))) throw new Error(unreached(host.name, "restore from there"));
      const g = await post("hosts/restore", id, { aside: x.aside }) as { volume: string; grant: string };
      if (g.volume !== x.volume) throw new Error("That copy isn't the one in Cloud any more. Close this and look again.");
      await heard(T, await call<Status>(T, "drive.restore", { folder, site: location.origin, volume: g.volume, grant: g.grant, password, generation: about?.generation ?? 0, ...(about ? { at: about.at } : {}), older: h.snapshot }));
      if (host.id !== id) { d.close(); openDriveDialog(host); } else draw(true);
    }), true);
    go.disabled = !can.length;
    body.replaceChildren(el("h3", { textContent: `Restore an older copy of ${record.name}` }), ...(about ? [el("p", { textContent: `It's ${short(about.folder, about.home)}, as it was on ${whenLong(about.at)}.` })] : []), ...(can.length ? [el("p", {}, el("label", {}, "To ", on)), el("p", {}, el("label", {}, "Folder ", to)), el("p", { textContent: "Choose a new or an empty folder." })] : [el("p", { textContent: "No computer is connected to restore it to." })]));
    row.replaceChildren(button("Cancel", () => draw(true)), " ", go);
  })(b);
  /** who else opens the copy, where the account has keys for it */
  function keysNode(there: Site["hosts"][number] | undefined): Node[] {
    const no = there ? shut(id) : null, k = there && sealed.get(id)?.how, note = (t: string, ...more: Node[]) => [el("p", { className: `${no ? "" : "muted small "}sb-drive-keys` }, t, ...more)];
    // (the page's way to the recovery code, and once it's there, on from here)
    const keys = (label: string) => button(label, (b) => { if (!toKeys()) return; b.replaceWith(button("Go on", doing(async () => { await askKit(); await sealNow(id); const still = shut(id); draw(true); if (still) throw new Error(STILL[still]); }))); });
    if (no === "no_code") return note(`You have no recovery code, so if you lose ${record.name} and your browsers, nobody can open this copy. `, keys("Make your recovery kit"));
    if (no === "unsaved") return note("You haven't saved your recovery code yet. Without it, only your browsers open this copy. ", keys("Save your recovery code"));
    if (no === "elsewhere") return note(`Your recovery code can't open this copy yet. To finish, open this page in a browser that's paired with ${record.name}, and approve it for your account.`);
    if (!k || k === "none") return [];
    if (k === "sealed") return note("Your other browsers and your recovery code open this copy too.");
    if (k === "other") return note("Your recovery code doesn't open this copy, only browsers paired with that computer do. To change that, delete the copy and save the folder again.");
    const again = async () => { await sealNow(id); if (NOT_YET.has(sealed.get(id)?.how!)) throw new Error(sealed.get(id)?.how === "sign_in" ? "You haven't signed in again yet." : "That didn't work. Try again in a minute."); };
    return note("Only browsers paired with that computer open this copy yet, not your recovery code. ", button(k === "sign_in" ? "Sign in again" : "Try again", doing(async () => {
      if (k === "sign_in") await signIn();
      if (!closed) await again();
    })));
  }
  const signIn = async () => { window.open(signInAgainUrl(), "_blank"); say("Sign in in the new tab. It goes on here by itself."); await signedInAgain(over.signal); say(""); };
  /** why this browser has no keys to seal with, while the host waits for them */
  let why: Says | null = null;
  /** The host waits: nothing is saved until the recovery code opens the copy. */
  function waitsNode(s: Status): Node {
    const was = sealed.get(id), how = was?.volume === s.volume ? was!.how : undefined;
    if (how !== "none") why = null;
    else if (!why) void (async () => { const k = theKeys(); why = readySays(k ? await k.ready() : "failed") ?? SETTING_UP; draw(); })();
    const says = how === undefined || how === "sealed" ? SETTING_UP : how === "none" ? why ?? SETTING_UP : sealSays(how, waitDays());
    if (how === "other") told = waitDays();
    return saysNode(says, (does, b) => {
      if (does === "delete") return remove(b);
      if (does === "keys") { if (toKeys()) { why = { text: says.text, act: { label: "Go on", does: "again" } }; draw(); } return; }
      return doing(async () => { if (does === "sign_in") await signIn(); why = null; if (!closed) { await sealNow(id); draw(); } })(b);
    });
  }
  /** the sign-in is too old for it: the next press signs in first */
  let signFirst = false;
  /** what was said before the press: after how many days it goes */
  let told = 0;
  const remove = doing(async () => {
    if (signFirst) { await signIn(); if (closed) return; signFirst = false; }
    // (the site first: where it says no, the saving goes on)
    let r: Awaited<ReturnType<typeof pressDelete>>;
    try { r = await pressDelete(id, told); } catch (e) { signFirst = !!(e as { fresh?: boolean }).fresh; if (signFirst) { draw(true); throw new Error("To delete the copy, sign in again."); } throw e; }
    if (L.client && states.get(id)?.status.on) await set("drive.off").catch((e) => console.warn("saved in Cloud:", e));
    // (what opens it stays till the day it goes)
    if (r.goes === undefined) { await access.drop(id); byKeys.delete(id); sealed.delete(id); }
    await askSite(true);
    if (r.goes !== undefined) return draw(true);
    toast(r.done ? "The saved copy is deleted." : "The saved copy is being deleted.", 3000);
    d.close();
  });
  const keepIt = doing(async () => { await post("hosts/keep", id); await askSite(true); draw(true); say(`The copy stays${driveDoubt(id) ? ", but it may not be whole" : ""}. Nothing new is saved until you turn it on again.`); });
  function see() {
    const st = states.get(id), s = st?.status, there = has?.hosts.find((h) => h.host === id);
    const at = el("p", { className: "sb-drive-state", role: "status" }), n = s?.saved, waits = !!s?.on && s.why === "seal";
    const shown = s?.folder && st ? (s.folder === st.home ? "The home folder" : s.folder.startsWith(st.home + "/") ? "~" + s.folder.slice(st.home.length) : s.folder) : "";
    at.textContent = s ? (s.on ? `${shown}: ${dialogWords(s)}` : s.volume ? `${shown}: off.${n ? " The copy stays, read only." : ""}` : "Off.") : record.key ? `${record.name} is off. Its saved copy is read only.` : `${record.name} isn't paired with this browser. Its saved copy is read only.`;
    // (the computer knows nothing of it: what it says of its last save isn't said of this copy)
    const doubt = doubtWords(there);
    if (doubt) at.textContent = `${shown ? `${shown}: ` : ""}${doubt.text}`;
    const going = goingWords(there), goes = !!going && !there!.stands, stopped = !going && endedHere(s);
    body.replaceChildren(el("h3", { textContent: `${record.name} in Cloud` }), at, ...(going ? [el("p", { className: "sb-drive-goes", textContent: going })] : there?.kept ? [el("p", { className: "muted small sb-drive-kept-on", textContent: `You kept this copy on ${dayOf(there.kept)}.` })] : []), el("p", { className: "sb-drive-size", textContent: n ? `${many(n.files, "file")}, ${sizeText(n.bytes)}.` : "" }), leftNode(n?.left, n?.half),
      ...(stopped ? [el("p", { className: "sb-drive-ended", textContent: `Saving stopped when a browser was removed from your account, as that browser may have been able to write to this copy. ${s && L.client ? "Turn it on again to go on." : `To go on, turn it on again from a browser that reaches ${record.name}.`}` })] : []),
      ...(waits && !going ? [waitsNode(s!)] : keysNode(there)),
      ...(s?.mixed ? [el("p", { className: "sb-drive-mixed", textContent: "The copy isn't finished: some files in it are new, and others are still from before. The next save goes on from there." })] : []),
      ...goneBlock(s?.away, s?.on && L.client ? (p) => doing(() => set("drive.gone", p)) : null),
      // (refused where it changed since: what there is now is shown, with the computer's word)
      ...(s?.on && !going ? madeBlock(s.made, s.said, L.client ? (p) => doing(() => set("drive.made", p).catch(async (e) => { await set("drive.status").catch(() => {}); throw e; })) : null) : []),
      ...(has?.room?.reading_only || (s && reading(s)) ? [el("p", { className: "sb-drive-reading", textContent: readingWords(has?.room, record.name, !!there || !!n, !!s?.on && s.state !== "paused") })] : []),
      ...(has?.room ? [el("p", { className: "muted small sb-drive-room", textContent: roomWords(has.room) + (there?.bytes === undefined ? "" : ` This copy takes ${roomSize(there.bytes)}.`) })] : []),
      ...(s?.restore && st ? [el("p", { className: "sb-drive-back", role: "status", textContent: backWords(s.restore, st.home) })] : []), ...asideNodes());
    const acts: HTMLButtonElement[] = going ? [button("Keep it", keepIt, true), ...(goes && s && L.client ? [button("Begin a new copy…", () => { beside = choosing = true; draw(true); })] : [])] : [];
    if (s?.on && !waits && !going) {
      if (s.state === "stopped" && s.why === "empty") acts.push(button("Save it empty", doing(() => set("drive.save", { emptied: true }))));
      else if (s.state === "stopped" && s.why === "restore") {
        // (what isn't back leaves the copy then: asked again before it does)
        let sure = false;
        if (s.restore?.state !== "running") acts.push(button("Save it as it is", (b) => { if (sure) return doing(() => set("drive.save", { emptied: true }))(b); sure = true; b.textContent = "Leave the rest out of the copy"; }));
      } else if (s.state !== "paused") acts.push(button("Save now", doing(() => set("drive.save"))));
      acts.push(button(s.state === "paused" ? "Go on" : "Pause", doing(() => set("drive.set", { paused: s.state !== "paused" }))));
    }
    if (s && L.client && !going) acts.push(button(s.on ? (s.state === "stopped" && s.why === "many" ? "Leave some out…" : stopped ? "Turn on again…" : "Another folder…") : "Turn on…", () => { choosing = true; draw(); }));
    if (s?.on || there?.on) acts.push(button(waits && !n ? "Don't save this folder" : "Turn off", doing(async () => {
      // (the site first: that ends the host's access, whatever the host says; the host is told whatever the site says)
      let no: unknown = null;
      await offAtSite(id).catch((e) => { no = e; });
      if (L.client && s?.on) await set("drive.off");
      await askSite(true); draw();
      if (no) throw no;
    })));
    const asks = s?.restore?.state === "stopped" && s.restore.why === "older" && L.client ? s.restore.asks : undefined, whose = asks && has?.hosts.find((h) => h.volume === asks.volume)?.host;
    const from = whose === undefined ? undefined : whose === id ? record : hostRecords().find((r) => r.id === whose) ?? savedHost(whose);
    if (asks && from) acts.push(button("Restore the older copy…", () => { d.close(); openDriveDialog(from, undefined, { snapshot: asks.snapshot, time: asks.time, on: id }); }));
    if (s?.restore?.state === "running" && L.client) acts.push(...(s.restore.gentle === false ? [button("Go gently", doing(() => set("drive.restoreGently")))] : []), button("Stop restoring", doing(() => set("drive.restoreStop"))));
    if (there) {
      if (!waits || n) acts.push(button("Restore…", () => { back = true; draw(); }));
      const del = button(signFirst ? "Sign in again" : "Delete the copy", (b) => {
        if (signFirst) return remove(b);
        told = waitDays();
        b.replaceWith(button("Delete it", remove));
        say(`Delete the saved copy of ${shown || record.name}${n ? ` (${many(n.files, "file")}, ${sizeText(n.bytes)})` : there.bytes === undefined ? "" : ` (${roomSize(there.bytes)})`}? Saving stops now. ${told ? `The copy is deleted after ${many(told, "day")}, and until then you can keep it.` : "The copy is deleted at once, for good."}`);
      });
      // (nothing was saved yet; or another key is in the way, and that has the button)
      if (!waits || (n && sealed.get(id)?.how !== "other")) if (!goes) acts.push(del);
    }
    row.replaceChildren(...acts.flatMap((b) => [b, " "]), close);
  }
  /** what's drawn, but for what changes while it's open: the words */
  let key = "";
  function draw(anew = false) {
    if (closed) return;
    if (anew) key = "";
    const s = states.get(id)?.status, now = JSON.stringify([choosing || back, s, s && words(s), has?.hosts.find((h) => h.host === id), has?.aside?.filter((h) => h.host === id), has?.room, sealed.get(id)?.how, kit, why, !!L.client]);
    if (now === key || ((choosing || back) && key.startsWith("[true"))) return;
    key = now;
    if (back) void putBack();
    else if (choosing) { if (L.client) choose(); else { choosing = false; draw(); } } else see();
  }
  const forgotten = () => d.close();
  const heardOf = () => draw();
  onDrive.add(heardOf);
  window.addEventListener(HOSTS_FORGOTTEN, forgotten);
  d.addEventListener("close", () => { closed = true; over.abort(); onDrive.delete(heardOf); window.removeEventListener(HOSTS_FORGOTTEN, forgotten); d.remove(); });
  if (!choosing && states.has(id) && !states.get(id)!.status.volume && !states.get(id)!.status.restore && !goingWords(has?.hosts.find((h) => h.host === id))) choosing = true;
  draw();
  d.showModal();
  void askKit();
  // (how much is used changes with every save)
  if (has?.room) void askSite(true);
  if (!L.client && record.key) void openLink(record);
}

/** A place's copy that is older than the one seen here before: shown once the person says so, that one alone. */
export function openOlderCopy(loc: Pick<FileLocation, "label" | "older" | "openOlder">) {
  const x = loc.older?.();
  if (!x || copyHidden()) return;
  // (older by its time, or only another one: then it isn't said to be older)
  const older = !x.unsaid && x.time !== undefined && x.seen !== undefined && x.time < x.seen, from = x.time === undefined ? "" : ` It's from ${whenLong(x.time)}.`;
  const d = el("dialog", { className: "arts-dlg sb-drive-dlg" }), msg = el("p", { className: "sb-hosts-msg", role: "status" });
  d.append(el("h3", { textContent: x.unsaid ? `Look at the copy of ${loc.label}` : `${older ? "Older" : "Another"} copy of ${loc.label}` }),
    el("p", { textContent: x.unsaid ? "An older version of Sagebrush saved this copy, and it doesn't say which folder it's from, nor when. It may be older than one that was saved before." : (older ? `This copy is older than the one you saw from ${whenLong(x.seen!)}.` : x.seen !== undefined ? `This is another copy than the one you saw from ${whenLong(x.seen)}.` : "This copy may be older than one that was saved before.") + from }),
    el("p", { textContent: `${older ? "What changed between the two isn't in it." : "Something you saved may not be in it."} It's read only.` }), msg,
    el("div", { className: "row" }, button("Cancel", () => d.close()), " ", button(older ? "Open the older copy" : "Open this copy", async (b) => {
      b.disabled = true;
      try { onlyOwner(); if (await loc.openOlder!(x.snapshot)) { d.close(); return; } msg.textContent = "That copy isn't the one in Cloud any more. Close this and look again."; } catch (e) { msg.textContent = String((e as Error)?.message ?? e).slice(0, 300); }
      b.disabled = false;
    })));
  const gone = () => d.close();
  window.addEventListener(HOSTS_FORGOTTEN, gone);
  d.addEventListener("close", () => { window.removeEventListener(HOSTS_FORGOTTEN, gone); d.remove(); });
  document.body.append(d);
  d.showModal();
}

const CHANGED = "The browser you removed may have changed this copy: look at what you save before you use it.";
/** A copy that waits (`waiting`), shown because the person says that no browser of theirs can finish the removal: to look at and to copy, never to
 *  save to. */
export function openWaitingCopy(host: string, label: string) {
  if (copyHidden()) return;
  const d = el("dialog", { className: "arts-dlg sb-drive-dlg" }), msg = el("p", { className: "sb-hosts-msg", role: "status" });
  d.append(el("h3", { textContent: `Look at the copy of ${label}` }),
    el("p", { textContent: `Removing a browser from your account isn't finished. If you still have a browser that's paired with ${label}, open Sagebrush there instead: it finishes that by itself.` }),
    el("p", { textContent: `Without one, you can look at the copy here, save files from it and restore it to another folder. It's read only. ${CHANGED}` }), msg,
    el("div", { className: "row" }, button("Cancel", () => d.close()), " ", button("Look and copy", async (b) => {
      b.disabled = true;
      try {
        onlyOwner();
        const k = theKeys(), volume = (await askSite(true))?.hosts.find((h) => h.host === host)?.volume;
        if (!k || !volume) throw new Error(k ? SILENT : "Sign in first.");
        let password: string | null = null, finished = false;
        try { password = await k.openOlder(host, volume); } catch (e) { if ((e as { code?: string })?.code !== "finished") throw e; finished = true; }
        onlyOwner();
        if (theKeys() !== k) throw new Error("Another account is signed in now.");
        if (!finished && password === null) throw new Error("This browser can't open that copy.");
        if (password !== null) looked.set(host, { volume, password });
        await placesAnew.run();
        if (keyedCopy(host) !== volume) throw new Error("Cloud can't be reached now. Try again.");
        d.close(); return;
      } catch (e) { msg.textContent = String((e as Error)?.message ?? e).slice(0, 300); }
      b.disabled = false;
    })));
  const gone = () => d.close();
  window.addEventListener(HOSTS_FORGOTTEN, gone);
  d.addEventListener("close", () => { window.removeEventListener(HOSTS_FORGOTTEN, gone); d.remove(); });
  document.body.append(d);
  d.showModal();
}

// (a host forgotten here: its copy stays in the account, and this browser can't open it any more; asked, not decided)
onForgot.add((h) => void (async () => {
  const now = await askSite(true), s = now === undefined ? has : now;
  if (copyHidden() || !s?.hosts.some((x) => x.host === h.id)) return;
  const kept = sealed.get(h.id)?.how === "sealed";
  const d = el("dialog", { className: "arts-dlg sb-drive-dlg" }), msg = el("p", { className: "sb-hosts-msg", role: "status" }), over = new AbortController();
  /** the sign-in is too old for it: the next press signs in first */
  let signFirst = false;
  d.append(el("h3", { textContent: "Delete its saved copy too?" }), el("p", { textContent: kept ? `The folder of ${h.name} saved in Cloud stays, and opens here read only.` : `The folder of ${h.name} saved in Cloud can't be opened in this browser any more. Another browser paired with it still can.` }), msg,
    el("div", { className: "row" }, button("Keep it", () => d.close()), " ", button("Delete it", async (b) => {
      b.disabled = true;
      try {
        if (signFirst) { window.open(signInAgainUrl(), "_blank"); msg.textContent = "Sign in in the new tab. It goes on here by itself."; await signedInAgain(over.signal); if (over.signal.aborted) return; signFirst = false; msg.textContent = ""; }
        const r = await pressDelete(h.id, 0);
        await askSite(true);
        if (r.goes === undefined) return d.close();
        const row = b.parentElement!, say = (t: string) => { msg.textContent = t; };
        say(`It will be deleted on ${dayOf(r.goes)}. Until then you can keep it.`);
        row.replaceChildren(button("Keep it", async (k) => { k.disabled = true; try { await post("hosts/keep", h.id); await askSite(true); say(driveDoubt(h.id) ? "The copy stays, but it may not be whole." : "The copy stays."); k.remove(); } catch (e) { k.disabled = false; say(String((e as Error).message ?? e)); } }), " ", button("Close", () => d.close()));
      } catch (e) {
        b.disabled = false;
        signFirst = !!(e as { fresh?: boolean }).fresh;
        if (signFirst) b.textContent = "Sign in again";
        msg.textContent = signFirst ? "To delete the copy, sign in again." : String((e as Error).message ?? e);
      }
    })));
  d.addEventListener("close", () => { over.abort(); d.remove(); });
  document.body.append(d);
  d.showModal();
})().catch(() => {}));
