// The core's calls (cloud-core.ts) over any build of it: what each one sends and what comes back is the same for the .wasm
// (cloud-core-wasm.ts) and for a native one (cloud-core/src/commands.rs has the other half, for both). A build gives only `step`.
import { OLDER_DAMAGED, CoreError, MAX_FILE_BYTES, MIN_KDF, otherKey, type Bytes, type Change, type Core, type CoreErrorKind, type Fetch,
  type DiffEntry, type KeyPrint, type Less, type Lost, type Node, type PackRoom, type Repo, type Snapshot, type Staged, type StagedObject, type Trimmed } from "./cloud-core.ts";

/** What came of a step: the key to fetch, or the answer (JSON, then its bytes), or why not (both as the core says them). */
export type Step = { fetch: string } | { done: [string, ...Bytes[]] } | { refused: string };
/** One repository in a build of the core: a command and its bytes; after `fetch`, what was fetched, or nothing where it couldn't
 *  be had. The bytes that come back are the caller's own. What it throws ends the command. */
export type Machine = (input: Bytes[]) => Step | Promise<Step>;

const enc = new TextEncoder();

// Serialize calls per instance. A pending Rust future yields a key, then resumes with one complete object.
function caller(step: Machine) {
  let idle = Promise.resolve();
  return async function call<T = void>(cmd: object, fetch?: Fetch, args: Bytes[] = []) {
    const previous = idle;
    let release!: () => void;
    idle = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try {
      let is = await step([enc.encode(JSON.stringify(cmd)), ...args]);
      for (;;) {
        if ("refused" in is) throw new CoreError(JSON.parse(is.refused) as CoreErrorKind, "cloud volume");
        if ("done" in is) { const [text, ...bytes] = is.done; return { meta: JSON.parse(text) as T, bytes }; }
        const asked = is.fetch;
        try {
          // ("<key>#<a>-<b>": of that object, the bytes from a to b)
          const [, key, a, b] = /^(.*?)(?:#(\d+)-(\d+))?$/.exec(asked)!;
          is = await step([a === undefined ? await fetch!(key) : await fetch!(key, { start: Number(a), end: Number(b) })]);
        } catch (e) {
          try { await step([]); } catch {} // unwind the waiting operation, preserving the loaded index
          const status = (e as { status?: number })?.status;
          if (status === 404) throw new CoreError("MissingBlob", asked);
          // (the object ends before the part its index names)
          if (status === 416) throw new CoreError("CorruptBlob", asked);
          throw e;
        }
      }
    } finally {
      release();
    }
  };
}
type Call = ReturnType<typeof caller>;

const PART = 16 << 20;
/** A file that the memory here isn't enough for: the browser says so with a RangeError. */
const noMemory = (path: string) => (e: unknown): never => { throw e instanceof RangeError ? new CoreError("TooLarge", `${path}: not enough memory here`) : e; };
const withBytes = <T extends { objects: StagedObject[] }>({ meta, bytes }: { meta: T; bytes: Bytes[] }): T => { meta.objects.forEach((o, i) => { o.bytes = bytes[i]; }); return meta; };

function repository(call: Call, which?: KeyPrint & { known?: (older: KeyPrint[], under: number) => Promise<void> }): Repo {
  let key = which?.number ?? 1;
  const walked = new Map<string, { key: number; parent: string | undefined }>();
  return {
    get key() { return key; },
    async loadIndex(ids, fetch, head) {
      const there = head?.key_gen ?? 1;
      if (head && there !== key) throw otherKey(there, key);
      const { meta } = await call<{ before?: KeyPrint[] } | null>({ op: "loadIndex", ids, ...(head?.snapshot && key > 1 ? { newest: head.snapshot } : {}) }, fetch);
      if (meta?.before?.length) await which?.known?.(meta.before, key);
    },
    async turn(next, was, newest, fetch) {
      // (every older snapshot, as far back as they are kept, or to those that are under an older key already. Only one that is no
      //  longer there ends it: one that comes damaged, or doesn't come, stops the turn, which is tried again, as it and those
      //  before it would be left out of the list for good. What was read stays known for that)
      const snapshots: string[] = [];
      for (let id = newest?.id; id; ) {
        snapshots.push(id);
        let is = walked.get(id);
        if (!is) try {
          const { meta } = await call<Snapshot>({ op: "snapshot", id }, fetch);
          walked.set(id, (is = { key: meta.key ?? 1, parent: meta.parent }));
        } catch (e) {
          if (e instanceof CoreError && e.kind === "MissingBlob") break;
          if (e instanceof CoreError && e.kind === "CorruptBlob") throw new CoreError("CorruptBlob", OLDER_DAMAGED);
          throw e;
        }
        if (is.key < key) break;
        id = is.parent;
      }
      await call({ op: "turn", number: next.number, print: next.print, was, snapshots }, undefined, [next.key]);
      key = next.number;
    },
    async mergeIndex(ids, fetch) { return (await call({ op: "mergeIndex", ids }, fetch)).bytes[0]; },
    async snapshot(id, fetch) { return (await call<Snapshot>({ op: "snapshot", id }, fetch)).meta; },
    async list({ id }, dir, fetch) {
      const { meta } = await call<Node[]>({ op: "list", id, dir }, fetch);
      return meta.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    },
    async node({ id }, path, fetch) { return (await call<Node | null>({ op: "node", id, path }, fetch)).meta; },
    async read({ id }, path, fetch) {
      try { return (await call({ op: "read", id, path }, fetch)).bytes[0]; } catch (e) { if (!(e instanceof CoreError && e.kind === "TooLarge")) throw e; }
      // (over MAX_FILE_BYTES: a part at a time, put together here)
      const { meta: pieces } = await call<{ id: string; bytes: number }[]>({ op: "pieces", id, path }, fetch);
      try {
        const out = new Uint8Array(pieces.reduce((n, p) => n + p.bytes, 0));
        for (let i = 0, at = 0; i < pieces.length; i += 16) {
          const [part] = (await call({ op: "part", ids: pieces.slice(i, i + 16).map((p) => p.id) }, fetch)).bytes;
          out.set(part, at);
          at += part.length;
        }
        return out;
      } catch (e) { return noMemory(path)(e); }
    },
    async holds({ id }, path, bytes, fetch) {
      if (bytes.length > MAX_FILE_BYTES) {
        const is = (await call<Node | null>({ op: "node", id, path }, fetch)).meta;
        if (is?.type !== "file" || is.size !== bytes.length) return false;
        let at = 0;
        for (const p of (await call<{ id: string; bytes: number }[]>({ op: "pieces", id, path }, fetch)).meta) {
          const sha = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes.subarray(at, (at += p.bytes)) as BufferSource));
          if (Array.from(sha, (b) => b.toString(16).padStart(2, "0")).join("") !== p.id) return false;
        }
        return true;
      }
      return (await call<boolean>({ op: "holds", id, path }, fetch, [bytes])).meta;
    },
    async packs({ id }, path, fetch) { return (await call<{ id: string; bytes: number }[] | null>({ op: "packs", id, path }, fetch)).meta; },
    async diff(base, head, fetch) {
      const { meta } = await call<DiffEntry[]>({ op: "diff", base: base?.id, head: head.id }, fetch);
      return meta.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    },
    parts: {
      async add(part) { return withBytes(await call<{ ids: string[]; objects: StagedObject[] }>({ op: "add" }, undefined, [part])); },
      async step(head) { return withBytes(await call<Staged>({ op: "step", head })); },
      async letGo() { await call({ op: "letGo" }); },
      async missing(ids) { return (await call<number[]>({ op: "missing", ids })).meta; },
      async pieces({ id }, path, fetch) { return (await call<{ id: string; bytes: number }[]>({ op: "pieces", id, path }, fetch)).meta; },
      async part(ids, fetch) { return (await call({ op: "part", ids }, fetch)).bytes[0]; },
    },
    async tables(fetch) { return (await call<{ id: string; from: number; bytes: number }[]>({ op: "tables" }, fetch)).meta; },
    async ends(packs) { return (await call<string[]>({ op: "ends", ids: packs.map((p) => p.id) }, undefined, packs.map((p) => p.end))).meta; },
    async look(ids, fetch) { return (await call<PackRoom[]>({ op: "look", ids }, fetch)).meta; },
    async less(of, other, fetch) { return (await call<Less>({ op: "less", of, other }, fetch)).meta; },
    async lost(go, newest, oldest, fetch) { return (await call<Lost[]>({ op: "lost", go, newest, oldest }, fetch)).meta; },
    async trim(stays, fetch, { rewrite = [], ...opts }) { return withBytes(await call<Trimmed>({ op: "trim", stays, rewrite, ...opts }, fetch)); },
    async edit(base, changes, fetch, opts) {
      const args: Bytes[] = [], first: StagedObject[] = [];
      // (the last change per path wins: superseded ones are never sent, so they can't refuse the batch.  A final delete
      //  of a path this batch wrote first goes with an empty write of that path just before it: the core then knows the
      //  delete only undoes the batch's own file, and over a directory leaves the directory, as the stand-in does, #13581.
      //  That write is superseded there, never applied, so it can't refuse the batch either.
      //  A `folder` is beside a file's change of the same path)
      const key = (c: Change) => (c.folder === undefined ? c.path : c.path + "/"), last = new Map(changes.map((c, i) => [key(c), i]));
      const wroteBefore = new Set(changes.filter((c, i) => (c.bytes !== null || c.from !== undefined || c.pieces || c.link !== undefined) && last.get(key(c)) !== i).map((c) => c.path));
      // (a file over MAX_FILE_BYTES a part at a time, in the same push: what is sealed of it comes back at once. Every row is made,
      //  and refused if it's wrong, before any of that: what was added and is let go of here must not stay in the core)
      const all = [...changes], large = changes.flatMap((c, i) => (c.bytes && c.bytes.length > MAX_FILE_BYTES && last.get(key(c)) === i ? [{ path: c.path, bytes: c.bytes, ids: [] as string[], i }] : []));
      for (const { path, bytes, ids, i } of large) {
        const { pieces, link, dir, folder } = changes[i];
        if (pieces || link !== undefined || dir !== undefined || folder !== undefined) throw new CoreError("Unsupported", `${path}: contents, and something else`);
        all[i] = { ...changes[i], bytes: null, pieces: { ids, size: bytes.length } };
      }
      const rows = all.filter((c, i) => last.get(key(c)) === i).flatMap(({ path, bytes, from, of, pieces, link, dir, folder, mark, mtime_ms, mode }): Record<string, unknown>[] => {
        const c = { path, mtime_ms, mode, mark };
        if (folder !== undefined) {
          if (bytes !== null || from !== undefined || pieces || link !== undefined || dir !== undefined) throw new CoreError("Unsupported", `${path}: a folder, and something else`);
          return [{ ...c, folder }]; // (no `write`, as with `from`)
        }
        if (pieces) {
          if (bytes !== null || from !== undefined) throw new CoreError("Unsupported", `${path}: both pieces and other contents`);
          return [{ ...c, pieces }]; // (no `write`, as with `from`)
        }
        if (link !== undefined || dir !== undefined) {
          if (bytes !== null || from !== undefined || (link !== undefined && dir !== undefined)) throw new CoreError("Unsupported", `${path}: a link or a folder, and something else`);
          return [{ ...c, link, dir }]; // (no `write`, as with `from`)
        }
        if (from !== undefined) {
          if (bytes !== null) throw new CoreError("Unsupported", `${path}: both bytes and another file's`);
          return [{ ...c, from, of }]; // (no `write`: a core that doesn't know `from` refuses the row, where false would delete the path)
        }
        if (bytes !== null) {
          args.push(bytes);
          return [{ ...c, write: true }];
        }
        if (!wroteBefore.has(c.path)) return [{ ...c, write: false }];
        args.push(new Uint8Array(0));
        return [{ ...c, mode: undefined, mark: undefined, write: true }, { ...c, write: false }];
      });
      const letGo = () => call({ op: "letGo", whole: true }).then(() => {}, () => {});
      for (const { path, bytes, ids } of large) try {
        for (let at = 0; at < bytes.length; at += PART) {
          const part = withBytes(await call<{ ids: string[]; objects: StagedObject[] }>({ op: "add", whole: true }, undefined, [bytes.subarray(at, at + PART)]));
          ids.push(...part.ids);
          first.push(...part.objects);
        }
      } catch (e) { await letGo(); return noMemory(path)(e); }
      const staged = withBytes(await call<Staged>({ op: "edit", base: base?.id, changes: rows, ...opts }, fetch, args).catch(async (e) => { if (large.length) await letGo(); throw e; }));
      staged.objects.unshift(...first);
      return staged;
    },
  };
}

/** The core over a build: `open` gives a machine of its own for each repository. */
export function coreOver(open: () => Machine | Promise<Machine>): Core {
  const instance = async () => caller(await open());
  // The two creation calls have no pairing token. Permit one outstanding
  // config, consumed by the next successful key creation. Opens are independent.
  let creating: Promise<Call> | undefined;
  return {
    async createConfig() {
      if (creating) throw new CoreError("Unsupported", "finish creating the pending volume first");
      creating = instance();
      try {
        return (await (await creating)({ op: "config" })).bytes[0];
      } catch (e) {
        creating = undefined;
        throw e;
      }
    },
    // The pinned fork uses scrypt 0.12 (log N = 17) by default.
    async createKey(passphrase, kdf = MIN_KDF) {
      // (the stand-in's rule: integers, N a power of two up to 2^31, r and p below 2^32, and at least MIN_KDF)
      const valid = [kdf.N, kdf.r, kdf.p].every((x) => Number.isSafeInteger(x) && x > 0 && x <= 0xffffffff)
        && kdf.N >= 2 && kdf.N <= 2 ** 31 && Number.isInteger(Math.log2(kdf.N));
      if (!valid || kdf.N < MIN_KDF.N || kdf.r < MIN_KDF.r || kdf.p < MIN_KDF.p) throw new CoreError("WeakKey", "invalid or below MIN_KDF");
      if (!creating) throw new CoreError("Unsupported", "create a config first");
      const call = await creating;
      const { bytes } = await call({ op: "key", kdf }, undefined, [enc.encode(passphrase)]);
      creating = undefined;
      return bytes[0];
    },
    async open(config, keyFile, passphrase) {
      const call = await instance();
      await call({ op: "open" }, undefined, [enc.encode(passphrase), config, keyFile]);
      return repository(call);
    },
    async newVolume() {
      const { bytes: [config, key] } = await (await instance())({ op: "make" });
      return { config, key };
    },
    olderKeys: true,
    async openWithKey(config, key, which) {
      const call = await instance(), later = which && which.number > 1;
      await call({ op: "openMaster", ...(later ? { number: which.number, print: which.print } : {}) }, undefined, [key, config]);
      return repository(call, which);
    },
  };
}
