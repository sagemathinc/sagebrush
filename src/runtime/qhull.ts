// The private kernel for scipy.spatial. Each call gets fresh C statics and
// heap, even after a trap. Reuse only the (zeroed) linear memory. The Wasm
// maximum enforces the engine allowance on every malloc, including Qhull's
// internal allocations. Returned arrays go through NumPy's admission checks.
import { assetBytes } from "./wasm-asset";
import { moduleAllowance } from "./engine";
import { memoryGuard, newBuiltinModule } from "./modules";
import { ARRAY_LIMITS, NDArray, empty, toDtype } from "./numpy";
import * as Obj from "./object";
import * as O from "./ops";
import { RetiredDebt } from "./retired-debt";

let compiled: WebAssembly.Module | undefined;
let arena: WebAssembly.Memory | undefined;
let pages = 0;
const debt = new RetiredDebt();
const PAGE = 65536;
const INITIAL = 32; // --initial-memory in build-qhull.mjs
const STRIDE = 4096;

function workspace() {
  const bytes = Math.min(2 ** 32, ARRAY_LIMITS.bytes, Number(moduleAllowance()));
  let maximum = Math.floor((bytes - debt.bytes()) / PAGE);
  // Replace the memory if its old bound would allow too much growth,
  // or if a raised allowance would leave more room even after retirement.
  if (arena && (pages > maximum || pages + arena.buffer.byteLength / PAGE < maximum)) {
    debt.retire(arena);
    arena = undefined;
    maximum = Math.floor((bytes - debt.bytes()) / PAGE);
  }
  if (maximum < INITIAL) {
    const need = INITIAL * PAGE + debt.bytes();
    memoryGuard("Qhull workspace", Number.isSafeInteger(need) ? need : bytes + 1, bytes, "Qhull");
  }
  if (!arena) {
    pages = maximum;
    arena = new WebAssembly.Memory({ initial: INITIAL, maximum });
  } else {
    const data = new Uint8Array(arena.buffer);
    for (let i = 0; i < data.length; i += PAGE) {
      data.fill(0, i, i + PAGE);
      O.pollInterrupt();
    }
  }
  return arena;
}

function copy(dst: any, src: any) {
  for (let i = 0; i < src.length; i += STRIDE) {
    dst.set(src.subarray(i, i + STRIDE), i);
    O.pollInterrupt();
  }
}

function doubles(a: any, rank: number): NDArray {
  if (!(a instanceof NDArray) || a.dt.name !== "float64" || !a.isC() || a.shape.length !== rank)
    Obj.raise(Obj.T.TypeError, "Qhull needs a contiguous array of doubles");
  return a;
}

function compute(input: any, command: any, feasible: any) {
  const x = doubles(input, 2);
  const [n, d] = x.shape;
  const interior = feasible === null ? null : doubles(feasible, 1);
  // This is also callable directly. Only geometry flags, no file, trace
  // or output options. A halfspace command must have a feasible point.
  if (!n || d < 2 || typeof command !== "string" ||
      !/^qhull [idvH]( (Q(J|bb|c|z|x|12|t|u|G-?\d+)|Pp))*$/.test(command) ||
      (command[6] === "H" ? !interior || interior.size !== d - 1 || d < 3 : interior !== null))
    Obj.raise(Obj.T.ValueError, "invalid Qhull arguments");
  const g = globalThis as any;
  if (g.__SAGEBRUSH_NO_WASM__ || g.process?.env?.SAGEBRUSH_NO_WASM || typeof WebAssembly !== "object")
    Obj.raise(Obj.T.RuntimeError, "scipy.spatial Qhull needs WebAssembly");
  compiled ??= new WebAssembly.Module(assetBytes("QHULL", "sagebrush-qhull.wasm", "Qhull") as any);
  const memory = workspace();
  const out: NDArray[] = [];
  let message = "";
  const failed = {};
  function failure(code: number): never {
    if (code === 4) memoryGuard("Qhull workspace", (pages + 1) * PAGE, pages * PAGE, "Qhull");
    throw failed;
  }
  function diagnostic(code: number, p: number, n: number) {
    if (!message) message = "QH" + code + " " + new TextDecoder().decode(new Uint8Array(memory.buffer, p >>> 0, n));
  }
  function emit(real: number, p: number, length: number) {
    const a = empty([length], toDtype(real ? "float64" : "int32"));
    const View = real ? Float64Array : Int32Array;
    copy(a.data, new View(memory.buffer, p >>> 0, length));
    out.push(a);
  }
  // Link the WASI C library without granting it access to files or clocks.
  const wasi: Record<string, Function> = { proc_exit: failure };
  for (const imp of WebAssembly.Module.imports(compiled))
    if (imp.module === "wasi_snapshot_preview1") wasi[imp.name] ??= () => 8; // EBADF
  const kernel = new WebAssembly.Instance(compiled, {
    env: { memory, failure, diagnostic, emit, poll_stop: O.pollInterrupt },
    wasi_snapshot_preview1: wasi,
  }).exports as { malloc(bytes: number): number; run(n: number, cols: number, x: number, cmd: number, interior: number): void };
  function alloc(bytes: number) {
    if (bytes > pages * PAGE) failure(4);
    const addr = kernel.malloc(bytes) >>> 0;
    if (!addr) failure(4);
    return addr;
  }
  function put(a: NDArray) {
    const p = alloc(a.size * 8);
    copy(new Float64Array(memory.buffer, p, a.size), a.data.subarray(a.offset, a.offset + a.size));
    return p;
  }
  try {
    const cmd = alloc(command.length + 1);
    const buf = new Uint8Array(memory.buffer, cmd, command.length + 1);
    for (let i = 0; i < command.length; i++) buf[i] = command.charCodeAt(i);
    buf[command.length] = 0;
    const points = put(x);
    kernel.run(n, d, points, cmd, interior ? put(interior) : 0);
    if (command[6] === "i" && command.split(" ").includes("Qbb")) emit(1, points, x.size);
    return out;
  } catch (e) {
    if (e === failed) return message || "Qhull could not construct the hull";
    if (e instanceof WebAssembly.RuntimeError) Obj.raise(Obj.T.SystemError, "Qhull kernel failed: " + e.message);
    throw e;
  }
}

newBuiltinModule("_spatial_qhull", (m) => {
  m.compute = Obj.builtin(compute, "compute");
});
