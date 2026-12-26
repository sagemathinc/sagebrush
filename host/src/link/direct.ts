// Direct connections: a paired browser that is connected through the relay may offer this host a WebRTC data channel
// (link.offer, verbs/link.ts), so that what they say goes straight over the network between them. It carries the same
// Noise channel as the other ways in (conn.ts): the host proves its key and the browser its device key again, inside it,
// and that key has to be the one that offered. WebRTC's own encryption is there, and nothing rests on it.
//   - Nothing listens until a paired browser offers, and then only for it: a connection that isn't up in openMs is given
//     up. The offers are few: so many a minute, so many connections, for a device and in all.
//   - An offer's addresses are where this host sends its checks: only where direct-offer.ts mayReach says. With `local` only
//     to a network this host is on, and only from there are the page's checks taken (direct-run.ts).
//   - A device removed: its connections and attempts end at once. An attempt ends with the connection it was made over.
//   - WebRTC runs in a process of its own (direct-run.ts), started at the first offer and ended when nothing's left. What it
//     tells is checked as if it came from outside: it reads what anybody sends, so it's believed in nothing. It's read in
//     frames whose length comes first (direct-pipe.ts), so nothing larger than one message is ever taken in. One that says
//     something it never should is ended, and nothing it says, or causes here, ends the host.
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";
import { DEFAULTS } from "../defaults.ts";
import { noiseServer, type ConnHandlers } from "./conn.ts";
import type { HostKeys } from "./keys.ts";
import { mayReach, mayUse, onNet, readSide, type DirectMode, type Net, type Side } from "./direct-offer.ts";
import { Frames, frame, KIND, Out, type Frame } from "./direct-pipe.ts";

const SCRIPT = fileURLToPath(new URL("./direct-run.ts", import.meta.url));
const packaged = () => Bun.main.startsWith("/$bunfs/") || /^[A-Za-z]:\\~BUN\\/.test(Bun.main);

export type DirectOptions = {
  keys: HostKeys;
  mode: DirectMode;
  handlers: ConnHandlers;
  log: (s: string) => void;
  limits?: Partial<{ [K in keyof typeof DEFAULTS.direct]: number }>;
  /** (tests) the networks this host is on */
  nets?: () => Net[];
  /** (tests) a program in the place of the process that holds them */
  program?: string[];
};
/** What the process said, or null: nothing that it ever says. (Its size, and that it's of a kind that comes from there:
 *  direct-pipe.ts.) */
type Told = { t: "answer"; n: number; side: Side } | { t: "ended"; n: number } | { t: "data"; n: number; b: Uint8Array | string };
function readTold({ kind, n, body }: Frame): Told | null {
  if (kind === KIND.ended) return { t: "ended", n };
  if (kind === KIND.data) return { t: "data", n, b: body };
  // (a text is never the channel's (conn.ts))
  if (kind === KIND.text) return { t: "data", n, b: new TextDecoder().decode(body) };
  try { return { t: "answer", n, side: readSide(JSON.parse(new TextDecoder().decode(body))) }; } catch { return null; }
}
/** Told to the process and not taken by it: twice what it lets a page leave (direct-run.ts). It's stuck. */
const UNTAKEN_MAX = 80 << 20;
/** What it may say in STRAY_MS that nobody waits for: a connection closed from here has some on its way still (as much as a
 *  page may have sent, 40 MB of whole messages, is under 700). More is a process gone wrong. */
const STRAY_MAX = 5000, STRAY_MS = 10_000;
const ODD = "said something it never should, and was ended";
/** Why an offer isn't taken. */
export class DirectError extends Error { constructor(message: string, public reason: "limit" | "failed") { super(message); } }

/** The networks the process is told of, at most (a device has as many as its containers want). */
const NETS_MAX = 60;
const ownNets = (): Net[] => Object.values(networkInterfaces()).flatMap((l) => (l ?? []).filter((x) => !x.internal).map((x) => ({ address: x.address, netmask: x.netmask })));

type Entry = { n: number; key: string; from: string; up: boolean; over: boolean; h: ReturnType<typeof noiseServer>; timer?: ReturnType<typeof setTimeout>; answer?: (s: Side | null) => void; /** it waits for the offer's connection to close no more */ off?: (() => void) | void };

export function startDirect(o: DirectOptions) {
  const limits = { ...DEFAULTS.direct, ...o.limits };
  const all = new Map<number, Entry>();
  let run: { proc: { kill(s?: "SIGKILL"): void; readonly pid: number }; say(b: Uint8Array): void } | null = null, idle: ReturnType<typeof setTimeout> | undefined, seq = 0, stopped = false;
  let strays = { n: 0, at: 0 };
  /** the offers of the last minute, by device */
  let offers: { key: string; at: number }[] = [];

  function start() {
    clearTimeout(idle);
    if (run) return run;
    // (nothing of the host's surroundings goes with it: no token, and no folder of the person's; nor does it start in one
    //  that others may write to, for run from source it would take Bun's settings from there)
    const proc = Bun.spawn(o.program ?? [process.execPath, ...(packaged() ? ["direct-link"] : [SCRIPT])], {
      env: {}, cwd: "/", stdin: "pipe", stdout: "pipe", stderr: "ignore",
      onExit(p, code, signal) { if (run?.proc === p) lost(all.size ? `ended (${signal ?? code})` : ""); },
    });
    strays = { n: 0, at: performance.now() };
    const out = new Out(proc.stdin), me = (run = { proc, say: (b: Uint8Array) => { out.say(b); if (out.waiting > UNTAKEN_MAX && run === me) queueMicrotask(() => { if (run === me) lost("took nothing any more, and was ended"); }); } });
    void (async () => {
      // (one that was let go says nothing here any more)
      const frames = new Frames([KIND.data, KIND.answer, KIND.ended, KIND.text], (f) => { if (run === me) told(f); });
      try {
        for await (const b of proc.stdout) {
          if (run !== me) return;
          try { frames.take(b); } catch { if (run === me) lost(ODD); return; }
        }
      } catch (e) { if (run === me) { wrong(e); lost("failed"); } }
    })();
    return me;
  }
  const wrong = (e: unknown) => o.log(`[direct] ${String((e as Error)?.message ?? e).slice(0, 200)}`);
  /** The process is gone, or is let go (`why`, for the log): its pages go on through the relay. */
  function lost(why: string) {
    const r = run;
    run = null;
    if (why) o.log(`[direct] the process of the direct connections ${why}: their pages go on through the relay`);
    try { r?.proc.kill("SIGKILL"); } catch {}
    for (const e of [...all.values()]) ended(e);
  }
  function told(f: Frame) {
    const m = readTold(f);
    if (!m) { lost(ODD); return; }
    const e = all.get(m.n);
    if (!e || (m.t === "answer" && !e.answer)) {
      const now = performance.now();
      if (now - strays.at > STRAY_MS) strays = { n: 0, at: now };
      if (++strays.n > STRAY_MAX) lost("said too much that nobody waits for, and was ended");
      return;
    }
    if (m.t === "ended") { ended(e); return; }
    if (m.t === "answer") { e.answer!(m.side); return; }
    // (what this causes in the host, its calls, may fail: that's the end of this one connection)
    try { e.h.message(m.b); } catch (x) { wrong(x); close(e, 4400, "it failed"); }
  }
  /** It's gone: whoever waits for it is told. */
  function ended(e: Entry) {
    if (e.over) return;
    e.over = true;
    all.delete(e.n);
    clearTimeout(e.timer);
    e.off?.(); e.off = undefined;
    e.answer?.(null);
    try { e.h.closed(); } catch (x) { wrong(x); }
    clearTimeout(idle);
    if (!all.size) idle = setTimeout(quit, limits.idleMs);
  }
  function quit() { const r = run; run = null; r?.proc.kill(); }
  /** End it from here. What was said last still goes. */
  function close(e: Entry, code: number, reason: string) {
    if (e.over) return;
    run?.say(frame(KIND.close, e.n, JSON.stringify([code, reason.slice(0, 200)])));
    ended(e);
  }

  return {
    mode: o.mode,
    /** An offer of the device `from.key`, made on its connection `from.id`: this host's part. */
    async offer(from: { id: string; key: string; onClose(f: () => void): (() => void) | void }, side: Side): Promise<Side> {
      const now = performance.now();
      offers = offers.filter((x) => now - x.at < 60_000);
      const its = (l: Iterable<{ key: string }>) => [...l].filter((x) => x.key === from.key).length;
      // (a connection makes one attempt at a time: the one before is given up)
      for (const e of [...all.values()]) if (e.from === from.id && !e.up) close(e, 4408, "another offer");
      if (stopped || its(offers) >= limits.offersPerDevice || offers.length >= limits.offers) throw new DirectError("too many offers: try again in a minute", "limit");
      if (its(all.values()) >= limits.connsPerDevice || all.size >= limits.conns) throw new DirectError("too many direct connections", "limit");
      offers.push({ key: from.key, at: now });
      const nets = (o.nets ?? ownNets)(), local = o.mode === "local", candidates = side.candidates.filter((c) => mayUse(c.port) && mayReach(c.ip, nets) && (!local || onNet(c.ip, nets)));
      const r = start(), n = ++seq;
      const e: Entry = {
        n, key: from.key, from: from.id, up: false, over: false,
        h: noiseServer(o.keys, "direct", {
          send: (b) => { if (!e.over) run?.say(frame(KIND.data, n, b)); },
          // (as a socket's: told after, never in the middle of what closes it)
          close: (code, reason) => queueMicrotask(() => close(e, code ?? 1000, reason ?? "")),
        }, { ...o.handlers, open(c) { e.up = true; clearTimeout(e.timer); e.off?.(); e.off = undefined; o.handlers.open(c); } }, o.log, from.key),
      };
      all.set(n, e);
      e.timer = setTimeout(() => close(e, 4408, "it didn't open in time"), limits.openMs);
      e.off = from.onClose(() => { if (!e.up) close(e, 4408, "the offer's connection closed"); });
      const answer = await new Promise<Side | null>((done) => { e.answer = done; if (e.over) { done(null); return; } r.say(frame(KIND.offer, n, JSON.stringify({ side: { ...side, candidates }, stun: !local, ...(local ? { nets: nets.slice(0, NETS_MAX) } : {}) }))); });
      e.answer = undefined;
      if (!answer || e.over) throw new DirectError("no direct connection could be prepared", "failed");
      return answer;
    },
    /** A device was removed: its attempts end now (its connections: transport.ts, with the reason), not only once the relay
     *  has closed the connection they were made over. */
    removed(key: string) { for (const e of [...all.values()]) if (e.key === key && !e.up) close(e, 4403, "this device was removed"); },
    /** open and being tried; and the process, while it runs */
    get size() { return all.size; },
    get pid() { return run?.proc.pid; },
    stop() { stopped = true; for (const e of [...all.values()]) close(e, 4410, "the host is stopping"); clearTimeout(idle); const r = run; run = null; setTimeout(() => r?.proc.kill(), 500).unref(); },
  };
}
export type Direct = ReturnType<typeof startDirect>;
