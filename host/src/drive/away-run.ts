// Putting a folder away, and bringing it back, from the yes to the end (host/docs/drive.md, "Put away"). FIRST FORM: nothing here moves,
// changes or removes the folder. It's saved whole, compared, held in the cloud, and stays in its place; the person moves it to the Trash.
//   - The order is fixed, and each step can be done twice: the look again (it has to be what the yes was for), a place in the cloud and what
//     opens it (a browser of the person's makes the one and keeps the other for the account), save, compare, a browser's proof that the
//     account opens this very copy (opened-proof.ts), a small part back over the line, hold, what lies in the store while nothing there
//     can change, the second copy's signed word about just that (away-word.ts), all of it compared once more, and final at once after.
//   - The proof and the word are about one HEAD, one key file and one hold. Where one of them is another by the end, it's asked for again.
//   - Any difference before "final": the mark is taken back, and the folder is said to stay. After "final" only the person ends the hold.
//   - What it's at is written down before it's done, so a host that stopped goes on from there. What isn't known isn't called done.
//   - A line that's gone is waited for. What the site didn't answer is asked again, and is never a no, or a yes.
// The site, the saving process and what the host knows of its chats are given to it (AwayDeps): it has no way of its own to any of them.
import { randomBytes, type KeyObject } from "node:crypto";
import { accessSync, chmodSync, constants, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { sizeText } from "../../../web/workspace/size-text.ts";
import { diskFailure, FsError, moveNoReplace, settleFolder, under } from "../files/place.ts";
import { readState, writeState, type StateFormat } from "../state-file.ts";
import { ASK_PERSON, AwayNo, BARS, barSays, type AskWhy, type AwayBar, type AwayAbove, type AwayCalls, type AwayFolder, type AwayNeed, type AwayOdd, type AwayPlan, type AwayProved, type AwayRun, type AwayWaits, type AwayWhy } from "./away.ts";
import type { Compared, Picked } from "./away-compare.ts";
import { onlyOurs } from "./away-extras.ts";
import type { AwayNames } from "./away-names.ts";
import { atPlace, besideText, clearPlace, inTheWay, ownGoes, placeText, putPlace, tidyPlace } from "./away-place.ts";
import type { Sampled } from "./away-sample.ts";
import type { StoreList } from "./away-store.ts";
import { chainSays, wordSays, type OwnChain } from "./away-word.ts";
import { provesOpened } from "./opened-proof.ts";
import { isChainEnd, provedText } from "./signed-proof.ts";
import { yesNames, type YesSigned } from "./yes-names.ts";
import { diskOf, mayGo, type AwayLook } from "./away-look.ts";
import { lockTree, treeLocked, treeOf, unlockTree } from "./away-tree.ts";

type Tell = (done: number, of: number) => void;
/** A folder's own store. `folder`: its id at the site, 32 hex digits, which this host made up; the grant and the password are nowhere but in this host's record */
export type Place = { folder: string; volume: string; grant: string; password: string };
/** What the site says of a hold. none: there's no such one. `word`: the second copy's signed bytes; `read`: the sum of the reading that it's about; `sealed`:
 *  what the account keeps of the password now, its count and its sum, null where it keeps none */
export type Sealed = { epoch: number; sum: string };
/** The person's yes, as their browser signed it: the press, and for how many days after the plan's end the folder can be opened */
export type Yes = { id: string; days: number };
export type Held = { state: "begun" | "final" | "none"; word: Uint8Array | null; read: string | null; sealed: Sealed | null; /** what its plan means for the copy; null, or none: the site doesn't say */ plan?: AwayPlan | null };
type Common = { place: Place; signal: AbortSignal; tell: Tell; gently: boolean };
export type AwayDeps = {
  /** the record, in the host's own folder */
  file: string;
  look(path: string, o: { signal?: AbortSignal; seen?: (files: number, bytes: number) => void }): Promise<AwayLook>;
  /** all is stopped or paused here: nothing begins */
  halted?(): boolean;
  /** who works in it right now, by name */
  busy(folder: string): string[] | Promise<string[]>;
  room(l: AwayLook): Promise<{ needs: number; free: number | null }>;
  /** what's free on the disk that this folder is on, and how much of it has to stay so; null: it can't be told. (None: nobody looks) */
  disk?(folder: string): { free: number; line: number } | null;
  /** this host's id, the site's address, and the second copy's public keys, two at most */
  host: string; origin: string; keys: KeyObject[];
  /** Whether that very browser of the account's, as its list is now, signed this, in the epoch that the list is in now; null: it can't be told now. With it the proof comes before the save, and none
   *  is needed at the end unless the keys change; without it a browser is asked to open the copy at the end */
  signed?: (text: (account: string) => string, sig: string, by: { signer: string; epoch: number }) => Promise<boolean | null>;
  /** the account's key chain, the newest that this computer has read and checked; null: it can't be told now */
  chain?: () => OwnChain | null;
  /** whether the account's list can ever be asked from here. It can't without a sign-in at the site: a folder isn't even looked at then, as no
   *  browser's word on the copy could be checked */
  knows?: () => boolean;
  /** Whether the browser that signed the yes is one of that account's still, and may have things run here, by the account's list as it is now. It's asked
   *  right before each folder begins. false only where the list says so; null: it can't be told now, and the folder waits */
  stands?: (signed: { by: string; of: string }) => Promise<boolean | null>;
  /** this computer's channel key, as a signed yes names it beside `host` (link/vouch.ts). Without it no signed yes is one to this computer */
  hostKey?: string;
  work: {
    /** one small file that holds `value`, saved in the folder's own place by the same program: its name there, and what lies there then */
    first?(o: Common & { folder: string; value: string }): Promise<{ path: string; version: string; head: string; key: string }>;
    /** saved whole; `more`: once more, at once */
    save(o: Common & { folder: string; leave: string[]; trees?: string[] }): Promise<{ version: string; more?: boolean }>;
    /** `sums`: nothing of the contents is fetched */
    compare(o: Common & { folder: string; version: string; leave: string[]; trees?: string[]; look?: { id: string; of: () => Promise<string> }; sums: boolean; pick?: boolean }): Promise<Compared>;
    sample(o: Common & { folder: string; version: string; picked: Picked["bring"] }): Promise<Sampled>;
    /** all that lies in the store now */
    list(o: Common): Promise<Pick<StoreList, "sum" | "files" | "bytes" | "head" | "keys">>;
    /** Into `to`, which goes to `at` once it's whole. `goOn`: what this very bringing back had begun to fill; `leaves`: so many bytes of the disk stay free. `trees`: the git worktrees
     *  in it, by their paths there, and where their repositories keep them */
    back(o: Common & { to: string; at: string; version: string; goOn: boolean; leaves?: number }): Promise<{ trees?: { path: string; at: string }[] } | void>;
    /** it's at its place, `to`: the repositories of its worktrees have them again */
    known?(o: Common & { to: string; version: string }): Promise<{ words?: string } | void>;
    /** the names in the copy, and one file of it, put at `to` where nothing lies; the folder isn't brought back */
    names?(o: Common & { version: string; find?: string; after?: string; most: number }): Promise<AwayNames>;
    file?(o: Common & { version: string; file: string; to: string }): Promise<void>;
    /** the run is over: what was kept here for the sending isn't needed any more. `keep`: but for the list of what the copy has (hasList) */
    tidy?(folder: string, keep: boolean): void;
    /** what runs now leaves room for others on the line from here on */
    gently?(on: boolean): void;
  };
  site: {
    /** `etag`: of the HEAD that was compared. Another there by now: it throws */
    /** unsealed: nothing that the account keeps opens the copy now. A browser of the person's has to show that again */
    /** yes: it isn't known there, or is too old. days: what the site has isn't what the person was told */
    hold(p: Place, id: string, etag: string, yes?: Yes): Promise<void | "unsealed" | "yes" | "days">;
    /** wait: not now (the second copy is behind, the site was put back from an earlier time, a write isn't settled). After "final" the person alone
     *  ends it. Asked again with the same id it's the same, and a mark that came back from an older copy as only begun is final again */
    /** later: this site can't hold folders yet: the hold is taken back at once, as the copy takes no save while it's there.
     *  `sealed`: as the site said it, and as a browser showed that it opens the copy. sealed: it's another now. unsealed: there's none. After these the store
     *  may have it as final already: it isn't final here before the site says so */
    final(p: Place, id: string, read: string, sealed: Sealed): Promise<"final" | "wait" | "sealed" | "unsealed" | "later" | "days">;
    /** "final": the store has it as that already, so it can't be taken back any more. The site's own yes is asked for all the same */
    takeBack(p: Place, id: string): Promise<"taken" | "final">;
    look(p: Place, id: string): Promise<Held>;
    /** those of the person's other computers too, where that can be asked; without it, the ones that this computer put away */
    list?(): Promise<(AwayFolder & { leave?: string[] })[]>;
  };
  /** whether a folder lies in the one that this computer saves by itself; free: it saves none */
  keeps(folder: string): { saved: true } | { saved: false; free: boolean };
  /** it may be otherwise in a while: no line, a site that's busy */
  passing(e: unknown): boolean;
  /** what went wrong, as a reason and in words that name no path of the host's */
  said(e: unknown): { why: AwayWhy; words: string; names?: string[] };
  now?: () => number;
  /** between two tries, ms */
  every?: number;
  /** tests only: whether only this account can enter a folder */
  onlyOurs?: typeof onlyOurs;
  /** tests only: before each step, by its name */
  at?: (step: string) => void | Promise<void>;
  log?: (s: string) => void;
};

type Asked = { number: string; what: "open" | "prove"; /** of the copy as it is now, by one small file in it */ again?: { path: string; sha256: string } };
type Rec = AwayRun & {
  key?: string; version?: string; leave: string[];
  /** its store: made by a browser, `sealed` once the account keeps what opens it */
  id32?: string; volume?: string; grant?: string; password?: string; sealed?: boolean;
  /** the store has the hold as final, and this run ends otherwise: the site's yes is asked for before it's said to be saved */
  held?: boolean;
  /** the copy that was compared, what was picked of it, and all that lay in its store while it was held */
  copy?: { etag: string; head: string; key: string; generation: number; picked: Picked }; list?: { sum: string; files: number; bytes: number };
  /** a browser of the person's has shown that the account opens it: for this HEAD and key file, by what the account kept then (`row`) */
  opened?: { head: string; key: string; row: string; /** …by a proof that was signed: it's about the place and what opens it, whatever is saved there after */ epoch?: number; /** what was signed, to be asked about again before the end */ proof?: Omit<Parameters<typeof provedText>[0], "account"> & { sig: string; /** when it was taken here */ at?: number } };
  /** the first save, for that proof */
  first?: { value: string; path?: string; version?: string; head?: string; key?: string };
  /** the look that the yes was for */
  id?: string; sum?: string; agreed?: AskWhy[]; files?: number; bytes?: number;
  /** it was brought back to its own place: it may be put away anew (this copy stays held till the person ends that) */
  again?: boolean;
  /** git worktrees in it, by what their repositories keep of them: locked there by this run (away-tree.ts) */
  trees?: string[];
  /** the worktrees in it that the person said yes to, by their paths in it ("": itself) */
  worktrees?: string[];
  /** there was one in it, also once the locks are gone: it opens only at its own place */
  tied?: boolean;
  /** the mark: its id, written before it's asked for, and whether it's final */
  hold?: string; final?: boolean;
  /** when the person said yes; and it was begun: for bringing back, to be filled by this run */
  yes?: number; begun?: boolean;
  /** who said it */
  signed?: YesSigned;
  /** it ends like this, once the mark is taken back: nothing goes on after that, whatever happens in between */
  ends?: { state: AwayRun["state"]; more: Partial<AwayRun> }; to?: string;
  /** diskOf the folder, or of the one that `to` is in, when the person said yes */
  disk?: string;
  /** when the comparison began: what was changed later isn't in the copy */
  compared?: number;
  /** the text that was put where the folder was (away-place.ts) */
  text?: string;
  /** bringing back: that text gave way to this run */
  cleared?: boolean;
  /** The folder above it: for one that's put away, as it was when it was last looked at there; for bringing back, as that began */
  up?: Above;
  /** for bringing back: nobody said yes; the person wants it though it isn't the same */
  alone?: boolean; anyway?: boolean; above?: AwayAbove;
  /** the first of the folders above that this run made, as there were none */
  made?: string;
  /** there may be a box of this run's beside the place (boxOf) */
  box?: boolean;
  /** …the folder in it is whole, and was about to be moved to its place: which one it is, its rights, and what's to be told of it */
  moving?: { disk: string; mode: number; more: Partial<AwayRun>; /** when */ at?: number }; placed?: boolean;
  /** git worktrees in it that their repositories may not know any more */
  git?: { path: string; at: string }[];
  /** put away: what came back of this version wasn't the same */
  odd?: AwayOdd & { version: string; sum?: string };
  /** …and, for a bringing back, the sum over all that was otherwise */
  differsSum?: string;
  /** put away: the person said to leave it closed */
  shutBy?: number;
  /** …all of it was fetched, and lies in its box: nothing more is to come */
  got?: boolean;
  /** to be told, and not confirmed yet */
  tell?: boolean;
};
type Book = { runs: Rec[] };
const FORMAT: StateFormat<Book> = {
  name: "folders put away", version: 1, initial: () => ({ runs: [] }),
  check(d) { const b = d as Book; if (!Array.isArray(b?.runs) || !b.runs.every((r) => typeof r?.run === "string" && (r.kind === "away" || r.kind === "back") && typeof r.folder === "string" && typeof r.state === "string" && Array.isArray(r.leave))) throw new Error("the runs"); return b; },
};
/** `mount`: where its disk begins */
type Above = { path: string; disk: string; mount?: string };
/** The folder that `p` is in, by its real path and as the very one that it is (diskOf: the same after the computer was started again); null: there's none */
const aboveOf = (p: string): Above | null => { try { const path = realpathSync(dirname(p)), disk = diskOf(path); return disk ? { path, disk } : null; } catch { return null; } };
const mountOf = (p: string): string => { const { dev } = statSync(p); let d = p; while (dirname(d) !== d && statSync(dirname(d)).dev === dev) d = dirname(d); return d; };
/** whether a disk begins there now */
const mounted = (p: string) => { try { return mountOf(p) === p; } catch { return false; } };
const sameAbove = (a: Above, b: Above) => a.path === b.path && a.disk === b.disk;
/** Where a folder is fetched to: beside its place, so on its disk, and for this user alone. Saves and counts of sizes pass it over by this name (walk.ts, room-walk.ts) */
export const boxOf = (up: string, run: string) => join(up, `.sagebrush-opening-${run}`);
/** what another run that stores a folder may still write here: its lists */
const LISTS = 64e6;
/** so many are opened at once */
const AT_ONCE = 2;
const KEPT = 200, SURE = 20_000, DAY = 24 * 3_600_000, OPEN = new Set(["running", "waits"]);
/** The same place, by its folder's real path: it may be gone itself */
const same = (a: string, b: string) => { const at = (p: string) => { try { return join(realpathSync(dirname(p)), basename(p)); } catch { return p; } }; return at(a) === at(b); };
/** The end of a run that isn't a failure of the program's */
class End extends Error { constructor(readonly state: AwayRun["state"], readonly more: Partial<AwayRun> = {}) { super("the end"); } }

export type AwayHost = AwayCalls & {
  /** what was under way when the host stopped goes on; called once, after onEnd */
  goOn(): void;
  /** everything here is stopped: no opening goes on, or begins once all goes on again */
  awayHalt(): void;
  /** the openings under way: what each has fetched so far lies in a folder of its own (boxOf) */
  awayComing(): string[];
  /** this host ends: from here on nothing more is written down or told, so what was under way goes on when it starts again */
  close(): void;
  /** The copies of folders put away from here that nothing is done with now, the last first: what the site may be asked by. For this host alone */
  atRest(): { volume: string; grant: string }[];
  /** nothing is under way (tests) */
  quiet(): Promise<void>;
};

export function awayHost(d: AwayDeps): AwayHost {
  const now = d.now ?? Date.now, every = d.every ?? 60_000, book = readState(d.file, FORMAT);
  let closed = false;
  const write = () => {
    if (closed) return;
    // (the oldest that are over and told go, never one with a mark)
    if (book.runs.length > KEPT) { let n = book.runs.length - KEPT; book.runs = book.runs.filter((r) => !(n > 0 && !OPEN.has(r.state) && !r.tell && !r.hold && !r.box && n--)); }
    writeState(d.file, FORMAT, book);
  };
  const wakes = new Map<string, () => void>(), asks = new Map<string, Asked>();
  let needy = "", needs: (() => void) | null = null;
  /** those whose turn it is */
  const doing = new Set<string>();
  const stops = new Map<string, AbortController>(), live = new Map<string, { done: number; of: number }>();
  let heard: ((r: AwayRun) => boolean | Promise<boolean>) | null = null, line: Promise<void> = Promise.resolve();

  const shown = (r: Rec): AwayRun => {
    // (what the page and an agent may see, and nothing else that's in the record: a password and a grant are)
    const p = live.get(r.run), { run, kind, folder, by, state, step, at, waits, why, words, who, names, namesTotal, left, where, compared, read, gently, fetched, second, late } = r, proved = r.first ? !!r.opened && !asks.has(r.run) : undefined, a: AwayRun = { proved, id32: r.kind === "away" && r.final ? r.id32 : undefined, run, kind, folder, by, state, step, at, waits, why, words, who, names, namesTotal, left, where, compared, read, gently, fetched, second, late };
    for (const k of Object.keys(a) as (keyof AwayRun)[]) if (a[k] === undefined) delete a[k];
    return { ...a, ...(p ?? {}) };
  };
  const place = (r: Rec): Place => { if (!r.id32 || !r.volume || !r.grant || !r.password) throw new Error("it has no place in the cloud"); return { folder: r.id32, volume: r.volume, grant: r.grant, password: r.password }; };
  const with1 = (r: Rec, signal: AbortSignal): Common => ({ place: place(r), signal, tell: teller(r), gently: !!r.gently });
  const telling = async (r: Rec) => {
    if (!r.tell || !heard || closed) return;
    const state = r.state, waits = r.waits;
    try { if ((await heard(shown(r))) && r.state === state && r.waits === waits) { r.tell = false; write(); } } catch {}
  };
  const set = (r: Rec, x: Partial<Rec>) => { Object.assign(r, x, { at: now() }); for (const k of Object.keys(x) as (keyof Rec)[]) if (x[k] === undefined) delete r[k]; write(); told(); };
  const needOf = (r: Rec): AwayNeed | null => {
    if ((r.state !== "waits" && r.state !== "saved") || r.waits !== "browser") return null;
    if (r.kind === "back") return { run: r.run, folder: r.id32!, what: "read" };
    if (!r.sealed) return { run: r.run, folder: r.id32!, what: "store" };
    const q = asks.get(r.run), number = q?.number;
    if (q?.what === "prove") return { run: r.run, folder: r.id32!, what: "prove", ...(q.again ? { again: true as const } : {}), sample: [q.again ? q.again.path : r.first!.path!], number: q.number, host: d.host };
    return number && r.copy ? { run: r.run, folder: r.id32!, what: "open", sample: r.copy.picked.open.map((f) => f.path), number, host: d.host } : null;
  };
  const allNeeds = () => book.runs.map(needOf).filter((n) => n !== null);
  /** …told when it's otherwise than it was */
  function told() { const l = JSON.stringify(allNeeds()); if (l !== needy) { needy = l; try { needs?.(); } catch {} } }
  const unlockAll = (r: Rec) => { if (r.trees) { for (const t of r.trees) unlockTree(t, r.run); set(r, { trees: undefined }); } };
  const step = async (r: Rec, s: NonNullable<AwayRun["step"]>) => { live.delete(r.run); set(r, { step: s, state: "running", waits: undefined }); await d.at?.(s); };
  /** the run that put away what `r` brings back, where it goes back to its own place and our text was put there */
  const textOf = (r: Rec) => book.runs.find((x) => x.kind === "away" && x.text && x.id32 === r.id32 && same(x.folder, r.to!));
  /** something lies there that isn't just our text about a folder that's put away */
  const lies = (p: string) => existsSync(p) && !book.runs.some((x) => x.kind === "away" && x.text && same(x.folder, p) && atPlace(p, x.text) === "ours");
  const over = (r: Rec, state: AwayRun["state"], more: Partial<Rec> = {}) => { live.delete(r.run);
    // (it didn't come back: the text is there again, unless something has begun to lie there)
    const m = !closed && r.cleared && state !== "back" ? textOf(r) : null;
    if (m) { try { putPlace(r.to!, m.text!, m.run); } catch {} }
    const at = closed || state !== "back" ? null : book.runs.find((x) => x.kind === "away" && x.id32 === r.id32 && same(x.folder, r.to!));
    // (written with the next in one)
    if (at) at.again = true;
    if (state === "saved") for (const t of r.trees ?? []) try { lockTree(t, r.run); } catch {}
    set(r, { waits: undefined, why: undefined, words: undefined, names: undefined, namesTotal: undefined, who: undefined, ...more, state, tell: true }); if (r.kind === "away" && r.id32 && !closed) d.work.tidy?.(r.id32, state === "saved");
    // (it's at its place again: the list of what its copy has is of no use)
    if (at?.id32) d.work.tidy?.(at.id32, false);
    // (it stays, or it's back at its own place: git may do with it as before. While it isn't known whether the site holds it, it may yet be saved)
    const of = closed || state === "saved" || state === "unclear" ? null : r.kind === "away" ? r : at;
    if (of) unlockAll(of);
    void telling(r); };

  /** (`r`: a browser's answer for it ends the wait) */
  const nap = (signal: AbortSignal, r?: Rec, times = 1) => new Promise<void>((done, no) => {
    if (signal.aborted) return no(signal.reason);
    const over = () => { clearTimeout(t); signal.removeEventListener("abort", stop); if (r && wakes.get(r.run) === over) wakes.delete(r.run); done(); };
    const t = setTimeout(over, every * times), stop = () => { clearTimeout(t); no(signal.reason); };
    signal.addEventListener("abort", stop, { once: true });
    if (r) wakes.set(r.run, over);
  });
  /** `f`, until it's neither a line that's gone nor a site that's busy */
  const lasting = async <T>(r: Rec, signal: AbortSignal, f: () => Promise<T>): Promise<T> => {
    for (;;) {
      signal.throwIfAborted();
      try { const x = await f(); if (r.why === "offline") set(r, { why: undefined }); return x; }
      catch (e) { if (signal.aborted || e instanceof End || !d.passing(e)) throw e; if (r.why !== "offline") set(r, { why: "offline" }); await nap(signal); }
    }
  };
  /** asked again until it's null; what it waits for is told once */
  const until = async <W extends AwayWaits>(r: Rec, signal: AbortSignal, state: "waits", f: () => Promise<W | null>) => {
    for (;;) {
      const w = await lasting(r, signal, f);
      if (w === null) return;
      if (r.waits !== w || r.state !== state) { set(r, { waits: w, state, tell: true }); void telling(r); }
      await nap(signal, r);
    }
  };
  const teller = (r: Rec): Tell => (done, of) => { live.set(r.run, { done, of }); };

  const halted = (r: Rec) => { if (d.halted?.()) throw new End("stays", { why: "ended" }); };
  /** The folder is what the yes was for, still; or the run ends */
  const asItWas = async (r: Rec, signal: AbortSignal) => {
    halted(r);
    if (r.disk && diskOf(r.folder) !== r.disk) throw new End("stays", { why: "changed" });
    let l: AwayLook;
    try { l = await d.look(r.folder, { signal }); } catch (e) { if (signal.aborted) throw e; throw new End("stays", { why: "unread", words: "The folder can't be read now." }); }
    const may = mayGo(l, r.id!, r.agreed ?? []);
    if (may !== "yes") { const names = may === "stops" ? l.stops.flatMap((x) => x.paths) : may === "asks" ? l.asks.flatMap((x) => x.paths) : []; throw new End("stays", { why: may, ...(names.length ? { names: names.slice(0, 20), namesTotal: names.length } : {}) }); }
    // (only what the look offered may be left out: anything else would be in no copy)
    if (r.leave.some((p) => !l.again.some((x) => x.path === p))) throw new End("stays", { why: "changed", names: r.leave.filter((p) => !l.again.some((x) => x.path === p)).slice(0, 20) });
    if (r.leave.length) r.left = l.again.filter((x) => r.leave.includes(x.path));
    const who = await d.busy(r.folder);
    if (who.length) throw new End("stays", { why: "busy", who });
    const up = aboveOf(r.folder); if (up && !(r.up && sameAbove(up, r.up))) { try { up.mount = mountOf(up.path); } catch {} set(r, { up }); }
    return l;
  };

  /** a yes that couldn't begin within a day is asked for anew */
  const late = (r: Rec) => { if (!r.begun && now() - (r.yes ?? r.at) > DAY) throw new End("stays", { why: "late", ...(r.alone ? { words: "It couldn't begin within a day." } : {}) }); };
  /** Right before it begins: the yes counts still. A list of folders may take days, and its browser may have been removed since. (An error isn't a no) */
  const noYes = () => new End("stays", { why: "yes", words: "The browser that said yes isn't one of your account's any more, or may not have things run here. Ask again." });
  /** …and it names the days that the folder can be opened after the plan's end: the site keeps those with the copy */
  const noDays = (more = "The yes didn't say for how long the folder can be opened after your plan's end.", then = "Ask again.") => new End("stays", { why: "yes", words: `${more} So the folder stays here.${then && ` ${then}`}` });
  /** (an older page's yes: asked again there, it would be the same) */
  const RELOAD = "Reload this page, and close it again there.";
  /** The signed text itself names this folder, with what's left out and agreed to. Asked before it begins, before each hold, and before final: nobody else can tell */
  const names = (r: Rec) => !d.stands || yesNames(r.signed, { host: d.host, hostKey: d.hostKey ?? "" }, { folder: r.folder, leave: r.leave, agreed: r.agreed ?? [] });
  const named = (r: Rec) => { if (r.signed && !names(r)) throw new End("stays", { why: "yes", words: "The yes that your browser signed doesn't name this folder as it's to be closed. So the folder stays here. Ask again." }); };
  /** Whether the browser that said yes may still have things run here; null: that can't be told now */
  const allowed = async (r: Rec): Promise<boolean | null> => (!d.stands ? true : r.signed ? d.stands(r.signed).catch(() => null) : false);
  /** Whether it had to wait for that: the folder is looked at again then */
  const stands = async (r: Rec, signal: AbortSignal): Promise<boolean> => {
    if (!d.stands || r.begun) return false;
    if (r.signed && !r.signed.word) throw noDays(undefined, RELOAD);
    named(r);
    for (let waited = false; ; waited = true) {
      halted(r); late(r);
      const s = await allowed(r);
      signal.throwIfAborted();
      if (s) { if (r.why === "offline") set(r, { why: undefined }); halted(r); late(r); return waited; }
      if (s === false) throw noYes();
      if (r.why !== "offline") set(r, { why: "offline" });
      await nap(signal);
    }
  };
  /** nothing is begun, and it waits for a browser of the person's: a day at most, also where none ever comes */
  const waited = (r: Rec) => { late(r); return "browser" as const; };
  const known = () => { if (d.signed && d.knows && !d.knows()) throw new Error("This computer isn't connected to your account at the site, so it couldn't check that one of your browsers opens the copy. No folder can be put away here."); };
  /** what the account keeps now is what it was shown with */
  const asShown = (r: Rec, s: Sealed | null) => !!r.opened && s?.sum === r.opened.row && (r.opened.epoch === undefined || s.epoch === r.opened.epoch);
  /** The browser that signed is one of the account's still, by its list as it is now; null: that can't be told now */
  const vouched = async (r: Rec): Promise<boolean | null> => {
    if (!d.signed) return true;
    if (r.opened?.epoch === undefined || !r.opened.proof) return false;
    const { sig, ...is } = r.opened.proof;
    // (signed before it said where the key chain ended: a browser shows it once more)
    if (!isChainEnd({ seq: is.seq, head: is.chain })) return false;
    return d.signed((account) => provedText({ ...is, account }), sig, is);
  };
  /** Before the folder's own files are saved: a small first save in its place, and a browser that opens it by what the account keeps */
  const firstProof = async (r: Rec, signal: AbortSignal) => {
    if (!d.signed || !d.work.first || r.version) return;
    // (shown before it was its turn: the browser that signed may have been removed since)
    for (let by; r.opened; ) {
      if ((by = await vouched(r))) { if (r.why === "offline") set(r, { why: undefined }); return; }
      if (by === null) { set(r, { why: "offline" }); await nap(signal); }
      // (a save may have begun since: the small one is made anew, as the newest there. Until it's shown again nothing counts as begun, so this ends after a day too)
      else set(r, { opened: undefined, begun: undefined, first: { value: randomBytes(32).toString("hex") } });
    }
    if (!r.first) set(r, { first: { value: randomBytes(32).toString("hex") } });
    if (!r.first!.version) { const s = await lasting(r, signal, () => d.work.first!({ ...with1(r, signal), folder: r.folder, value: r.first!.value })); set(r, { first: { ...r.first!, ...s } }); }
    asks.set(r.run, { number: randomBytes(32).toString("hex"), what: "prove" });
    try { await until(r, signal, "waits", async () => (r.opened ? null : waited(r))); } finally { asks.delete(r.run); }
    await step(r, "save"); await asItWas(r, signal);
  };
  /** What a browser is asked to show once more, with the copy as it is. Where answers are signed, one that isn't never counts: null, if it has no small file for that.
   *  (The first small save isn't the newest there any more, and nothing is saved while the copy is held) */
  const anew = (r: Rec): Asked | null => {
    const number = randomBytes(32).toString("hex"), small = r.copy!.picked.open.find((f) => f.size > 0);
    return !d.signed ? { number, what: "open" } : small ? { number, what: "prove", again: small } : null;
  };
  /** What the account keeps doesn't open it: one on its way ends, and one that's put away whole can't go from here */
  const noPassword = (r: Rec) => { if (r.state === "saved") set(r, { words: "What your account keeps doesn't open the copy. So the folder has to stay here." }); else { set(r, { ends: { state: "stays", more: { why: "password" } } }); stops.get(r.run)?.abort(new Error("password")); } };
  /** It's shown: one that was put away whole waits for nothing more */
  const shownNow = (r: Rec, opened: NonNullable<Rec["opened"]>) => { const over = r.state === "saved"; if (over) asks.delete(r.run); set(r, { opened, ...(over ? { waits: undefined, words: undefined, tell: true } : {}) }); wakes.get(r.run)?.(); if (over) void telling(r); };
  /** It's put away whole, and what showed that the account opens it counts no more: another browser has to show it before the folder may go */
  const lapsed = (r: Rec) => {
    if (asks.has(r.run)) return;
    const q = anew(r); if (q) asks.set(r.run, q);
    set(r, { opened: undefined, tell: true, ...(q ? { waits: "browser", words: "The keys of your account changed, or a browser was removed. Before this folder may go, one of your browsers has to show once more that your account opens the copy." } : { waits: undefined, words: "The keys of your account changed, or a browser was removed, and it has no small file that a browser could show again. So the folder has to stay here." }) });
    void telling(r);
  };
  /** A browser of the person's shows that the account opens the copy as it is now. `row`: what the account keeps now, where that's known */
  const proven = async (r: Rec, signal: AbortSignal, row?: Sealed | null) => {
    const fits = () => !!r.opened && (r.opened.epoch !== undefined || (!d.signed && r.opened.head === r.copy!.head)) && r.opened.key === r.copy!.key && (row === undefined || asShown(r, row));
    if (fits()) return;
    set(r, { opened: undefined });
    // (a new number for each question: an answer to an earlier one proves nothing)
    const q = anew(r);
    if (!q) throw new End("stays", { why: "changed", words: "The keys of your account changed while it was put away, and it has no small file that a browser could show again. Ask again." });
    asks.set(r.run, q);
    // (what it was shown with is compared with the site's word again before the end)
    row = undefined;
    try { await until(r, signal, "waits", async () => (fits() ? null : "browser")); } finally { asks.delete(r.run); }
  };
  /** …once more: the site says that nothing of the account opens it now, or something else than was shown */
  const reopened = async (r: Rec, signal: AbortSignal) => { set(r, { opened: undefined }); await nap(signal); await proven(r, signal); };
  /** The store has it as final and the site's yes didn't come, or was lost: it's asked for until it's there. The folder isn't called saved before */
  const finished = async (r: Rec, signal: AbortSignal) => {
    for (;;) {
      const h = await lasting(r, signal, () => d.site.look(place(r), r.hold!));
      if (h.state === "none") throw new End("stays", { why: "ended", words: "The site doesn't hold the copy any more." });
      const said = asShown(r, h.sealed) && good(r, h) && keysSay(r, h) === "same" ? await lasting(r, signal, () => d.site.final(place(r), r.hold!, h.read!, h.sealed!)) : asShown(r, h.sealed) && !(good(r, h) && keysSay(r, h) === "again") ? "wait" : "unsealed";
      if (said === "final") return;
      // (it's held there for good all the same, so a new yes would be refused)
      if (said === "days") throw noDays("The site has no word on how long the folder can be opened after your plan's end.", "");
      if (said === "wait" || said === "later") { set(r, { waits: "copy", state: "waits" }); await nap(signal); }
      else await reopened(r, signal);
    }
  };
  const lockAll = (r: Rec) => { for (const t of r.trees ?? []) { try { lockTree(t, r.run); } catch {} if (!treeLocked(t)) throw new End("stays", { why: "changed", words: "The git repository of a worktree in it can't be told to keep it." }); } };
  const no = (c: Pick<Compared, "differs" | "differsTotal">) => new End("stays", { why: "differs", names: c.differs.map((x) => x.path).slice(0, 20), namesTotal: c.differsTotal });
  const compare = (r: Rec, signal: AbortSignal, o: { sums: boolean; pick?: boolean }) => lasting(r, signal, () => d.work.compare({ ...with1(r, signal), folder: r.folder, version: r.version!, leave: r.leave, trees: r.worktrees, look: { id: r.id!, of: async () => (await d.look(r.folder, { signal })).id }, ...o }));
  /** the second copy's word, if it's about all that lies there in this hold */
  const wordIs = (r: Rec, h: Held) => !h.word || !h.read ? null : wordSays(h.word, d.keys, { site: d.origin, folder: r.volume!, hold: r.hold!, generation: r.copy!.generation, list: { ...r.list!, head: { sum: r.copy!.head, etag: r.copy!.etag } } });
  const good = (r: Rec, h: Held) => {
    const w = wordIs(r, h);
    if (typeof w === "string") d.log?.(`a folder put away: the second copy's word isn't taken (${w})`);
    return !!w && typeof w === "object";
  };
  const odd = new Set<string>(), OTHER_KEYS = "The second copy has other keys of your account than this computer knows. So the folder stays here.";
  /** Whether the keys in the second place are those that a browser opened the copy with, with nothing but browsers let in since, by this computer's own chain (chainSays). Every step that lets
   *  a folder go asks here. Where no answer is signed, there's no chain to compare */
  const keysSay = (r: Rec, h: Held): ReturnType<typeof chainSays> => {
    if (!d.signed) return "same";
    const w = wordIs(r, h), p = r.opened?.proof;
    if (!w || typeof w === "string") return "wait";
    if (!p || !isChainEnd({ seq: p.seq, head: p.chain })) return "again";
    const said = chainSays(w.chain, { seq: p.seq, head: p.chain }, d.chain?.() ?? null, p.at !== undefined && now() >= p.at && now() - p.at <= DAY);
    if (said === "other" && !odd.has(r.run)) { odd.add(r.run); d.log?.("a folder put away: the second place has another key chain of the account than this computer. The folder stays"); }
    // (waiting doesn't mend that, so the person is told where it has come that far; and no more once it's otherwise)
    if (r.final || r.held) { if (said === "other") { if (r.words !== OTHER_KEYS) set(r, { words: OTHER_KEYS }); } else if (r.words === OTHER_KEYS) set(r, { words: undefined }); }
    // (the same end, and another sealed row there: that's an older one, or one that's on its way)
    return said === "same" && (w.sealed.sum !== p.row || w.sealed.epoch !== p.epoch) ? "wait" : said;
  };
  const away = async (r: Rec, signal: AbortSignal) => {
    if (!r.final) {
      if (!r.hold) {
        await step(r, "save");
        await stands(r, signal);
        const l = await asItWas(r, signal);
        r.files = l.files; r.bytes = l.bytes;
        if (r.agreed?.includes("worktree")) r.worktrees = l.asks.find((a) => a.why === "worktree")?.paths.map((p) => (p === "." ? "" : p));
        if (!r.id32) set(r, { id32: randomBytes(16).toString("hex") });
        if (!r.sealed) { await until(r, signal, "waits", async () => (r.sealed ? null : waited(r))); late(r); await step(r, "save"); await asItWas(r, signal); }
        late(r);
        await firstProof(r, signal);
        // (it may have waited a day for a browser; and this may wait too, and somebody may work there by then)
        while (await stands(r, signal)) await asItWas(r, signal);
        late(r);
        if (!r.begun) set(r, { begun: true });
        for (let more = true; more; ) {
          const s = await lasting(r, signal, () => d.work.save({ ...with1(r, signal), folder: r.folder, leave: r.leave, trees: r.worktrees }));
          signal.throwIfAborted();
          more = !!s.more; set(r, { version: s.version });
        }
        await step(r, r.read ? "read" : "compare");
        const c = await compare(r, signal, { sums: !r.read, pick: true });
        r.compared = c.at;
        if (!c.same) throw no(c);
        // (what was read back is looked at in the store too)
        const by = r.read ? await compare(r, signal, { sums: true, pick: true }) : c;
        if (!by.same) throw no(by);
        const { head, keys } = by.store!;
        if (keys.length !== 1) throw new Error("the saved copy has another key than its own");
        set(r, { copy: { etag: head.etag, head: head.sum, key: keys[0], generation: by.generation!, picked: by.picked! }, list: undefined, fetched: undefined, second: undefined });
        await proven(r, signal);
        if (!r.read) {
          await step(r, "read");
          const s = await lasting(r, signal, () => d.work.sample({ ...with1(r, signal), folder: r.folder, version: r.version!, picked: r.copy!.picked.bring }));
          set(r, { fetched: s.bytes });
          if (!s.same) throw no({ differs: s.differs.map((path) => ({ path, why: "bytes" })), differsTotal: s.differs.length });
        }
        // (it may have waited for days)
        await asItWas(r, signal);
      }
      await step(r, "hold");
      if (!r.hold) {
        const trees = (!r.agreed?.includes("worktree") ? [] : (await asItWas(r, signal)).asks.find((a) => a.why === "worktree")?.paths ?? []).map((p) => treeOf(join(r.folder, p)));
        if (trees.some((t) => t === null)) throw new End("stays", { why: "changed" });
        // (written down first: whatever happens, this run's own locks go again when the folder stays)
        if (trees.length) { set(r, { trees: trees as string[], tied: true }); lockAll(r); }
        set(r, { hold: randomBytes(16).toString("hex") });
      }
      // (after a stop it's the same hold again, with the same yes)
      const word = r.signed?.word; if (d.stands && !word) throw noDays(undefined, RELOAD);
      named(r);
      for (let said; (said = await lasting(r, signal, () => d.site.hold(place(r), r.hold!, r.copy!.etag, word))); ) {
        if (said === "yes") throw noDays("The site doesn't know this yes, or it's more than a day old.");
        if (said === "days") throw noDays("For how long the folder can be opened after your plan's end isn't what you were told.");
        await reopened(r, signal); await step(r, "hold");
      }
      await asItWas(r, signal);
      // (from here on nothing in the store is changed or taken away: what lies there now is what the second copy's word has to be about)
      const l = await lasting(r, signal, () => d.work.list(with1(r, signal)));
      if (l.head.sum !== r.copy!.head || l.keys.join() !== r.copy!.key) throw new End("stays", { why: "differs", words: "What lies in the cloud isn't what it was when it was compared." });
      set(r, { list: { sum: l.sum, files: l.files, bytes: l.bytes } });
      for (let n = 1; ; n = Math.min(30, n * 2)) {
        // (nobody is told that the folder may go before there are two copies of it)
        let h: Held = { state: "none", word: null, read: null, sealed: null };
        const look = async () => { h = await lasting(r, signal, () => d.site.look(place(r), r.hold!)); if (h.state === "none") throw new End("stays", { why: "ended", words: "The site doesn't hold the copy any more." }); return good(r, h); };
        await until(r, signal, "waits", async () => ((await look()) && (!asShown(r, h.sealed) || !d.chain?.() || keysSay(r, h) !== "wait") ? null : "copy"));
        await asItWas(r, signal);
        await proven(r, signal, h.sealed);
        // (a browser that was removed since proves nothing any more. Before all is read again, and once more right before the end)
        // (and the one that said yes, also where the folder had begun: a save may take days)
        const by = await vouched(r), yes = await allowed(r);
        if (yes === false) throw noYes();
        if (by === null || yes === null) { set(r, { why: "offline" }); await nap(signal); continue; }
        if (r.why === "offline") set(r, { why: undefined });
        if (!by) { await reopened(r, signal); continue; }
        // (shown with another row than the site has: before all is read again for nothing)
        if (!(await look()) || !asShown(r, h.sealed)) { await nap(signal); continue; }
        // (…and the same keys in the second place: an account whose keys changed since would open nothing there)
        const keys = keysSay(r, h);
        if (keys === "other") throw new End("stays", { why: "changed", words: OTHER_KEYS });
        if (keys === "again") { await reopened(r, signal); continue; }
        if (keys === "wait") { set(r, { waits: "copy", state: "waits" }); await nap(signal); continue; }
        // (the disk's own bytes, all of them, and what lies in the store, with everything fetched anew. What's changed after this began ends it)
        await step(r, "again");
        const from = now(), c = await compare(r, signal, { sums: true }), took = now() - from;
        r.second = now();
        if (!c.same) throw no(c);
        if (c.store!.sum !== r.list!.sum) throw new End("stays", { why: "differs", words: "What lies in the cloud isn't what it was when it was compared." });
        r.compared = c.at;
        await asItWas(r, signal);
        await d.at?.("final");
        // (the site once more, right before: the hold, the word, and what the account keeps)
        if ((await vouched(r)) !== true || (await allowed(r)) !== true || !(await look()) || !asShown(r, h.sealed) || keysSay(r, h) !== "same") continue;
        named(r);
        lockAll(r);
        signal.throwIfAborted();
        // (from here on it isn't stopped any more: whether the site has it isn't known until it answers)
        let said: Awaited<ReturnType<typeof d.site.final>> | "lost";
        try { said = await d.site.final(place(r), r.hold!, h.read!, h.sealed!); } catch (e) { if (!d.passing(e)) throw e; said = "lost"; }
        if (said === "final") break;
        // (no answer, or a site that takes nothing now: it may have it as final or not. If it hasn't, all is compared again before it's asked again:
        // the line may have been gone for hours)
        if (said === "lost") {
          set(r, { why: "offline" });
          await nap(signal);
          await look();
          if (h.state === "final") { await finished(r, signal); break; }
        }
        if (said === "days") throw noDays("The site has no word on how long the folder can be opened after your plan's end.");
        if (said === "later") throw new End("stays", { why: "site" });
        if (said !== "wait" && said !== "lost") { await reopened(r, signal); continue; }
        if (said === "wait") set(r, { waits: "copy", state: "waits" });
        // (a large folder isn't read through again and again: where that took over a minute, four times as long is the least, up to two hours)
        await nap(signal, undefined, Math.max(n, took > 60_000 ? Math.min(7_200_000, 4 * took) / every : 0));
      }
      set(r, { final: true, ends: undefined });
    }
    over(r, "saved", { where: r.folder });
  };

  const first = (s: string) => s[0].toUpperCase() + s.slice(1);
  /** What was found otherwise when this version came back last */
  const oddOf = (id32: string, version?: string): (AwayOdd & { sum?: string }) | null => {
    const a = book.runs.find((x) => x.kind === "away" && x.id32 === id32);
    if (a) return a.odd?.version === version ? a.odd! : null;
    const b = book.runs.filter((x) => x.kind === "back" && x.id32 === id32 && x.version === version && (x.state === "back" || x.why === "differs")).at(-1);
    return b?.state === "stays" ? { names: b.names ?? [], total: b.namesTotal ?? 0, sum: b.differsSum } : null;
  };
  const shutOf = (id32: string) => book.runs.find((x) => x.kind === "away" && x.id32 === id32 && x.shutBy);
  const aboveNow = (id32: string, to: string): AwayAbove | null => {
    const r = book.runs.find((x) => x.kind === "away" && x.id32 === id32 && x.final && same(x.folder, to)), up = aboveOf(to);
    if (up && (!r?.up || sameAbove(up, r.up))) return null;
    return r?.up?.mount && !mounted(r.up.mount) ? "disk" : up ? "other" : "gone";
  };
  const barOf = (id32: string): AwayBar | null => {
    const r = book.runs.find((x) => x.kind === "away" && x.id32 === id32 && x.final), up = r && aboveOf(r.folder);
    if (r?.shutBy) return "kept";
    if (oddOf(id32, r?.version)) return "differs";
    if (!r?.up) return "unknown";
    const above = aboveNow(id32, r.folder); if (above || !up) return above ?? "gone";
    try { accessSync(up.path, constants.W_OK | constants.X_OK); return null; } catch { return "shut"; }
  };
  /** What the others have still to write here. `but`: for that one's turn, and then only those that have begun, as each is measured when its own turn comes */
  const due = (but: Rec | null) => book.runs.reduce((n, x) => n + (x === but || !OPEN.has(x.state) || x.ends || x.placed || x.got || (but && !x.box && !(x.kind === "away" && doing.has(x.run))) ? 0 : x.kind === "away" ? LISTS : Math.max(0, (x.bytes ?? 0) - (live.get(x.run)?.done ?? 0))), 0);
  /** Where the folder above lies now, if that's known: where it was, or renamed there. null: it was moved elsewhere, or its disk is away */
  const upNow = (up: Above): string | null => {
    const is = (p: string) => { try { return diskOf(p) === up.disk; } catch { return false; } };
    if (is(up.path)) return up.path;
    try { const d = dirname(up.path); for (const e of readdirSync(d, { withFileTypes: true })) if (e.isDirectory() && is(join(d, e.name))) return join(d, e.name); } catch {}
    return null;
  };
  /** …and what it had fetched goes, but for what's at its place. It's written down as long as it may be there */
  const unbox = async (r: Rec) => {
    if (closed || !(r.box || r.made) || OPEN.has(r.state)) return;
    // (it may be found later: it's looked for again at each start)
    const up = r.up ? upNow(r.up) : dirname(r.to!); if (up === null) return d.log?.("folders: the folder that one was being opened in isn't where it was, with what was fetched of it");
    const at = boxOf(up, r.run);
    try { if (r.box && lstatSync(at, { throwIfNoEntry: false })?.isDirectory()) await ownGoes(at); }
    catch (e) { d.log?.(`folders: what was fetched of one couldn't be removed: ${(e as NodeJS.ErrnoException).code ?? "error"}`); return; }
    // (the folders above that were made for it, as long as nothing lies in them)
    if (r.made && r.state !== "back" && under(up, r.made)) try { for (let d = up; under(d, r.made); d = dirname(d)) rmdirSync(d); } catch {}
    if (!closed) { delete r.box; delete r.made; write(); }
  };

  /** Cut off right after it was moved there: it's that very folder */
  const moved = (r: Rec) => { if (!r.moving || !r.up) return false; const at = join(r.up.path, basename(r.to!)), s = lstatSync(at, { throwIfNoEntry: false }); return !!s?.isDirectory() && diskOf(at) === r.moving.disk; };
  /** …where a no mustn't fail: a place that can't be looked at just now counts as not moved */
  const isThere = (r: Rec) => { try { return moved(r); } catch { return false; } };
  /** Cut off in the middle of that move, on a disk without a rename that never replaces: the empty folder that held the name for it, and nothing else */
  const halfPlaced = (at: string, m: NonNullable<Rec["moving"]>) => { const s = lstatSync(at, { throwIfNoEntry: false }); if (s?.isDirectory() && (s.mode & 0o7777) === 0o700 && m.at !== undefined && s.ctimeMs >= m.at && (!process.getuid || s.uid === process.getuid())) try { rmdirSync(at); } catch {} };
  /** Those being opened now, and those that wait for it, in the order in which they came; one that was cut off goes first, as part of it is here */
  const opening = new Set<Rec>(), next: Rec[] = [], ring = () => { if (next[0]) wakes.get(next[0].run)?.(); };
  const goesOn = (r: Rec) => { if (opening.delete(r)) ring(); };
  const turn = async (r: Rec, signal: AbortSignal) => {
    const mine = book.runs.indexOf(r), i = next.findIndex((x) => (r.begun ? !x.begun : !x.begun && book.runs.indexOf(x) > mine)); next.splice(i < 0 ? next.length : i, 0, r);
    try {
      for (;;) {
        signal.throwIfAborted(); halted(r);
        // (one that came before may not be in the line yet: it's let in first all the same. What waits for a browser holds up nobody)
        const first = r.begun || !book.runs.some((x) => x.kind === "back" && (x.begun || book.runs.indexOf(x) < book.runs.indexOf(r)) && !x.ends && x.password && OPEN.has(x.state) && !opening.has(x));
        if (first && next[0] === r && opening.size < AT_ONCE) { opening.add(r); return; }
        late(r);
        if (r.waits !== "turn") { set(r, { waits: "turn", state: "waits", tell: true }); void telling(r); }
        await nap(signal, r);
      }
    } finally { next.splice(next.indexOf(r), 1); ring(); }
  };
  /** A folder above that was made for it, and who can enter it as it's now: a Mac may hand rights down to it, and some disks keep none */
  const madeSays = async (r: Rec): Promise<string> => {
    try { if (!r.made || !lstatSync(r.made).isDirectory()) return ""; } catch { return ""; }
    const only = await (d.onlyOurs ?? onlyOurs)(r.made).catch(() => null);
    return `${r.made} wasn't there, so it was made for this. ${only ? "Only this account on the computer can enter it." : only === false ? "Others on this computer may be able to enter it too." : "Whether others on this computer can enter it couldn't be told."}`;
  };
  const isBack = async (r: Rec, words = "") => {
    const made = await madeSays(r); if (closed) return;
    // (git's first: an agent hears the first 300 signs)
    const all = [words, made].filter(Boolean).join(" "); over(r, "back", { where: r.to, ...(all ? { words: all } : {}), ...r.moving?.more });
  };
  const back = async (r: Rec, signal: AbortSignal) => {
    if (r.waits !== "turn") await step(r, "ask");
    await until(r, signal, "waits", async () => (r.password ? null : waited(r)));
    await turn(r, signal);
    if (r.state !== "running") await step(r, "ask");
    const taken = (words?: string) => new End("stays", { why: "taken", ...(words ? { words } : {}) });
    const asideOf = (at: string, m: Rec) => taken(`Something else lay there. It's beside it now, as ${basename(besideText(at, m.run))}.`);
    /** It may go there still: nothing lies at the place but our own text, and the folder above is the very one. Nobody is waited for in here, so that it's so at the next word too */
    const look = () => {
      halted(r); signal.throwIfAborted();
      if (r.by !== null && shutOf(r.id32!)) throw new End("stays", { why: "kept" });
      const bar = r.alone ? barOf(r.id32!) : null, up = aboveOf(r.to!);
      if (bar) throw taken(first(barSays(bar)));
      if (!up) throw taken("The folder that it was to go into isn't there.");
      if ((r.disk && up.disk !== r.disk) || (r.up && !sameAbove(up, r.up))) throw taken("The folder that it was to go into is another one now.");
      // (its turn has come: what's otherwise there is what the yes named, and nothing else. One that was made for it is what the yes named)
      if (!r.up && !r.alone && !r.made && aboveNow(r.id32!, r.to!) !== (r.above ?? null)) throw taken("The folder that it was to go into is another one than when the person said yes. Look again.");
      if (!r.up) set(r, { up });
      const at = join(up.path, basename(r.to!)), text = textOf(r), box = boxOf(up.path, r.run);
      if (r.moving && !r.placed) halfPlaced(at, r.moving);
      const there = text ? atPlace(at, text.text!) : lstatSync(at, { throwIfNoEntry: false }) ? "other" : "nothing", empty = there === "other" && !r.alone && lstatSync(at).isDirectory() && !readdirSync(at).length;
      if (there === "other" && !empty) throw taken();
      if (text && inTheWay(at, text.text!, text.run)) throw asideOf(at, text);
      return { up: up.path, at, text: there === "ours" ? text : undefined, empty, box, it: join(box, basename(r.to!)) };
    };
    if (!r.placed && moved(r)) set(r, { placed: true });
    if (!r.placed) {
      late(r);
      // (the yes named that there's none)
      if (!r.up && !r.alone && (r.above === "gone" || r.above === "disk") && !existsSync(dirname(r.to!))) {
        halted(r);
        try { const made = mkdirSync(dirname(r.to!), { recursive: true, mode: 0o700 }); if (made) set(r, { made: realpathSync(made) }); }
        catch (e) { throw new End("stays", { why: "disk", words: `The folder that it was to go into can't be made: ${(e as NodeJS.ErrnoException).code ?? "error"}.` }); }
      }
      let p = look();
      /** …as it is now, with what others still have to write */
      const leaves = () => {
        if (!d.disk) return;
        const k = d.disk(p.up); if (!k) throw new End("stays", { why: "disk", words: "How much room this disk has can't be told now." });
        const others = due(r), need = r.bytes ?? 0;
        if (!r.begun && k.free - need < k.line + others) throw new End("stays", { why: "disk", words: `It needs ${sizeText(need)}, ${sizeText(k.free)} are free on this disk, and ${sizeText(k.line)} of that have to stay free.${others && k.free - need >= k.line ? " Others are being opened or closed here now." : ""}` });
        return k.line + others;
      };
      leaves();
      let goOn = !!r.begun;
      // (written down before it's made. By this name nobody else's can be there)
      if (!r.box) set(r, { box: true });
      try { mkdirSync(p.box, { mode: 0o700 }); if (r.got) set(r, { got: undefined }); }
      catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code !== "EEXIST" || !lstatSync(p.box).isDirectory()) throw new End("stays", code === "EEXIST" ? { why: "taken" } : { why: "disk", words: diskFailure(e) ? `the disk: ${code}` : "Nothing can be written to the folder that it was to go into." });
      }
      chmodSync(p.box, 0o700);
      if (!r.begun) set(r, { begun: true });
      await step(r, "fetch");
      const said = await lasting(r, signal, () => { const on = goOn; goOn = true; return d.work.back({ ...with1(r, signal), to: p.it, at: p.at, version: r.version!, goOn: on, leaves: leaves() }); });
      set(r, { got: true });
      await d.at?.("compared");
      const c = await lasting(r, signal, () => d.work.compare({ ...with1(r, signal), folder: p.it, version: r.version!, leave: [], sums: true }));
      const more: Partial<AwayRun> = c.same ? {} : { why: "differs", names: c.differs.map((x) => x.path).slice(0, 20), namesTotal: c.differsTotal }, all = c.differsSum, was = oddOf(r.id32!, r.version);
      const away = book.runs.find((x) => x.kind === "away" && x.id32 === r.id32), odd = c.same ? undefined : { version: r.version!, names: more.names!, total: c.differsTotal, ...(all ? { sum: all } : {}) };
      if (away && (odd || away.odd)) set(away, { odd });
      // (the person's word is for what they saw: no more than that may be otherwise. Where not all names were shown, just those again)
      const known = !!was && (c.differsTotal <= was.names.length ? more.names!.every((n) => was.names.includes(n)) : c.differsTotal === was.total && all !== undefined && all === was.sum);
      if (!c.same && !(r.anyway && known)) throw new End("stays", { ...more, ...(all ? { differsSum: all } : {}) } as Partial<Rec>);
      await d.at?.("place");
      p = look();
      // (one that may not be written can't be moved into another folder: its rights come back after)
      const mode = lstatSync(p.it).mode & 0o7777;
      if ((mode & 0o700) !== 0o700) chmodSync(p.it, mode | 0o700);
      set(r, { moving: { disk: diskOf(p.it), mode, more, at: Date.now() - 50 }, ...(said?.trees?.length ? { git: said.trees } : {}), ...(p.text ? { cleared: true } : {}) });
      const gone = p.text && clearPlace(p.at, p.text.text!, p.text.run);
      if (gone === "aside") throw asideOf(p.at, p.text!);
      if (gone === "other") throw taken();
      // (never anything but an empty one)
      if (p.empty) try { rmdirSync(p.at); } catch { throw taken(); }
      try { moveNoReplace(p.it, p.at); } catch (e) { if (e instanceof FsError && e.reason === "exists") throw taken(); throw e; }
      set(r, { placed: true });
    }
    const at = join(r.up!.path, basename(r.to!));
    await d.at?.("placed");
    try { if ((lstatSync(at).mode & 0o7777) !== r.moving!.mode) chmodSync(at, r.moving!.mode); settleFolder(r.up!.path); } catch {}
    // (git worktrees in it: most repositories know theirs still)
    const left = (r.git ?? []).filter((t) => treeOf(join(at, t.path)) !== t.at);
    let words: string | undefined;
    if (left.length && d.work.known) {
      await step(r, "links");
      for (let n = 1; ; n++) try { words = (await d.work.known({ ...with1(r, signal), to: at, version: r.version! }))?.words; break; }
      catch (e) {
        if (closed) return;
        if (n < 3 && d.passing(e)) { await nap(new AbortController().signal); continue; }
        words = "All its files are back, but git may not know a worktree in it any more: what the copy has of it couldn't be fetched."; break;
      }
    }
    await isBack(r, words);
  };

  // (when it was last found so: the site has it as final, the second copy has this very version, and the account keeps what a browser of its own has shown to open it)
  const sure = new Map<string, number>();
  /** This host's own note says final. A site whose store was put back from a copy may have the mark as it was before: it's never taken back for
   *  that, it's asked for again */
  const again = async (r: Rec, keep: boolean, last = false): Promise<boolean> => {
    if (!names(r)) { d.log?.("a folder put away: the signed yes doesn't name it"); return false; }
    if (!last && r.opened && !asks.has(r.run) && now() - (sure.get(r.run) ?? -Infinity) < SURE) return true;
    for (;;) try {
      if (closed) return false;
      // (the browser first, so that the site's word is the last)
      const was = r.opened, by = was ? await vouched(r) : false;
      if (by === null) { if (!keep) return false; await Bun.sleep(every); continue; }
      const h = await d.site.look(place(r), r.hold!), keys = good(r, h) ? keysSay(r, h) : "wait", word = keys === "same";
      // (a browser has shown it meanwhile: that isn't what was looked at)
      if (r.opened !== was) continue;
      if (h.state === "none") { d.log?.("a folder put away: the site has no such hold"); return false; }
      // (what the account keeps now is another than what a browser has shown, or none: also before a mark is made final again)
      if (!by || !asShown(r, h.sealed) || keys === "again") { lapsed(r); if (!keep || h.state === "final" || !asks.has(r.run)) return false; await Bun.sleep(every); continue; }
      if (h.state === "begun" && (!word || (await d.site.final(place(r), r.hold!, h.read!, h.sealed!)) !== "final")) { if (!keep) return false; await Bun.sleep(every); continue; }
      if (!word) return false;
      sure.set(r.run, now());
      return true;
    }
    catch (e) { if (!keep || !d.passing(e)) { d.log?.(`a folder put away: the site didn't say that it's held: ${d.said(e).words}`); return false; } await Bun.sleep(every); }
  };

  const run = async (r: Rec) => {
    // (it was over before its turn came)
    if (closed || (!OPEN.has(r.state) && !r.hold)) { stops.delete(r.run); return; }
    doing.add(r.run);
    const stop = stops.get(r.run) ?? new AbortController(); stops.set(r.run, stop);
    let end: End;
    if (r.ends) end = new End(r.ends.state, r.ends.more);
    else try { await (r.kind === "away" ? away : back)(r, stop.signal); return; }
    catch (e) {
      if (r.ends) end = new End((r.ends as NonNullable<Rec["ends"]>).state, (r.ends as NonNullable<Rec["ends"]>).more);
      else if (e instanceof End) end = e;
      else if (stop.signal.aborted) end = new End("stays", { why: "stop" });
      else { const s = d.said(e); d.log?.(`a folder ${r.kind === "away" ? "put away" : "brought back"}: ${s.words}`); end = new End("stays", { why: s.why, words: s.words, ...(s.names?.length ? { names: s.names.slice(0, 20), namesTotal: s.names.length } : {}) }); }
    } finally { doing.delete(r.run); wakes.delete(r.run); if (stops.get(r.run) === stop) stops.delete(r.run); live.delete(r.run); }
    // (this host ends: nothing is taken back, and the next one goes on from what's written down)
    if (closed) return;
    // (it's at its place)
    if (r.placed) { await isBack(r); return; }
    // (final: it's saved whatever happens after)
    if (r.final) { over(r, "saved", { where: r.folder }); return; }
    if (r.hold) {
      // (the mark goes first, however long that takes: while it's there the copy takes no save)
      const none = new AbortController().signal;
      set(r, { why: end.more.why, ends: { state: end.state, more: end.more } });
      try {
        // (its answer was lost)
        if ((await lasting(r, none, () => d.site.takeBack(place(r), r.hold!))) === "final") { set(r, { held: true }); await finished(r, none); set(r, { final: true, ...(r.ends?.more.why === "stop" ? { late: true } : {}), ends: undefined, held: undefined }); over(r, "saved", { where: r.folder }); return; }
      }
      catch (e) {
        // (the site has no such hold any more)
        if (e instanceof End && e.more.why === "ended") { over(r, "stays", { ...e.more, hold: undefined, ends: undefined, held: undefined }); return; }
        over(r, "unclear", { words: e instanceof End ? e.more.words : d.said(e).words }); return;
      }
      // (in one with its end: cut off in between, it would go on as if nobody had stopped it)
      over(r, end.state, { ...end.more, hold: undefined, ends: undefined }); return;
    }
    // (what was fetched can't be taken away then)
    if (r.kind === "back" && r.box && r.up && upNow(r.up) === null) end = new End(end.state, { ...end.more, words: `${end.more.words ?? "It wasn't opened."} What was fetched of it lies in the folder that isn't at its place any more, in a hidden one named ${basename(boxOf("/", r.run))}: that one is of no use, and may be removed.` });
    over(r, end.state, end.more);
  };
  const backs = new Set<Promise<void>>();
  /** One after the other; one that only waits lets the next go first */
  const begin = (r: Rec) => { if (!stops.has(r.run)) stops.set(r.run, new AbortController());
    // (an opening waits for no closing, which may take days. What it had fetched is gone before the next one is measured)
    if (r.kind === "back") { const it = run(r).then(() => unbox(r)).catch((e) => d.log?.(`folders put away: ${(e as Error).message}`)).finally(() => { backs.delete(it); goesOn(r); }); backs.add(it); return; }
    line = line.then(() => Promise.race([run(r), new Promise<void>((done) => { const t = setInterval(() => { if (r.state !== "running") { clearInterval(t); done(); } }, Math.min(every, 1000)); })])).catch((e) => d.log?.(`folders put away: ${(e as Error).message}`)); };
  /** (each folder once, by the last run that holds it) */
  const listed = async (): Promise<(AwayFolder & { leave?: string[] })[]> => d.site.list ? d.site.list() : book.runs.filter((r) => r.kind === "away" && r.hold && r.version && r.id32)
    .map((r) => ({ folder: r.id32!, name: basename(r.folder), computer: d.host, here: lies(r.folder), files: r.files ?? 0, bytes: r.bytes ?? 0, at: r.compared ?? r.at, version: r.version!, state: r.final ? "final" as const : "begun" as const }));
  /** It's to end like this, and goes on no more */
  const endIt = (r: Rec, more: Partial<AwayRun>) => {
    // (written down first: it stays a no when the host starts again, wherever it was)
    if (!r.ends) set(r, { ends: { state: "stays", more } });
    stops.get(r.run)?.abort(new Error("stopped"));
    // (its turn hasn't come, and there's nothing to take back)
    if (!doing.has(r.run) && !r.hold) over(r, r.ends!.state, r.ends!.more);
  };
  const find = (run: string) => book.runs.find((r) => r.run === run) ?? null;
  const add = (r: Omit<Rec, "run" | "at" | "state">, waits?: AwayWaits): Rec => { const x: Rec = { ...r, run: randomBytes(8).toString("hex"), at: now(), ...(waits ? { state: "waits", waits } : { state: "running" }) }; x.yes = Math.min(x.yes ?? x.at, x.at); book.runs.push(x); write(); begin(x); return x; };

  /** One that this computer put away, so it has what opens it */
  const opens = (folder: string): Rec => {
    if (d.halted?.()) throw new Error("Everything on this computer is stopped.");
    const r = book.runs.find((x) => x.kind === "away" && x.id32 === folder && x.final && x.password && x.version);
    if (!r) throw new Error("This computer didn't put that folder away, so it can't read its copy. Bring the folder back, or ask on the computer that did.");
    return r;
  };
  return {
    async awayLook(path, o = {}) { known(); const l = await d.look(path, o); return { ...l, ...(await d.room(l)) }; },
    awayBegun: (key) => book.runs.some((r) => r.key === key),
    async awayPut(o) {
      const had = o.key ? book.runs.find((r) => r.key === o.key) : undefined;
      if (had && !same(had.folder, o.path)) throw new Error("That yes was for another folder.");
      if (had) return { run: had.run };
      known();
      const other = book.runs.find((r) => (r.kind === "away" ? OPEN.has(r.state) || (r.hold && r.state !== "stays" && !r.again) : OPEN.has(r.state)) && [r.folder, r.to].some((f) => f && (f === r.to || lies(f)) && (under(f, o.path) || under(o.path, f))));
      if (other) throw new Error(under(other.folder, o.path) && under(o.path, other.folder) ? "That folder is put away already, or on its way." : "A folder in it, or the one that it's in, is put away already, or on its way.");
      return { run: add({ kind: "away", folder: o.path, by: o.by, key: o.key, disk: o.disk, id: o.id, leave: [...o.leave], agreed: [...o.agreed], ...(o.signed ? { signed: { by: o.signed.by, of: o.signed.of, ...(o.signed.word ? { word: structuredClone(o.signed.word) } : {}) } } : {}), ...(o.yes === undefined ? {} : { yes: o.yes }), ...(o.read ? { read: true } : {}), ...(o.gently ? { gently: true } : {}) }).run };
    },
    async awayBack(o) {
      const had = o.key ? book.runs.find((r) => r.key === o.key) : undefined;
      if (had) return { run: had.run, ...(had.waits ? { waits: had.waits } : {}) };
      const shutThen = shutOf(o.folder)?.shutBy, f = (await listed()).find((x) => x.folder === o.folder);
      if (!f) throw new Error("There's no such folder put away.");
      const odd = oddOf(f.folder, o.version ?? f.version), bar = o.alone ? barOf(f.folder) : odd && o.by !== null ? "differs" : null;
      if (bar) throw new Error(first(barSays(bar)));
      const above = o.alone ? null : aboveNow(f.folder, o.to);
      if (above !== (o.above ?? null)) throw new Error(above ? `${first(BARS[above])}. That has to be agreed to first.` : "The folder that it goes into is another one than a moment ago. Look again.");
      if (o.anyway && !odd) throw new Error("It hasn't come back otherwise than it was saved.");
      if (book.runs.some((r) => r.kind === "away" && OPEN.has(r.state) && !same(r.folder, o.to) && under(o.to, r.folder))) throw new Error("The folder that it was to go into is being put away.");
      if (book.runs.some((r) => r.kind === "back" && OPEN.has(r.state) && r.to && (under(r.to, o.to) || under(o.to, r.to)))) throw new Error("Another folder is being brought back there.");
      // (one that this very computer put away: it has what opens it)
      const own = book.runs.find((r) => r.kind === "away" && r.id32 === f.folder && r.final);
      if (own?.tied && !same(own.folder, o.to)) throw new Error(`There's a git worktree in it, and its repository looks for it only where it was: ${own.folder}`);
      // (the person's own yes: it's theirs to open. What they said after it stands)
      const shut = shutOf(f.folder); if (shut && shut.shutBy === shutThen) set(shut, { shutBy: undefined });
      // (counted before it's added: told with the answer, and not once more)
      const waits = own && book.runs.filter((x) => x.kind === "back" && OPEN.has(x.state) && x.password && !x.ends).length >= AT_ONCE ? "turn" as const : undefined;
      const run = add({ kind: "back", folder: o.folder, id32: f.folder, ...(own ? { volume: own.volume, grant: own.grant, password: own.password } : {}), to: o.to, version: o.version ?? f.version, files: f.files, bytes: f.bytes, by: o.by, key: o.key, disk: o.disk, leave: [], ...(o.alone ? { alone: true } : {}), ...(o.anyway ? { anyway: true } : {}), ...(above ? { above } : {}), ...(o.gently ? { gently: true } : {}) }, waits).run;
      return { run, ...(own ? waits ? { waits } : {} : { waits: "browser" as const }) };
    },
    awayStatus(run) { const r = find(run); return r && shown(r); },
    async awayStop(run) { const r = find(run); if (!r) return;
      // (this host was cut off right after it was moved there: it's there)
      if (r.kind === "back" && OPEN.has(r.state) && !r.placed && isThere(r)) set(r, { placed: true });
      // (too late: it's said to be so)
      if (r.placed || (r.kind === "away" && (r.final || r.state === "saved"))) { set(r, { late: true }); return; }
      if (!OPEN.has(r.state)) return;
      endIt(r, { why: "stop" }); },
    awayHalt() { for (const r of book.runs) if (r.kind === "back" && OPEN.has(r.state) && !r.placed && !isThere(r)) endIt(r, { why: "ended" }); },
    awayBusy() { return [...new Set(book.runs.filter((r) => r.id32 && (OPEN.has(r.state) || !!r.hold)).map((r) => r.id32!))]; },
    awayLeave(folder, on) {
      const a = book.runs.find((x) => x.kind === "away" && x.id32 === folder && x.final); if (!a) return false;
      if (on !== !!a.shutBy) set(a, { shutBy: on ? now() : undefined });
      if (on) for (const r of book.runs) if (r.kind === "back" && r.id32 === folder && r.by !== null && OPEN.has(r.state) && !r.placed && !isThere(r)) endIt(r, { why: "kept" });
      return true;
    },
    async awayList() {
      return (await listed()).map(({ leave: _, ...f }) => { const r = book.runs.find((x) => x.kind === "away" && x.id32 === f.folder); const odd = oddOf(f.folder, f.version), g: AwayFolder = { ...f, ...(odd ? { odd: { names: odd.names, total: odd.total } } : {}), ...(r?.shutBy ? { kept: true as const } : {}) }; return r ? { ...g, name: basename(r.folder), here: lies(r.folder) } : g; });
    },
    awayComing: () => book.runs.filter((r) => r.kind === "back" && OPEN.has(r.state)).map((r) => r.run),
    async awayPlan(folder) { const r = book.runs.find((x) => x.kind === "away" && x.id32 === folder && x.final && x.hold); try { return r ? (await d.site.look(place(r), r.hold!)).plan ?? null : null; } catch { return null; } },
    awayBar: barOf, awayAbove: aboveNow, awayDue: () => due(null),
    onEnd(h) { heard = h; for (const r of book.runs) if (r.tell) void telling(r); },
    goOn() {
      // (a stop came before what it had fetched was taken away)
      for (const r of book.runs) if (r.kind === "back" && !OPEN.has(r.state)) void unbox(r);
      for (const r of book.runs) if (r.kind === "away" && r.text) tidyPlace(r.folder, r.text, r.run);
      // (cut off between its end and this)
      for (const r of book.runs) if (r.kind === "away" && (r.state === "stays" || r.again)) unlockAll(r);
      for (const r of book.runs) if (OPEN.has(r.state) || (r.kind === "away" && r.hold && !r.final)) begin(r);
      // (each is looked at once before any is waited for: one whose browser is gone keeps no other from being asked for)
      void (async () => { for (const r of book.runs.filter((x) => x.kind === "away" && x.final && x.state === "saved")) if (!(await again(r, false))) void again(r, true); })();
    },
    async awayNames(folder, o = {}) {
      const r = opens(folder);
      return d.work.names!({ ...with1(r, o.signal ?? new AbortController().signal), tell: () => {}, version: r.version!, find: o.find, after: o.after, most: Math.min(Math.max(1, o.most ?? 200), 5000) });
    },
    async awayFile(o) {
      const r = opens(o.folder);
      await d.work.file!({ ...with1(r, o.signal ?? new AbortController().signal), tell: o.tell ?? (() => {}), version: r.version!, file: o.file, to: o.to });
    },
    async awayPlace(run, words) {
      const r = find(run);
      if (!r || r.kind !== "away" || !r.final || r.state === "stays" || r.again) return "no";
      // (it's on its way back there)
      if (book.runs.some((x) => x.kind === "back" && OPEN.has(x.state) && same(x.to!, r.folder))) return "no";
      if (lies(r.folder)) { try { return lstatSync(r.folder).isDirectory() ? "here" : "taken"; } catch { return "no"; } }
      // (written down first: it's ours by that)
      if (!r.text) set(r, { text: placeText({ ...words, at: now(), bytes: r.bytes ?? 0, files: r.files ?? 0 }) });
      try { return putPlace(r.folder, r.text!, r.run); } catch (e) { d.log?.(`folders: no text where a folder was: ${(e as NodeJS.ErrnoException).code ?? "error"}`); return "no"; }
    },
    awayLies(folder, at) {
      const r = book.runs.find((x) => x.kind === "away" && x.id32 === folder && x.final);
      if (!r || (at !== undefined && !same(at, r.folder))) return "none";
      const l = atPlace(r.folder, r.text ?? "");
      if (l !== "other") return l === "nothing" ? l : r.text ? "closed" : "other";
      try { return lstatSync(r.folder).isDirectory() ? "folder" : "other"; } catch { return "other"; }
    },
    async awayStill(run, last) {
      const r = find(run);
      if (!r || r.state !== "saved" || !lies(r.folder)) return "gone";
      // (a look that can't be had counts as changed)
      if (!(await d.look(r.folder, {}).then((l) => l.id === r.id, () => false))) return "changed";
      // (somebody unlocked it: git may forget it once the folder is gone)
      if (r.trees?.some((t) => !treeLocked(t))) return "unsure";
      return (await again(r, false, last)) ? "here" : "unsure";
    },
    awayNeeds: allNeeds,
    onNeeds(changed) { needs = changed; needy = JSON.stringify(allNeeds()); },
    async awayStore(run, o) {
      const r = find(run), done = () => new Error("Another of your browsers has done that already.");
      if (!r || r.kind !== "away" || !OPEN.has(r.state) || r.ends || !r.id32) throw new Error("That folder isn't waiting for this any more.");
      if (r.sealed ? r.volume !== o.volume || r.grant !== o.grant : r.volume && r.volume !== o.volume) throw done();
      // (one that was cut off before it had sealed it: the same place, by the grant that counts now)
      if (!r.sealed) set(r, { volume: o.volume, grant: o.grant, password: r.password ?? randomBytes(32).toString("base64url") });
      return { password: r.password! };
    },
    async awaySealed(run, volume) {
      const r = find(run);
      if (!r || r.kind !== "away" || !r.password || r.volume !== volume) throw new Error("That folder has another place, or none yet.");
      if (r.sealed) return;
      if (!OPEN.has(r.state) || r.ends) throw new Error("That folder isn't waiting for this any more.");
      set(r, { sealed: true }); wakes.get(run)?.();
    },
    async awayOpened(run, w) {
      const r = find(run), q = asks.get(run), number = q?.what === "open" ? q.number : undefined;
      if (!r || !r.copy || d.signed) throw new Error("That folder isn't waiting for this any more.");
      const had = r.opened;
      if (!number || (r.ends && !r.held)) { if (had && !("no" in w) && w.head === had.head && w.key === had.key && w.row === had.row) return; throw new Error("That folder isn't waiting for this any more."); }
      if ("no" in w) {
        // (any other may be so in this one browser, or just now: another may still do it)
        if (w.no === "password") noPassword(r);
        return;
      }
      const sums = r.copy.picked.open.map(({ size, sha256 }) => ({ size, sha256 }));
      if (w.volume !== r.volume || w.snapshot !== r.version || w.head !== r.copy.head || w.key !== r.copy.key || w.row === "-" || JSON.stringify(w.sums.map(({ size, sha256 }) => ({ size, sha256 }))) !== JSON.stringify(sums)) throw new Error("What that browser opened isn't this copy.");
      if (!(await provesOpened(w.proof, r.password!, number, { host: d.host, volume: r.volume!, snapshot: r.version!, head: r.copy.head, key: r.copy.key, row: w.row, sums }))) throw new Error("That browser didn't show that it has what opens this copy.");
      // (the first that's right counts)
      if (asks.get(run)?.number !== number || r.opened) { if (r.opened && (r.opened.row === w.row)) return; throw new Error("Another of your browsers has done that already."); }
      shownNow(r, { head: w.head, key: w.key, row: w.row });
    },
    async awayProved(run, w) {
      const r = find(run), q = asks.get(run), over = () => new Error("That folder isn't waiting for this any more.");
      const same = (r: Rec, w: AwayProved) => r.opened?.row === w.row && r.opened.epoch === w.epoch && r.opened.proof?.seq === w.seq && r.opened.proof.chain === w.chain;
      if (!r || !r.first || !d.signed) throw over();
      if (q?.what !== "prove" || (r.ends && !r.held)) { if (!("no" in w) && same(r, w)) return; throw over(); }
      if ("no" in w) {
        if (w.no === "password") noPassword(r);
        return;
      }
      // (by what this computer knows itself: what it saved, and what it put in it)
      const is = q.again ? { snapshot: r.version!, head: r.copy!.head, key: r.copy!.key, value: q.again.sha256 } : { snapshot: r.first.version!, head: r.first.head!, key: r.first.key!, value: r.first.value };
      if (w.volume !== r.volume || w.snapshot !== is.snapshot || w.head !== is.head || w.key !== is.key || w.value !== is.value) throw new Error("What that browser opened isn't this copy.");
      const signed = { ...is, host: d.host, volume: r.volume!, epoch: w.epoch, seq: w.seq, chain: w.chain, row: w.row, number: q.number, signer: w.signer, ...(q.again ? { again: true as const } : {}) }, by = await d.signed((account) => provedText({ ...signed, account }), w.sig, signed);
      if (by === null) throw new Error("Whether that browser is one of your account's can't be told now.");
      if (!by) throw new Error("That browser isn't one of your account's, or it signed something else.");
      // (an older end is taken: it's asked once more before anything is final. Another chain never)
      const own = d.chain?.() ?? null, has = own?.hashes[w.seq - own.base];
      if (has !== undefined && has !== w.chain) throw new AwayNo("That browser has another key chain of your account than this computer.", "chain");
      if (asks.get(run) !== q || r.opened) { if (same(r, w)) return; throw new Error("Another of your browsers has done that already."); }
      shownNow(r, { head: w.head, key: w.key, row: w.row, epoch: w.epoch, proof: { ...signed, sig: w.sig, at: now() } });
    },
    async awayRead(run, o) {
      const r = find(run);
      if (!r || r.kind !== "back") throw new Error("That folder isn't waiting for this any more.");
      if (r.password) { if (r.volume === o.volume && r.password === o.password) return; throw new Error("Another of your browsers has done that already."); }
      if (!OPEN.has(r.state) || r.ends) throw new Error("That folder isn't waiting for this any more.");
      set(r, { volume: o.volume, grant: o.grant, password: o.password }); wakes.get(run)?.();
    },
    async awayKeep(run) {
      const r = find(run);
      if (!r || r.kind !== "away" || !(r.state === "saved" || (r.state === "stays" && r.final))) throw new Error("That folder isn't one that's held in the cloud and still here.");
      // (the copy that's held stays held: only the person ends that, on the page)
      if (r.state === "saved") over(r, "stays");
      return d.keeps(r.folder);
    },
    async awaySet(run, o) { const r = find(run); if (!r) throw new Error("There's no such folder on its way."); set(r, { gently: o.gently || undefined }); if (stops.has(run)) d.work.gently?.(o.gently); },
    close() { closed = true; for (const s of stops.values()) s.abort(new Error("Sagebrush ends")); },
    atRest: () => { const open = new Set(book.runs.filter((r) => OPEN.has(r.state)).map((r) => r.volume)); return book.runs.filter((r) => r.kind === "away" && r.final && r.volume && r.grant && !open.has(r.volume)).reverse().map((r) => ({ volume: r.volume!, grant: r.grant! })); },
    async quiet() { await line; while (backs.size) await Promise.all(backs); },
  };
}
