import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// publish, snapnow and markdowndisp (lib/_matlab_fn/language_publish.py): the rules of their documentation pages
const CLI = __dirname + "/../src/cli.js";

/** The files written to a new folder and main run there: its output, and a reader of the folder's files. */
function go(files: Record<string, string>, main: string, check: (out: string, read: (f: string) => string, dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "publish-"));
  try {
    for (const [f, t] of Object.entries(files)) {
      mkdirSync(join(dir, f, ".."), { recursive: true });
      writeFileSync(join(dir, f), t);
    }
    writeFileSync(join(dir, "main_.m"), main);
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main_.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    check(r.stdout, (f) => readFileSync(join(dir, f), "utf8"), dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const body = (t: string) => t.slice(t.indexOf("<body>"), t.indexOf("<!--"));

test("publish: a script's sections, markup, output, figures and errors", () => {
  go({ "demo.m": [
    "%% Notes on *rain*", "% Some _light_ rain, |mm| 5 < 7, Foo(TM) $a_1+b_1$.", "% See <https://example.org/x the page>.", "%",
    "% * first", "% * second", "%", "% # one", "%", "%  kept   as is", "%", "%   y = x';", "%", "% <<pic.png>>", "%",
    "% <html><u>raw</u></html>", "%", "% <latex>\\hidden</latex>",
    "%% Numbers", "a = 7", "s = '%% no break';", "%{", "%% nor here", "%}",
    "%%", "for k = 1:3", "  plot(1:k+1)", "  snapnow", "end", "fprintf('done\\n')",
    "%% Stops", "b = part(2)", "nosuchthing(1)", "%% After", "disp('unseen')",
    "function r = part(x)", "%% within", "r = x + 40;", "end"].join("\n") },
  "p = publish('demo.m');\ndisp(strcmp(p, fullfile(pwd, 'html', 'demo.html')))\ndisp([a b])\n", (out, read, dir) => {
    assert.equal(out, "   1\n     7    42\n");
    const t = body(read("html/demo.html"));
    for (const part of ["Notes on <b>rain</b></h1>", "<i>light</i>", "<tt>mm</tt> 5 &lt; 7", "Foo&trade;", "$a_1+b_1$",
      '<a href="https://example.org/x">the page</a>', "<ul>\n<li>first</li>\n<li>second</li>\n</ul>", "<ol>\n<li>one</li>\n</ol>",
      "<pre>kept   as is</pre>", "y = x';</pre>", '<img src="pic.png"', "<u>raw</u>", "a =\n\n     7</pre>", "b =\n\n    42</pre>",
      "Unrecognized function or variable 'nosuchthing'.", ">Numbers</a>"]) assert.ok(t.includes(part), part + "\n" + t);
    assert.ok(!t.includes("hidden") && !t.includes('codeoutput">unseen'));
    assert.equal(t.match(/<h1/g)!.length, 5);
    // (three snapshots in the loop, nothing new at the section's end)
    assert.deepEqual(readdirSync(join(dir, "html")).sort(), ["demo.html", "demo_01.png", "demo_02.png", "demo_03.png"]);
    assert.equal(readFileSync(join(dir, "html/demo_01.png")).subarray(1, 4).toString(), "PNG");
  });
});

test("publish: a function file, in another folder, with codeToEvaluate, called from a function", () => {
  go({ "sub/tri.m": "function r = tri(n)\n%% Triangular\n% numbers\nr = n;\nif n > 1, r = n + tri(n - 1); end\nfprintf('<%d>\\n', r);\nend\n" },
    "f = @() caller();\nf();\ndisp(q)\ndisp(exist('tri'))\nfunction caller()\npublish('sub/tri.m', struct('codeToEvaluate', 'q = tri(4);', 'outputDir', 'made/here'));\nend\n", (out, read, dir) => {
      assert.equal(out, "    10\n     0\n");
      assert.ok(body(read("made/here/tri.html")).includes("&lt;1&gt;\n&lt;3&gt;\n&lt;6&gt;\n&lt;10&gt;"));
      assert.ok(!existsSync(join(dir, "sub/html")));
    });
});

test("publish: options", () => {
  const src = "x = 5\ny = x--1; disp('l1'), disp('l2')\nplot(1:3)\n";
  go({ "o.m": src, "bad.m": "z = 1;\nerror('my:id', 'Broken here')\n", "self.m": "publish('self.m');\n" }, [
    "publish('o.m', 'html', evalCode=false, outputDir='a'); disp(exist('x', 'var'))",
    "publish('o.m', showCode=false, maxWidth=300, outputDir='b');",
    "publish('o.m', maxOutputLines=0, useNewFigure=false, outputDir='c');",
    "publish('o.m', maxOutputLines=2, outputDir='d');",
    "try, publish('bad.m', catchError=false), catch e, disp(e.identifier), end",
    "publish('self.m');",
  ].join("\n"), (out, read, dir) => {
    assert.equal(out, "     0\nmy:id\n");
    const [a, b, c, d] = ["a", "b", "c", "d"].map((f) => read(f + "/o.html"));
    assert.ok(!a.includes("codeoutput\"") && !a.includes("<img") && a.includes("codeinput\""));
    assert.ok(!body(b).includes("codeinput\"") && body(b).includes("l2") && b.includes("img.figure { max-width: 300px; }"));
    assert.ok(b.slice(b.indexOf("<!--")).includes("y = x-&#45;1;"));
    assert.ok(!body(c).includes("codeoutput\"") && body(c).includes("<img"));
    assert.ok(body(d).includes('codeoutput">x =') && !body(d).includes("l1</pre>"));
    assert.ok(!existsSync(join(dir, "html/bad.html")));
    assert.ok(read("html/self.html").includes("is being published now"));
  });
});

test("publish: what is refused or wrong is an error, and leaves the session as it was", () => {
  go({ "o.m": "x = 5;\n", "loop.m": "for k = 1:2\n%% inside\ndisp(k)\nend\n", "syn.m": "x = (1\n", "two.m": "function two\na = 1\n%%\nb = 2\nend\n" }, [
    "c = {{'o.m','pdf'}, {'o.m','odt'}, {'none.m'}, {'o.mlx'}, {'loop.m'}, {'syn.m'}, {'two.m'}, {5}, {'o.m','showCode',2}, {'o.m','maxWidth',-1}, {'o.m','bogus',1}, {'o.m','imageFormat','jpg'}, {'o.m','figureSnapMethod','entireFigureWindow'}, {'o.m','maxOutputLines',NaN}};",
    "for k = 1:numel(c)", "  try, publish(c{k}{:}); disp('no error'), catch e, disp(k), end", "end",
    "try, [a, b] = publish('o.m'); catch e, disp(e.message), end",
    "try, publish(), catch e, disp(e.message), end",
    "disp(exist('html', 'dir'))"].join("\n"), (out) => {
    assert.equal(out, Array.from({ length: 14 }, (_, k) => String(k + 1).padStart(6) + "\n").join("") +
      "Too many output arguments.\nNot enough input arguments.\n     0\n");
  });
});

test("markdowndisp: the source, as without MATLAB's desktop; text only", () => {
  go({}, ["markdowndisp('# T')", 'markdowndisp("a" + newline + "b")', "markdowndisp('')",
    "c = {5, [\"a\" \"b\"], {'a'}, sprintf('a\\b')};",
    "for k = 1:4, try, markdowndisp(c{k}), catch e, disp(k), end, end",
    "try, x = markdowndisp('a'); catch e, disp(e.message), end"].join("\n"),
  (out) => assert.equal(out, "# T\na\nb\n\n     1\n     2\n     3\n     4\nToo many output arguments.\n"));
});
