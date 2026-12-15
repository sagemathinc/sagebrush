// The file channel's page side (design-term-3b2 r1 §4): the handler that answers a worker's mediated file operations
// (web/shims/fs.ts) over a FilePort, with each operation's exact request shape.  A Terminal command's run serves it
// (web/shell/term-bridge.ts, through ShellRun.commandPort), and so does a notebook's port onto a cocalc.ai project's
// files (web/project/project-port.ts).  Moved from term-bridge.ts unchanged, so both load it without the other.
import { ProtocolError, CAP, PATH_MAX, type Header, type Handled } from "../term-sync";
import type { CommandPort } from "./host";

const utf8 = (s: string) => new TextEncoder().encode(s).length;

// ------------------------------------------------------------------ the operations' exact shapes (r1 §4.1)

const str = (x: unknown): x is string => typeof x === "string";
const nat = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
const bool = (x: unknown): x is boolean => typeof x === "boolean";
const pathOk = (x: unknown) => str(x) && x.startsWith("/") && utf8(x) <= PATH_MAX;
const fidOk = (x: unknown) => str(x) && x.length > 0 && x.length <= 128;
export const keys = (a: object, k: string[]) => Object.keys(a).length === k.length && Object.keys(a).every((x) => k.includes(x));
/** Whether a header is exactly one of the worker's operations (web/shims/fs.ts), its fields in range. */
export function headerOk(h: Header): boolean {
  const a = h.args as any;
  if (!a || typeof a !== "object" || Array.isArray(a)) return false;
  const body = h.length !== undefined;
  if (body !== (h.op === "write")) return false;
  switch (h.op) {
    case "stat":
    case "list":
    case "open":
      return keys(a, ["path"]) && pathOk(a.path);
    case "read":
      return keys(a, ["path", "fid", "pos", "max"]) && pathOk(a.path) && fidOk(a.fid) && nat(a.pos) && nat(a.max) && a.max <= CAP;
    case "openw":
      return keys(a, ["path", "create", "trunc", "excl"]) && pathOk(a.path) && bool(a.create) && bool(a.trunc) && bool(a.excl);
    case "access":
      return keys(a, ["path", "write"]) && pathOk(a.path) && a.write === true;
    case "mkdir":
      return keys(a, ["path", "recursive"]) && pathOk(a.path) && bool(a.recursive);
    case "remove":
      return keys(a, ["path", "folder", "recursive"]) && pathOk(a.path) && (a.folder === null || bool(a.folder)) && bool(a.recursive);
    case "rename":
      return keys(a, ["from", "to"]) && pathOk(a.from) && pathOk(a.to);
    case "write":
      if (!nat(h.length) || h.length > CAP || !pathOk(a.path)) return false;
      if (a.mode === "replace") return keys(a, ["path", "mode"]);
      if (a.mode === "append") return keys(a, ["path", "mode"]) || (keys(a, ["path", "fid", "mode"]) && fidOk(a.fid));
      if (a.mode === "at") return keys(a, ["path", "fid", "mode", "rev", "pos"]) && fidOk(a.fid) && nat(a.rev) && nat(a.pos) && a.pos + h.length <= Number.MAX_SAFE_INTEGER;
      return false;
  }
  return false;
}

// ------------------------------------------------------------------ one command's file channel (r1 §4)

/** What the file channel's handler uses of a run: a Terminal command's CommandPort, or a notebook's port onto a
 * cocalc.ai project's files (web/project/project-port.ts). */
export type FilePort = Pick<CommandPort, "live" | "turn" | "canon" | "check" | "mutating" | "readCapped" | "commit" | "mkdir" | "rm" | "mv" | "flush" | "list" | "refuse" | "over" | "limits" | "ledger"> & {
  // (fresh: not from a cache that may lag the file, as a project's listing does; a workspace's stat always is)
  ws(): { stat(p: string, o: { admit: CommandPort["check"]; fresh?: boolean }): Promise<unknown> };
  /** whether ws().stat answers "/" too (its folder's time, web/project/project-port.ts): else "/" is a folder, time 0 */
  statsRoot?: boolean;
  // (a port that tracks refused saves: a read of p begins; the clear it returns is called by the read's `taken`, once
  // the worker has p's content)
  seen?(p: string): () => void;
};

type Slot = { fid: string; rev: number; bytes: Uint8Array };
type Entry = { kind: string; fid?: string; rev?: number; size?: number; updated?: number; path?: string };

/** The read slots' bounds: the files read last, at most HELD_FILES of them and HELD_BYTES in all (the newest always
 * kept, whatever its size), so files open at once don't evict each other (#5377), and no more is held than one file
 * at the read bounds (64 MB: a project file's, and bash.read_bytes's default). */
export const HELD_FILES = 16;
export const HELD_BYTES = 64 * 2 ** 20;

/** The handler of one command's PageChannel, over its run's port. `inflight` counts what it has started and not finished. */
export function fileHandler(port: FilePort) {
  // (each path's slot, the least recently used first)
  const slots = new Map<string, Slot>();
  const heldBytes = () => [...slots.values()].reduce((n, s) => n + s.bytes.length, 0);
  let inflight = 0;
  const ws = () => port.ws();
  // (fresh: looked up now, not from a cached listing: what a change is decided on, as the ports' own checks are)
  const stat = async (p: string, fresh = false): Promise<Entry | undefined> => (p === "/" && !port.statsRoot ? { kind: "folder", fid: "/", rev: 0, size: 0, updated: 0 } : ((await ws().stat(p, { admit: port.check, fresh })) as any));
  // (the slots other than keep dropped, the oldest first, until they and `extra` more bytes are within the bounds)
  const trim = (keep: string, extra: number) => {
    for (const k of slots.keys()) if (k !== keep && (slots.size > HELD_FILES || heldBytes() + extra > HELD_BYTES)) slots.delete(k);
  };
  // (a data file at p, or the refusal for what is there; a notebook or board is refused in this PR, r1 §4.2)
  const dataFile = (p: string, e: Entry | undefined, missing = "ENOENT"): Entry => {
    if (!e) throw port.refuse(missing, p, missing === "EBADF" ? "the file was removed" : undefined);
    if (e.kind === "folder") throw port.refuse("EISDIR", p);
    if (e.kind !== "file") throw port.refuse("EACCES", p, "a notebook or board: open it in its editor");
    return e;
  };
  // (the path the one slot of before #5377 would hold: the file read last, unless a fetch or a write since dropped it)
  let last: string | null = null;
  // (p's entry: fresh when asked, else as the port has it.  A fresh stat that fails (a listing refused, say) falls back
  // to that, without the slots but last's, as the one slot would have it: never a read refused that it would answer)
  const look = async (p: string, fresh: boolean): Promise<[Entry | undefined, boolean]> => {
    if (fresh)
      try {
        return [await stat(p, true), true];
      } catch {
        for (const k of slots.keys()) if (k !== last) slots.delete(k);
      }
    return [await stat(p), false];
  };
  // (the bytes of the file at p, which must still be fid: p's slot if its key still holds, else one atomic read into
  // it, the oldest other slots dropped first to make room for its size, taken fresh.  A read of any slot but last's
  // checks it on a fresh stat, as fresh as the fetch it saves (#5377); a slot is dropped only when a stat shows it
  // stale, never for a refusal of another descriptor or a failed stat)
  const bytesOf = async (p: string, fid: string): Promise<{ rev: number; bytes: Uint8Array }> => {
    const others = () => slots.size > (slots.has(p) ? 1 : 0);
    let [st, fresh] = await look(p, last !== p && (slots.has(p) || others()));
    const was = slots.get(p);
    if (was && (st?.kind !== "file" || st.fid !== was.fid || (st.rev ?? 0) !== was.rev)) slots.delete(p);
    const e = dataFile(p, st, "EBADF");
    if (e.fid !== fid) throw port.refuse("EBADF", p, "the file was removed");
    let slot = slots.get(p);
    if (!slot) {
      let size = e.size ?? 0;
      if (!fresh && others()) [st, fresh] = await look(p, true);
      if (fresh) size = st?.size ?? size;
      // (no fresh size: the other slots all dropped, as the one slot was before a fetch)
      last = null;
      trim(p, fresh || !others() ? size : HELD_BYTES + 1);
      const r = await port.readCapped(p);
      if (r.entry.fid !== fid) throw port.refuse("EBADF", p, "the file was removed");
      slot = { fid, rev: r.entry.rev ?? 0, bytes: r.content };
    }
    slots.delete(p);
    slots.set(p, slot);
    trim(p, 0);
    last = p;
    return slot;
  };
  const alive = (p: string) => {
    if (!port.live()) throw port.refuse("EBADF", p, "this run has ended");
  };
  const answered = (r: { ok: unknown } | { err: { code: string; message: string } }, bytes = false): Handled =>
    "err" in r ? { error: { code: r.err.code, message: r.err.message } } : bytes ? { bytes: r.ok as Uint8Array } : { json: r.ok };

  // a write: its whole new content, from the file as it is now (append: that fid's file, or the path's; at: only on the
  // revision the descriptor holds); `null` base for a file to create
  const compose = async (p: string, a: any, body: Uint8Array | null, length: number): Promise<{ base: { fid: string; rev: number } | null; size: number; content: Uint8Array | null }> => {
    const e = await stat(p);
    if (e && e.kind === "folder") throw port.refuse("EISDIR", p);
    if (e && e.kind !== "file") throw port.refuse("EACCES", p, "a notebook or board: edit it in its editor");
    if (a.fid !== undefined && (!e || e.fid !== a.fid)) throw port.refuse("EBADF", p, "the file was removed");
    if (a.mode === "at" && (e!.rev ?? 0) !== a.rev) throw port.refuse("ECONFLICT", p);
    const base = e ? { fid: e.fid!, rev: e.rev ?? 0 } : null;
    const cur = e?.size ?? 0;
    // (no bytes at a position or the end of a file that is there change nothing: its size stays, wherever the position)
    const size = a.mode === "replace" ? length : !length && e ? cur : a.mode === "append" ? cur + length : Math.max(cur, a.pos + length);
    if (size > port.limits.write_bytes!) throw port.over("write_bytes");
    if (!body) return { base, size, content: null };
    if (a.mode === "replace" || !e) return { base, size, content: a.mode === "at" ? place(new Uint8Array(0), body, a.pos) : body };
    const now = (await bytesOf(p, e.fid!)).bytes;
    return { base, size, content: a.mode === "append" ? place(now, body, now.length) : place(now, body, a.pos) };
  };

  const handler = async (h: Header): Promise<Handled> => {
    if (!headerOk(h)) throw new ProtocolError(`a malformed ${String(h.op).slice(0, 20)} request`);
    const a = h.args as any;
    // (each path the worker names, canonical first: Trash refused, and checked at use under the lock)
    let p: string;
    try {
      p = port.canon(a.path ?? a.from);
    } catch (err) {
      const code = (err as any)?.code;
      return { error: { code: typeof code === "string" && /^E[A-Z]+$/.test(code) ? code : "EINVAL", message: String((err as Error)?.message ?? err).slice(0, 200) } };
    }
    inflight++;
    try {
      switch (h.op) {
        case "stat":
          return answered(
            await port.turn(p, async () => {
              await port.flush(p);
              const e = await stat(p);
              if (!e) throw port.refuse("ENOENT", p);
              alive(p);
              return { kind: e.kind === "folder" ? "folder" : "file", size: e.size ?? 0, mtime: e.updated ?? 0, fid: e.fid ?? "ref:" + p, rev: e.rev ?? 0 };
            }),
          );
        case "list":
          return answered(
            await port.turn(p, async () => {
              await port.flush(p);
              const names = (await port.list(p)).map((x) => x.name);
              alive(p);
              return names;
            }),
          );
        case "open":
          return answered(
            await port.turn(p, async () => {
              await port.flush(p);
              const e = dataFile(p, await stat(p));
              alive(p);
              return { fid: e.fid, rev: e.rev ?? 0, size: e.size ?? 0 };
            }),
          );
        case "read": {
          let content = false, clear: (() => void) | undefined;
          const r = answered(
            await port.turn(p, async () => {
              clear = port.seen?.(p);
              const b = (await bytesOf(p, a.fid)).bytes;
              alive(p);
              const from = Math.min(a.pos, b.length);
              const out = b.subarray(from, Math.min(b.length, from + a.max));
              content = out.length > 0 || (b.length === 0 && a.max > 0);
              return out;
            }),
            true,
          );
          // (content for Python: some bytes, or the whole of an empty file.  Counted as read only once Python has them:
          // the caller calls `taken` when the worker says so, never for an answer refused on the way (too large for its
          // request's room) or given up at a Stop (audit B2035))
          return content && "bytes" in r && clear ? { bytes: r.bytes, taken: clear } : r;
        }
        case "access":
          return answered(
            await port.turn(p, async () => {
              port.mutating(p, "open");
              const e = await stat(p);
              if (!e) throw port.refuse("ENOENT", p);
              if (e.kind !== "file" && e.kind !== "folder") throw port.refuse("EACCES", p, "a notebook or board: edit it in its editor");
              alive(p);
              return true;
            }),
          );
        case "openw":
          return answered(
            await port.turn(p, async () => {
              port.mutating(p, "open");
              await port.flush(p);
              const e = await stat(p, true);
              if (e && e.kind === "folder") throw port.refuse("EISDIR", p);
              if (e && e.kind !== "file") throw port.refuse("EACCES", p, "a notebook or board: edit it in its editor");
              if (e && a.create && a.excl) throw port.refuse("EEXIST", p);
              if (!e && !a.create) throw port.refuse("ENOENT", p);
              // (a create or a truncation, even to zero bytes, is a change: committed before the open succeeds)
              if (!e) return await port.commit(p, new Uint8Array(0), null);
              if (a.trunc && (e.size ?? 0) > 0) return await port.commit(p, new Uint8Array(0), { fid: e.fid!, rev: e.rev ?? 0 });
              return { fid: e.fid, rev: e.rev ?? 0 };
            }),
          );
        case "mkdir":
          return answered(await port.turn(p, async () => (await port.mkdir(p, a.recursive), true)));
        case "rename":
          return answered(await port.turn(p, async () => (await port.mv(p, port.canon(a.to)), true)));
        case "remove":
          return answered(
            await port.turn(p, async () => {
              const q = p;
              if (a.folder !== null) {
                port.mutating(q, a.folder ? undefined : "unlink");
                await port.flush(q);
                const e = await stat(q, true);
                if (!e) throw port.refuse("ENOENT", q);
                if (a.folder && e.kind !== "folder") throw port.refuse("ENOTDIR", q);
                if (!a.folder && e.kind === "folder") throw port.refuse("EISDIR", q);
                if (a.folder && (await port.list(q)).length) throw port.refuse("ENOTEMPTY", q, "Directory not empty");
              }
              // (rmdir: empty checked again holding the workspace's lock, with the removal)
              await port.rm(q, a.folder === null ? a.recursive : !!a.folder, a.folder === true);
              return true;
            }),
          );
        case "write": {
          // (the check before the body moves: the run's fence, the grant and write, the kind, the descriptor's identity,
          // its revision, the whole content's size, and room left in ops and written_bytes; it charges nothing)
          const pre = await port.turn(p, async () => {
            const q = p;
            port.mutating(q, "write");
            await port.flush(q);
            const c = await compose(q, a, null, h.length!);
            const used = port.ledger();
            if (used.ops + 1 > port.limits.ops!) throw port.over("ops");
            if (used.written_bytes + c.size > port.limits.written_bytes!) throw port.over("written_bytes");
            return true;
          });
          if ("err" in pre) return answered(pre);
          // (the commit, when the body is in: its own turn, everything checked again on the file as it is then, the one
          // locked charge in port.commit; lost to a change meanwhile, ECONFLICT, never tried again)
          return {
            admit: async (body: Uint8Array) => {
              inflight++;
              try {
                if (body.length !== h.length) throw new ProtocolError("a body of another length than its header's");
                return answered(
                  await port.turn(p, async () => {
                    const q = p;
                    port.mutating(q, "write");
                    const c = await compose(q, a, body, body.length);
                    // (an empty write at a position or the end of a file that is there, checked as any other (the
                    // descriptor's file and revision): nothing committed, so its revision stays and no other descriptor
                    // of it goes stale, as os.write(fd, b"") on a file)
                    if (!body.length && a.mode !== "replace" && c.base) return { fid: c.base.fid, rev: c.base.rev, size: c.size };
                    const at = await port.commit(q, c.content!, c.base);
                    slots.delete(q);
                    if (last === q) last = null;
                    return { fid: at.fid, rev: at.rev, size: c.content!.length };
                  }),
                ) as any;
              } finally {
                inflight--;
              }
            },
          };
        }
      }
      throw new ProtocolError("an unknown operation");
    } finally {
      inflight--;
    }
  };
  return {
    handler,
    /** nothing this handler started is still running */
    quiet: () => inflight === 0,
    /** (r1 §2.2 step 10) drop the slots */
    drop: () => slots.clear(),
    /** (tests) the slots' size in all */
    held: heldBytes,
  };
}

// `body` written into `base` at `at` (a gap is zeros), as a new array
function place(base: Uint8Array, body: Uint8Array, at: number): Uint8Array {
  const out = new Uint8Array(Math.max(base.length, at + body.length));
  out.set(base);
  out.set(body, at);
  return out;
}
