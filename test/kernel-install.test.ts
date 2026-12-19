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
  const lib = (globalThis as any).__PYJS_LIB__;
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
    if (env === undefined) delete process.env.JUPYTER_DATA_DIR;
    else process.env.JUPYTER_DATA_DIR = env;
    rmSync(root, { recursive: true, force: true });
  }
});

// The lines of a document that install `mode`'s kernel: `--install-jupyter-kernel` with `--mode all`, and for the
// default mode (Sage) also with no `--mode` (src/kernel.ts). A line installing one other mode (`--mode r`) doesn't
// count (#6166), and neither does a bare line for any mode but Sage: it installs Sage only (#10479).
const installLines = (text: string, mode: string) =>
  text.split("\n").filter((l) => /--install-jupyter-kernel/.test(l) &&
    (/--mode[\s=]+all\b/.test(l) || (mode === "sage" && !/--mode\b/.test(l)))).join("\n");

test("a kernel named only on a single-mode or a bare install line is not in the --mode all list (#6166, #10479)", () => {
  const doc = [
    "npx sagebrush --install-jupyter-kernel                 # \"Sagebrush (Sage)\", \"Sagebrush (R)\"",
    "npx sagebrush --install-jupyter-kernel --mode  all     # + \"Sagebrush (Python)\", \"Sagebrush (MATLAB)\"",
    "npx sagebrush --install-jupyter-kernel --mode r        # \"Sagebrush (R)\"",
    "npx sagebrush --install-jupyter-kernel --mode=magma    # \"Sagebrush (Magma)\"",
  ].join("\n");
  const sage = installLines(doc, "sage");
  assert.ok(sage.includes('"Sagebrush (Sage)"') && sage.includes('"Sagebrush (Python)"') && sage.includes('"Sagebrush (MATLAB)"'), sage);
  const r = installLines(doc, "r");
  // (R is named on the bare line, which installs Sage only, and on its own --mode r line: neither lists --mode all)
  assert.ok(!r.includes('"Sagebrush (R)"') && r.includes('"Sagebrush (Python)"'), r);
  assert.ok(!installLines(doc, "magma").includes('"Sagebrush (Magma)"'), doc);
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
