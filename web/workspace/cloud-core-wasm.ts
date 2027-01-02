// Build with node scripts/build-cloud-core.mjs. All repository bytes and
// secret material are interpreted by the same Rust code as the native tests.
import { CoreError, type Bytes } from "./cloud-core.ts";
import { coreOver, type Machine } from "./cloud-core-calls.ts";

interface Exports {
  memory: WebAssembly.Memory;
  input(len: number): number;
  output(index: number): number;
  length(index: number): number;
  step(): number;
  clear(): void;
}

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

async function machine(): Promise<Machine> {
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

  // Copies never alias growable Wasm memory.
  return (input) => {
    try {
      for (const bytes of input) send(bytes);
      const status = api.step();
      if (status === 1) return { fetch: dec.decode(view(0)) };
      if (status === -1) return { refused: dec.decode(view(0)) };
      const bytes: Bytes[] = [];
      for (let i = 1; api.output(i); i++) bytes.push(view(i).slice());
      return { done: [dec.decode(view(0)), ...bytes] };
    } finally {
      api.clear();
    }
  };
}

export const wasmCore = coreOver(machine);
