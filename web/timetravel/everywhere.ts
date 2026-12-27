// A file's versions as TimeTravel shows them: those of this browser, at once, and with them every other browser's, once the
// file's place has given them (web/workspace/tt-ask.ts). One of this browser's is always this browser's own: nothing that
// comes, or doesn't, takes it from the list. But a change that another browser made comes into a file open here too, and is
// kept here as well, for nobody knows then whether the other's version will be there: once it is, it's the other browser's,
// shown once (once.ts).
//
// In the order of their ids: a version's is later than that of each it was made on, whatever the browsers' clocks say.
import { ask, onNews } from "../workspace/tt-ask";
import { needed, once, signOf, type Listed } from "./once";
import { filesBound } from "../workspace/signed-in";
import type { Kind } from "../workspace/tt-store";
import type { FromWorker, Theirs, ToWorker } from "./worker";

type Own = { time: string; ms: number; index: number };
/** Which version the slider is on: the one it was on, whatever came before it since; the newest, if that was it. */
export function sliderAt(slider: HTMLInputElement, vs: Shown[], was: { time: string; end: boolean } | null): Shown | undefined {
  const last = vs.length - 1, i = !was || was.end ? last : vs.findIndex((x) => isAt(x, was.time));
  slider.max = String(Math.max(0, last));
  slider.value = String(i < 0 ? last : i);
  return vs[+slider.value];
}
/** This browser's own history, open (web/notebook/history.js, web/board/history.ts, log.ts). */
export type Local<D> = { versions(): Own[]; docAt(time: string): D; metaOf?(time: string): unknown };
export type Shown = { time: string; ms: number; index: number; meta: unknown; base: string | null;
  /** the browser that made it, where others' are shown too */
  where: string;
  /** the versions with the same document it stands for (once.ts) */
  same?: string[] };
/** Whether `v` is the version `time`, or stands for it. */
export const isAt = (v: { time: string; same?: string[] }, time: string | null | undefined): boolean => v.time === time || (typeof time === "string" && !!v.same?.includes(time));

export const EVERYWHERE = { againMs: 30_000, kept: 30, signMs: 400, hereMs: 40 };
const AWAY = "Versions made in other browsers aren't shown now.", PART = "Some versions made in other browsers couldn't be read.";

export class Everywhere<D> {
  /** what to say of the others' versions; "": nothing */
  words = "";
  /** whether the file is one of a place that keeps its versions for every browser */
  placed = false;
  /** whether they were looked for once */
  looked = false;
  private theirs = new Map<string, Theirs>();
  private from = "";
  private list: { key: string; l: Shown[] } | null = null;
  private rev = 0;
  private worker: Worker | null = null;
  private docs = new Map<string, D | null>();
  /** what versions' documents are, in short, as far as that was needed; and whether the worker is at it */
  private signs = new Map<string, string>();
  private signing: { done(): void } | null = null;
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
    this.signing?.done(); this.signing = null;
    this.from = ""; this.want = this.asking = null;
    this.rev++;
  }

  private async look(): Promise<void> {
    if (this.closed) return;
    if (this.looking) { this.again = true; return; }
    this.looking = true;
    try {
      const key = this.o.key(), a = key === null ? { why: "none" } : await ask(key);
      if (this.closed) return;
      if ("why" in a) {
        const none = a.why === "none" || (a.why === "nobody" && !filesBound());
        if (a.why === "gone") this.drop();
        this.placed = !none;
        this.words = none ? "" : AWAY;
      } else {
        this.placed = true;
        this.from = a.name;
        if (a.files) await this.read({ files: a.files, kind: this.o.kind }); else this.words = "";
        // (which are the same is mostly known in a moment: they aren't shown twice first)
        this.versions();
        if (this.signing) await Promise.race([new Promise<void>((ok) => { this.signing!.done = ok; }), new Promise((ok) => setTimeout(ok, EVERYWHERE.signMs))]);
      }
    } catch (e) { console.warn("history:", e); this.words = this.theirs.size ? PART : AWAY; } finally {
      this.looked = true;
      this.looking = false;
      if (!this.closed) this.o.changed();
      if (this.again) { this.again = false; void this.look(); }
    }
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
    if ("records" in m) {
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
      this.o.changed();
    } else if ("list" in m) {
      this.theirs = new Map(m.list.map((x) => [x.time, x]));
      for (const [t, s] of this.signs) if (s.startsWith("?")) this.signs.delete(t);
      this.words = m.whole ? "" : PART;
      this.docs.clear();
      this.rev++;
      this.done?.ok();
    } else if ("error" in m) { this.asking = null; this.done?.no(new Error(m.error)); }
  }
  private get(time: string) { this.asking = time; this.worker?.postMessage({ value: time } satisfies ToWorker); }

  /** The versions, oldest first. */
  versions(): Shown[] {
    const local = this.o.local(), own = local?.versions() ?? [], key = `${this.rev} ${own.length} ${own.at(-1)?.time ?? ""}`;
    if (this.list?.key === key) return this.list.l;
    const others = [...this.theirs.values()], mine = new Set(own.map((v) => v.time));
    const all: (Omit<Shown, "index"> & Listed)[] = [...own.map((v) => ({ ...v, ms: this.theirs.get(v.time)?.ms ?? v.ms, meta: local!.metaOf?.(v.time) ?? null, base: this.theirs.get(v.time)?.base ?? null, where: "this browser", log: "" })),
      ...others.filter((v) => !mine.has(v.time)).map((v) => ({ ...v, where: v.name || "another browser" }))].sort((a, b) => (a.time < b.time ? -1 : 1));
    // (no one else's: none is said)
    const alone = all.length === own.length;
    if (!alone) this.sign(all, mine);
    const l = (alone ? all : once(all)).map((v, index) => ({ time: v.time, ms: v.ms, index, meta: v.meta, base: v.base, where: alone ? "" : v.where, ...(v.same ? { same: v.same } : {}) }));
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
      else if (performance.now() - t0 > EVERYWHERE.hereMs) { setTimeout(() => { if (!this.closed) { this.rev++; this.o.changed(); } }); break; }
      else if (mine.has(t)) this.signs.set(t, signOf((this.o.sign ?? ((d) => d))(this.o.local()!.docAt(t))));
    }
    for (const v of all) v.sign = this.signs.get(v.time);
    if (!ask.length || this.signing || !this.worker) return;
    this.signing = { done() {} };
    this.worker.postMessage({ signs: ask } satisfies ToWorker);
  }
  /** The document at a version; undefined: on its way (`changed` is called); null: it can't be read. */
  docAt(time: string): D | null | undefined {
    const local = this.o.local();
    if (local?.versions().some((v) => v.time === time)) return local.docAt(time);
    if (this.docs.has(time)) return this.docs.get(time)!;
    this.want = time;
    if (this.asking === null) this.get(time);
    return undefined;
  }
  metaOf(time: string): unknown { return this.versions().find((v) => v.time === time)?.meta ?? null; }
}
export const everywhere = <D>(o: ConstructorParameters<typeof Everywhere<D>>[0]) => new Everywhere<D>(o);
