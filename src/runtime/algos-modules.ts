// The bytes of the wasm module of an area of the packs' kernels (engine/algos-<area>), in Node: from the file beside the
// command line's bundle (scripts/build-cli.mjs), from that file's bytes in an executable, or in a checkout from
// wasm/sagebrush-algos.wasm (scripts/algos-archive.mjs).  In the browser's worker areaBytes is web/lib-lazy.ts's.
import { sha256Hex } from "./sha256";
import { assetBytes } from "./wasm-asset";

interface Side {
  file: string;
  areas: Record<string, [at: number, length: number, sha256: string]>;
}

const builtin = (name: string): any => (globalThis as any).process?.getBuiltinModule?.(name);

/** `length` bytes at `at` of the file beside the bundle's real path (never the working directory), or null. */
function beside(file: string, at: number, length: number): Uint8Array | null {
  const fs = builtin("fs"), path = builtin("path"), { workerData } = builtin("worker_threads"), parts: string | undefined = (globalThis as any).__SAGEBRUSH_PARTS__;
  // (in the executable, whose files are read whole: scripts/bun-parts.cjs)
  if (parts !== undefined) return fs.readFileSync(path.join(parts, file)).subarray(at, at + length);
  const dirs: string[] = [];
  try {
    const d = path.dirname(fs.realpathSync(workerData?.sagebrushCli?.entry ?? process.argv[1]));
    dirs.push(d, path.join(d, "..", "dist"));
  } catch {}
  if (typeof __dirname === "string") dirs.push(__dirname);
  for (const d of dirs) {
    let fd: number;
    try {
      fd = fs.openSync(path.join(d, file), "r");
    } catch {
      continue;
    }
    try {
      const b = new Uint8Array(length);
      for (let n = 0; n < length; ) {
        const got = fs.readSync(fd, b, n, length - n, at + n);
        if (got === 0) return null;
        n += got;
      }
      return b;
    } finally {
      fs.closeSync(fd);
    }
  }
  return null;
}

/** The module of an area. */
export function areaBytes(area: string): Uint8Array {
  const g = globalThis as any, side: Side | undefined = g.__SAGEBRUSH_ALGOS_SIDE__;
  if (side === undefined) {
    const b = section(assetBytes("ALGOS", "sagebrush-algos.wasm", "WebAssembly modules"), area);
    if (b === null) throw new Error(`wasm/sagebrush-algos.wasm has no area ${area}`);
    return b;
  }
  if (!Object.hasOwn(side.areas, area)) throw new Error(`this build has no area ${area}`);
  const [at, length, sha256] = side.areas[area];
  const inline: string | undefined = g.__SAGEBRUSH_ALGOS_BIN__;
  const z = inline !== undefined ? Buffer.from(inline, "base64").subarray(at, at + length) : beside(side.file, at, length);
  if (z === null) throw new Error(`${side.file}, a part of Sagebrush, isn't beside its program: install it again`);
  let b: Uint8Array | null = null;
  try {
    b = new Uint8Array(builtin("zlib").brotliDecompressSync(z));
  } catch {}
  if (b === null || sha256Hex(b) !== sha256) throw new Error(`${side.file} isn't this build's: install Sagebrush again`);
  return b;
}

/** The areas there are kernels of. */
export function algoAreas(): string[] {
  const side: Side | undefined = (globalThis as any).__SAGEBRUSH_ALGOS_SIDE__;
  if (side !== undefined) return Object.keys(side.areas).sort();
  const names: string[] = [];
  section(assetBytes("ALGOS", "sagebrush-algos.wasm", "WebAssembly modules"), "", names);
  return names.sort();
}

/** The custom section `name` of a wasm file, or null; the names of those it has into `names`. */
function section(b: Uint8Array, name: string, names?: string[]): Uint8Array | null {
  const want = new TextEncoder().encode(name);
  for (let i = 8; i < b.length; ) {
    const id = b[i++];
    let size = 0, scale = 1, x: number;
    do {
      x = b[i++];
      size += (x & 127) * scale;
      scale *= 128;
    } while (x & 128);
    if (id === 0) names?.push(new TextDecoder().decode(b.subarray(i + 1, i + 1 + b[i])));
    if (id === 0 && b[i] === want.length && want.every((c, k) => b[i + 1 + k] === c)) return b.slice(i + 1 + want.length, i + size);
    i += size;
  }
  return null;
}
