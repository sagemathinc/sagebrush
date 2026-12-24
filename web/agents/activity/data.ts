// What can start the person's agents on its own, on each of their computers (host/src/verbs/sensor.ts), as the Agents page
// has it: the watches, sensors and schedules of each, the proposals that wait for the person, the wake budget and what's
// held. Small, as the page has it from its start (the sidebar's button and the chat's say what waits for the person); the
// window that shows it (view.ts) is a file of its own, fetched when it's first opened. Nothing of it is kept in this
// browser. A computer says only that something changed (sensor.changed): its lists are then asked for again.
import type { HostRecord } from "../../workspace/hostlink/hosts";
import type { HostLink } from "../page/host-live";
import type { Schedule } from "../../../host/src/sensors/schedule";

/** Something that can wake an agent, as the computer's one list has it. */
export type Item = {
  id: string; source: "watch" | "sensor" | "schedule"; kind: string; conversation: string; what: string; state: string;
  created: number; until: number | null; next: number | null; last: { at: number; what: string } | null; wakes24h: number;
  checked: { at: number; ok: boolean; error?: string } | null;
};
export type Spec =
  | { kind: "script"; title: string; purpose: string; language: string; script: string; schedule: Schedule; timeout_seconds: number }
  | { kind: "prompt"; title: string; prompt: string; schedule: Schedule };
/** What an agent proposed, whole: `sha` is what the person approves. */
export type Proposal = { id: string; conversation: string; replaces: boolean; sha: string; spec: Spec; at: number; invisible: { n: number; marks: { line: number; column: number; code: string }[] } };
export type Held = { conversation: string; n: number; oldest: number; why: string };
export type Budget = { limit: number; used: number; daily: number | null; formula: string };
/** One computer's. */
export type Host = {
  id: string; name: string; on: boolean;
  /** whether that computer can say (an older host program can't); undefined until it was asked */
  has?: boolean;
  failed?: string;
  items: Item[]; proposals: Proposal[]; held: Held[]; paused: boolean; budget: Budget | null;
};
export type Answer<T = any> = { ok: T } | { no: string; /** it may have done it: no answer came */ unsure?: true };
export type ActivityOptions = {
  /** this browser's computers, or null while it isn't known whose they are */
  hosts: () => HostRecord[] | null;
  link: (r: HostRecord) => HostLink;
  open: (r: HostRecord) => Promise<boolean>;
  changed: () => void;
};
const NO_METHOD = -32601;
/** A watch that ended is listed for a day: it can wake no one. */
export const ended = (i: Item) => i.state.startsWith("ended");

export function openActivity(o: ActivityOptions) {
  type Mine = { h: Host; link: HostLink; gen: number; off: () => void; soon?: ReturnType<typeof setTimeout>; retry?: ReturnType<typeof setTimeout>; tries: number; asking?: Promise<void>; again: boolean };
  const all = new Map<string, Mine>();
  async function call<T = any>(host: string, method: string, params: unknown = {}): Promise<Answer<T>> {
    const r = o.hosts()?.find((x) => x.id === host), l = r && o.link(r);
    if (!r || !l) return { no: "That computer isn't paired with this browser any more." };
    if (!l.client && !(await o.open(r))) return { no: `${r.name} isn't connected${l.down ? ` (${l.down})` : ""}.` };
    if (!l.client) return { no: `${r.name} isn't connected.` };
    const a = await l.client.call(method, params);
    if (a.error) return { no: a.error.code === NO_METHOD ? `${r.name} runs an older host program, which can't do this. Update it there.` : a.error.message };
    if (a.closed || a.timeout) return { no: `No answer from ${r.name}: it may have done it, or not.`, unsure: true };
    return { ok: a.result as T };
  }
  /** A computer's lists, asked for again; a change said while they're on their way asks once more. */
  function load(id: string): Promise<void> {
    const m = all.get(id);
    if (!m) return Promise.resolve();
    if (m.asking) { m.again = true; return m.asking; }
    clearTimeout(m.soon); clearTimeout(m.retry); m.soon = undefined;
    return (m.asking = (async () => {
      const r = o.hosts()?.find((x) => x.id === id), c = r && o.link(r).client;
      if (!c) return;
      const [list, wait] = await Promise.all([c.call("sensor.list", {}), c.call("sensor.pending", {})]);
      if (all.get(id) !== m) return;
      if (list.error?.code === NO_METHOD) { Object.assign(m.h, { has: false, failed: undefined, items: [], proposals: [], held: [], paused: false, budget: null }); return; }
      const why = [list, wait].map((x) => x.error?.message ?? (x.closed || x.timeout ? "no answer" : "")).find(Boolean);
      // (still connected, and it didn't answer: asked again, less and less often; what it last said stays)
      if (why) { m.h.failed = why; m.retry = setTimeout(() => void load(id), Math.min(60_000, 2500 * 2 ** ++m.tries)); return; }
      const l = list.result as { items: Item[]; paused: boolean; held: Held[]; budget: Budget };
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
      const m: Mine = { h: { id: r.id, name: r.name, on: !!link.client, items: [], proposals: [], held: [], paused: false, budget: null }, gen: -1, tries: 0, again: false, link, off: () => {} };
      const state = () => { m.h.on = !!link.client; if (!m.h.on) { m.h.failed = link.down; clearTimeout(m.retry); } else if (link.gen !== m.gen) { m.gen = link.gen; m.h.failed = undefined; m.tries = 0; void load(r.id); } o.changed(); };
      // (several changes at once are asked for together, a moment later)
      const notify = (method: string) => { if (method === "sensor.changed") m.soon ??= setTimeout(() => { m.soon = undefined; void load(r.id); }, 250); };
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
export type Activity = ReturnType<typeof openActivity>;
/** What can wake one conversation, on its computer: the proposals, and what's live. */
export const inChat = (h: Host | undefined, conversation: string) => ({
  proposals: h?.proposals.filter((p) => p.conversation === conversation) ?? [],
  items: h?.items.filter((i) => i.conversation === conversation && !ended(i)) ?? [],
});
