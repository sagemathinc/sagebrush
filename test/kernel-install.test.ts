import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, isAbsolute } from "node:path";
import { spawnSync } from "node:child_process";
import { installKernel } from "../src/kernel";
import { KERNEL_SPECS } from "../src/modes";

test("installed bundle paths remain absolute when Jupyter starts elsewhere (#710)", () => {
  const root = mkdtempSync(join(tmpdir(), "sb-kernel-prefix-"));
  const cwd = process.cwd(), main = require.main!, filename = main.filename;
  const lib = (globalThis as any).__PYJS_LIB__, side = (globalThis as any).__SAGEBRUSH_ALGOS_SIDE__;
  const env = process.env.JUPYTER_DATA_DIR;
  const out = process.stdout.write;
  try {
    const installer = join(root, "installer"), notebook = join(root, "notebooks");
    mkdirSync(installer); mkdirSync(notebook);
    // Exercise bundleFile() and the actual copy/argv branch, not launcher(),
    // whose script path was already absolute. A harmless executable fixture
    // also lets us launch exactly the recorded argv from another directory.
    const bundle = join(root, "fixture.cjs");
    const bytes = 'console.log(JSON.stringify(process.argv.slice(2)));\n//' + " ".repeat(1_000_001);
    writeFileSync(bundle, bytes);
    main.filename = bundle;
    (globalThis as any).__PYJS_LIB__ = {};
    // (the file the bundle reads the packs' modules from, beside it: scripts/build-cli.mjs)
    (globalThis as any).__SAGEBRUSH_ALGOS_SIDE__ = { file: "sagebrush-algos.bin", areas: {} };
    writeFileSync(join(root, "sagebrush-algos.bin"), "the modules");
    process.chdir(installer);
    (process.stdout as any).write = () => true;
    for (const [args, data] of [
      [["--prefix", "./relative prefix λ"], join(installer, "relative prefix λ", "share", "jupyter")],
      [["--prefix", join(root, "absolute prefix")], join(root, "absolute prefix", "share", "jupyter")],
      [[], join(installer, "relative data")],
    ] as [string[], string][]) {
      process.env.JUPYTER_DATA_DIR = "./relative data";
      assert.equal(installKernel([...args, "--mode", "all"]), 0);
      for (const [mode, spec] of Object.entries(KERNEL_SPECS)) {
        const dir = join(data, "kernels", spec.dir);
        const k = JSON.parse(readFileSync(join(dir, "kernel.json"), "utf8"));
        assert.ok(isAbsolute(k.argv[0]));
        assert.ok(isAbsolute(k.argv[1]), `absolute copied bundle: ${k.argv[1]}`);
        assert.equal(k.argv[1], join(dir, "sagebrush.cjs"));
        assert.equal(readFileSync(k.argv[1], "utf8"), bytes);
        assert.equal(readFileSync(join(dir, "sagebrush-algos.bin"), "utf8"), "the modules", "the bundle's file of modules beside its copy");
        const run = spawnSync(k.argv[0], k.argv.slice(1), { cwd: notebook, encoding: "utf8", timeout: 10_000 });
        assert.equal(run.status, 0, run.stderr);
        assert.deepEqual(JSON.parse(run.stdout), ["--jupyter-kernel", "{connection_file}", "--mode", mode]);
      }
      assert.equal(installKernel([...args, "--mode", "all"], true), 0);
      assert.ok(!existsSync(join(data, "kernels", "sagebrush")), "uninstall resolves the same directory");
    }
  } finally {
    process.stdout.write = out;
    process.chdir(cwd);
    main.filename = filename;
    if (lib === undefined) delete (globalThis as any).__PYJS_LIB__;
    else (globalThis as any).__PYJS_LIB__ = lib;
    if (side === undefined) delete (globalThis as any).__SAGEBRUSH_ALGOS_SIDE__;
    else (globalThis as any).__SAGEBRUSH_ALGOS_SIDE__ = side;
    if (env === undefined) delete process.env.JUPYTER_DATA_DIR;
    else process.env.JUPYTER_DATA_DIR = env;
    rmSync(root, { recursive: true, force: true });
  }
});

// The text of a document's lines that documents `mode`'s kernel being installed. Each line is read as the command
// before its `#` comment and the comment. A command with `--mode all` installs every kernel: its whole line counts.
// A command with another `--mode` installs that one only (#6166), and so does `--mode=...`, which the installer
// doesn't read (src/kernel.ts takes the word after `--mode`): neither counts. A command without `--mode` installs
// Sage only: its line counts for Sage, and for the other modes only what its comment says after mentioning
// `--mode all` ("--mode all adds Python, ..."), never what it attributes to the default command (#10479).
const installLines = (text: string, mode: string) =>
  text.split("\n").flatMap((l) => {
    const hash = l.indexOf("#");
    const command = hash < 0 ? l : l.slice(0, hash), comment = hash < 0 ? "" : l.slice(hash);
    if (!/--install-jupyter-kernel/.test(command)) return [];
    const m = /--mode\s+([A-Za-z]+)/.exec(command);
    if (m) return m[1] === "all" ? [l] : [];
    if (/--mode/.test(command)) return [];
    if (mode === "sage") return [l];
    const all = comment.search(/--mode\s+all\b/);
    return all < 0 ? [] : [comment.slice(all)];
  }).join("\n");

test("only a --mode all command, or what a default command's comment says --mode all adds, lists a kernel (#6166, #10479)", () => {
  const doc = [
    "npx sagebrush --install-jupyter-kernel                 # \"Sagebrush (Sage)\", \"Sagebrush (R)\" (default without --mode)",
    "npx sagebrush --install-jupyter-kernel --mode  all     # + \"Sagebrush (Python)\", \"Sagebrush (MATLAB)\"",
    "npx sagebrush --install-jupyter-kernel --mode r        # \"Sagebrush (R)\" (use --mode all for all kernels)",
    "npx sagebrush --install-jupyter-kernel --mode=all      # \"Sagebrush (Magma)\"",
  ].join("\n");
  const sage = installLines(doc, "sage");
  // (the default command's comment may mention --mode: its line still lists Sage)
  assert.ok(sage.includes('"Sagebrush (Sage)"') && sage.includes('"Sagebrush (Python)"') && sage.includes('"Sagebrush (MATLAB)"'), sage);
  const r = installLines(doc, "r");
  // (R attributed to the default command, or named on its own --mode r line whose comment mentions --mode all:
  // neither is the --mode all list)
  assert.ok(!r.includes('"Sagebrush (R)"') && r.includes('"Sagebrush (Python)"'), r);
  // (--mode=all: the installer reads only "--mode all", so it installs Sage alone)
  assert.ok(!installLines(doc, "magma").includes('"Sagebrush (Magma)"'), doc);
  const readme = 'npx sagebrush --install-jupyter-kernel   # "Sagebrush (Sage)"; --mode all adds Python, Magma, MATLAB and R';
  assert.ok(/\bR\b/.test(installLines(readme, "r")) && /\bSage\b/.test(installLines(readme, "sage")), readme);
});

// The documented kernel lists (the repository's README, the npm package's, and llms.txt) name every kernel
// `--install-jupyter-kernel --mode all` installs: each mode's display name, or its kernelspec directory.
test("the documented kernel lists name every kernel --mode all installs", () => {
  const modes = Object.entries(KERNEL_SPECS);
  // (the lines of each file that install a mode's kernel: `--mode all`, and for Sage the default command too)
  const docs = ["README.md", join("packages", "sagebrush", "README.md"), join("web", "llms.txt")].map((f) => readFileSync(f, "utf8"));
  for (const [mode, spec] of modes) {
    const [readme, pkg, llms] = docs.map((text) => installLines(text, mode));
    const word = spec.display.replace(/^Sagebrush \((.*)\)$/, "$1");
    assert.ok(new RegExp(`\\b${word}\\b`).test(readme), `README.md's kernel list names ${word} (${mode}): ${readme}`);
    assert.ok(pkg.includes(`"${spec.display}"`), `the npm README's kernel list names "${spec.display}": ${pkg}`);
    assert.ok(llms.includes("`" + spec.dir + "`"), `llms.txt's kernel list names \`${spec.dir}\`: ${llms}`);
  }
});
