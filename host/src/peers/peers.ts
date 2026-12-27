// The person's other hosts, reached through the relay with no page open (docs/global.md, Hosts linked through the relay).
//   - Who: the hosts a signed record says work together (global/hostword.ts linkedHosts), this one among them. The page
//     makes that record from the key it pinned as it paired; no host has a say in it. It names no address: a host asks
//     its own relay, with its own token, so no record can send it, or the token, anywhere else.
//   - Each host dials every other one and calls only over the connection it dialed (link/dialhost.ts). What it's asked
//     over the other's is what verbs.ts AND_HOSTS names: records it has. So it takes records, and none are pushed on it.
//   - One that isn't there is tried again now and then; it dials this one as it comes back, and is dialed back at once. That
//     may be a moment before the relay knows it again: one that has just shown itself (it dialed this host, or called it) is
//     tried again soon, not now and then. And as this host is back on the relay itself, or another dials it anew, the
//     connection it had there is tried: one that doesn't answer is let go of, and made anew. What waits for it goes then.
import { createHmac } from "node:crypto";
import { DEFAULTS } from "../defaults.ts";
import { openCarry } from "../global/carry.ts";
import { everTheirs, type HostData, linkedHosts, type Whose } from "../global/hostword.ts";
import { called, type Outside, outsideAgents, placeTaken, whyNot } from "../global/outside.ts";
import { trustedKeys } from "../global/records.ts";
import type { Global } from "../global/store.ts";
import { dialHost, type HostCall, type Reply } from "../link/dialhost.ts";
import { budget, type Budget } from "../link/budget.ts";
import type { HostKeys } from "../link/keys.ts";
import { theirLine } from "../memory/read.ts";
import { b64u, unb64u } from "../relay/wire.ts";

export type PeersOptions = {
  keys: HostKeys;
  relay?: { url: string; token?: string };
  global: Global;
  /** the signing keys of the devices paired with this host, of those that only left, and of all there ever were (sessions.ts) */
  signers: () => string[]; left: () => string[]; ever: () => string[];
  /** whether a key is a device's here: then it's no host's */
  device: (key: string) => boolean;
  /** who this host works with, or is connected to, may have changed */
  changed: () => void;
  /** …and which agents outside are let in, or what as */
  letsChanged?: () => void;
  /** connected to one (again), by its id */
  connected?: (id: string) => void;
  log: (s: string) => void;
  /** (tests) */
  times?: Partial<{ pingMs: number; awayMs: number; retryMs: number; checkMs: number }>;
};
type Other = { key: string; host: HostData; call?: HostCall; budget: Budget; busy?: boolean; /** it called while it was being dialed */ again?: boolean; tries: number; last: number; /** when it last showed itself, and when it's dialed next */ seen: number; next: number; /** whether its connection still answers is being asked */ checked?: boolean; timer?: ReturnType<typeof setTimeout>; ping?: ReturnType<typeof setInterval> };

/** An agent outside that is let in; called: what the person's other agents call it, before the @. */
export type Agent = Outside & { called: string };

export function openPeers(o: PeersOptions) {
  const { global } = o, me = b64u(o.keys.noise.raw), T = { pingMs: DEFAULTS.hostPingMs, awayMs: DEFAULTS.hostAwayMs, retryMs: DEFAULTS.hostRetryMs, checkMs: DEFAULTS.hostCheckMs, ...o.times };
  const outs = new Map<string, Other>();
  // (it takes only: what it has, the others take)
  // (…and nothing more of what a host gave once it isn't one of them)
  const carry = openCarry({ digest: global.digest, get: global.get, gone: global.gone, add: (l, from, ages) => global.addAll(l, from, ages, () => ![...outs.values()].some((x) => x.host.id === from)), onChange: () => () => {} }, undefined, o.log);
  let at = "", own = false, with1 = new Map<string, HostData>(), lets = new Map<string, Agent>(), saidLets = "[]", stopped = false;
  const words = (): Whose => { const roots = o.signers(); return { keys: trustedKeys(roots, global.all()), left: trustedKeys([...roots, ...o.left()], global.all()), ever: everTheirs(o.ever(), global.all()) }; };

  /** The hosts this one works with now, by key. */
  function others(): Map<string, HostData> {
    const roots = o.signers(), left = o.left(), ever = o.ever(), now = `${global.rev()} ${roots.join()} ${left.join()} ${ever.length} ${ever.at(-1)}`;
    if (now === at) return with1;
    const w = words(), l = linkedHosts(global.all(), w), was2 = JSON.stringify([...lets]);
    own = l.delete(me);
    const all = own ? [...l].sort((a, b) => (a[0] < b[0] ? -1 : 1)) : [];
    if (all.length > DEFAULTS.linkedHosts) o.log(`[hosts] this host works with ${DEFAULTS.linkedHosts} of the person's ${all.length} others, not more`);
    at = now;
    // (agents outside: only where this host works with the person's others; whether one's day has passed is asked at each use)
    const agents = own ? [...outsideAgents(global.all(), w, 0).values()] : [], names = called(agents);
    lets = new Map(agents.map((x) => [x.key, { ...x, called: names.get(x.key)! }]));
    const was = [...with1.keys()].join();
    with1 = new Map(all.slice(0, DEFAULTS.linkedHosts));
    // (seen as something else was asked, as where a browser left: the connections follow)
    if (was !== [...with1.keys()].join() || was2 !== JSON.stringify([...lets])) queueMicrotask(look);
    return with1;
  }
  function drop(x: Other, why: string) {
    outs.delete(x.key);
    clearTimeout(x.timer); clearInterval(x.ping);
    x.call?.close(1000, why);
    carry.left(x.host.id);
  }
  /** The records say who works together, or whose word counts has changed. */
  function look() {
    if (stopped) return;
    const now = others();
    for (const x of [...outs.values()]) if (now.get(x.key)?.id !== x.host.id || (x.call && o.device(x.key))) drop(x, "not linked any more");
    for (const [key, host] of now) {
      const x = outs.get(key);
      if (x) x.host = host;
      else { const n: Other = { key, host, budget: budget(DEFAULTS.hostCallBurst * 0.9, DEFAULTS.hostCallsPerMinute * 0.9), tries: 0, last: -Infinity, seen: -Infinity, next: Infinity }; outs.set(key, n); soon(n, 0); }
    }
    o.changed();
    const now1 = JSON.stringify([...lets]);
    if (now1 !== saidLets) { saidLets = now1; o.letsChanged?.(); }
  }
  /** A call to a host, no more of them than it takes (transport.ts): with none left it waits its turn. */
  async function ask(x: Other, method: string, params: unknown, within?: number): Promise<Reply> {
    const wait = x.budget.spend(performance.now());
    if (wait) await new Promise<void>((r) => { setTimeout(r, wait).unref?.(); });
    if (within !== undefined && within <= wait) return { closed: { code: 4408, reason: "too late" } };
    return x.call?.call(method, params, within && within - wait) ?? { closed: { code: 4404, reason: "not connected" } };
  }
  function soon(x: Other, ms: number) {
    clearTimeout(x.timer);
    x.next = performance.now() + ms;
    if (o.relay && !stopped && outs.get(x.key) === x) x.timer = setTimeout(() => void dial(x), ms);
  }
  const wait = (x: Other) => Math.min(T.retryMs, 1000 * 2 ** x.tries);
  /** Its connection may have ended with nobody here told so: it answers now, or it's made anew. */
  async function check(x: Other) {
    const its = x.call;
    if (!its || x.checked) return;
    x.checked = true;
    const t = setTimeout(() => its.close(4408, "no answer"), T.checkMs);
    try { await its.call("ping", {}); } finally { clearTimeout(t); x.checked = false; }
  }
  async function dial(x: Other) {
    if (x.busy || x.call) return;
    if (o.device(x.key)) { o.log(`[hosts] the key of ${x.host.name} is one of this host's browsers' too: not connected`); soon(x, T.awayMs); return; }
    x.busy = true; x.again = false; x.last = performance.now();
    // (told more than a host has to say: let go of, as a caller is (transport.ts))
    let told = 0, since = performance.now();
    const onNote = (method: string, params: any) => {
      if (performance.now() - since > 60_000) { told = 0; since = performance.now(); }
      if (++told > DEFAULTS.hostNotesPerMinute) { x.call?.close(4430, "too much at once"); return; }
      if (method === "global.new" && x.call) carry.news(x.host.id, params?.ids);
    };
    const r = await dialHost({ relay: o.relay!, keys: o.keys, to: { id: x.host.id, key: x.key }, onNote });
    x.busy = false;
    if (stopped || outs.get(x.key) !== x) { if ("call" in r) r.close(1000, "not linked any more"); return; }
    const retry = () => { const ms = wait(x) * (0.5 + Math.random() / 2); x.tries++; return ms; };
    if ("failed" in r) {
      // (not connected to the relay, or it doesn't know this one yet: it dials as either changes)
      //  (unless it has just shown itself: then the relay is about to)
      soon(x, x.again ? 1000 : r.refused || r.failed.code === 4404 && performance.now() - x.seen > T.awayMs ? T.awayMs : retry());
      return;
    }
    x.call = r;
    o.log(`[hosts] connected to ${x.host.name}`);
    const from = performance.now();
    x.ping = setInterval(() => void ask(x, "ping", {}), T.pingMs);
    void r.closed.then((c) => {
      clearInterval(x.ping);
      x.call = undefined;
      if (outs.get(x.key) !== x) return;
      o.log(`[hosts] the connection to ${x.host.name} closed (${c.code}${c.reason ? ` ${theirLine(c.reason)}` : ""})`);
      carry.left(x.host.id);
      if (performance.now() - from > 60_000) x.tries = 0;
      if (c.code === 4430) x.budget.empty();
      soon(x, c.code === 4403 ? T.awayMs : retry());
      o.changed();
    });
    void carry.met({ id: x.host.id, call: (m, p) => ask(x, m, p) });
    o.changed();
    o.connected?.(x.host.id);
  }
  /** What only that host and this one can know (both have it the same, from their channels' keys), for one use. */
  const secrets = new Map<string, Buffer | null>();
  function secret(id: string, use: string): Buffer | null {
    const key = [...others()].find(([, h]) => h.id === id)?.[0];
    if (!key) return null;
    let s = secrets.get(`${key} ${use}`);
    if (s === undefined) {
      const raw = unb64u(key, 32), dh = raw && o.keys.noise.dh(raw);
      secrets.set(`${key} ${use}`, (s = dh ? createHmac("sha256", dh).update(`sagebrush two hosts, v1\0${use}\0${[me, key].sort().join("\0")}`).digest() : null));
    }
    return s;
  }
  global.onChange((came) => { if (came.some((k) => k.rec.kind === "host" || k.rec.kind === "browser" || k.rec.kind === "outside")) look(); });
  return {
    look,
    /** Whether a key is that of a host this one works with now. */
    linked: (key: string) => others().has(key),
    host: (key: string): HostData | undefined => others().get(key),
    secret,
    /** The agents outside that the person lets in, and may use here now; whether a key is one's; and why it isn't. */
    outside: (): Agent[] => (others(), [...lets.values()].map((x) => (x.until !== undefined && x.until <= Date.now() ? { ...x, ended: true as const } : x))),
    let: (key: string): boolean => { others(); const x = lets.get(key); return !!x && !(x.until !== undefined && x.until <= Date.now()); },
    whyNot: (key: string): "over" | "alone" | "off" | "browser" | "unknown" => { others(); const w = words(); return lets.has(key) ? "over" : outsideAgents(global.all(), w, 0).has(key) ? "alone" : whyNot(global.all(), w, key); },
    /** The one that has taken the place of the one with this id, on another computer. */
    instead: (id: string): Agent | undefined => (others(), placeTaken(global.all(), words(), id, lets)),
    /** A call to one of them, by its id; closed: it isn't connected. */
    call: async (id: string, method: string, params: unknown, within?: number): Promise<Reply> => { const x = [...outs.values()].find((y) => y.host.id === id && y.call); return x ? ask(x, method, params, within) : { closed: { code: 4404, reason: "not connected" } }; },
    /** One of them connected to this one: it's there, so it's dialed too. */
    came(key: string) { const x = outs.get(key); if (!x) return; x.seen = performance.now(); x.tries = 0; if (x.call) void check(x); else if (x.busy) x.again = true; else soon(x, Math.max(0, x.last + 1000 - performance.now())); },
    /** One of them asked something of this one: it's there. */
    heard(key: string) {
      const x = outs.get(key), t = performance.now();
      if (!x) return;
      x.seen = t;
      // (not more often than one that can't be reached is tried)
      const at = Math.max(t, x.last + wait(x));
      if (!x.call && !x.busy && at < x.next) soon(x, at - t);
    },
    /** This host is connected to the relay (again). */
    up() { for (const x of outs.values()) { x.tries = 0; if (x.call) void check(x); else if (x.busy) x.again = true; else soon(x, Math.random() * 500); } },
    /** For the person: whether this host works with their others, and which are connected. */
    list: () => { others(); return { on: own, relay: !!o.relay, hosts: [...outs.values()].map((x) => ({ id: x.host.id, name: x.host.name, connected: !!x.call })) }; },
    stop() { stopped = true; for (const x of [...outs.values()]) drop(x, "the host is stopping"); carry.stop(); },
  };
}
export type Peers = ReturnType<typeof openPeers>;
