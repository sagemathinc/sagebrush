// What can start the person's agents on its own, on each of their computers (host/src/verbs/sensor.ts), as the Agents page
// has it: the watches, sensors and schedules of each, the proposals that wait for the person, the wake budget and what's
// held. Small, as the page has it from its start (the sidebar's button and the chat's say what waits for the person); the
// window that shows it (view.ts) is a file of its own, fetched when it's first opened. Nothing of it is kept in this
// browser. A computer says only that something changed (sensor.changed): its lists are then asked for again.
import type { HostLink } from "../page/host-live";
import { comingWords } from "../page/host-state";
import { asker, type Computers, NO_METHOD } from "../window/computers";
import { HIDDEN } from "../window/window";
import type { Schedule } from "../../../host/src/sensors/schedule";
import type { HeldWakes as Held } from "../../../host/src/watches/held";

/** Something that can wake an agent, as the computer's one list has it. */
export type Item = {
  id: string; source: "watch" | "sensor" | "schedule"; kind: string; conversation: string; what: string; state: string;
  created: number; until: number | null; next: number | null; last: { at: number; what: string } | null; wakes24h: number;
  checked: { at: number; ok: boolean; error?: string } | null;
  /** a script's or a schedule's: the approved version it is now, as the wakes of the last 24 hours name theirs (an older host doesn't say) */
  version?: string;
};
export type Spec =
  | { kind: "script"; title: string; purpose: string; language: string; script: string; schedule: Schedule; timeout_seconds: number; fresh?: Fresh }
  | { kind: "prompt"; title: string; prompt: string; schedule: Schedule; fresh?: Fresh };
/** Each time starts a new session of its agent, with only these instructions, instead of waking it. */
type Fresh = { instructions: string };
/** What an agent proposed, whole: `sha` is what the person approves. slot: the last time on its schedule of the one it
 *  replaces. */
export type Proposal = { id: string; slot?: number; conversation: string; replaces: boolean; sha: string; spec: Spec; at: number; invisible: { n: number; marks: { line: number; column: number; code: string }[] } };
/** A command an agent started that goes on after its turn (host/src/jobs): since when, the last line it printed. */
export type Job = { id: string; conversation: string; title: string; command: string; started: number; last: string; heard: number; quiet: boolean };
/** (an older host says only `why`) */
type Kept = Omit<Held, "reason"> & { reason?: Held["reason"] };
/** raised: how much of the limit was allowed for 24 hours (an older host doesn't say) */
export type Budget = { limit: number; used: number; daily: number | null; paidDaily?: number; raised?: number; formula: string };
/** One computer's. */
export type Host = {
  id: string; name: string; on: boolean; /** …what it does while it isn't: "connecting…"; "": offline */ readonly coming: string;
  /** whether that computer can say (an older host program can't); undefined until it was asked */
  has?: boolean;
  failed?: string;
  items: Item[]; proposals: Proposal[]; held: Kept[]; paused: boolean; budget: Budget | null;
  /** items, held and paused are from before it was asked last, or before it connected again */
  stale?: boolean;
  /** those that run now */
  jobs: Job[];
  /** when each wake of the last 24 hours was, as the computer said it (wakes.ts reads it; an older host doesn't say) */
  wakes?: unknown;
};
/** A watch that ended is listed for a day: it can wake no one. */
export const ended = (i: Item) => i.state.startsWith("ended");
/** Paused itself (with the computer's wake-ups all are, which is said once): it wakes no one until it's resumed. */
export const resting = (h: Host, i: Item) => i.state.startsWith("paused") && (!h.paused || i.state !== "paused");
/** Whether it wakes no one now: paused by itself, or with all of its computer's. */
export const asleep = (h: Host, i: Item) => h.paused || i.state.startsWith("paused");
/** A watched file that isn't there (yet): the watch works, and waits for it. */
export const awaits = (i: Item) => i.source === "watch" && /^the file isn't there/.test(i.checked?.error ?? "");

export function openActivity(o: Computers & { changed: () => void }) {
  type Mine = { h: Host; link: HostLink; gen: number; off: () => void; soon?: ReturnType<typeof setTimeout>; retry?: ReturnType<typeof setTimeout>; tries: number; asking?: Promise<void>; again: boolean };
  const all = new Map<string, Mine>();
  const call = asker(o);
  /** A computer's lists, asked for again; a change said while they're on their way asks once more. */
  function load(id: string): Promise<void> {
    const m = all.get(id);
    if (!m) return Promise.resolve();
    // (…and that's what is waited for: the answer on its way may be from before what the caller asks about)
    if (m.asking) { m.again = true; return m.asking.then(() => all.get(id) === m ? m.asking : undefined); }
    clearTimeout(m.soon); clearTimeout(m.retry); m.soon = undefined;
    return (m.asking = (async () => {
      const r = o.hosts()?.find((x) => x.id === id), c = r && o.link(r).client;
      if (!c) return;
      const [list, wait, jobs] = await Promise.all([c.call("sensor.list", {}), c.call("sensor.pending", {}), c.call("job.list", {})]);
      if (all.get(id) !== m) return;
      if (list.error?.code === NO_METHOD) { Object.assign(m.h, { has: false, failed: undefined, items: [], proposals: [], held: [], paused: false, budget: null, jobs: [], wakes: undefined }); return; }
      const [noList, noWait] = [list, wait].map((x) => x.error?.message ?? (x.closed || x.timeout ? "no answer" : "")), why = noList || noWait;
      const l = list.result as { items: Item[]; paused: boolean; held?: Kept[]; budget: Budget; wakes?: unknown };
      if (noList) m.h.stale = true; else Object.assign(m.h, { stale: false, items: l.items, paused: l.paused, held: l.held ?? [], budget: l.budget, wakes: l.wakes });
      // (still connected, and one of them wasn't answered: asked again, less and less often; what it last said of that stays)
      if (why) { m.h.failed = why; m.retry = setTimeout(() => void load(id), Math.min(60_000, 2500 * 2 ** ++m.tries)); return; }
      // (a computer too old for them has none; one that didn't say now: as it last said, and asked again)
      const js = (jobs.result as { jobs?: unknown } | undefined)?.jobs, old = jobs.error?.code === NO_METHOD, no = old ? "" : jobs.error?.message ?? (jobs.closed || jobs.timeout ? "no answer" : "");
      if (Array.isArray(js)) m.h.jobs = (js as Job[]).filter((j) => typeof j?.id === "string" && typeof j.conversation === "string" && typeof j.title === "string" && Number.isFinite(j.started)); else if (old) m.h.jobs = [];
      if (no) m.retry = setTimeout(() => void load(id), Math.min(60_000, 2500 * 2 ** ++m.tries)); else m.tries = 0;
      Object.assign(m.h, { has: true, failed: no || undefined, proposals: (wait.result as { proposals: Proposal[] }).proposals });
    })().finally(() => {
      m.asking = undefined;
      if (all.get(id) !== m) return;
      o.changed();
      if (m.again) { m.again = false; void load(id); }
    }));
  }
  /** The computers there are now: a new one is asked once it's connected; one gone takes its lists with it. */
  function sync() {
    const l = o.hosts() ?? [];
    for (const [id, m] of all) if (!l.some((r) => r.id === id && o.link(r) === m.link)) { all.delete(id); m.off(); clearTimeout(m.soon); clearTimeout(m.retry); }
    for (const r of l) {
      const was = all.get(r.id), link = o.link(r);
      if (was) { was.h.name = r.name; continue; }
      const m: Mine = { h: { id: r.id, name: r.name, on: !!link.client, get coming() { return comingWords(link); }, items: [], proposals: [], held: [], paused: false, budget: null, jobs: [] }, gen: -1, tries: 0, again: false, link, off: () => {} };
      const state = () => { m.h.on = !!link.client; if (!m.h.on) { m.h.failed = link.down; clearTimeout(m.retry); } else if (link.gen !== m.gen) { m.gen = link.gen; m.h.stale = true; m.h.failed = undefined; m.tries = 0; void load(r.id); } o.changed(); };
      // (several changes at once are asked for together, a moment later)
      const notify = (method: string) => { if (method === "sensor.changed" || method === "job.changed") m.soon ??= setTimeout(() => { m.soon = undefined; void load(r.id); }, 250); };
      // (as it's tried for the first time, and as that ends: `state` isn't told of one that fails)
      let coming = m.h.coming;
      const tried = () => { if (coming !== (coming = m.h.coming)) state(); };
      link.state.add(state); link.notify.add(notify); link.tried.add(tried);
      m.off = () => { link.state.delete(state); link.notify.delete(notify); link.tried.delete(tried); };
      all.set(r.id, m);
      if (link.client) state();
    }
    o.changed();
  }
  const list = () => [...all.values()].map((m) => m.h);
  return {
    sync, call, load, all: list, get: (id: string) => all.get(id)?.h,
    /** every computer asked again; `dial`: those not connected are dialed first */
    refresh: (dial = false) => { for (const r of o.hosts() ?? []) if (o.link(r).client) void load(r.id); else if (dial) void o.open(r); },
    /** how many proposals wait for the person */
    waiting: () => list().reduce((n, h) => n + h.proposals.length, 0),
  };
}
/** When a run comes, in this browser's time, on the clock that schedules are written in; its year, if that isn't this one. */
export const runAt = (at: number) => new Date(at).toLocaleString("en-US", { ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }), ...(new Date(at).toDateString() === new Date().toDateString() ? {} : { weekday: "short", month: "short", day: "numeric" }), hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** What wakes an agent, in words: a time of a wake at one, which its computer says in UTC, in this browser's. */
export const whatOf = (i: Item) => i.what.replace(/^at (\d{4}-\d\d-\d\d) (\d\d:\d\d) UTC\b/, (_, d, t) => `at ${runAt(Date.parse(`${d}T${t}Z`))}`);

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1), QUOTED = '"(?:[^"\\\\]|\\\\.)*"';
const plain = (q: string) => { try { return String(JSON.parse(q)); } catch { return q.slice(1, -1); } };
// (a computer's name in an address has a dash for each space)
const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-");
/** What wakes an agent, as a sentence for the list by the message box, its short name first; `on`: its computer's name. */
export function wakeWords(i: Item, on: string): string {
  const file = new RegExp(`^new lines in (${QUOTED})(?: matching (${QUOTED}))?$`).exec(i.what);
  if (file) {
    const [, at, path] = /^(?:([^/:]+):)?(.*)$/s.exec(plain(file[1]))!, cut = path.replace(/\/+$/, "").lastIndexOf("/"), dir = path.slice(0, Math.max(cut, 1)), where = [cut < 0 ? "" : dir, at && slug(at) !== slug(on) ? `on ${at}` : ""].filter(Boolean).join(" ");
    return `When a line ${file[2] ? `with ${file[2]} ` : ""}is added to ${path.slice(cut + 1)}${where ? ` (in ${where})` : ""}`;
  }
  const run = new RegExp(`^(${QUOTED}), (.+)$`, "s").exec(i.what);
  if (run && i.source !== "watch") return `${cap(run[2])}${i.source === "sensor" ? ", a check" : ""}: ${plain(run[1])}`;
  const time = new RegExp(`^(every (\\d+) min|at .+?)(?:: (${QUOTED}))?$`).exec(whatOf(i));
  if (time && i.kind === "time") { const n = Number(time[2]); return `${n ? (n % 60 ? (n === 1 ? "Every minute" : `Every ${n} minutes`) : n === 60 ? "Every hour" : `Every ${n / 60} hours`) : cap(time[1])}${time[3] ? `: ${plain(time[3])}` : ""}`; }
  if (i.kind === "pr" || i.kind === "repo") return `When something happens on ${i.what}`;
  return cap(whatOf(i));
}
/** how many that are only open are shown of one kind */
const FEW = 5;
/** Which of one kind of open things are behind "more": of many that are only open, all but a few. */
export function foldOf<T extends { on?: boolean }>(l: T[]): T[] { const open = l.filter((t) => t.on === undefined); return open.length > FEW + 1 ? open.slice(FEW) : []; }
/** Whether a job's name says something to a person: one its agent gave it, not the start of its command (which is what a job
 *  without a name is called by its computer). */
export const says = (j: Job) => !bare(j.command).startsWith(bare(j.title.replace(/…$/, "")));
// (its computer's name for it has a space for each character that doesn't show, as in ⚙️: compared without any of those)
const bare = (s: string) => s.replace(HIDDEN, "").replace(/\s+/g, "");
/** How long a job has run, and the last line it printed; that it's been quiet for hours, said. */
export function jobWords(j: Job, now = Date.now()): string {
  const for_ = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 1 ? "less than a minute" : m < 120 ? `${m} min` : `${Math.round(m / 60)} hours`; };
  const last = typeof j.last === "string" ? j.last : "";
  return `for ${for_(now - j.started)}${j.quiet && Number.isFinite(j.heard) ? `, quiet for ${for_(now - j.heard)}` : ""}${last ? `: ${last.length > 160 ? `${last.slice(0, 159)}…` : last}` : ""}`;
}
/** Why wakes aren't sent, as an older host said it: in words alone. */
function oldWhy(why: string): Partial<Held> {
  const chat = /reached its limit of (\d+) wakes/.exec(why), host = /wake budget is used \((\d+) of (\d+)/.exec(why), share = /^this conversation used (\d+) wakes/.exec(why);
  return why.startsWith("waiting") ? { reason: "soon" } : /paused/.test(why) ? { reason: "paused" } : why.startsWith("delivery failed") ? { reason: "failing" }
    : chat ? { reason: "limit", limit: { of: "chat", used: Number(chat[1]), limit: Number(chat[1]) } } : host ? { reason: "limit", limit: { of: "host", used: Number(host[1]), limit: Number(host[2]) } }
    : share ? { reason: "limit", limit: { of: "share", used: Number(share[1]), limit: 0 } } : {};
}
/** What a person is told of wakes that haven't reached their agent. `holds`: something holds them, and `act` is what the
 *  person may do about it; else it's an ordinary wait, which ends by itself and is said as one: never a warning. */
export type Wait = { words: string; holds: boolean; act?: "resume" | "raise" | "raise-chat" };
export const pausedWords = (h: Host) => `Wake-ups are paused on ${h.name}.`;
/** Every place that shows them says it by this. `who`: their agent, in the middle of a sentence; `running`: whether a turn
 *  of its runs, if the page knows. null: nothing to say (one that has just come, about to be sent). */
export function waitOf(h: Host, kept: Kept, who: string, running?: boolean, now = Date.now()): Wait | null {
  // (a name others call it by isn't changed at a sentence's start)
  const first = who.replace(/^the /, "The ");
  const x: Kept = kept.reason ? kept : { ...kept, ...oldWhy(kept.why) }, one = (x.lines ?? x.n) === 1, n = (k: number) => k.toLocaleString("en");
  const what = x.lines ? `${n(x.lines)} new ${one ? "line" : "lines"}` : `${n(x.n)} ${one ? "update" : "updates"}`, came = `${what} came. ${first} sees ${one ? "it" : "them"}`, wait = `${what} ${one ? "waits" : "wait"}`;
  const at = (t: number) => new Date(t).toLocaleString("en-US", { ...(now - t > 43_200_000 ? { month: "short", day: "numeric" } : {}), hour: "numeric", minute: "2-digit" });
  const calm = (when: string): Wait => ({ words: `${came} ${when}.`, holds: false }), l = x.limit;
  switch (x.reason) {
    case "busy": case "soon": if (x.minute && running !== false) return { words: `${what} came. ${first} gets ${one ? "it" : "them"} within a minute.`, holds: false };
      return (running ?? x.reason === "busy") ? calm("when this turn ends") : now - x.oldest > 60_000 ? calm("soon") : null;
    case "restart": return calm(`once ${h.name} has restarted`);
    case "later": return x.turns ? { words: `${what} came. ${first} sees ${x.first ? "the first of them" : one ? "it" : "them"} at ${at(x.until ?? now)}, or sooner in a turn it runs: a file it watches has started ${n(x.turns)} turns within an hour, the most it may.`, holds: false } : calm(`at ${at(x.until ?? now)}: a paid model's reminders come a few minutes apart`);
    case "paused": return { words: `${pausedWords(h)} ${wait} until you resume.`, holds: true, act: "resume" };
    case "refused": return { words: `${wait} until the context of its chat is cleared: the provider refuses every message there.`, holds: true };
    case "failing": return { words: `${wait}: ${one ? "it hasn't" : "they haven't"} reached ${who}, tried since ${at(x.since ?? x.oldest)}${x.error ? ` (${x.error})` : ""}. ${h.name} tries again by itself: look into it only if this lasts.`, holds: true };
    case "limit": return l?.of === "chat" ? { words: `${first} has used its ${n(l.limit)} wake-ups for today. ${wait}.`, holds: true, act: "raise-chat" }
      : l?.of === "share" ? { words: `${first} has used ${n(l.used)} wake-ups today, far more than the other agents on ${h.name}. ${wait}.`, holds: true, act: "raise" }
      : { words: `All ${n(l?.limit ?? 0)} wake-ups for today on ${h.name} are used. ${wait}.`, holds: true, act: "raise" };
  }
  return { words: `${wait}: ${x.why}.`, holds: true };
}
/** What can start one chat's agent by itself: each that's live, the next to run first, those that are paused last; how many
 *  wake it now; and what's to be said of wakes that haven't reached it (null: nothing). */
export function wakesOf(h: Host, conversation: string, who = "the agent", running?: boolean, now = Date.now()) {
  const kept = h.held.find((x) => x.conversation === conversation);
  const items = inChat(h, conversation).items.filter((i) => !i.state.startsWith("waiting")).sort((a, b) => Number(asleep(h, a)) - Number(asleep(h, b)) || (a.next ?? Infinity) - (b.next ?? Infinity));
  const n = items.filter((i) => !asleep(h, i)).length;
  const wait: Wait | null = kept ? waitOf(h, kept, who, running, now) : null;
  return { n, wait: wait ?? (h.paused && items.length ? { words: pausedWords(h), holds: true, act: "resume" as const } : null), rows: items.map((i) => ({ id: i.id, words: wakeWords(i, h.name), title: `${whatOf(i)}${i.next && !asleep(h, i) ? `\nNext: ${runAt(i.next)}` : ""}`, paused: asleep(h, i) })) };
}
export type Activity = ReturnType<typeof openActivity>;
/** What can wake one conversation, on its computer: the proposals, and what's live. */
export const inChat = (h: Host | undefined, conversation: string) => ({
  proposals: h?.proposals.filter((p) => p.conversation === conversation) ?? [],
  jobs: h?.jobs.filter((j) => j.conversation === conversation) ?? [],
  items: h?.items.filter((i) => i.conversation === conversation && !ended(i)) ?? [],
});
