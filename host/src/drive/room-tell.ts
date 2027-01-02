// The disk of this computer fills up: ONE agent is told, in time, so that it looks (disk_room) and sees to it that there's room.
//   - When: as fast as it filled over the last day it would be full within a day (two, where closing folders waits for the person's yes); or as
//     over the last hours, and still, within twelve hours; or as over the last minutes, within two; or there's little room already (short-room.ts
//     lineOf) and it still fills. The same for how many files a disk can still take: with none left it's as full as with no bytes.
//   - Whom: the coordinator of a project with agents here, that with the most of them first; else the agent whose own folder is the largest;
//     else the one that was at work last. Never an open model, nor an agent that may not ask (away-asks.ts `who`), nor one whose wakes the host keeps
//     back; and one that can't begin now (`late`: its subscription is used up, say) only where there's no other.
//   - What counts is that there's more room, not that somebody looked. If there isn't after a sixth of the time that's left (five minutes at
//     least, half an hour at most), the next hears it, three in all. Who has looked gets that time once more; who has asked for folders to be closed, four times.
//   - The last one told hears it again when six hours are left, and when it's one: a disk that goes on filling is never met with silence.
//   - When the disk is really full (full(), as the reserve is let go): the one that has it in hand, else the next, at once; the next again after
//     five minutes. One that isn't in a turn goes before one that is: an agent in a long command reads nothing until that ends. And each other that's at work hears one line, once: start nothing that writes; and one when there's room again for all of them, not for what the reserve gave.
//   - It's over when there's room again and it was calm for some hours.
//   - It's only a word: nothing is closed or removed by it.
import { join } from "node:path";
import { readState, writeState, type StateFormat } from "../state-file.ts";
import { RESERVE } from "./reserve.ts";
import { type Sample, speed } from "./room.ts";

const MIN = 60_000, HOUR = 60 * MIN;
export const TELL = {
  /** hours left, by the last day: where closing waits for a yes, and where nothing does */ left: 48, own: 24,
  /** …by the last three hours */ soon: 12, soonOver: 3 * HOUR, /** …by the last ten minutes */ now: 2, nowOver: 10 * MIN,
  /** the last one told hears it again when so many are left */ steps: [6, 1],
  /** the wait for more room: this part of the time that's left, within these */ part: 1 / 6, least: 5 * MIN, longest: 30 * MIN, /** …so many times that for one that asked for folders to be closed */ acts: 4, most: 3, /** so long there has to be no need, before it counts as over */ calm: 3 * HOUR, enough: 1.5,
  /** "there's room again" only from here on: this part of the disk, at most so much. With less they'd all fill what the reserve gave (reserve.ts makes one again from the same line on) */ again: RESERVE.back * RESERVE.part, againMost: RESERVE.back * RESERVE.most, /** …and so long without a break, until being full counts as over: then there's a reserve again too */ steady: RESERVE.steadyMs,
  /** little left of the number of files: this part of all */ files: 0.02,
};
export type Who = { chat: string; /** how many agents here are in the projects that it coordinates; none: it coordinates none */ leads?: number; /** what its own folder takes; none: it has none of its own, or nobody looked */ bytes?: number; /** when it was at work last */ last: number; /** it can't begin a turn now, as far as is known: asked only where there's no other */ late?: boolean };
type Told = { since: number; /** the last one was told at */ at: number; chats: string[]; /** what was free then */ free: number; /** who asked for folders to be closed, or looked */ hand?: string; how?: "looked" | "acts"; /** the lowest of `steps` that was said, or none */ step?: number; /** how often one was told */ n: number; /** since when there's no need */ calm?: number; /** when it was really full */ full?: number; /** who was told then to wait, and hears when there's room */ wait?: string[] };
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x), num = (x: unknown) => x === undefined || Number.isFinite(x);
const isTold = (t: unknown) => isObj(t) && Number.isFinite(t.since) && Number.isFinite(t.at) && Array.isArray(t.chats) && t.chats.every((c) => typeof c === "string") && Number.isInteger(t.n) && Number.isFinite(t.free) && (t.how === undefined || t.how === "looked" || t.how === "acts") && num(t.step) && num(t.calm) && num(t.full) && (t.wait === undefined || Array.isArray(t.wait) && t.wait.every((c) => typeof c === "string")) && (t.hand === undefined || typeof t.hand === "string");
const TOLD: StateFormat<{ told: Told | null }> = {
  name: "little room told", version: 1, initial: () => ({ told: null }),
  check(d) { const t = isObj(d) ? d.told : undefined; if (t !== null && !isTold(t)) throw new Error("told: whom, and when"); return d as { told: Told | null }; },
};

export type Little = { /** what runs out */ of: "bytes" | "files"; free: number; perHour: number; left: number; /** free bytes, where it's the files that run out */ bytes?: number };
/** Hours left, and how much less there is each hour; null: there's no need to tell anybody. `samples`: one an hour for a week; `fine`: one each
 *  minute or so for the last hours. first: hours left by the last day at which the first word comes. */
export function little(samples: Sample[], now: number, line: (total: number) => number, o: { fine?: Sample[]; first?: number } = {}): Little | null {
  const files = (l: Sample[]) => l.filter((s) => s.files !== undefined && s.filesFree !== undefined && s.files > 0).map((s) => ({ at: s.at, free: s.filesFree!, total: s.files! }));
  const a = one(samples, o.fine ?? [], now, line, o.first ?? TELL.left), b = one(files(samples), files(o.fine ?? []), now, (n) => n * TELL.files, o.first ?? TELL.left);
  // (what runs out first)
  if (b && (!a || b.left < a.left)) return { of: "files", ...b, bytes: (o.fine?.at(-1) ?? samples.at(-1))!.free };
  return a && { of: "bytes", ...a };
}
function one(hourly: Sample[], minutes: Sample[], now: number, line: (total: number) => number, first: number): Omit<Little, "of"> | null {
  const all = [...hourly, ...minutes].filter((s) => s.at <= now).sort((x, y) => x.at - y.at), s = all.at(-1); if (!s || now - s.at > 2 * HOUR) return null;
  // (by what's used, so a disk that was made larger didn't empty; and one that's calm by now isn't told of what is over)
  const lately = (span: number, most: number) => { const x = all.findLast((x) => x.at <= s.at - span && s.at - x.at <= most); return x ? ((s.total - s.free) - (x.total - x.free)) / ((s.at - x.at) / HOUR) : null; };
  const over = (span: number, most: number) => { const perHour = lately(span, most); return perHour !== null && perHour > 0 ? { free: s.free, perHour, left: s.free / perHour } : null; };
  const quick = over(TELL.nowOver, 2 * TELL.nowOver), soon = over(TELL.soonOver, 2 * TELL.soonOver), day = speed(all, now), slow = day?.left != null ? { free: s.free, perHour: day.perHour, left: day.left } : null;
  if (quick && quick.left < TELL.now) return quick;
  // (a burst of the last hours that's over by now: so slow as it is now, it isn't)
  const still = !soon ? 0 : lately(TELL.nowOver, 2 * TELL.nowOver) ?? soon.perHour;
  if (soon && still > 0 && s.free / Math.min(still, soon.perHour) < TELL.soon) return soon;
  return slow && (slow.left < first || s.free < line(s.total)) ? slow : null;
}
/** Whom to ask first, second, … */
export const inTurn = (l: Who[]): string[] => [...l].sort((a, b) => Number(!!a.late) - Number(!!b.late) || (b.leads ?? 0) - (a.leads ?? 0) || (b.bytes ?? 0) - (a.bytes ?? 0) || b.last - a.last || (a.chat < b.chat ? -1 : 1)).map((x) => x.chat);
const gb = (n: number) => (n >= 9.95e9 ? `${Math.round(n / 1e9)} GB` : n >= 9.95e7 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`), many = (n: number) => Math.max(1, Math.round(n)).toLocaleString("en-US");
const inTime = (left: number) => (left < 0.75 ? `${Math.max(1, Math.round(left * 60))} minute${Math.round(left * 60) > 1 ? "s" : ""}` : left < 1 ? "an hour" : left < 36 ? `${Math.round(left)} hour${Math.round(left) === 1 ? "" : "s"}` : `${Math.round(left / 24)} days`);
const tellHow = (closing: boolean) => `(2) Remove what you made yourself and nobody needs any more, and only what can be made again: environments, clones and build output. Never the person's files, and never results. Look first whether anything in it exists only there: files that git ignores, commits on no branch or not pushed. (3) ${closing ? "A folder that may still be wanted, or that perhaps can't be made again just as it is, and that nobody needs now: don't remove it, folder_close asks the person to have it closed. It stays whole in their storage and can be opened again. (4) If you aren't sure whether something running still uses it" : "If you aren't sure whether something is still wanted, in use, or can be made again"}, leave it, and tell the person its path and size. Remove nothing for this that isn't yours, however full the disk gets.`;
/** closing: folders can be closed here. again: it's said to the one that has it in hand */
export const tellText = (x: Little, o: { closing: boolean; again?: boolean }) =>
  `[disk_room] This computer's disk ${x.of === "files" ? "can take no more files" : "will be full"} in about ${inTime(x.left)} at this rate: ${x.of === "files" ? `room for ${many(x.free)} more, ${many(x.perHour)} less each hour, though ${gb(x.bytes ?? 0)} are free` : `${gb(x.free)} free, ${gb(x.perHour)} less each hour`}. ${o.again ? "You were told of this already, and it still fills up." : "Only you are told, so please see to it."} disk_room shows what takes the room${x.of === "files" ? " (by size; many small files are often in caches, node_modules and build folders)" : ""}. `
  + "(1) If something you started writes much, let it finish or stop it. Don't stop it if that loses work. Run what will write more than a few GB with the job tool, if you have it: then you hear a word like this while it runs, not only when it has ended. " + tellHow(o.closing);

/** What the reserve says. gave: what really came free as it was let go; null: not known, or there was none. held: its room is still held, by a
 *  snapshot most likely. limit: the disk has room (`free`), but the host couldn't write: a limit for this user, or too many files */
export type Full = { free: number; gave: number | null; held?: boolean; limit?: boolean };
const isFull = (x: Full) => (x.limit ? `Sagebrush can't write on this computer's disk any more, though ${gb(x.free)} are free: there may be a limit for this user, or too many files` : `This computer's disk is FULL: ${gb(x.free)} free`);
export const fullText = (x: Full, o: { closing: boolean }) =>
  `[disk_room] ${isFull(x)}${x.held ? ". The reserve was let go, but its room is still held, most likely by a snapshot of this disk" : x.gave ? `. ${gb(x.gave)} came free just now from a reserve, so that commands still work: use it to make room, not to go on working. There's no second one` : ""}. You're the one asked to make room, now. What was being written may be cut short: check it before you use it. (1) Stop what you have running that writes much. ` + tellHow(o.closing);
export const othersText = (x: Full) => `[disk_room] ${isFull(x)}. Another agent sees to it. You hear when there's room again; until then: (1) Start nothing that writes much (builds, installs, downloads, clones), and stop what you have running that does. (2) Don't change files that exist: a save that finds no room can leave the file empty. (3) Remove nothing for this that isn't yours. "No space left on device" isn't your mistake. Check whatever was being written then before you use it.`;
/** …to the one that had it in hand, where it's in a turn and another is asked */
export const handText = (x: Full, o: { closing: boolean }) => `[disk_room] ${isFull(x)}. You were told of this disk before, and another agent was asked now too, as you're in the middle of something. If you're making room, go on with it, now. Start nothing else that writes much, and don't change files that exist: a save that finds no room can leave the file empty. You hear when there's room again. (1) Stop what you have running that writes much. ${tellHow(o.closing)}`;
export const againText = (x: { free: number }) => `[disk_room] There's room on this computer's disk again: ${gb(x.free)} free. Go on. Check what was being written when it was full before you use it.`;

export type RoomTell = ReturnType<typeof openRoomTell>;
export function openRoomTell(o: { dir: string; samples(): Sample[]; line(total: number): number; /** the agents here that may ask */ who(): Who[]; /** false: it couldn't be told */ tell(chat: string, line: string, key: string): boolean; /** nobody is told now (everything is stopped, a question waits) */ off?(): boolean; /** folders can be closed here; yes: only when the person has said yes to each question */ closing?(): "yes" | "own" | null; /** really full, for as long as it is */ full?(): Full | null; /** the agents that are at work now, whoever they are */ working?(): string[]; log?: (s: string) => void; now?: () => number }) {
  const now = o.now ?? Date.now, file = join(o.dir, "room-told.json");
  let st: Told | null; try { st = readState(file, TOLD).told; } catch (e) { o.log?.(`[room] who was told isn't known any more: ${(e as Error).message}`); st = null; }
  const set = (t: Told | null) => { st = t; try { writeState(file, TOLD, { told: t }); return true; } catch (e) { o.log?.(`[room] whom was told couldn't be noted: ${(e as Error).message}`); return false; } };
  /** the last hours, by the minute; only here in memory */
  let fine: Sample[] = [];
  /** room again since then, without a break */
  let steady: number | undefined;
  const wait = (left: number, how?: Told["how"]) => Math.min(TELL.longest, Math.max(TELL.least, left * HOUR * TELL.part)) * (how === "acts" ? TELL.acts : 1);
  /** Full: whoever has it in hand, else the last one told, else the next; and while there's no more room, after five minutes the next. Three, as ever */
  function round(f: Full, t: number) {
    const here = o.who(), text = fullText(f, { closing: !!o.closing?.() }), l = inTurn(here), busy = new Set(o.working?.() ?? []), late = new Set(here.filter((w) => w.late).map((w) => w.chat));
    // (whoever can begin at once, else the first of them all the same)
    const pick = (of: (string | undefined)[]) => { const can = of.filter((c): c is string => c !== undefined && l.includes(c)); return can.find((c) => !busy.has(c) && !late.has(c)) ?? can.find((c) => !late.has(c)) ?? can[0]; };
    const say = (to: Told, chat: string) => { set(to); if (!o.tell(chat, text, `room-${to.since}-${to.n}`)) o.log?.(`[room] ${chat} couldn't be told that the disk is full`); };
    if (st?.full === undefined) {
      const had = st?.hand ?? st?.chats.at(-1);
      const chat = pick([st?.hand, st?.chats.at(-1), ...l]), to: Told = { since: st?.since ?? t, at: t, free: f.free, chats: chat === undefined ? [] : [chat], step: TELL.steps.at(-1)!, n: (st?.n ?? 0) + 1, full: t };
      const others = [...busy].filter((c) => c !== chat); if (others.length) to.wait = others;
      if (chat === undefined) set(to); else say(to, chat);
      for (const c of others) o.tell(c, c === had ? handText(f, { closing: !!o.closing?.() }) : othersText(f), `room-full-${t}`);
      return;
    }
    // (with a limit, what's free on the disk says nothing of what this user may still write)
    if (!f.limit && f.free > st.free) { set({ ...st, at: t, free: f.free }); return; }
    if (st.chats.length >= TELL.most || t - st.at < TELL.least) return;
    const next = pick(l.filter((c) => !st!.chats.includes(c))); if (!next) return;
    say({ ...st, at: t, free: f.free, chats: [...st.chats, next], n: st.n + 1 }, next);
  }
  return {
    /** It's full now: said at once, without waiting for the next look */
    full(f: Full) { if (!o.off?.()) round(f, now()); },
    /** Asked each minute, with what the disk says now. */
    look(sample?: Sample) {
      const t = now(); if (sample) fine = [...fine.filter((s) => s.at > t - 2 * TELL.soonOver && s.at < sample.at), sample];
      const can = o.closing?.() ?? null, f = o.full?.() ?? null, x = f ? null : little(o.samples(), t, o.line, { fine, first: can === "yes" ? TELL.left : TELL.own }), s = fine.at(-1) ?? o.samples().at(-1);
      if (f) { steady = undefined; if (!o.off?.()) round(f, t); return; }
      // (it was full and isn't any more: who waits for that hears it, once)
      const filesToo = !s || s.files === undefined || s.filesFree === undefined || s.files <= 0 || s.filesFree > s.files * TELL.files * TELL.enough;
      const back = !!s && filesToo && s.free >= Math.min(TELL.againMost, s.total * TELL.again); steady = back ? steady ?? t : undefined;
      if (st?.wait && back && !o.off?.()) { const { wait: l, ...r } = st, key = `room-again-${st.full}`; set(r); for (const c of l) o.tell(c, againText(s), key); }
      // (full once more after that: said as if it were the first time)
      if (st?.full !== undefined && !st.wait && steady !== undefined && t - steady >= TELL.steady) { const { full: _, step: _s, ...r } = st; set(r); }
      if (st && !x) {
        const room = s && s.free > o.line(s.total) * TELL.enough && filesToo;
        if (!room) { if (st.calm !== undefined) { const { calm: _, ...r } = st; set(r); } }
        else if (st.calm === undefined) set({ ...st, calm: t });
        else if (t - st.calm >= TELL.calm && !st.wait) set(null);
        return;
      }
      if (!x || o.off?.()) return;
      if (st?.calm !== undefined) { const { calm: _, ...r } = st; set(r); }
      const here = o.who(), l = inTurn(here), begins = (c: string) => !here.find((w) => w.chat === c)?.late, say = (to: Told, chat: string, again: boolean) => {
        // (written first, so a stop in between tells nobody twice. On a disk where nothing can be written any more it's told all the same)
        set(to); if (!o.tell(chat, tellText(x, { closing: can !== null, ...(again ? { again } : {}) }), `room-${to.since}-${to.n}`)) o.log?.(`[room] ${chat} couldn't be told that the disk fills up`);
      };
      const step = TELL.steps.filter((n) => x.left < n).at(-1), at = { at: t, free: x.free };
      if (!st) { if (l.length) say({ since: t, ...at, chats: [l[0]], n: 1, ...(step === undefined ? {} : { step }) }, l[0], false); return; }
      const mine = [st.hand, st.chats.at(-1)].filter((c): c is string => c !== undefined && l.includes(c));
      // (who was told and can't begin now hears it again only where nobody else could)
      const last = mine.find(begins) ?? (mine.length ? l.find(begins) : undefined) ?? mine[0];
      if (step !== undefined && step < (st.step ?? Infinity)) {
        const { full: _, ...had } = st;
        if (last !== undefined) {
          const again = st.chats.includes(last), its = last === st.hand; if (!its) { delete had.hand; delete had.how; }
          say({ ...had, ...at, step, n: st.n + 1, ...(again || its ? {} : { chats: [...st.chats, last] }) }, last, again); return;
        }
        st = { ...had, step };
      }
      // (it works: whoever does it is left alone)
      if (x.free > st.free) { set({ ...st, ...at }); return; }
      if (st.chats.length >= TELL.most || t - st.at < wait(x.left, st.how)) return;
      const next = l.find((c) => !st!.chats.includes(c)); if (!next) return;
      const { hand: _h, how: _w, ...had } = st;
      say({ ...had, ...at, chats: [...had.chats, next], n: had.n + 1 }, next, false);
    },
    /** An agent looked (once for each that's told, this gives it more time), or asked for folders to be closed; also where another was told and it did it by itself */
    begun(chat: string, how: "looked" | "acts" = "acts") {
      if (!st || st.how === "acts" || (st.how === "looked" && how === "looked")) return;
      set({ ...st, at: now(), hand: chat, how });
    },
    told: () => st,
  };
}
