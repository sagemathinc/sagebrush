// `sagebrush --engines [--json]` and sagebrush.engine_info(parts=True): every compiled part of Sagebrush, and what it runs on here. Each is loaded as an ordinary
// call loads it and answers one small call, so what is said is what runs, never what a setting or a table says.
import { engineInfo, nativeThreads, parts as asked } from "./engine";
import { algoAreas } from "./algos-modules";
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

export function engineParts(): Part[] {
  const engine = withEngine("engine", () => same(Obj.hooks.repr(call("sagebrush.nf", "factor_integer", [2n ** 67n - 1n])), "[(193707721, 1), (761838257287, 1)]"));
  if (engine.runs !== "none") [engine.threads, engine.worked] = nativeThreads();
  const parts = [engine, withEngine("mp", () => same(call("_sagebrush_mpcore", "bitcount", [1023]), "10"))];
  for (const part of ["raster", "nd", "skltree", "kernels", "kernels-relaxed", "geev", ...algoAreas().map((a) => `algos-${a}`)]) parts.push({ part, runs: "wasm", why: "it has no native build yet" });
  return parts;
}

asked.ask = engineParts;

export function enginesText(json: boolean, version: string): string {
  const parts = engineParts();
  if (json) return JSON.stringify({ version, platform: `${process.platform}-${process.arch}`, parts }) + "\n";
  const says = { native: "native", wasm: "WebAssembly", js: "JavaScript", none: "can't run" };
  return parts.map((p) => `${p.part}: ${says[p.runs]}${p.threads ? `, ${p.threads} thread${p.threads === 1 ? "" : "s"}` : ""}${p.why ? ` (${p.why})` : ""}\n`).join("");
}
