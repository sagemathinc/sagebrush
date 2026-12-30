// `sagebrush --engines [--json]` and sagebrush.engine_info(parts=True): every compiled part of Sagebrush, and what it
// runs on here. Each is asked: the engine, mp, the kernels, geev and nd answer a small call; raster, skltree and the
// packs' areas are read, checked and compiled as their first call does it. So what is said is what runs, never what a
// setting or a table says. A part that gets a native build answers for it in its own line of `ASK`.
import { engineInfo, nativeThreads, parts as asked } from "./engine";
import { algoAreas, areaBytes } from "./algos-modules";
import { wasmFusedFMA, wasmGenEig, wasmKernels, wasmSymEig } from "./kernels";
import { ndCholesky, ndPath, useNd } from "./nd";
import { rasterBytes } from "./raster";
import { skltreeBytes, wasmOff } from "./skltree";
import * as Obj from "./object";
import { str } from "./format";

export interface Part {
  part: string;
  /** "js": the JavaScript in its place would do the work; "none": it can't run here */
  runs: "native" | "wasm" | "js" | "none";
  why?: string;
  /** the engine's: its pool's size, and how many threads took part in a small piece of work for two */
  threads?: number;
  worked?: number;
}

const call = (module: string, name: string, args: any[]) => Obj.callObj(Obj.getattr(Obj.hooks.importModule(module), name), args);
const words = (e: any): string => { const x = Obj.toPyExc(e); return x?.$cls !== undefined ? str(x) : String(x?.message ?? "an error"); };
/** what runs a part that is the engine's, once it has answered `small` */
const withEngine = (part: string, small: () => void): Part => {
  try {
    small();
  } catch (e: any) {
    return { part, runs: "none", why: words(e).slice(0, 300) };
  }
  const { backend, why } = engineInfo();
  return { part, runs: backend, ...(backend === "native" ? {} : { why }) };
};
const same = (got: unknown, want: string) => { if (String(got) !== want) throw new Error(`a wrong answer: ${String(got).slice(0, 80)}`); };

const ONE = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const wasm = { runs: "wasm" as const, why: "it has no native build yet" };
const js = { runs: "js" as const, why: "the WebAssembly kernels aren't in use here" };
/** the 4 eigenvalues of the identity, from a kernel; null: JavaScript in its place */
const ones = (r: { d: Float64Array } | "noconv" | null) => (r === null ? js : (same(r === "noconv" ? r : r.d.join(), "1,1,1,1"), wasm));
const compiled = (bytes: Uint8Array) => (new WebAssembly.Module(bytes as BufferSource), wasm);
/** (the trees and the packs have no JavaScript in their place) */
const pack = (bytes: () => Uint8Array) => (wasmOff() ? { runs: "none" as const, why: "WebAssembly is turned off here" } : compiled(bytes()));
const ASK: Record<string, () => Omit<Part, "part">> = {
  raster: () => compiled(rasterBytes()),
  nd: () => {
    if (!useNd()) return { runs: "js", why: ndPath().why };
    same((ndCholesky(Float64Array.of(4), 1) as Float64Array)[0], "2");
    return wasm;
  },
  skltree: () => pack(skltreeBytes),
  kernels: () => ones(wasmSymEig(ONE, 4)),
  "kernels-relaxed": () => (!wasmKernels() ? js : wasmFusedFMA() ? wasm : { runs: "wasm", why: "the ordinary kernels do its work: no fused multiply-add here" }),
  geev: () => ones(wasmGenEig(ONE, 4, 0, 3, false)),
};
const ask = (part: string, f: () => Omit<Part, "part">): Part => {
  try {
    return { part, ...f() };
  } catch (e: any) {
    return { part, runs: "none", why: words(e).slice(0, 300) };
  }
};

export function engineParts(): Part[] {
  const engine = withEngine("engine", () => same(Obj.hooks.repr(call("sagebrush.nf", "factor_integer", [2n ** 67n - 1n])), "[(193707721, 1), (761838257287, 1)]"));
  if (engine.runs !== "none") [engine.threads, engine.worked] = nativeThreads();
  const parts = [engine, withEngine("mp", () => same(call("_sagebrush_mpcore", "bitcount", [1023]), "10"))];
  for (const [part, f] of Object.entries(ASK)) parts.push(ask(part, f));
  for (const area of algoAreas()) parts.push(ask(`algos-${area}`, () => pack(() => areaBytes(area))));
  return parts;
}

asked.ask = engineParts;

export function enginesText(json: boolean, version: string): string {
  const parts = engineParts();
  if (json) return JSON.stringify({ version, platform: `${process.platform}-${process.arch}`, parts }) + "\n";
  const says = { native: "native", wasm: "WebAssembly", js: "JavaScript", none: "can't run" };
  return parts.map((p) => `${p.part}: ${says[p.runs]}${p.threads ? `, ${p.threads} thread${p.threads === 1 ? "" : "s"}` : ""}${p.why ? ` (${p.why})` : ""}\n`).join("");
}
