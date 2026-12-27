// My files inside Linux in the tab (Claude and Codex in the browser), at /cloud: /cloud/My files/x there is browser:/x. The
// frame mounts a file system there (web/cloud/linux/src/frame-client.js) whose every operation is asked of this page
// (web/workspace/agent-frame-host.ts, which answers only while a turn runs), and answered here, as py-cloud.ts answers
// Python's, within what the person lets the chats at work do.
//
// A run of Python ends soon and is saved then; a turn can be long, and what a program wrote is another tool's to read next
// (a build of the .tex it just changed). So here:
//   - a file is saved once the program that wrote it has closed it (a moment later: many write a file beside and then
//     rename it over the old one, which is one save), at its fsync, and before the page answers a tool (flush());
//   - a file changed by someone else meanwhile, since a program here last read it or wrote it, is never written over: what
//     the program wrote is saved beside it, and the person is told;
//   - a turn that is stopped while another goes on: its programs are ended, maybe in the middle of a file, and nothing
//     says whose an open file is. So one that is open to write as a turn is stopped replaces nothing: what was written is
//     saved beside the file, and the person is told (stopping());
//   - what this agent made in this turn may be renamed, and removed (to the Trash); nothing that was there before;
//   - a listing or a file is read again once anything in My files changed (fresh()).
import type { LocationEntry } from "../../workspace/locations";
import { freePath, kindOf, splitExt } from "../../workspace/paths";
import { CLOUD_ROOT, MY_FILES_AT } from "../../workspace/cloud-at";
import { FsError, nameOf, parentOf, PyCloud, same, type Kept, type PyCloudOptions } from "./py-cloud";

export type LinuxAnswer = { value: unknown } | { bytes: Uint8Array } | { code: string; message: string };
type Handle = { path: string; write: boolean; wrote: boolean; /** the version it began to read */ sha?: string; /** removed, or replaced, since: what it had */ gone?: Uint8Array };
/** How long after its last writer closed a file it is saved. */
const SETTLE_MS = 400;
/** As many files beside one file, in a turn: a program that writes it over and over goes on in the last of them. */
const BESIDE_MAX = 20;
/** Whether `now` has all that `old` has: it goes on from it, or every line of it is there (any bytes: a letter each). */
const holds = (now: Uint8Array, old: Uint8Array) => {
  if (old.every((x, i) => x === now[i])) return true;
  const lines = (b: Uint8Array) => new TextDecoder("latin1").decode(b).split("\n"), all = new Set(lines(now));
  return lines(old).every((l) => all.has(l));
};
const sha256 = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource))].map((x) => x.toString(16).padStart(2, "0")).join("");
// (never one an earlier turn had: what Linux left open since then is no longer that file)
let handleIds = 0;

export class LinuxCloud extends PyCloud {
  private handles = new Map<number, Handle>();
  /** files this turn made and saved, by the sha256 they were saved with */
  private mine = new Map<string, string>();
  /** a saved file's time as its writer saw it, for as long as the file is that one (`seen`: its time in My files) */
  private times = new Map<string, { seen: number; at: number }>();
  /** the version of a file that programs last read, or wrote: one written anew goes over that one only */
  private seen = new Map<string, string>();
  /** where what couldn't be saved over a file went last, as it was saved there, and how many such files there are */
  private asides = new Map<string, { as: string; bytes: Uint8Array; sha: string; n: number }>();
  /** files that were open to write while a turn was being stopped: they may be half written */
  private doubt = new Set<string>();
  private cutting = false;
  private sizes = new Map<string, { version: string; size: number }>();
  private due = new Map<string, ReturnType<typeof setTimeout>>();
  private line: Promise<unknown> = Promise.resolve();
  constructor(o: PyCloudOptions, private told: (text: string) => void = () => {}, private settleMs = SETTLE_MS) { super(o); }

  /** One operation of the mounted file system, its paths Linux's ("/cloud/My files/x"). */
  async serve(op: string, a: any, body?: Uint8Array): Promise<LinuxAnswer> {
    try {
      if (this.over) throw new FsError("EBADF", "that turn is over");
      switch (op) {
        case "stat": return { value: await this.look(a.path) };
        case "list": return { value: await this.dir(a.path) };
        case "open": return { value: await this.open(a.path, a.write, a.trunc) };
        case "create": await this.openw(a.path, true, false, true); return { value: this.hold(a.path, true) };
        case "read": { const h = this.handle(a.h), b = h.gone ?? (await this.look1(h)); return { bytes: b.slice(a.pos, a.pos + a.max) }; }
        case "fstat": { const h = this.handle(a.h); return { value: h.gone ? { kind: "file", size: h.gone.length, mtime: Date.now(), ro: !h.write } : await this.look(h.path) }; }
        case "write": this.put(this.handle(a.h), a.pos, body!); return { value: null };
        case "size": this.resize(this.handle(a.h), a.size); return { value: null };
        case "truncate": { const { h } = await this.open(a.path, true, false); try { this.resize(this.handle(h), a.size); } finally { this.close(h); } return { value: null }; }
        case "sync": { const h = this.handle(a.h); if (h.write && !h.gone) await this.saved(h.path, true); return { value: null }; }
        case "close": this.close(a.h); return { value: null };
        case "mkdir": await this.inLine(() => this.makeFolder(a.path)); return { value: null };
        case "remove": await this.inLine(() => this.take(a.path)); return { value: null };
        case "rename": await this.inLine(() => this.move(a.from, a.to)); return { value: null };
      }
      throw new FsError("EINVAL", `no operation ${op}`);
    } catch (e) {
      return { code: e instanceof FsError ? e.code : "EIO", message: String((e as Error)?.message ?? e).slice(0, 600) };
    }
  }
  /** Something in My files changed: read again from here on. */
  fresh() { this.listings.clear(); this.got.clear(); }
  /** What programs have written and closed, saved. */
  async flush(): Promise<void> {
    // (again for what was written on while it was saved beside its file)
    for (let i = 0; i < 3 && (i === 0 || this.due.size); i++) {
      for (const p of [...this.due.keys()]) void this.saved(p);
      await this.line;
    }
  }
  /** Whether a turn is being stopped now, others going on: what is open to write meanwhile may be ended in the middle. */
  stopping(on: boolean) {
    this.cutting = on;
    if (on) for (const h of this.handles.values()) if (h.write && !h.gone) this.doubt.add(h.path);
  }
  /** The turn is over: what is still being written is saved as it is, but not when it was stopped; nothing more is answered. */
  async end(stopped: boolean): Promise<void> {
    for (const [p, k] of [...this.kept]) if (k.dirty && this.writers(p)) { if (stopped) this.cut(p); else void this.saved(p); }
    this.over = true;
    await this.flush();
    this.handles.clear();
  }

  // ---- looking
  private async look1(h: Handle) {
    const p = h.path, g = await this.now(p);
    // (one that changed while it is read counts as the version it was at first: what comes of it isn't of the new one)
    // (what a program here wrote, not saved yet, has none: `beside` says which it came from, if it can't be saved)
    h.sha ??= g.sha256;
    if (h.sha) this.seen.set(p, h.sha);
    return g.bytes;
  }
  // (read again as it is now, whenever it changed)
  protected sameAs() {}
  /** `p` is written anew, nothing of what is there kept: over the version programs here know, if they know one. */
  private anew(p: string) {
    const k = this.kept.get(p), sha = this.seen.get(p);
    if (k?.was && sha !== undefined && k.was.sha256 !== sha) k.was = { bytes: k.was.bytes, sha256: sha };
  }
  private async look(p: string) {
    const s = await this.stat(p);
    let ro = s.kind === "file" && kindOf(p) !== "file";
    try { this.mustWrite(p); } catch { ro = true; }
    return { kind: s.kind, size: s.size, mtime: s.mtime, ro };
  }
  private async dir(d: string): Promise<{ name: string; folder: boolean }[]> {
    const names = await this.list(d);
    if (d === CLOUD_ROOT) return names.map((name) => ({ name, folder: true }));
    const there = new Map((await this.entries(d).catch(() => [] as LocationEntry[])).map((e) => [nameOf(e.path), e.kind === "folder"]));
    return names.map((name) => ({ name, folder: there.get(name) ?? this.made.has(`${d}/${name}`) }));
  }
  // (a notebook's size is its file's, made to be read: kept until it changes, and the file not with it)
  protected async sizeOut(p: string, e: LocationEntry) {
    const s = this.sizes.get(p);
    if (s?.version === e.version) return s.size;
    const size = (await this.now(p)).bytes.length;
    this.sizes.set(p, { version: e.version, size });
    this.forget(p);
    return size;
  }
  protected timeOf(p: string, e: LocationEntry) { const t = this.times.get(p); return t && t.seen === e.mtime_ms ? t.at : super.timeOf(p, e); }
  /** What was read of a file no program has open: not kept (a search through every file would keep them all). */
  private forget(p: string) { if (![...this.handles.values()].some((h) => h.path === p)) this.got.delete(p); }

  // ---- open files
  private handle(h: number): Handle { const x = this.handles.get(h); if (!x) throw new FsError("ESTALE", "that file was open in an earlier turn"); return x; }
  private hold(path: string, write: boolean) { const h = ++handleIds; this.handles.set(h, { path, write, wrote: false }); if (write && this.cutting) this.doubt.add(path); return { h }; }
  private writers(p: string) { return [...this.handles.values()].some((h) => h.write && !h.gone && h.path === p); }
  private async open(p: string, write: boolean, trunc: boolean) {
    if (write) { await this.openw(p, false, trunc, false); if (trunc) this.anew(p); return this.hold(p, true); }
    const s = await this.stat(p);
    if (s.kind === "folder") throw new FsError("EISDIR", `${p} is a folder`);
    this.fits(p, s.size);
    return this.hold(p, false);
  }
  private change(h: Handle, to: (old: Uint8Array) => Uint8Array) {
    if (!h.write) throw new FsError("EBADF", `${h.path} isn't open for writing`);
    h.wrote = true;
    if (h.gone) { this.saves(h.path, h.gone.length); h.gone = to(h.gone); return; }
    this.mustWriteFile(h.path);
    const k = this.kept.get(h.path);
    if (!k) throw new FsError("ESTALE", `${h.path} was replaced`);
    this.keep(h.path, to(k.bytes), k.was);
    this.wait(h.path, false);
  }
  private put(h: Handle, pos: number, b: Uint8Array) {
    this.saves(h.path, pos + b.length);
    this.change(h, (old) => { const out = new Uint8Array(Math.max(old.length, pos + b.length)); out.set(old); out.set(b, pos); return out; });
  }
  private resize(h: Handle, size: number) {
    this.saves(h.path, size);
    this.change(h, (old) => { const out = new Uint8Array(size); out.set(old.subarray(0, size)); return out; });
    if (!size && !h.gone) this.anew(h.path);
  }
  private close(n: number) {
    const h = this.handles.get(n);
    if (!h) return;
    this.handles.delete(n);
    if (h.gone) return;
    if (h.write && !this.writers(h.path)) { if (this.kept.get(h.path)?.dirty) this.wait(h.path, true); else this.drop(h.path); }
    this.forget(h.path);
  }

  // ---- saving
  private inLine<T>(f: () => Promise<T>): Promise<T> { const r = this.line.then(f); this.line = r.catch(() => {}); return r; }
  /** Saved in a moment (`on`), or not while it is written on. */
  private wait(p: string, on: boolean) {
    clearTimeout(this.due.get(p));
    this.due.delete(p);
    if (on) this.due.set(p, setTimeout(() => void this.saved(p), this.settleMs));
  }
  private saved(p: string, strict = false): Promise<void> {
    const r = this.inLine(() => this.save1(p, strict));
    if (!strict) r.catch(() => {});
    return r;
  }
  private async save1(p: string, strict: boolean): Promise<void> {
    this.wait(p, false);
    const k = this.kept.get(p);
    if (!k) return;
    if (k.dirty && !(k.was && same(k.was.bytes, k.bytes))) {
      const half = this.doubt.has(p);
      const s = half && k.was ? { ok: false, why: "a turn was stopped while it was being written" } : await this.o.save(this.there(p), k.bytes, k.was?.sha256 ?? null).catch((e) => ({ ok: false, shown: p, why: String(e?.message ?? e) }));
      if (!s.ok) {
        if (strict) throw new FsError("ESTALE", `${p} isn't saved: ${s.why}`);
        return this.beside(p, k, s.why ?? "", half);
      }
      if (half && !this.writers(p)) this.told(`${nameOf(this.there(p))} may be unfinished: a turn was stopped while it was being written.`);
      const sha = await sha256(k.bytes);
      if (!k.was || this.mine.has(p)) this.mine.set(p, sha);
      this.seen.set(p, sha);
      this.fresh();
      const e = await this.entry(p).catch(() => null), now = this.kept.get(p);
      if (e) this.times.set(p, { seen: e.mtime_ms, at: k.at });
      // (written on meanwhile: that is a change of what was just saved)
      if (now) { now.was = { bytes: k.bytes, sha256: sha }; if (now.rev === k.rev) now.dirty = false; }
    } else k.dirty = false;
    this.drop(p);
  }
  /** Kept no longer, once it is saved and nobody writes it. */
  private drop(p: string) { if (this.kept.get(p)?.dirty || this.writers(p)) return; this.kept.delete(p); this.doubt.delete(p); }
  /** Not kept here any more: programs that have it open go on with what it had. */
  private cut(p: string) {
    const k = this.kept.get(p);
    for (const h of this.handles.values()) if (h.path === p && !h.gone) h.gone = k?.bytes ?? new Uint8Array(0);
    this.wait(p, false);
    this.kept.delete(p);
    this.fids.delete(p);
    this.doubt.delete(p);
  }
  /** What was written of a file that couldn't be saved over the one that is there now: a file of its own. */
  private async beside(p: string, k: Kept, why: string, half = false): Promise<void> {
    // (written on since it was to be saved: that too)
    k = this.kept.get(p) ?? k;
    const writing = [...this.handles.values()].filter((h) => h.write && !h.gone && h.path === p);
    this.cut(p);
    this.fresh();
    // (programs that read what was written know the version it came from, not the one that is there now)
    this.seen.set(p, k.was?.sha256 ?? "");
    const q = this.there(p), dir = parentOf(q), [base, ext] = splitExt(nameOf(q));
    let as: string | undefined;
    // (written again with all that is in the file beside it already: that one, not one more each time)
    const had = this.asides.get(p), sha = await sha256(k.bytes), over = !!had && (had.n >= BESIDE_MAX || holds(k.bytes, had.bytes)) && (await this.o.save(had.as, k.bytes, had.sha).catch(() => ({ ok: false }))).ok;
    if (over) as = had!.as;
    else try {
      const names = new Set((await this.o.location()!.list(dir)).map((e) => e.path));
      as = freePath(dir, `${base} (from Linux)`, ext, (x) => names.has(x));
      if (as && !(await this.o.save(as, k.bytes, null)).ok) as = undefined;
    } catch { as = undefined; }
    if (as) {
      this.asides.set(p, { as, bytes: k.bytes, sha, n: (had?.n ?? 0) + (over ? 0 : 1) });
      this.goOn(writing, MY_FILES_AT + as, k.bytes, sha);
    }
    this.fresh();
    if (over) return;
    this.told(as && half ? `${nameOf(q)} is as it was: a turn was stopped while it was being written. What was written, maybe not all of it, is ${nameOf(as)}.` : as ? `${nameOf(q)} was changed while the agent wrote it: that is kept, and what the agent wrote is ${nameOf(as)}.` : `What the agent wrote to ${nameOf(q)} isn't saved: ${why}.`);
  }

  /** Programs still writing a file that went beside, as `bytes`, go on writing that one, with what they wrote meanwhile. */
  private goOn(writing: Handle[], p: string, bytes: Uint8Array, sha: string) {
    const was = { bytes, sha256: sha };
    for (const h of writing) {
      const now = h.gone!, open = [...this.handles.values()].includes(h);
      if (now === bytes && !open) continue;
      h.gone = undefined;
      h.path = p;
      if (!this.kept.has(p)) this.kept.set(p, { bytes, rev: 1, dirty: false, was, at: Date.now() });
      if (now !== bytes) this.keep(p, now, was);
    }
    if (this.kept.has(p)) { if (this.kept.get(p)!.dirty) this.wait(p, !this.writers(p)); else this.drop(p); }
  }

  // ---- folders, and names
  private async makeFolder(p: string) {
    this.mustWrite(p);
    if (await this.statOrNull(p)) throw new FsError("EEXIST", `${p} is there already`);
    await this.needFolder(parentOf(p));
    await this.o.location()!.mkdir(this.there(p));
    this.made.add(p);
    this.fresh();
  }
  private async take(p: string) {
    this.mustWrite(p);
    const k = this.kept.get(p), sha = this.mine.get(p), loc = this.o.location()!;
    if (k?.was === null) return this.cut(p);
    if (this.made.has(p)) {
      if ((await this.list(p)).length) throw new FsError("ENOTEMPTY", `${p} isn't empty`);
      await loc.trash(this.there(p));
      this.made.delete(p);
    } else {
      if (sha === undefined) { await this.stat(p); throw this.theirs(p, "remove"); }
      await loc.trash(this.there(p), { sha256: sha }).catch(() => { throw this.theirs(p, "remove"); });
      this.mine.delete(p);
      this.cut(p);
    }
    this.fresh();
  }
  private async move(from: string, to: string) {
    this.mustWriteFile(from);
    this.mustWriteFile(to);
    if (from === to) return;
    const k = this.kept.get(from), sha = this.mine.get(from), loc = this.o.location()!;
    if (k?.was !== null && sha === undefined) { await this.stat(from); throw this.theirs(from, "rename"); }
    const there = await this.before(to), bytes = (await this.now(from)).bytes;
    if (!there && !k) {
      await loc.rename(this.there(from), this.there(to), { sha256: sha! }).catch(() => { throw this.theirs(from, "rename"); });
      this.mine.set(to, sha!);
      this.seen.set(to, sha!);
    } else {
      // (whoever had the old file open goes on with it, and whoever has this one open goes on under its new name)
      const was = there?.was ?? null;
      this.cut(to);
      this.keep(to, bytes, was);
      this.anew(to);
      if (this.doubt.has(from) && this.writers(from)) this.doubt.add(to);
      for (const h of this.handles.values()) if (h.path === from && !h.gone) h.path = to;
      this.kept.delete(from);
      this.wait(from, false);
      this.wait(to, !this.writers(to));
      if (sha !== undefined) await loc.trash(this.there(from), { sha256: sha }).catch(() => {});
    }
    this.fids.delete(from);
    this.mine.delete(from);
    this.doubt.delete(from);
    this.times.delete(from);
    this.seen.delete(from);
    this.fresh();
  }
}
