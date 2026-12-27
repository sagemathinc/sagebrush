// The interpreter of a notebook of the Agents page: Python in the sealed frame (runner-worker.js: no network, none of the
// page's storage), this browser's files given to it and its changes to them asked about and kept, as the notebook page has
// it (index.html makeKernel, the original of what is here; design/runner.md, the confinement design). In
// sagebrush-notebook.js, loaded with the first notebook.
import { WorkerKernel } from "./worker-kernel.js";
import { RunnerWorker } from "./runner-worker.js";
import { RUNNER_BROWSER } from "./runner-browser.js";
import { createPermissions, canonicalScope } from "./permissions.js";
import { covers, EPOCH_MAX, meetTrees, sameTrees, stateOf } from "./confine.js";
import type { PageKernel } from "./types";
import { normPath, parentOf, TRASH, within } from "../workspace/paths.ts";

type Tree = string[];
/** What this needs of the workspace (workspace/api.ts). */
type Files = {
  others: boolean;
  limits: { maxFileBytes: number };
  dataFiles(folders?: string[]): Promise<[string, Uint8Array][]>;
  readDataFiles(entries: any[]): Promise<[string, Uint8Array][]>;
  list(p: string, o?: { recursive?: boolean }): Promise<any[]>;
  stat(p: string): Promise<any>;
  read(p: string): Promise<any>;
  pathOf(kind: "notebook", ref: string): Promise<string | undefined>;
  putFile(p: string, bytes: Uint8Array, o: object): Promise<unknown>;
  remove(p: string, expect: undefined, signal: undefined, o: object): Promise<unknown>;
  watch(f: (c: any) => void): () => void;
};

export type PageKernelOptions = {
  /** the site's address, where the interpreter's files are */
  site: string;
  /** the interpreter's name */
  name?: string;
  /** this browser's files, and the notebook's id there; no id: the Console, where only the person writes code, so it reads
   *  and changes them as they do */
  files?: { ws: Files; ref: string | null } | null;
  /** its name, as the questions say it */
  title(): string;
  /** whether it's in view: only then the person is asked anything about it */
  shown(): boolean;
  say(text: string): void;
  /** files changed that its cells may have read (its own changes too are said to the others only) */
  changed?(paths: string[]): void;
  /** the notebook's component, for its package set (its metadata) */
  comp?(): any;
};

const tests = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(globalThis.location?.hostname ?? "");
const RUNNER = !(tests && new URLSearchParams(location.search).get("runner") === "0") && globalThis.crossOriginIsolated === true && RUNNER_BROWSER;
// (set once the sealed frame didn't start here: what comes after doesn't wait for one again)
let gaveUp = false;
// (without a network it can't be had: once there is one, it's tried again)
if (typeof addEventListener === "function") addEventListener("online", () => { gaveUp = false; });
/** What the notebooks of this page may change and read: the record the notebook page has too. */
let record: ReturnType<typeof createPermissions> | null = null;
const perms = () => (record ??= watched(createPermissions()));
const SCRATCH = /^\/(tmp|\$pyjs)(\/|$)/;
const RESTARTED = "\nThis notebook's permissions changed, so its interpreter was restarted; variables are gone.\n";
const ROTATED = "\nRestarted so the new permission applies (variables are gone).\n";
const RENAME_MAX = 10_000, QUEUE_MAX = 256 * 2 ** 20;
/** A path as an interpreter must name it: a grant's canonical form, and the workspace's own; not "/". */
const canon = (p: unknown): p is string => { try { return typeof p === "string" && p !== "/" && canonicalScope("write", p) === p && normPath(p) === p; } catch { return false; } };
const isBytes = (d: unknown): d is Uint8Array | null => d === null || d instanceof Uint8Array;

// ---- the notebooks open here, and a change of what one may do
type Live = { ref: string; policyChanged(): void };
const live = new Set<Live>();
// (each notebook's count of such changes: an answer given to a question asked before one answers nothing)
const revs = new Map<string, number>();
const revOf = (ref: string) => revs.get(ref) ?? 0;
function permsChanged(ref: string) {
  revs.set(ref, revOf(ref) + 1);
  for (const l of [...live]) if (l.ref === ref) l.policyChanged();
  if (asked?.ref === ref) asked.close();
}
function watched(p: ReturnType<typeof createPermissions>) {
  p.onChange(permsChanged);
  // (a choice made in another tab)
  addEventListener("storage", (e) => { if (e.key === null || e.key === "sagebrush-grants") for (const ref of new Set([...live].map((l) => l.ref))) permsChanged(ref); });
  return p;
}

// ---- the questions: one at a time, in the middle of the page
type Asked = { ref: string; kernel: object; close(): void };
let asked: Asked | null = null, askCount = 0;
/** How long a question is there before a press answers it: one meant for what was under it doesn't. */
const ARM_MS = 500;
/**
 * Ask: a press of one of `buttons` runs its `run`, once; closed in any other way, `none`. Only a real press, begun after
 * the question was there for a moment, counts, and only if `still()` holds (the same interpreter, the permissions as they
 * were).
 */
function question(o: { ref: string; kernel: object; text: string; note?: string; buttons: { label: string; primary?: boolean; run(): void }[]; still(): boolean; none(): void }): boolean {
  if (asked) return false;
  const d = document.createElement("dialog"), p = document.createElement("p"), row = document.createElement("div");
  d.className = "nb-ask nb-files-ask";
  d.tabIndex = -1;
  p.id = `nb-files-ask-${++askCount}`;
  p.textContent = o.text;
  d.setAttribute("aria-labelledby", p.id);
  row.className = "row";
  d.append(p);
  if (o.note) { const n = document.createElement("p"); n.className = "muted"; n.textContent = o.note; d.append(n); }
  d.append(row);
  const armed = performance.now() + ARM_MS;
  let over = false, pressed: HTMLElement | null = null, lifted = false;
  const end = (f: () => void) => {
    if (over) return;
    over = true;
    if (asked === me) asked = null;
    stop.abort();
    d.close();
    d.remove();
    f();
  };
  const stop = new AbortController(), signal = stop.signal;
  const me: Asked = (asked = { ref: o.ref, kernel: o.kernel, close: () => end(o.none) });
  for (const x of o.buttons) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = x.label;
    if (x.primary) b.className = "primary";
    const press = () => { lifted = false; if (performance.now() >= armed) pressed = b; }, release = () => { if (pressed === b) pressed = null; };
    b.addEventListener("pointerdown", (e) => { if (e.isTrusted) press(); });
    b.addEventListener("keydown", (e) => { if (e.isTrusted && !e.repeat && (e.key === "Enter" || e.key === " ")) press(); });
    // (a finger leaves the button as it's lifted, before the click comes, and one that moved off it is lifted there still)
    b.addEventListener("pointerup", (e) => { const r = b.getBoundingClientRect(); if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) lifted = true; else release(); });
    b.addEventListener("pointerleave", () => { if (!lifted) release(); });
    for (const t of ["pointercancel", "blur"]) b.addEventListener(t, release);
    b.addEventListener("click", (e) => {
      if (!e.isTrusted || pressed !== b) return;
      pressed = null;
      end(o.still() ? x.run : o.none);
    });
    row.append(b);
  }
  d.addEventListener("cancel", (e) => { e.preventDefault(); me.close(); });
  d.addEventListener("close", () => me.close());
  addEventListener("blur", () => { pressed = null; }, { signal });
  document.addEventListener("visibilitychange", () => { if (document.hidden) pressed = null; }, { signal });
  document.body.append(d);
  d.showModal();
  // (the dialog has the focus, not a button: an Enter meant for the cell answers nothing)
  d.focus();
  return true;
}
const short = (t: string) => (t.length > 120 ? "…" + t.slice(-119) : t);
const where = (folder: string) => (folder === "/" ? "this browser's files" : `${folder} in this browser's files`);
const DOING: Record<string, [string, string]> = {
  write: ["save", "save it"], append: ["save", "save it"], open: ["save", "save it"],
  mkdir: ["create the folder", "create it"], unlink: ["delete", "delete it"], rmdir: ["delete the folder", "delete it"],
  rename: ["move or rename", "make the change"],
};
const fileOf = (p: string) => p.slice(p.lastIndexOf("/") + 1), folderOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";

// ---- this browser's files, for all interpreters open here
type Interp = { post(m: object): void; sees(path: string): boolean; changed(paths: string[]): void };
type Change = { path: string; data: Uint8Array | null };
type Queued = { changes: Change[]; bytes: number; may(): boolean; from: Interp; refused(): void; say(t: string): void };
class NotAdmitted extends Error {}
/**
 * The files as the interpreters have them: what changes in the workspace (this page's, another tab's, sync's) is given to
 * each, and what one's code changes is kept there, one after the other, then given to the others.
 */
class Shared {
  readonly interps = new Set<Interp>();
  private readonly known = new Set<string>();
  private readonly folders = new Set<string>();
  private readonly own = new Set<number[]>();
  private queue = new Map<string, Queued>();
  private bytes = 0;
  private batches = 0;
  private draining: Promise<void> | null = null;
  private pending = new Map<string, { remove?: boolean; dir?: boolean; skip?: Set<string> }>();
  private updating = false;
  constructor(private readonly ws: Files) { ws.watch((c) => this.watch(c)); }
  /** Given to an interpreter as it starts: every file it sees. */
  async all(sees: (p: string) => boolean): Promise<{ files: [string, Uint8Array][]; folders: string[] }> {
    const folders: string[] = [], files = await this.ws.dataFiles(folders);
    for (const p of folders) this.folders.add(p);
    for (const [p] of files) this.known.add(p);
    return { files: files.filter(([p]) => sees(p)), folders: folders.filter(sees) };
  }
  /** One change (or a rename's, all of them as one) of `from`'s code, to be kept. */
  keep(changes: Change[], o: Pick<Queued, "may" | "from" | "refused" | "say">) {
    const n = changes.reduce((t, c) => t + (c.data?.length ?? 0), 0);
    const key = changes.length === 1 ? changes[0].path : `\0rename:${++this.batches}`;
    const before = this.queue.get(key)?.bytes ?? 0;
    if (this.bytes - before + n > QUEUE_MAX) return o.say(`${changes[0].path} isn't saved in this browser: too much is waiting to be saved (it is still in Python's files)`);
    // (a path's place is its latest change, after any rename before it)
    this.queue.delete(key);
    this.queue.set(key, { changes, bytes: n, ...o });
    this.bytes += n - before;
    this.draining ??= this.drain();
  }
  /** Once nothing waits to be kept. */
  async settled() { while (this.draining) await this.draining; }
  private async drain() {
    try {
      while (this.queue.size) {
        const [key, q] = this.queue.entries().next().value!;
        this.queue.delete(key);
        this.bytes -= q.bytes;
        try {
          // (asked again as it's kept, holding the workspace's lock. A rename: all of it as its first change is; from then
          //  on the rest follows, never half of it)
          for (const [i, c] of q.changes.entries()) {
            const collect: number[] = [];
            this.own.add(collect);
            try {
              const admit = () => { if (i === 0 && !q.may()) throw new NotAdmitted("not allowed"); };
              if (i === 0) admit();
              if (c.data !== null) await this.ws.putFile(c.path, c.data, { keepEmpty: false, admit, collect });
              else if (await this.ws.stat(c.path)) await this.ws.remove(c.path, undefined, undefined, { admit, collect });
            } finally { this.own.delete(collect); }
            if (c.data === null) this.known.delete(c.path);
            else this.known.add(c.path);
            const others = [...this.interps].filter((k) => k !== q.from && k.sees(c.path));
            for (const k of others) { k.post({ fsPut: c.path, data: c.data }); k.changed([c.path]); }
          }
        } catch (e) {
          if (e instanceof NotAdmitted) q.refused();
          else q.say(`${q.changes[0].path} isn't saved in this browser: ${String((e as Error)?.message ?? e).slice(0, 200)}`);
        }
      }
    } finally { this.draining = null; }
  }
  private put(path: string, data: Uint8Array | null, changed: Set<string>) {
    if (data === null) this.known.delete(path);
    else this.known.add(path);
    for (const k of this.interps) if (k.sees(path)) k.post({ fsPut: path, data });
    changed.add(path);
  }
  private folder(path: string, present: boolean, changed: Set<string>) {
    if (present) this.folders.add(path);
    else this.folders.delete(path);
    for (const k of this.interps) if (k.sees(path)) k.post({ fsDir: path, present });
    changed.add(path);
  }
  private async moved(path: string, change: { skip?: Set<string> }, changed: Set<string>) {
    const entries = await this.ws.list(path, { recursive: true });
    const current = () => this.pending.get(path) === change;
    if (!current()) return;
    this.folder(path, true, changed);
    // (a later change below this folder counts, a whole folder moved again too)
    const skipped = (p: string) => { for (; p !== path && p !== "/"; p = parentOf(p)) if (change.skip!.has(p)) return true; return false; };
    let batch: any[] = [], bytes = 0;
    const send = async () => {
      for (const [p, data] of await this.ws.readDataFiles(batch)) if (current() && !skipped(p)) this.put(p, data, changed);
      batch = [];
      bytes = 0;
    };
    for (const e of entries) {
      if (skipped(e.path)) continue;
      if (e.kind === "folder") this.folder(e.path, true, changed);
      if (e.kind !== "file" || e.remote) continue;
      if (batch.length && (batch.length >= 64 || bytes + e.size > this.ws.limits.maxFileBytes)) { await send(); if (!current()) return; }
      batch.push(e);
      bytes += e.size;
    }
    if (batch.length) await send();
  }
  private async update() {
    this.updating = true;
    const changed = new Set<string>(), { ws, pending } = this;
    try {
      while (pending.size) {
        const [path, change] = pending.entries().next().value!;
        try {
          if (change.skip) await this.moved(path, change, changed);
          else if (change.dir) this.folder(path, !change.remove, changed);
          else {
            let data: Uint8Array | null = null;
            if (!change.remove) {
              const r = await ws.read(path).catch((e) => { if (e.code !== "missing") throw e; });
              // (sync says a file is replaced before it has come: the old bytes stay till then)
              if (!r && (await ws.stat(path))?.remote) continue;
              if (r?.entry.kind === "file") data = r.content;
            }
            if (pending.get(path) === change) this.put(path, data, changed);
          }
        } catch (e) { console.warn("workspace: updating Python's files", path, e); }
        finally { if (pending.get(path) === change) pending.delete(path); }
      }
    } finally { this.updating = false; }
    if (changed.size) for (const k of this.interps) { const its = [...changed].filter((p) => k.sees(p)); if (its.length) k.changed(its); }
  }
  private watch({ ops = [], installed }: { ops?: any[]; installed?: string }) {
    // (no interpreter: the next is given the files as they are then)
    if (!this.interps.size) return;
    const { pending } = this;
    // (moves are told by identity (a swap: a to b, b to a): in one batch, what's gone from its place first, then what came)
    const came = new Map<string, { skip?: Set<string> }>();
    const supersede = (path: string) => { for (let p = parentOf(path); p !== "/"; p = parentOf(p)) pending.get(p)?.skip?.add(path); };
    if (installed && !within(installed, TRASH)) { supersede(installed); pending.set(installed, {}); }
    for (const { op, kind, path, to, seq } of ops) {
      if (kind !== "file" && kind !== "folder") continue;
      if (!["mkdir", "create", "write", "rename", "remove", "discard", "forget", "restore"].includes(op)) continue;
      supersede(path);
      if (kind === "folder" && op === "mkdir") { if (!within(path, TRASH)) pending.set(path, { dir: true }); continue; }
      if ([...this.own].some((a) => a.includes(seq))) { pending.delete(path); continue; }
      if (!within(path, TRASH)) {
        if (kind === "file") pending.set(path, { remove: op !== "create" && op !== "write" });
        else {
          for (const p of [...pending.keys()]) if (within(p, path)) pending.delete(p);
          for (const p of this.known) if (within(p, path)) pending.set(p, { remove: true });
          for (const p of this.folders) if (within(p, path)) pending.set(p, { dir: true, remove: true });
        }
      }
      if (to && !within(to, TRASH)) { supersede(to); came.set(to, kind === "folder" ? { skip: new Set() } : {}); }
    }
    for (const [path, change] of came) { pending.delete(path); pending.set(path, change); }
    if (!this.updating && pending.size) void this.update();
  }
}
const shared = new WeakMap<object, Shared>();
const sharedOf = (ws: Files) => shared.get(ws) ?? shared.set(ws, new Shared(ws)).get(ws)!;

// ---- where the sealed frame can't start
/** A worker that isn't there yet: the page's own, once the person says so. It's asked at a run, and what's sent waits. */
class Asking {
  onmessage: ((e: any) => void) | null = null;
  onerror: ((e: any) => void) | null = null;
  inner: Worker | null = null;
  private waits: any[] = [];
  private state: "new" | "asked" | "over" = "new";
  constructor(private readonly ask: (yes: () => void, no: (why: string) => void) => void, private readonly make: () => Worker) {}
  postMessage(m: any) {
    if (this.inner) return this.inner.postMessage(m);
    if (this.state === "over") return;
    this.waits.push(m);
    if (this.state !== "new" || (m?.code === undefined && m?.interact === undefined)) return;
    this.state = "asked";
    this.ask(() => {
      if (this.state === "over") return;
      const w = (this.inner = this.make());
      w.onmessage = (e) => this.onmessage?.(e);
      w.onerror = (e) => this.onerror?.(e);
      for (const x of this.waits.splice(0)) w.postMessage(x);
    }, (why) => { if (this.state !== "over") this.onerror?.({ message: why }); });
  }
  terminate() { this.state = "over"; this.waits = []; this.inner?.terminate(); }
}
// (said yes to for as long as this page is open)
const trusted = new Set<string>();
/** Whether `w` runs in the page's own worker, not the sealed frame. */
const isPlain = (w: any) => !(w instanceof RunnerWorker) || !!w.inner;
/**
 * The worker a notebook's Python runs in here: in the sealed frame. Where that can't start, the page's own for the
 * person's own notebook (`own`, asked then); for another, only once they say so. `key`: the notebook's. The run that found it
 * out goes there too (handOver): the frame never had it.
 */
export function sealedWorker(o: { site: string; name?: string; key: string; title(): string; own(): boolean; shown(): boolean }): any {
  const plain = () => new Worker(new URL("sagebrush-worker.js", o.site), { type: "module", name: o.name ?? "" });
  const instead = (): any => {
    gaveUp = true;
    if (o.own() || trusted.has(o.key)) return plain();
    return new Asking((yes, no) => {
      // (whose it is may have been learned only since)
      if (o.own() || trusted.has(o.key)) return yes();
      const refuse = () => no("not run: this browser can't start the sealed frame its code runs in");
      if (!o.shown() || !question({
        ref: o.key, kernel: o, text: `This browser can't run "${short(o.title())}" safely.`,
        note: `Sagebrush runs a notebook's code in a sealed frame, without the network and apart from this page. That frame can't start ${navigator.onLine === false ? "without a network" : "in this browser"}. Run it in the page itself only if you trust who wrote it.`,
        buttons: [{ label: "Run it anyway", run: () => { trusted.add(o.key); yes(); } }, { label: "Don't run it", primary: true, run: refuse }],
        still: () => true, none: refuse,
      })) refuse();
    }, plain);
  };
  return RUNNER && !gaveUp ? new RunnerWorker(new URL("runner/", o.site).href, { name: o.name ?? "", fallback: instead, handOver: true }) : instead();
}

// ---- the site's package set, asked for once
let latest: Promise<string | null> | null = null;
const SET = /^[0-9a-f]{64}$/;
const latestSet = (site: string) => (latest ??= fetch(new URL("pkgset/latest.json", site), { cache: "no-store", redirect: "error" }).then(async (r) => { const j = r.ok ? await r.json() : null; return SET.test(j?.id) ? (j.id as string) : null; }).catch(() => null));

export function pageKernel(o: PageKernelOptions): PageKernel {
  const files = o.files ?? null, ref = files?.ref ?? "", hub = files ? sharedOf(files.ws) : null;
  const P = ref ? perms() : null;
  let gen = 0, epoch = 0, cap: Tree = P ? P.writeTrees(ref) : ["/"], sent: Tree = [], disposed = false, last: object | null = null;
  // (only one its entry says the person made here has the files at once: one from elsewhere, or whose entry doesn't say (come
  //  by sync, or from before it was kept), starts without, and may read those the person lets it. Asked anew at each start)
  let own = !ref;
  const gens = new WeakMap<object, number>(), ceilings = new Map<number, Tree>(), onceAt = new Map<string, number>();
  const unpinned = new WeakMap<object, string>();
  let ownGrant = false;
  const readTrees = (): Tree => { if (own || !P) return ["/"]; const r = P.grants(ref).read; return [...r.stored, ...r.once]; };
  const sees = (path: string) => !SCRATCH.test(path) && readTrees().some((t) => covers(t, path) || covers(path, t));
  const inView = () => !disposed && o.shown();

  /** Whether `w` may change `path` now: it's the interpreter, and both what it started with and what is allowed now say so. */
  const admit = (w: object, path: string) => {
    const g = gens.get(w);
    // (closed, its last interpreter's changes that wait are kept still)
    if (g === undefined || g !== gen || (disposed ? last : k.worker) !== w || files!.ws.others) return false;
    if (!P) return true;
    const now = P.writeTrees(ref);
    return (ceilings.get(g) ?? []).some((t) => covers(t, path)) && now.some((t) => covers(t, path));
  };

  // ---- the question at a change that isn't allowed
  function askChange(w: object, path: string, changed: boolean, what: unknown, wait: { key: string; live(): boolean; reply(p: object | null): void } | null) {
    const no = () => wait?.reply(null);
    if (!P || !inView() || asked) return no();
    const [doing, done] = typeof what === "string" && Object.hasOwn(DOING, what) ? DOING[what] : ["change", "make the change"];
    const now = P.writeTrees(ref), folder = folderOf(path), g = gens.get(w), name = short(fileOf(path));
    const tell = (text: string) => { no(); question({ ref, kernel: k, text, buttons: [{ label: "OK", primary: true, run() {} }], still: () => true, none() {} }); };
    if (changed) return tell("This notebook's permissions changed while it ran. Run the cell again.");
    // (allowed since this interpreter started: from the next Run on)
    if (now.some((t) => covers(t, path))) return tell(`This change to ${name} is allowed now. Run the cell again to ${done} (the notebook's variables are cleared).`);
    if (P.deniedWrite(ref, path)) return no(); // (said already: silent till this page is closed)
    const rev = revOf(ref), trees = now.join("\n");
    const still = () => !disposed && gens.get(w) === g && g === gen && k.worker === w && revOf(ref) === rev && P.writeTrees(ref).join("\n") === trees && (!wait || wait.live());
    const deny = () => { no(); P.deny(ref, "write", folder); };
    if (folder === "/") {
      question({ ref, kernel: k, text: `This notebook is trying to ${doing} ${name} at the top of ${where("/")}. To allow that, use File > Permissions….`, buttons: [{ label: "Don't allow", run: deny }, { label: "Permissions…", primary: true, run: () => { no(); permissions(); } }], still, none: no });
      return;
    }
    const allow = (once: boolean) => () => {
      ownGrant = true;
      let ok = false;
      try { ok = P.grant(ref, "write", folder, { once }).ok; } finally { ownGrant = false; }
      if (!ok) { no(); return o.say("This browser couldn't keep that choice"); }
      const pol = wait ? widen(w, folder, once) : null;
      wait?.reply(pol);
      if (!pol) o.say(`Allowed in ${folder}: run the cell again to ${done}`);
    };
    question({
      ref, kernel: k, text: `This notebook is trying to ${doing} ${name} in ${short(where(folder))}.${wait ? "" : ` If you allow it, run the cell again to ${done}.`}`,
      buttons: [{ label: "Don't allow", run: deny }, { label: "Allow once", run: allow(true) }, { label: `Allow in ${short(folder)}`, primary: true, run: allow(false) }],
      still, none: no,
    });
  }
  /** What an Allow gives to the interpreter whose change waits for it: that folder too, in this one. */
  function widen(w: object, folder: string, once: boolean) {
    const g = gens.get(w);
    if (!P || folder === "/" || g === undefined || g !== gen || k.worker !== w || !k.sharesEpoch || epoch >= EPOCH_MAX) return null;
    const now = P.writeTrees(ref);
    if (!now.some((t) => covers(t, folder))) return null;
    // (from what it may change now: nothing taken away since comes back with it)
    const wide = meetTrees([...meetTrees(ceilings.get(g) ?? [], now), folder], now), pol = { epoch: epoch + 1, state: stateOf(wide), trees: wide };
    if (JSON.stringify(pol).length > 64 * 1024) return null;
    epoch = pol.epoch;
    cap = sent = wide;
    ceilings.set(g, wide);
    if (once) onceAt.set(folder, g);
    return pol;
  }
  // ---- the question at a file it looked for, where it came from elsewhere
  const readDenied = () => { const d = P!.grants(ref).denied; return [...d.stored, ...d.session].some(([kind, s]) => kind === "read" && s === "/"); };
  /** What of `looked`, paths its code found nothing at, is there: a file's folder, or the folder it listed, and its words. */
  async function there(looked: string[]): Promise<{ folder: string; what: string } | null> {
    for (const path of looked) {
      if ((path !== "/" && !canon(path)) || SCRATCH.test(path) || sees(path)) continue;
      const e = path === "/" ? { kind: "folder" } : await files!.ws.stat(path).catch(() => null);
      if (e?.kind === "file") return { folder: folderOf(path), what: `${short(fileOf(path))} in ${short(where(folderOf(path)))}` };
      // (a folder: only if there is more in it than this notebook)
      if (e?.kind === "folder" && (await files!.ws.list(path).catch(() => [])).some((x) => x.kind === "file" || x.kind === "folder")) return { folder: path, what: `what is in ${short(where(path))}` };
    }
    return null;
  }
  async function askRead(w: any, looked: string[]) {
    if (!P || !files || own || readDenied() || !inView() || asked) return;
    const rev = revOf(ref), it = await there(looked);
    // (only something that is there: else what its code was told is so)
    if (!it || k.worker !== w || revOf(ref) !== rev || !inView() || asked) return;
    const { folder, what } = it, all = folder === "/";
    const allow = (once: boolean) => () => {
      if (!P.grant(ref, "read", folder, { once }).ok) return o.say("This browser couldn't keep that choice");
      void give(w).then(() => o.say(`${all ? "It can read this browser's files" : `It can read ${folder}`} now: run the cell again`));
    };
    question({
      ref, kernel: k, text: `This notebook is trying to read ${what}.`,
      note: "It wasn't made by you in this browser, so its code runs without your files until you let it read them.",
      // (no: for every file, till this page is closed or File's Permissions say otherwise)
      buttons: [{ label: "Don't allow", run: () => void P.deny(ref, "read", "/") }, { label: "Allow once", run: allow(true) }, { label: all ? "Allow reading all files" : `Allow in ${short(folder)}`, primary: true, run: allow(false) }],
      still: () => !disposed && k.worker === w && revOf(ref) === rev, none() {},
    });
  }
  async function give(w: any) {
    if (!hub || !readTrees().length) return;
    const all = await hub.all(sees);
    if (!disposed && w === k.worker) w.postMessage(all);
  }

  // ---- the package set: the one the notebook names, else the site's, named in it once it's used
  async function pkgset(): Promise<{ id: string; pinned: boolean } | null> {
    const comp = o.comp?.(), pin = comp?.meta?.pkgset;
    if (pin !== undefined) {
      if (!SET.test(pin)) { o.say("This notebook's package set isn't a valid one: optional packages are off"); return null; }
      return { id: pin, pinned: true };
    }
    const id = await latestSet(o.site);
    return id ? { id, pinned: !comp } : null;
  }

  const interp: Interp = { post: (m) => k.post(m), sees: (p) => !!k.worker && sees(p), changed: (paths) => { if (!disposed) o.changed?.(paths); } };
  const k: any = new WorkerKernel({
    createWorker: () => {
      hub?.interps.add(interp);
      return sealedWorker({ site: o.site, name: o.name, key: ref, title: o.title, own: () => own, shown: inView });
    },
    onStart: async (w: any) => {
      gens.set(w, ++gen);
      closeMine();
      if (P) {
        // ("Allow once" is for the interpreter it took effect in: it ends with that one)
        const once = P.onceScopes(ref, "write");
        for (const s of [...onceAt.keys()]) if (!once.includes(s)) onceAt.delete(s);
        for (const s of once) { const at = onceAt.get(s); if (at !== undefined && at !== gen) { P.expireOnce(ref, "write", s); onceAt.delete(s); } }
        // (… a read's with the interpreter it was given in)
        for (const s of P.onceScopes(ref, "read")) P.expireOnce(ref, "read", s);
        // (first what it may change, before any file or run. Only the person's Run widens it (beforeRun))
        cap = meetTrees(cap, P.writeTrees(ref));
        for (const s of P.onceScopes(ref, "write")) if (!onceAt.has(s) && cap.some((t) => covers(t, s))) onceAt.set(s, gen);
      }
      ceilings.clear();
      ceilings.set(gen, cap);
      epoch = 1;
      sent = cap;
      w.postMessage({ fsWrite: { epoch, state: stateOf(cap), trees: cap } });
      if (files && ref) {
        w.postMessage({ fsAskable: true });
        const at = await files.ws.pathOf("notebook", ref).catch(() => undefined), entry = at ? await files.ws.stat(at).catch(() => null) : null;
        if (w !== k.worker) return;
        own = entry?.made === "person";
        if (!own) w.postMessage({ filesWithheld: true });
        w.postMessage({ startDir: at ? folderOf(at) : "/" });
      }
      const set = await pkgset();
      if (w !== k.worker) return;
      if (set) { if (!set.pinned) unpinned.set(w, set.id); w.postMessage({ pkgset: set.id }); }
      await give(w);
    },
    onMessage: (m: any, w: any) => {
      if (m.pkgsetUsed !== undefined) {
        const id = unpinned.get(w), comp = o.comp?.();
        if (w === k.worker && id !== undefined && m.pkgsetUsed === id && comp) {
          unpinned.delete(w);
          if (comp.meta?.pkgset === undefined) { comp.setMeta({ pkgset: id }); k.holdMessages(Promise.resolve(comp.saved()).catch(() => {})); }
        }
        return true;
      }
      if (!hub) return m.fsAsk !== undefined ? (k.answerAsk(m, w, null), true) : m.fsChanged !== undefined || m.fsRename !== undefined || m.fsRefused !== undefined;
      if (m.done && Array.isArray(m.files?.looked) && w === k.worker && !own) void askRead(w, m.files.looked.filter((p: unknown) => typeof p === "string").slice(0, 1000));
      if (m.fsAsk !== undefined) {
        const a = m.fsAsk, g = gens.get(w);
        let over = false;
        const reply = (p: object | null) => { if (!over) { over = true; k.answerAsk(m, w, p); } };
        const liveAsk = () => w === k.worker && g === gen && a.epoch === epoch && k.askLive(m);
        if (!liveAsk() || !canon(a.path) || SCRATCH.test(a.path)) reply(null);
        else askChange(w, a.path, false, a.what, { key: a.key, live: liveAsk, reply });
        return true;
      }
      if (m.fsRefused !== undefined) {
        if (w === k.worker && canon(m.fsRefused)) askChange(w, m.fsRefused, m.why === "changed", m.what, null);
        return true;
      }
      if (m.fsChanged === undefined && m.fsRename === undefined) return false;
      // (what an interpreter says is checked here again: a path in its one form, bytes or nothing; a change it may not
      //  make now is kept nowhere)
      if (w !== k.worker) return true;
      const keep = (changes: Change[], paths: string[]) => {
        const may = () => paths.every((p) => admit(w, p));
        const out = paths.find((p) => !admit(w, p));
        const refused = () => { const p = paths.find((x) => !admit(w, x)) ?? paths[0]; if (k.worker === w && !SCRATCH.test(p)) askChange(w, p, false, undefined, null); };
        if (out !== undefined) refused();
        else hub.keep(changes, { may, from: interp, refused, say: o.say });
      };
      if (m.fsRename !== undefined) {
        const r = m.fsRename, ch = Array.isArray(r?.changes) ? r.changes : null;
        if (!ch?.length || ch.length > RENAME_MAX || !canon(r.from) || !canon(r.to) || !ch.every((x: any) => Array.isArray(x) && x.length === 2 && canon(x[0]) && isBytes(x[1]))) return true;
        const real = ch.filter(([p]: [string]) => !SCRATCH.test(p));
        if (real.length) keep(real.map(([path, data]: [string, Uint8Array | null]) => ({ path, data })), [...[r.from, r.to].filter((p: string) => !SCRATCH.test(p)), ...real.map(([p]: [string]) => p)]);
        return true;
      }
      if (canon(m.fsChanged) && isBytes(m.data) && !SCRATCH.test(m.fsChanged)) keep([{ path: m.fsChanged, data: m.data }], [m.fsChanged]);
      return true;
    },
  });
  const closeMine = () => { if (asked?.kernel === k) asked.close(); };
  k.on("interrupt", closeMine);
  k.on("ask-retired", closeMine);

  // ---- a change of what it may do: less at once, more from the next Run on
  function policyChanged() {
    if (!P || !k.worker) return;
    const now = P.writeTrees(ref), next = meetTrees(cap, now);
    if (ceilings.has(gen)) ceilings.set(gen, meetTrees(ceilings.get(gen)!, now));
    if (sameTrees(next, sent)) {
      // (the epoch goes on all the same: a change asked about before this is over; but not for the Allow that answers it)
      if (ownGrant || !k.sharesEpoch) return;
      if (epoch >= EPOCH_MAX) return k.restart(RESTARTED);
      epoch++;
      return k.setPolicy({ epoch, state: stateOf(sent), trees: sent });
    }
    cap = next;
    if ((stateOf(next) !== "on" && isPlain(k.worker)) || !k.sharesEpoch || epoch >= EPOCH_MAX) return k.restart(RESTARTED);
    epoch++;
    sent = next;
    k.setPolicy({ epoch, state: stateOf(next), trees: next });
  }
  const me: Live = { ref, policyChanged };
  if (P) live.add(me);

  // ---- File's Permissions…
  function permissions() {
    const d = document.createElement("dialog"), h = document.createElement("h3"), row = document.createElement("div");
    d.className = "nb-ask nb-perms";
    h.id = `nb-perms-${++askCount}`;
    h.textContent = "Permissions";
    d.setAttribute("aria-labelledby", h.id);
    const add = (cls = "") => { const p = document.createElement("p"); p.className = cls; d.append(p); return p; };
    d.append(h);
    add("muted").textContent = `For "${short(o.title())}".`;
    const reads = add(), writes = add();
    add("muted").textContent = "Kept in this browser, for you: never in the notebook, so anyone you send it to starts with nothing allowed.";
    row.className = "row";
    d.append(row);
    const button = (run: () => void) => { const b = document.createElement("button"); b.type = "button"; b.addEventListener("click", (e) => { if (e.isTrusted) run(); }); row.append(b); return b; };
    const kept = (ok: boolean) => { if (!ok) o.say("This browser couldn't keep that choice"); show(); };
    const read = button(() => {
      if (readTrees().length) {
        for (const s of P!.grants(ref).read.stored) P!.revoke(ref, "read", s);
        for (const s of P!.onceScopes(ref, "read")) P!.revoke(ref, "read", s);
        if (k.worker) k.restart(RESTARTED); // (what it was given is in it)
        return show();
      }
      const ok = P!.grant(ref, "read", "/").ok;
      if (ok && k.worker) void give(k.worker);
      kept(ok);
    });
    const write = button(() => kept(P!.set(ref, "files", !P!.may(ref, "files"))));
    button(() => d.close()).textContent = "Close";
    const show = () => {
      const r = readTrees(), w = P!.writeTrees(ref), all = P!.may(ref, "files");
      reads.textContent = r.includes("/") ? "Its code can read this browser's files." : r.length ? `Its code can read only ${r.join(", ")}.` : "Its code can't read this browser's files: it wasn't made by you in this browser.";
      writes.textContent = all ? "Its code may change your files." : w.length ? `Its code may change files only in ${w.join(", ")}.` : "Its code can't change your files. You are asked when it tries.";
      read.hidden = own;
      read.textContent = r.length ? "Don't allow reading" : "Allow reading all files";
      write.textContent = all ? "Don't allow file changes" : "Allow file changes anywhere";
    };
    // (till its entry is read, at its first Run, it isn't known whose it is)
    void (async () => { if (!k.worker) { const at = await files!.ws.pathOf("notebook", ref).catch(() => undefined), e = at ? await files!.ws.stat(at).catch(() => null) : null; own = e?.made === "person"; } show(); })();
    const off = P!.onChange((r: string) => { if (r === ref) show(); });
    d.addEventListener("close", () => { off(); d.remove(); }, { once: true });
    show();
    document.body.append(d);
    d.showModal();
  }

  return {
    kernel: k,
    beforeRun() {
      if (!P || !k.worker) return;
      const now = P.writeTrees(ref);
      if (sameTrees(meetTrees(cap, now), now)) return;
      cap = now;
      k.restart(ROTATED);
      o.say("Restarted so the new permission applies (variables are gone)");
    },
    settled: () => hub?.settled() ?? Promise.resolve(),
    hidden: closeMine,
    permissions: P ? permissions : null,
    dispose() {
      if (disposed) return;
      closeMine();
      disposed = true;
      last = k.worker;
      k.close();
      hub?.interps.delete(interp);
      void this.settled().then(() => { live.delete(me); if (![...live].some((l) => l.ref === ref)) P?.endSession(ref); });
    },
  };
}
