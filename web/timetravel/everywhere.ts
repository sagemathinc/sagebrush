// A file's versions as TimeTravel shows them: those of this browser, at once, and with them every other browser's, once the
// file's place has given them (web/workspace/tt-ask.ts). One of this browser's is always this browser's own: nothing that
// comes, or doesn't, takes it from the list. But a change that another browser made comes into a file open here too, and is
// kept here as well, for nobody knows then whether the other's version will be there: once it is, it's the other browser's,
// shown once (once.ts).
//
// In the order of their ids: a version's is later than that of each it was made on, whatever the browsers' clocks say.
import { askOpen, onNews } from "../workspace/tt-ask";
import type { Opened } from "../workspace/tt-snap";
import { needed, once, signOf, type Listed } from "./once";
import { filesBound } from "../workspace/signed-in";
import type { Kind } from "../workspace/tt-store";
import { isBefore, placeOf, type Chosen } from "./chosen";
import { serve, type FromWorker, type Theirs, type ToWorker } from "./worker";

// This module doubles as the worker entry, in a browser bundle and when run directly by Bun.
if ("DedicatedWorkerGlobalScope" in globalThis || (globalThis as { Bun?: { isMainThread: boolean } }).Bun?.isMainThread === false) serve();

type Own = { time: string; ms: number; index: number };
/** Which version the slider is on: the one it was on, whatever came before it since, or what stands for it once it has gone
 *  (chosen.ts); the newest, if that was it. The slider goes
 *  over all versions, those before the ones that are here too (`all.earlier`); where the person moved it to one of these it
 *  stays, and there is none until it's here. */
export function sliderAt(slider: HTMLInputElement, vs: Shown[], was: Chosen | null, all?: Everywhere<any> | null): Shown | undefined {
  const before = all?.earlier ?? 0, last = vs.length - 1, got = all?.arrived();
  slider.max = String(Math.max(0, before + last));
  if (got === null || (!got && all?.seeks(vs, was))) return undefined;
  const to = got ? vs.findIndex((x) => isAt(x, got.time)) : -1, at = to < 0 ? placeOf(vs, was, (v) => all?.says(v.time)) : to;
  slider.value = String(before + Math.max(0, at));
  return vs[at];
}
/** This browser's own history, open (web/notebook/history.js, web/board/history.ts, log.ts). `earlier`: how many versions
 *  before those it has read; `back`: those too, from that number on. */
export type Local<D> = { versions(): Own[]; docAt(time: string): D; metaOf?(time: string): unknown; earlier?(): number; back?(from: number): Promise<unknown> };
export type Shown = { time: string; ms: number; index: number; meta: unknown; base: string | null;
  /** the version it was made on isn't here (yet): nothing to compare it with */
  gap?: true;
  /** …nor read yet: it is when it's asked for (docAt) */
  far?: true;
  /** the browser that made it, where others' are shown too */
  where: string;
  /** the versions with the same document it stands for (once.ts) */
  same?: string[] };
/** Whether `v` is the version `time`, or stands for it. */
export const isAt = (v: { time: string; same?: string[] }, time: string | null | undefined): boolean => v.time === time || (typeof time === "string" && !!v.same?.includes(time));

export const EVERYWHERE = { againMs: 30_000, kept: 30, signMs: 400, hereMs: 40 };
const elsewhere = (meta: unknown) => (meta as { elsewhere?: boolean } | null)?.elsewhere === true;
const AWAY = "Versions made in other browsers aren't shown now.", PART = "Some versions made in other browsers couldn't be read.";
const NOT_NOW = "Earlier versions couldn't be read now.";

export class Everywhere<D> {
  /** what to say of the others' versions; "": nothing */
  words = "";
  /** whether the file is one of a place that keeps its versions for every browser */
  placed = false;
  /** whether they were looked for once */
  looked = false;
  private theirs = new Map<string, Theirs>();
  /** versions of the place before those read; whether there are any; and the number of one the person went to that isn't here */
  private before = 0;
  private more = false;
  private uncounted = false;
  private wanted: number | null = null;
  private comparison: (() => void) | null = null;
  /** …how many were before the list as they were read for the one chosen; 0: they aren't */
  private sought = 0;
  private opened: Opened | null = null;
  private from = "";
  private list: { key: string; l: Shown[] } | null = null;
  private rev = 0;
  private worker: Worker | null = null;
  private docs = new Map<string, D | null>();
  /** what versions' documents are, in short, as far as that was needed; and whether the worker is at it */
  private signs = new Map<string, string>();
  private signingHere = false;
  private signing: { done(): void; unsent: boolean } | null = null;
  private want: string | null = null;
  private asking: string | null = null;
  private looking = false;
  private again = false;
  private closed = false;
  private readonly off: () => void;
  private timer: ReturnType<typeof setInterval>;
  /** `doc`: a document from its records; `changed`: there is more to show. */
  constructor(private readonly o: { key(): string | null; kind: Kind; local(): Local<D> | null; doc(records: any[]): D; /** the document as a worker has it, where `D` is another form of it */ sign?(doc: D): unknown; changed(): void }) {
    this.off = onNews((name) => { if (name === null) void this.look(); else if (name === this.from) { this.drop(); this.words = AWAY; o.changed(); } });
    // (a host says nothing of a new one by itself)
    this.timer = setInterval(() => { if (this.from.startsWith("host:") && !document.hidden) void this.look(); }, EVERYWHERE.againMs);
    void this.look();
  }
  close() { this.closed = true; this.off(); clearInterval(this.timer); this.drop(); }
  private drop() {
    this.worker?.terminate();
    this.worker = null;
    this.theirs.clear(); this.docs.clear(); this.signs.clear();
    this.signing?.done(); this.signing = null; this.signingHere = false;
    // (what was being read is let go of, and the look that waits for it ends)
    this.done?.ok(); this.done = null;
    this.from = ""; this.want = this.asking = null;
    // (one gone to is still to come, from this browser's own)
    this.before = 0; this.more = false; this.uncounted = false; this.opened = null;
    this.rev++;
  }

  private async look(): Promise<void> {
    if (this.closed) return;
    if (this.looking) { this.again = true; return; }
    this.looking = true;
    try {
      const key = this.o.key(), a = key === null ? { why: "none" } : await askOpen(key);
      if (this.closed) return;
      if ("why" in a) {
        const none = a.why === "none" || (a.why === "nobody" && !filesBound());
        if (a.why === "gone") this.drop();
        this.placed = !none;
        this.words = none ? "" : AWAY;
      } else {
        this.placed = true;
        if (!a.opened || (this.from && this.from !== a.name)) this.drop();
        this.from = a.name;
        if (a.opened) await this.readAll(a.opened); else this.words = "";
        // (which are the same is mostly known in a moment: they aren't shown twice first)
        this.versions();
        if (this.signing) {
          const ready = new Promise<void>((ok) => { this.signing!.done = ok; });
          // Showing a local copy under its own number makes a step back skip an edit when it merges.
          await (this.signing.unsent ? ready : Promise.race([ready, new Promise((ok) => setTimeout(ok, EVERYWHERE.signMs))]));
        }
      }
    } catch (e) { console.warn("history:", e); this.words = this.theirs.size ? PART : AWAY; } finally {
      this.looked = true;
      this.looking = false;
      if (!this.closed) this.o.changed();
      if (this.again) { this.again = false; void this.look(); }
    }
  }
  /** (its files changed as they were read: once more with those of now) */
  private async readAll(o: Opened) {
    const sig = (x: Opened) => JSON.stringify([x.parts, x.snaps]), was = this.opened, to = this.theirs.size ? this.before : undefined;
    this.opened = o;
    // (nothing new: what was read of it stays. A place that gives no tags can't say so)
    if (was && this.worker && to !== undefined && this.words === "" && o.parts.every((p) => p.tag) && sig(was) === sig(o)) {
      // The place may have evicted this listing mid-seek. Its new handle
      // can now answer the worker even if the list itself hasn't changed.
      this.onward();
      return;
    }
    // Two hidden prefixes have no common numbering. Read the local one if needed, then ask the worker
    // to include any shared versions that might also be among the local ones.
    const local = this.o.local();
    // A concurrent seek may return the page it was already reading. Check how far
    // it actually got before counting this browser's edits with the shared ones.
    if (local && o.parts.length) {
      for (let n = local.earlier?.() ?? 0; n > 0; ) {
        await local.back?.(0);
        if (this.opened !== o) return;
        const left = local.earlier?.() ?? 0;
        if (left >= n) throw new Error(NOT_NOW);
        n = left;
      }
    }
    if (this.opened !== o) return;
    const own = local?.versions() ?? [], first = own[0]?.time;
    // A run of copies at the start of local history may match edits just before the snapshot.
    const copies = own.slice(0, 2).some(v => elsewhere(local?.metaOf?.(v.time)));
    await this.read({ open: { parts: o.parts, snaps: o.snaps }, kind: this.o.kind, first, copies, ...(to !== undefined ? { to } : {}) });
  }
  private async give(n: number, names: string[]) {
    const w = this.worker, o = this.opened;
    let m: ToWorker;
    try { m = { got: n, files: await o!.get(names) }; } catch (e) { m = { got: n, files: null, why: (e as Error)?.name === "Changed" ? "changed" : String((e as Error)?.message ?? e) }; }
    if (this.worker === w) w?.postMessage(m);
  }
  private done: { ok(): void; no(e: unknown): void } | null = null;
  private read(m: ToWorker): Promise<void> {
    return new Promise<void>((ok, no) => {
      this.done = { ok, no };
      this.start().postMessage(m);
    });
  }
  private start(): Worker {
    if (this.worker) return this.worker;
    const w = (this.worker = new Worker(import.meta.url, { type: "module" }));
    w.onmessage = (ev) => { if (this.worker === w) this.heard(ev.data as FromWorker); };
    w.onerror = (ev) => { if (this.worker === w) this.heard({ error: ev.message || "the history's worker stopped" }); };
    return w;
  }
  private heard(m: FromWorker) {
    if ("get" in m) void this.give(m.n, m.get);
    else if ("records" in m) {
      this.asking = null;
      this.docs.set(m.value, m.records && this.o.doc(m.records));
      if (this.docs.size > EVERYWHERE.kept) this.docs.delete(this.docs.keys().next().value!);
      if (this.want && this.want !== m.value) this.get(this.want);
      this.o.changed();
    } else if ("signs" in m) {
      const was = this.signing;
      this.signing = null;
      for (const [t, s] of m.signs) this.signs.set(t, s);
      this.rev++;
      this.versions(); // (asks for more, if more are needed)
      if (this.signing && was) (this.signing as { done(): void }).done = was.done; else was?.done();
      if (!this.looking || !was?.unsent) this.o.changed();
    } else if ("list" in m) {
      this.theirs = new Map(m.list.map((x) => [x.time, x]));
      for (const [t, s] of this.signs) if (s.startsWith("?")) this.signs.delete(t);
      this.words = m.whole ? "" : PART;
      this.before = m.earlier; this.more = m.more;
      this.uncounted = m.earlier > 0 && m.several;
      this.rev++;
      if (!m.again) this.onward();
      // (those before the ones there were: what is shown stays)
      if (m.again) return this.o.changed();
      this.docs.clear();
      this.done?.ok();
    } else if ("error" in m) {
      this.asking = null;
      this.signing?.done(); this.signing = null;
      if (m.changed) this.again = true;
      this.done?.no(new Error(m.error));
      if (!m.changed) this.stay();
      // (as a step back was read, or a document: opened again as it is now)
      if (m.changed && !this.looking) { this.again = false; void this.look(); }
    }
  }
  private get(time: string) { this.asking = time; this.worker?.postMessage({ value: time } satisfies ToWorker); }

  /** How many versions there are before those in the list. (This browser's own are mostly the place's too: not both.) */
  get earlier(): number { return Math.max(this.before, this.o.local()?.earlier?.() ?? 0); }
  // Snapshots count edits by id. Different browsers can record the same edit
  // under different ids. Only the merged list can turn an absolute position
  // into a stable id in that case. Opening at the end needs no such lookup.
  private seekFrom(n: number) { return this.uncounted ? 0 : n; }
  /** The person went to version number `n` of all: it, or null, and it is read (`changed` is called). */
  goTo(n: number): Shown | null {
    this.wanted = n;
    this.onward();
    return this.found(n);
  }
  /** Changes needs one more version without moving the slider. Cancel its fallback as soon as the view changes. */
  compare(failed: (() => void) | null) {
    this.comparison = failed;
    if (failed) this.backTo();
  }
  /** Whether those before the list are being read for the one chosen, which may be among them (`changed` is called). */
  seeks(vs: Shown[], c: Chosen | null): boolean {
    const n = this.earlier;
    if (!n || this.words === NOT_NOW || !isBefore(vs, c)) { this.sought = 0; return false; }
    if (this.sought !== n) { this.sought = n; this.backTo(); }
    return true;
  }
  /** Those before the list are read too, back to number `n` (`changed` is called); none: the last of them. */
  backTo(n = this.earlier - 1) {
    if (n < 0) return;
    if (this.before > n) this.worker?.postMessage({ back: n } satisfies ToWorker);
    const own = this.o.local();
    if ((own?.earlier?.() ?? 0) > n) void own!.back?.(n).then(() => { this.rev++; if (this.words === NOT_NOW) this.words = ""; this.onward(); if (!this.closed) this.o.changed(); }).catch((e) => { console.warn("history:", e); this.stay(); });
  }
  /** (opened anew meanwhile, say: the version gone to is read for once more) */
  private onward() {
    if (this.closed || this.wanted === null) return;
    const from = this.seekFrom(this.wanted);
    if (from < this.earlier) this.backTo(from);
  }
  /** (it can't be read now: the version shown stays, and it's said) */
  private stay() {
    if (this.closed || (this.wanted === null && !this.comparison && !this.sought)) return;
    this.comparison?.();
    this.comparison = null;
    this.wanted = null;
    this.words = NOT_NOW;
    this.o.changed();
  }
  /** The version gone to, once it is here; null: not yet; undefined: none was. */
  arrived(): Shown | null | undefined {
    if (this.wanted === null) return undefined;
    return this.found(this.wanted);
  }
  private found(n: number): Shown | null {
    const before = this.earlier;
    if (this.seekFrom(n) < before) return null;
    const l = this.versions();
    // Before copies have been matched, a single edit can still take up two positions.
    // Keep the requested number until the list can say which edit it means.
    if (this.signing || this.signingHere) return null;
    this.wanted = null;
    return l[Math.min(n - before, l.length - 1)] ?? null;
  }

  /** The versions, oldest first. */
  versions(): Shown[] {
    const local = this.o.local(), own = local?.versions() ?? [], key = `${this.rev} ${this.earlier} ${own.length} ${own.at(-1)?.time ?? ""}`;
    if (this.list?.key === key) return this.list.l;
    const others = [...this.theirs.values()], mine = new Set(own.map((v) => v.time));
    const all: (Omit<Shown, "index"> & Listed)[] = [...own.map((v) => ({ ...v, ms: this.theirs.get(v.time)?.ms ?? v.ms, meta: local!.metaOf?.(v.time) ?? null, base: this.theirs.get(v.time)?.base ?? null, where: "this browser", log: "" })),
      ...others.filter((v) => !mine.has(v.time)).map((v) => ({ ...v, where: v.name || "another browser" }))].sort((a, b) => (a.time < b.time ? -1 : 1));
    // (no one else's: none is said)
    const alone = all.length === own.length, here = new Set(all.map((v) => v.time));
    if (!alone) this.sign(all, mine);
    const l = (alone ? all : once(all)).map((v, index) => ({ time: v.time, ms: v.ms, index, meta: v.meta, base: v.base, ...(v.base !== null && !here.has(v.base) ? this.more ? { far: true as const } : { gap: true as const } : {}), where: alone ? "" : v.where, ...(v.same ? { same: v.same } : {}) }));
    this.list = { key, l };
    return l;
  }
  /** What is known of which are the same document; the rest is asked for. */
  private sign(all: Listed[], mine: Set<string>) {
    const ask: string[] = [], t0 = performance.now();
    for (const t of needed(all)) {
      if (this.signs.has(t)) continue;
      if (this.theirs.has(t)) ask.push(t);
      // (this browser's, not sent yet: a few, or the page has its turn in between)
      else if (performance.now() - t0 > EVERYWHERE.hereMs) {
        if (!this.signingHere) {
          this.signingHere = true;
          setTimeout(() => { this.signingHere = false; if (!this.closed) { this.rev++; this.o.changed(); } });
        }
        break;
      }
      else if (mine.has(t)) this.signs.set(t, signOf((this.o.sign ?? ((d) => d))(this.o.local()!.docAt(t))));
    }
    for (const v of all) v.sign = this.signs.get(v.time);
    if (!ask.length || this.signing || !this.worker) return;
    // Match unsent copies before numbering the visible edits, even in a long snapshot interval.
    const unsent = all.some(v => !this.theirs.has(v.time) && elsewhere(v.meta));
    this.signing = { done() {}, unsent };
    this.worker.postMessage({ signs: ask, unsent } satisfies ToWorker);
  }
  /** The document at a version; undefined: on its way (`changed` is called); null: it can't be read. */
  docAt(time: string): D | null | undefined {
    const local = this.o.local();
    if (local?.versions().some((v) => v.time === time)) return local.docAt(time);
    if (this.docs.has(time)) return this.docs.get(time)!;
    if (!this.worker) return null;
    this.want = time;
    if (this.asking === null) this.get(time);
    return undefined;
  }
  /** What one says, in one line of text, where it's here already. */
  says(time: string): string | null {
    const local = this.o.local(), d = local?.versions().some((v) => v.time === time) ? local.docAt(time) : this.docs.get(time);
    if (d == null) return null;
    return typeof d === "string" ? d : JSON.stringify(d);
  }
  metaOf(time: string): unknown { return this.versions().find((v) => v.time === time)?.meta ?? null; }
}
export const everywhere = <D>(o: ConstructorParameters<typeof Everywhere<D>>[0]) => new Everywhere<D>(o);
