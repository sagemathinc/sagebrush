// A notebook of one of the person's hosts, run on that host: the notebook component's own kernel (WorkerKernel) with
// this in place of its Web Worker. It carries the kernel's messages to the host's kernel.* verbs (host/docs/notebooks.md)
// over the page's one connection to that host (host-live.ts).
//   - A connection that drops loses nothing: what the interpreter said meanwhile is kept by the host and sent when it's
//     back, and what the host hadn't answered is sent again under the same number, which it takes once.
//   - A reloaded page, or this browser opened again within the host's keep time, takes its kernel back with its
//     variables. Which kernel is which notebook's is kept in this browser (KEPT), and one tab has it at a time (a Web
//     Lock). The component numbers its runs from 1 on each load, so they're shifted past the ones the kernel had.
//   - A host that can't (an older one, or one with no sagebrush program) is said, and the notebook still runs in this
//     browser (place-notebook.ts offers it).
import { hostRecords } from "../../workspace/hostlink/hosts";
import type { HostConn } from "../../workspace/hostlink/host-location";
import { HOST_KERNELS } from "../../workspace/hostlink/sign-out";
import type { FileLocation } from "../../workspace/locations";
import { hostConn } from "./host-live";

export type HostPlace = { /** the location's id */ id: string; label: string; conn: HostConn };
/** The host a file's place is, or null: a place that isn't one of this browser's hosts. */
export function hostPlace(loc: FileLocation): HostPlace | null {
  const r = loc.id.startsWith("machine:") ? hostRecords().find((x) => `machine:${x.id}` === loc.id) : undefined;
  return r ? { id: loc.id, label: loc.label, conn: hostConn(r) } : null;
}

// ---- what this browser keeps of each notebook's kernel, by its place and path
type Kept = {
  /** the kernel, the next number for a run on it, and its interpreter's version */
  id?: string; next?: number; version?: string;
  /** the cells it ran, each with its code's hash: a page that takes it back runs none of them again to use its variables */
  ran?: Record<string, string>;
  /** the person chose to run this notebook in this browser */
  here?: true;
};
const MAX_KEPT = 200;
const all = (): Record<string, Kept> => { try { const v = JSON.parse(localStorage.getItem(HOST_KERNELS) ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const keyOf = (place: string, path: string) => `${place}\u0000${path}`;
const kept = (key: string): Kept => { const v = all(); return Object.hasOwn(v, key) && v[key] && typeof v[key] === "object" ? v[key] : {}; };
function keep(key: string, k: Kept) {
  const v = all();
  delete v[key];
  if (k.id || k.here) v[key] = k;
  const keys = Object.keys(v);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_KEPT))) delete v[old];
  try { localStorage.setItem(HOST_KERNELS, JSON.stringify(v)); } catch {}
}
/** Whether the notebook runs in this browser by the person's choice; and that choice. */
export const runsHere = (p: HostPlace, path: string) => kept(keyOf(p.id, path)).here === true;
export function setRunsHere(p: HostPlace, path: string, on: boolean) { const k = keyOf(p.id, path), { here: _, ...rest } = kept(k); keep(k, on ? { ...rest, here: true } : rest); }
/** Whether this browser had a kernel for it, which may still run there. */
export const hadKernel = (p: HostPlace, path: string) => typeof kept(keyOf(p.id, path)).id === "string";
/** A cell's code, for `ran`: enough to tell that it was changed, not the code itself. */
const mark = (code: string) => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < code.length; i++) { const c = code.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return `${code.length}.${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`; };
/** The cells the kernel ran, by id with the code each ran; and which of these cells it ran as they are. */
export function setRan(p: HostPlace, path: string, cells: { id: string; code: string }[]) { const key = keyOf(p.id, path), k = kept(key); if (k.id) keep(key, { ...k, ran: Object.fromEntries(cells.map((c) => [c.id, mark(c.code)])) }); }
export function ranThere(p: HostPlace, path: string, cells: { id: string; code: string }[]): string[] { const r = kept(keyOf(p.id, path)).ran ?? {}; return cells.filter((c) => Object.hasOwn(r, c.id) && r[c.id] === mark(c.code)).map((c) => c.id); }

export type Offer = { version: string; size: number };
/** Install the sagebrush program on the host (the person's yes), told how far it is; throws why it couldn't. The host
 *  goes on by itself: a dropped connection only waits. */
export async function installProgram(p: HostPlace, far: (part: number) => void, going: () => boolean): Promise<void> {
  for (let start = true; going(); await new Promise((r) => setTimeout(r, 700))) {
    if (!p.conn.online() && !(await p.conn.ensure().catch(() => false))) continue;
    const r = await p.conn.call("kernel.install", start ? { start } : {});
    if (r.error) throw new Error(r.error.message);
    const s = r.result as { state?: string; got?: number; size?: number; error?: string } | undefined;
    if (!s) continue; // (no answer: asked again)
    if (s.state === "installed") return;
    if (s.state === "failed") throw new Error(s.error || "it couldn't be installed");
    // (none: the host was restarted meanwhile; begun again)
    start = s.state === "none";
    if (s.size) far(Math.min(1, (s.got ?? 0) / s.size));
  }
}

/** This tab alone has kernel `id`, till the answer is called (or the page goes); null: another tab has it. */
function claim(id: string): Promise<(() => void) | null> {
  if (!navigator.locks) return Promise.resolve(() => {});
  return new Promise((ok) => {
    navigator.locks.request(`sb-host-kernel:${id}`, { ifAvailable: true }, (l) => (l ? new Promise<void>((free) => ok(() => free())) : void ok(null))).catch(() => ok(() => {}));
  });
}

/** One message at a time may be this large (the host's limit); this many wait for their answers at once (a connection
 *  takes 64 calls). */
const SEND_MAX = 4 << 20, WINDOW = 16;
const RETRY_MIN = 3000, RETRY_MAX = 30_000, AGAIN_MS = 500;
/** (what no kernel's message number reaches: attached with it, nothing from before is sent) */
const NOTHING_BEFORE = Number.MAX_SAFE_INTEGER;
const UNKNOWN_METHOD = -32601;

export type HostKernelOptions = {
  place: HostPlace; path: string;
  /** only the kernel this browser had: with none there now, it ends, saying so, and none is started */
  resume?: boolean;
  /** the connection's word ("" when there's nothing to say) */
  status(text: string): void;
  /** something the person should know that ends nothing (output lost, or too large) */
  say(text: string): void;
  /** it ended by itself, or never started */
  ended(): void;
  /** this host can't run notebooks: why, and what to do; `offer`: the program it can install, once the person says yes */
  cannot(text: string, offer?: Offer): void;
};
type Out = { seq: number; m: Record<string, unknown>; flying: boolean };

export class HostKernelWorker {
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string; whole: string }) => void) | null = null;
  /** ended: nothing more goes to it (place-notebook.ts starts another at the next Run) */
  dead = false;
  private id = "";
  private key: string;
  private live = false;
  /** (the interpreter said it's ready) */
  private ready = false;
  private joining = false;
  private base = 0;
  private have = 0;
  private seq = 0;
  private waiting: Record<string, unknown>[] = [];
  private out: Out[] = [];
  private again: ReturnType<typeof setTimeout> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private wait = RETRY_MIN;
  private release: (() => void) | null = null;
  private off: (() => void)[] = [];

  constructor(private readonly o: HostKernelOptions) {
    this.key = keyOf(o.place.id, o.path);
    this.off.push(o.place.conn.onNotify((m, p) => this.told(m, p)), o.place.conn.onState(() => this.changed()));
    // (after the constructor: the kernel sets onmessage and onerror on what it was given)
    queueMicrotask(() => void this.begin());
  }

  // ---- the Worker's side
  postMessage(m: unknown) {
    if (this.dead || !m || typeof m !== "object" || "init" in m) return; // (the host's own limits are its interpreter's)
    this.waiting.push(m as Record<string, unknown>);
    this.pump();
  }
  /** Stop: the runs up to `upTo`. */
  interrupt(upTo: number) { if (!this.dead && this.live) void this.o.place.conn.call("kernel.interrupt", { id: this.id, upTo: upTo + this.base }); }
  /** Whether a Stop would reach it now. */
  get reachable() { return this.live && this.o.place.conn.online(); }
  terminate() {
    if (this.dead) return;
    const { id } = this, { conn } = this.o.place;
    this.finish();
    if (id) void conn.ensure().then((up) => { if (up) void conn.call("kernel.stop", { id }); }, () => {});
  }

  // ---- starting, and joining again
  private async begin() {
    const k = kept(this.key);
    if (k.id) {
      const free = await claim(k.id);
      if (this.dead) { free?.(); return; }
      if (free) { this.release = free; this.id = k.id; this.base = k.next ?? 0; this.have = NOTHING_BEFORE; await this.join(); return; }
      if (this.o.resume) { this.fail("this notebook's kernel is in use in another tab", false); return; }
    }
    await this.fresh();
  }
  private async fresh() {
    this.id = "nb" + crypto.randomUUID().replace(/-/g, "").slice(0, 24);
    this.base = this.have = this.seq = 0;
    this.release?.();
    this.release = await claim(this.id);
    if (this.dead) { this.release?.(); return; }
    await this.start();
  }
  private async start() {
    const { conn, label } = this.o.place;
    if (!conn.online() && !(await conn.ensure().catch(() => false))) { this.later(() => void this.start()); return; }
    if (this.dead) return;
    // (the location's paths are under the host's home folder)
    const h = await conn.call("fs.home", {}), home = (h.result as { home?: unknown } | undefined)?.home;
    const r = typeof home === "string" ? await conn.call("kernel.start", { id: this.id, path: home.replace(/\/+$/, "") + this.o.path }) : h;
    if (this.dead) return;
    const reason = (r.error?.data as { reason?: string } | undefined)?.reason;
    if (r.result !== undefined || reason === "exists") {
      this.save();
      // (exists: it was started by a call whose answer was lost)
      if (reason === "exists") { await this.join(); return; }
      this.joined();
      return;
    }
    if (!r.error) { this.later(() => void this.start()); return; }
    if (r.error.code === UNKNOWN_METHOD) { const t = `${label} runs an older Sagebrush host, which can't run notebooks: update it.`; this.o.cannot(t); this.fail(t); return; }
    if (reason === "no_program") {
      const f = (r.error.data as { offer?: { version?: unknown; size?: unknown } }).offer, offer = f && typeof f.version === "string" && typeof f.size === "number" ? { version: f.version, size: f.size } : undefined;
      const t = offer ? `Notebooks need the sagebrush program on ${label}, and it isn't there yet.` : r.error.message;
      this.o.cannot(t, offer); this.fail(t); return;
    }
    this.fail(r.error.message);
  }
  /** Take the kernel back: the messages after the last one had come first, then the answer. */
  private async join() {
    if (this.joining || this.dead) return;
    this.joining = true;
    this.live = false;
    const { conn, label } = this.o.place, first = this.have === NOTHING_BEFORE;
    try {
      if (!conn.online() && !(await conn.ensure().catch(() => false))) { this.later(() => void this.join()); return; }
      if (this.dead) return;
      const r = await conn.call("kernel.attach", { id: this.id, have: this.have });
      if (this.dead) return;
      const a = r.result as { n: number; seq: number; lost?: boolean } | undefined;
      if (a) {
        if (first) {
          this.have = a.n; this.seq = a.seq; this.ready = true;
          this.onmessage?.({ data: { ready: true, version: kept(this.key).version ?? "" } });
        } else if (a.lost) this.o.say(`Some of what the kernel on ${label} wrote while the connection was down wasn't kept.`);
        for (const x of this.out) x.flying = false;
        this.out = this.out.filter((x) => x.seq > a.seq);
        this.joined();
        return;
      }
      if (!r.error) { this.later(() => void this.join()); return; }
      if ((r.error.data as { reason?: string } | undefined)?.reason !== "not_running") { this.fail(r.error.message); return; }
      // (it ended while this browser was away)
      const why = /: (.+)$/.exec(r.error.message)?.[1], text = `the kernel on ${label} ended while this page was away${why ? ` (${why})` : ""}; its variables are gone`;
      if (!first || this.o.resume) { this.fail(text.replace(/; its variables are gone$/, ""), true, true); return; }
      this.o.say(`${text[0].toUpperCase()}${text.slice(1)}. A new one was started.`);
      this.forget();
      await this.fresh();
    } finally { this.joining = false; }
  }
  private joined() { this.live = true; this.wait = RETRY_MIN; this.o.status(""); this.pump(); }
  private changed() {
    if (this.dead || !this.id) return;
    if (this.o.place.conn.online()) { if (!this.live && !this.retry) return; clearTimeout(this.retry); this.retry = undefined; if (this.kernelKnown()) void this.join(); else void this.start(); }
    else { this.live = false; for (const x of this.out) x.flying = false; this.later(() => void (this.kernelKnown() ? this.join() : this.start())); }
  }
  /** (the host said it started it, or it was one from before) */
  private kernelKnown() { return kept(this.key).id === this.id; }
  private later(f: () => void) {
    if (this.dead || this.retry) return;
    this.o.status(`reconnecting to ${this.o.place.label}…`);
    this.retry = setTimeout(() => { this.retry = undefined; f(); }, this.wait);
    this.wait = Math.min(this.wait * 2, RETRY_MAX);
  }

  // ---- messages out, in order, each till the host has it
  private pump() {
    while (this.live && this.out.length < WINDOW && this.waiting.length) {
      const m = this.waiting.shift()!, x: Record<string, unknown> = { ...m };
      for (const k of ["id", "runnerInput"]) if (typeof x[k] === "number") x[k] = (x[k] as number) + this.base;
      if (new TextEncoder().encode(JSON.stringify(x)).length > SEND_MAX) { this.refuse(m, "it's larger than the 4 MB a cell may be"); continue; }
      if (typeof x.id === "number") this.save(x.id);
      this.out.push({ seq: ++this.seq, m: x, flying: false });
    }
    if (!this.live || this.again) return;
    for (const x of this.out) if (!x.flying) { x.flying = true; void this.send(x); }
  }
  private async send(x: Out) {
    const r = await this.o.place.conn.call("kernel.send", { id: this.id, seq: x.seq, m: x.m });
    if (this.dead || !this.out.includes(x)) return;
    if (r.result !== undefined) { this.out = this.out.filter((y) => y !== x); this.pump(); return; }
    x.flying = false;
    if (!r.error) { if (r.timeout && this.live) this.soon(); return; } // (closed: sent again once it's joined)
    const reason = (r.error.data as { reason?: string } | undefined)?.reason;
    if (reason === "not_running") { this.fail(r.error.message, true, true); return; }
    this.soon();
  }
  private soon() { this.again ??= setTimeout(() => { this.again = undefined; this.pump(); }, AGAIN_MS); }
  /** A message that can't be sent: its run or question ends, saying so. */
  private refuse(m: Record<string, unknown>, why: string) {
    if (typeof m.id !== "number") return;
    this.onmessage?.({ data: { id: m.id, start: true } });
    this.onmessage?.({ data: { id: m.id, stream: "stderr", text: `Not run: ${why}.\n` } });
    this.onmessage?.({ data: { id: m.id, done: true, ms: 0, error: true } });
  }

  // ---- messages in
  private told(method: string, params: unknown) {
    const p = params as { id?: unknown; n?: unknown; m?: unknown; dropped?: unknown; why?: unknown } | null;
    if (this.dead || !p || p.id !== this.id) return;
    if (method === "kernel.exit") { this.fail(`the kernel on ${this.o.place.label} ended: ${String(p.why ?? "").slice(0, 20_000)}`, true, this.ready); return; }
    if (method !== "kernel.msg" || typeof p.n !== "number" || p.n <= this.have) return;
    this.have = p.n;
    if (typeof p.dropped === "number") { this.o.say(`An output of ${Math.ceil(p.dropped / 1e6)} MB was too large to show.`); return; }
    const m = p.m as Record<string, unknown> | null;
    if (!m || typeof m !== "object") return;
    if (m.ready === true) this.ready = true;
    if (m.ready === true && typeof m.version === "string") { const k = kept(this.key); if (k.id === this.id) keep(this.key, { ...k, version: m.version }); }
    if (typeof m.id === "number" && this.base) {
      // (a run from before this page's: its cell has what was saved of it)
      if (m.id <= this.base) return;
      this.onmessage?.({ data: { ...m, id: m.id - this.base } });
      return;
    }
    this.onmessage?.({ data: m });
  }

  // ---- its end, and what's kept of it
  private save(run = 0) { const k = kept(this.key), same = k.id === this.id; keep(this.key, { ...k, id: this.id, next: Math.max(same ? k.next ?? 0 : 0, this.base, run), ...(same ? {} : { version: undefined, ran: undefined }) }); }
  private forget() { const { here } = kept(this.key); keep(this.key, here ? { here } : {}); }
  /** `ran`: it was running, so what's told says its variables are gone; else that nothing ran */
  private fail(message: string, gone = true, ran = false) {
    if (this.dead) return;
    this.finish(gone);
    this.onerror?.({ message, whole: ran ? `${message[0].toUpperCase()}${message.slice(1)}\nIts variables are gone.` : `Not run: ${message}` });
    this.o.ended();
  }
  private finish(gone = true) {
    this.dead = true; this.live = false;
    clearTimeout(this.again); clearTimeout(this.retry);
    for (const f of this.off) f();
    if (gone && kept(this.key).id === this.id) this.forget();
    this.release?.();
    this.o.status("");
  }
}
