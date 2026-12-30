import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startKernel } from "./kernel-harness";

// Every documented way of starting Sagebrush on a computer, and which engine ran. The ways are read from the documents'
// own command lines: a command there that no way below knows fails the first test, so a new way comes with its row. The
// rows run an install as npm makes it (the package, its pins and the platform's package), with nothing of Sagebrush's in
// the environment: what chooses the engine is the program itself. They need the built bundle, the addon
// (SAGEBRUSH_ADDON and SAGEBRUSH_ADDON_SHA256: scripts/native-ci.sh sets them) and, for theirs, bun and deno.
const ROOT = join(__dirname, "..", "..");
const PKG = join(ROOT, "packages", "sagebrush");
const { SAGEBRUSH_ADDON: ADDON, SAGEBRUSH_ADDON_SHA256: SUM } = process.env;
const PLATFORM = `${process.platform}-${process.arch}${process.platform === "linux" ? "-gnu" : ""}`;
const skip = !ADDON || !SUM || process.env.SAGEBRUSH_ENGINE === "wasm" ? "SAGEBRUSH_ADDON and SAGEBRUSH_ADDON_SHA256 aren't set"
  : !existsSync(join(PKG, "dist", "sagebrush.cjs")) ? "the package isn't built (node scripts/build-cli.mjs)" : false;
const env: Record<string, string | undefined> = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("SAGEBRUSH_")));
const SAID = "native a verified native engine";
const ASK = "import sagebrush\ni = sagebrush.engine_info()\nprint(i['backend'], i['why'])\n";
const base = mkdtempSync(join(tmpdir(), "sb-ways-"));
test.after(() => rmSync(base, { recursive: true, force: true }));

/** An install as npm makes it; its launcher. */
function install(name: string): { dir: string; launcher: string } {
  const dir = join(base, name), to = join(dir, "node_modules", "sagebrush"), native = join(dir, "node_modules", "@sagemathinc", `sagebrush-native-${PLATFORM}`);
  mkdirSync(join(to, "bin"), { recursive: true });
  mkdirSync(native, { recursive: true });
  for (const f of ["package.json", "bin/sagebrush.cjs", "bin/native-choice.cjs"]) copyFileSync(join(PKG, f), join(to, f));
  cpSync(join(PKG, "dist"), join(to, "dist"), { recursive: true });
  writeFileSync(join(to, "native-pins.json"), JSON.stringify({ [PLATFORM]: { sha256: SUM, glibc: "2.17", version: "0.0.0" } }));
  writeFileSync(join(native, "package.json"), JSON.stringify({ name: `@sagemathinc/sagebrush-native-${PLATFORM}`, version: "0.0.0" }));
  copyFileSync(ADDON!, join(native, "sagebrush.node"));
  return { dir, launcher: join(to, "bin", "sagebrush.cjs") };
}
let installed: ReturnType<typeof install> | undefined;
const launcher = () => (installed ??= install("npx")).launcher;
const file = (name: string, text: string) => { const p = join(base, name); writeFileSync(p, text); return p; };
const has = (cmd: string) => spawnSync(cmd, ["--version"]).status === 0;
/** a command's output, from another folder than the package's */
const run = (cmd: string[], input = "", more: Record<string, string> = {}) => {
  const r = spawnSync(cmd[0], cmd.slice(1), { cwd: base, env: { ...env, ...more }, input, encoding: "utf8", timeout: 120_000 });
  assert.equal(r.status, 0, `${cmd.slice(1).join(" ")}: ${r.stdout}${r.stderr}`);
  return r.stdout;
};
const npx = (...args: string[]) => run([process.execPath, launcher(), ...args]);
const says = (out: string) => assert.equal(out.trim(), SAID);

/** for a way whose language has no engine_info: the program's threads write down each native library and each WebAssembly module they load */
const watched = (args: string[]) => {
  const log = join(base, "loaded.txt"), hook = file("watch.cjs", `const fs = require("node:fs"), note = (s) => fs.appendFileSync(${JSON.stringify(log)}, s + "\\n");
const open = process.dlopen; process.dlopen = function (m, f, ...a) { const r = open.call(this, m, f, ...a); note("native"); return r; };
const M = WebAssembly.Module; WebAssembly.Module = new Proxy(M, { construct(t, a) { note("wasm " + a[0].byteLength); return new t(...a); } });\n`);
  rmSync(log, { force: true });
  const out = run([process.execPath, launcher(), ...args], "", { NODE_OPTIONS: `--require ${hook}` });
  return { out, loaded: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [] };
};
const engineSize = () => readFileSync(join(ROOT, "wasm", "sagebrush-engine.wasm")).length;

const NOTEBOOK = "sagebrush notebook";
interface Way { name: string; line: RegExp; row?: () => void | Promise<void>; needs?: string; elsewhere?: [file: string, says: string] }
const WAYS: Way[] = [
  { name: "a prompt", line: /^sagebrush$/, row: () => assert.ok(run([process.execPath, launcher(), "-i"], ASK).includes(SAID)) },
  { name: "a program", line: /^sagebrush (script\.py|FILE\.sage)$/, row: () => { says(npx(file("a.py", ASK))); says(run([process.execPath, launcher()], ASK)); } },
  { name: "-c", line: /^sagebrush -c /, row: () => says(npx("-c", ASK)) },
  { name: "--sage", line: /^sagebrush --sage$/, row: () => { says(npx("--sage", "-c", ASK)); says(npx(file("a.sage", ASK))); } },
  { name: "--magma", line: /^sagebrush --magma /, row: () => {
    const { out, loaded } = watched(["--magma", file("a.mag", "Factorization(2^67-1);\n")]);
    assert.match(out, /193707721/);
    assert.ok(loaded.includes("native") && !loaded.includes(`wasm ${engineSize()}`), loaded.join());
  } },
  { name: "--search", line: /^sagebrush --search /, row: () => assert.match(npx("--search", "class group"), /class_group/) },
  { name: "notebook", line: /^sagebrush notebook\b/, row: async () => assert.equal(await inNotebook([process.execPath, launcher()]), SAID) },
  { name: "board", line: /^sagebrush board (check|open) /, row: () => {
    // (`board open` runs a board's code in the browser; `board run` here)
    const board = file("a.board.json", JSON.stringify({ format: "sagebrush-board", version: 1, title: "T", nodes: [{ id: "a", x: 0, y: 0, w: 300, code: ASK }] }));
    npx("board", "check", board);
    assert.equal(JSON.parse(npx("board", "run", board, "--json")).items[0].stdout.trim(), SAID);
  } },
  { name: "latex", line: /^sagebrush latex (check|render|run) /, row: () => {
    const tex = file("a.tex", `\\documentclass{article}\n\\begin{document}\n\\begin{sagesilent}\n${ASK}open('tex-ran.txt', 'w').write(i['backend'] + ' ' + i['why'])\n\\end{sagesilent}\n\\end{document}\n`);
    npx("latex", "run", tex);
    says(readFileSync(join(base, "tex-ran.txt"), "utf8"));
  } },
  { name: "a Jupyter kernel", line: /^sagebrush --install-jupyter-kernel\b/, row: () => inKernel([process.execPath]) },
  { name: "under Bun", line: /^bun sagebrush\b/, needs: "bun", row: () => { says(run(["bun", launcher(), file("a.py", ASK)])); says(run(["bun", launcher(), "-c", ASK])); } },
  { name: "under Deno", line: /^deno run\b.* sagebrush\b/, needs: "deno", row: () => { says(run(["deno", "run", "-A", launcher(), file("a.py", ASK)])); says(run(["deno", "run", "-A", launcher(), "-c", ASK])); } },
  { name: "what make builds", line: /^build\/bin\/sagebrush\b/, elsewhere: ["scripts/test-make-test.mjs", "build/bin/sagebrush"] },
  { name: "the desktop app's engine", line: /^node app\/engine\/main\.mjs /, elsewhere: ["engine/node/test/host.test.mjs", '"native"'] },
  { name: "the Python package, whose engine is its extension module", line: /^(\.venv\/bin\/|pip: )sagebrush\b/, elsewhere: ["engine/py/test_audit.py", "from sagebrush._native import"] },
];

/** The command lines of the documents' code blocks that start Sagebrush, without `npx` and comments. */
function documented(): { from: string; line: string }[] {
  const out: { from: string; line: string }[] = [];
  for (const from of ["README.md", "packages/sagebrush/README.md", "app/README.md", "host/README.md", "engine/py/README.md", "DEVELOPMENT.md"]) {
    const text = readFileSync(join(ROOT, from), "utf8");
    for (const [, language, block] of text.matchAll(/```([^\n]*)\n(.*?)```/gs)) {
      if (!/^(|sh|bash|console)$/.test(language)) continue;
      for (const raw of block.replace(/\\\n/g, " ").split("\n")) {
        const line = raw.replace(/\s+#.*$/, "").replace(/^\$ /, "").trim();
        const m = /^(?:npx |bunx |deno run (?:-\S+ )*(?:npm:)?|bun (?:x )?|\.venv\/bin\/|build\/bin\/)?sagebrush(?: |$)|^node app\/engine\/main\.mjs |^(?:npx |uvx )sagebrush-/.exec(line);
        if (m) out.push({ from, line: (from.startsWith("engine/py") ? "pip: " : "") + line.replace(/^npx /, "").replace(/^bunx /, "bun ") });
      }
    }
    // (said in a sentence: "It runs on Node 22+, Deno (`deno run -A`) and Bun")
    if (/runs on Node[^.]*Bun/.test(text)) out.push({ from, line: "bun sagebrush" }, { from, line: "deno run -A sagebrush" });
  }
  return out;
}

test("ways in: each command the documents name to start Sagebrush has its row", () => {
  const lines = documented();
  const known = (l: string) => WAYS.filter((w) => w.line.test(l));
  assert.deepEqual(lines.filter(({ line }) => known(line).length !== 1), [], "commands without a row (or with two): give each a way in WAYS");
  assert.deepEqual(WAYS.filter((w) => !lines.some(({ line }) => w.line.test(line))).map((w) => w.name), [], "rows of commands no document names");
  for (const { elsewhere } of WAYS) if (elsewhere) assert.ok(readFileSync(join(ROOT, elsewhere[0]), "utf8").includes(elsewhere[1]), `${elsewhere[0]} has its row`);
});

for (const w of WAYS) if (w.row) test(`ways in: ${w.name} runs on the native engine`, { skip: skip || (w.needs && !has(w.needs) && `no ${w.needs} here`), timeout: 300_000 }, w.row);

test("ways in: without its platform's package the launcher says so, and no kernel is installed", { skip, timeout: 300_000 }, () => {
  const { dir, launcher } = install("without");
  rmSync(join(dir, "node_modules", "@sagemathinc"), { recursive: true });
  const go = (args: string[], more: Record<string, string> = {}) => spawnSync(process.execPath, [launcher, ...args], { cwd: base, env: { ...env, ...more }, encoding: "utf8", timeout: 120_000 });
  const why = `@sagemathinc/sagebrush-native-${PLATFORM} is not installed`;
  assert.equal(go(["-c", ASK]).stdout.trim(), `none no native engine is installed (${why})`);
  const prefix = join(base, "none"), r = go(["--install-jupyter-kernel", "--prefix", prefix]);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes(why), r.stderr);
  assert.ok(!existsSync(prefix));
  // (asked for: a kernel on WebAssembly)
  assert.equal(go(["--install-jupyter-kernel", "--prefix", prefix], { SAGEBRUSH_ENGINE: "wasm" }).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(prefix, "share", "jupyter", "kernels", "sagebrush", "kernel.json"), "utf8")).env, { SAGEBRUSH_ENGINE: "wasm" });
});

// The program for a computer without Node (scripts/build-cli.mjs --bun --addon=…): one file, with its engine in it.
const PROGRAM = process.env.SAGEBRUSH_PROGRAM ? resolve(process.env.SAGEBRUSH_PROGRAM) : "";
const program = (...args: string[]) => run([PROGRAM, ...args]);
const PROGRAMS: [name: string, row: () => void | Promise<void>][] = [
  ["a prompt", () => assert.ok(run([PROGRAM, "-i"], ASK).includes(SAID))],
  ["a file", () => { says(program(file("p.py", ASK))); says(program(file("p.sage", ASK))); }],
  ["standard input", () => says(run([PROGRAM], ASK))],
  ["-c, with --sage and without", () => { says(program("-c", ASK)); says(program("--sage", "-c", ASK)); }],
  ["notebook", async () => assert.equal(await inNotebook([PROGRAM]), SAID)],
  ["a Jupyter kernel", async () => {
    const prefix = join(base, "jupyter-program");
    program("--install-jupyter-kernel", "--prefix", prefix, "--mode", "all");
    // (its engine is in it: nothing for the kernel to be told)
    assert.deepEqual(JSON.parse(readFileSync(join(prefix, "share", "jupyter", "kernels", "sagebrush", "kernel.json"), "utf8")).env, {});
    await kernelsIn(prefix, PROGRAM);
  }],
];
for (const [name, row] of PROGRAMS) test(`ways in: the one-file program, ${name}, runs on the native engine`, { skip: !PROGRAM && "SAGEBRUSH_PROGRAM isn't set", timeout: 300_000 }, row);

/** What a notebook's session answers to ASK, from `sagebrush notebook`. */
async function inNotebook(cmd: string[]): Promise<string> {
  const p = spawn(cmd[0], [...cmd.slice(1), "notebook", base, "--no-browser", "--port", String(20000 + Math.floor(Math.random() * 20000))], { cwd: base, env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
  try {
    const [port, token] = await new Promise<string[]>((res, rej) => {
      let out = "";
      const got = (b: Buffer) => { out += b; const m = /127\.0\.0\.1:(\d+)\/\?token=(\w+)/.exec(out); if (m) res(m.slice(1)); };
      p.stdout.on("data", got);
      p.stderr.on("data", got);
      p.on("exit", () => rej(new Error(`${NOTEBOOK} ended: ${out}`)));
    });
    const at = (what: string, method: string) => ({ host: "127.0.0.1", port: Number(port), path: `/api/session/a/${what}`, method, headers: { Cookie: `sagebrush_token=${token}` } });
    const post = (body: unknown) => new Promise((res, rej) => http.request(at("send", "POST"), (r) => { r.resume().on("end", () => res(0)); }).on("error", rej).end(JSON.stringify(body)));
    return await new Promise<string>((res, rej) => {
      http.request(at("events", "GET"), (r) => {
        void post({ init: { limits: null } }).then(() => post({ id: 1, code: ASK })).catch(rej);
        let buf = "", text = "";
        r.setEncoding("utf8").on("data", (b) => {
          buf += b;
          for (let i; (i = buf.indexOf("\n\n")) >= 0; buf = buf.slice(i + 2)) {
            if (!buf.startsWith("data: ")) continue;
            const m = JSON.parse(buf.slice(6, i));
            if (m.id === 1 && m.stream) text += m.text;
            if (m.id === 1 && m.done) { r.destroy(); res(text.trim()); }
          }
        });
        r.on("error", () => {});
      }).on("error", rej).end();
    });
  } finally {
    p.removeAllListeners("exit");
    p.kill("SIGKILL");
  }
}

/** A kernel installed from a package that is gone afterwards, as npx's cache may be: what Jupyter would start. */
async function inKernel(node: string[]): Promise<void> {
  const { dir, launcher } = install("for-a-kernel"), prefix = join(base, "jupyter");
  run([...node, launcher, "--install-jupyter-kernel", "--prefix", prefix, "--mode", "all"]);
  rmSync(dir, { recursive: true });
  await kernelsIn(prefix, process.execPath);
}
/** The kernels installed there answer on the native engine, each started by `exe`. */
async function kernelsIn(prefix: string, exe: string): Promise<void> {
  for (const mode of ["python", "sage"]) {
    const spec = JSON.parse(readFileSync(join(prefix, "share", "jupyter", "kernels", mode === "sage" ? "sagebrush" : `sagebrush-${mode}`, "kernel.json"), "utf8"));
    assert.equal(spec.argv[0], exe);
    const clean = Object.fromEntries(Object.keys(process.env).filter((k) => k.startsWith("SAGEBRUSH_")).map((k) => [k, ""]));
    const k = await startKernel([], { ...clean, ...spec.env }, base, { exe, kernel: (conn) => spec.argv.slice(1).map((a: string) => (a === "{connection_file}" ? conn : a)) });
    try {
      const out = (await k.outputs(ASK)).filter((m) => m.msg_type === "stream").map((m) => m.content.text).join("");
      assert.equal(out.trim(), SAID, `${mode}: ${out}${k.out.stderr}`);
    } finally { k.close(); await k.stop(); }
  }
}
