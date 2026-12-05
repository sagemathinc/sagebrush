import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's search path in the CLI (lib/_matlab_files.py): function files and scripts found in the current folder,
// on the path addpath builds and in the program's folder; +namespace folders and import; run, which, path, rmpath and
// genpath; and Octave's pkg, which loads nothing and says so.

const cli = join(__dirname, "..", "src", "cli.js");

/** a folder of MATLAB files: {relative path: text} */
function tree(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-mpath-"));
  for (const [rel, text] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, text);
  }
  return dir;
}

/** the program run as main.m in dir, from dir: its stdout, stderr and status */
function run(dir: string, src: string) {
  writeFileSync(join(dir, "main.m"), src);
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  return { out: r.stdout, err: r.stderr, status: r.status };
}

const fn = (name: string, body: string, args = "x") => `function r = ${name}(${args})\n  ${body}\nend\n`;

const FILES = {
  "lib/cube.m": fn("cube", "r = x.^3;"),
  "lib/sub/quart.m": fn("quart", "r = x.^4;"),
  "lib/private/hidden.m": fn("hidden", "r = 0;"),
  "lib/+util/hello.m": fn("hello", "r = 'hi';", ""),
  "+geom/area.m": fn("area", "r = pi*x^2;"),
  "+geom/twice.m": fn("twice", "r = 2*x;"),
  "+geom/+sub/deep.m": fn("deep", "r = 7;", ""),
  "+geom/usesib.m": fn("usesib", "r = geom.twice(x) + 1;"),
  "+geom/withimport.m": "function r = withimport(x)\n  import geom.*\n  r = twice(x) + area(1);\nend\n",
  "setup.m": "k = 42;\n",
  "bump.m": "y = x + 1;\nfprintf('bumped to %d\\n', y);\n",
  "early.m": "z = 1;\nif z\n  return\nend\nz = 2;\n",
  "fails.m": "a = 1;\nerror('from the script');\n",
  "withlocal.m": "w = helper(3);\nfunction r = helper(x)\n  r = 10*x;\nend\n",
  "scripts/inner.m": "where = pwd;\n",
  "lib/oops.m": "function r = oops(x)\n  r = x;\n  error('oops in a file');\nend\n",
};

test("addpath puts folders on the search path, and their functions are found; rmpath and path take them off", () => {
  const dir = tree(FILES);
  assert.deepEqual(run(dir, "addpath('lib');\ndisp(cube(2))\n").out, "     8\n");
  // (command syntax, and with -end)
  assert.equal(run(dir, "addpath lib\ndisp(cube(2))\n").out, "     8\n");
  assert.equal(run(dir, "addpath lib/sub\naddpath lib -end\np = strrep(path, [pwd filesep], '');\ndisp(p)\n").out, "lib/sub:lib\n");
  // genpath: the tree, each folder followed by pathsep, without private, + and @ folders
  assert.equal(run(dir, "disp(genpath('lib'))\n").out, "lib:lib/sub:\n");
  assert.equal(run(dir, "addpath(genpath('lib'));\ndisp(quart(2))\n").out, "    16\n");
  // (a link back up the tree is followed once, never endlessly)
  mkdirSync(join(dir, "lib", "sub", "loop"));
  symlinkSync(join(dir, "lib"), join(dir, "lib", "sub", "loop", "up"));
  assert.equal(run(dir, "disp(genpath('lib'))\n").out, "lib:lib/sub:lib/sub/loop:\n");
  // a namespace folder inside a folder on the path
  assert.equal(run(dir, "addpath('lib');\ndisp(util.hello())\n").out, "hi\n");
  // rmpath, and path(old) giving back the path addpath returned
  let r = run(dir, "addpath('lib');\nrmpath('lib');\ncube(2)\n");
  assert.match(r.err, /^Unrecognized function or variable 'cube'\./);
  r = run(dir, "old = addpath('lib');\npath(old);\ncube(2)\n");
  assert.match(r.err, /^Unrecognized function or variable 'cube'\./);
  // a folder that does not exist: a warning, and the program goes on
  r = run(dir, "addpath('nodir');\ndisp(1)\n");
  assert.equal(r.out, "     1\n");
  assert.match(r.err, /^Warning: Name is nonexistent or not a directory: .*nodir\n$/);
  // a namespace folder is never put on the path itself
  r = run(dir, "addpath('+geom');\n");
  assert.match(r.err, /^Warning: Namespace folders are not allowed on the path/);
});

test("the current folder is searched first: after cd, its functions are found", () => {
  const dir = tree(FILES);
  assert.equal(run(dir, "cd lib\ndisp(cube(2))\n").out, "     8\n");
  // (a name in both the current folder and a folder on the path: the current folder's wins)
  writeFileSync(join(dir, "choice.m"), fn("choice", "r = 11;"));
  writeFileSync(join(dir, "lib", "choice.m"), fn("choice", "r = 22;"));
  assert.equal(run(dir, "addpath('lib');\ndisp(choice(0))\n").out, "    11\n");
});

test("namespaces: +ns/f.m is ns.f, nested namespaces, and import of a name or of a whole namespace", () => {
  const dir = tree(FILES);
  assert.equal(run(dir, "disp(geom.area(1))\n").out, "    3.1416\n");
  assert.equal(run(dir, "disp(geom.sub.deep())\ndisp(geom.sub.deep)\n").out, "     7\n     7\n");
  // (a namespace's function calls its siblings by their full names, or imports them)
  assert.equal(run(dir, "disp(geom.usesib(2))\ndisp(geom.withimport(1))\n").out, "     5\n    5.1416\n");
  assert.equal(run(dir, "import geom.*\ndisp(twice(4))\n").out, "     8\n");
  assert.equal(run(dir, "import geom.twice\ndisp(twice(5))\nimport\nL = import;\ndisp(class(L))\n").out, "    10\ngeom.twice\ncell\n");
  // a function's imports are its own: the caller's names are unchanged
  assert.match(run(dir, "disp(geom.withimport(1))\ntwice(1)\n").err, /^Unrecognized function or variable 'twice'\./);
  // a namespace is no value, and a missing member is named in full
  assert.match(run(dir, "x = geom\n").err, /^Unrecognized function or variable 'geom'\./);
  assert.match(run(dir, "geom.nothere(1)\n").err, /^Unrecognized function or variable 'geom\.nothere'\./);
  // @ns.f and feval of a namespace's function
  assert.equal(run(dir, "h = @geom.twice;\ndisp(h(3))\ndisp(feval('geom.twice', 4))\n").out, "     6\n     8\n");
  // clear import empties the workspace's list
  assert.match(run(dir, "import geom.*\nclear import\ntwice(1)\n").err, /^Unrecognized function or variable 'twice'\./);
});

test("scripts on the path run in the workspace by name and with run; return ends one; an error names it", () => {
  const dir = tree(FILES);
  assert.equal(run(dir, "setup\ndisp(k)\n").out, "    42\n");
  assert.equal(run(dir, "x = 4;\nbump\ndisp(y)\n").out, "bumped to 5\n     5\n");
  assert.equal(run(dir, "early\ndisp(z)\n").out, "     1\n");
  assert.equal(run(dir, "run('setup')\ndisp(k)\nrun setup.m\ndisp(k)\n").out, "    42\n    42\n");
  // run with a folder: the script runs there, and the folder is the caller's again afterwards
  assert.equal(run(dir, "run('scripts/inner.m')\ndisp(strcmp(where, pwd))\ndisp(endsWith(where, 'scripts'))\n").out, "   0\n   1\n");
  // a script's local functions are its own
  let r = run(dir, "withlocal\ndisp(w)\nhelper(1)\n");
  assert.equal(r.out, "    30\n");
  assert.match(r.err, /^Unrecognized function or variable 'helper'\./);
  r = run(dir, "fails\n");
  assert.equal(r.status, 1);
  assert.match(r.err, /from the script\n\nError in fails \(line 2\)\nerror\('from the script'\);\n\nError in main \(line 1\)\nfails\n$/);
  // (a function file's frame quotes its own line)
  r = run(dir, "addpath lib\noops(1)\n");
  assert.match(r.err, /oops in a file\n\nError in oops \(line 3\)\nerror\('oops in a file'\);\n\nError in main \(line 2\)\noops\(1\)\n$/);
  r = run(dir, "setup(1)\n");
  assert.match(r.err, /^Attempt to execute SCRIPT setup as a function:/);
  r = run(dir, "run('nothere')\n");
  assert.match(r.err, /^RUN cannot execute the file 'nothere'\./);
  // a script named in a function is refused, with what to do instead
  r = run(dir, "f()\nfunction f()\n  setup\nend\n");
  assert.match(r.err, /^Calling the script 'setup' from a function is not supported in Sagebrush yet/);
});

test("which and exist find what the search path finds", () => {
  const dir = tree(FILES);
  const r = run(dir, "x = 1;\nwhich x\nwhich sin\nwhich nothere\naddpath lib\ns = which('cube');\ndisp(endsWith(s, 'cube.m'))\ndisp(exist('cube'))\ndisp(exist('setup'))\n");
  assert.equal(r.out, "'x' is a variable.\nbuilt-in (Sagebrush)\n'nothere' not found.\n   1\n     2\n     2\n");
});

test("mfilename is the file the call is in: the program, a function file (where it was loaded), a local function, a script by name", () => {
  const dir = tree({
    "lib/where.m": "function r = where()\n  r = [mfilename ' ' mfilename('fullpath')];\nend\n",
    "tellme.m": "disp(['script: ' mfilename])\n",
    "other/.keep": "",
  });
  // (the folder as the program sees it, its links resolved, as the current folder is)
  const real = realpathSync(dir);
  const r = run(dir, [
    "disp(mfilename)",
    "disp(strcmp(mfilename('fullpath'), fullfile(pwd, 'main')))",
    "addpath lib",
    "disp(where())",
    "cd other",
    "disp(where())",
    "cd('..')",
    "tellme",
    "loc()",
    "disp(size(mfilename('class')))",
    "f = @mfilename; disp(['[' f() ']'])",
    // (any other single argument gives the name, as MATLAB's does: the options match exactly; two are too many)
    "disp(mfilename('nope')), disp(mfilename('FULLPATH')), disp(mfilename(3))",
    "try, mfilename('fullpath', 1), catch e, disp(e.identifier), end",
    "[d, n] = fileparts(mfilename('fullpath')); disp(strcmp(d, pwd)), disp(n)",
    "function loc()",
    "  disp(['local: ' mfilename])",
    "end",
  ].join("\n") + "\n");
  assert.equal(r.err, "");
  const where = `where ${join(real, "lib", "where")}`;
  assert.equal(r.out, [
    "main", "   1",
    // (the function file's own name and path, also after cd: its path as it was loaded)
    where, where,
    "script: tellme", "local: main",
    "     0     0",
    // (@mfilename names no file: empty)
    "[]",
    "main", "main", "main",
    "MATLAB:maxrhs",
    "   1", "main", "",
  ].join("\n"));
  // (a variable named mfilename is the variable; code in no file gives an empty char)
  assert.equal(run(dir, "mfilename = 3;\ndisp(mfilename)\n").out, "     3\n");
  const c = spawnSync(process.execPath, [cli, "--matlab", "-c", "disp(['[' mfilename ']'])"], { cwd: dir, encoding: "utf8" });
  assert.equal(c.stdout, "[]\n");
});

test("Octave's pkg loads nothing and says so; pkg list gives no packages", () => {
  const dir = tree({});
  let r = run(dir, "pkg load statistics\ndisp(1)\n");
  assert.equal(r.out, "     1\n");
  assert.equal(r.err, "Warning: pkg load: Octave packages are not available in Sagebrush yet, so nothing was loaded (statistics).\n");
  r = run(dir, "pkg install -forge io\n");
  assert.equal(r.err, "Warning: pkg install: Octave packages are not available in Sagebrush yet, so nothing was installed (io).\n");
  r = run(dir, "L = pkg('list');\ndisp(isempty(L))\n");
  assert.equal(r.out, "   1\n");
  assert.equal(r.err, "");
});

test("notebook session: the path, imports and scripts last from cell to cell; a script's variables are the notebook's", async () => {
  const dir = tree(FILES);
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    const { notebookSession } = require("../src/notebook-session");
    const msgs: any[] = [];
    const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
    await s.ready;
    const cells = ["addpath lib", "disp(cube(2))", "setup", "disp(k)", "import geom.*", "disp(twice(3))", "x = 1;", "bump", "disp(y)", "disp(['[' mfilename ']'])"];
    for (let i = 0; i < cells.length; i++) await s.handle({ id: i + 1, code: cells[i], matlab: true });
    const out = (id: number) => msgs.filter((m) => m.id === id && m.stream === "stdout").map((m) => m.text).join("");
    const errs = msgs.filter((m) => m.stream === "stderr").map((m) => m.text).join("");
    assert.equal(errs, "");
    // (a cell is in no file: mfilename is empty)
    assert.deepEqual([2, 4, 6, 8, 9, 10].map(out), ["     8\n", "    42\n", "     6\n", "bumped to 2\n", "     2\n", "[]\n"]);
  } finally {
    process.chdir(cwd);
  }
});

test("rehash: a name looked up before its file was written is found after rehash, and a changed file is read again", () => {
  const dir = tree({ "lib/keep.m": fn("keep", "r = 1;", "") });
  const r = run(dir, [
    "addpath('lib');",
    "try, later(); catch e, fprintf('before|%s\\n', e.message); end",
    "fid = fopen(fullfile('lib', 'later.m'), 'w'); fprintf(fid, 'function later()\\n  disp(''found'')\\nend\\n'); fclose(fid);",
    "fprintf('kept|%g\\n', keep());",
    "fid = fopen(fullfile('lib', 'keep.m'), 'w'); fprintf(fid, 'function r = keep()\\n  r = 2;\\nend\\n'); fclose(fid);",
    "rehash",
    "later();",
    "fprintf('changed|%g\\n', keep());",
  ].join("\n") + "\n");
  assert.equal(r.err, "");
  assert.equal(r.out, "before|Unrecognized function or variable 'later'.\nkept|1\nfound\nchanged|2\n");
});

test("rehash keeps what didn't change: a program's own rehash.m first, a loaded class kept, a changed function's persistents cleared, its options", () => {
  // (a file named rehash.m in the current folder comes before the built-in, as MATLAB's precedence puts it)
  const own = run(tree({ "rehash.m": fn("rehash", "r = 73;", "") }), "fprintf('%g\\n', rehash());\n");
  assert.equal(own.err, "");
  assert.equal(own.out, "73\n");
  // (a rehash.m script named in a function is refused, as any script is there, and writes nothing)
  const scr = run(tree({ "rehash.m": "x = 99;\n", "f.m": "function r = f()\n  x = 1;\n  rehash;\n  r = x;\nend\n" }),
    "x = 5;\ntry, f(); catch e, fprintf('scr|%s\\n', e.message); end\nfprintf('base|%g\\n', x);\n");
  assert.equal(scr.err, "");
  assert.match(scr.out, /^scr\|Calling the script 'rehash' from a function is not supported in Sagebrush yet.*\nbase\|5\n$/s);
  // (editing one file clears only its main function's persistent variables: another file's local helper of the same
  // name keeps its counter, 1|20 then 2|30)
  const two = run(tree({
    "first.m": "function r = first()\n  r = helper();\nend\nfunction c = helper()\n  persistent n\n  if isempty(n), n = 0; end\n  n = n + 1;\n  c = n;\nend\n",
    "second.m": "function r = second()\n  r = helper();\nend\nfunction c = helper()\n  c = 20;\nend\n",
  }), [
    "fprintf('%g|%g\\n', first(), second());",
    "fid = fopen('second.m', 'w'); fprintf(fid, 'function r = second()\\n  r = helper();\\nend\\nfunction c = helper()\\n  c = 30;\\nend\\n'); fclose(fid);",
    "rehash; fprintf('%g|%g\\n', first(), second());",
  ].join("\n") + "\n");
  assert.equal(two.err, "");
  assert.equal(two.out, "1|20\n2|30\n");
  const dir = tree({
    "Revision.m": "classdef Revision\n  properties\n    p = 1\n  end\nend\n",
    "cnt.m": "function c = cnt()\n  persistent n\n  if isempty(n), n = 0; end\n  n = n + 1;\n  c = n;\nend\n",
  });
  const r = run(dir, [
    // (a loaded class isn't read again: objects made before rehash are of the same class as those made after, even
    // when the file changed, until clear functions)
    "a = Revision(); rehash; fprintf('same|%d\\n', isequal(a, Revision()));",
    "fid = fopen('Revision.m', 'w'); fprintf(fid, 'classdef Revision\\n  properties\\n    p = 2\\n  end\\nend\\n'); fclose(fid);",
    "rehash path; b = Revision(); fprintf('kept|%g %g\\n', a.p, b.p);",
    // (a changed function is read again, its persistent variables cleared: 1, then 10)
    "fprintf('cnt|%g\\n', cnt());",
    "fid = fopen('cnt.m', 'w'); fprintf(fid, 'function c = cnt()\\n  persistent n\\n  if isempty(n), n = 0; end\\n  n = n + 10;\\n  c = n;\\nend\\n'); fclose(fid);",
    "rehash; fprintf('cnt|%g\\n', cnt());",
    // (an unchanged function keeps its persistent variables)
    "rehash; fprintf('cnt|%g\\n', cnt());",
    "try, rehash toolboxcache, catch e, fprintf('opt|%s\\n', e.identifier); end",
    "try, rehash('bogus'), catch e, fprintf('opt|%s\\n', e.identifier); end",
    "try, rehash(1, 2), catch e, fprintf('opt|%s\\n', e.identifier); end",
  ].join("\n") + "\n");
  assert.equal(r.err, "");
  assert.equal(r.out, "same|1\nkept|1 1\ncnt|1\ncnt|10\ncnt|20\nopt|Sagebrush:rehash:UnsupportedOption\nopt|Sagebrush:rehash:UnknownOption\nopt|MATLAB:TooManyInputs\n");
});
