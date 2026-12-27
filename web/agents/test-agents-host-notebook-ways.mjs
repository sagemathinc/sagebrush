// ci: web-artifacts.4 order=12 runner=bun chrome
// A notebook that runs on a paired host while the way to that host changes (page/host-way.ts), in headless Chromium against
// the assembled host, the built sagebrush program and a real relay that is far away (100 ms each way). The page goes over
// from the relay to the host's own port in the middle of a cell, and back when that port breaks: what the cell prints comes
// whole, once and in order; cells run and Stop pressed as the way changes reach the kernel once, in the order they were
// pressed; one kernel has them all, and nothing is said about it.
//   pnpm run build && SAGEBRUSH_AGENTS=1 bun web/build.ts && node scripts/build-cli.mjs
//   CHROME=google-chrome bun web/agents/test-agents-host-notebook-ways.mjs
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import "../own-home.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { hostPage } from "./host-page-kit.mjs";
import { slowWay } from "./slow-way.mjs";

process.env.SB_SAGEBRUSH ??= JSON.stringify(["bun", join(dirname(fileURLToPath(import.meta.url)), "..", "..", "build", "cli", "pyjs.cjs")]);
// (the host's own port is reached through one that can be cut: its hello says that one)
let near = null;
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) {
  if (v.name !== "hello") return register.call(this, v);
  register.call(this, { ...v, handler: async (p, c) => { const r = await v.handler(p, c); return near ? { ...r, loopback: { ...r.loopback, port: near.port } } : r; } });
};
const ticks = (n) => `import time as t${n}\nfor i${n} in range(60):\n    print("${"abc"[n]}%d;" % i${n}, end="", flush=True)\n    t${n}.sleep(0.05)`;
const CODE = {
  first: `x = 41\nprint("x is", x)`, t0: ticks(0), t1: ticks(1),
  ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`o${i}`, `open("order.txt", "a").write("${i}")\nprint("ran ${i}")`])),
  long: `import time as t9\nopen("long.txt", "a").write("l")\nfor i9 in range(600):\n    t9.sleep(0.1)`,
  after: `print("still", x)`,
};

const home = mkdtempSync(join(tmpdir(), "sb-nbways-")), proj = join(home, "proj");
mkdirSync(proj);
process.on("exit", () => rmSync(home, { recursive: true, force: true }));

await hostPage("host-notebook-ways page", { ms: 100 }, async (K) => {
  const { ok, ev, seen, until, press, sleep } = K, H = K.host("lab box", { home, work: join(home, "work") });
  near = slowWay(H.transport.loopbackPort, 0);
  writeFileSync(join(proj, "run.ipynb"), JSON.stringify({ cells: Object.entries(CODE).map(([id, source]) => ({ cell_type: "code", id, metadata: {}, source, execution_count: null, outputs: [] })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }));
  const there = async (on) => { for (const t = Date.now(); Date.now() - t < 10_000; await sleep(20)) if (near.size > 0 === on) return true; return false; };
  /** over to the port, or back to the relay as it breaks */
  const toPort = async () => { near.hold(false); await ev(`(window.dispatchEvent(new Event("online")), true)`); return there(true); };
  const toRelay = async () => { near.hold(true); near.cut(); return there(false); };
  const LOC = `machine:${H.transport.keys.id}`, row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JSON.stringify(LOC)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name)})`;
  const nb = `[...document.querySelectorAll('#artifacts .nb-root')].find((x) => x.offsetParent !== null)`;
  const cell = (k) => `[...${nb}.querySelectorAll('.cell')].find((c) => c.querySelector('textarea')?.value === ${JSON.stringify(CODE[k])})`;
  const out = (k) => `(${cell(k)}?.querySelector('.out')?.innerText ?? "").trim()`, idle = (k) => `!/running|queued/.test(${cell(k)}?.className ?? "running")`;
  const run = (k) => press(`${cell(k)}.querySelector('.runb')`), file = (f) => { try { return readFileSync(join(proj, f), "utf8"); } catch { return ""; } };
  const whole = (n) => Array.from({ length: 60 }, (_, i) => `${"abc"[n]}${i};`).join("");

  // (one with a formula and a picture-less Markdown cell, whose drawing touches the notebook as it opens)
  const at = join(proj, "still.ipynb"), first = JSON.stringify({ cells: Array.from({ length: 60 }, (_, i) => (i % 2 ? { cell_type: "code", id: `c${i}`, metadata: {}, source: `x${i} = ${i}`, execution_count: 200 - i, outputs: [{ output_type: "stream", name: "stdout", text: `${i}\n` }] } : { cell_type: "markdown", id: `m${i}`, metadata: {}, source: `# Part ${i}\n\n$x^{${i}}$ and \`\`x\`\`` })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }, null, 1);
  writeFileSync(at, first); writeFileSync(join(proj, "empty.md"), ""); const made = statSync(at);

  near.hold(true);
  const paired = await K.pair(H);
  await until(`!!${row("proj")}`, 15000);
  await press(row("proj"));
  await until(`!!${row("run.ipynb")}`, 10000);
  await until(`!!${row("still.ipynb")} && !!${row("empty.md")}`, 10000);
  await ev(`(window.__said = [], new MutationObserver(() => { for (const e of document.querySelectorAll("#artifacts *")) if (!e.children.length && /^(Saving|Saved)/.test(e.textContent) && window.__said.at(-1) !== e.textContent) window.__said.push(e.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true }), true)`);
  await press(row("still.ipynb")); await until(`${nb}?.querySelectorAll(".cell").length >= 60`, 15000); await sleep(3000);
  const words = await ev(`window.__said`), kept = statSync(at);
  ok("NW-still", words.some((t) => t.startsWith("Saved")) && !words.some((t) => t.startsWith("Saving")) && readFileSync(at, "utf8") === first && kept.mtimeMs === made.mtimeMs && kept.ino === made.ino, "a notebook only opened says Saved all along, and its file isn't written", words);
  await press(row("empty.md"));
  ok("NW-empty", await seen(`[...document.querySelectorAll("#artifacts .mb.doc")].some((e) => e.offsetParent !== null)`, 8000), "an empty Markdown file opens in the editor");
  await press(row("run.ipynb"));
  await until(`!!${nb} && !!${cell("first")}`);
  await run("first");
  ok("NW-relay", paired && near.size === 0 && await seen(`${out("first")} === "x is 41"`, 60000), "a cell runs on the host, through the relay", await ev(out("first")));
  await K.listen();

  await run("t0");
  await until(`/a5;/.test(${out("t0")})`, 15000);
  const over = await toPort();
  await until(idle("t0"));
  ok("NW-over", over && await ev(out("t0")) === whole(0), "the page goes over to the host's port in the middle of a cell: its output is whole, once and in order", [over, await ev(out("t0"))]);
  await run("t1");
  await until(`/b5;/.test(${out("t1")})`, 15000);
  const back = await toRelay();
  await until(idle("t1"));
  ok("NW-back", back && await ev(out("t1")) === whole(1), "…and so as that port breaks and the relay takes over", [back, await ev(out("t1"))]);

  // (each pressed some milliseconds after the one before, over a change to the port and one back)
  const going = (async () => { await sleep(120); const a = await toPort(); await sleep(150); return a && await toRelay(); })();
  for (let i = 0; i < 6; i++) { await run(`o${i}`); await sleep(90); }
  const changed = await going;
  await seen(Array.from({ length: 6 }, (_, i) => `${out(`o${i}`)} === "ran ${i}"`).join(" && "), 20000);
  ok("NW-order", changed && file("order.txt") === "012345", "cells run while the way changes twice: each is run once, in the order they were pressed", [changed, file("order.txt")]);

  await sleep(500);
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await sleep(1300); // (a click just after the button became Stop isn't one)
  const stop = toPort();
  await run("long");
  const moved = await stop, stopped = await seen(`/KeyboardInterrupt/.test(${out("long")}) && ${idle("long")}`, 10000);
  await run("after");
  ok("NW-stop", moved && stopped && await seen(`${out("after")} === "still 41"`, 10000) && file("long.txt") === "l", "Stop pressed as the way changes stops the cell, and the variables are kept", [moved, stopped, await ev(out("after")), file("long.txt")]);
  ok("NW-one", H.kernels.count() === 1 && await K.quiet(), "one kernel there all along, and the page never says that the host is away", [H.kernels.count(), await ev(`window.away`)]);
  near.stop();
});
