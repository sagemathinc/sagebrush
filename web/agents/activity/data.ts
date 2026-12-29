// What can start the person's agents on its own, on each of their computers (host/src/verbs/sensor.ts), as the Agents page
// has it: the watches, sensors and schedules of each, the proposals that wait for the person, the wake budget and what's
// held. Small, as the page has it from its start (the sidebar's button and the chat's say what waits for the person); the
// window that shows it (view.ts) is a file of its own, fetched when it's first opened. Nothing of it is kept in this
// browser. A computer says only that something changed (sensor.changed): its lists are then asked for again.
import type { HostLink } from "../page/host-live";
import { asker, type Computers, NO_METHOD } from "../window/computers";
import type { Schedule } from "../../../host/src/sensors/schedule";

/** Something that can wake an agent, as the computer's one list has it. */
export type Item = {
  id: string; source: "watch" | "sensor" | "schedule"; kind: string; conversation: string; what: string; state: string;
  created: number; until: number | null; next: number | null; last: { at: number; what: string } | null; wakes24h: number;
  checked: { at: number; ok: boolean; error?: string } | null;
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
export type Held = { conversation: string; n: number; oldest: number; why: string };
/** raised: how much of the limit was allowed for 24 hours (an older host doesn't say) */
export type Budget = { limit: number; used: number; daily: number | null; raised?: number; formula: string };
/** One computer's. */
export type Host = {
  id: string; name: string; on: boolean;
  /** whether that computer can say (an older host program can't); undefined until it was asked */
  has?: boolean;
  failed?: string;
  items: Item[]; proposals: Proposal[]; held: Held[]; paused: boolean; budget: Budget | null;
  /** those that run now */
  jobs: Job[];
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
    if (m.asking) { m.again = true; return m.asking; }
    clearTimeout(m.soon); clearTimeout(m.retry); m.soon = undefined;
    return (m.asking = (async () => {
      const r = o.hosts()?.find((x) => x.id === id), c = r && o.link(r).client;
      if (!c) return;
      const [list, wait, jobs] = await Promise.all([c.call("sensor.list", {}), c.call("sensor.pending", {}), c.call("job.list", {})]);
      if (all.get(id) !== m) return;
      if (list.error?.code === NO_METHOD) { Object.assign(m.h, { has: false, failed: undefined, items: [], proposals: [], held: [], paused: false, budget: null, jobs: [] }); return; }
      const why = [list, wait].map((x) => x.error?.message ?? (x.closed || x.timeout ? "no answer" : "")).find(Boolean);
      // (still connected, and it didn't answer: asked again, less and less often; what it last said stays)
      if (why) { m.h.failed = why; m.retry = setTimeout(() => void load(id), Math.min(60_000, 2500 * 2 ** ++m.tries)); return; }
      const l = list.result as { items: Item[]; paused: boolean; held: Held[]; budget: Budget };
      // (a computer too old for them has none; one that didn't say now: as it last said)
      const js = (jobs.result as { jobs?: unknown } | undefined)?.jobs;
      if (Array.isArray(js)) m.h.jobs = (js as Job[]).filter((j) => typeof j?.id === "string" && typeof j.conversation === "string" && typeof j.title === "string" && Number.isFinite(j.started)); else if (jobs.error) m.h.jobs = [];
      m.tries = 0;
      Object.assign(m.h, { has: true, failed: undefined, items: l.items, paused: l.paused, held: l.held, budget: l.budget, proposals: (wait.result as { proposals: Proposal[] }).proposals });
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
      const m: Mine = { h: { id: r.id, name: r.name, on: !!link.client, items: [], proposals: [], held: [], paused: false, budget: null, jobs: [] }, gen: -1, tries: 0, again: false, link, off: () => {} };
      const state = () => { m.h.on = !!link.client; if (!m.h.on) { m.h.failed = link.down; clearTimeout(m.retry); } else if (link.gen !== m.gen) { m.gen = link.gen; m.h.failed = undefined; m.tries = 0; void load(r.id); } o.changed(); };
      // (several changes at once are asked for together, a moment later)
      const notify = (method: string) => { if (method === "sensor.changed" || method === "job.changed") m.soon ??= setTimeout(() => { m.soon = undefined; void load(r.id); }, 250); };
      link.state.add(state); link.notify.add(notify);
      m.off = () => { link.state.delete(state); link.notify.delete(notify); };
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
/** How long a job has run, and the last line it printed; that it's been quiet for hours, said. */
export function jobWords(j: Job, now = Date.now()): string {
  const for_ = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 1 ? "less than a minute" : m < 120 ? `${m} min` : `${Math.round(m / 60)} hours`; };
  const last = typeof j.last === "string" ? j.last : "";
  return `for ${for_(now - j.started)}${j.quiet && Number.isFinite(j.heard) ? `, quiet for ${for_(now - j.heard)}` : ""}${last ? `: ${last.length > 160 ? `${last.slice(0, 159)}…` : last}` : ""}`;
}
/** What can start an idle agent by itself, in one line ("" for nothing): wakes kept for it, then what watches or runs on a
 *  schedule, the next to run first. Nothing can while its computer's wake-ups are paused, and what it can't say now (it
 *  isn't connected) isn't said. */
export function wakesLine(h: Host | undefined, conversation: string, now = Date.now()): string {
  if (!h?.on || h.paused) return "";
  // (one just come, about to be sent, isn't kept)
  const held = h.held.find((x) => x.conversation === conversation && (now - x.oldest > 60_000 || !x.why.startsWith("waiting")));
  const live = inChat(h, conversation).items.filter((i) => !asleep(h, i) && !i.state.startsWith("waiting")).sort((a, b) => (a.next ?? Infinity) - (b.next ?? Infinity));
  const l = [...(held ? [`${held.n === 1 ? "a wake" : `${held.n} wakes`} kept for it (${held.why})`] : []), ...live.map((i) => i.what)];
  return l.length ? `Can start by itself: ${l[0]}${l.length > 1 ? `, and ${l.length - 1} more` : ""}` : "";
}
export type Activity = ReturnType<typeof openActivity>;
/** What can wake one conversation, on its computer: the proposals, and what's live. */
export const inChat = (h: Host | undefined, conversation: string) => ({
  proposals: h?.proposals.filter((p) => p.conversation === conversation) ?? [],
  jobs: h?.jobs.filter((j) => j.conversation === conversation) ?? [],
  items: h?.items.filter((i) => i.conversation === conversation && !ended(i)) ?? [],
});
