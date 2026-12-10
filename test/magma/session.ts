// Magma rows: a program run through the command line as a session (the loader's own row file).
import { test, assert, WALL, CLI } from "./_shared";

test("a Magma program on stdin prints its values and goes on after an error (test/magma/ row file)", () => {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: 'print 2 + 3;\nx := 1 div 0;\nprint "AFTER";\n', encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^5\n/);
  assert.match(r.stdout, /Division by zero/);
  assert.match(r.stdout, /AFTER\n$/);
});

// #3496: each prompt (or cell) is translated on its own, so a call through a variable an earlier input assigned was
// said at the statement's start, not at its "(" as in one translation of the same lines (Magma 2.18 puts it at "(")
test("a call through a variable an earlier input assigned is located at its '(' (#3496)", () => {
  const { magmaToPython, MagmaSyntaxError } = require("../../src/magma");
  const located = (py: string) => /_m\._call\w*\(1, 2,/.test(py);
  // (without the session's bindings, as before; with them, as one translation would)
  assert.equal(located(magmaToPython("f(1, 2);", "<stdin>", { recover: "session" })), false);
  const b = new Map();
  magmaToPython("f := ChangeRing;", "<stdin>", { recover: "session", bindings: b });
  assert.equal(b.get("f"), "var");
  assert.equal(located(magmaToPython("f(1, 2);", "<stdin>", { recover: "session", bindings: b })), true);
  // (a function defined later is the user's own again)
  magmaToPython("function f(x) return x; end function;", "<stdin>", { recover: "session", bindings: b });
  assert.equal(b.get("f"), "fn");
  assert.equal(located(magmaToPython("f(1, 2);", "<stdin>", { recover: "session", bindings: b })), false);
  // (an input that doesn't translate, a cell's syntax error, runs nothing and leaves the bindings as they were)
  assert.throws(() => magmaToPython("k := ChangeRing; k(;", "<cell>", { bindings: b }), MagmaSyntaxError);
  assert.equal(b.has("k"), false);
  // (a parameter of an earlier function is not a top-level binding)
  magmaToPython("function p(y) return y(1); end function;", "<cell>", { bindings: b });
  assert.equal(b.has("y"), false);
});

test("the Magma prompt and notebook cells locate a call through an earlier input's variable at its '(' (#3496)", async () => {
  const { spawnSync } = require("node:child_process");
  const inputs = ["q := hom< Integers() -> Integers() | x :-> x >;", "Q := Rationals();", "q(Q);", "f := ChangeRing;", "f(1,2);"];
  if (spawnSync("sh", ["-c", "command -v script"]).status === 0) {
    // (the interactive prompt, in a pseudo-terminal: each line its own input)
    const r = spawnSync("script", ["-qfec", `exec '${process.execPath}' '${CLI}' --magma`, "/dev/null"],
      { input: inputs.join("\n") + "\nquit;\n", encoding: "utf8", timeout: WALL(60000), env: { ...process.env, TERM: "dumb" } });
    assert.equal(r.status, 0, r.stderr);
    const out = r.stdout.replace(/\r/g, "");
    assert.match(out, /\n>> q\(Q\);\n {4}\^\nRuntime error in map application: Element is not in the domain of the map\n/, out);
    assert.match(out, /\n>> f\(1,2\);\n {4}\^\nRuntime error in 'ChangeRing': Bad argument types\n/, out);
  }
  const { notebookSession } = require("../../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  for (let i = 0; i < inputs.length; i++) await s.handle({ id: i + 1, code: inputs[i], magma: true });
  const out = (id: number) => msgs.filter((m) => m.id === id && m.stream === "stdout").map((m) => m.text).join("");
  assert.match(out(3), /line 1, column 2:\n>> q\(Q\);\n {4}\^\n/, out(3));
  assert.match(out(5), /line 1, column 2:\n>> f\(1,2\);\n {4}\^\n/, out(5));
});
