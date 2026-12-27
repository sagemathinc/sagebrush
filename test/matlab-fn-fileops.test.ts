import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, linkSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lex } from "../src/matlab";

// lib/_matlab_fn/files_*.py: copyfile, movefile, fileattrib, recycle, dir, ls, what, userpath, resolveFilePath,
// isSymbolicLink, openedFiles, filePermissions and setPermissions, each run on files of its own folder.
const CLI = __dirname + "/../src/cli.js";
const inFolder = (f: (d: string, run: (code: string[], env?: Record<string, string>) => string) => void) => {
  const d = mkdtempSync(join(tmpdir(), "fileops-"));
  try {
    f(d, (code, env = {}) => {
      const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: code.join("\n") + "\n", cwd: d, encoding: "utf8", timeout: 120000, env: { ...process.env, ...env } });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      return r.stdout;
    });
  } finally {
    const open = (p: string) => { chmodSync(p, 0o700); for (const e of readdirSync(p, { withFileTypes: true })) if (e.isDirectory()) open(join(p, e.name)); };
    open(d);
    rmSync(d, { recursive: true });
  }
};
const text = (...p: string[]) => readFileSync(join(...p), "utf8");
// (root may write anywhere: what a read-only folder refuses can't be seen then)
const root = process.getuid?.() === 0;

test("copyfile: files, folders and wildcards; the time kept; failures as status or error", () => inFolder((d, run) => {
  writeFileSync(join(d, "u1.txt"), "one");
  writeFileSync(join(d, "u2.txt"), "two");
  writeFileSync(join(d, ".hid"), "h");
  utimesSync(join(d, "u1.txt"), 1e9, 1e9);
  mkdirSync(join(d, "have"));
  assert.equal(run([
    "copyfile u1.txt have", "copyfile u1.txt v.txt", "copyfile('u*', 'made')", "copyfile(\"have\", \"twin\")",
    "[s, m, i] = copyfile('u2.txt', 'v.txt'); disp([s isempty(m) isempty(i)]), disp(size(m))",
    "s = copyfile('nix', 'v.txt'); disp(s)", "try, copyfile nix v.txt, catch e, disp(e.identifier), end",
    "[s, m] = copyfile('have', 'have/in'); disp(s)", "s = copyfile('u1.txt', 'u1.txt'); disp(s)",
    "s = copyfile('*/u1.txt', 'all'); disp([s isfolder('all')])", "s = copyfile('u*', 'v.txt'); disp(s)", "s = copyfile('u1.txt', 'no/'); disp(s)",
    "try, copyfile('u1*', 'w'), catch e, disp('refused'), end", "try, copyfile('u1.txt', '*'), catch e, disp('refused'), end",
    "try, copyfile('https://example.org/a', 'w'), catch e, disp('refused'), end", "try, copyfile(5, 'w'), catch e, disp('refused'), end",
    "try, copyfile, catch e, disp(e.identifier), end", "try, copyfile u1.txt w g, catch e, disp('refused'), end",
  ]), "   1   1   1\n     0     0\n   0\nSagebrush:copyfile:Failed\n   0\n   0\n   0   0\n   0\n   0\nrefused\nrefused\nrefused\nrefused\nMATLAB:minrhs\nrefused\n");
  assert.deepEqual([text(d, "have/u1.txt"), text(d, "twin/u1.txt"), text(d, "v.txt"), text(d, "u1.txt")], ["one", "one", "two", "one"]);
  assert.deepEqual(readdirSync(join(d, "made")).sort(), ["u1.txt", "u2.txt"]);
  assert.equal(statSync(join(d, "have/u1.txt")).mtimeMs, 1e12);
}));

test("movefile: renames, into folders, never over a file moved before or a folder", () => inFolder((d, run) => {
  for (const x of ["a", "b"]) { mkdirSync(join(d, x)); writeFileSync(join(d, x, "same.txt"), x); }
  writeFileSync(join(d, "k.txt"), "k");
  assert.equal(run([
    "s = movefile('*/same.txt', 'all'); disp([s isfolder('all')])", "movefile k.txt l.txt", "movefile l.txt a", "movefile a c",
    "s = movefile('c', 'c/in'); disp(s)", "s = movefile('nix', 'c'); disp(s)", "s = movefile('b/same.txt', 'c'); disp(s)",
    "mkdir c/b", "s = movefile('b', 'c'); disp(s)", "cd c", "movefile ../b/../c/l.txt m.txt", "movefile m.txt ..",
  ]), "   0   0\n   0\n   0\n   1\n   0\n");
  assert.deepEqual([text(d, "c/same.txt"), text(d, "m.txt")], ["b", "k"]);
  assert.deepEqual(readdirSync(d).sort(), ["b", "c", "m.txt"]);
}));

test("copyfile, movefile: read-only files and folders only with 'f', and their mode stays", () => inFolder((d, run) => {
  for (const x of ["p", "q", "r"]) writeFileSync(join(d, x), x);
  mkdirSync(join(d, "ro"));
  assert.equal(run([
    "fileattrib ro -w", "fileattrib('q', '-w')", "s = copyfile('p', 'q'); disp(s)", "s = movefile('p', 'q'); disp(s)", "disp(fileread('q'))",
    "s = copyfile('p', 'q', 'f'); disp(s)", "disp(fileread('q'))", "s = movefile('r', 'q', 'f'); disp(s)", "disp(fileread('q'))",
    "s = copyfile('p', 'ro', 'f'); disp(s)", "[~, v] = fileattrib('ro'); disp(v.UserWrite)", "[~, v] = fileattrib('q'); disp(v.UserWrite)",
  ]), "   0\n   0\nq\n   1\np\n   1\nr\n   1\n     0\n     0\n");
  assert.equal(text(d, "ro/p"), "p");
  if (!root) assert.equal(run(["s = copyfile('q', 'ro'); disp(s)", "s = movefile('q', 'ro'); disp(s)", "disp(isfile('q'))"]), "   0\n   0\n   1\n");
}));

test("fileattrib: the fields, users, 's', wildcards and errors", () => inFolder((d, run) => {
  mkdirSync(join(d, "t"));
  for (const x of ["t/m1", "t/m2"]) { writeFileSync(join(d, x), ""); chmodSync(join(d, x), 0o664); }
  chmodSync(join(d, "t"), 0o755);
  assert.equal(run([
    "[s, v] = fileattrib('t'); disp(strjoin(fieldnames(v)', ' '))", "disp([v.archive v.directory v.UserRead v.GroupWrite v.OtherExecute]), disp(strcmp(v.Name, fullfile(pwd, 't')))",
    "fileattrib('t', '-w', 'a', 's')", "[~, v] = fileattrib('t/m*'); disp(size(v)), disp([v.UserWrite v.GroupWrite])",
    "fileattrib('t', '+w +x', 'u', 's')", "[~, v] = fileattrib('t/m1'); disp([v.UserWrite v.UserExecute v.GroupWrite])",
    "[s, m, i] = fileattrib('t', '+h'); disp(s), disp(i)", "s = fileattrib('nix'); disp(s)", "try, fileattrib('nix', '+w'), catch e, disp(e.identifier), end",
    "try, fileattrib('t', '+w', 'z'), catch e, disp('refused'), end",
  ]), "Name archive system hidden directory UserRead UserWrite UserExecute GroupRead GroupWrite GroupExecute OtherRead OtherWrite OtherExecute\n" +
    "   NaN     1     1     0     1\n   1\n     1     2\n     0     0     0     0\n     1     1     0\n   0\nMATLAB:FILEATTRIB:ModeSyntaxError\n   0\nSagebrush:fileattrib:Failed\nrefused\n");
}));

test("recycle: delete keeps files in tempdir while on, two of a name both", () => inFolder((d, run) => {
  mkdirSync(join(d, "tmp"));
  writeFileSync(join(d, "x.txt"), "first");
  assert.equal(run([
    "disp(recycle)", "disp(recycle('on')), disp(recycle)", "delete x.txt", "f = fopen('x.txt', 'w'); fprintf(f, 'second'); fclose(f);", "delete *.txt",
    "disp(isfile('x.txt'))", "recycle(\"off\");", "f = fopen('y.txt', 'w'); fclose(f); delete('y.txt')", "disp(recycle)", "try, recycle(1), catch e, disp('refused'), end",
  ], { TMPDIR: join(d, "tmp") }), "off\noff\non\n   0\noff\nrefused\n");
  const kept = readdirSync(join(d, "tmp")).filter((n) => n.startsWith("MATLAB_Files_"));
  assert.deepEqual(kept.map((n) => text(d, "tmp", n, "x.txt")).sort(), ["first", "second"]);
  assert.ok(!existsSync(join(d, "y.txt")));
}));

test("dir: contents, wildcards, ** and the fields; the natural order", () => inFolder((d, run) => {
  mkdirSync(join(d, "g/h"), { recursive: true });
  for (const x of ["n10.m", "N2.m", "n1.m", "plain", "g/z.m", "g/h/z.m"]) writeFileSync(join(d, x), "12345");
  symlinkSync("nowhere", join(d, "g/broken"));
  assert.equal(run([
    "x = dir; disp(strjoin({x.name}, ' ')), disp(size(x)), disp(strjoin(fieldnames(x)', ' '))",
    "x = dir('*.m', SortOrder=\"natural\"); disp(strjoin({x.name}, ' '))", "x = dir('*.*'); disp(strjoin({x.name}, ' '))",
    "x = dir('**/z.m'); for k = 1:numel(x), disp(strrep(x(k).folder, pwd, '')), end", "disp(size(dir('nix*')))",
    "x = dir('plain'); disp(x.bytes), disp(class(x.isdir)), disp(abs(x.datenum - datenum(x.date)) < 1e-9)",
    "x = dir('g/broken'); disp([isempty(x.date) isempty(x.bytes) x.isdir isempty(x.datenum)])", "x = dir('g'); disp([x.isdir]), disp(x(1).bytes)",
    "try, dir('n**'), catch e, disp('refused'), end", "try, dir(NaN), catch e, disp('refused'), end",
    "dir *.m", "dir */*.m", "dir g/**",
  ]), ". .. N2.m g n1.m n10.m plain\n     7     1\nname folder date bytes isdir datenum\nn1.m N2.m n10.m\nN2.m n1.m n10.m\n/g\n/g/h\n     0     1\n     5\nlogical\n   1\n" +
    "   1   1   0   1\n   1   1   0   1   0\n     0\nrefused\nrefused\n\nN2.m   n1.m   n10.m\n\n\nz.m\n\n" +
    "\nFiles Found in: g\n\n.       ..      broken  h       z.m\n\nFiles Found in: g/h\n\n.    ..   z.m\n\n");
}));

test("ls, what and userpath", () => inFolder((d, run) => {
  for (const x of ["+ns", "@cl", "u"]) mkdirSync(join(d, x));
  for (const x of ["a.m", "b.mat", ".hid", "u/c.m"]) writeFileSync(join(d, x), "");
  assert.equal(run([
    "s = ls; disp(strsplit(strtrim(s)))", "s = ls('*.m'); disp(double(s))", "try, ls nix, catch e, disp('refused'), end", "try, ls -l, catch e, disp('refused'), end",
    "s = what; disp([s.m s.mat s.classes s.packages]), disp(size(s.p)), disp(size(what('nix')))", "addpath('u'); s = what(\"u\"); disp(numel(s))",
    "disp(size(userpath))", "userpath('u')", "disp(strcmp(userpath, fullfile(pwd, 'u')))", "c", "userpath(\"clear\")", "disp([isempty(userpath) isempty(path)])",
    "try, userpath('nix'), catch e, disp('refused'), end",
  ]), "    {'+ns'}    {'@cl'}    {'a.m'}    {'b.mat'}    {'u'}\n    97    46   109    10\nrefused\nrefused\n" +
    "    {'a.m'}    {'b.mat'}    {'cl'}    {'ns'}\n     0     1\n     0     1\n     1\n     0     0\n   1\n   1   1\nrefused\n");
}));

test("copyfile, movefile: one item that can't go stops all of them, and no name of a file replaces the file", () => inFolder((d, run) => {
  for (const x of ["a", "b", "t/in", "u", "ab"]) mkdirSync(join(d, x), { recursive: true });
  for (const x of ["a/x.txt", "b/y.txt", "t/1", "t/2", "name", "file", "ab/k1", "ab/k2"]) writeFileSync(join(d, x), x);
  mkdirSync(join(d, "u/2"));
  symlinkSync("name", join(d, "Name"));
  linkSync(join(d, "file"), join(d, "File"));
  symlinkSync("../ab/k2", join(d, "u/k1"));
  const before = () => [readdirSync(d), ...["a", "b", "t", "u", "ab"].map((x) => readdirSync(join(d, x)))];
  const was = before();
  assert.equal(run([
    "s = copyfile('*/*.txt', 'b'); disp(s)", "s = movefile('*/*.txt', 'b'); disp(s)", "[s, m] = movefile('*/*.txt', 'b', 'f'); disp(s), disp(contains(m, 'y.txt'))",
    // (a folder where one file of the tree would go; a link whose target is another of the sources)
    "s = copyfile('t', 'u'); disp(s)", "s = copyfile('ab/*', 'u'); disp(s)",
    "s = movefile('Name', 'name'); disp(s)", "s = movefile('name', 'Name'); disp(s)", "s = movefile('File', 'file', 'f'); disp(s)", "s = movefile('Name', './name'); disp(s)",
  ]), "   0\n   0\n   0\n   1\n   0\n   0\n   0\n   0\n   0\n   0\n");
  assert.deepEqual(before(), was);
  assert.deepEqual([text(d, "name"), readlinkSync(join(d, "Name")), text(d, "ab/k2"), text(d, "file")], ["name", "name", "ab/k2", "file"]);
  assert.equal(run(["movefile name NAME", "movefile a/*.txt b", "disp(isfile({'NAME', 'name', 'b/x.txt'}))"]), "   1   0   1\n");
}));

test("links: isSymbolicLink, resolveFilePath, and what copying and moving do with them", () => inFolder((d, run) => {
  mkdirSync(join(d, "a"));
  writeFileSync(join(d, "a/t.txt"), "T");
  symlinkSync("a/t.txt", join(d, "l"));
  symlinkSync("nowhere", join(d, "broken"));
  symlinkSync("../a", join(d, "a/loop"));
  assert.equal(run([
    "[tf, t] = isSymbolicLink('l'); r = dir('a/t.txt'); disp(tf), disp(t(end-7:end))", "[tf, t] = isSymbolicLink('broken'); disp(tf), disp(ismissing(t))",
    "disp(isSymbolicLink([\"l\"; \"a\"; \"nix\"]))", "try, [tf, t] = isSymbolicLink([\"l\" \"a\"]), catch e, disp('refused'), end",
    "p = resolveFilePath([\"l\" \"broken\" \"nix\"]); disp(endsWith(p(1:2), [\"/l\" \"/broken\"])), disp(ismissing(p))",
    "disp(endsWith(resolveFilePath('l', ResolveSymbolicLinks=true), \"/a/t.txt\"))", "disp(ismissing(resolveFilePath('broken', ResolveSymbolicLinks=true)))",
    "disp(ismissing([resolveFilePath('a', EntryType=\"file\") resolveFilePath('a', EntryType='folder')]))",
    "addpath a", "disp(endsWith(resolveFilePath('t.txt'), \"/a/t.txt\")), disp(ismissing(resolveFilePath('./t.txt')))",
    "copyfile l c.txt", "movefile l m", "try, copyfile('a', 'b'), catch e, disp('refused'), end", "s = copyfile('a', 'b', CopyLinkBehavior=\"resolve\"); disp([s isfolder('b')])",
    "s = copyfile('a', 'a/loop/in', CopyLinkBehavior=\"resolve\"); disp(s)",
  ]), "   1\n/a/t.txt\n   1\n   1\n   1\n   0\n   0\nrefused\n   1   1\n   0   0   1\n   1\n   1\n   1   0\n   1\n   1\nrefused\n   0   0\n   0\n");
  assert.equal(readlinkSync(join(d, "m")), "a/t.txt");
  assert.equal(text(d, "c.txt"), "T");
}));

test("openedFiles, filePermissions and setPermissions", () => inFolder((d, run) => {
  for (const x of ["e", "f"]) { writeFileSync(join(d, x), ""); chmodSync(join(d, x), 0o640); }
  assert.equal(run([
    "disp(size(openedFiles))", "a = fopen('e'); b = fopen('f'); disp(isequal(openedFiles, [a b])), fclose(a); disp(isequal(openedFiles, b)), fclose('all');",
    "p = filePermissions([\"e\" \"f\"]); disp(class(p)), disp(size(p))", "disp(p(2).Type), disp([p(1).Readable p(1).UserExecute p(1).GroupRead p(1).OtherRead])",
    "p(1).OtherRead = true; disp(p(1).OtherRead)", "setPermissions(p, {'GroupRead', 'UserExecute'}, [false true])", "setPermissions(p(2), \"GroupWrite\", 1)",
    "try, p(1).Type = 'x', catch e, disp('refused'), end", "try, p(1).Writable = 2, catch e, disp('refused'), end", "try, filePermissions('nix'), catch e, disp('refused'), end",
    "try, setPermissions(filePermissions('.'), 'Writable', false), catch e, disp('refused'), end", "cd ..",
  ]), "     1     0\n   1\n   1\nmatlab.io.UnixPermissions\n     1     2\nFile\n   1   0   1   0\n   1\nrefused\nrefused\nrefused\nrefused\n");
  assert.deepEqual(["e", "f"].map((x) => statSync(join(d, x)).mode & 0o777), [0o704, 0o720]);
}));

test("filePermissions: an object holds its paths itself, joined, indexed and assigned", () => inFolder((d, run) => {
  for (const x of ["e", "f"]) writeFileSync(join(d, x), "");
  assert.equal(run([
    "p = filePermissions([\"e\" \"f\"]); q = [p filePermissions('.')]; disp(size([p;p])), r = q([3 1]); disp(r(1).Type), disp(class(r(2).AbsolutePath))",
    "q(2) = []; disp(size(q)), q(1) = filePermissions('f'); disp(endsWith(q(1).AbsolutePath, \"/f\"))", "disp([isequal(p(1), filePermissions('e')) isequal(p(1), p(2)) isequal(p, 3)])",
  ]), "     2     2\nFolder\nstring\n     1     2\n   1\n   1   0   0\n");
  // (nothing is kept for the objects that are gone: the module has no table of paths)
  assert.doesNotMatch(readFileSync(join(__dirname, "../../lib/_matlab_fn/files_permissions.py"), "utf8"), /^\w+ = (\[\]|\{\}|dict\(\)|list\(\))$/m);
}));

test("command syntax of the file commands: a word that starts with * . / ~ + or @", () => {
  const kind = (s: string) => lex(s)[0];
  for (const w of ["*.m", "..", ".", "/tmp", "*/*.m", "**", "~/x", "+ns", "@cl", "./a", "*"]) assert.deepEqual((kind("dir " + w + "\n") as any).args, [w], w);
  for (const s of ["dir * 2", "dir .* 2", "dir + 2", "dir / 2", "x *2", "dir = 3", "dir == 3"]) assert.equal((kind(s + "\n") as any).args, undefined, s);
});

test("copyfile: two folders whose destinations are one, by a link, are refused before the first copy", () => inFolder((d, run) => {
  for (const [f, t] of [["a", "A"], ["b", "B"]]) { mkdirSync(join(d, "src", f), { recursive: true }); writeFileSync(join(d, "src", f, "x"), t); }
  mkdirSync(join(d, "dst"));
  mkdirSync(join(d, "one"));
  for (const f of ["a", "b"]) symlinkSync(join("..", "one"), join(d, "dst", f));
  assert.equal(run(["[s, m] = copyfile('src', 'dst'); disp(s), disp(contains(m, 'are the same folder'))", "s = copyfile('src/*', 'dst'); disp(s)"]), "   0\n   1\n   0\n");
  assert.deepEqual(readdirSync(join(d, "one")), []);
}));

test("movefile: a relative link keeps its target, or stays where it is", () => inFolder((d, run) => {
  for (const [f, t] of [["p", "P"], ["q", "Q"]]) { mkdirSync(join(d, f)); writeFileSync(join(d, f, "data"), t); }
  for (const [to, at] of [["data", "p/rel"], ["../p/data", "p/up"], [join(d, "p", "data"), "p/abs"], ["nothing", "p/none"]]) symlinkSync(to, join(d, at));
  mkdirSync(join(d, "tree", "in"), { recursive: true });
  writeFileSync(join(d, "tree", "t"), "T");
  for (const [to, at] of [["../t", "tree/in/own"], ["../../tree/t", "tree/in/named"]]) symlinkSync(to, join(d, at));
  assert.equal(run([
    "[s, m] = movefile('p/rel', 'q', 'MoveLinkBehavior', 'preserve'); disp([s contains(m, 'would lead elsewhere')])",
    "disp([movefile('p/none', 'q') movefile('p/up', 'q') movefile('p/abs', 'q') movefile('p/rel', 'p/rel2')])",
    "disp([movefile('tree', 'tree2'), movefile('tree/in/named', 'tree/in/n2')])",
  ]), "   0   1\n   0   1   1   1\n   0   1\n");
  assert.deepEqual([text(d, "p/rel2"), text(d, "q/up"), text(d, "q/abs")], ["P", "P", "P"]);
  // (without the link that names the folder itself it goes, its own links with it; and a link beside what it leads to)
  rmSync(join(d, "tree/in/n2"));
  assert.equal(run(["disp(movefile('tree', 'q'))", "mkdir w", "disp(movefile('p/*', 'w'))"]), "   1\n   0\n");
  rmSync(join(d, "p/none"));
  assert.equal(run(["disp(movefile('p/*', 'w'))"]), "   1\n");
  assert.deepEqual([text(d, "q/tree/in/own"), text(d, "w/rel2"), readdirSync(join(d, "p")).length], ["T", "P", 0]);
}));
