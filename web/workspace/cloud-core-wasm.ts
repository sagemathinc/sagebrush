// Build with node scripts/build-cloud-core.mjs. All repository bytes and
// secret material are interpreted by the same Rust code as the native tests.
import { OLDER_DAMAGED, CoreError, MAX_FILE_BYTES, MIN_KDF, otherKey, type Bytes, type Change, type Core, type Fetch, type Less, type Lost, type PackRoom, type Trimmed,
  type DiffEntry, type KeyPrint, type Node, type Repo, type Snapshot, type Staged } from "./cloud-core.ts";

interface Exports {
  memory: WebAssembly.Memory;
  input(len: number): number;
  output(index: number): number;
  length(index: number): number;
  step(): number;
  clear(): void;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
let modulePromise: Promise<WebAssembly.Module> | undefined;
// (a failed load isn't kept: the next call fetches the module again)
const compileOnce = () => (modulePromise ??= load().catch((e) => { modulePromise = undefined; throw e; }));

// The site's build (web/build.ts CLOUD_CORE_DEFINE) defines the module's sha256: the page then fetches the pinned
// module the build copied beside its bundle, named by its hash (a deploy's new bytes are never an old cache entry), and
// compiles it only if its bytes are those.  Without the define (Bun running this file from the checkout: the tests)
// it reads the checkout's wasm/, as built or fetched there.
declare const __SB_CLOUD_CORE_HASH__: string | undefined;
const PINNED: string | null = typeof __SB_CLOUD_CORE_HASH__ === "string" ? __SB_CLOUD_CORE_HASH__ : null;

/** The module's bytes from a program that carries them in itself (the agent host's executable, whose build checked them
 *  against their pin): used instead of a fetch. Before the first use of the core. */
export function useCoreModule(bytes: BufferSource): void { modulePromise = WebAssembly.compile(bytes); }

async function load() {
  const url = PINNED ? new URL(`sagebrush-cloud-core.wasm?h=${PINNED.slice(0, 16)}`, import.meta.url) : new URL("../../wasm/sagebrush-cloud-core.wasm", import.meta.url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`cloud-core wasm: HTTP ${res.status}`);
  const bytes = await res.arrayBuffer();
  if (PINNED) {
    const got = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (got !== PINNED) throw new Error(`cloud-core wasm: sha256 ${got}, not the build's ${PINNED}`);
  }
  return WebAssembly.compile(bytes);
}

async function instance() {
  const compiled = await compileOnce();
  const wasm = new WebAssembly.Instance(compiled, {
    env: {
      random_fill(ptr: number, len: number) {
        try {
          crypto.getRandomValues(new Uint8Array(api.memory.buffer, ptr >>> 0, len >>> 0));
          return 1;
        } catch { return 0; }
      },
    },
  });
  const api = wasm.exports as unknown as Exports;
  const send = (bytes: Bytes) => {
    if (bytes.length > 0x7fffffff) throw new CoreError("TooLarge", "Wasm input");
    const ptr = api.input(bytes.length) >>> 0;
    if (!ptr) throw new CoreError("TooLarge", "Wasm input");
    new Uint8Array(api.memory.buffer, ptr, bytes.length).set(bytes);
  };
  const view = (i: number) => new Uint8Array(api.memory.buffer, api.output(i) >>> 0, api.length(i) >>> 0);

  // Serialize calls per instance. A pending Rust future yields a key, then
  // resumes with one complete object. Copies never alias growable Wasm memory.
  let idle = Promise.resolve();
  return async function call<T = void>(cmd: object, fetch?: Fetch, args: Bytes[] = []) {
    const previous = idle;
    let release!: () => void;
    idle = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try {
      send(enc.encode(JSON.stringify(cmd)));
      for (const arg of args) send(arg);
      for (;;) {
        const status = api.step();
        const text = dec.decode(view(0));
        if (status === -1) throw new CoreError(JSON.parse(text), "cloud volume");
        if (status === 0) {
          const meta: T = JSON.parse(text);
          const bytes: Bytes[] = [];
          for (let i = 1; api.output(i); i++) bytes.push(view(i).slice());
          return { meta, bytes };
        }
        api.clear();
        try {
          // ("<key>#<a>-<b>": of that object, the bytes from a to b)
          const [, key, a, b] = /^(.*?)(?:#(\d+)-(\d+))?$/.exec(text)!;
          send(a === undefined ? await fetch!(key) : await fetch!(key, { start: Number(a), end: Number(b) }));
        } catch (e) {
          api.clear();
          api.step(); // unwind the waiting operation, preserving the loaded index
          const status = (e as { status?: number })?.status;
          if (status === 404) throw new CoreError("MissingBlob", text);
          // (the object ends before the part its index names)
          if (status === 416) throw new CoreError("CorruptBlob", text);
          throw e;
        }
      }
    } finally {
      api.clear();
      release();
    }
  };
}

function repository(call: Awaited<ReturnType<typeof instance>>, which?: KeyPrint & { known?: (older: KeyPrint[], under: number) => Promise<void> }): Repo {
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
    async read({ id }, path, fetch) { return (await call({ op: "read", id, path }, fetch)).bytes[0]; },
    async holds({ id }, path, bytes, fetch) { return (await call<boolean>({ op: "holds", id, path }, fetch, [bytes])).meta; },
    async packs({ id }, path, fetch) { return (await call<{ id: string; bytes: number }[] | null>({ op: "packs", id, path }, fetch)).meta; },
    async diff(base, head, fetch) {
      const { meta } = await call<DiffEntry[]>({ op: "diff", base: base?.id, head: head.id }, fetch);
      return meta.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    },
    async look(ids, fetch) { return (await call<PackRoom[]>({ op: "look", ids }, fetch)).meta; },
    async less(of, other, fetch) { return (await call<Less>({ op: "less", of, other }, fetch)).meta; },
    async lost(go, newest, oldest, fetch) { return (await call<Lost[]>({ op: "lost", go, newest, oldest }, fetch)).meta; },
    async trim(stays, fetch, { rewrite = [], ...opts }) {
      const { meta, bytes } = await call<Trimmed>({ op: "trim", stays, rewrite, ...opts }, fetch);
      meta.objects.forEach((o, i) => { o.bytes = bytes[i]; });
      return meta;
    },
    async edit(base, changes, fetch, opts) {
      const args: Bytes[] = [];
      // (the last change per path wins: superseded ones are never sent, so they can't refuse the batch.  A final delete
      //  of a path this batch wrote first goes with an empty write of that path just before it: the core then knows the
      //  delete only undoes the batch's own file, and over a directory leaves the directory, as the stand-in does, #13581.
      //  That write is superseded there, never applied, so it can't refuse the batch either.
      //  A folder's change is beside a file's of the same path.)
      const key = (c: Change) => (c.folder === undefined ? c.path : c.path + "/"), last = new Map(changes.map((c, i) => [key(c), i]));
      const wroteBefore = new Set(changes.filter((c, i) => (c.bytes !== null || c.from !== undefined) && last.get(key(c)) !== i).map((c) => c.path));
      const rows = changes.filter((c, i) => last.get(key(c)) === i).flatMap(({ path, bytes, from, of, folder, mtime_ms, mode }): Record<string, unknown>[] => {
        const c = { path, mtime_ms, mode };
        if (folder !== undefined) {
          if (bytes !== null || from !== undefined) throw new CoreError("Unsupported", `${path}: a folder has no bytes`);
          return [{ ...c, folder }]; // (no `write`, as below)
        }
        if (from !== undefined) {
          if (bytes !== null) throw new CoreError("Unsupported", `${path}: both bytes and another file's`);
          return [{ ...c, from, of }]; // (no `write`: a core that doesn't know `from` refuses the row, where false would delete the path)
        }
        if (bytes !== null) {
          if (bytes.length > MAX_FILE_BYTES) throw new CoreError("TooLarge", c.path);
          args.push(bytes);
          return [{ ...c, write: true }];
        }
        if (!wroteBefore.has(c.path)) return [{ ...c, write: false }];
        args.push(new Uint8Array(0));
        return [{ ...c, mode: undefined, write: true }, { ...c, write: false }];
      });
      const { meta, bytes } = await call<Staged>({ op: "edit", base: base?.id, changes: rows, ...opts }, fetch, args);
      meta.objects.forEach((o, i) => { o.bytes = bytes[i]; });
      return meta;
    },
  };
}

// The two creation calls have no pairing token. Permit one outstanding
// config, consumed by the next successful key creation. Opens are independent.
let creating: ReturnType<typeof instance> | undefined;
export const wasmCore: Core = {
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
