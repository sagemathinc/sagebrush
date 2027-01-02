// Putting a folder away, or bringing one back (away.ts), as an agent asks for it: a request the person decides, never the
// act. (The person's own press goes to away.ts directly: verbs/away.ts.)
//   - What it says is this host's own: which folders, how many files and how large, what comes back otherwise than it was,
//     what may be left out. The agent's words (`why`) stand apart from that, and are shown as its words.
//   - A folder is looked at first, which can take minutes, so the tool answers at once and the agent is told what came of it. One
//     that can't be put away ends the request there: the person isn't asked for what can't be done.
//   - The person's yes names the sha256 of exactly what they saw, and each folder goes with the number of its look: away.ts
//     looks again, and one that's no longer the same stays. They can only narrow it: fewer folders. What must be said yes to
//     (`asks`) and what is left out is theirs to say, never the agent's.
//   - It's decided once, and the yes is written down before anything begins. Where this host stopped in between, each folder
//     that isn't known to have begun is asked for again with the same key, which gives the same run (away.ts): never a second. A
//     yes that's over a day old by then isn't carried on: the agent may ask anew.
//   - No yes that stands for later ones.
//   - folder_close (`one`) is a request of its own kind: one question for all its folders, one on this computer at a time, answered by
//     one word that the person's browser signs (link/vouch.ts foldersYesText), and one line to the agent when all of it is over. The
//     folders that can't go are left out of the question and named at the end.
// An open model has no such tool. An agent that's held back (agents/modes.ts) asks only within the folder it works in: what a
// look says names what's in a folder.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, normalize } from "node:path";
import { quote } from "../checks/checks.ts";
import { CHAT_ID_RE } from "../chats/log.ts";
import { under } from "../files/place.ts";
import { openFolder, readState, writeState, type StateFormat } from "../state-file.ts";
import { cleanText } from "../xchat/xchat.ts";
import { folderYesList, foldersYesText, isKey, type AccountNamed } from "../link/vouch.ts";
import { unb64u, verifySig } from "../relay/wire.ts";
import { accountOf } from "../sessions.ts";
import type { Unseen } from "./room.ts";
import { askText, canonText as text } from "./ask-text.ts";
import { cleanedOf, CLOSE_LIMITS, inOrder, names as some, overText, OVER, size as bytesOf, sumOf, visible, type Around, type CloseFacts, type RoomAll, type Sum } from "./close-question.ts";
import { CLOSED_LIMITS, type Closed, type ClosedFolders } from "./closed.ts";
import { BARS, barSays, type AwayAbove } from "./away.ts";
import type { AskWhy, AwayCalls, AwayFolder, AwayLook, AwayPlan, AwayRun, AwayWaits, AwayWhy, StopWhy } from "./away.ts";
import { forecast, lasts, longText, type Speeds } from "./speed-words.ts";

/** waiting: of one conversation; perHour: asked on the whole host; folders: in one request; ttlMs: how long one is good */
export const AWAY_LIMITS = { waiting: 3, perHour: 20, folders: 20, why: 1000, ttlMs: 24 * 3_600_000, keep: 200, keepMs: 30 * 86_400_000 };
export const AWAY_ID_RE = /^w[0-9a-f]{8}$/;

/** What's said of one folder, from its look (`look`: that look's number, which the yes is for) */
export type PutFacts = Pick<AwayLook, "folder" | "files" | "folders" | "links" | "bytes" | "asks" | "again" | "againMore" | "out"> & { look: string; /** the very folder on this disk (diskOf) */ disk: string } & Partial<CloseFacts>;
export type BackFacts = AwayFolder & { to: string; /** another version than the one held */ want?: string; /** the very folder that `to` is in (diskOf) */ disk: string; /** its own place, and the folder above is another one than when it was closed: the yes is to that too */ above?: AwayAbove; /** the agent that asks is held to a folder, and `to` is in it: it will be able to read what comes back */ reads?: true };
/** (the folder's size isn't known before it's looked at) */
const TEN_GB = 10 * 2 ** 30;
/** A folder as its disk knows it: another of the same name, put there since, is another. (By its number there and when it was made: the
 *  number of the disk itself may be another after a restart of the computer, and the topmost folder of every disk has the same one. Only
 *  where a disk doesn't say when, by the disk's number) */
export const diskOf = (p: string): string => { const s = lstatSync(p, { bigint: true }); if (!s.isDirectory()) throw new Error("that isn't a folder"); return s.birthtimeNs > 0n ? `${s.ino}:${s.birthtimeNs}` : `${s.dev}:${s.ino}`; };
/** How the person wants it done: with room left for others on the line; everything read back before the folder may go */
export type AwayWay = { gently?: true; read?: true };
/** What became of a folder: `run` once it began. unknown: this host stopped as it was to begin, and all is stopped since, or it was off for over a day */
/** One that can't be closed. `told`: what an agent that's held to one folder hears in place of `why`, which names others */
/** …with the question, where no speed was ever measured here */
export const UNTIMED = "How long saving takes can't be told: this computer hasn't measured yet how fast it saves. Saving has to be done within 14 days of your yes. A folder that isn't saved by then stays as it is.";
export type Not = { folder: string; why: string; told?: string };
/** what a folder's opening ends with, where that's why */
const NOT_SAME = "what came back isn't the same as what was saved";
export type Part = { folder: string; /** the person's yes to it, till it has begun */ yes?: { leave: string[]; agreed: AskWhy[] } & AwayWay; waits?: AwayWaits; /** when what `state` says was so */ at?: number; run?: string; state?: AwayRun["state"] | "unknown"; why?: string; /** the run's own code for it (away.ts AwayWhy), which the page acts on */ code?: AwayRun["why"]; /** what the agent is told in place of `why` */ told?: string; where?: string; /** of a question to close folders: what isn't stored of it */ leave?: string[] };
/** The word a browser signed over a question to close folders, as it was taken */
export type SignedYes = { by: string; at: number; sig: string; /** the press, and the days promised in it (link/vouch.ts FoldersYes) */ id: string; days: number; of: AccountNamed; yes: { folder: string; leave: string[]; agreed: string[] }[] };
/** Who sends it: the browser that's connected now; or why its word can't be taken. `has`: the account's own list of browsers, asked now, has it; no answer is no */
export type From = "browser" | "account" | { identity: string; of: AccountNamed; /** let in with the right to run, and not paused or removed */ may(): boolean; has(): Promise<boolean> };
/** A browser of an account that a yes came from (away-run.ts asks about it again as each folder begins) */
export type Browser = { by: string; of: string; /** of a signed yes to close folders: the press, and the days it promised. The site keeps the days with each stored folder */ word?: { id: string; days: number } };
export const browserOf = (f: From): Browser | undefined => (typeof f === "string" ? undefined : { by: f.identity, of: accountOf(f.of) });
export type No = "old" | "answered" | "changed" | "signature" | "browser" | "account" | "clock";
type AskState = "looking" | "waiting" | "starting" | "approved" | "declined" | "void" | "failed";
export type AwayRequest = {
  id: string; at: number; by: { conversation: string; title: string; handle: string | null }; why: string; state: AskState;
  /** as asked: the folders to look at */
  put?: { paths: string[]; facts?: PutFacts[]; /** (`one`) a sentence for the person, where how long it takes can't be told */ time?: string; /** (`one`) what the look at the whole disk couldn't see into: told to the person, as something there may need one of these folders */ unseen?: Unseen };
  /** the room each needs in the cloud, and what was free there as it was looked at: shown, and no part of the yes */
  room?: { folder: string; needs: number; free: number | null }[] | RoomAll;
  /** a question to close folders: one yes for all, signed */
  one?: true; computer?: string; host?: string; sum?: Sum; reasons?: string[];
  /** asked for, and not in the question: why each can't go */
  not?: Not[]; signed?: SignedYes; /** the browser that any other yes came from */ where?: Browser; disk?: { before: number | null; now: number | null }; /** when nothing of it ran any more */ done?: number;
  back?: BackFacts;
  /** opened again at its own place, where nothing lies: that needs no yes */
  own?: true;
  /** since when the person can decide */
  ready?: number; /** when the person said yes */ said?: number; decided?: number; ended?: string; parts?: Part[];
  /** what the agent is still to be told, each by its own key */
  owed?: { key: string; text: string }[];
};
type Kept = AwayRequest & { mac: string };
type State = { requests: Kept[]; asked: number[] };
export type Outcome<T> = ({ ok: true } & T) | { ok: false; why: string };
/** The person's yes to one folder: what's left out, and what they said yes to */
export type PutYes = { folder: string; leave?: string[]; agreed?: AskWhy[] };

/** The person's own question, by a press in their browser: no conversation asks it. Who asks is in what they sign, so no agent's question can pass for it */
const NOBODY = { conversation: "", title: "", handle: null };
const isOwn = (r: Pick<AwayRequest, "by">) => r.by.conversation === "";
const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);
const STATES: readonly AskState[] = ["looking", "waiting", "starting", "approved", "declined", "void", "failed"];
const isKept = (r: any): r is Kept => isObj(r) && typeof r.id === "string" && AWAY_ID_RE.test(r.id) && Number.isFinite(r.at) && isObj(r.by) && typeof r.by.conversation === "string" && (CHAT_ID_RE.test(r.by.conversation) || (isOwn(r as AwayRequest) && r.one === true && isObj(r.put)))
  && typeof r.why === "string" && STATES.includes(r.state) && typeof r.mac === "string" && isObj(r.put) !== isObj(r.back) && (!r.put || (Array.isArray(r.put.paths) && (r.put.facts === undefined || Array.isArray(r.put.facts)))) && [r.parts, r.owed].every((x) => x === undefined || Array.isArray(x));
export const AWAY_ASKS: StateFormat<State> = {
  name: "folder requests", version: 1, initial: () => ({ requests: [], asked: [] }),
  check: (d: any) => {
    if (!isObj(d) || !Array.isArray(d.requests) || !d.requests.every(isKept)) throw new Error("not a list of requests for folders");
    if (!Array.isArray(d.asked) || !d.asked.every((t: unknown) => Number.isFinite(t))) throw new Error("asked isn't a list of times");
    return d as State;
  },
};
/** What the person says yes to (ask-text.ts), summed. */
export const shaOfAsk = (r: AwayRequest) => createHash("sha256").update(askText(r)).digest("hex");

export const STOP_WORDS: Record<StopWhy, string> = {
  place: "it's a place that has to stay (a home folder, a disk's top, one of Sagebrush's own)", synced: "another program keeps it the same on other devices, so moving it out would delete it there", fixed: "this user can't move it",
  unreadable: "it can't be read", owner: "it's another user's", rights: "it has special rights (setuid, setgid)", special: "it's a socket, a pipe or a device", name: "its name isn't UTF-8", disk: "it's on another disk", tied: "it's a git repository that shares its parts with a folder elsewhere",
  tracked: "a git repository in a folder above has it among its files, or can't be asked, so \"git add -A\" there would delete it for everybody who uses that repository",
  deep: "it lies too deep", many: "there are more files than a copy can have", list: "a folder's list is too long", changing: "it changed while it was looked at", extras: "it has access lists or tags, or it can't be told whether it has",
  link: "there's a link in its path, so it isn't certain which folder is meant", network: "it lies on a network drive, not on a disk of this computer", kind: "it can't be told what kind of disk it lies on", unsaid: "it can't be told whether another program keeps it the same elsewhere",
};
const NAMED = 5;
const WAITS: Record<AwayWaits, string> = { browser: "for a browser of the person's to open the copy", code: "for the person to save a recovery code", keys: "for a change of the person's browsers or recovery code to be finished", copy: "for the second copy to be made", turn: "for its turn, as two folders are opened at a time" };
const minute = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export type AwayAsksOptions = {
  dir: string; away: AwayCalls; macKey: Uint8Array;
  /** who a conversation is, or null: it isn't here. `within`: the folder it may ask in, where it's held back; open: an open model */
  who(chat: string): { title: string; handle: string | null; within: string | null; open: boolean } | null;
  /** what `to`, which is held to one folder, may call `chat`; none: it's "an agent" */
  nameFor?(chat: string, to: string): string | undefined;
  /** tell a conversation's agent, once for one key: whether that's on disk (watches.ts wakeSaved) */
  tell(chat: string, line: string, key: string): boolean;
  /** all is stopped or paused here: why nothing begins now */
  halted?(): string | null | undefined;
  /** how fast this computer saves and brings back, as measured */
  speeds?(): Speeds;
  /** closing folders by one yes (folder_close). Absent: this computer can't */
  close?: {
    computer(): string; host: { id: string; key: string };
    /** why a folder has to stay, as far as that's quick to see (an agent works there); "": nothing known. `at`: the folder in which the one that it names works */
    stays(folder: string, chat: string): string | { why: string; at: string; /** the same for an agent that's held to a folder around `at`: no title, and no name that was made from one */ told: string };
    /** what the look at the whole disk says of each: null, or none for a folder: not known, and it stays */
    around(folders: string[], signal: AbortSignal): Promise<{ known: Map<string, Around>; /** …and why not, in words */ why?: Map<string, string>; unseen?: Unseen }>;
    /** whether all that lies in a folder that a program makes again is that program's (away-made.ts). Only such a one is left out; false, or no answer: it's stored */
    made(folder: string, signal?: AbortSignal): Promise<boolean>;
    /** free bytes on the disk that this is on */
    free(folder: string): number | null;
    /** the most that may be stored in a month, if there's such a sum */
    max?(): number | null;
    /** what's closed here, and what agents say of folders */
    book: ClosedFolders;
    /** this computer and a folder in one word, as the tools take it (address.ts) */
    address(path: string): string;
    /** how much stays free on a disk of this size, at least, after a folder is opened without asking */
    line(folder: string): number;
  };
  /** how long closed_file waits before it says that a message comes, ms */
  fileMs?: number;
  known?: () => readonly string[]; changed?: () => void; log?: (s: string) => void; now?: () => number;
};
/** what `stays` says where only the agent that asks works there */
export const YOURS = "you work in it";
export type AwayAsks = ReturnType<typeof openAwayAsks>;

export function openAwayAsks(o: AwayAsksOptions) {
  const log = o.log ?? (() => {}), now = o.now ?? Date.now, changed = () => { try { o.changed?.(); } catch {} };
  openFolder(o.dir, log);
  const speeds = () => { try { return o.speeds?.() ?? {}; } catch { return {}; } };
  const takes = (long: string, what: string) => (long ? `At the speed last measured on this computer: ${what}${long}.` : "How long it takes can't be said: this computer's speed hasn't been measured yet.");
  const path = join(o.dir, "requests.json"), clean = (s: string) => cleanText(s, o.known?.() ?? []);
  /** (names on a disk are anybody's: quoted, on one line, without this host's secrets) */
  const q = (s: string) => quote(clean(s), 300);
  const macOf = ({ mac: _, ...r }: AwayRequest & { mac?: string }) => createHmac("sha256", Buffer.from(o.macKey)).update(`sagebrush folder request v1\0${text(r)}`).digest("hex");
  const macOk = (r: Kept) => /^[0-9a-f]{64}$/.test(r.mac) && timingSafeEqual(Buffer.from(macOf(r), "hex"), Buffer.from(r.mac, "hex"));
  let st = readState(path, AWAY_ASKS), stopped = false;
  const open = (r: AwayRequest) => ["looking", "waiting", "starting"].includes(r.state), going = (r: AwayRequest) => !!r.parts?.some((p) => p.run && !ENDED.has(p.state ?? ""));
  /** Written, then kept: nothing changes in memory unless it's on disk. */
  const commit = (next: State) => {
    const t = now(), l = next.requests.filter((r) => open(r) || going(r) || r.owed || t - (r.decided ?? r.at) < AWAY_LIMITS.keepMs), over = l.length - AWAY_LIMITS.keep;
    const drop = new Set(over > 0 ? l.filter((r) => !open(r) && !going(r) && !r.owed).slice(0, over) : []);
    const s = { requests: l.filter((r) => !drop.has(r)), asked: next.asked.filter((a) => t - a < 3_600_000) };
    writeState(path, AWAY_ASKS, s); st = s;
  };
  const byId = (id: string) => st.requests.find((r) => r.id === id);
  const change = (id: string, c: Partial<AwayRequest>): AwayRequest => {
    let to: AwayRequest | undefined;
    commit({ ...st, requests: st.requests.map((r) => { if (r.id !== id) return r; const { mac: _, ...x } = { ...r, ...c }; to = x; return { ...x, mac: macOf(x) }; }) });
    return to!;
  };
  /** …with a word for the agent, noted in the same write and told from there: once, also if this host stops in between. */
  const say = (r: AwayRequest, key: string, line: string) => isOwn(r) ? undefined : [...(r.owed ?? []).filter((x) => x.key !== key), { key, text: line }];
  function tellOwed() {
    if (stopped) return;
    for (const r of st.requests) if (r.owed) {
      const left: NonNullable<AwayRequest["owed"]> = [];
      for (const w of r.owed) try { if (o.who(r.by.conversation) && !o.tell(r.by.conversation, `[folder request ${r.id}] ${w.text}`, `away-${r.id}-${w.key}`)) left.push(w); } catch (e) { left.push(w); log(`[away] ${r.id}: its conversation couldn't be told yet: ${(e as Error).message}`); }
      if (left.length !== r.owed.length) change(r.id, { owed: left.length ? left : undefined });
    }
  }
  /** `line` "": the agent isn't told now. */
  function end(id: string, state: AskState, ended: string, line: string, c: Partial<AwayRequest> = {}) {
    const r = byId(id)!;
    change(id, { ...c, state, decided: now(), ended, ...(line ? { owed: say(r, "end", line) } : {}) });
    log(`[away] ${id}: ${state}`);
    tellOwed(); changed();
  }
  const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const what = (r: AwayRequest) => (r.one ? "no folder was closed" : r.put ? "nothing was put away" : o.close ? "nothing was opened" : "nothing was brought back");

  const stopsOf = (l: Pick<AwayLook, "stops">) => l.stops.map((s) => `${STOP_WORDS[s.why] ?? "it can't be"}: ${s.paths.slice(0, NAMED).map(q).join(", ")}${s.n > NAMED ? ` and ${s.n - NAMED} more` : ""}`).join("; ");

  // ---- the look at each folder of a request, one after another; and one request at a time
  const looks = new Map<string, { c: AbortController; at: number; files: number; bytes: number }>();
  let line = Promise.resolve();
  const lookAt = (id: string) => { const c = new AbortController(); looks.set(id, { c, at: 0, files: 0, bytes: 0 }); line = line.then(() => look(id, c.signal)).catch((e) => log(`[away] ${id}: ${(e as Error).message}`)).finally(() => { looks.delete(id); }); };
  async function look(id: string, signal: AbortSignal) {
    const r = byId(id), facts: PutFacts[] = [], room: NonNullable<AwayRequest["room"]> = [], no: string[] = [];
    if (r?.state !== "looking" || signal.aborted) return;
    if (r.one) return lookToClose(r, signal);
    for (const [i, p] of r.put!.paths.entries()) {
      const at = looks.get(id)!; at.at = i;
      let l: Awaited<ReturnType<AwayCalls["awayLook"]>>, disk: string;
      try { disk = diskOf(p); l = await o.away.awayLook(p, { signal, seen: (files, bytes) => { at.files = files; at.bytes = bytes; } }); if (l.folder !== p || diskOf(p) !== disk) throw new Error("another folder came in its place"); }
      catch (e) { if (signal.aborted) return; no.push(`${q(p)}: ${q((e as Error).message)}`); continue; }
      if (l.stops.length) no.push(`${q(p)}: ${stopsOf(l)}`);
      else room.push({ folder: l.folder, needs: l.needs, free: l.free }), facts.push({ folder: l.folder, disk, look: l.id, files: l.files, folders: l.folders, links: l.links, bytes: l.bytes, asks: l.asks, again: l.again, againMore: l.againMore, out: l.out });
    }
    // (decided, or gone, meanwhile)
    if (signal.aborted || stopped || byId(id)?.state !== "looking") return;
    if (no.length) return end(id, "failed", "can't be put away", `The person wasn't asked, and nothing was changed: ${no.length === 1 ? "a folder" : `${no.length} folders`} can't be put away. ${no.join(". ")}. Ask again without ${no.length === 1 ? "it" : "them"}, or once that's mended.`);
    change(id, { state: "waiting", ready: now(), put: { paths: r.put!.paths, facts }, room });
    changed();
  }

  /** why a folder has to stay, as far as that's quick to see */
  /** an agent that's held to one folder isn't told what others are called, where they work, nor what they work on, but for those in that folder: the person's question says it, and it hears this */
  const HIDDEN = "it's in use, or something elsewhere needs it";
  /** `at`: where the one that `why` names is. Is that in the folder that the agent is held to, it hears `own`: who, by a name it may read, and no title, nor what a note says */
  const hides = (chat: string, why: string, at?: string, own?: string) => { const w = o.who(chat)?.within; return w === null ? { why } : { why, told: own !== undefined && w !== undefined && at !== undefined && under(at, w) ? own : HIDDEN }; };
  /** What an agent that's held to a folder may call another (messages.ts nameFor), never by its title */
  const named = (chat: string, to: string) => { const n = o.nameFor?.(chat, to); return n ? `@${n}` : "an agent"; };
  const heardOf = <T extends { why?: string; told?: string }>(x: T): T => (x.told === undefined ? x : { ...x, why: x.told });
  const staysNow = (p: string, chat: string): { why: string; told?: string } | null => {
    const C = o.close!, k = C.book.kept(p)[0];
    if (k) { const says = `keeps it until ${new Date(k.until!).toISOString().slice(0, 16).replace("T", " ")} UTC`, why = `${q(k.who)} ${says}: ${q(k.note)}`; return k.chat === chat ? { why } : hides(chat, why, k.path, `${named(k.chat, chat)} ${says}`); }
    const w = C.stays(p, chat); return !w ? null : typeof w === "object" ? hides(chat, w.why, w.at, w.told) : w === YOURS ? { why: w } : hides(chat, w);
  };
  /** …of a question to close folders: what can go is asked for, in the order in which it goes; what can't is named at the end. */
  async function lookToClose(r: AwayRequest, signal: AbortSignal) {
    const C = o.close, id = r.id, paths = r.put!.paths, not: Not[] = [], found = new Map<string, { f: PutFacts; needs: number; free: number | null }>();
    const no = (folder: string, why: string | { why: string; told?: string }) => { not.push({ folder, ...(typeof why === "string" ? { why } : why) }); }, by = r.by.conversation;
    const linked = (from: string[]) => hides(by, `there are links into it, which would lead nowhere: from ${some(from.map(clean))}`);
    let all: Map<string, Around> | null = null, unknown: Map<string, string> | undefined, unseen: Unseen | undefined;
    try { if (C) ({ known: all, why: unknown, unseen } = await C.around(paths, signal)); } catch (e) { log(`[away] ${id}: the look at the whole disk: ${(e as Error).message}`); }
    if (signal.aborted) return;
    const { order, stay } = inOrder(paths.filter((p) => all?.has(p)), (p) => all!.get(p)!.into);
    for (const [i, p] of paths.entries()) {
      const at = looks.get(id)!, a = all?.get(p), why = staysNow(p, by); at.at = i; at.files = at.bytes = 0;
      if (why) { no(p, why); continue; }
      if (!a) { const u = unknown?.get(p), why = "whether something elsewhere needs it can't be told"; no(p, u ? { ...hides(by, `${why}: ${u}`), ...(o.who(by)?.within === null ? {} : { told: why }) } : why); continue; }
      if (stay.has(p)) { no(p, linked(stay.get(p)!)); continue; }
      if (a.trees) { no(p, `${a.trees} ${a.trees === 1 ? "place elsewhere needs" : "places elsewhere need"} a git repository in it`); continue; }
      try {
        const disk = diskOf(p), l = await o.away.awayLook(p, { signal, seen: (files, bytes) => { at.files = files; at.bytes = bytes; } });
        if (l.folder !== p || diskOf(p) !== disk) throw new Error("another folder came in its place");
        if (l.stops.length) { no(p, stopsOf(l)); continue; }
        const made: AwayLook["again"] = []; for (const x of l.again) if (await C!.made(join(p, x.path), signal).catch(() => false)) made.push(x);
        signal.throwIfAborted();
        found.set(p, { needs: l.needs, free: l.free, f: { folder: l.folder, disk, look: l.id, files: l.files, folders: l.folders, links: l.links, bytes: l.bytes, asks: l.asks, again: made, againMore: l.againMore, out: l.out,
          path: l.folder, last: a.last, frees: a.frees, why: r.reasons?.[i] ?? "", cleaned: cleanedOf({ again: made }, a), kept: C!.book.notes(p).map((k) => ({ ...k, who: visible(clean(k.who)), note: visible(clean(k.note)) })), into: a.into.length, before: paths.filter((x) => x !== p && a.into.some((f) => under(f, x))), trees: 0 } });
      } catch (e) { if (signal.aborted) return; no(p, q((e as Error).message)); }
    }
    if (signal.aborted || stopped || byId(id)?.state !== "looking") return;
    // (one that couldn't go has links into another: that one stays too)
    const go = inOrder(order.filter((p) => found.has(p)), (p) => all!.get(p)!.into);
    for (const [p, from] of go.stay) no(p, linked(from));
    // (a yes begins a folder within a day, and the site holds none by a yes of 14 days: what wouldn't make both, with time to spare for waiting, isn't
    //  asked for now, nor what goes only after such a one)
    const put = speeds(), late = new Set<string>(); let ms = 0;
    for (const p of go.order) {
      const f = found.get(p)!.f, took = lasts(put, "put", f.bytes) ?? 0, first = f.before!.find((b) => late.has(b)), fast = "as fast as this computer last saved";
      const why = took > CLOSE_LIMITS.doneMs ? `${fast}, it would take ${longText(took)}, longer than the ${CLOSE_LIMITS.doneMs / 86_400_000} days there are for saving; a part of it that stands alone can be closed by itself`
        : first ? `it can go only after ${q(first)}, which isn't asked for now`
        : ms > CLOSE_LIMITS.waitMs || ms + took > CLOSE_LIMITS.doneMs ? `${fast}, the others before it take ${longText(ms)}, and then it's too late for it by the same yes: ask for it afterwards` : "";
      if (why) { late.add(p); no(p, why); } else ms += took;
    }
    const time = lasts(put, "put", 1) === null ? UNTIMED : undefined;
    const l = go.order.filter((p) => !late.has(p)).map((p) => found.get(p)!), facts = l.map((x) => x.f);
    const over = (why: string, own = why) => end(id, "failed", isOwn(r) ? `It can't be closed: ${own}` : "can't be closed", `The person wasn't asked, and nothing was changed: ${why}`, { not });
    if (!facts.length) return over(`none of these can be closed. ${not.map(heardOf).map((x) => `${q(x.folder)}: ${x.why}`).join(". ")}.`, `${not.map((x) => x.why).join(". ")}.`);
    const need = l.reduce((n, x) => n + x.needs, 0), free = l.some((x) => x.free === null) ? null : Math.min(...l.map((x) => x.free!)), room: RoomAll = { need, free, max: C!.max?.() ?? null };
    if (free !== null && need > free) return over(`they need ${bytesOf(need)} in the person's storage at Sagebrush, and ${bytesOf(free)} are free there. Ask for fewer.`, `it needs ${bytesOf(need)} in your storage at Sagebrush, and ${bytesOf(free)} are free there.`);
    change(id, { state: "waiting", ready: now(), put: { paths, facts, ...(time ? { time } : {}), ...(unseen ? { unseen: { ...unseen, some: unseen.some.map((x) => visible(clean(x))) } } : {}) }, room, sum: sumOf(facts), not });
    changed();
  }

  // ---- one that no longer stands
  const backNow = async (b: BackFacts) => { const f = (await o.away.awayList()).find((x) => x.folder === b.folder); return !!f && text({ ...f, to: b.to, want: b.want, disk: b.disk, above: o.away.awayAbove(b.folder, b.to) ?? undefined, reads: b.reads }) === text(b); };
  function settle(r: AwayRequest): AwayRequest {
    if (r.state !== "waiting" && r.state !== "looking") return r;
    const w = o.who(r.by.conversation);
    const why = !w && !isOwn(r) ? "the conversation that asked is gone" : w?.open ? "an open model can't ask for this" : r.one ? (r.ready && now() - r.ready > CLOSE_LIMITS.ttlMs ? "nobody decided it within a day" : now() - r.at > AWAY_LIMITS.ttlMs + CLOSE_LIMITS.ttlMs ? "it wasn't looked at within a day" : "") : now() - (r.ready ?? r.at) > AWAY_LIMITS.ttlMs ? "nobody decided it within a day" : "";
    if (!why) return r;
    looks.get(r.id)?.c.abort();
    end(r.id, "void", why, `${why[0].toUpperCase()}${why.slice(1)}: ${what(r)}.`);
    return byId(r.id)!;
  }

  // ---- what became of a folder (away.ts), told to the agent as it's known
  const GONE = new Set<string>(["trashed", "removed"]);
  const ENDED = new Set<string>(["stays", "trashed", "removed", "back", "stopped", "unclear", "unknown"]);
  const became = (kind: AwayRun["kind"], p: Part): string => {
    const differs = kind === "back" && !!p.why?.startsWith(NOT_SAME), f = q(p.folder), at = p.where ? ` at ${q(p.where)}` : "", why = p.why ? `: ${p.why}` : "";
    switch (p.state) {
      case "waits": return `${f} waits ${WAITS[p.waits ?? "browser"] ?? "for the person"}, and goes on by itself then.${p.waits === "copy" ? " It isn't to be deleted from the Trash before that." : ""}`;
      case "saved": return `${f} is in the cloud whole, compared with the disk. It wasn't taken from this disk: only the person moves it to the Trash. ${p.at ? `Compared at ${minute(p.at)}: later changes aren't in it.` : ""}${p.waits === "browser" ? " It has to stay here for now: the keys of the account changed, or a browser was removed, so one of the person's browsers has to show once more that the account opens the copy." : p.why ? ` ${p.why}` : ""} Don't delete it yourself.`;
      case "trashed": return `${f} is put away: it's in the cloud, and this computer's copy is in the Trash${at}.`;
      case "removed": return `${f} is put away: it's in the cloud, and no longer on this disk. bring_folder_back asks for it.`;
      case "back": return `${f} is here again${at}${why}.`;
      case "stays": return kind === "back" && o.close ? `${f} wasn't opened${why}. It's still closed.${differs ? " Only the person can open it all the same, in the browser." : ""}` : kind === "back" ? `${f} wasn't brought back${why}. It's still put away.` : `${f} wasn't put away, and nothing was taken from it${why}.`;
      case "stopped": return kind === "back" ? `${o.close ? "Opening" : "Bringing back"} ${f} was stopped${why}.` : `Putting ${f} away was stopped${why}. Look whether it's in its place before you work in it.`;
      default: return `What became of ${f} isn't known${why}. Look before you work in it, and leave it to the person.`;
    }
  };
  const WHY_WORDS: Partial<Record<AwayWhy, string>> = {
    room: "there isn't enough room for it in the person's storage at Sagebrush", disk: "this disk has too little room for that", differs: "what was saved isn't the same as the folder", unread: "something in it can't be read",
    offline: "Sagebrush's site couldn't be reached", ended: "Sagebrush here was stopped meanwhile, or may not write to that copy any more", site: "the site can't keep folders like this yet",
    kept: "the person said to leave it closed",
    unmoved: "the copy is whole and kept, but the folder couldn't be moved out of its place, so nothing of it was removed",
  };
  const whyOf = (r: AwayRun) => [r.why === "differs" && r.kind === "back" ? NOT_SAME : r.why === "names" ? "names in it are one and the same on that disk" : r.why === "taken" && !r.words ? "something lies at its place already" : r.why === "changed" ? "something in it changed" : r.why === "yes" ? "the person's yes doesn't count any more: the browser may not have things run here now, or the site has no such yes with these days. Ask again once the person has reloaded their page" : r.why === "late" ? `it couldn't begin within a day${r.words ? "" : " of the yes"}, so ask again` : r.why === "stop" ? "the person stopped it" : r.why === "password" ? "what the person's account keeps doesn't open the copy" : r.why === "busy" ? `somebody works in it${r.who?.length ? ` (${r.who.slice(0, NAMED).map(q).join(", ")})` : ""}` : r.words ? q(r.words) : r.why ? WHY_WORDS[r.why] ?? r.why : "", r.names?.length ? `${r.names.slice(0, NAMED).map(q).join(", ")}${(r.namesTotal ?? 0) > NAMED ? ` and ${r.namesTotal! - NAMED} more` : ""}` : ""].filter(Boolean).join(": ");
  const early: AwayRun[] = [], shown = (r: AwayRequest, p: Part): Part => (r.back ? { ...p, folder: r.back.name } : p);
  function heard(run: AwayRun): boolean {
    if (stopped) return false;
    // (the person's own: no agent waits for it)
    if (run.kind === "back" && run.state === "back" && run.where) for (const c of o.close?.book.list().filter((c) => c.path === run.where && !c.open) ?? []) if (o.away.awayLies(c.folder, c.path) === "folder") o.close!.book.seen(c.folder);
    if (run.by === null) return true;
    // (begun as this host stopped, before its number was noted: the one of that conversation that isn't known to have begun)
    const r = st.requests.find((x) => x.parts?.some((p) => p.run === run.run)) ?? st.requests.find((x) => x.by.conversation === run.by && !!x.put === (run.kind === "away") && x.parts?.some((p) => !p.run && p.folder === run.folder));
    if (!r) return true;
    // (the yes is still being carried out: taken right after it. Not confirmed, so it's told again if this host stops first)
    if (r.state === "starting") { early.push(run); return false; }
    const i = r.parts!.findIndex((p) => p.run === run.run || (!p.run && p.folder === run.folder)), had = r.parts![i], why = whyOf(run);
    if (had.run === run.run && had.state === run.state && had.waits === run.waits && (run.state !== "saved" || (had.why ?? "") === why)) return true;
    const p: Part = { folder: had.folder, run: run.run, state: run.state, at: run.at, ...(run.waits ? { waits: run.waits } : {}), ...(why ? run.why === "busy" ? hides(r.by.conversation, why) : { why } : {}), ...(run.why ? { code: run.why } : {}), ...(run.where ? { where: run.where } : {}) };
    if (r.one) { if (GONE.has(run.state)) gone(r, p, had.leave ?? []); change(r.id, { parts: r.parts!.map((x, k) => (k === i ? { ...p, ...(had.leave ? { leave: had.leave } : {}) } : x)) }); overIf(r.id); changed(); return true; }
    // (in its place again: it's no longer one that's closed)
    if (r.back && run.state === "back") { const c = o.close?.book.list().find((c) => c.folder === r.back!.folder); if (c && c.path === r.back.to) o.close!.book.opened(c.folder); }
    // (one that's stored may have to stay, and may go again, more than once: each has its own key, as the same one is told only once)
    change(r.id, { parts: r.parts!.map((x, k) => (k === i ? p : x)), owed: say(r, `${run.run}-${run.state}${run.waits ? `-${run.waits}` : ""}${had.run === run.run && had.state === "saved" && run.state === "saved" ? `-${run.at}` : ""}`, became(run.kind, heardOf(shown(r, p)))) });
    tellOwed(); changed();
    return true;
  }

  /** One was closed: it's on the list, and a small text at its place says so. */
  function gone(r: AwayRequest, p: Part, leave: string[]) {
    const C = o.close, f = r.put!.facts!.find((x) => x.folder === p.folder), id = p.run && o.away.awayStatus(p.run)?.id32; if (!C || !f) return;
    if (!id) return log(`[away] ${r.id}: ${q(p.folder)} is gone from its place, and has no number in the cloud: it isn't on the list of closed folders`);
    const cut = (f.cleaned ?? []).filter((c) => leave.includes(c.path)), name = isOwn(r) ? "the person" : r.by.handle ? `@${r.by.handle}` : r.by.title, bytes = Math.max(0, f.bytes - cut.reduce((n, c) => n + c.bytes, 0));
    C.book.add({ folder: id, path: f.folder, run: p.run!, at: Math.min(p.at ?? now(), now()), by: { conversation: r.by.conversation, name }, why: f.why ?? "", files: f.files - cut.reduce((n, c) => n + c.files, 0), bytes, cleaned: cut.map(({ path, files, bytes, how }) => ({ path, files, bytes, how })) });
    const ms = lasts(speeds(), "back", bytes);
    void o.away.awayPlace(p.run!, { address: C.address(f.folder), ...(isOwn(r) ? {} : { by: name, why: f.why }), ...(ms ? { minutes: ms / 60_000 } : {}) }).catch((e) => log(`[away] ${r.id}: no text at the place: ${(e as Error).message}`));
  }

  /** All of a question to close folders is over: its agent hears it, in one line, once. (A folder that goes to the Trash later is the person's own doing) */
  function overIf(id: string) {
    const r = byId(id)!;
    if (!r.one || r.done || r.state !== "approved" || !r.parts!.every((p) => OVER.has(p.state ?? ""))) return;
    const facts = r.put!.facts!, left = facts.filter((f) => !r.parts!.some((p) => p.folder === f.folder)), disk = { before: r.disk?.before ?? null, now: o.close?.free(dirname(facts[0].folder)) ?? null };
    change(id, { done: now(), disk, owed: say(r, "over", overText({ parts: r.parts!.map(heardOf), facts, not: [...(r.not ?? []).map(heardOf), ...left.map((f) => ({ folder: f.folder, why: "the person left it open" }))], disk }, q)) });
    tellOwed();
  }
  /** What the person said yes to is begun, each folder once; then the agent is told. Also for one that this host left half way. */
  /** Why a folder isn't where it was, or not that one any more, since the person saw it; "": it is. */
  function moved(r: AwayRequest, folder: string): string {
    try {
      if (r.back) {
        const { to, disk, folder: id } = r.back, up = dirname(to);
        if (realpathSync(up) !== up || diskOf(up) !== disk) return `${q(up)} is another folder now`;
        if (o.away.awayLies(id, to) === "closed") return "";
        let l: string[]; try { diskOf(to); l = readdirSync(to); } catch (e) { if ((e as { code?: string }).code === "ENOENT") return ""; throw e; }
        return l.length ? `${q(to)} has something in it by now` : "";
      }
      return realpathSync(folder) === folder && diskOf(folder) === r.put!.facts!.find((f) => f.folder === folder)!.disk ? "" : "another folder is in its place now";
    } catch { return "it can't be found, or read, any more"; }
  }
  /** `first`: nothing of it can have begun yet. (Later that's away.ts's to tell, by the key: a folder that has begun may be gone from its place rightly) */
  async function carry(id: string, first = false): Promise<Part[]> {
    const r = byId(id)!, facts = r.put?.facts ?? [], by = r.by.conversation, key = (i: number) => `${id}-${i}`;
    for (const [i, had] of r.parts!.entries()) {
      if (had.run || had.state) continue;
      let p: Part = { folder: had.folder, ...(r.one ? { leave: had.yes?.leave ?? had.leave ?? [] } : {}) };
      // (all may have been stopped since the one before. After a restart: one that didn't begin is looked at as before it began the first time)
      const off = o.halted?.(), fresh = first || !o.away.awayBegun(key(i)), why = off || (fresh ? moved(r, had.folder) : ""), no = why ? { why } : fresh && r.one ? staysNow(had.folder, by) : null;
      if (no) { change(id, { parts: byId(id)!.parts!.map((x, k) => (k === i ? { ...p, state: fresh ? "stays" : "unknown", ...no } : x)) }); continue; }
      // (what was looked at before the question may hold something of somebody's by now)
      if (fresh && r.one) { let own = ""; for (const x of had.yes?.leave ?? []) if (!own && !(await o.close!.made(join(had.folder, x)).catch(() => false))) own = x;
        if (stopped) return byId(id)!.parts!;
        if (own) { change(id, { parts: byId(id)!.parts!.map((x, k) => (k === i ? { ...p, state: "stays", why: `something in ${q(own)} isn't as its program made it any more` } : x)) }); continue; } }
      try {
        const x: { run: string; waits?: AwayWaits } = r.back ? await o.away.awayBack({ folder: r.back.folder, to: r.back.to, version: r.back.want ?? r.back.version, by, key: key(i), disk: r.back.disk, ...(r.own ? { alone: true } : {}), ...(r.back.above ? { above: r.back.above } : {}), ...(had.yes?.gently ? { gently: true } : {}) })
          : await o.away.awayPut({ path: had.folder, id: facts.find((f) => f.folder === had.folder)!.look, leave: had.yes?.leave ?? [], agreed: had.yes?.agreed ?? [], by, key: key(i), disk: facts.find((f) => f.folder === had.folder)!.disk, ...(r.said === undefined ? {} : { yes: r.said }), ...(r.signed ? { signed: { by: r.signed.by, of: accountOf(r.signed.of), word: { id: r.signed.id, days: r.signed.days, said: { of: r.signed.of, id: r.id, sha: shaOfAsk(r), at: r.signed.at, sig: r.signed.sig, yes: r.signed.yes } } } } : r.where ? { signed: r.where } : {}), ...(had.yes?.gently ? { gently: true } : {}), ...(had.yes?.read ? { read: true } : {}) });
        p = { ...p, run: x.run, state: x.waits ? "waits" : "running", ...(x.waits ? { waits: x.waits } : {}) };
      } catch (e) { p = { ...p, state: "stays", ...hides(by, q((e as Error).message)) }; }
      // (this one ends: the next one carries on, with the same key)
      if (stopped) return byId(id)!.parts!;
      change(id, { parts: byId(id)!.parts!.map((x, k) => (k === i ? p : x)) });
    }
    if (r.one) { end(id, "approved", "", ""); for (const x of early.splice(0)) heard(x); overIf(id); return byId(id)!.parts!; }
    const parts = byId(id)!.parts!, kind = r.put ? "away" as const : "back" as const, less = facts.filter((f) => !parts.some((p) => p.folder === f.folder));
    const own = r.own && parts[0].state === "running";
    end(id, "approved", "", own ? "" : [r.own ? "" : `The person said yes${less.length ? `, but not to ${less.map((f) => q(f.folder)).join(", ")}: nothing changes there` : ""}.`, ...parts.map((p) => (p.state === "running" ? `${q(shown(r, p).folder)}: ${r.put ? "it's being put away" : (o.close ? "it's being opened" : "it's being brought back")}; you're told once it's done.${r.put ? " Don't write in it." : ""}` : became(kind, heardOf(shown(r, p)))))].filter(Boolean).join(" "));
    for (const x of early.splice(0)) heard(x);
    return parts;
  }

  // ---- at start: what was damaged, or under way as this host stopped
  {
    const bad = st.requests.filter((r) => !macOk(r));
    if (bad.length) { log(`[away] ${bad.length} request(s) aren't as Sagebrush wrote them: dropped`); commit({ ...st, requests: st.requests.filter((r) => !bad.includes(r)) }); }
    for (const r of st.requests) if (r.state === "looking") lookAt(r.id);
    else if (r.state === "starting") {
      // (all is stopped, or the yes is over a day old: nothing begins now, and whether it had isn't known. If it had, away.ts goes on with it and says so)
      const late = now() - (r.said ?? r.at) > AWAY_LIMITS.ttlMs;
      if (late || o.halted?.()) change(r.id, { parts: r.parts!.map((p): Part => (p.run || p.state ? p : { folder: p.folder, ...(r.one ? { leave: p.yes?.leave ?? [] } : {}), state: "unknown", why: late ? "Sagebrush was off for more than a day after the yes, so it isn't begun now. If you hear no more of it, ask again" : "Sagebrush stopped as it was to begin" })) });
      void Promise.resolve().then(() => carry(r.id)).catch((e) => log(`[away] ${r.id}: ${(e as Error).message}`));
    }
    // (all was over, and this host stopped before that was written)
    for (const r of st.requests) overIf(r.id);
    tellOwed();
    o.away.onEnd(heard);
  }

  const plainly = <T extends { told?: string }>({ told: _, ...x }: T) => x;
  const view = (r: AwayRequest) => { const { owed: _, where: _w, ...x } = r, l = looks.get(r.id); return { ...x, ...(x.not ? { not: x.not.map(plainly) } : {}), ...(x.parts ? { parts: x.parts.map(plainly).map((p) => { const w = p.run && p.state !== "stays" && p.state !== "stopped" ? o.away.awayStatus(p.run)?.proved : undefined; return w === undefined ? p : { ...p, proved: w }; }) } : {}), expires: (r.ready ?? r.at) + (r.one ? CLOSE_LIMITS.ttlMs : AWAY_LIMITS.ttlMs), ...(r.state === "looking" && l ? { seen: { folder: r.put!.paths[l.at], files: l.files, bytes: l.bytes } } : {}) }; };
  const plain = (p: unknown): p is string => typeof p === "string" && p.length > 0 && p.length <= 4096 && !p.includes("\0") && isAbsolute(p);
  /** Whether one more may be asked, by this conversation. */
  function may(chat: string, why: unknown, own = false): Outcome<{ who: NonNullable<ReturnType<AwayAsksOptions["who"]>>; words: string }> {
    const w = o.who(chat), no = (why: string) => ({ ok: false as const, why });
    if (!w) return no("no such conversation here");
    // (never offered the tool, and refused here too)
    if (w.open) return no("an open model can't ask for this");
    if (why !== undefined && (typeof why !== "string" || why.length > AWAY_LIMITS.why)) return no(`why: at most ${AWAY_LIMITS.why} characters`);
    if (st.requests.map(settle).filter((r) => open(r) && r.by.conversation === chat).length >= AWAY_LIMITS.waiting) return no(`${AWAY_LIMITS.waiting} of this conversation's requests wait already. One request can name several folders`);
    // (one that's opened at its own place asks nothing of the person)
    if (!own && st.asked.filter((t) => now() - t < 3_600_000).length >= AWAY_LIMITS.perHour) return no(`this computer's agents asked for ${AWAY_LIMITS.perHour} in the last hour: later`);
    return { ok: true, who: w, words: clean(String(why ?? "")).trim().slice(0, AWAY_LIMITS.why) };
  }
  function put(chat: string, w: { title: string; handle: string | null }, why: string, c: Pick<AwayRequest, "put" | "back" | "own" | "state" | "ready" | "said" | "parts" | "one" | "computer" | "host" | "reasons">) {
    let id: string; do id = "w" + randomBytes(4).toString("hex"); while (byId(id));
    const r: AwayRequest = { id, at: now(), by: { conversation: chat, title: clean(w.title).replace(/\s+/g, " ").trim().slice(0, 200), handle: w.handle }, why, ...c };
    commit({ requests: [...st.requests, { ...r, mac: macOf(r) }], asked: c.own || isOwn(r) ? st.asked : [...st.asked, now()] });
    log(`[away] ${id}: ${chat || "the person"} asks`); changed();
    return id;
  }
  /** (close-tools.ts ends each with a full stop) */
  const whole = (s: string) => s.replace(/\.$/, ""), day = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const plan = async (folder: string) => { let t: ReturnType<typeof setTimeout> | undefined; try { const it = await Promise.race([o.away.awayPlan(folder), new Promise<null>((r) => { t = setTimeout(() => r(null), 5000); })]); return it; } catch { return null; } finally { clearTimeout(t); } };
  /** …and what that means for its stored copy */
  const storedSays = (it: AwayPlan | null) => (it?.goes ? (it.goes <= now() ? "may be deleted from now on, as the person asked" : `is to be deleted, as the person asked: it goes on ${day(it.goes)}`) : it?.until ? (it.until <= now() ? `was to stay until ${day(it.until)}. That's over, and it may be deleted from now on` : `stays until ${day(it.until)} at least`) : "stays");
  /** The closed folder that an agent means, by its path, its address or its id; or why there's none. */
  function oneOf(chat: string, folder: unknown): Closed | string {
    const C = o.close, w = o.who(chat); if (!C || !w || w.open) return "no folder is closed on this computer";
    const all = C.book.list().filter((c) => w.within === null || under(c.path, w.within)), said = typeof folder === "string" ? folder.replace(/(.)\/+$/, "$1") : "", c = all.filter((c) => c.folder === said || c.path === said || C.address(c.path) === said).at(-1);
    return c ?? `folder: none that's closed here lay at ${q(said)}. ${all.length ? `Closed are: ${all.slice(-20).map((x) => q(x.path)).join(", ")}${all.length > 20 ? ` and ${all.length - 20} more (closed_folders lists them)` : ""}` : "None is closed"}`;
  }
  /** The real folders that an agent names; or why not. */
  function placesOf(l: string[], within: string | null, own = false): Outcome<{ paths: string[] }> {
    const paths: string[] = [], no = (why: string) => ({ ok: false as const, why });
    for (const p of l) {
      let real: string;
      try { real = realpathSync(p); } catch { return no(`${q(p)}: there's no such folder, or it can't be read`); }
      // (by a link it's another folder that would go than the one that's named)
      try { if (lstatSync(p.replace(/\/+$/, "") || "/").isSymbolicLink()) return no(`${q(p)} is a link: name the folder itself`); if (!lstatSync(real).isDirectory()) return no(`${q(p)} isn't a folder`); } catch { return no(`${q(p)} can't be read`); }
      if (within !== null && !under(real, within)) return no(HELD(q(within)));
      paths.push(real);
    }
    for (const [i, p] of paths.entries()) for (const x of paths.slice(i + 1)) if (under(p, x) || under(x, p)) return no(p === x ? `${q(p)} is named twice` : `one of these is in the other: ${q(p)}, ${q(x)}`);
    // (the person's own question and an agent's don't wait for one another. Both said yes to: the later one finds the folder on its way, and it stays with that)
    const twice = st.requests.find((r) => open(r) && !isOwn(r) && r.put?.paths.some((x) => paths.some((p) => under(p, x) || under(x, p))));
    return twice && !own ? no(`a request for one of these folders, or for one in it or around it, waits already (${twice.id})`) : { ok: true, paths };
  }
  const HELD = (f: string) => `you may ask only for folders in ${f}, where you work`;

  return {
    /** An agent asks to have folders put away (its tool). */
    askPut(chat: string, a: { path?: unknown; why?: unknown }): Outcome<{ id: string; text: string }> {
      const m = may(chat, a.why), no = (why: string) => ({ ok: false as const, why });
      if (!m.ok) return m;
      const l = Array.isArray(a.path) ? a.path : [a.path];
      if (!l.length || l.length > AWAY_LIMITS.folders || !l.every(plain)) return no(`path: a folder's full path, or a list of at most ${AWAY_LIMITS.folders}`);
      const real = placesOf(l as string[], m.who.within);
      if (!real.ok) return real;
      const { paths } = real;
      const id = put(chat, m.who, m.words, { put: { paths }, state: "looking" });
      lookAt(id);
      return { ok: true, id, text: `Asked (${id}). Sagebrush looks at ${paths.length === 1 ? "the folder" : "the folders"} first, which can take minutes, and then the person decides, within a day. Nothing is changed until then, so go on without it: you're told what came of it. Don't write in ${paths.length === 1 ? "it" : "them"} meanwhile: a yes counts only for what was there. ${takes(forecast(speeds(), "put", TEN_GB), "10 GB take ")}` };
    },
    /** An agent wants folders closed (folder_close): the person is asked once, for all that can go. */
    askClose(chat: string, a: { folders?: unknown }): Outcome<{ id: string; text: string }> {
      const m = may(chat, undefined), no = (why: string) => ({ ok: false as const, why }), C = o.close, l = a.folders;
      if (!C) return no("folders can't be closed on this computer yet");
      if (!m.ok) return m;
      const computer = visible(clean(C.computer())).slice(0, 80);
      if (!computer) return no("this computer has no name that the person could be shown");
      if (!Array.isArray(l) || !l.length || l.length > CLOSE_LIMITS.folders || !l.every((f) => isObj(f) && plain(f.path))) return no(`folders: a list of at most ${CLOSE_LIMITS.folders}, each {path: its full path, why}`);
      if (!l.every((f) => typeof f.why === "string" && visible(f.why) && f.why.length <= 4 * CLOSE_LIMITS.why)) return no(`why: for each folder, in one line of at most ${CLOSE_LIMITS.why} characters, why nobody needs it now`);
      const reasons = l.map((f) => visible(clean(f.why))); if (reasons.some((w) => w.length > CLOSE_LIMITS.why)) return no(`why: at most ${CLOSE_LIMITS.why} characters for each folder`);
      const bad = C.book.troubles(); if (bad) return no(`no browser of the person's could open ${bad === 1 ? "a folder that was" : `${bad} folders that were`} closed here earlier, so nothing more is closed until the person has looked at that on the Agents page`);
      const had = st.requests.map(settle).filter((r) => r.one && !isOwn(r)), waits = had.find((r) => open(r));
      if (waits) return no(`${waits.by.conversation === chat ? "your question" : "another agent's question"} to close folders is open on this computer (${waits.id}), and there's one at a time. Go on with something else`);
      const nay = had.filter((r) => r.state === "declined" && now() - r.decided! < CLOSE_LIMITS.afterNoMs).at(-1);
      if (nay) return no(`the person said no to closing folders on this computer. Nobody asks again before ${utc(nay.decided! + CLOSE_LIMITS.afterNoMs)}. The folders stay as they are: don't delete, move or empty them another way`);
      const real = placesOf(l.map((f) => f.path), m.who.within);
      if (!real.ok) return real;
      // (what can be said at once isn't a message later)
      const now0 = real.paths.map((p) => staysNow(p, chat));
      if (now0.every((x) => x)) return no(`${now0.length === 1 ? "it stays open" : "all of these stay open"}: ${now0.map((x, i) => `${q(real.paths[i])}: ${x!.told ?? x!.why}`).join("; ")}`);
      const id = put(chat, m.who, "", { put: { paths: real.paths }, state: "looking", one: true, computer, host: C.host.id, reasons });
      lookAt(id);
      return { ok: true, id, text: `Begun (${id}). Sagebrush looks at ${real.paths.length === 1 ? "it" : "them"} first, which can take minutes, and then asks the person once, for all that can be closed; the question stands for a day. Nothing is closed yet. End your turn, or go on with something else: you get one message when it's over. Until then don't write in ${real.paths.length === 1 ? "that folder, and don't remove it" : "those folders, and don't remove any of them"} yourself. ${takes(forecast(speeds(), "put", TEN_GB), "10 GB take ")}` };
    },
    /** The person presses to close a folder: the same look and the same question, which they sign, with no agent in it. It counts for no agent's limit, and none hears of it.
     *  Pressed again while it's open, or while that very folder is still on its way: that one, so that it's found again and can be stopped. */
    askOwn(folder: string, from: From): Outcome<{ id: string }> | { ok: false; no: No } {
      const no = (why: string) => ({ ok: false as const, why }), C = o.close;
      if (!C) return no("folders can't be closed on this computer yet");
      if (typeof from === "string") return { ok: false, no: from };
      if (!from.may()) return { ok: false, no: "browser" };
      const off = o.halted?.(), computer = visible(clean(C.computer())).slice(0, 80), bad = C.book.troubles(); if (off) return no(off);
      if (!computer) return no("this computer has no name that you could be shown");
      if (!plain(folder)) return no("path: a folder's full path");
      const real = placesOf([folder], null, true); if (!real.ok) return real;
      const had = st.requests.map(settle).find((r) => isOwn(r) && !!r.put && r.put.paths[0] === real.paths[0] && (open(r) || (going(r) && diskOf(real.paths[0]) === r.put.facts?.[0]?.disk))); if (had) return { ok: true, id: had.id };
      if (bad) return no(`none of your browsers could open ${bad === 1 ? "a folder that was" : `${bad} folders that were`} closed here earlier, so nothing more is closed until you have looked at that on the Agents page`);
      const now0 = staysNow(real.paths[0], ""); if (now0) return no(`it stays open: ${now0.why}`);
      const id = put("", NOBODY, "", { put: { paths: real.paths }, state: "looking", one: true, computer, host: C.host.id, reasons: [""] });
      lookAt(id);
      return { ok: true, id };
    },
    /** An agent opens a closed folder again (folder_open): at its own place, where nothing but our own text lies, and with room left, at once; else the person is asked. */
    async askOpen(chat: string, a: { folder?: unknown; to?: unknown }): Promise<Outcome<{ id: string; text: string }>> {
      const no = (why: string) => ({ ok: false as const, why }), C = o.close, m = may(chat, undefined, true); if (!C) return no("no folder is closed on this computer"); if (!m.ok) return m;
      const c = oneOf(chat, a.folder); if (typeof c === "string") return no(c);
      if (a.to !== undefined && a.to !== c.path) return this.askBack(chat, { folder: c.folder, to: a.to, why: "to open it at another place" });
      const lies = o.away.awayLies(c.folder, c.path);
      if (lies !== "closed" && lies !== "nothing") return no(`something else lies at ${q(c.path)} by now, and nothing is written over it. Give \`to\`, the full path of a new folder, and the person is asked`);
      if (st.requests.some((r) => r.back?.folder === c.folder && (open(r) || going(r)))) return no("it's being opened already");
      const bar = o.away.awayBar(c.folder); if (bar) return no(whole(barSays(bar)));
      const up = dirname(c.path), free = C.free(up), left = C.line(up), due = o.away.awayDue();
      let disk: string; try { disk = diskOf(up); } catch { return no(whole(barSays("gone"))); }
      const it = await plan(c.folder), stored = it?.goes || it?.until ? `its stored copy ${storedSays(it)}` : "its copy stays stored";
      const small = (why: string) => no(`${why}. Nothing was removed for it. It stays closed, as since ${day(c.at)}; ${stored}. ${it?.plan ? "Close others first (disk_room shows which). " : it ? "" : "If the account has a plan, closing others first makes room (disk_room shows which). "}If you need one file, closed_file fetches it. Tell the person if you need all of it`);
      if (free === null) return small("how much room this disk has can't be told now");
      if (free - c.bytes < left) return small(`it needs ${bytesOf(c.bytes)}, ${bytesOf(free)} are free on this disk, and ${bytesOf(left)} of that have to stay free`);
      if (free - c.bytes - due < left) return small(`it needs ${bytesOf(c.bytes)}, and others are being opened or closed here now: with them too little of the disk would stay free. Try again when they're done`);
      let f: AwayFolder | undefined; try { f = (await o.away.awayList()).find((x) => x.folder === c.folder); } catch { return no("the stored copy can't be asked for now: try again in a few minutes"); }
      if (!f || f.state !== "final") return no("the site has no such stored copy");
      const again = may(chat, undefined, true); if (!again.ok) return again;
      const id = put(chat, again.who, "", { back: { ...f, to: c.path, disk }, own: true, state: "starting", said: now(), parts: [{ folder: c.folder, yes: { leave: [], agreed: [] } }] }), p = (await carry(id, true))[0];
      if (p.state !== "running" && p.state !== "waits") return no(p.told ?? p.why ?? "it couldn't be begun");
      return { ok: true, id, text: `Begun (${id}): ${q(c.path)} is being opened, ${bytesOf(c.bytes)}, ${c.files.toLocaleString("en-US")} files. ${takes(forecast(speeds(), "back", c.bytes), "it takes ")} You get a message when it's there.${p.waits === "turn" ? " It waits for its turn first, as two folders are opened at a time; the room on the disk is looked at again then." : p.state === "waits" ? " It waits for a browser of the person's first." : ""}${c.cleaned.length ? ` Not stored, so to be made again: ${c.cleaned.map((x) => `${q(x.path)} (${x.how})`).join(", ")}.` : ""}${it?.plan ? "" : it ? " The account has no plan now, so it can't be closed again until there is one." : " If the account has no plan by now, it can't be closed again."} The stored copy ${storedSays(it)}.` };
    },
    /** What's closed here (closed_folders), the newest first; what an agent that's held to a folder may see of it. */
    closed(chat: string): Closed[] { const w = o.who(chat); return !w || w.open || !o.close ? [] : o.close.book.list().filter((c) => w.within === null || under(c.path, w.within)).reverse(); },
    /** One closed folder's file names (closed_folders with `folder`), or one file of it put where nothing lies (closed_file). */
    async names(chat: string, a: { folder?: unknown; find?: unknown; after?: unknown }): Promise<Outcome<{ text: string }>> {
      const c = oneOf(chat, a.folder), no = (why: string) => ({ ok: false as const, why }); if (typeof c === "string") return no(c);
      if ([a.find, a.after].some((x) => x !== undefined && (typeof x !== "string" || !x || x.length > 4096))) return no("find, after: texts");
      try {
        const r = await o.away.awayNames(c.folder, { find: a.find as string | undefined, after: a.after as string | undefined, most: 200, signal: AbortSignal.timeout(50_000) });
        return { ok: true, text: `${q(c.path)}, closed: ${a.find ? `${r.found.toLocaleString("en-US")} of its ${r.files.toLocaleString("en-US")} files have that in their path` : `${r.files.toLocaleString("en-US")} files`}.\n${r.names.map((x) => `${q(x.path)} ${x.link ? "(a link)" : bytesOf(x.size)}`).join("\n")}${r.more ? `\nThere are more: after: ${q(r.names.at(-1)!.path)}` : ""}` };
      } catch (e) { return no(q((e as Error).message)); }
    },
    async file(chat: string, a: { folder?: unknown; file?: unknown; to?: unknown }): Promise<Outcome<{ text: string }>> {
      const c = oneOf(chat, a.folder), no = (why: string) => ({ ok: false as const, why }); if (typeof c === "string") return no(c);
      if (typeof a.file !== "string" || !a.file || a.file.length > 4096 || a.file.includes("\0") || a.file.split("/").some((n) => !n || n === "." || n === "..")) return no("file: its path in that folder, like results/table.csv");
      if (!plain(a.to)) return no("to: the full path to put it at, where nothing lies");
      let to: string; try { to = join(realpathSync(dirname(a.to)), basename(a.to)); } catch { return no(`to: there's no folder ${q(dirname(a.to))}`); }
      const { within } = o.who(chat)!; if (within !== null && !under(to, within)) return no(HELD(q(within)));
      const what = `${q(a.file)} of ${q(c.path)}`, key = randomBytes(4).toString("hex");
      let told = false; const gets = o.away.awayFile({ folder: c.folder, file: a.file, to }).then(() => ({ ok: true as const, text: `${what} is at ${q(to)}. The folder stays closed.` }), (e) => no(`${what}: ${q((e as Error).message)}`));
      // (a large one takes longer than a tool may)
      void gets.then((r) => { if (told && !stopped) try { o.tell(chat, `[closed file] ${r.ok ? r.text : `Not fetched: ${r.why}.`}`, `closed-file-${key}`); } catch (e) { log(`[away] ${(e as Error).message}`); } });
      let t: ReturnType<typeof setTimeout> | undefined; const long = new Promise<null>((r) => { t = setTimeout(() => r(null), o.fileMs ?? 40_000); }), r = await Promise.race([gets, long]); clearTimeout(t);
      if (r) return r; told = true; return { ok: true, text: `${what} is being fetched to ${q(to)}; you get a message when it's there. Don't write at that place meanwhile.` };
    },
    /** What a folder is for, as an agent says (folder_keep). */
    keep(chat: string, a: { folder?: unknown; for?: unknown; until?: unknown; release?: unknown }): Outcome<{ text: string }> {
      const no = (why: string) => ({ ok: false as const, why }), C = o.close, w = o.who(chat); if (!C || !w || w.open) return no("folders can't be kept here");
      if (!plain(a.folder)) return no("folder: its full path");
      const real = placesOf([a.folder], w.within); if (!real.ok) return real;
      const p = real.paths[0];
      if (a.release === true) return C.book.release(p, chat) ? { ok: true, text: `Your word on ${q(p)} is taken back.` } : no("you've said nothing of that folder");
      const words = typeof a.for === "string" ? visible(clean(a.for)) : ""; if (!words || words.length > CLOSED_LIMITS.note) return no(`for: what it's for, in one line of at most ${CLOSED_LIMITS.note} characters`);
      const t = a.until === undefined ? undefined : Date.parse(String(a.until)); if (t !== undefined && !(t > now() && t <= now() + CLOSED_LIMITS.keepMs + 60_000)) return no("until: a time in the next 7 days, like 2027-01-31T18:00Z");
      C.book.note(p, { chat, name: visible(clean(w.handle ? `@${w.handle}` : w.title)) }, words, t);
      return { ok: true, text: t === undefined ? `Noted for ${q(p)}. It's shown where folders are looked through, and doesn't keep it open.` : `Kept open until ${new Date(Math.min(t, now() + CLOSED_LIMITS.keepMs)).toISOString().slice(0, 16).replace("T", " ")} UTC: ${q(p)}. folder_keep with release: true ends that sooner.` };
    },
    /** The person takes a closed folder that no browser can open off the list. */
    forgetClosed: (folder: string) => !!o.close?.book.forget(folder),
    /** The person, in the browser: a closed folder stays closed until they open it, or take that back. What asks for it, or is under way, ends. */
    leaveClosed(folder: string, on: boolean): boolean {
      if (!o.away.awayLeave(folder, on)) return false;
      if (on) for (const r of st.requests) if (r.back?.folder === folder && r.state === "waiting") end(r.id, "void", BARS.kept, `${BARS.kept[0].toUpperCase()}${BARS.kept.slice(1)}: ${what(r)}.`);
      changed(); return true;
    },
    /** …to have one brought back, into a folder that's new or empty. */
    async askBack(chat: string, a: { folder?: unknown; to?: unknown; version?: unknown; why?: unknown }): Promise<Outcome<{ id: string; text: string }>> {
      const no = (why: string) => ({ ok: false as const, why }), first = may(chat, a.why);
      if (!first.ok) return first;
      if (typeof a.folder !== "string" || !a.folder || a.folder.length > 4096) return no("folder: the name or the id of one that was put away");
      if (a.version !== undefined && (typeof a.version !== "string" || !/^[0-9a-f]{8,64}$/.test(a.version))) return no("version: a version's id");
      if (!plain(a.to)) return no("to: the full path of a folder that's new or empty");
      const to = normalize(a.to).replace(/(.)\/+$/, "$1"), { within } = first.who;
      let up: string;
      try { up = realpathSync(dirname(to)); if (!lstatSync(up).isDirectory()) throw 0; } catch { return no(`to: there's no folder ${q(dirname(to))} to put it in`); }
      const real = join(up, basename(to));
      // (where it was, our own text says that it's put away: that gives way)
      let file = false;
      try { if (!lstatSync(real).isDirectory()) file = true; else if (readdirSync(real).length) return no(`to: ${q(to)} has something in it: name one that's new or empty`); } catch (e) { if ((e as { code?: string }).code !== "ENOENT") return no(`to: ${q(to)} can't be read`); }
      if (within !== null && !under(real, within)) return no(HELD(q(within)));
      let disk: string; try { disk = diskOf(up); } catch { return no(`to: ${q(up)} can't be read`); }
      let all: AwayFolder[];
      try { all = await o.away.awayList(); } catch { return no("which folders are put away can't be asked now: try again in a few minutes"); }
      // (one that's held to a folder asks for those that lay in it, and isn't told that there are others)
      if (o.close && within !== null) { const its = new Set(o.close.book.list().filter((c) => under(c.path, within)).map((c) => c.folder)); all = all.filter((f) => its.has(f.folder)); }
      const hits = all.filter((f) => f.folder === a.folder), named = hits.length ? hits : all.filter((f) => f.name === a.folder);
      // (one that's held back hears of no others)
      const list = within !== null || !all.length ? "" : `. Put away are: ${all.slice(0, 20).map((f) => `${q(f.name)} from ${q(f.computer)} (${f.folder})`).join(", ")}${all.length > 20 ? ` and ${all.length - 20} more` : ""}`;
      if (named.length !== 1) return no(`folder: ${named.length ? "several of that name are put away: give its id" : "none of that name is put away"}${list}`);
      if (file && o.away.awayLies(named[0].folder, real) !== "closed") return no(`to: ${q(to)} is there, and isn't a folder`);
      if (named[0].state !== "final") return no("folder: it isn't put away whole yet");
      // (the answer took a moment)
      const m = may(chat, a.why); if (!m.ok) return m;
      if (named[0].kept) return no(whole(barSays("kept")));
      if (named[0].odd) return no(whole(barSays("differs")));
      const above = o.away.awayAbove(named[0].folder, real);
      const id = put(chat, m.who, m.words, { back: { ...named[0], to: real, disk, ...(above ? { above } : {}), ...(within !== null ? { reads: true as const } : {}), ...(a.version && a.version !== named[0].version ? { want: a.version as string } : {}) }, state: "waiting", ready: now() });
      return { ok: true, id, text: `Asked (${id}): the person decides, within a day. Nothing is ${o.close ? "opened" : "brought back"} until then, so go on without it: you're told what came of it. ${takes(forecast(speeds(), "back", named[0].bytes), "it takes ")}` };
    },

    list(conversation?: string) { return st.requests.map(settle).filter((r) => !conversation || r.by.conversation === conversation).map(view); },
    /** One, with the sha that says yes to exactly it. */
    get(id: string) { const had = byId(id); if (!had) return null; const r = settle(had); return { ...view(r), ...(r.state === "waiting" ? { sha: shaOfAsk(r) } : {}) }; },
    /** The person says yes to what they saw: to all of its folders, or to those they name. */
    async approve(id: string, sha: string, yes?: PutYes[], way: AwayWay = {}, where?: Browser): Promise<Outcome<{ parts: Part[] }>> {
      const had = byId(id), no = (why: string) => ({ ok: false as const, why });
      if (!had) return no("no such request");
      const r = settle(had);
      if (r.state !== "waiting") return no(r.state === "looking" ? "the folders are still being looked at" : `it's decided already: ${r.ended || r.state}`);
      if (r.one) return no("this one takes a yes that the browser signs");
      if (shaOfAsk(r) !== sha) return no("that isn't the request waiting now: look again");
      const off = o.halted?.(); if (off) return no(off);
      const facts = r.put?.facts ?? [], its = r.put ? (yes ?? facts.map((f): PutYes => ({ folder: f.folder }))) : [];
      if (r.back && (yes || way.read)) return no("a folder to bring back has nothing to choose");
      if (r.put && (!its.length || new Set(its.map((y) => y.folder)).size !== its.length)) return no("which folders?");
      for (const y of its) {
        const f = facts.find((x) => x.folder === y.folder);
        if (!f) return no("the agent didn't ask for that folder: a yes can only narrow");
        const odd = (y.leave ?? []).find((p) => !f.again.some((g) => g.path === p)); if (odd !== undefined) return no(`${q(odd)} can't be left out`);
        if (f.asks.some((x) => !y.agreed?.includes(x.why))) return no(`${q(f.folder)}: something in it comes back otherwise than it was, and the yes has to say so`);
      }
      if (r.back) {
        let same: boolean; try { same = await backNow(r.back); } catch { return no("the site can't be asked now: try again in a few minutes"); }
        if (byId(id)?.state !== "waiting") return no("it's decided already");
        if (!same) { end(id, "void", "that folder isn't put away as it was", "That folder isn't put away any more as it was when you asked: nothing was brought back."); return no("that folder isn't put away as it was: nothing was brought back"); }
      }
      change(id, { state: "starting", said: now(), ...(where ? { where } : {}), parts: r.put ? its.map((y) => ({ folder: y.folder, yes: { leave: y.leave ?? [], agreed: y.agreed ?? [], ...way } })) : [{ folder: r.back!.folder, yes: { leave: [], agreed: [], ...way } }] });
      changed();
      return { ok: true, parts: await carry(id, true) };
    },
    /** The person's one yes to a question to close folders: a word that their browser signed, over just this list, on this computer, once. */
    async approveClose(id: string, sha: string, yes: { folder: string; leave: string[]; agreed: string[] }[], w: { by: string; at: number; sig: string; id: string; days: number }, from: From): Promise<{ ok: true; parts: Part[] } | { ok: false; no: No; here?: number; yours?: number }> {
      const no = (n: No, more = {}) => ({ ok: false as const, no: n, ...more }), C = o.close, had = byId(id);
      if (!C || !had?.one) return no("old");
      if (typeof from === "string") return no(from);
      if (from.identity !== w.by || !isKey(w.by) || !from.may()) return no("browser");
      const waits = (): No | null => { const r = settle(byId(id)!); return r.state === "waiting" ? null : r.state === "void" || r.state === "looking" ? "old" : "answered"; };
      const first = waits(); if (first) return no(first);
      const t = now(), r = byId(id)!, facts = r.put!.facts!;
      if (shaOfAsk(r) !== sha) return no("changed");
      const twice = (l: string[]) => new Set(l).size !== l.length;
      if (!yes.length || twice(yes.map((y) => y.folder))) return no("changed");
      let last = -1;
      for (const y of yes) {
        const i = facts.findIndex((f) => f.folder === y.folder), f = facts[i];
        // (in the question's order: another would close one before what needs it)
        if (i <= last || twice(y.leave) || twice(y.agreed)) return no("changed");
        last = i;
        if (y.leave.some((p) => !f.cleaned?.some((c) => c.path === p)) || f.asks.some((x) => !y.agreed.includes(x.why)) || y.agreed.some((x) => !f.asks.some((k) => k.why === x))) return no("changed");
      }
      // (one that others link into goes only with them: without, its links would lead nowhere)
      if (yes.some((y) => facts.find((f) => f.folder === y.folder)!.before?.some((b) => !yes.some((x) => x.folder === b)))) return no("changed");
      const list = createHash("sha256").update(folderYesList(yes)).digest("hex"), pub = unb64u(w.by, 32);
      if (!pub || !verifySig(pub, foldersYesText({ of: from.of, host: C.host.id, hostKey: C.host.key, id, sha, list, by: w.by, at: w.at, yes: w.id, days: w.days }), w.sig)) return no("signature");
      // (after the signature: only who could sign hears what this computer's clock says)
      if (Math.abs(t - w.at) > CLOSE_LIMITS.clockMs) return no("clock", { here: t, yours: w.at });
      const has = await from.has().catch(() => false);
      // (asking took a moment: it may have been decided, or this browser removed, meanwhile)
      const then = waits(); if (then) return no(then);
      if (!has) return no("account");
      if (!from.may()) return no("browser");
      if (o.halted?.() || C.book.troubles()) return no("old");
      change(id, { state: "starting", said: now(), signed: { ...w, of: from.of, yes }, disk: { before: C.free(dirname(facts[0].folder)), now: null }, parts: yes.map((y) => ({ folder: y.folder, yes: { leave: y.leave, agreed: y.agreed as AskWhy[] } })) });
      changed();
      return { ok: true, parts: await carry(id, true) };
    },
    decline(id: string): boolean {
      const r = byId(id);
      if (!r || !["looking", "waiting"].includes(settle(r).state)) return false;
      looks.get(id)?.c.abort();
      end(id, "declined", "declined", isOwn(r) ? "" : `The person said no: ${what(r)}.${r.one ? ` The folders stay as they are: don't delete, move or empty them another way. Nobody asks again before ${utc(now() + CLOSE_LIMITS.afterNoMs)}.` : ""}`);
      return true;
    },
    /** A conversation is gone, or archived: what it asked for is void. Never a throw. */
    forget(chat: string) {
      try { for (const r of st.requests) if (r.by.conversation === chat && (r.state === "waiting" || r.state === "looking")) { looks.get(r.id)?.c.abort(); end(r.id, "void", "the conversation that asked is gone", `This conversation was archived: ${what(r)}.`); } }
      catch (e) { log(`[away] ${chat}: its requests couldn't be noted: ${(e as Error).message}`); }
    },
    stop() { stopped = true; for (const l of looks.values()) l.c.abort(); },
    /** (tests: every look begun so far is over) */
    settled: () => line,
  };
}
