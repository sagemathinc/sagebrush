// The library compiled ahead (scripts/lib-ahead.mjs), in an executable: a module's code and line map are read from the
// file in it when the module is first imported. The build id, which names the compiler and every file of the library,
// is checked once; neither the module's source nor the cache on the disk is read for one that is here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as zlib from "node:zlib";
import { expandLineMap } from "./linemap";

type Ahead = { bytes: Buffer; from: number; modules: Record<string, [string, number, number]> };
let file: Ahead | null | undefined;

function open(): Ahead | null {
  const g = globalThis as any, parts: string | undefined = g.__SAGEBRUSH_PARTS__;
  if (parts === undefined) return null;
  // (a part of the program, as its own code is: one that can't be read, or another build's, is a fault to be told)
  const bytes = readFileSync(join(parts, "sagebrush-lib.bin")), from = 8 + Number(bytes.toString("ascii", 0, 8));
  const { build, modules } = JSON.parse(bytes.toString("utf8", 8, from));
  if (build !== g.__SAGEBRUSH_BUILD_ID__) throw new Error("the compiled library in this program is another build's");
  return { bytes, from, modules };
}

/** Module `name` of the library file `path` (in lib/), compiled when the program was built; null: it isn't here. */
export function ahead(path: string, name: string): { code: string; lineMap: number[] } | null {
  if (file === undefined) file = open();
  const m = file !== null && Object.hasOwn(file.modules, name) ? file.modules[name] : undefined;
  if (m === undefined || m[0] !== path) return null;
  const at = file!.from + m[1], [code, runs] = JSON.parse((zlib as any).zstdDecompressSync(file!.bytes.subarray(at, at + m[2])).toString("utf8"));
  const lineMap = expandLineMap(runs, code);
  return lineMap === null ? null : { code, lineMap };
}
