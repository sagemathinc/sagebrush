// Node preload, also in the CLI worker. Wrap the built bundle in memory only.
const { registerHooks } = require("node:module");
const { now } = require("node:perf_hooks").performance;
const clock = () => now.call(performance) * 1e3;
let a, binding, calls, depth;
function reset() {
  a = binding = depth = 0;
  calls = {};
}
reset();

function kernel(name, fn, args) {
  const t = clock();
  const value = fn(...args);
  a += clock() - t;
  calls[name] = (calls[name] || 0) + 1;
  return value;
}

// Interpose at the last possible point, after the caller prepared the
// descriptors, input buffers and scratch for this particular invocation.
const inner = new Set(["sb_call", "sb_mp_call", "sb_bin_call", "nd_solve",
  "nd_potrf", "nd_gemm_part", "dgetrf", "dgetrs", "dgemm", "pocketfft_rows"]);
const original = WebAssembly.Instance;
WebAssembly.Instance = class extends original {
  get exports() {
    const copy = { ...super.exports };
    for (const [name, fn] of Object.entries(copy)) {
      if (inner.has(name)) copy[name] = (...args) => kernel(name, fn, args);
    }
    return copy;
  }
};

globalThis.w0Wrap = (name, fn, args) => {
  if (name === "engineCall" && args[0] === "w0:read") {
    const result = JSON.stringify([a, binding - a, calls]);
    reset();
    return result;
  }
  if (name === "gemvT" || name === "gemvN") return kernel(name, fn, args);
  // Count outermost wrappers only, and only when they dispatched.
  if (depth) return fn(...args);
  const before = a;
  depth++;
  const t = clock();
  try {
    return fn(...args);
  } finally {
    const dt = clock() - t;
    depth--;
    if (a !== before) binding += dt;
  }
};

registerHooks({
  load(url, context, next) {
    const r = next(url, context);
    if (!url.endsWith("/pyjs.cjs")) return r;
    let source = Buffer.from(r.source).toString();
    for (const name of ["engineCall", "binCall", "binCallPieces", "mpCall", "matmul2",
                        "gemvT", "gemvN", "wasmPocketfft", "ndLu", "ndLuFactors",
                        "ndMatlabSolve", "ndCholesky", "wasmLU", "wasmLuSolve"]) {
      const marker = "function " + name + "(";
      if (source.split(marker).length !== 2) throw Error("check CLI symbol " + name);
      source = source.replace(marker, `function ${name}(...args){return globalThis.w0Wrap("${name}",w0_${name},args)}function w0_${name}(`);
    }
    return { ...r, source };
  },
});
