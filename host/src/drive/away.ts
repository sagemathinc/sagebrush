// A folder put away: saved whole, read back, compared, held in the cloud, and only then gone from this disk; and brought back
// (host/docs/drive.md, "Put away"). The shapes; away-run.ts does it.
import type { AskWhy, AwayLook } from "./away-look.ts";
import type { AwayNames } from "./away-names.ts";
import type { PlaceWords } from "./away-place.ts";
import type { YesSigned } from "./yes-names.ts";
export type { AskWhy, AwayLook, StopWhy } from "./away-look.ts";

/** In this order. trash: a Mac's, by the system's own move. remove: Linux. */
export type AwayStep = "save" | "read" | "compare" | "hold" | "aside" | "again" | "trash" | "remove";
export type BackStep = "ask" | "fetch" | "links";
/** running. waits: for a browser of the person's to give the grant; it goes on by itself then. stopped: by the person, or this host
 *  ended and it isn't known yet how far it was. stays: the folder is in its place, all of it, and `why` says what kept it. saved: it's in
 *  the cloud whole, compared and held, and still here: the person moves it to the Trash. trashed, removed: gone from its place. back: it's here
 *  again. unclear: it can't be told; nothing is touched */
export type AwayState = "running" | "waits" | "stopped" | "stays" | "saved" | "trashed" | "removed" | "back" | "unclear";
/** late: it couldn't begin within a day of the yes, so it's asked for anew. yes: the browser that said it isn't one of the account's any more. stop: the person's own Stop. ended: this host was stopped, or its access to
 *  the copy has ended. site: it can't hold folders yet. unmoved: it couldn't be moved away, so nothing of it was removed either. password: what the account keeps doesn't open the copy. kept: the person said to leave it closed. changed: it isn't what the yes was for, or not what was saved. busy: `who` works in it. room: the cloud's. disk: this disk's */
export type AwayWhy = "changed" | "busy" | "stops" | "asks" | "room" | "disk" | "differs" | "unread" | "names" | "taken" | "offline" | "ended" | "late" | "yes" | "stop" | "password" | "unmoved" | "site" | "kept";
/** browser: one of the person's that opens the copy. code: no recovery code is saved yet. keys: a change of browsers or code isn't finished.
 *  copy: the second copy hasn't got it yet. turn: two others are being opened first */
export type AwayWaits = "browser" | "code" | "keys" | "copy" | "turn";
/** A refusal with a code beside its words, for the page to act on. chain: that browser has another key chain of the account than this computer */
export class AwayNo extends Error { constructor(message: string, readonly no: "chain") { super(message); } }
export type AwayRun = {
  run: string; kind: "away" | "back"; folder: string;
  /** the chat of the agent that asked, or null for the person */
  by: string | null;
  state: AwayState; step?: AwayStep | BackStep; done?: number; of?: number; at: number;
  waits?: AwayWaits; why?: AwayWhy; words?: string; who?: string[];
  /** the first names it's about, and how many there are */
  names?: string[]; namesTotal?: number;
  /** what isn't in the copy, as the person said: to be told wherever it's said that the folder may go */
  left?: { path: string; files: number; bytes: number }[];
  /** its id in the cloud, once it's held there for good (awayList has the same) */
  id32?: string;
  /** where it lies now: the Trash's path, or the folder it was brought back to */
  where?: string;
  /** when the comparison with the disk began, ms: what was changed later isn't in the copy */
  compared?: number;
  /** once it's "saved": how many bytes were fetched as a trial, opened and compared (none: everything was read back, `read`); and when the second
   *  copy's word, that it had read every piece, was last found right, ms */
  fetched?: number; second?: number;
  /** a stop came when the copy was held for good already: it undid nothing */
  late?: boolean;
  /** a browser has shown, before the folder's own files were saved, that the account opens this place: no page is needed as things stand. false: one is,
   *  also again when the account's keys changed since. none: this run asks at the end, as it did before */
  proved?: boolean;
  /** everything is read back before the folder may go (the person's choice; else it's checked otherwise) */
  read?: boolean;
  /** it leaves room for others on the line */
  gently?: boolean;
};
/** What a run waits for from a browser of the person's, while its state is "waits". `folder`: its id at the site, 32 hex digits.
 *  store: a place to save it in, before anything is saved. prove: that the account opens this very place, shown with a small first save (`again`:
 *  with the copy as it is, as the keys changed since), and signed by the browser (signed-proof.ts). open: that what opens the copy is kept for the account and does open it
 *  (`sample`: up to three small files in it, by their paths; `number`: 64 hex digits, new for each question; `host`: this computer's id). read: a grant to read it, for bringing it back */
export type AwayNeed = { run: string; folder: string; what: "store" | "prove" | "open" | "read"; again?: true; sample?: string[]; number?: string; host?: string };
/** What a browser says after it opened the copy with what the account keeps. head, key: SHA-256 of HEAD and of the key file; row: of the
 *  account's sealed row; sums: of the files that `sample` names, in that order, and never their names; proof: the HMAC-SHA-256 that
 *  shows it had what opens the copy, over all of this and the need's `number` and `host`, so it's good for this one question only */
export type AwayOpened = { volume: string; snapshot: string; head: string; key: string; row: string; sums: { size: number; sha256: string }[]; proof: string };
/** …and what it signs where it was asked to prove it: signed-proof.ts */
export type AwayProved = { volume: string; snapshot: string; head: string; key: string; row: string; value: string; epoch: number; seq: number; chain: string; signer: string; sig: string };
/** …or why it couldn't. password: what the account keeps doesn't open it, so the folder stays. The others may do later */
export type AwayUnopened = "none" | "device" | "keys" | "password";
export type AwayFolder = { folder: string; name: string; computer: string; here: boolean; files: number; bytes: number; at: number; version: string; state: "begun" | "final";
  /** it was fetched, and wasn't the same as what was saved: the first names, and how many there are. Only the person can open it all the same (awayBack `anyway`) */ odd?: AwayOdd; /** the person said to leave it closed: only their own opening takes that off (awayLeave) */ kept?: true };
/** plan: the account may save now. until: without one, when the copy may go at the earliest (ms); null: no such day is known. goes: the person asked for the copy to be deleted, and then it goes (ms) */
export type AwayPlan = { plan: boolean; until: number | null; goes?: number };
export type AwayOdd = { names: string[]; total: number };
/** What keeps a folder from being opened at its own place without the person's yes. gone, other: the folder above isn't there, or isn't the one that it was closed in; disk: the disk that
 *  it was on isn't there; unknown: that wasn't written down; kept: the person said to leave it closed; shut: nothing can be made in it; differs: as `odd` */
export type AwayBar = AwayAbove | "unknown" | "shut" | "differs" | "kept";
/** …and these the person's yes has to name. gone, disk: the folder above is made then. disk: once that one is back, what was opened lies under it, unseen */
export type AwayAbove = "gone" | "other" | "disk";
export const BARS: Record<AwayBar, string> = {
  gone: "the folder that it was in isn't there any more", other: "the folder that it was in is another one now, or lies on another disk", disk: "the disk that it was on isn't there now", unknown: "which folder it was in wasn't written down when it was closed",
  shut: "nothing can be written to the folder that it was in", differs: "what came back the last time wasn't the same as what was saved", kept: "the person said to leave it closed",
}, ASK_PERSON = "Ask the person to open it in the browser.";
/** …and what an agent is told of it. (It doesn't ask for what the person said no to) */
export const barSays = (b: AwayBar) => (b === "kept" ? `${BARS[b]}.` : `${BARS[b]}. ${ASK_PERSON}`);
export type AwayCalls = {
  /** Seen first, and changes nothing. It can take minutes: `signal` stops it, `seen` says how far it is. */
  awayLook(path: string, o?: { signal?: AbortSignal; seen?: (files: number, bytes: number) => void }): Promise<AwayLook & {
    /** what the copy needs in the cloud, and what's free there and here right now: not part of `id` */
    needs: number; free: number | null }>;
  /** `id`: of the look that the yes was for. `leave`: paths of its `again` that are to be left out. At once; what became of it is said by
   *  awayStatus and onEnd. A folder that differs, or that somebody works in, ends as "stays". */
  awayPut(o: { path: string; id: string; leave: string[]; agreed: AskWhy[]; by: string | null;
    /** the same key gives the same run, also after a restart: it's on disk before anything else is done */ key?: string; read?: boolean; gently?: boolean;
    /** the very folder that was looked at (away-asks.ts diskOf): another in its place stays. Compared only where `key` hasn't begun */ disk?: string;
    /** the browser that signed the yes, and the account that it was one of then: asked about again when this folder's turn comes */ signed?: YesSigned; /** when the person said yes (none: now): it can't begin more than a day after it */ yes?: number }): Promise<{ run: string }>;
  /** whether one was begun with this key, also before a restart */
  awayBegun(key: string): boolean;
  /** `to`: nothing may lie there but our own text about it, or with a yes an empty folder. Without a grant to read: { waits: "browser" }, and the run goes on once there is one.
   *  It's fetched beside that place, compared, and then moved there, never over anything. Where it isn't the same it ends as "stays", and `differs` */
  awayBack(o: { folder: string; to: string; version?: string; by: string | null; key?: string; gently?: boolean; /** …of the folder that `to` is in */ disk?: string;
    /** nobody said yes: only at its own place, in the very folder that it was closed in (awayBar) */ alone?: boolean; /** the person saw `odd`, and wants it all the same */ anyway?: boolean;
    /** what the yes named: it has to be just what awayAbove says by then */ above?: AwayAbove }): Promise<{ run: string; waits?: AwayWaits }>;
  /** The person, in the browser: it stays closed, whoever asks, until they open it themselves or take that back. What an agent has under way of it ends. false: it isn't one that this computer put away */
  awayLeave(folder: string, on: boolean): boolean;
  /** what keeps it from being opened without the person's yes now */
  awayBar(folder: string): AwayBar | null;
  /** What the account's plan means for a folder that this computer closed, as the site says it now; null: it doesn't say, or can't be asked */
  awayPlan(folder: string): Promise<AwayPlan | null>;
  /** …what is otherwise at the folder that `to` is in, and so has to be named in the yes. At its own place: than when it was closed; elsewhere only whether it's there */
  awayAbove(folder: string, to: string): AwayAbove | null;
  /** bytes that those under way may still write to this computer's disks */
  awayDue(): number;
  awayStatus(run: string): AwayRun | null;
  awayStop(run: string): Promise<void>;
  awayList(): Promise<AwayFolder[]>;
  /** The ids in the cloud of all folders that a run here isn't through with: under way, waiting, held, or not known. What lies there is needed, though the site
   *  may have no hold on it yet */
  awayBusy(): string[];
  /** Each run's end, told once `heard` is set, and again after a restart for each that wasn't confirmed: `heard` gives true when it's
   *  written down. "saved" and "waits" are told too: the person has something to do. */
  onEnd(heard: (r: AwayRun) => boolean | Promise<boolean>): void;
  /** What waits for a browser now; `onNeeds`: told each time that changes. Two browsers may answer at once: the first counts, and the
   *  other's answer throws and changes nothing, unless it's the same. What they throw is shown to the person: no grant or password in it. */
  awayNeeds(): AwayNeed[];
  onNeeds(changed: () => void): void;
  /** Nothing is saved before awaySealed. */
  awayStore(run: string, o: { volume: string; grant: string }): Promise<{ password: string }>;
  awaySealed(run: string, volume: string): Promise<void>;
  awayOpened(run: string, word: AwayOpened | { no: AwayUnopened }): Promise<void>;
  awayProved(run: string, word: AwayProved | { no: AwayUnopened }): Promise<void>;
  awayRead(run: string, o: { volume: string; grant: string; password: string }): Promise<void>;
  /** The names in the copy of a folder that this computer put away, a page at a time; nothing is brought back */
  awayNames(folder: string, o?: { find?: string; after?: string; most?: number; signal?: AbortSignal }): Promise<AwayNames>;
  /** One file of such a copy, by its path there, put at `to`: a full path where nothing lies, in a folder that's there. The folder stays put away */
  awayFile(o: { folder: string; file: string; to: string; signal?: AbortSignal; tell?: (done: number, of: number) => void }): Promise<void>;
  /** Its folder is gone from its place and the copy is held for good: a small text is put there that says so (away-place.ts). here: the folder is there.
   *  taken: something else is. no: the copy isn't held for good, or the disk took no file. Asked again it's the same */
  awayPlace(run: string, words: Omit<PlaceWords, "bytes" | "files" | "at">): Promise<"put" | "here" | "taken" | "no">;
  /** What lies at the place of a folder that this computer put away. closed: our text as it was written, so opening it there writes over nothing. none: not one of
   *  this computer's, or `at` is another place */
  awayLies(folder: string, at?: string): "closed" | "nothing" | "folder" | "other" | "none";
  /** Of one that's "saved": whether the person may be told now that the folder can go to the Trash; asked anew each time. changed: also where it
   *  can't be told; what was changed since `compared` isn't in the copy. unsure: the site didn't confirm just now that it's held for good, or what
   *  showed that the account opens it counts no more (its keys changed, that browser was removed): then the run has `waits: "browser"` and `words` till one has shown it anew.
   *  gone: it isn't there. `last`: right before it goes; the site is asked anew then, whatever it said a moment ago */
  awayStill(run: string, last?: boolean): Promise<"here" | "changed" | "unsure" | "gone">;
  /** "It's still here, keep saving it": the run ends as "stays", and the held copy stays held. saved: it lies in the folder this computer
   *  saves. free: this computer saves none, so it could be this one */
  awayKeep(run: string): Promise<{ saved: true } | { saved: false; free: boolean }>;
  /** While it runs, and kept over a restart. */
  awaySet(run: string, o: { gently: boolean }): Promise<void>;
};
export const notYet = (): never => { throw new Error("putting folders away isn't there yet"); };
