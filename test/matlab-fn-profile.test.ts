import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// profile and profsave (lib/_matlab_fn/system_profile.py): the rules of their documentation pages
const CLI = __dirname + "/../src/cli.js";
const FNS = "\nfunction r = outer_(x)\nr = inner_(x) + inner_(x);\nend\nfunction r = inner_(x)\nr = 2*x;\nend\nfunction r = fac_(n)\nr = 1;\nif n > 1, r = n*fac_(n - 1); end\nend\n";

function go(main: string, check: (out: string, dir: string, err: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "profile-"));
  try {
    writeFileSync(join(dir, "main_.m"), main + FNS);
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main_.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    check(r.stdout, dir, r.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("profile: calls, callers, history, and the actions", () => {
  go(["outer_(1);", "profile on", "outer_(1); try, inner_(1, 2); catch, end", "p = profile('info');", "outer_(1);",
    "T = p.FunctionTable; disp({T.FunctionName}), disp([T.NumCalls])",
    "disp(p.FunctionHistory(1:2, :)), disp(size(p.FunctionHistory, 1))",
    "disp([T(1).Children.Index T(1).Children.NumCalls numel(T(1).Parents) T(2).Parents.Index T(2).Parents.NumCalls])",
    "disp(T(1).TotalTime >= T(1).Children.TotalTime && T(1).Children.TotalTime > 0)",
    "profile resume", "outer_(1); fac_(4);", "profile off", "p = profile('info'); disp([p.FunctionTable.NumCalls]), disp([p.FunctionTable.IsRecursive])",
    "profile on -nohistory", "p = profile('info'); disp(numel(p.FunctionTable)), disp(numel(p.FunctionHistory))",
    "profile clear", "s = profile('status'); disp(s.ProfilerStatus), disp(s.HistoryTracking)"].join("\n"), (out) => {
    assert.equal(out, [
      "    {'main_>outer_'}    {'main_>inner_'}", "     1     3",
      "     0     0     1     0     1     1     0     1", "     1     2     2     2     2     1     2     2", "     4",
      "     2     2     0     1     2", "   1", "     2     5     4", "   0   0   1", "     0", "     0", "off", "off", ""].join("\n"));
  });
});

test("profile: what is refused", () => {
  go(["c = {{'fast'}, {'-timer'}, {'-timer', 'processor'}, {'-historysize', 'x'}, {}, {{1}}};",
    "for k = 1:numel(c), try, profile(c{k}{:}), disp('no error'), catch, disp(k), end, end",
    "profile on", "try, profile -history, catch, disp('on'), end", "try, x = profile('on'); catch e, disp(e.message), end", "profile viewer"].join("\n"),
  (out, _dir, err) => {
    assert.equal(out, "     1\n     2\n     3\n     4\n     5\n     6\non\nToo many output arguments.\n");
    assert.match(err, /no Profiler window/);
  });
});

test("profsave: a summary and a page for each function, in profile_results or the folder given", () => {
  go(["profile on", "outer_(3);", "profsave", "p = profile('info');", "profsave(p, \"a/b\")",
    "c = {{5}, {struct('x', 1)}, {p, 5}};", "for k = 1:3, try, profsave(c{k}{:}), disp('no error'), catch, disp(k), end, end"].join("\n"), (out, dir) => {
    assert.equal(out, "     1\n     2\n     3\n");
    for (const d of ["profile_results", "a/b"]) assert.deepEqual(readdirSync(join(dir, d)).sort(), ["function1.html", "function2.html", "index.html"]);
    const t = readFileSync(join(dir, "a/b/function1.html"), "utf8");
    assert.ok(t.includes("main_&gt;outer_") && t.includes('<a href="function2.html">main_&gt;inner_</a></td><td class="n">2</td>'), t);
  });
});
