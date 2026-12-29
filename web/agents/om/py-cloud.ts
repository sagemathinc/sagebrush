// My files inside an open model's Python (run_python, py-tools.ts), at /cloud: /cloud/My files/x there is browser:/x, read
// as Python opens it. The worker's file shim asks the page for each operation below /cloud on the channel a project's
// notebook uses (web/shims/fs.ts mediate() with roots, web/file-relay.ts), and this answers it, during one run, within
// what the person lets this chat do (`may`, asked at each operation): what the read tool can't read, Python can't.
//
// - Reads: a file's bytes at its first open in the run, at most PY_READ_MAX; each folder listed once a run. A notebook or
//   a board is its file (.ipynb, .board.json), read only.
// - Writes: kept here while the run goes on, and saved when it ends (save()), once a file however many writes made it, by
//   the file tools' rules (file-tools.ts save): a file changed meanwhile is never written over; nor is one that was there
//   by a run that its time limit cut off, which may have been in the middle of writing it.
// - Only what the run itself made is removed or renamed. The chat's own working folder isn't reached this way: its files
//   are Python's own, by relative path.
import { headerOk } from "../../shell/file-channel";
import { RELAY_STATUS, writeAnswer } from "../../file-relay";
import type { FileLocation, LocationEntry } from "../../workspace/locations";
import { CLOUD_ROOT, MY_FILES_AT } from "../../workspace/cloud-at";
import { kindOf, TRASH } from "../../workspace/paths";
import { PAGE_READ_MAX } from "./read-format";

/** The largest file Python opens there (the file channel's own bound for a read). */
export const PY_READ_MAX = 64 << 20;
/** The bytes read that are kept at once: over that, those read first are let go, and read again if they're asked for. */
export const READ_KEPT = 128 << 20;
/** What one run may write there, in all. */
export const KEPT_MAX = 64 << 20;
/** This browser's folder of mounted Cloud volumes, which agents don't change (file-tools.ts). */
const MOUNTS = "/Cloud";

export type PyCloudOptions = {
  /** this browser's files (My files) as this chat has them; null: not open to it */
  location(): FileLocation | null;
  /** what the chat may do with a path there, now */
  may(loc: FileLocation, path: string): "off" | "read" | "write";
  /** why nothing is there, when My files isn't open to the chat */
  closed(): string;
  /** the chat's own working folder ("/Agents/x 1a2b"); null: none to keep apart */
  folder: string | null;
  /** keeps what a run wrote (file-tools.ts save, by path): over the version of that sha256, or null, a new file */
  save(path: string, bytes: Uint8Array, base: string | null, signal?: AbortSignal): Promise<{ shown: string; ok: boolean; why?: string }>;
};

export class FsError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
export type Got = { bytes: Uint8Array; sha256: string };
/** A file the run opened to write: its bytes now, and the sha256 it had before (null: the run made it). */
export type Kept = { bytes: Uint8Array; rev: number; dirty: boolean; was: Got | null; at: number };
export type Stat = { kind: "file" | "folder"; size: number; mtime: number; fid: string; rev: number };

export const under = (p: string, dir: string) => p === dir || p.startsWith(dir + "/");
export const parentOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";
export const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const MB = (n: number) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
export const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
// (a file's id for Python, never one an earlier run had: a file left open since then is no longer that one)
let ids = 0;

/** One run's /cloud. Every path below is Python's ("/cloud/My files/x"). */
export class PyCloud {
  protected kept = new Map<string, Kept>();
  /** the folders the run made: there for it before a file is saved in them */
  protected made = new Set<string>();
  protected listings = new Map<string, Promise<LocationEntry[]>>();
  protected got = new Map<string, Promise<Got>>();
  private held = new Map<string, number>();
  private shas = new Map<string, string>();
  protected fids = new Map<string, string>();
  protected over = false;
  constructor(protected o: PyCloudOptions) {}

  /** One of the worker's requests, answered (always: Python waits for it). */
  async answer(m: { fileReq: { op: string; args: any; length?: number }; body?: Uint8Array | null; buffer: SharedArrayBuffer }, reply: (status: number, bytes: Uint8Array) => void = (s, b) => void writeAnswer(m.buffer, s, b)): Promise<void> {
    const json = (status: number, v: unknown) => reply(status, new TextEncoder().encode(JSON.stringify(v ?? {})));
    try {
      const h = m.fileReq;
      if (this.over) throw new FsError("EBADF", "that run of Python is over");
      if (!h || typeof h.op !== "string" || !headerOk(h as any)) throw new FsError("EINVAL", "not a file operation");
      for (const p of [h.args.path, h.args.from, h.args.to]) if (p !== undefined && !(under(p, CLOUD_ROOT) && p.slice(1).split("/").every((x: string) => x !== "" && x !== "." && x !== ".."))) throw new FsError("EACCES", `${p} isn't below ${CLOUD_ROOT}`);
      const v = await this.op(h.op, h.args, m.body ?? new Uint8Array(0));
      if (v instanceof Uint8Array) reply(RELAY_STATUS.BYTES, v); else json(RELAY_STATUS.JSON, v);
    } catch (e) {
      json(RELAY_STATUS.ERROR, { code: e instanceof FsError ? e.code : "EIO", message: String((e as Error)?.message ?? e).slice(0, 600) });
    }
  }
  /** The run is over: what it wrote, each file saved once; nothing more is answered. `cut`: its time limit ended it. */
  async save(signal?: AbortSignal, soon: <T>(p: Promise<T>, else_: T) => Promise<T> = (p) => p, cut = false): Promise<{ saved: string[]; failed: string[] }> {
    this.over = true;
    const saved: string[] = [], failed: string[] = [];
    for (const [p, k] of this.kept) {
      if (!k.dirty || (k.was && same(k.was.bytes, k.bytes))) continue;
      if (cut && k.was) { failed.push(`${p} (the run was stopped while it may have been writing it: the file is as it was)`); continue; }
      const s = await soon(this.o.save(this.there(p), k.bytes, k.was?.sha256 ?? null, signal), { shown: p, ok: false, why: "stopped before it answered: it may still be saved" });
      if (s.ok) saved.push(s.shown); else failed.push(`${s.shown} (${s.why ?? "not saved"})`);
    }
    for (const d of this.made) if (![...this.kept].some(([p, k]) => k.dirty && under(p, d))) failed.push(`${d} (an empty folder isn't kept)`);
    return { saved, failed };
  }

  protected async op(op: string, a: any, body: Uint8Array): Promise<unknown> {
    switch (op) {
      case "stat": return this.stat(a.path);
      case "list": return this.list(a.path);
      case "open": {
        const s = await this.stat(a.path);
        if (s.kind === "folder") throw new FsError("EISDIR", `${a.path} is a folder`);
        this.fits(a.path, s.size);
        return { fid: s.fid, rev: s.rev, size: s.size };
      }
      case "read": {
        if (a.fid !== this.fids.get(a.path)) throw new FsError("EBADF", `${a.path} was replaced or removed`);
        const b = (await this.now(a.path)).bytes;
        return b.subarray(a.pos, a.pos + a.max);
      }
      case "openw": return this.openw(a.path, a.create, a.trunc, a.excl);
      case "write": return this.write(a, body);
      case "access": this.mustWrite(a.path); return {};
      case "mkdir": return this.mkdir(a.path, a.recursive);
      case "remove": return this.remove(a.path, a.folder);
      case "rename": return this.rename(a.from, a.to);
    }
    throw new FsError("EINVAL", `no operation ${op}`);
  }

  protected fidOf(p: string) { let f = this.fids.get(p); if (!f) this.fids.set(p, (f = `c${++ids}`)); return f; }
  protected fits(p: string, n: number) { if (n > PY_READ_MAX) throw new FsError("EFBIG", `${p} is ${MB(n)}: files of at most ${MB(PY_READ_MAX)} are opened there`); }
  /** Its path in My files. */
  protected there(p: string) { return p.slice(MY_FILES_AT.length) || "/"; }
  /** My files, if the chat may read `p` there now. (What it may not read is as if it weren't there.) */
  protected place(p: string): FileLocation {
    const loc = this.o.location();
    if (!loc) throw new FsError("EACCES", this.o.closed());
    const q = this.there(p);
    if (!under(p, MY_FILES_AT) || under(q, TRASH) || this.o.may(loc, q) === "off") throw new FsError("ENOENT", `${p}: no such file or folder`);
    if (this.o.folder !== null && under(q, this.o.folder) && q !== this.o.folder) throw this.own(p);
    return loc;
  }
  protected own(p: string) { return new FsError("EACCES", `${p} is in your working folder: open it by its relative path there (${JSON.stringify(this.there(p).slice(this.o.folder!.length + 1) || ".")})`); }
  /** A folder's entries, once a run (one the run made: none before it). */
  protected entries(d: string): Promise<LocationEntry[]> {
    let l = this.listings.get(d);
    if (!l) {
      const loc = this.place(d);
      this.listings.set(d, (l = loc.list(this.there(d))));
      l.catch(() => this.listings.delete(d));
    }
    return l;
  }
  protected async entry(p: string): Promise<LocationEntry | null> {
    const loc = this.place(p), q = this.there(p);
    const es = await this.entries(parentOf(p)).catch((e) => { if (e instanceof FsError && e.code !== "ENOENT") throw e; return []; });
    return this.o.may(loc, q) === "off" ? null : es.find((e) => e.path === q) ?? null;
  }
  protected async stat(p: string): Promise<Stat> {
    const folder = (mtime = Date.now()): Stat => ({ kind: "folder", size: 0, mtime, fid: "d:" + p, rev: 0 });
    if (p === CLOUD_ROOT) return folder();
    const loc = this.place(p), k = this.kept.get(p);
    if (k) return { kind: "file", size: k.bytes.length, mtime: k.at, fid: this.fidOf(p), rev: k.rev };
    if (p === MY_FILES_AT || this.made.has(p)) return folder();
    const e = await this.entry(p);
    if (!e) throw new FsError("ENOENT", `${p}: no such file or folder`);
    if (e.kind === "folder") return folder(e.mtime_ms || undefined);
    // (a notebook's or a board's size: its file's, which is made to be read)
    const size = kindOf(e.path) !== "file" && loc.readOut ? await this.sizeOut(p, e) : e.size;
    return { kind: "file", size, mtime: this.timeOf(p, e), fid: this.fidOf(p), rev: 1 };
  }
  protected async sizeOut(p: string, _e: LocationEntry) { return (await this.now(p)).bytes.length; }
  protected timeOf(_p: string, e: LocationEntry) { return e.mtime_ms || Date.now(); }
  protected async statOrNull(p: string): Promise<Stat | null> {
    try { return await this.stat(p); } catch (e) { if (e instanceof FsError && e.code === "ENOENT") return null; throw e; }
  }
  protected async list(d: string): Promise<string[]> {
    if (d === CLOUD_ROOT) return this.o.location() ? [nameOf(MY_FILES_AT)] : [];
    if ((await this.stat(d)).kind !== "folder") throw new FsError("ENOTDIR", `${d} is a file`);
    if (this.there(d) === this.o.folder) throw this.own(d);
    const loc = this.place(d), names = new Set<string>();
    for (const e of await this.entries(d).catch((x) => { if (this.made.has(d)) return []; throw x; })) if (!under(e.path, TRASH) && this.o.may(loc, e.path) !== "off") names.add(nameOf(e.path));
    for (const p of [...this.kept.keys(), ...this.made]) if (parentOf(p) === d) names.add(nameOf(p));
    return [...names];
  }
  /** A file's bytes as the run has them. */
  protected async now(p: string): Promise<Got> {
    const loc = this.place(p), k = this.kept.get(p);
    if (k) return { bytes: k.bytes, sha256: "" };
    let f = this.got.get(p);
    if (!f) {
      f = (async () => {
        const e = await this.entry(p), q = this.there(p);
        if (!e || e.kind !== "file") throw new FsError("ENOENT", `${p}: no such file`);
        this.fits(p, e.size);
        const r = kindOf(q) !== "file" && loc.readOut ? { bytes: (await loc.readOut(q)).bytes, sha256: "" } : await loc.read(q);
        this.fits(p, r.bytes.length);
        this.sameAs(p, r.sha256);
        this.bound(p, r.bytes.length);
        return { bytes: r.bytes, sha256: r.sha256 };
      })();
      this.got.set(p, f);
      f.catch(() => this.got.delete(p));
    }
    return f;
  }

  /** Read again: a run never has two versions of one file. */
  protected sameAs(p: string, sha: string) {
    const was = this.shas.get(p);
    if (was !== undefined && was !== sha) throw new FsError("ESTALE", `${p} changed since this run read it`);
    this.shas.set(p, sha);
  }
  private bound(p: string, n: number) {
    this.held.set(p, n);
    let all = [...this.held.values()].reduce((a, b) => a + b, 0);
    for (const [q, m] of this.held) { if (all <= READ_KEPT || q === p) break; this.held.delete(q); this.got.delete(q); all -= m; }
  }

  protected mustWrite(p: string) {
    if (p === CLOUD_ROOT || p === MY_FILES_AT || !under(p, MY_FILES_AT)) throw new FsError("EACCES", `${p}: files are saved below ${MY_FILES_AT}`);
    const loc = this.place(p), q = this.there(p);
    if (q === this.o.folder) throw this.own(p);
    if (under(q, MOUNTS)) throw new FsError("EACCES", `${p}: agents don't change files there yet`);
    if (!loc.writable() || this.o.may(loc, q) !== "write") throw new FsError("EACCES", `${p}: this chat may read files there, not change them`);
  }
  protected mustWriteFile(p: string) {
    this.mustWrite(p);
    const kind = kindOf(this.there(p));
    if (kind !== "file") throw new FsError("EACCES", `${p}: a ${kind} isn't written this way: use the write or edit tool`);
  }
  protected async needFolder(d: string) {
    const s = await this.stat(d);
    if (s.kind !== "folder") throw new FsError("ENOTDIR", `${d} is a file`);
  }
  protected saves(p: string, n: number) { if (n > PAGE_READ_MAX) throw new FsError("EFBIG", `${p}: that would make it ${MB(n)}, over the ${MB(PAGE_READ_MAX)} saved there`); }
  /** Whether `n` bytes for `p` go with what else is written and not saved (`but`: but that file). */
  protected room(p: string, n: number, but?: string) {
    let all = n;
    for (const [q, x] of this.kept) if (q !== p && q !== but && x.dirty) all += x.bytes.length;
    if (all > KEPT_MAX) throw new FsError("ENOSPC", `${p}: ${MB(all)} written in one run, over the ${MB(KEPT_MAX)} it may`);
  }
  /** `bytes` are the file's now (kept until the run ends). */
  protected keep(p: string, bytes: Uint8Array, was: Got | null) {
    this.saves(p, bytes.length);
    this.room(p, bytes.length);
    const k = this.kept.get(p), next: Kept = { ...k, bytes, rev: (k?.rev ?? 1) + 1, dirty: true, was: k ? k.was : was, at: Date.now() };
    this.kept.set(p, next);
    return { fid: this.fidOf(p), rev: next.rev, size: bytes.length };
  }
  /** The file at `p` before the run's first write to it, or null; its folder must be there. */
  protected async before(p: string): Promise<{ s: Stat; was: Got | null } | null> {
    const s = await this.statOrNull(p);
    if (!s) { await this.needFolder(parentOf(p)); return null; }
    if (s.kind === "folder") throw new FsError("EISDIR", `${p} is a folder`);
    return { s, was: this.kept.has(p) ? this.kept.get(p)!.was : await this.now(p) };
  }
  protected async openw(p: string, create: boolean, trunc: boolean, excl: boolean) {
    this.mustWriteFile(p);
    const b = await this.before(p);
    if (b && excl) throw new FsError("EEXIST", `${p} is there already`);
    if (!b && !create) throw new FsError("ENOENT", `${p}: no such file`);
    if (!b) return this.keep(p, new Uint8Array(0), null);
    if (trunc) return this.keep(p, new Uint8Array(0), b.was);
    // (opened to add to it or change part of it: nothing to save until something is written)
    if (!this.kept.has(p)) this.kept.set(p, { bytes: b.was!.bytes, rev: b.s.rev, dirty: false, was: b.was, at: b.s.mtime });
    const k = this.kept.get(p)!;
    return { fid: this.fidOf(p), rev: k.rev, size: k.bytes.length };
  }
  protected async write(a: { path: string; mode: string; fid?: string; rev?: number; pos?: number }, body: Uint8Array) {
    const p = a.path;
    this.mustWriteFile(p);
    const b = await this.before(p);
    if (a.mode === "replace") return this.keep(p, body.slice(), b?.was ?? null);
    if (a.fid !== undefined && (!b || a.fid !== this.fids.get(p))) throw new FsError("EBADF", `${p} was replaced or removed`);
    if (!b) return this.keep(p, body.slice(), null);
    if (a.mode === "at" && a.rev !== b.s.rev) throw new FsError("ESTALE", `${p} changed since it was opened`);
    const old = (await this.now(p)).bytes, at = a.mode === "append" ? old.length : a.pos ?? 0;
    this.saves(p, at + body.length);
    const out = new Uint8Array(Math.max(old.length, at + body.length));
    out.set(old); out.set(body, at);
    return this.keep(p, out, b.was);
  }
  protected async mkdir(p: string, recursive: boolean) {
    this.mustWrite(p);
    const s = await this.statOrNull(p);
    if (s) { if (recursive && s.kind === "folder") return {}; throw new FsError("EEXIST", `${p} is there already`); }
    if (!recursive) await this.needFolder(parentOf(p));
    const add: string[] = [];
    for (let d = p; ; d = parentOf(d)) {
      const at = await this.statOrNull(d);
      if (at?.kind === "file") throw new FsError("ENOTDIR", `${d} is a file`);
      if (at) break;
      add.push(d);
    }
    for (const d of add) this.made.add(d);
    return {};
  }
  protected theirs(p: string, what: string) { return new FsError("EACCES", `${p}: a file that was there before isn't ${what}d this way; the person can, in Files`); }
  /** `folder`: what it must be (os.rmdir a folder, os.unlink a file; null: either). */
  protected async remove(p: string, folder: boolean | null = null) {
    this.mustWrite(p);
    const s = await this.stat(p);
    if (folder === true && s.kind === "file") throw new FsError("ENOTDIR", `${p} is a file`);
    if (folder === false && s.kind === "folder") throw new FsError("EISDIR", `${p} is a folder`);
    if (this.kept.get(p)?.was === null) { this.kept.delete(p); this.fids.delete(p); return {}; }
    if (this.made.has(p)) {
      if ((await this.list(p)).length) throw new FsError("ENOTEMPTY", `${p} isn't empty`);
      this.made.delete(p);
      return {};
    }
    throw this.theirs(p, "remove");
  }
  protected async rename(from: string, to: string) {
    this.mustWriteFile(from);
    this.mustWriteFile(to);
    const k = this.kept.get(from);
    if (k?.was !== null) { await this.stat(from); throw this.theirs(from, "rename"); }
    if (from === to) return {};
    const b = await this.before(to);
    this.kept.delete(from); this.fids.delete(from); this.fids.delete(to);
    this.keep(to, k!.bytes, b?.was ?? null);
    return {};
  }
}
