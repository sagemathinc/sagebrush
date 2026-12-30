// The session's heap, for memory guards that must scale with it.
import { raise, T } from "./object";
import { fullGc } from "./gc";

// The old generation this process can grow to, in bytes: what long-lived
// values (a matrix, its operands) must fit in.  --max-old-space-size (on
// the command line or in NODE_OPTIONS) says it exactly.  Otherwise V8's
// heap_size_limit, which adds a young generation whose size varies by
// version: for --max-old-space-size=96, Node 22 reports 144 MiB, Node 26
// 192 and Node 24 288, and a budget taken from it admitted on GitHub's
// Node 24 what the VMs refused.  Without the flag, a limit of at most 1 GiB
// is taken as a third old space, a larger one less 256 MiB; Chrome's
// jsHeapSizeLimit likewise; a nominal 1 GiB when the host cannot say.
// As Node applies them (#6674): NODE_OPTIONS first, then the command line,
// the last one winning, so a command-line flag overrides NODE_OPTIONS.  A
// value V8 refuses as out of bounds (negative, past 2**63 - 1) leaves the
// one before; 0, -0 (or none) restores V8's own sizing; the MiB are taken
// to bytes modulo 2**64, as V8 does (2**44 + 128 is 128 MiB), and a figure
// still past the whole heap is clamped by readHeapLimit.
// --max-old-space-size-percentage (=P or P as the next word; P a decimal or
// hexadecimal floating-point number), wherever it is, takes precedence
// (Node's --help), the last one winning: that percentage of the machine's
// memory, or of the process's memory constraint where there is one, figured as
// Node 24 figures it (src/node_options.cc, MIT): the memory in whole MiB
// (rounded down) times P / 100, truncated to whole MiB (none restores V8's
// own sizing) (#14031).  NODE_OPTIONS is read up to
// its first word that is not an option or an option's value, as Node does.
export function oldSpaceFlag(g: any = globalThis): number | null {
  const p = g.process;
  let bytes: number | null = null, pct: number | null = null;
  for (const [args, env] of [[nodeOptionsWords(String(p?.env?.NODE_OPTIONS ?? "")), true], [[...(p?.execArgv ?? [])].map(String), false]] as [string[], boolean][]) {
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (!arg.startsWith("-")) {
        if (env) break;
        continue;
      }
      const eq = arg.indexOf("=");
      const name = (eq < 0 ? arg : arg.slice(0, eq)).replace(/_/g, "-");
      let value: string | null = eq < 0 ? null : arg.slice(eq + 1);
      if (value === null && NODE_VALUE_OPTIONS.has(name) && i + 1 < args.length && !args[i + 1].startsWith("-")) value = args[++i];
      if (name === "--max-old-space-size" && value !== null) {
        const m = /^([+-]?)(\d*)$/.exec(value);
        if (m && (m[2] !== "" || m[1] === "")) {
          const v = BigInt(m[2] || "0");
          if (v === 0n) bytes = null;
          else if (m[1] !== "-" && v <= 2n ** 63n - 1n) bytes = Number((v << 20n) & (2n ** 64n - 1n)) || null;
        }
      } else if (name === "--max-old-space-size-percentage" && value !== null) {
        const v = cDouble(value);
        if (v > 0 && v <= 100) pct = v;
      }
    }
  }
  if (pct !== null) {
    let total: any = null, constrained: any = null;
    try {
      total = p?.getBuiltinModule?.("node:os")?.totalmem?.();
      constrained = p?.constrainedMemory?.();
    } catch {
      // (no os module: the size flag's figure, or V8's own)
    }
    // (as Node: the constraint wherever there is one, even past the machine's memory; libuv's "none" is 0 or 2**64 - 1)
    if (typeof constrained === "number" && constrained > 0 && constrained < 2 ** 64) total = constrained;
    if (typeof total === "number" && total > 0) {
      const mib = Math.trunc((Math.floor(total / 2 ** 20) * pct) / 100);
      return mib > 0 ? mib * 2 ** 20 : null;
    }
  }
  return bytes;
}

// Node 24's options that take a value and may be in NODE_OPTIONS (node --help,
// process.allowedNodeEnvironmentFlags): one of these without "=" takes the
// next word, unless that starts with "-"
const NODE_VALUE_OPTIONS = new Set(
  ("-C -r --allow-fs-read --allow-fs-write --conditions --cpu-prof-dir --cpu-prof-interval --cpu-prof-name --diagnostic-dir " +
    "--disable-proto --disable-warning --dns-result-order --experimental-package-map --heap-prof-dir --heap-prof-interval " +
    "--heap-prof-name --heapsnapshot-near-heap-limit --heapsnapshot-signal --icu-data-dir --import --input-type " +
    "--inspect-publish-uid --localstorage-file --max-http-header-size --max-old-space-size-percentage " +
    "--network-family-autoselection-attempt-timeout --openssl-config --redirect-warnings --report-filename --report-signal " +
    "--require --secure-heap --secure-heap-min --snapshot-blob --test-coverage-branches --test-coverage-exclude " +
    "--test-coverage-functions --test-coverage-include --test-coverage-lines --test-global-setup --test-name-pattern " +
    "--test-random-seed --test-reporter --test-reporter-destination --test-rerun-failures --test-shard --test-skip-pattern " +
    "--title --tls-cipher-list --tls-keylog --trace-event-categories --trace-event-file-pattern --trace-require-module " +
    "--unhandled-rejections --use-largepages --v8-pool-size --watch-kill-signal --watch-path").split(" "),
);

// A number as C's strtod reads all of a string (spaces around it allowed):
// decimal, or hexadecimal with an optional binary exponent ("0x1p-4" is
// 0.0625); NaN for anything else
function cDouble(s: string): number {
  const t = s.trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return Number(t);
  const h = /^([+-]?)0x([0-9a-f]*)(?:\.([0-9a-f]*))?(?:p([+-]?\d+))?$/i.exec(t);
  if (!h || (h[2] + (h[3] ?? "")) === "") return NaN;
  const digits = h[2] + (h[3] ?? "");
  let v = 0;
  for (const d of digits) v = v * 16 + parseInt(d, 16);
  v *= 2 ** (Number(h[4] ?? 0) - 4 * (h[3] ?? "").length);
  return h[1] === "-" ? -v : v;
}

// NODE_OPTIONS's words as Node splits them: spaces (only) separate them, double
// quotes group (and are dropped), and within quotes a backslash escapes the
// next character; outside them a backslash is itself.
function nodeOptionsWords(s: string): string[] {
  const out: string[] = [];
  let word = "", inWord = false, quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted && c === "\\" && i + 1 < s.length) {
      word += s[++i];
    } else if (c === '"') {
      quoted = !quoted;
      inWord = true;
    } else if (!quoted && c === " ") {
      if (inWord) out.push(word);
      word = "";
      inWord = false;
    } else {
      word += c;
      inWord = true;
    }
  }
  if (inWord) out.push(word);
  return out;
}

// (read once: the figure is fixed for the isolate, and Bun's
// getHeapStatistics takes about 12 ms a call, so reading it at every
// conversion of a big int made micropython's int_big_div time out there)
let cached = 0;
/** The memory the host gives this interpreter, in bytes, where it says so: the desktop app's engine does
 * (app/engine/thread.mjs, its heap's old generation exactly: all of the computer's memory), and the executable
 * (scripts/bun-parts.cjs); null elsewhere. */
export function hostMemory(g: any = globalThis): number | null {
  const n = g.__SAGEBRUSH_MEMORY__;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}
/** Whether this interpreter runs on the person's own computer, with no browser tab's limits: in the desktop app's
 * engine or the executable (hostMemory), or in the CLI on Node (not on Bun or Deno themselves, whose runs here are
 * the conformance tests'). */
export function nativeHost(g: any = globalThis): boolean {
  if (hostMemory(g) !== null) return true;
  const p = g.process;
  return !!p?.versions?.node && typeof p.getBuiltinModule === "function" && !p.versions.bun && !p.versions.deno;
}
/** Stops this thread for ms milliseconds, a second at most, and gives the time it goes on. */
export function pause(ms: number): number {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(1000, ms));
  return performance.now();
}
export function heapLimit(): number {
  return (cached ||= readHeapLimit());
}
function readHeapLimit(): number {
  const g: any = globalThis;
  const host = hostMemory();
  if (host !== null) return host;
  const flag = oldSpaceFlag();
  let n: any = null;
  try {
    n = g.process?.getBuiltinModule?.("node:v8")?.getHeapStatistics?.().heap_size_limit;
  } catch {
    // (no v8 module: not Node)
  }
  // (the old space is never past the whole heap: a flag V8 wrapped, or a percentage of more memory than Node took)
  if (flag !== null) return typeof n === "number" && n > 0 ? Math.min(flag, n) : flag;
  if (!(typeof n === "number" && n > 0)) n = g.performance?.memory?.jsHeapSizeLimit;
  if (!(typeof n === "number" && n > 0)) return 2 ** 30;
  return n <= 2 ** 30 ? Math.floor(n / 3) : n - 2 ** 28;
}

// The heap in use now, in bytes, where the host says: Node's used_heap_size
// (not Bun's or Deno's, which report another engine's; in the executable that
// Bun makes, its memoryUsage().heapUsed, a few microseconds), a browser's
// usedJSHeapSize (coarse: Chromium buckets it unless started with precise
// memory info); null where it cannot say.
function readUsedHeap(): number | null {
  const g: any = globalThis;
  try {
    const p = g.process;
    if (p?.versions?.v8 && !p.versions.bun && !p.versions.deno) {
      const n = p.getBuiltinModule?.("node:v8")?.getHeapStatistics?.().used_heap_size;
      return typeof n === "number" && n >= 0 ? n : null;
    }
    const n = p?.versions?.bun && hostMemory() !== null ? p.memoryUsage().heapUsed : g.performance?.memory?.usedJSHeapSize;
    return typeof n === "number" && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

/** What admitHeap reads, replaceable by tests (test/admit-heap.test.ts): the heap in use, and one full collection. */
export const heapProbe = { used: readUsedHeap, collect: () => fullGc() || bunGc() };
function bunGc(): boolean {
  const g: any = globalThis;
  if (hostMemory() === null || typeof g.Bun?.gc !== "function") return false;
  g.Bun.gc(true);
  return true;
}

// A large request is at least this part of the limit: only those read the
// host's figures (Bun's statistics cost about 12 ms a call), and where the
// host gives none, one may take at most a quarter of the limit.
export const LARGE_PART = 64;
export const UNKNOWN_PART = 4;

/** Admit an allocation of about `need` bytes at its peak, before it starts
 * (#956), or raise MemoryError, so that as far as the host's figures show, a
 * large request doesn't run the heap out:
 * - `need` against the whole limit first, as every guard did;
 * - a large `need` (limit/64 or more) against the heap free now: the host's
 *   figure for the heap in use, and if that leaves too little, one full
 *   collection (Node) and the figure again; where the host gives no figure,
 *   at most a quarter of the limit.
 * The free heap is a best reading, not a proof: a browser's figure is coarse,
 * and other live values may grow after. `what` names the work in the
 * message, as "converting an int of about 1234 digits". */
export function admitHeap(need: number, what: string): void {
  const limit = heapLimit();
  const mb = (n: number) => Math.ceil(n / 2 ** 20);
  if (need > limit) raise(T.MemoryError, `${what} needs about ${mb(need)} MiB, more than this session's ${mb(limit)} MiB`);
  if (need < limit / LARGE_PART) return;
  let used = heapProbe.used();
  if (used === null) {
    if (need > limit / UNKNOWN_PART)
      raise(T.MemoryError, `${what} needs about ${mb(need)} MiB, more than a quarter of this session's ${mb(limit)} MiB (this host doesn't say how much of it is free)`);
    return;
  }
  if (used + need <= limit) return;
  if (heapProbe.collect()) {
    const after = heapProbe.used();
    if (after !== null) used = after;
    if (used + need <= limit) return;
  }
  // (the free figure rounded down, so it always reads below the need it was compared with)
  raise(T.MemoryError, `${what} needs about ${mb(need)} MiB, but this session's heap has only about ${Math.floor(Math.max(0, limit - used) / 2 ** 20)} MiB free (of ${mb(limit)} MiB)`);
}
