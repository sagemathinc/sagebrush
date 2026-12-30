// The bytes of the wasm module of an area of the packs' kernels (engine/algos-<area>), in Node: from the file beside the
// command line's bundle (scripts/build-cli.mjs), from that file's bytes in an executable, or in a checkout from
// wasm/sagebrush-algos.wasm (scripts/algos-archive.mjs).  In the browser's worker areaBytes is web/lib-lazy.ts's.
import { sha256Hex } from "./sha256";
import { assetBytes } from "./wasm-asset";

interface Side {
  file: string;
  // (from, size: where the module is in the unpacked stream, if others are in it too)
  areas: Record<string, [at: number, length: number, sha256: string, from?: number, size?: number]>;
}
// The unpacked streams of several modules, by their place in the file, kept from the first call of one on, so that the next
// one costs nothing.
let kept: { side: Side; streams: Map<number, Uint8Array> } | null = null;

const builtin = (name: string): any => (globalThis as any).process?.getBuiltinModule?.(name);

/** `length` bytes at `at` of the file beside the bundle's real path (never the working directory), or null. */
function beside(file: string, at: number, length: number): Uint8Array | null {
  const fs = builtin("fs"), path = builtin("path"), { workerData } = builtin("worker_threads");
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
  const [at, length, sha256, from, size] = side.areas[area];
  if (kept?.side !== side) kept = { side, streams: new Map() };
  const all = kept.streams.get(at) ?? unpacked(side, at, length);
  // (Brotli's format has no checksum, and a stream may be damaged in one module only: each is checked)
  const b = all !== null && from !== undefined ? all.slice(from, from + size!) : all;
  if (b === null || sha256Hex(b) !== sha256) throw new Error(`${side.file} isn't this build's: install Sagebrush again`);
  if (from !== undefined) kept.streams.set(at, all!);
  return b;
}

/** What the Brotli stream at `at` of the file holds, or null if it is damaged. */
function unpacked(side: Side, at: number, length: number): Uint8Array | null {
  const g = globalThis as any;
  const inline: string | undefined = g.__SAGEBRUSH_ALGOS_BIN__;
  const z = inline !== undefined ? Buffer.from(inline, "base64").subarray(at, at + length) : beside(side.file, at, length);
  if (z === null) throw new Error(`${side.file}, a part of Sagebrush, isn't beside its program: install it again`);
  try {
    return new Uint8Array(builtin("zlib").brotliDecompressSync(z));
  } catch {
    return null;
  }
}

/** The custom section `name` of a wasm file, or null. */
function section(b: Uint8Array, name: string): Uint8Array | null {
  const want = new TextEncoder().encode(name);
  for (let i = 8; i < b.length; ) {
    const id = b[i++];
    let size = 0, scale = 1, x: number;
    do {
      x = b[i++];
      size += (x & 127) * scale;
      scale *= 128;
    } while (x & 128);
    if (id === 0 && b[i] === want.length && want.every((c, k) => b[i + 1 + k] === c)) return b.slice(i + 1 + want.length, i + size);
    i += size;
  }
  return null;
}
