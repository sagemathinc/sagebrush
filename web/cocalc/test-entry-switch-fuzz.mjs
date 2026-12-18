// ci: none (manual randomized regression search, exits 1 on a counterexample)
// bun web/cocalc/test-entry-switch-fuzz.mjs --seed 1 --count 1000 --steps 18 [--head-only]
// Each seed is independent. Replay with --seed N --count 1 and the same --steps,
// or pass --trace '["B","typeB","A"]'. --head-only skips the second build
// (master, or --base REF), never the no-switch control.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { browser, until } from "../test-broker-lib.mjs";

const { values: args } = parseArgs({ options: {
  seed: { type: "string", default: "1" }, count: { type: "string", default: "100" },
  steps: { type: "string", default: "18" }, "head-only": { type: "boolean" },
  trace: { type: "string" }, base: { type: "string", default: "master" },
} });
const [seed, count, steps] = [args.seed, args.count, args.steps].map(Number);
if (![seed, count, steps].every(Number.isSafeInteger) || seed < 0 || seed + count > 2 ** 32 || count < 1 || steps < 1)
  throw new Error("expected uint32 seeds and positive integer count and steps");
const trace = args.trace === undefined ? null : JSON.parse(args.trace);
const root = join(import.meta.dir, "../..");
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" });
const fixture = "web/cocalc/test-entry-switch-browser.page.js";
// The comparison tree can predate the fixture. Reuse the PR's page in both
// builds, exposing its private helpers only in the copy served by the test.
const page = await Bun.file(join(root, fixture)).exists() ? readFileSync(join(root, fixture), "utf8")
  : git("show", "bda599a5143e400ff0ce23b55a341d2ce55e646c:" + fixture);

async function run(base) {
  const site = mkdtempSync(join(tmpdir(), "entry-fuzz-"));
  const start = performance.now();
  let chrome, server;
  try {
    const entry = join(site, "entry.js");
    writeFileSync(entry, [
      ["createNotebook", "notebook/notebook.js"], ["WorkerKernel", "notebook/worker-kernel.js"],
      ["fakeSession", "cocalc/fake-session.js"], ["CocalcProjectStore", "cocalc/store.js"],
      ["wireEntryWrites, memoryKv", "cocalc/entry-writes.js"], ["Drafts", "cocalc/drafts.js"],
    ].map(([names, file]) => `export { ${names} } from ${JSON.stringify(join(root, "web", file))};`).join("\n"));
    // Read the comparison revision's modules without changing the checkout.
    const plugins = base ? [{ name: "comparison", setup(build) {
      build.onLoad({ filter: /\.(m?js|ts|css)$/ }, ({ path }) => {
        const file = relative(root, path);
        if (/^(web|src)\//.test(file)) return { contents: git("show", base + ":" + file), loader: file.endsWith(".mjs") ? "js" : file.split(".").pop() };
      });
    } }] : [];
    const b = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", plugins });
    if (!b.success) throw new Error(b.logs.join("\n"));
    const files = new Map([
      ["/", '<!doctype html><script type="module" src="/fuzz.js"></script>'],
      ["/all.js", b.outputs.find((x) => x.path.endsWith(".js"))],
      ["/fixture.js", page + "\nexport { setup, PATH, nbText, codeOf };"],
      ["/fuzz.js", Bun.file(join(import.meta.dir, "test-entry-switch-fuzz.page.js"))],
    ]);
    server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
      const path = new URL(req.url).pathname;
      return files.has(path) ? new Response(files.get(path), { headers: { "content-type": path === "/" ? "text/html" : "text/javascript" } }) : new Response(null, { status: 404 });
    } });
    chrome = await browser();
    const errors = [];
    chrome.listeners.push((method, params) => {
      if (method === "Runtime.exceptionThrown") errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    });
    await chrome.send("Page.navigate", { url: server.url.href });
    await until(() => chrome.ev("typeof window.fuzz === 'function'"));
    const totals = {};
    let failed = 0, controls = 0;
    const n = trace ? 1 : count;
    for (let i = seed; i < seed + n; i++) {
      const result = await chrome.ev(`window.fuzz(${i},${steps},${JSON.stringify(trace)})`);
      if (errors.length) throw new Error("page error at seed " + i + " " + errors.join("\n"));
      controls += result.controls;
      if (result.failures.length) failed++;
      for (const row of result.failures) {
        totals[row.property] = (totals[row.property] ?? 0) + 1;
        console.log(JSON.stringify({ build: base ?? "checkout", seed: i, ...row }));
      }
    }
    const ms = Math.round(performance.now() - start);
    console.log(JSON.stringify({ build: base ?? "checkout", seed, steps, n, controls, failed, totals, ms, msPer1000: Math.round(ms * 1000 / n) }));
    if (failed) process.exitCode = 1;
  } finally {
    server?.stop(true);
    rmSync(site, { recursive: true, force: true });
    await chrome?.close();
  }
}
await run(null);
if (!args["head-only"]) await run(git("rev-parse", "--verify", args.base + "^{commit}").trim());
