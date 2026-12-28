// MATLAB functions marked %#jit (design/jit.md §3.5): lib/_matlab.py's jit gives each one's syntax tree here, and the
// function calls through the dispatcher made from it. Nothing else reaches the compiler.
import * as Obj from "../runtime/object";
import { truth } from "../runtime/ops";
import { newBuiltinModule } from "../runtime/modules";
import { type MatlabDispatcher, matlabHost } from "./state";
import { compilerAhead, theCompiler } from "./dispatch";

const byFunction = new WeakMap<object, MatlabDispatcher>();
const all = new Set<WeakRef<MatlabDispatcher>>();
const remove = new FinalizationRegistry<WeakRef<MatlabDispatcher>>((ref) => all.delete(ref));
let enabled = typeof process === "undefined" || process.env.SAGEBRUSH_MATLAB_JIT !== "0";
let count = 0;
// (the names of the functions of the file whose marks are being made: its first mark with a tree gives them, the others none)
let names: Record<string, string> = {};
// (SAGEBRUSH_JIT_REPORT=1: the report is written when the process ends, and every function is kept until then)
const kept: MatlabDispatcher[] | null = typeof process !== "undefined" && process.env?.SAGEBRUSH_JIT_REPORT ? [] : null;

newBuiltinModule("_mjit", (m) => {
  // (fn: lib/_matlab.py's Function; py: the generated Python, called as py(nargout, *args))
  m.mark = Obj.builtin((fn: any, py: any, name: string, tree: string, table: string, builtin: any, admit: any, range: any) => {
    compilerAhead();
    if (table) names = JSON.parse(table);
    matlabHost.admit = (bytes) => Obj.callObj(admit, [bytes]);
    matlabHost.range = (a, d, b) => Obj.callObj(range, [a, d, b]);
    const d: MatlabDispatcher = {
      id: ++count, name, tree, names, globals: py.$globals,
      builtin: (n) => { try { return Obj.callObj(builtin, [n]); } catch { return false; } },
      marked: (f) => (f !== null && typeof f === "object" ? byFunction.get(f) : undefined),
      specs: new Map(), jit: 0, python: 0, deopts: 0, why: new Map(), refused: new Map(),
    };
    byFunction.set(fn, d);
    const ref = new WeakRef(d);
    all.add(ref);
    kept?.push(d);
    remove.register(d, ref);
    return Obj.builtin((nargout: any, ...args: any[]) => {
      if (enabled) {
        const r = theCompiler()?.tryMatlab(d, Number(nargout), args);
        if (r) return r.value;
      }
      d.python++;
      return Obj.callObj(py, [nargout, ...args]);
    }, name);
  }, "mark");
  m.enable = Obj.builtin((on: any) => { const old = enabled; enabled = truth(on); return old; }, "enable");
  const of = (f: any) => byFunction.get(f) ?? Obj.raise(Obj.T.TypeError, "not a MATLAB function marked %#jit");
  m.stats = Obj.builtin((f: any) => { const d = of(f); return Obj.tuple([d.jit, d.python, d.deopts]); }, "stats");
  m.signatures = Obj.builtin((f: any) => theCompiler()?.matlabSignatures(of(f)) ?? [], "signatures");
  m.report = Obj.builtin(report, "report");
});

/** Every marked function: how its calls ran, and what was not compiled and why. */
function report(): string {
  const lines: string[] = [];
  for (const ref of all) {
    const d = ref.deref();
    if (!d) continue;
    lines.push(`${d.name}: ${d.jit} compiled calls, ${d.python} interpreted calls, ${d.deopts} given up`);
    for (const [types, outs, ok, what] of theCompiler()?.matlabSignatures(d) ?? [])
      lines.push(ok ? `  (${types}), ${outs} output${outs === 1 ? "" : "s"}: compiled, giving ${what}` : `  (${types}): not compiled: ${what}`);
    for (const [what, n] of d.refused) lines.push(`  not compiled x${n}: ${what} as an argument`);
    for (const [why, n] of d.why) lines.push(`  given up x${n}: ${why}`);
  }
  return lines.join("\n");
}
// (written to stderr's descriptor: console.error's text to a socket is lost past what it took at once)
if (kept) process.on("exit", () => {
  const fs = process.getBuiltinModule("fs");
  let rest = Buffer.from(report() + "\n");
  while (rest.length) {
    try { rest = rest.subarray(fs.writeSync(2, rest)); } catch (e: any) { if (e.code !== "EAGAIN") return; }
  }
});
