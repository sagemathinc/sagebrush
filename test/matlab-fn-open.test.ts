import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// edit and open (lib/_matlab_fn/files_open.py): there is no window to open a file in, and a program is told so
const CLI = __dirname + "/../src/cli.js";
function run(lines: string[], files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-open-"));
  try {
    for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
    const r = spawnSync(process.execPath, [CLI, "--matlab"], { cwd: dir, input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return { out: r.stdout, err: r.stderr, files: readdirSync(dir).sort() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const message = (code: string) => `try, ${code}; disp('no error'), catch e, disp(e.message), end`;

test("edit: says that nothing was opened, prints and creates nothing, and the program goes on", () => {
  const r = run(["edit", "edit fresh", "edit mine.m fresh.m", "edit(\"mine.m\", 'fresh')", "disp(7)"], { "mine.m": "x = 1;\n" });
  assert.equal(r.out, "     7\n");
  assert.equal(r.err, "Warning: edit: Sagebrush has no Editor window for a program to open. Nothing was opened.\n".repeat(4));
  assert.deepEqual(r.files, ["mine.m"]);
});

test("edit: what its page excludes is an error", () => {
  const r = run([message("edit(3)"), message("edit('')"), message("edit({'a.m'})"), message("edit([\"a\" \"b\"])"), message("edit(['ab'; 'cd'])"),
    message("edit d.mat"), message("edit no_such_folder/a.m"), message("x = edit('a.m')")]);
  const name = "edit: a file name must be a nonempty character vector or string scalar.\n";
  assert.equal(r.out, name.repeat(5) + "edit: 'd.mat' is a binary file, which cannot be edited as text.\n" +
    "edit: the folder of 'no_such_folder/a.m' does not exist.\nToo many output arguments.\n");
  assert.equal(r.err, "");
});

test("open: a MAT-file's variables are the fields of a structure, and the workspace stays as it is", () => {
  const r = run(["a = [4 9; 1 6]; t = 'text'; save('d.mat', 'a', 't'); clear a t", "S = open('d.mat');", "disp(strjoin(fieldnames(S)', ' ')); disp(S.a); disp(S.t); disp(exist('a'))",
    "S = open(\"d.mat\"); disp(class(S))", message("open d.mat")]);
  assert.equal(r.out, "a t\n     4     9\n     1     6\ntext\n     0\nstruct\n" +
    "open of a MAT-file without an output is not supported in Sagebrush: use S = open(...), or load.\n");
});

test("open: code and documents give a note and [], a built-in too", () => {
  const r = run(["open mine.m", "open mine", "open page.html", "A = open('notes.txt'); disp(size(A))", "open cosh.m", "open load", "disp(5)"],
    { "mine.m": "error('it ran')\n", "page.html": "<p>", "notes.txt": "n" });
  assert.equal(r.out, "     0     0\n     5\n");
  const shown = (f: string) => `Warning: open: Sagebrush has no window for a program to show '${f}' in. Nothing was opened.\n`;
  const builtin = (f: string) => `Warning: open: ${f} is built into Sagebrush and has no file to show. Nothing was opened.\n`;
  assert.equal(r.err, shown("mine.m") + shown("mine") + shown("page.html") + shown("notes.txt") + builtin("cosh.m") + builtin("load"));
});

test("open: a missing file, and what isn't done, are errors", () => {
  const r = run([message("open none.mat"), message("open D:\\work\\none.csv"), "v = 3;", message("open v"), message("open p.fig"), message("open p.exe"),
    message("open n.abc"), message("open(1)"), message("open"), message("open a b"), message("[a, b] = open('n.abc')")],
  { "p.fig": "", "p.exe": "", "n.abc": "", "openabc.m": "function r = openabc(f)\nr = 1;\n" });
  assert.equal(r.out, ["File 'none.mat' not found.", "File 'D:\\work\\none.csv' not found.",
    "open: no file or function 'v' was found. If it is a variable: Sagebrush has no Variables editor to open it in.",
    "open: FIG-files are not supported in Sagebrush.", "open: running another program is not supported in Sagebrush.",
    "open: calling your function openabc for a .abc file is not supported in Sagebrush yet: call openabc itself.",
    "open: a file name must be a nonempty character vector or string scalar.", "Not enough input arguments.",
    "open with 2 inputs is not supported in Sagebrush (it takes at most 1 here).", "Too many output arguments."].join("\n") + "\n");
});
