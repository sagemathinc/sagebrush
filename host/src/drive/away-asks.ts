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
import type { AskWhy, AwayCalls, AwayFolder, AwayLook, AwayRun, AwayWaits, AwayWhy, StopWhy } from "./away.ts";
import { forecast, type Speeds } from "./speed-words.ts";

/** waiting: of one conversation; perHour: asked on the whole host; folders: in one request; ttlMs: how long one is good */
export const AWAY_LIMITS = { waiting: 3, perHour: 20, folders: 20, why: 1000, ttlMs: 24 * 3_600_000, keep: 200, keepMs: 30 * 86_400_000 };
export const AWAY_ID_RE = /^w[0-9a-f]{8}$/;

/** What's said of one folder, from its look (`look`: that look's number, which the yes is for) */
export type PutFacts = Pick<AwayLook, "folder" | "files" | "folders" | "links" | "bytes" | "asks" | "again" | "againMore" | "out"> & { look: string; /** the very folder on this disk (diskOf) */ disk: string };
export type BackFacts = AwayFolder & { to: string; /** another version than the one held */ want?: string; /** the very folder that `to` is in (diskOf) */ disk: string; /** the agent that asks is held to a folder, and `to` is in it: it will be able to read what comes back */ reads?: true };
/** (the folder's size isn't known before it's looked at) */
const TEN_GB = 10 * 2 ** 30;
/** A folder as its disk knows it: another of the same name, put there since, is another. (By its number there and when it was made: the
 *  number of the disk itself may be another after a restart of the computer, and the topmost folder of every disk has the same one. Only
 *  where a disk doesn't say when, by the disk's number) */
export const diskOf = (p: string): string => { const s = lstatSync(p, { bigint: true }); if (!s.isDirectory()) throw new Error("that isn't a folder"); return s.birthtimeNs > 0n ? `${s.ino}:${s.birthtimeNs}` : `${s.dev}:${s.ino}`; };
/** How the person wants it done: with room left for others on the line; everything read back before the folder may go */
export type AwayWay = { gently?: true; read?: true };
/** What became of a folder: `run` once it began. unknown: this host stopped as it was to begin, and all is stopped since, or it was off for over a day */
export type Part = { folder: string; /** the person's yes to it, till it has begun */ yes?: { leave: string[]; agreed: AskWhy[] } & AwayWay; waits?: AwayWaits; /** when what `state` says was so */ at?: number; run?: string; state?: AwayRun["state"] | "unknown"; why?: string; where?: string };
type AskState = "looking" | "waiting" | "starting" | "approved" | "declined" | "void" | "failed";
export type AwayRequest = {
  id: string; at: number; by: { conversation: string; title: string; handle: string | null }; why: string; state: AskState;
  /** as asked: the folders to look at */
  put?: { paths: string[]; facts?: PutFacts[] };
  /** the room each needs in the cloud, and what was free there as it was looked at: shown, and no part of the yes */
  room?: { folder: string; needs: number; free: number | null }[];
  back?: BackFacts;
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

const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);
const STATES: readonly AskState[] = ["looking", "waiting", "starting", "approved", "declined", "void", "failed"];
const isKept = (r: any): r is Kept => isObj(r) && typeof r.id === "string" && AWAY_ID_RE.test(r.id) && Number.isFinite(r.at) && isObj(r.by) && typeof r.by.conversation === "string" && CHAT_ID_RE.test(r.by.conversation)
  && typeof r.why === "string" && STATES.includes(r.state) && typeof r.mac === "string" && isObj(r.put) !== isObj(r.back) && (!r.put || (Array.isArray(r.put.paths) && (r.put.facts === undefined || Array.isArray(r.put.facts)))) && [r.parts, r.owed].every((x) => x === undefined || Array.isArray(x));
export const AWAY_ASKS: StateFormat<State> = {
  name: "folder requests", version: 1, initial: () => ({ requests: [], asked: [] }),
  check: (d: any) => {
    if (!isObj(d) || !Array.isArray(d.requests) || !d.requests.every(isKept)) throw new Error("not a list of requests for folders");
    if (!Array.isArray(d.asked) || !d.asked.every((t: unknown) => Number.isFinite(t))) throw new Error("asked isn't a list of times");
    return d as State;
  },
};
/** One text for one value: its keys sorted, at every depth. */
const canon = (x: unknown): unknown => (Array.isArray(x) ? x.map(canon) : isObj(x) ? Object.fromEntries(Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => [k, canon(x[k])])) : x);
const text = (x: unknown) => JSON.stringify(canon(x));
/** What the person says yes to: who asks, its words, and everything said of each folder. */
export const shaOfAsk = (r: AwayRequest) => createHash("sha256").update(text({ v: 1, id: r.id, at: r.at, by: r.by, why: r.why, put: r.put, back: r.back })).digest("hex");

export const STOP_WORDS: Record<StopWhy, string> = {
  place: "it's a place that has to stay (a home folder, a disk's top, one of Sagebrush's own)", synced: "another program keeps it the same on other devices, so moving it out would delete it there", fixed: "this user can't move it",
  unreadable: "it can't be read", owner: "it's another user's", rights: "it has special rights (setuid, setgid)", special: "it's a socket, a pipe or a device", name: "its name isn't UTF-8", disk: "it's on another disk", tied: "it's a git repository that shares its parts with a folder elsewhere",
  deep: "it lies too deep", many: "there are more files than a copy can have", list: "a folder's list is too long", changing: "it changed while it was looked at", extras: "it has access lists or tags, or it can't be told whether it has",
  link: "there's a link in its path, so it isn't certain which folder is meant", network: "it lies on a network drive, not on a disk of this computer", kind: "it can't be told what kind of disk it lies on", unsaid: "it can't be told whether another program keeps it the same elsewhere",
};
const NAMED = 5;
const WAITS: Record<AwayWaits, string> = { browser: "for a browser of the person's to open the copy", code: "for the person to save a recovery code", keys: "for a change of the person's browsers or recovery code to be finished", copy: "for the second copy to be made" };
const minute = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export type AwayAsksOptions = {
  dir: string; away: AwayCalls; macKey: Uint8Array;
  /** who a conversation is, or null: it isn't here. `within`: the folder it may ask in, where it's held back; open: an open model */
  who(chat: string): { title: string; handle: string | null; within: string | null; open: boolean } | null;
  /** tell a conversation's agent, once for one key: whether that's on disk (watches.ts wakeSaved) */
  tell(chat: string, line: string, key: string): boolean;
  /** all is stopped or paused here: why nothing begins now */
  halted?(): string | null | undefined;
  /** how fast this computer saves and brings back, as measured */
  speeds?(): Speeds;
  known?: () => readonly string[]; changed?: () => void; log?: (s: string) => void; now?: () => number;
};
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
  const say = (r: AwayRequest, key: string, line: string) => [...(r.owed ?? []).filter((x) => x.key !== key), { key, text: line }];
  function tellOwed() {
    if (stopped) return;
    for (const r of st.requests) if (r.owed) {
      const left: NonNullable<AwayRequest["owed"]> = [];
      for (const w of r.owed) try { if (o.who(r.by.conversation) && !o.tell(r.by.conversation, `[folder request ${r.id}] ${w.text}`, `away-${r.id}-${w.key}`)) left.push(w); } catch (e) { left.push(w); log(`[away] ${r.id}: its conversation couldn't be told yet: ${(e as Error).message}`); }
      if (left.length !== r.owed.length) change(r.id, { owed: left.length ? left : undefined });
    }
  }
  function end(id: string, state: AskState, ended: string, line: string, c: Partial<AwayRequest> = {}) {
    const r = byId(id)!;
    change(id, { ...c, state, decided: now(), ended, owed: say(r, "end", line) });
    log(`[away] ${id}: ${state}`);
    tellOwed(); changed();
  }
  const what = (r: AwayRequest) => (r.put ? "nothing was put away" : "nothing was brought back");

  // ---- the look at each folder of a request, one after another; and one request at a time
  const looks = new Map<string, { c: AbortController; at: number; files: number; bytes: number }>();
  let line = Promise.resolve();
  const lookAt = (id: string) => { const c = new AbortController(); looks.set(id, { c, at: 0, files: 0, bytes: 0 }); line = line.then(() => look(id, c.signal)).catch((e) => log(`[away] ${id}: ${(e as Error).message}`)).finally(() => { looks.delete(id); }); };
  async function look(id: string, signal: AbortSignal) {
    const r = byId(id), facts: PutFacts[] = [], room: NonNullable<AwayRequest["room"]> = [], no: string[] = [];
    if (r?.state !== "looking" || signal.aborted) return;
    for (const [i, p] of r.put!.paths.entries()) {
      const at = looks.get(id)!; at.at = i;
      let l: Awaited<ReturnType<AwayCalls["awayLook"]>>, disk: string;
      try { disk = diskOf(p); l = await o.away.awayLook(p, { signal, seen: (files, bytes) => { at.files = files; at.bytes = bytes; } }); if (l.folder !== p || diskOf(p) !== disk) throw new Error("another folder came in its place"); }
      catch (e) { if (signal.aborted) return; no.push(`${q(p)}: ${q((e as Error).message)}`); continue; }
      if (l.stops.length) no.push(`${q(p)}: ${l.stops.map((s) => `${STOP_WORDS[s.why] ?? "it can't be"}: ${s.paths.slice(0, NAMED).map(q).join(", ")}${s.n > NAMED ? ` and ${s.n - NAMED} more` : ""}`).join("; ")}`);
      else room.push({ folder: l.folder, needs: l.needs, free: l.free }), facts.push({ folder: l.folder, disk, look: l.id, files: l.files, folders: l.folders, links: l.links, bytes: l.bytes, asks: l.asks, again: l.again, againMore: l.againMore, out: l.out });
    }
    // (decided, or gone, meanwhile)
    if (signal.aborted || stopped || byId(id)?.state !== "looking") return;
    if (no.length) return end(id, "failed", "can't be put away", `The person wasn't asked, and nothing was changed: ${no.length === 1 ? "a folder" : `${no.length} folders`} can't be put away. ${no.join(". ")}. Ask again without ${no.length === 1 ? "it" : "them"}, or once that's mended.`);
    change(id, { state: "waiting", ready: now(), put: { paths: r.put!.paths, facts }, room });
    changed();
  }

  // ---- one that no longer stands
  const backNow = async (b: BackFacts) => { const f = (await o.away.awayList()).find((x) => x.folder === b.folder); return !!f && text({ ...f, to: b.to, want: b.want, disk: b.disk, reads: b.reads }) === text(b); };
  function settle(r: AwayRequest): AwayRequest {
    if (r.state !== "waiting" && r.state !== "looking") return r;
    const w = o.who(r.by.conversation);
    const why = !w ? "the conversation that asked is gone" : w.open ? "an open model can't ask for this" : now() - (r.ready ?? r.at) > AWAY_LIMITS.ttlMs ? "nobody decided it within a day" : "";
    if (!why) return r;
    looks.get(r.id)?.c.abort();
    end(r.id, "void", why, `${why[0].toUpperCase()}${why.slice(1)}: ${what(r)}.`);
    return byId(r.id)!;
  }

  // ---- what became of a folder (away.ts), told to the agent as it's known
  const ENDED = new Set<string>(["stays", "trashed", "removed", "back", "stopped", "unclear", "unknown"]);
  const became = (kind: AwayRun["kind"], p: Part): string => {
    const f = q(p.folder), at = p.where ? ` at ${q(p.where)}` : "", why = p.why ? `: ${p.why}` : "";
    switch (p.state) {
      case "waits": return `${f} waits ${WAITS[p.waits ?? "browser"] ?? "for the person"}, and goes on by itself then.${p.waits === "copy" ? " It isn't to be deleted from the Trash before that." : ""}`;
      case "saved": return `${f} is in the cloud whole, compared with the disk. It's still here too: only the person moves it to the Trash. ${p.at ? `Compared at ${minute(p.at)}: later changes aren't in it.` : ""}${p.waits === "browser" ? " It has to stay here for now: the keys of the account changed, or a browser was removed, so one of the person's browsers has to show once more that the account opens the copy." : p.why ? ` ${p.why}` : ""} Don't delete it yourself.`;
      case "trashed": return `${f} is put away: it's in the cloud, and this computer's copy is in the Trash${at}.`;
      case "removed": return `${f} is put away: it's in the cloud, and no longer on this disk. bring_folder_back asks for it.`;
      case "back": return `${f} is here again${at}.`;
      case "stays": return kind === "back" ? `${f} wasn't brought back${why}. It's still put away.` : `${f} wasn't put away. It's in its place, all of it${why}.`;
      case "stopped": return kind === "back" ? `Bringing back ${f} was stopped${why}.` : `Putting ${f} away was stopped${why}. Look whether it's in its place before you work in it.`;
      default: return `What became of ${f} isn't known${why}. Look before you work in it, and leave it to the person.`;
    }
  };
  const WHY_WORDS: Partial<Record<AwayWhy, string>> = {
    room: "there isn't enough room for it in the person's storage at Sagebrush", disk: "this disk has too little room for that", differs: "what was saved isn't the same as the folder", unread: "something in it can't be read",
    offline: "Sagebrush's site couldn't be reached", ended: "Sagebrush here was stopped meanwhile, or may not write to that copy any more", site: "the site can't keep folders like this yet",
    unmoved: "the copy is whole and kept, but the folder couldn't be moved out of its place, so nothing of it was removed",
  };
  const whyOf = (r: AwayRun) => [r.why === "names" ? "names in it are one and the same on that disk" : r.why === "taken" ? "the folder it was to go into isn't empty" : r.why === "changed" ? "something in it changed" : r.why === "late" ? "it couldn't begin within a day of the yes, so ask again" : r.why === "stop" ? "the person stopped it" : r.why === "password" ? "what the person's account keeps doesn't open the copy" : r.why === "busy" ? `somebody works in it${r.who?.length ? ` (${r.who.slice(0, NAMED).map(q).join(", ")})` : ""}` : r.words ? q(r.words) : r.why ? WHY_WORDS[r.why] ?? r.why : "", r.names?.length ? `${r.names.slice(0, NAMED).map(q).join(", ")}${(r.namesTotal ?? 0) > NAMED ? ` and ${r.namesTotal! - NAMED} more` : ""}` : ""].filter(Boolean).join(": ");
  const early: AwayRun[] = [], shown = (r: AwayRequest, p: Part): Part => (r.back ? { ...p, folder: r.back.name } : p);
  function heard(run: AwayRun): boolean {
    if (stopped) return false;
    // (the person's own: no agent waits for it)
    if (run.by === null) return true;
    // (begun as this host stopped, before its number was noted: the one of that conversation that isn't known to have begun)
    const r = st.requests.find((x) => x.parts?.some((p) => p.run === run.run)) ?? st.requests.find((x) => x.by.conversation === run.by && !!x.put === (run.kind === "away") && x.parts?.some((p) => !p.run && p.folder === run.folder));
    if (!r) return true;
    // (the yes is still being carried out: taken right after it. Not confirmed, so it's told again if this host stops first)
    if (r.state === "starting") { early.push(run); return false; }
    const i = r.parts!.findIndex((p) => p.run === run.run || (!p.run && p.folder === run.folder)), had = r.parts![i], why = whyOf(run);
    if (had.run === run.run && had.state === run.state && had.waits === run.waits && (run.state !== "saved" || (had.why ?? "") === why)) return true;
    const p: Part = { folder: had.folder, run: run.run, state: run.state, at: run.at, ...(run.waits ? { waits: run.waits } : {}), ...(why ? { why } : {}), ...(run.where ? { where: run.where } : {}) };
    // (one that's stored may have to stay, and may go again, more than once: each has its own key, as the same one is told only once)
    change(r.id, { parts: r.parts!.map((x, k) => (k === i ? p : x)), owed: say(r, `${run.run}-${run.state}${run.waits ? `-${run.waits}` : ""}${had.run === run.run && had.state === "saved" && run.state === "saved" ? `-${run.at}` : ""}`, became(run.kind, shown(r, p))) });
    tellOwed(); changed();
    return true;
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
      let p: Part = { folder: had.folder };
      // (all may have been stopped since the one before)
      const off = o.halted?.(), no = first ? off || moved(r, had.folder) : off;
      if (no) { change(id, { parts: byId(id)!.parts!.map((x, k) => (k === i ? { ...p, state: first ? "stays" : "unknown", why: no } : x)) }); continue; }
      try {
        const x: { run: string; waits?: AwayWaits } = r.back ? await o.away.awayBack({ folder: r.back.folder, to: r.back.to, version: r.back.want ?? r.back.version, by, key: key(i), disk: r.back.disk, ...(had.yes?.gently ? { gently: true } : {}) })
          : await o.away.awayPut({ path: had.folder, id: facts.find((f) => f.folder === had.folder)!.look, leave: had.yes?.leave ?? [], agreed: had.yes?.agreed ?? [], by, key: key(i), disk: facts.find((f) => f.folder === had.folder)!.disk, ...(had.yes?.gently ? { gently: true } : {}), ...(had.yes?.read ? { read: true } : {}) });
        p = { ...p, run: x.run, state: x.waits ? "waits" : "running", ...(x.waits ? { waits: x.waits } : {}) };
      } catch (e) { p = { ...p, state: "stays", why: q((e as Error).message) }; }
      // (this one ends: the next one carries on, with the same key)
      if (stopped) return byId(id)!.parts!;
      change(id, { parts: byId(id)!.parts!.map((x, k) => (k === i ? p : x)) });
    }
    const parts = byId(id)!.parts!, kind = r.put ? "away" as const : "back" as const, less = facts.filter((f) => !parts.some((p) => p.folder === f.folder));
    end(id, "approved", "", [`The person said yes${less.length ? `, but not to ${less.map((f) => q(f.folder)).join(", ")}: nothing changes there` : ""}.`, ...parts.map((p) => (p.state === "running" ? `${q(shown(r, p).folder)}: ${r.put ? "it's being put away" : "it's being brought back"}; you're told once it's done.${r.put ? " Don't write in it." : ""}` : became(kind, shown(r, p))))].join(" "));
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
      if (late || o.halted?.()) change(r.id, { parts: r.parts!.map((p): Part => (p.run || p.state ? p : { folder: p.folder, state: "unknown", why: late ? "Sagebrush was off for more than a day after the yes, so it isn't begun now. If you hear no more of it, ask again" : "Sagebrush stopped as it was to begin" })) });
      void Promise.resolve().then(() => carry(r.id)).catch((e) => log(`[away] ${r.id}: ${(e as Error).message}`));
    }
    tellOwed();
    o.away.onEnd(heard);
  }

  const view = (r: AwayRequest) => { const { owed: _, ...x } = r, l = looks.get(r.id); return { ...x, ...(x.parts ? { parts: x.parts.map((p) => { const w = p.run && p.state !== "stays" && p.state !== "stopped" ? o.away.awayStatus(p.run)?.proved : undefined; return w === undefined ? p : { ...p, proved: w }; }) } : {}), expires: (r.ready ?? r.at) + AWAY_LIMITS.ttlMs, ...(r.state === "looking" && l ? { seen: { folder: r.put!.paths[l.at], files: l.files, bytes: l.bytes } } : {}) }; };
  const plain = (p: unknown): p is string => typeof p === "string" && p.length > 0 && p.length <= 4096 && !p.includes("\0") && isAbsolute(p);
  /** Whether one more may be asked, by this conversation. */
  function may(chat: string, why: unknown): Outcome<{ who: NonNullable<ReturnType<AwayAsksOptions["who"]>>; words: string }> {
    const w = o.who(chat), no = (why: string) => ({ ok: false as const, why });
    if (!w) return no("no such conversation here");
    // (never offered the tool, and refused here too)
    if (w.open) return no("an open model can't ask for this");
    if (why !== undefined && (typeof why !== "string" || why.length > AWAY_LIMITS.why)) return no(`why: at most ${AWAY_LIMITS.why} characters`);
    if (st.requests.map(settle).filter((r) => open(r) && r.by.conversation === chat).length >= AWAY_LIMITS.waiting) return no(`${AWAY_LIMITS.waiting} of this conversation's requests wait already. One request can name several folders`);
    if (st.asked.filter((t) => now() - t < 3_600_000).length >= AWAY_LIMITS.perHour) return no(`this computer's agents asked for ${AWAY_LIMITS.perHour} in the last hour: later`);
    return { ok: true, who: w, words: clean(String(why ?? "")).trim().slice(0, AWAY_LIMITS.why) };
  }
  function put(chat: string, w: { title: string; handle: string | null }, why: string, c: Pick<AwayRequest, "put" | "back" | "state" | "ready">) {
    let id: string; do id = "w" + randomBytes(4).toString("hex"); while (byId(id));
    const r: AwayRequest = { id, at: now(), by: { conversation: chat, title: clean(w.title).replace(/\s+/g, " ").trim().slice(0, 200), handle: w.handle }, why, ...c };
    commit({ requests: [...st.requests, { ...r, mac: macOf(r) }], asked: [...st.asked, now()] });
    log(`[away] ${id}: ${chat} asks`); changed();
    return id;
  }
  const HELD = (f: string) => `you may ask only for folders in ${f}, where you work`;

  return {
    /** An agent asks to have folders put away (its tool). */
    askPut(chat: string, a: { path?: unknown; why?: unknown }): Outcome<{ id: string; text: string }> {
      const m = may(chat, a.why), no = (why: string) => ({ ok: false as const, why });
      if (!m.ok) return m;
      const l = Array.isArray(a.path) ? a.path : [a.path], paths: string[] = [];
      if (!l.length || l.length > AWAY_LIMITS.folders || !l.every(plain)) return no(`path: a folder's full path, or a list of at most ${AWAY_LIMITS.folders}`);
      for (const p of l as string[]) {
        let real: string;
        try { real = realpathSync(p); } catch { return no(`${q(p)}: there's no such folder, or it can't be read`); }
        // (by a link it's another folder that would go than the one that's named)
        try { if (lstatSync(p.replace(/\/+$/, "") || "/").isSymbolicLink()) return no(`${q(p)} is a link: name the folder itself`); if (!lstatSync(real).isDirectory()) return no(`${q(p)} isn't a folder`); } catch { return no(`${q(p)} can't be read`); }
        if (m.who.within !== null && !under(real, m.who.within)) return no(HELD(q(m.who.within)));
        paths.push(real);
      }
      for (const [i, p] of paths.entries()) for (const x of paths.slice(i + 1)) if (under(p, x) || under(x, p)) return no(p === x ? `${q(p)} is named twice` : `one of these is in the other: ${q(p)}, ${q(x)}`);
      const twice = st.requests.find((r) => open(r) && r.put?.paths.some((x) => paths.some((p) => under(p, x) || under(x, p))));
      if (twice) return no(`a request for one of these folders, or for one in it or around it, waits already (${twice.id})`);
      const id = put(chat, m.who, m.words, { put: { paths }, state: "looking" });
      lookAt(id);
      return { ok: true, id, text: `Asked (${id}). Sagebrush looks at ${paths.length === 1 ? "the folder" : "the folders"} first, which can take minutes, and then the person decides, within a day. Nothing is changed until then, so go on without it: you're told what came of it. Don't write in ${paths.length === 1 ? "it" : "them"} meanwhile: a yes counts only for what was there. ${takes(forecast(speeds(), "put", TEN_GB), "10 GB take ")}` };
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
      const hits = all.filter((f) => f.folder === a.folder), named = hits.length ? hits : all.filter((f) => f.name === a.folder);
      // (one that's held back hears of no others)
      const list = within !== null || !all.length ? "" : `. Put away are: ${all.slice(0, 20).map((f) => `${q(f.name)} from ${q(f.computer)} (${f.folder})`).join(", ")}${all.length > 20 ? ` and ${all.length - 20} more` : ""}`;
      if (named.length !== 1) return no(`folder: ${named.length ? "several of that name are put away: give its id" : "none of that name is put away"}${list}`);
      if (file && o.away.awayLies(named[0].folder, real) !== "closed") return no(`to: ${q(to)} is there, and isn't a folder`);
      if (named[0].state !== "final") return no("folder: it isn't put away whole yet");
      // (the answer took a moment)
      const m = may(chat, a.why); if (!m.ok) return m;
      const id = put(chat, m.who, m.words, { back: { ...named[0], to: real, disk, ...(within !== null ? { reads: true as const } : {}), ...(a.version && a.version !== named[0].version ? { want: a.version as string } : {}) }, state: "waiting", ready: now() });
      return { ok: true, id, text: `Asked (${id}): the person decides, within a day. Nothing is brought back until then, so go on without it: you're told what came of it. ${takes(forecast(speeds(), "back", named[0].bytes), "It takes ")}` };
    },

    list(conversation?: string) { return st.requests.map(settle).filter((r) => !conversation || r.by.conversation === conversation).map(view); },
    /** One, with the sha that says yes to exactly it. */
    get(id: string) { const had = byId(id); if (!had) return null; const r = settle(had); return { ...view(r), ...(r.state === "waiting" ? { sha: shaOfAsk(r) } : {}) }; },
    /** The person says yes to what they saw: to all of its folders, or to those they name. */
    async approve(id: string, sha: string, yes?: PutYes[], way: AwayWay = {}): Promise<Outcome<{ parts: Part[] }>> {
      const had = byId(id), no = (why: string) => ({ ok: false as const, why });
      if (!had) return no("no such request");
      const r = settle(had);
      if (r.state !== "waiting") return no(r.state === "looking" ? "the folders are still being looked at" : `it's decided already: ${r.ended || r.state}`);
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
      change(id, { state: "starting", said: now(), parts: r.put ? its.map((y) => ({ folder: y.folder, yes: { leave: y.leave ?? [], agreed: y.agreed ?? [], ...way } })) : [{ folder: r.back!.folder, yes: { leave: [], agreed: [], ...way } }] });
      changed();
      return { ok: true, parts: await carry(id, true) };
    },
    decline(id: string): boolean {
      const r = byId(id);
      if (!r || !["looking", "waiting"].includes(settle(r).state)) return false;
      looks.get(id)?.c.abort();
      end(id, "declined", "declined", `The person said no: ${what(r)}.`);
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
