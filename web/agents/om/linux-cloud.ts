// My files inside Linux in the tab (Claude and Codex in the browser), at /cloud: /cloud/My files/x there is browser:/x. The
// frame mounts a file system there (web/cloud/linux/src/frame-client.js) whose every operation is asked of this page
// (web/workspace/agent-frame-host.ts, which answers only while a turn runs), and answered here, as py-cloud.ts answers
// Python's, within what the person lets the chats at work do.
//
// A run of Python ends soon and is saved then; a turn can be long, and what a program wrote is another tool's to read next
// (a build of the .tex it just changed). So a file is saved once the programs writing it have closed it (a moment later:
// many write a file beside and then rename it over the old one, which is one save), at its fsync, and before the page
// answers a tool (flush()). And the person may change it at any time. So that nobody's text is lost by that:
//   - A text being written (Text) has the version it was made from (`was`), and is saved over that one only. If another is
//     there by then, it goes beside it under a free name, the person is told, and the programs that have it open go on with
//     it there; the name is the person's version's again (beside()).
//   - A file written anew goes over the version programs here know (`seen`: the one they last read or wrote), whatever is
//     there when it is opened; so does one written in place where it had something before (overwritten()). Added to at its
//     end, it goes over what is there: nothing of that is gone (`blind`: and nobody here has read it yet).
//   - A text that was complete stays, while the next one is being written, until it is saved or that one is complete
//     (`done`): a program that is stopped in the middle takes only its own text with it.
//   - An open file is its text, not its name: it goes along with a renaming, and keeps what it had when the name is given to
//     another file, or removed (cut()).
//   - A turn that is stopped while another goes on: its programs are ended, maybe in the middle of a file, and nothing
//     says whose an open file is. So one that is being written as a turn is stopped replaces nothing: what was written is
//     saved beside the file, and the person is told (stopping()).
//   - What this agent made in this turn may be renamed, and removed (to the Trash); nothing that was there before.
//   - A listing or a file is read again once anything in My files changed (fresh()).
// (Which program reads or writes isn't known here: `seen` is one for all of them, in the order they did.)
import type { LocationEntry } from "../../workspace/locations";
import { freePath, kindOf, splitExt } from "../../workspace/paths";
import { CLOUD_ROOT, MY_FILES_AT } from "../../workspace/cloud-at";
import { FsError, nameOf, parentOf, PyCloud, same, type Got, type Kept, type PyCloudOptions } from "./py-cloud";

export type LinuxAnswer = { value: unknown } | { bytes: Uint8Array } | { code: string; message: string };
/** A file's text while programs write it, and until it is saved. */
type Text = Kept & {
  /** when it was last written on (LinuxCloud.clock): what was read later isn't in it */
  n?: number;
  /** it was added to a version that nobody here has read, while they knew an older one */
  blind?: boolean;
  /** it was being written as a turn was stopped: maybe not all of it is there */
  half?: boolean;
  /** one of the programs writing it has closed it, another hasn't */
  part?: boolean;
  /** what the file was when it was last complete, not saved yet: it is being written again since */
  done?: Text;
};
type Handle = {
  path: string; write: boolean;
  /** it changed the text since that was last saved (or emptied it, or made it): the text isn't complete before it is closed */
  wrote: boolean;
  /** the version it began to read ("": a text not saved yet) */
  sha?: string;
  /** what it read last: the person may remove the file while it is read */
  had?: Uint8Array;
  /** it was open to write as a turn was stopped */
  doubt?: boolean;
  /** its name is another file's since, or nobody's: its text, with whoever else had it open */
  gone?: { bytes: Uint8Array };
};
/** How long after its last writer closed a file it is saved. */
const SETTLE_MS = 400;
const STOPPED = "a turn was stopped while it was being written";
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
  declare protected kept: Map<string, Text>;
  private handles = new Map<number, Handle>();
  /** files this turn made and saved: the sha256 they were saved with, and when they were last written on */
  private mine = new Map<string, { sha: string; n: number }>();
  /** a saved file's time as its writer saw it, for as long as the file is that one (`seen`: its time in My files) */
  private times = new Map<string, { seen: number; at: number }>();
  /** the versions of a file that programs read, or wrote, the last of them last: one written anew goes over that one only */
  private seen = new Map<string, { sha: string; n: number }[]>();
  /** counts what programs read and write */
  private clock = 0;
  /** where what couldn't be saved over a file went last, as it was saved there, and how many such files there are */
  private asides = new Map<string, { as: string; bytes: Uint8Array; sha: string; n: number }>();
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
        case "create": return { value: await this.create(a.path) };
        case "read": return { bytes: (await this.text(this.handle(a.h))).slice(a.pos, a.pos + a.max) };
        case "fstat": return { value: await this.lookAt(this.handle(a.h)) };
        case "write": this.put(this.handle(a.h), a.pos, body!); return { value: null };
        case "size": this.resize(this.handle(a.h), a.size); return { value: null };
        case "truncate": { const { h } = await this.open(a.path, true, false); try { this.resize(this.handle(h), a.size); } finally { this.close(h); } return { value: null }; }
        case "sync": await this.sync(this.handle(a.h)); return { value: null };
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
    // (again for what was written on while it was saved beside its file; once the turn is over, until nothing is left)
    for (let i = 0; i === 0 || (this.due.size && (this.over || i < 3)); i++) {
      for (const p of [...this.due.keys()]) this.saved(p);
      await this.line;
    }
  }
  /** Whether a turn is being stopped now, others going on: what is being written meanwhile may be ended in the middle. */
  stopping(on: boolean) {
    this.cutting = on;
    if (on) for (const h of this.handles.values()) if (h.write && !h.gone) { h.doubt = true; if (h.wrote) this.kept.get(h.path)!.half = true; }
  }
  /** The turn is over: what is still being written is saved as it is, but not when it was stopped (then what the file was
   *  when it was last complete is); nothing more is answered. */
  async end(stopped: boolean): Promise<void> {
    for (const [p, k] of [...this.kept]) if (k.dirty && this.busy(p)) {
      // (what a program had finished may be in it beside what another was still writing: that is kept, beside the file)
      if (stopped || k.half) this.asItWas(p, !!k.part || !stopped);
      if (this.kept.get(p)?.dirty) this.wait(p, true);
    }
    this.over = true;
    this.handles.clear();
    await this.flush();
  }

  // ---- looking
  /** What an open file has now. */
  private async text(h: Handle): Promise<Uint8Array> {
    const p = h.path;
    this.place(p); // (or the chats may not read it any more)
    if (h.gone) return h.gone.bytes;
    const k = this.kept.get(p);
    if (k) {
      h.sha = k.was?.sha256 ?? "";
      k.blind = false;
      if (h.sha) this.know(p, h.sha);
      return (h.had = k.bytes);
    }
    let g: Got;
    try { g = await this.now(p); } catch (e) { if (h.had && this.lost(e)) return h.had; throw e; }
    // (replaced, renamed or written on while it was fetched: what it is now)
    if (h.gone || h.path !== p || this.kept.has(p)) return this.text(h);
    // (one that changed while it is read counts as the version it was at first: what comes of it isn't of the new one)
    h.sha ??= g.sha256;
    if (h.sha) this.know(p, h.sha);
    return (h.had = g.bytes);
  }
  private know(p: string, sha: string) {
    const l = this.seen.get(p) ?? [];
    if (l.at(-1)?.sha !== sha) this.seen.set(p, [...l.slice(-7), { sha, n: ++this.clock }]);
  }
  /** The version programs knew, by `n` (a text written then has nothing of what was read later). */
  private known(p: string, n = Infinity): string | undefined { const l = this.seen.get(p); return l && (l.findLast((x) => x.n <= n) ?? l[0]).sha; }
  private lost(e: unknown) { return e instanceof FsError && e.code === "ENOENT"; }
  // (read again as it is now, whenever it changed)
  protected sameAs() {}
  private async look(p: string) {
    const s = await this.stat(p);
    let ro = s.kind === "file" && kindOf(p) !== "file";
    // (My files itself isn't written, but what is made in it is: Linux asks the folder's mode before it asks for that)
    if (p === MY_FILES_AT) { const loc = this.o.location()!; ro = !loc.writable() || this.o.may(loc, "/") !== "write"; }
    else try { this.mustWrite(p); } catch { ro = true; }
    return { kind: s.kind, size: s.size, mtime: s.mtime, ro };
  }
  private async lookAt(h: Handle) {
    this.place(h.path);
    const as = (b: Uint8Array) => ({ kind: "file" as const, size: b.length, mtime: Date.now(), ro: !h.write });
    if (h.gone) return as(h.gone.bytes);
    try { return await this.look(h.path); } catch (e) { if (h.had && this.lost(e)) return as(h.had); throw e; }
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
  private forget(p: string) { if (!this.openAt(p).length) this.got.delete(p); }

  // ---- open files
  private handle(h: number): Handle { const x = this.handles.get(h); if (!x) throw new FsError("ESTALE", "that file isn't open any more"); return x; }
  /** The handles whose text is the one at `p`. */
  private openAt(p: string) { return [...this.handles.values()].filter((h) => !h.gone && h.path === p); }
  private hold(path: string, write: boolean, wrote = false) {
    const h = ++handleIds, doubt = write && this.cutting;
    this.handles.set(h, { path, write, wrote, doubt });
    if (doubt && wrote) this.kept.get(path)!.half = true;
    return { h };
  }
  private writers(p: string) { return this.openAt(p).some((h) => h.write); }
  /** Whether the text at `p` is in the middle of being written. */
  private busy(p: string) { return this.openAt(p).some((h) => h.wrote); }
  private async create(p: string) {
    this.mustWriteFile(p);
    if (await this.before(p) || this.kept.has(p)) throw new FsError("EEXIST", `${p} is there already`);
    if (this.over) throw new FsError("EBADF", "that turn is over");
    this.cut(p);
    this.rewrite(p, new Uint8Array(0));
    return this.hold(p, true, true);
  }
  private async open(p: string, write: boolean, trunc: boolean) {
    if (!write) {
      const s = await this.stat(p);
      if (s.kind === "folder") throw new FsError("EISDIR", `${p} is a folder`);
      this.fits(p, s.size);
      return this.hold(p, false);
    }
    this.mustWriteFile(p);
    const b = this.kept.has(p) ? null : await this.before(p);
    if (this.over) throw new FsError("EBADF", "that turn is over");
    if (!this.kept.has(p)) {
      if (!b) throw new FsError("ENOENT", `${p}: no such file`);
      const known = this.known(p);
      this.kept.set(p, { bytes: b.was!.bytes, rev: b.s.rev, dirty: false, was: b.was, at: b.s.mtime, blind: known !== undefined && known !== b.was!.sha256 });
    }
    if (trunc) {
      this.begin(p);
      this.rewrite(p, new Uint8Array(0));
      this.overwritten(p);
      // (nothing is left of what a stopped turn wrote)
      if (!this.busy(p)) this.kept.get(p)!.half = false;
    }
    return this.hold(p, true, trunc);
  }
  private rewrite(p: string, bytes: Uint8Array) { this.keep(p, bytes, null); this.kept.get(p)!.n = ++this.clock; }
  /** The text at `p` is going to change: if it was complete, and isn't saved yet, that stays until it is. */
  private begin(p: string) {
    const k = this.kept.get(p)!;
    if (k.dirty && !k.half && !this.busy(p)) k.done = { ...k, done: undefined };
  }
  /** The text at `p` was being written by a program that was stopped: the file is what it was when it was last complete, and
   *  what was written goes beside it (`keep`). (One that is only being made stays: there is nothing else.) */
  private asItWas(p: string, keep: boolean) {
    const k = this.kept.get(p)!;
    if (keep && !k.was && !k.done) { k.half = true; return; }
    this.wait(p, false);
    if (!k.was && !k.done) return this.cut(p);
    this.kept.set(p, k.done ?? { ...k, bytes: k.was!.bytes, rev: k.rev + 1, dirty: false, half: false, part: false });
    if (k.done) this.wait(p, true); else this.drop(p);
    if (keep && !(k.was && same(k.was.bytes, k.bytes))) void this.inLine(async () => this.beside(p, k, await sha256(k.bytes), STOPPED, true)).catch(() => {});
  }
  /** Something the file at `p` had is written over, or all of it: that goes over the version programs here know. */
  private overwritten(p: string) {
    const k = this.kept.get(p)!, sha = this.known(p);
    if (k.was && sha !== undefined && k.was.sha256 !== sha && (k.blind || !k.bytes.length)) k.was = { bytes: k.was.bytes, sha256: sha };
    if (!k.bytes.length) k.blind = false;
  }
  private change(h: Handle, to: (old: Uint8Array) => Uint8Array, from: number) {
    if (!h.write) throw new FsError("EBADF", `${h.path} isn't open for writing`);
    if (h.gone) { this.saves(h.path, h.gone.bytes.length); h.gone.bytes = to(h.gone.bytes); return; }
    const p = h.path;
    this.mustWriteFile(p);
    const old = this.kept.get(p);
    if (!old) throw new FsError("ESTALE", `${p} was replaced`);
    const next = to(old.bytes);
    this.begin(p);
    this.rewrite(p, next);
    h.wrote = true;
    if (h.doubt) this.kept.get(p)!.half = true;
    if (from < old.bytes.length) this.overwritten(p);
    if (!this.kept.get(p)!.done) this.wait(p, false);
  }
  private put(h: Handle, pos: number, b: Uint8Array) {
    this.saves(h.path, pos + b.length);
    if (b.length) this.change(h, (old) => { const out = new Uint8Array(Math.max(old.length, pos + b.length)); out.set(old); out.set(b, pos); return out; }, pos);
  }
  private resize(h: Handle, size: number) {
    this.saves(h.path, size);
    this.change(h, (old) => { const out = new Uint8Array(size); out.set(old.subarray(0, size)); return out; }, size);
  }
  private close(n: number) {
    const h = this.handles.get(n);
    if (!h) return;
    this.handles.delete(n);
    if (h.gone) return;
    const p = h.path, k = this.kept.get(p);
    if (h.write && k) {
      if (this.busy(p)) k.part ||= h.wrote;
      // (complete: what it was before isn't needed, unless that goes over another version than this)
      else if (k.dirty && k.half) { this.asItWas(p, true); if (this.kept.get(p)?.dirty) this.wait(p, true); }
      else if (k.dirty) { k.part = false; if (k.done?.was === k.was) k.done = undefined; this.wait(p, true); }
      else this.drop(p);
    }
    this.forget(p);
  }

  // ---- saving
  private inLine<T>(f: () => Promise<T>): Promise<T> { const r = this.line.then(f); this.line = r.catch(() => {}); return r; }
  /** Saved in a moment (`on`), or not while it is written on. */
  private wait(p: string, on: boolean) {
    clearTimeout(this.due.get(p));
    this.due.delete(p);
    if (on) this.due.set(p, setTimeout(() => this.saved(p), this.settleMs));
  }
  private saved(p: string) { void this.inLine(() => this.save1(p, false)).catch(() => {}); }
  /** (the name it has when its turn comes: it may have gone beside its file just before) */
  private sync(h: Handle) { return this.inLine(async () => { if (h.write && !h.gone) await this.save1(h.path, true); }); }
  private async save1(p: string, strict: boolean): Promise<void> {
    this.wait(p, false);
    // (what was complete first: what is written since is of that one, or goes over another version)
    const done = strict ? undefined : this.kept.get(p)?.done;
    if (done) p = await this.settle(p, done, false);
    const k = this.kept.get(p);
    if (k?.dirty && (strict || !this.busy(p))) p = await this.settle(p, k, strict);
    // (at an fsync it is complete, until it is written on)
    if (strict && !this.kept.get(p)?.dirty) for (const h of this.openAt(p)) h.wrote = false;
    this.drop(p);
  }
  /** `t`, a text of the file at `p`, saved over the version it was made from, or else beside it; where it is then. */
  private async settle(p: string, t: Text, strict: boolean): Promise<string> {
    const half = !!t.half && !!t.was, sha = await sha256(t.bytes); // (at an fsync: a complete one has nothing half)
    if (!(t.was && same(t.was.bytes, t.bytes))) {
      const s = half ? { ok: false, why: STOPPED } : await this.o.save(this.there(p), t.bytes, t.was?.sha256 ?? null).catch((e) => ({ ok: false, why: String(e?.message ?? e) }));
      if (!s.ok) {
        if (strict) throw new FsError("ESTALE", `${p} isn't saved: ${s.why}`);
        return this.beside(p, t, sha, s.why ?? "");
      }
      if (t.half) this.told(`${nameOf(this.there(p))} may be unfinished: a turn was stopped while it was being written.`);
      if (!t.was || this.mine.has(p)) this.mine.set(p, { sha, n: t.n ?? 0 });
      for (const a of this.asides.values()) if (MY_FILES_AT + a.as === p) { a.bytes = t.bytes; a.sha = sha; }
    }
    this.goOn(p, p, t, sha);
    this.fresh();
    const e = await this.entry(p).catch(() => null);
    if (e) this.times.set(p, { seen: e.mtime_ms, at: t.at });
    return p;
  }
  /** `t` is saved, at `to`: what was written on since is a change of that, there; and who has it open goes on there. */
  private goOn(p: string, to: string, t: Text, sha: string) {
    const now = this.kept.get(p), was = { bytes: t.bytes, sha256: sha }, had = t.was?.sha256 ?? "";
    // (who read what it was made from, or it before it was saved, knows this one; unless nobody has read all of it)
    if (!t.blind || to !== p) {
      if (to === p) for (const x of this.seen.get(p) ?? []) if (x.sha === had) x.sha = sha;
      this.know(to, sha);
    }
    if (!now) return;
    const on = (x: Text) => x.rev !== t.rev, of = (x: Text): Text => (x.was === t.was ? { ...x, was, dirty: on(x), half: x.half && on(x), part: x.part && on(x) } : x);
    const next = { ...of(now), done: now.done && now.done.rev > t.rev ? of(now.done) : undefined };
    if (to === p) this.kept.set(p, next);
    else if (now.was === t.was) {
      this.wait(p, false);
      this.kept.delete(p);
      this.fids.delete(p);
      this.kept.set(to, next);
    } else { now.done = next.done; return; }
    for (const h of this.openAt(p)) { h.path = to; if (h.sha === had) h.sha = sha; }
    if (to !== p) { if (next.dirty) this.wait(to, true); else this.drop(to); }
  }
  /** Kept no longer, once it is saved and nobody writes it. */
  private drop(p: string) { if (!this.kept.get(p)?.dirty && !this.writers(p)) this.kept.delete(p); }
  /** Not the file at `p` any more: programs that have it open go on with what it had (`bytes`, if nobody was writing it;
   *  neither, the person took it away: with what they read of it, or it isn't open any more). */
  private cut(p: string, bytes?: Uint8Array) {
    const had = this.kept.get(p)?.bytes ?? bytes, gone = had && { bytes: had };
    for (const [n, h] of this.handles) if (!h.gone && h.path === p && !(h.gone = gone ?? (h.had && { bytes: h.had }))) this.handles.delete(n);
    this.wait(p, false);
    this.kept.delete(p);
    this.fids.delete(p);
  }
  /** A text that couldn't be saved over the file at `p`, or isn't to be (`half`): a file of its own; where. */
  private async beside(p: string, t: Text, sha: string, why: string, half = false): Promise<string> {
    this.fresh();
    const q = this.there(p), dir = parentOf(q), [name, ext] = splitExt(nameOf(q)), base = name.replace(/ \(from Linux\)( \(\d+\))?$/, "");
    const here = (x: string) => this.kept.has(MY_FILES_AT + x);
    // (written again with all that is in the file beside it already: that one, not one more each time)
    const had = this.asides.get(p), more = !!had && holds(t.bytes, had.bytes);
    const again = !!had && !here(had.as) && (more || had.n >= BESIDE_MAX);
    // (another text than that file had: who has it open keeps that)
    if (again) this.cut(MY_FILES_AT + had!.as, had!.bytes);
    const over = again && (await this.o.save(had!.as, t.bytes, had!.sha).catch(() => ({ ok: false }))).ok;
    let as: string | undefined;
    if (over) as = had!.as;
    // (a name may be taken just then: another)
    else for (let i = 0; !as && i < 3; i++) try {
      const names = new Set((await this.o.location()!.list(dir)).map((e) => e.path)), to = freePath(dir, `${base} (from Linux)`, ext, (x) => names.has(x) || here(x));
      // (who has one open that had this name before goes on with what it had)
      if (to) this.cut(MY_FILES_AT + to);
      if (to && (await this.o.save(to, t.bytes, null)).ok) as = to;
    } catch { break; }
    this.fresh();
    if (!as) {
      this.told(`What the agent wrote to ${nameOf(q)} isn't saved: ${why}.`);
      const now = this.kept.get(p);
      if (half) return p;
      if (now && now.rev !== t.rev) now.done = undefined; else this.cut(p);
      return p;
    }
    this.asides.set(p, { as, bytes: t.bytes, sha, n: (had?.n ?? 0) + (over ? 0 : 1) });
    const at = MY_FILES_AT + as;
    this.mine.set(at, { sha, n: t.n ?? 0 });
    // (programs that read what was written, or write on without a look, know that text, not the one that is there; but half
    //  a text is nobody's any more)
    if (half) this.know(at, sha); else { this.goOn(p, at, t, sha); this.know(p, sha); }
    if (half) this.told(`${nameOf(q)} is as it was: a turn was stopped while it was being written. What was written, maybe not all of it, is ${nameOf(as)}.`);
    else if (!over) this.told(`${nameOf(q)} was changed while the agent wrote it: that is kept, and what the agent wrote is ${nameOf(as)}.${(had?.n ?? 0) + 1 === BESIDE_MAX ? ` There are ${BESIDE_MAX} such files now: if it happens again, what the agent writes replaces what is in this last one.` : ""}`);
    return this.kept.has(at) ? at : p;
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
    const sha = this.mine.get(p)?.sha, loc = this.o.location()!;
    if (this.kept.get(p)?.was === null) return this.cut(p);
    if (this.made.has(p)) {
      if ((await this.list(p)).length) throw new FsError("ENOTEMPTY", `${p} isn't empty`);
      await loc.trash(this.there(p));
      this.made.delete(p);
    } else {
      if (sha === undefined) { await this.stat(p); throw this.theirs(p, "remove"); }
      const had = this.openAt(p).length ? await this.now(p) : null;
      await loc.trash(this.there(p), { sha256: sha }).catch(() => { throw this.theirs(p, "remove"); });
      this.mine.delete(p);
      this.cut(p, had?.bytes);
    }
    this.fresh();
  }
  private async move(from: string, to: string) {
    this.mustWriteFile(from);
    this.mustWriteFile(to);
    if (from === to) return;
    const own = this.mine.get(from), sha = own?.sha, loc = this.o.location()!;
    if (this.kept.get(from)?.was !== null && sha === undefined) { await this.stat(from); throw this.theirs(from, "rename"); }
    const there = await this.before(to);
    this.got.delete(from); // (as it is now)
    const text = there && !this.kept.has(from) ? await this.now(from) : null, k = this.kept.get(from), moved = !k && !text;
    // (changed since it was saved: that stays where it is, and nothing goes over the other one)
    if (sha !== undefined && ((k ? k.was?.sha256 : text?.sha256) ?? sha) !== sha) throw this.theirs(from, "rename");
    if (moved) {
      await loc.rename(this.there(from), this.there(to), { sha256: sha! }).catch(() => { throw this.theirs(from, "rename"); });
      this.mine.set(to, own!);
      this.know(to, sha!);
      this.cut(to);
      // (opened to write just then)
      const now = this.kept.get(from);
      if (now) { this.kept.set(to, now); if (now.dirty) this.wait(to, true); }
    } else {
      // (whoever had the old file open goes on with it, and whoever has this one open goes on under its new name)
      const bytes = k?.bytes ?? text!.bytes, old = this.kept.get(to), at = old ? old.was : there?.was ?? null, n = k ? k.n : own!.n, known = this.known(to, n), busy = this.busy(from);
      const was = at && known !== undefined && known !== at.sha256 ? { bytes: at.bytes, sha256: known } : at;
      this.room(to, bytes.length, from);
      this.cut(to, there?.was?.bytes);
      // (closed before it was renamed: its program went on to the end, so that is all of it)
      this.kept.set(to, { bytes, n, rev: Math.max(k?.rev ?? 1, old?.rev ?? 1) + 1, dirty: true, was, at: Date.now(), half: busy && k?.half, done: busy && k?.done ? { ...k.done, was } : undefined });
      this.wait(to, true);
    }
    for (const h of this.openAt(from)) h.path = to;
    this.wait(from, false);
    this.kept.delete(from);
    this.fids.delete(from);
    this.mine.delete(from);
    this.times.delete(from);
    if (!moved && sha !== undefined) await loc.trash(this.there(from), { sha256: sha }).catch(() => {});
    this.fresh();
  }
}
