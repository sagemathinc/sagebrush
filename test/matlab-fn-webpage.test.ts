import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// web (lib/_matlab_fn/system_webpage.py).  The rules are those of the function's documentation page: which addresses go to
// the system's browser, status 1 when there is none, and no text:// page there.
const CLI = __dirname + "/../src/cli.js";

function program(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-web-"));
  try {
    const file = join(dir, "prog.m");
    writeFileSync(file, lines.join("\n") + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", file], { encoding: "utf8", timeout: 120000, env: { ...process.env, TMPDIR: dir } });
    const path = /written to (\S+\.html)/.exec(r.stderr)?.[1];
    return { status: r.status, out: r.stdout, err: r.stderr, page: path === undefined ? null : readFileSync(path, "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("web in a program: the address on stderr, nothing on stdout, and status 1", () => {
  const r = program(["web('https://example.org/a?b=1&c=2')", "web(\"mailto:someone@example.org\", '-new', \"-browser\")", "s = web('HTTP://example.org');", "disp(s), disp(class(s))"]);
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "     1\ndouble\n");
  const lines = r.err.trim().split("\n");
  assert.equal(lines.length, 2, r.err);
  assert.ok(lines[0].endsWith(" https://example.org/a?b=1&c=2") && lines[1].endsWith(" mailto:someone@example.org"), r.err);
});

test("web in a program: a text:// page is written whole to a UTF-8 file", () => {
  const r = program(["web(['text://<p>caf\u00e9 ' repmat('x', 1, 200000) '</p>'])"]);
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "");
  assert.ok(r.page === "\ufeff<p>caf\u00e9 " + "x".repeat(200000) + "</p>");
});

test("web refuses what it can't do, each in words", () => {
  const calls = ["", "''", "5", "NaN", "1i", "['ab'; 'cd']", "[\"https://a.example\" \"https://b.example\"]", "{'https://a.example'}", "string(missing)",
    "'page.html'", "'file:///page.html'", "'ftp://a.example'", "'https://'", "'https:///x'", "'mailto:'", "['https://a.example' char(10) 'b']",
    "'https://a.example', '-old'", "'https://a.example', 3", "'text://x', '-browser'"];
  const r = program([...calls.map((c) => `try, web(${c}), disp('no error'), catch e, disp(e.message), end`),
    "try, s = web('text://x'), catch e, disp(e.message), end", "try, [s, h] = web('https://a.example'), catch e, disp(e.message), end"]);
  assert.equal(r.status, 0, r.err);
  const lines = r.out.trim().split("\n");
  assert.equal(lines.length, calls.length + 2, r.out);
  for (const l of lines) assert.match(l, /^web\b.*\.$/);
  assert.equal(r.err, "");
});

test("web in a notebook: a link, escaped, and a page as HTML output", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  await s.handle({ id: 1, matlab: true, code: "web('https://example.org/?a=1&b=\"<i>')\nx = web(\"mailto:someone@example.org\");\ndisp(x)" });
  await s.handle({ id: 2, matlab: true, code: "web('text://<b>one</b>')" });
  const shown = (id: number) => msgs.filter((m) => m.id === id && m.display).map((m) => m.display["text/html"]);
  const text = (id: number, stream: string) => msgs.filter((m) => m.id === id && m.stream === stream).map((m) => m.text).join("");
  const h = "https://example.org/?a=1&amp;b=&quot;&lt;i&gt;";
  assert.deepEqual(shown(1), [`<a href="${h}">${h}</a>`, '<a href="mailto:someone@example.org">mailto:someone@example.org</a>']);
  assert.deepEqual(shown(2), ["<b>one</b>"]);
  assert.equal(text(1, "stdout"), "     1\n");
  assert.equal(text(1, "stderr") + text(2, "stderr") + text(2, "stdout"), "");
});
