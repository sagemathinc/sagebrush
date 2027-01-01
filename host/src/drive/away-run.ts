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
import { existsSync, lstatSync, readdirSync, realpathSync, rmdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { under } from "../files/place.ts";
import { readState, writeState, type StateFormat } from "../state-file.ts";
import type { AskWhy, AwayCalls, AwayFolder, AwayNeed, AwayRun, AwayWaits, AwayWhy } from "./away.ts";
import type { Compared, Picked } from "./away-compare.ts";
import type { AwayNames } from "./away-names.ts";
import { atPlace, besideText, clearPlace, placeText, putPlace, tidyPlace } from "./away-place.ts";
import type { Sampled } from "./away-sample.ts";
import type { StoreList } from "./away-store.ts";
import { wordNo } from "./away-word.ts";
import { provesOpened } from "./opened-proof.ts";
import { provedText } from "./signed-proof.ts";
import { diskOf, mayGo, type AwayLook } from "./away-look.ts";
import { lockTree, treeLocked, treeOf, unlockTree } from "./away-tree.ts";

type Tell = (done: number, of: number) => void;
/** A folder's own store. `folder`: its id at the site, 32 hex digits, which this host made up; the grant and the password are nowhere but in this host's record */
export type Place = { folder: string; volume: string; grant: string; password: string };
/** What the site says of a hold. none: there's no such one. `word`: the second copy's signed bytes; `read`: the sum of the reading that it's about; `sealed`:
 *  what the account keeps of the password now, its count and its sum, null where it keeps none */
export type Sealed = { epoch: number; sum: string };
export type Held = { state: "begun" | "final" | "none"; word: Uint8Array | null; read: string | null; sealed: Sealed | null };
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
  /** this host's id, the site's address, and the second copy's public keys, two at most */
  host: string; origin: string; keys: KeyObject[];
  /** Whether that very browser of the account's, as its list is now, signed this, in the epoch that the list is in now; null: it can't be told now. With it the proof comes before the save, and none
   *  is needed at the end unless the keys change; without it a browser is asked to open the copy at the end */
  signed?: (text: (account: string) => string, sig: string, by: { signer: string; epoch: number }) => Promise<boolean | null>;
  /** whether the account's list can ever be asked from here. It can't without a sign-in at the site: a folder isn't even looked at then, as no
   *  browser's word on the copy could be checked */
  knows?: () => boolean;
  /** Whether the browser that signed the yes is one of that account's still, and may have things run here, by the account's list as it is now. It's asked
   *  right before each folder begins. false only where the list says so; null: it can't be told now, and the folder waits */
  stands?: (signed: { by: string; of: string }) => Promise<boolean | null>;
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
    /** `goOn`: into what this very bringing back had begun to fill */
    back(o: Common & { to: string; version: string; goOn: boolean }): Promise<{ words?: string } | void>;
    /** the names in the copy, and one file of it, put at `to` where nothing lies; the folder isn't brought back */
    names?(o: Common & { version: string; find?: string; after?: string; most: number }): Promise<AwayNames>;
    file?(o: Common & { version: string; file: string; to: string }): Promise<void>;
    /** the run is over: what was kept here for the sending isn't needed any more */
    tidy?(folder: string): void;
    /** what runs now leaves room for others on the line from here on */
    gently?(on: boolean): void;
  };
  site: {
    /** `etag`: of the HEAD that was compared. Another there by now: it throws */
    /** unsealed: nothing that the account keeps opens the copy now. A browser of the person's has to show that again */
    hold(p: Place, id: string, etag: string): Promise<void | "unsealed">;
    /** wait: not now (the second copy is behind, the site was put back from an earlier time, a write isn't settled). After "final" the person alone
     *  ends it. Asked again with the same id it's the same, and a mark that came back from an older copy as only begun is final again */
    /** later: this site can't hold folders yet: the hold is taken back at once, as the copy takes no save while it's there.
     *  `sealed`: as the site said it, and as a browser showed that it opens the copy. sealed: it's another now. unsealed: there's none. After these the store
     *  may have it as final already: it isn't final here before the site says so */
    final(p: Place, id: string, read: string, sealed: Sealed): Promise<"final" | "wait" | "sealed" | "unsealed" | "later">;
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
  opened?: { head: string; key: string; row: string; /** …by a proof that was signed: it's about the place and what opens it, whatever is saved there after */ epoch?: number; /** what was signed, to be asked about again before the end */ proof?: Omit<Parameters<typeof provedText>[0], "account"> & { sig: string } };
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
  signed?: { by: string; of: string };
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
  /** to be told, and not confirmed yet */
  tell?: boolean;
};
type Book = { runs: Rec[] };
const FORMAT: StateFormat<Book> = {
  name: "folders put away", version: 1, initial: () => ({ runs: [] }),
  check(d) { const b = d as Book; if (!Array.isArray(b?.runs) || !b.runs.every((r) => typeof r?.run === "string" && (r.kind === "away" || r.kind === "back") && typeof r.folder === "string" && typeof r.state === "string" && Array.isArray(r.leave))) throw new Error("the runs"); return b; },
};
const KEPT = 200, SURE = 20_000, DAY = 24 * 3_600_000, OPEN = new Set(["running", "waits"]);
/** The same place, by its folder's real path: it may be gone itself */
const same = (a: string, b: string) => { const at = (p: string) => { try { return join(realpathSync(dirname(p)), basename(p)); } catch { return p; } }; return at(a) === at(b); };
/** The end of a run that isn't a failure of the program's */
class End extends Error { constructor(readonly state: AwayRun["state"], readonly more: Partial<AwayRun> = {}) { super("the end"); } }

export type AwayHost = AwayCalls & {
  /** what was under way when the host stopped goes on; called once, after onEnd */
  goOn(): void;
  /** this host ends: from here on nothing more is written down or told, so what was under way goes on when it starts again */
  close(): void;
  /** nothing is under way (tests) */
  quiet(): Promise<void>;
};

export function awayHost(d: AwayDeps): AwayHost {
  const now = d.now ?? Date.now, every = d.every ?? 60_000, book = readState(d.file, FORMAT);
  let closed = false;
  const write = () => {
    if (closed) return;
    // (the oldest that are over and told go, never one with a mark)
    if (book.runs.length > KEPT) { let n = book.runs.length - KEPT; book.runs = book.runs.filter((r) => !(n > 0 && !OPEN.has(r.state) && !r.tell && !r.hold && n--)); }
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
    const p = live.get(r.run), { run, kind, folder, by, state, step, at, waits, why, words, who, names, namesTotal, left, where, compared, read, gently, fetched, second, late } = r, proved = r.first ? !!r.opened && !asks.has(r.run) : undefined, a: AwayRun = { proved, run, kind, folder, by, state, step, at, waits, why, words, who, names, namesTotal, left, where, compared, read, gently, fetched, second, late };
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
    // (it didn't come back: the text is there again, unless something has begun to lie there. An empty folder is this run's own: a file was there)
    const m = !closed && r.cleared && state !== "back" ? textOf(r) : null;
    if (m) { try { rmdirSync(r.to!); } catch {} try { putPlace(r.to!, m.text!, m.run); } catch {} }
    const at = closed || state !== "back" ? null : book.runs.find((x) => x.kind === "away" && x.id32 === r.id32 && same(x.folder, r.to!));
    // (written with the next in one)
    if (at) at.again = true;
    if (state === "saved") for (const t of r.trees ?? []) try { lockTree(t, r.run); } catch {}
    set(r, { waits: undefined, why: undefined, words: undefined, names: undefined, namesTotal: undefined, who: undefined, ...more, state, tell: true }); if (r.kind === "away" && r.id32 && !closed) d.work.tidy?.(r.id32);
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

  const halted = (r: Rec) => { if (d.halted?.()) throw new End(r.kind === "back" && r.begun ? "stopped" : "stays", { why: "ended" }); };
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
    return l;
  };

  /** a yes that couldn't begin within a day is asked for anew */
  const late = (r: Rec) => { if (!r.begun && now() - (r.yes ?? r.at) > DAY) throw new End("stays", { why: "late" }); };
  /** Right before it begins: the yes counts still. A list of folders may take days, and its browser may have been removed since. (An error isn't a no) */
  const stands = async (r: Rec, signal: AbortSignal) => {
    if (!d.stands || r.begun) return;
    for (;;) {
      halted(r); late(r);
      const s = r.signed ? await d.stands(r.signed).catch(() => null) : false;
      signal.throwIfAborted();
      if (s) { if (r.why === "offline") set(r, { why: undefined }); halted(r); late(r); return; }
      if (s === false) throw new End("stays", { why: "yes", words: "The browser that said yes isn't one of your account's any more, or may not have things run here. Ask again." });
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
      const said = asShown(r, h.sealed) && good(r, h) ? await lasting(r, signal, () => d.site.final(place(r), r.hold!, h.read!, h.sealed!)) : asShown(r, h.sealed) ? "wait" : "unsealed";
      if (said === "final") return;
      if (said === "wait" || said === "later") { set(r, { waits: "copy", state: "waits" }); await nap(signal); }
      else await reopened(r, signal);
    }
  };
  const lockAll = (r: Rec) => { for (const t of r.trees ?? []) { try { lockTree(t, r.run); } catch {} if (!treeLocked(t)) throw new End("stays", { why: "changed", words: "The git repository of a worktree in it can't be told to keep it." }); } };
  const no = (c: Pick<Compared, "differs" | "differsTotal">) => new End("stays", { why: "differs", names: c.differs.map((x) => x.path).slice(0, 20), namesTotal: c.differsTotal });
  const compare = (r: Rec, signal: AbortSignal, o: { sums: boolean; pick?: boolean }) => lasting(r, signal, () => d.work.compare({ ...with1(r, signal), folder: r.folder, version: r.version!, leave: r.leave, trees: r.worktrees, look: { id: r.id!, of: async () => (await d.look(r.folder, { signal })).id }, ...o }));
  /** the second copy's word, if it's about all that lies there in this hold */
  const good = (r: Rec, h: Held) => {
    if (!h.word || !h.read) return false;
    const no = wordNo(h.word, d.keys, { site: d.origin, folder: r.volume!, hold: r.hold!, generation: r.copy!.generation, list: { ...r.list!, head: { sum: r.copy!.head, etag: r.copy!.etag } } });
    if (no) d.log?.(`a folder put away: the second copy's word isn't taken (${no})`);
    return no === null;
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
        // (it may have waited a day for a browser)
        await stands(r, signal);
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
      while ((await lasting(r, signal, () => d.site.hold(place(r), r.hold!, r.copy!.etag))) === "unsealed") { await reopened(r, signal); await step(r, "hold"); }
      await asItWas(r, signal);
      // (from here on nothing in the store is changed or taken away: what lies there now is what the second copy's word has to be about)
      const l = await lasting(r, signal, () => d.work.list(with1(r, signal)));
      if (l.head.sum !== r.copy!.head || l.keys.join() !== r.copy!.key) throw new End("stays", { why: "differs", words: "What lies in the cloud isn't what it was when it was compared." });
      set(r, { list: { sum: l.sum, files: l.files, bytes: l.bytes } });
      for (let n = 1; ; n = Math.min(30, n * 2)) {
        // (nobody is told that the folder may go before there are two copies of it)
        let h: Held = { state: "none", word: null, read: null, sealed: null };
        const look = async () => { h = await lasting(r, signal, () => d.site.look(place(r), r.hold!)); if (h.state === "none") throw new End("stays", { why: "ended", words: "The site doesn't hold the copy any more." }); return good(r, h); };
        await until(r, signal, "waits", async () => ((await look()) ? null : "copy"));
        await asItWas(r, signal);
        await proven(r, signal, h.sealed);
        // (a browser that was removed since proves nothing any more. Before all is read again, and once more right before the end)
        const by = await vouched(r);
        if (by === null) { set(r, { why: "offline" }); await nap(signal); continue; }
        if (r.why === "offline") set(r, { why: undefined });
        if (!by) { await reopened(r, signal); continue; }
        // (shown with another row than the site has: before all is read again for nothing)
        if (!(await look()) || !asShown(r, h.sealed)) { await nap(signal); continue; }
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
        if ((await vouched(r)) !== true || !(await look()) || !asShown(r, h.sealed)) continue;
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

  const back = async (r: Rec, signal: AbortSignal) => {
    await step(r, "ask");
    await until(r, signal, "waits", async () => (r.password ? null : waited(r)));
    halted(r); late(r);
    const there = () => { if (r.disk && diskOf(dirname(r.to!)) !== r.disk) throw new End("stays", { why: "taken", words: "The folder that it was to go into is another one now." }); };
    there();
    const went = !!r.begun;
    if (!r.begun) {
      // (it's new or empty now; from the next word on what's in it is this run's)
      let empty: boolean; try { empty = !existsSync(r.to!) || !readdirSync(r.to!).length; } catch { empty = false; }
      const m = textOf(r), ours = !!m && atPlace(r.to!, m.text!) === "ours";
      if (!empty && !ours) throw new End("stays", { why: "taken" });
      set(r, { begun: true, ...(ours ? { cleared: true } : {}) });
    }
    // (our own text about it gives way; also after a stop right here. Gone on with, the folder itself lies there)
    if (r.cleared) { const m = textOf(r); const c = m && clearPlace(r.to!, m.text!, m.run); if (c === "aside") throw new End("stays", { why: "taken", words: `Something else lay there. It's beside it now, as ${JSON.stringify(basename(besideText(r.to!, m!.run)))}.` }); if (c === "other" && !went) throw new End("stays", { why: "taken" }); }
    await step(r, "fetch");
    let goOn = went;
    const said = await lasting(r, signal, () => { const on = goOn; goOn = true; return d.work.back({ ...with1(r, signal), to: r.to!, version: r.version!, goOn: on }); });
    await d.at?.("compared");
    const c = await lasting(r, signal, () => d.work.compare({ ...with1(r, signal), folder: r.to!, version: r.version!, leave: [], sums: true }));
    over(r, "back", { where: r.to, ...(said?.words ? { words: said.words } : {}), ...(c.same ? {} : { why: "differs" as const, names: c.differs.map((x) => x.path).slice(0, 20), namesTotal: c.differsTotal }) });
  };

  // (when it was last found so: the site has it as final, the second copy has this very version, and the account keeps what a browser of its own has shown to open it)
  const sure = new Map<string, number>();
  /** This host's own note says final. A site whose store was put back from a copy may have the mark as it was before: it's never taken back for
   *  that, it's asked for again */
  const again = async (r: Rec, keep: boolean, last = false): Promise<boolean> => {
    if (!last && r.opened && !asks.has(r.run) && now() - (sure.get(r.run) ?? -Infinity) < SURE) return true;
    for (;;) try {
      if (closed) return false;
      // (the browser first, so that the site's word is the last)
      const was = r.opened, by = was ? await vouched(r) : false;
      if (by === null) { if (!keep) return false; await Bun.sleep(every); continue; }
      const h = await d.site.look(place(r), r.hold!), word = good(r, h);
      // (a browser has shown it meanwhile: that isn't what was looked at)
      if (r.opened !== was) continue;
      if (h.state === "none") { d.log?.("a folder put away: the site has no such hold"); return false; }
      // (what the account keeps now is another than what a browser has shown, or none: also before a mark is made final again)
      if (!by || !asShown(r, h.sealed)) { lapsed(r); if (!keep || h.state === "final" || !asks.has(r.run)) return false; await Bun.sleep(every); continue; }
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
      else if (stop.signal.aborted) end = new End(r.kind === "away" || !r.begun ? "stays" : "stopped", { why: "stop" });
      else { const s = d.said(e); d.log?.(`a folder ${r.kind === "away" ? "put away" : "brought back"}: ${s.words}`); end = new End(r.kind === "away" || s.why === "names" || s.why === "taken" ? "stays" : "stopped", { why: s.why, words: s.words, ...(s.names?.length ? { names: s.names.slice(0, 20), namesTotal: s.names.length } : {}) }); }
    } finally { doing.delete(r.run); wakes.delete(r.run); if (stops.get(r.run) === stop) stops.delete(r.run); live.delete(r.run); }
    // (this host ends: nothing is taken back, and the next one goes on from what's written down)
    if (closed) return;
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
    over(r, end.state, end.more);
  };
  /** One after the other; one that only waits lets the next go first */
  const begin = (r: Rec) => { if (!stops.has(r.run)) stops.set(r.run, new AbortController()); line = line.then(() => Promise.race([run(r), new Promise<void>((done) => { const t = setInterval(() => { if (r.state !== "running") { clearInterval(t); done(); } }, Math.min(every, 1000)); })])).catch((e) => d.log?.(`folders put away: ${(e as Error).message}`)); };
  /** (each folder once, by the last run that holds it) */
  const listed = async (): Promise<(AwayFolder & { leave?: string[] })[]> => d.site.list ? d.site.list() : book.runs.filter((r) => r.kind === "away" && r.hold && r.version && r.id32)
    .map((r) => ({ folder: r.id32!, name: basename(r.folder), computer: d.host, here: lies(r.folder), files: r.files ?? 0, bytes: r.bytes ?? 0, at: r.compared ?? r.at, version: r.version!, state: r.final ? "final" as const : "begun" as const }));
  const find = (run: string) => book.runs.find((r) => r.run === run) ?? null;
  const add = (r: Omit<Rec, "run" | "at" | "state">): Rec => { const x: Rec = { ...r, run: randomBytes(8).toString("hex"), at: now(), state: "running" }; x.yes = x.at; book.runs.push(x); write(); begin(x); return x; };

  /** One that this computer put away, so it has what opens it */
  const opens = (folder: string): Rec => {
    if (d.halted?.()) throw new Error("Everything on this computer is stopped.");
    const r = book.runs.find((x) => x.kind === "away" && x.id32 === folder && x.final && x.password && x.version);
    if (!r) throw new Error("This computer didn't put that folder away, so it can't read its copy. Bring the folder back, or ask on the computer that did.");
    return r;
  };
  return {
    async awayLook(path, o = {}) { known(); const l = await d.look(path, o); return { ...l, ...(await d.room(l)) }; },
    async awayPut(o) {
      const had = o.key ? book.runs.find((r) => r.key === o.key) : undefined;
      if (had) return { run: had.run };
      known();
      const other = book.runs.find((r) => (r.kind === "away" ? OPEN.has(r.state) || (r.hold && r.state !== "stays" && !r.again) : OPEN.has(r.state)) && [r.folder, r.to].some((f) => f && lies(f) && (under(f, o.path) || under(o.path, f))));
      if (other) throw new Error(under(other.folder, o.path) && under(o.path, other.folder) ? "That folder is put away already, or on its way." : "A folder in it, or the one that it's in, is put away already, or on its way.");
      return { run: add({ kind: "away", folder: o.path, by: o.by, key: o.key, disk: o.disk, id: o.id, leave: [...o.leave], agreed: [...o.agreed], ...(o.signed ? { signed: { by: o.signed.by, of: o.signed.of } } : {}), ...(o.read ? { read: true } : {}), ...(o.gently ? { gently: true } : {}) }).run };
    },
    async awayBack(o) {
      const had = o.key ? book.runs.find((r) => r.key === o.key) : undefined;
      if (had) return { run: had.run, ...(had.waits ? { waits: had.waits } : {}) };
      const f = (await listed()).find((x) => x.folder === o.folder);
      if (!f) throw new Error("There's no such folder put away.");
      if (book.runs.some((r) => r.kind === "back" && OPEN.has(r.state) && r.to && (under(r.to, o.to) || under(o.to, r.to)))) throw new Error("Another folder is being brought back there.");
      // (one that this very computer put away: it has what opens it)
      const own = book.runs.find((r) => r.kind === "away" && r.id32 === f.folder && r.final);
      if (own?.tied && !same(own.folder, o.to)) throw new Error(`There's a git worktree in it, and its repository looks for it only where it was: ${own.folder}`);
      const run = add({ kind: "back", folder: o.folder, id32: f.folder, ...(own ? { volume: own.volume, grant: own.grant, password: own.password } : {}), to: o.to, version: o.version ?? f.version, by: o.by, key: o.key, disk: o.disk, leave: [], ...(o.gently ? { gently: true } : {}) }).run;
      return { run, ...(own ? {} : { waits: "browser" as const }) };
    },
    awayStatus(run) { const r = find(run); return r && shown(r); },
    async awayStop(run) { const r = find(run); if (!r) return;
      // (too late: it's said to be so)
      if (r.kind === "away" && (r.final || r.state === "saved")) { set(r, { late: true }); return; }
      if (!OPEN.has(r.state)) return;
      // (written down first: it stays a no when the host starts again, wherever it was)
      if (!r.ends) set(r, { ends: { state: r.kind === "back" && r.begun ? "stopped" : "stays", more: { why: "stop" } } });
      stops.get(run)?.abort(new Error("stopped"));
      // (its turn hasn't come, and there's nothing to take back)
      if (!doing.has(run) && !r.hold) over(r, r.ends!.state, r.ends!.more); },
    async awayList() {
      return (await listed()).map(({ leave: _, ...f }) => { const r = book.runs.find((x) => x.kind === "away" && x.id32 === f.folder); return r ? { ...f, name: basename(r.folder), here: lies(r.folder) } : f; });
    },
    onEnd(h) { heard = h; for (const r of book.runs) if (r.tell) void telling(r); },
    goOn() {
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
      if (!r || !r.first || !d.signed) throw over();
      if (q?.what !== "prove" || (r.ends && !r.held)) { if (!("no" in w) && r.opened && r.opened.row === w.row && r.opened.epoch === w.epoch) return; throw over(); }
      if ("no" in w) {
        if (w.no === "password") noPassword(r);
        return;
      }
      // (by what this computer knows itself: what it saved, and what it put in it)
      const is = q.again ? { snapshot: r.version!, head: r.copy!.head, key: r.copy!.key, value: q.again.sha256 } : { snapshot: r.first.version!, head: r.first.head!, key: r.first.key!, value: r.first.value };
      if (w.volume !== r.volume || w.snapshot !== is.snapshot || w.head !== is.head || w.key !== is.key || w.value !== is.value) throw new Error("What that browser opened isn't this copy.");
      const signed = { ...is, host: d.host, volume: r.volume!, epoch: w.epoch, row: w.row, number: q.number, signer: w.signer, ...(q.again ? { again: true as const } : {}) }, by = await d.signed((account) => provedText({ ...signed, account }), w.sig, signed);
      if (by === null) throw new Error("Whether that browser is one of your account's can't be told now.");
      if (!by) throw new Error("That browser isn't one of your account's, or it signed something else.");
      if (asks.get(run) !== q || r.opened) { if (r.opened?.row === w.row && r.opened.epoch === w.epoch) return; throw new Error("Another of your browsers has done that already."); }
      shownNow(r, { head: w.head, key: w.key, row: w.row, epoch: w.epoch, proof: { ...signed, sig: w.sig } });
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
    async quiet() { await line; },
  };
}
