// The library compiled ahead, for the executables: one file, sagebrush-lib.bin, beside the bundle in the executable
// (scripts/build-cli.mjs --bun), so that no computer compiles it at its first run or after an update.
//
// The file: 8 bytes, the index's length in ASCII digits; the index, JSON {build, modules: {name: [path, at, length]}};
// and each module, zstd of JSON [code, line map], `at` counted from the index's end. src/lib-ahead.ts reads it.
// The compiler is dist's (pnpm run build), of the sources the build id is of.
import { createRequire } from "node:module";
import { zstdCompressSync, constants } from "node:zlib";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { libFiles } from "./build-id.mjs";

export const AHEAD_FILE = "sagebrush-lib.bin";
const moduleName = (path) => path.replace(/\.py$/, "").replace(/\/__init__$/, "").replaceAll("/", ".");

/** The file's bytes. */
export async function libAhead(root, build) {
  const names = Object.keys(libFiles(root)).filter((f) => f.endsWith(".py")).sort();
  const n = Math.min(8, availableParallelism(), names.length);
  const done = new Map();
  await Promise.all(Array.from({ length: n }, (_, k) => new Promise((ok, no) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { root, names: names.filter((_, i) => i % n === k) } });
    w.on("message", ([path, bytes]) => done.set(path, Buffer.from(bytes)));
    w.on("error", no);
    w.on("exit", (code) => (code === 0 ? ok() : no(new Error(`compiling the library ended with status ${code}`))));
  })));
  const modules = {}, parts = [];
  let at = 0;
  for (const path of names) {
    const b = done.get(path);
    if (b === undefined) throw new Error(`the library's ${path} wasn't compiled`);
    modules[moduleName(path)] = [path, at, b.length];
    parts.push(b);
    at += b.length;
  }
  const index = Buffer.from(JSON.stringify({ build, modules }), "utf8");
  return Buffer.concat([Buffer.from(String(index.length).padStart(8, "0"), "ascii"), index, ...parts]);
}

if (!isMainThread && workerData?.names) {
  const require = createRequire(import.meta.url), { root, names } = workerData, lib = libFiles(root);
  const { compile } = require(root + "/dist/src/compile.js"), { encodeLineMap } = require(root + "/dist/src/linemap.js");
  for (const path of names) {
    const c = compile(lib[path], path, moduleName(path), false, false, { sage: false, file: true, library: true });
    parentPort.postMessage([path, zstdCompressSync(Buffer.from(JSON.stringify([c.code, encodeLineMap(c.lineMap)]), "utf8"), { params: { [constants.ZSTD_c_compressionLevel]: 19 } })]);
  }
}
