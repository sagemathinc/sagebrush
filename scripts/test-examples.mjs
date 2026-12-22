// ci: checks.3 order=97
// The examples gallery's CI (scripts/examples-lib.mjs and scripts/examples.mjs, plan U7 final f8c4313e):
// which examples a change selects, the shard matrix and its census at every boundary, the manifest's and
// paths' refusals (A1), SVG canonicalization and output normalization (A5), and the runner on the fixture
// corpus (test/fixtures/examples) with its mutations: changed output, an error, a hang, a stale preview.
// Needs `pnpm run build` (dist/) for the runner's part.
//   node --test scripts/test-examples.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  MATRIX_MAX,
  SHARD_MAX,
  census,
  committedOutputs,
  committedPreview,
  fontsMark,
  leaks,
  notebookFormProblem,
  previewMarkProblem,
  listExamples,
  manifestProblems,
  normalizeOutputs,
  pathProblem,
  select,
  shardCount,
  shardIds,
  sizeProblems,
  sha256,
  svgCanon,
} from "./examples-lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const FIX = join(here, "..", "test", "fixtures", "examples");
const ex = (id, extra = {}) => ({
  id,
  kind: id.split("/")[0],
  manifest: extra,
});
const CORPUS = [
  ex("board/b1"),
  ex("latex/plain"),
  ex("latex/sage-doc", { features: ["sagetex"] }),
  ex("notebook/n1"),
  ex("notebook/n2"),
];

test("select: each row of the trigger table", () => {
  const ids = (files, o) => select(files, CORPUS, o).ids;
  assert.deepEqual(ids(["examples/notebook/n1/main.ipynb"]), ["notebook/n1"]);
  assert.deepEqual(
    ids(["examples/notebook/gone/main.ipynb"]),
    [],
    "a removed example selects nothing",
  );
  assert.deepEqual(
    ids(["examples/schema.json"]),
    CORPUS.map((e) => e.id),
  );
  assert.deepEqual(
    ids(["scripts/examples-lib.mjs"]),
    CORPUS.map((e) => e.id),
  );
  assert.deepEqual(
    ids(["src/compile.ts"]),
    ["board/b1", "latex/sage-doc", "notebook/n1", "notebook/n2"],
    "engines: notebooks, boards, executable latex",
  );
  assert.deepEqual(ids(["web/board/render.ts"]), ["board/b1"]);
  assert.deepEqual(ids(["web/latex/engine/expand.ts"]), [
    "latex/plain",
    "latex/sage-doc",
  ]);
  // (examples/shared/: the LaTeX previews' one stylesheet, so the LaTeX examples; the test review's C2)
  assert.deepEqual(ids(["examples/shared/katex-preview.css"]), ["latex/plain", "latex/sage-doc"]);
  assert.deepEqual(ids(["README.md"]), []);
  // (the CPython package's own Python: in no module, and the CLI doesn't run it; its crate's Rust is the engine's)
  assert.deepEqual(ids(["engine/py/python/sagebrush/cli.py"]), []);
  assert.deepEqual(ids(["engine/py/test_mcp.py"]), []);
  assert.deepEqual(ids(["engine/py/src/lib.rs"]), ids(["src/compile.ts"]));
  assert.deepEqual(ids(["engine/py/fixtures/a.py"]), ids(["src/compile.ts"]));
  assert.deepEqual(
    ids(["README.md"], { all: true }),
    CORPUS.map((e) => e.id),
  );
});

test("shards: every selected id exactly once, at most SHARD_MAX per shard, at every boundary; over the matrix limit refused", () => {
  // (at each boundary of SHARD_MAX, 64 since the CI capacity ruling, Nov 22 2026, and at the matrix limit)
  for (const n of [0, 1, SHARD_MAX, SHARD_MAX + 1, 12 * SHARD_MAX, 12 * SHARD_MAX + 1, 20 * SHARD_MAX, SHARD_MAX * MATRIX_MAX]) {
    const all = Array.from(
      { length: n },
      (_, i) => `notebook/e${String(i).padStart(5, "0")}`,
    );
    const N = shardCount(n);
    assert.equal(N, Math.ceil(n / SHARD_MAX), `n=${n}`);
    const lists = Array.from({ length: N }, (_, k) => shardIds(all, k + 1, N));
    assert.deepEqual(census(all, lists), [], `n=${n}`);
    assert.ok(
      lists.every((l) => l.length <= SHARD_MAX && l.length > 0),
      `n=${n}: each shard 1 to ${SHARD_MAX}`,
    );
  }
  assert.throws(() => shardCount(SHARD_MAX * MATRIX_MAX + 1), /GitHub's matrix limit/);
});

test("census: missing, repeated, unselected and oversized shards", () => {
  assert.deepEqual(census(["a", "b"], [["a"]]), ["b: selected but never ran"]);
  assert.deepEqual(census(["a"], [["a"], ["a"]]), ["a: ran 2 times"]);
  assert.deepEqual(census(["a"], [["a", "z"]]), ["z: ran but wasn't selected"]);
  const big = Array.from({ length: SHARD_MAX + 1 }, (_, i) => `x${i}`);
  assert.match(census(big, [big]).join(), new RegExp(`more than ${SHARD_MAX}`));
});

test("paths (A1): only strict relative paths", () => {
  // (a/b/c/d.ipynb is at the depth limit, 4 segments; a/b/c/d/e, below, is past it)
  for (const ok of ["main.ipynb", "data/x.csv", "a b/c-d_e.f.txt", "a/b/c/d.ipynb"])
    assert.equal(pathProblem(ok), null, ok);
  for (const bad of [
    "",
    "../x",
    "a/../b",
    "/abs",
    "a\\b",
    "%2e%2e/x",
    "a%2fb",
    ".hidden",
    "a/./b",
    "a/b/c/d/e",
    "a/x?y",
    "é.txt",
  ])
    assert.ok(pathProblem(bad), JSON.stringify(bad));
});

test("manifests: the schema by kind, and the folder's real files", () => {
  const tags = ["basics"];
  const base = {
    title: "T",
    summary: "S",
    tags: ["basics"],
    level: "intro",
    main: "main.ipynb",
    files: ["main.ipynb"],
    author: "A",
    license: "MIT",
    mode: "python",
  };
  assert.deepEqual(
    manifestProblems(base, "notebook", ["example.json", "main.ipynb"], tags),
    [],
  );
  const p = (
    m,
    kind = "notebook",
    present = ["example.json", ...(m.files ?? [])],
  ) => manifestProblems(m, kind, present, tags).join("; ");
  assert.match(p({ ...base, extra: 1 }), /unknown field "extra"/);
  assert.match(p({ ...base, title: undefined }), /title/);
  assert.match(p({ ...base, tags: ["nope"] }), /tags/);
  assert.match(p({ ...base, license: "CC-BY-4.0" }), /license: MIT/);
  assert.match(p({ ...base, mode: undefined }), /mode/);
  assert.match(p({ ...base, main: "other.ipynb" }), /main: one of the files/);
  assert.match(p({ ...base, files: ["main.ipynb", "Main.ipynb"] }), /collides/);
  assert.match(
    p({ ...base, files: ["main.ipynb", "d", "d/x"] }),
    /both a file and a folder/,
  );
  assert.match(p({ ...base, files: ["main.ipynb", "../x"] }), /"\.\.\/x"/);
  assert.match(
    p(base, "notebook", ["example.json", "main.ipynb", "stray.txt"]),
    /stray\.txt: in the folder but not in files/,
  );
  assert.match(
    p(base, "notebook", ["example.json"]),
    /main\.ipynb: listed but missing/,
  );
  assert.match(
    p({ ...base, loose: [{ cell: 0, output: 0, compare: "type-only" }] }),
    /loose/,
  );
  const tex = {
    ...base,
    mode: undefined,
    main: "main.tex",
    files: ["main.tex"],
  };
  delete tex.mode;
  assert.equal(p(tex, "latex"), "");
  assert.match(
    p({ ...tex, features: ["sagetex", "wysiwyg"] }, "latex"),
    /features/,
  );
  assert.match(p({ ...tex, mode: "python" }, "latex"), /unknown field "mode"/);
  assert.match(
    p({ ...tex, main: "main.ipynb", files: ["main.ipynb"] }, "latex"),
    /main: a \.tex file/,
  );
});

test("SVG canonicalization: generated ids don't matter, coordinates do (no rounding)", () => {
  const svg = (id, y) =>
    `<svg><defs><clipPath id="${id}"><rect/></clipPath></defs><path clip-path="url(#${id})" d="M 0 0 L 1 ${y}"/><use href="#${id}"/></svg>`;
  assert.equal(
    sha256(svgCanon(svg("p7a3f9e2b1c", "1"))),
    sha256(svgCanon(svg("p0d4e88aa9f", "1"))),
  );
  assert.notEqual(
    sha256(svgCanon(svg("p7a3f9e2b1c", "1"))),
    sha256(svgCanon(svg("p7a3f9e2b1c", "1.0001"))),
  );
  assert.equal(
    svgCanon('<svg id="title"/>'),
    '<svg id="title"/>',
    "a name, not a generated id, is kept",
  );
  // (the render's own stamps are dropped: two renders differing only in them hash the same)
  const stamped = (g, t) => `<svg data-generated="${g}"><g data-timestamp="${t}"><path d="M 0 0 L 1 1"/></g></svg>`;
  assert.equal(
    sha256(svgCanon(stamped("2026-11-05T17:00:00Z", "1"))),
    sha256(svgCanon(stamped("2026-11-06T09:30:00Z", "1762419000"))),
  );
});

test("committed outputs (r4.1): an image keeps its text/plain, not its interactive forms; the rest as it came", () => {
  const scene = {
    output_type: "display_data",
    data: {
      "application/vnd.sagebrush.scene3d+json": { polys: [1, 2, 3] },
      "image/svg+xml": "<svg/>",
      "text/html": "<div class=sb3d>...</div>",
      "text/plain": "Graphics3d",
    },
    metadata: { "text/html": { isolated: true }, "image/svg+xml": { w: 1 } },
  };
  const html = { output_type: "display_data", data: { "text/html": "<table/>", "text/plain": "t" } };
  const stream = { output_type: "stream", name: "stdout", text: "x\n" };
  assert.deepEqual(committedOutputs([scene, html, stream]), [
    { output_type: "display_data", data: { "image/svg+xml": "<svg/>", "text/plain": "Graphics3d" }, metadata: { "image/svg+xml": { w: 1 } } },
    html,
    stream,
  ]);
  assert.deepEqual(committedOutputs(undefined), []);
});

test("committed previews (r4.1): KaTeX's shared stylesheet as a marker naming its sha256; the marker checked", () => {
  const css = "@font-face{font-display:block;font-family:KaTeX_AMS;src:url(data:font/woff2;base64,AAAA)}.katex{x:1}";
  const page = `<!doctype html><style>${css}</style>\n<style>.tex-page{}</style><p>$x$</p>`;
  const h = sha256(css);
  assert.deepEqual(committedPreview(page), { html: `<!doctype html>${fontsMark(h)}\n<style>.tex-page{}</style><p>$x$</p>`, fonts: css });
  assert.equal(committedPreview("<p>none</p>").fonts, null);
  assert.equal(committedPreview(`<style>${css}</style><style>${css}</style>`).fonts, null, "two: neither is taken for the shared one");
  const committed = committedPreview(page).html;
  assert.equal(previewMarkProblem(committed, h), null);
  assert.match(previewMarkProblem(committed, sha256(css + " ")), /names a stylesheet .* that isn't examples\/shared\/katex-preview\.css/);
  assert.match(previewMarkProblem(committed, null), /katex-preview\.css is missing/);
  assert.match(previewMarkProblem(committed + fontsMark(h), h), /2 shared-stylesheet markers, not 1/);
});

test("sizes (section 5, r4.1): a notebook's sources without its outputs; its outputs at most 1 MB", () => {
  const dir = mkdtempSync(join(process.env.TMPDIR || tmpdir(), "examples-size-"));
  const m = { main: "main.ipynb", files: ["main.ipynb"] };
  const nb = (outputBytes) => ({
    cells: [{ cell_type: "code", metadata: {}, source: "1", outputs: [{ output_type: "stream", name: "stdout", text: "x".repeat(outputBytes) }], execution_count: null }],
    metadata: {},
    nbformat: 4,
    nbformat_minor: 5,
  });
  writeFileSync(join(dir, "main.ipynb"), JSON.stringify(nb(600 * 1024), null, 1) + "\n");
  assert.deepEqual(sizeProblems(dir, m), [], "600 KB of outputs: within the outputs' limit, not counted as sources");
  writeFileSync(join(dir, "main.ipynb"), JSON.stringify(nb(1100 * 1024), null, 1) + "\n");
  assert.match(sizeProblems(dir, m).join(), /its outputs: \d+ bytes, more than 1048576/);
  // (minified, the same outputs measure the same: the canonical form, not the file's formatting; the hardening review r4.1-1)
  writeFileSync(join(dir, "main.ipynb"), JSON.stringify(nb(1100 * 1024)));
  assert.match(sizeProblems(dir, m).join(), /its outputs: \d+ bytes, more than 1048576/, "minified");
  // (the case a file-size difference missed: 1.05 MB of outputs beside a source whose pretty form has ~120 KB more
  // whitespace than its minified one, read minified: file size minus the pretty source came to under 1 MB)
  const nested = nb(1050 * 1024);
  nested.metadata = { a: new Array(30000).fill(0) };
  writeFileSync(join(dir, "main.ipynb"), JSON.stringify(nested));
  assert.match(sizeProblems(dir, m).join(), /its outputs: \d+ bytes, more than 1048576/, "minified, with a nested source");
  assert.match(notebookFormProblem(JSON.stringify(nb(1))), /not in the runner's form/);
  assert.equal(notebookFormProblem(JSON.stringify(nb(1), null, 1) + "\n"), null);
  const big = nb(0);
  big.cells[0].source = "#".repeat(210 * 1024);
  writeFileSync(join(dir, "main.ipynb"), JSON.stringify(big, null, 1) + "\n");
  assert.match(sizeProblems(dir, m).join(), /main\.ipynb: \d+ bytes, more than 204800/);
});

test("normalization (A5): streams joined, HTML exact, images hashed, errors and loose outputs", () => {
  const n = (outs, loose) => normalizeOutputs(outs, loose);
  assert.deepEqual(
    n([
      { output_type: "stream", name: "stdout", text: "a" },
      { output_type: "stream", name: "stdout", text: ["b", "\n"] },
    ]).outputs,
    [{ stream: "stdout", text: "ab\n" }],
  );
  const html = (t) =>
    n([{ output_type: "display_data", data: { "text/html": t } }]).outputs;
  assert.notDeepEqual(
    html("<pre>a  b</pre>"),
    html("<pre>a b</pre>"),
    "<pre> whitespace is compared",
  );
  const png = (b) =>
    n([
      {
        output_type: "display_data",
        data: { "image/png": Buffer.from(b).toString("base64") },
      },
    ]).outputs[0].rich["image/png"];
  assert.equal(png("x"), "sha256:" + sha256("x"));
  assert.notEqual(png("x"), png("y"));
  assert.match(
    n([
      {
        output_type: "error",
        ename: "ZeroDivisionError",
        evalue: "division by zero",
      },
    ]).error,
    /ZeroDivisionError/,
  );
  assert.deepEqual(
    n(
      [{ output_type: "stream", name: "stdout", text: "changes every run" }],
      (i) => i === 0,
    ).outputs,
    [{ loose: "stream" }],
  );
  const out = [
    [{ stream: "stdout", text: "/tmp/example-XYZ/work 2026-11-03" }],
  ];
  assert.deepEqual(
    leaks(out, {
      tmp: "/tmp/example-XYZ",
      date: "2026-11-03",
      host: "nohost-here",
    }),
    [
      "the run's temporary folder (/tmp/example-XYZ)",
      "today's date (2026-11-03)",
    ],
  );
  // (the host's name is reported too, when an output holds it)
  assert.deepEqual(
    leaks([[{ stream: "stdout", text: "built on build-host-7 today" }]], { host: "build-host-7" }),
    ["the host name (build-host-7)"],
  );
  // (the checkout's own path, as help's "File:" line printed it on one machine and not another)
  assert.deepEqual(
    leaks([[{ stream: "stdout", text: "Type: method\nFile:      /scratch/sb/lib/_sage_modular.py\n" }]], { checkout: "/scratch/sb" }),
    ["the checkout's path (/scratch/sb)"],
  );
  assert.deepEqual(leaks([[{ stream: "stdout", text: "File: lib/_sage_modular.py" }]], { checkout: "/scratch/sb" }), []);
});

// ---- the runner, on the fixture corpus (needs dist/)
const run = (args, env = {}) =>
  spawnSync(process.execPath, [join(here, "examples.mjs"), ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 300_000,
  });
const copy = () => {
  const d = join(
    mkdtempSync(join(process.env.TMPDIR || tmpdir(), "examples-fix-")),
    "examples",
  );
  cpSync(FIX, d, { recursive: true });
  return d;
};

test("the fixture corpus validates, and every fixture runs and matches what is committed", () => {
  const v = run(["validate", "--root", FIX]);
  assert.equal(v.status, 0, v.stderr);
  const ids = listExamples(FIX).map((e) => e.id);
  assert.deepEqual(ids, [
    "board/hello",
    "latex/article",
    "notebook/hello-python",
    "notebook/sage-basics",
  ]);
  const r = run(["run", ...ids, "--root", FIX]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const id of ids)
    assert.match(r.stdout, new RegExp(`^ok {3}${id} `, "m"));
});

test("the runner fails a changed output, an error, a hang (killed at the deadline) and a stale preview", () => {
  const root = copy();
  const nbFile = join(root, "notebook", "hello-python", "main.ipynb");
  const nb = JSON.parse(readFileSync(nbFile, "utf8"));
  const code = nb.cells.filter((c) => c.cell_type === "code");
  code[1].outputs[0].text = "0 0\n1 1\n2 5\n";
  writeFileSync(nbFile, JSON.stringify(nb));
  let r = run(["run", "notebook/hello-python", "--root", root]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /the outputs differ from the committed ones, first at code cell 2: now .*0 0\\n1 1\\n2 4/);
  code[1].source = "1/0";
  writeFileSync(nbFile, JSON.stringify(nb));
  r = run(["run", "notebook/hello-python", "--root", root]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /cell 2 raised/);
  code[1].source = "while True:\n    pass";
  writeFileSync(nbFile, JSON.stringify(nb));
  const t = Date.now();
  r = run(["run", "notebook/hello-python", "--root", root], {
    EXAMPLES_DEADLINE_MS: "3000",
  });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /killed at 3 s/);
  assert.ok(Date.now() - t < 20_000, "killed promptly");
  // (a board whose code item raises fails, through board check's report)
  const bFile = join(root, "board", "hello", "main.board.json");
  const board = JSON.parse(readFileSync(bFile, "utf8"));
  const items = JSON.stringify(board).match(/"code":"[^"]*"/g) ?? [];
  assert.ok(items.length > 0, "the fixture board has a code item");
  writeFileSync(bFile, JSON.stringify(board).replace(items[0], '"code":"1/0"'));
  r = run(["run", "board/hello", "--root", root]);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /board check failed/);
  // (a .board.json without its format header doesn't validate: the runner would take it for an older board)
  delete board.format;
  writeFileSync(bFile, JSON.stringify(board));
  r = run(["validate", "--root", root]);
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /board\/hello: main: a \.board\.json needs "format": "sagebrush-board"/);
  // (a stylesheet that isn't the corpus's one copy: validate refuses the markers, the run the render; the hardening review r4.1-2)
  const shared = join(root, "shared", "katex-preview.css");
  const css = readFileSync(shared, "utf8");
  writeFileSync(shared, css.replace("font-display:block", "font-display:swap"));
  r = run(["validate", "--root", root]);
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /latex\/article: preview\.html's marker names a stylesheet .* that isn't examples\/shared\/katex-preview\.css/);
  r = run(["run", "latex/article", "--root", root]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /the render's KaTeX stylesheet .* isn't examples\/shared\/katex-preview\.css/);
  writeFileSync(shared, css);
  writeFileSync(join(root, "latex", "article", "preview.html"), "<p>stale</p>");
  r = run(["run", "latex/article", "--root", root]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /preview\.html differs/);
});

test("the runner fails an output that holds the run's temporary folder", () => {
  // (a notebook printing its working directory: the run's folder, which no committed output may hold)
  const root = copy();
  const nbFile = join(root, "notebook", "hello-python", "main.ipynb");
  const nb = JSON.parse(readFileSync(nbFile, "utf8"));
  nb.cells.filter((c) => c.cell_type === "code")[0].source = "import os\nprint(os.getcwd())";
  writeFileSync(nbFile, JSON.stringify(nb));
  const r = run(["run", "notebook/hello-python", "--root", root]);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /an output holds the run's temporary folder/);
});

test("the runner fails an output that holds the checkout's own path", () => {
  // (a notebook printing the checkout's path, as help's "File:" line once did: another machine's differs; the test review's L2)
  const root = copy();
  const nbFile = join(root, "notebook", "hello-python", "main.ipynb");
  const nb = JSON.parse(readFileSync(nbFile, "utf8"));
  const checkout = realpathSync(join(here, ".."));
  nb.cells.filter((c) => c.cell_type === "code")[0].source = `print(${JSON.stringify(join(checkout, "lib", "x.py"))})`;
  writeFileSync(nbFile, JSON.stringify(nb, null, 1) + "\n");
  const r = run(["run", "notebook/hello-python", "--root", root]);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /an output holds the checkout's path/);
});

test("run --update keeps each cell's own metadata: Jupyter's source_hidden and outputs_hidden, and the rest", () => {
  // (a notebook's hidden setup and hidden output are its cells' metadata; --update rewrites outputs only; the test review's C1/C2)
  const root = copy();
  const nbFile = join(root, "notebook", "hello-python", "main.ipynb");
  const nb = JSON.parse(readFileSync(nbFile, "utf8"));
  const code = nb.cells.filter((c) => c.cell_type === "code");
  const metas = [{ jupyter: { source_hidden: true }, tags: ["setup"] }, { jupyter: { outputs_hidden: true } }];
  code[0].metadata = metas[0];
  code[1].metadata = metas[1];
  for (const c of code) c.outputs = [];
  writeFileSync(nbFile, JSON.stringify(nb, null, 1) + "\n");
  const r = run(["run", "notebook/hello-python", "--root", root, "--update"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const after = JSON.parse(readFileSync(nbFile, "utf8")).cells.filter((c) => c.cell_type === "code");
  assert.deepEqual(after.slice(0, 2).map((c) => c.metadata), metas);
  assert.ok(after.every((c) => c.outputs.length > 0), "the outputs were rewritten");
});

test("the corpus's hidden-setup keeps its flags: the setup cell's code hidden, the long check's output hidden", () => {
  // (the example's point, and what the Examples panel honours (work order 1); the test review's C1/C2)
  const nb = JSON.parse(readFileSync(join(here, "..", "examples", "notebook", "hidden-setup", "main.ipynb"), "utf8"));
  const code = nb.cells.filter((c) => c.cell_type === "code");
  assert.deepEqual(
    code.map((c) => c.metadata?.jupyter ?? null),
    [{ source_hidden: true }, null, null, { outputs_hidden: true }],
  );
  assert.ok(code.every((c) => c.source.length > 0 && c.outputs !== undefined), "every cell still has its code");
  assert.ok(code[3].outputs.length > 0, "the hidden output is still committed");
});

test("every LaTeX example and fixture with \\maketitle sets \\date: a committed preview never holds today's date", () => {
  // (no \date prints \today, so the committed preview.html stops matching its render at midnight UTC: master went red
  // on Nov 6 at 00:00Z from test/fixtures/examples/latex/article; the agents ui agent's diagnosis)
  const roots = [FIX, join(here, "..", "examples")];
  const tex = [];
  for (const r of roots)
    for (const e of listExamples(r))
      if (e.kind === "latex" && e.manifest)
        for (const f of e.manifest.files) if (f.endsWith(".tex")) tex.push(join(e.dir, f));
  assert.ok(tex.length > 10, `found the LaTeX sources (${tex.length})`);
  const bare = tex.filter((f) => {
    const t = readFileSync(f, "utf8").replace(/(^|[^\\])%.*$/gm, "$1");
    return /\\maketitle\b/.test(t) && !/\\date\s*\{/.test(t);
  });
  assert.deepEqual(bare, []);
});

test("validate refuses a notebook that isn't in the runner's own form", () => {
  // (the same notebook minified: its outputs would churn on the next --update; the test review's N2)
  const root = copy();
  const nbFile = join(root, "notebook", "hello-python", "main.ipynb");
  writeFileSync(nbFile, JSON.stringify(JSON.parse(readFileSync(nbFile, "utf8"))));
  const r = run(["validate", "--root", root]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout + r.stderr, /notebook\/hello-python: .*not in the runner's form/);
});

test("ci shards and their census, end to end", () => {
  const root = copy();
  const ids = listExamples(root).map((e) => e.id);
  const out = mkdtempSync(
    join(process.env.TMPDIR || tmpdir(), "examples-ran-"),
  );
  const env = { EXAMPLES_IDS: JSON.stringify(ids) };
  for (const k of [1, 2]) {
    const r = run(
      [
        "ci",
        "--shard",
        String(k),
        "--of",
        "2",
        "--ran",
        join(out, "made-by-ci", `ran-${k}.json`),
        "--root",
        root,
      ],
      env,
    );
    assert.equal(r.status, 0, r.stdout + r.stderr);
  }
  // (each shard made the folder its --ran file goes in: CI's runner temp has none)
  let c = run(["census", "--ran-dir", join(out, "made-by-ci")], env);
  assert.equal(c.status, 0, c.stderr);
  assert.match(c.stdout, /census: 2 shards, 4 runs: ok/);
  writeFileSync(join(out, "made-by-ci", "ran-2.json"), "[]\n");
  c = run(["census", "--ran-dir", join(out, "made-by-ci")], env);
  assert.equal(c.status, 1);
  assert.match(c.stderr, /selected but never ran/);
  // (an empty or missing selection is a wiring fault, never a vacuous pass: the jobs run only for a selection; B2)
  for (const bad of ["", "[]", "{}", "[1]", "not json"]) {
    c = run(["census", "--ran-dir", join(out, "made-by-ci")], { EXAMPLES_IDS: bad });
    assert.equal(c.status, 1, `census, EXAMPLES_IDS ${JSON.stringify(bad)}`);
    assert.match(c.stderr, /EXAMPLES_IDS is .*not the selection/);
  }
  c = run(["ci", "--shard", "1", "--of", "1", "--ran", join(out, "x.json"), "--root", root], { EXAMPLES_IDS: "" });
  assert.equal(c.status, 1);
  assert.match(c.stderr, /EXAMPLES_IDS is "", not the selection/);
});
