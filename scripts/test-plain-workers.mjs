// ci: census order=25
// ci: web-runner order=615 env=BUILT=1
// Where this site's pages start Python's interpreter outside the runner's frame (design/runner.md): each place in the
// sources, and in the built files (BUILT=1, after bun web/build.ts), is in the lists below with its reason, and no other
// is there. The interpreter's script is found by its name, wherever that stands (a helper function's, another name for
// the worker, a list of files), so a new place, by whatever way, changes a count here. A page starts its interpreters
// with notebook/page-kernel.ts, an agent's Python with notebook/page-worker.js.
//   node scripts/test-plain-workers.mjs      BUILT=1 node scripts/test-plain-workers.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
let fails = 0, checks = 0;
const ok = (c, what, more = "") => { checks++; console.log((c ? "ok   " : "FAIL ") + what + (c || !more ? "" : ": " + more)); if (!c) fails++; };
const FRAME = "in the frame, or what it is given", OFFLINE = "offline fallback", FOLLOWS = "own piece, follows";
// file: [lines with the script's name, why]
const SOURCES = {
  "web/notebook/page-worker.js": [1, "without the frame by design: the desktop app's, the tests'"],
  "web/notebook/page-kernel.ts": [1, `${OFFLINE}, for the person's own runs`],
  "web/index.html": [2, `${OFFLINE}; and the desktop app's`],
  "web/board/code.ts": [1, OFFLINE],
  "web/board/engine.ts": [1, FRAME],
  "web/notebook/runner-worker.js": [1, FRAME],
  "web/notebook/files-runner.js": [2, FRAME],
  "web/notebook/selftest-diagnose.js": [1, "whether the file is there, no worker"],
  "web/embed/index.html": [2, "embed example: no files"],
  "web/questions/index.html": [1, "its own questions: no files"],
  "web/shell/term-bridge.ts": [1, FOLLOWS],
  // (the one that runs what its address names)
  "web/space/src/run.ts": [1, FOLLOWS],
};
// a built file: [how often the script's name is in it, how often a worker is made of it by that name, why]
const BUILT = {
  "sagebrush-notebook.js": [4, 1, OFFLINE],
  "engine/*/sagebrush-notebook.js": [4, 1, OFFLINE],
  "agents/open-models.js": [4, 1, OFFLINE],
  "sagebrush-app.js": [5, 2, `${OFFLINE}; and the desktop app's`],
  "board/board.js": [8, 1, OFFLINE],
  "board/board-nosync.js": [8, 1, OFFLINE],
  "frame/board/index.html": [8, 1, OFFLINE],
  "sagebrush-latex-sandbox.js": [3, 0, FRAME],
  "sagebrush-share.js": [3, 0, FRAME],
  "sw.js": [2, 0, "the files it keeps"],
  "sagebrush-selftest.js": [1, 0, "whether the file is there, no worker"],
  "embed/index.html": [2, 2, "embed example: no files"],
  "shell/term-bridge.js": [1, 1, FOLLOWS],
  "space/chunks/*": [1, 1, FOLLOWS],
};

// ---- the sources (not the tests, nor what only builds or measures)
const files = execFileSync("git", ["ls-files", "-z", "--", "web"], { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 }).split("\0")
  .filter((f) => /\.(?:html|[cm]?[jt]s)$/.test(f) && !/(?:^|\/)test-|-(?:kit|rig|cases)\.mjs$|^web\/(?:build|bench|csp|serve|interrupt-classify)|^web\/(?:cloud|vendor|test-workers)\//.test(f) && existsSync(join(root, f)));
// (a line that is only a comment says nothing)
const named = (text) => text.split("\n").filter((l) => l.includes("sagebrush-worker") && !/^\s*(?:\/\/|\/?\*|<!--)/.test(l));
const seen = {};
for (const f of files) {
  const text = readFileSync(join(root, f), "utf8");
  if (text.includes("sagebrush-worker")) { const n = named(text); if (n.length) seen[f] = n; }
}
for (const f of new Set([...Object.keys(SOURCES), ...Object.keys(seen)])) {
  const [n, why] = SOURCES[f] ?? [0, "not in the list"], have = seen[f] ?? [];
  ok(have.length === n, `${f}: ${n} (${why})`, `${have.length} lines name the interpreter's script: ${JSON.stringify(have.map((l) => l.trim().slice(0, 160)))}`);
}

// ---- the two pages that are examples: no code comes to them from an address, a link or another window
const TAKES = /\blocation\.(?:search|hash|href)|URLSearchParams|["']message["']|\bonmessage\b|BroadcastChannel|\bopener\b|\breferrer\b|\bwindow\.name\b|\bfetch\(|\bimport\(/;
const MAY = {
  "web/embed/index.html": [],
  // (a part of the page shown or not, one of them this site's own LaTeX, and the instructor's view)
  "web/questions/index.html": [/^const FLAGS = Object\.fromEntries\(\[[\w", ]+\]\.map\(\(f\) => \[f, new URLSearchParams\(location\.search\)\.get\(f\) !== "0"\]\)\);$/, /^const loadLatex = \(\) => \(latexModule \?\?= FLAGS\.latex \? import\("\/sagebrush-latex\.js"\)/, /^[^`]*location\.hash === "#instructor"[^`]*$/],
};
for (const [f, may] of Object.entries(MAY)) {
  const other = readFileSync(join(root, f), "utf8").split("\n").map((l) => l.trim()).filter((l) => TAKES.test(l) && !may.some((r) => r.test(l)));
  ok(other.length === 0, `${f}: the code it runs is its own and what is typed there`, JSON.stringify(other.map((l) => l.slice(0, 160))));
}

// ---- the built files
if (process.env.BUILT) {
  const dist = join(root, "web", "dist"), key = (f) => f.replace(/^engine\/[^/]+\//, "engine/*/").replace(/^space\/chunks\/.*/, "space/chunks/*");
  const built = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /\.(?:js|mjs|html)$/.test(e.name) && e.name !== "sagebrush-worker.js").map((e) => join(e.parentPath, e.name).slice(dist.length + 1).replaceAll("\\", "/"));
  const got = {};
  for (const f of built) {
    const text = readFileSync(join(dist, f), "utf8"), n = text.split("sagebrush-worker").length - 1;
    if (n) (got[key(f)] ??= []).push([f, n, (text.match(/new Worker\((?:new URL\()?["'`][^"'`]*sagebrush-worker\.js/g) ?? []).length]);
  }
  ok(built.length > 50 && !!got["sagebrush-notebook.js"], `web/dist is built (${built.length} pages and scripts)`);
  for (const k of new Set([...Object.keys(BUILT), ...Object.keys(got)])) {
    const [n, w, why] = BUILT[k] ?? [0, 0, "not in the list"];
    // (a file this build leaves out is no place)
    for (const [f, m, x] of got[k] ?? []) ok(m === n && x === w, `built ${f}: ${n}, workers of it ${w} (${why})`, `the interpreter's script is named ${m} times, and ${x} workers are made of it`);
  }
}
console.log(fails ? `${fails} of ${checks} failed` : `all ${checks} passed`);
process.exit(fails ? 1 : 0);
