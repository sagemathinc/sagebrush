import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

// f(:) where f is a function, not a variable: the function gets the character ':'.

const cli = join(__dirname, "..", "src", "cli.js");

function run(files: Record<string, string[]>): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-colon-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text.join("\n") + "\n");
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

test("a bare colon given to a function, a handle or a built-in is ':'", () => {
  assert.equal(run({ "main.m": [
    "f = @(x) x + 100; s.f = f; c = {f};",
    "fprintf('%d %d %d\\n', f(:), s.f(:), c{1}(:))",
    "g = @kind; h = @(varargin) varargin{2};",
    "disp([kind(:) ' ' g(:) ' ' feval(@kind, :) ' ' class(:) ' ' h(1, :)])",
    "disp(double(:))",
    "disp(strcmp(:, ':'))",
    "function r = kind(x)", "r = class(x);", "end",
  ] }), "158 158 158\nchar char char char :\n    58\n   1\n");
});

test("a bare colon given to a constructor, a method or a static method is ':'", () => {
  assert.equal(run({
    "Kinds.m": ["classdef Kinds", "  properties", "    k = 'none'", "    v = [1 2; 3 4]", "  end", "  methods",
      "    function o = Kinds(x)", "      if nargin, o.k = class(x); end", "    end",
      "    function r = m(o, x)", "      r = class(x);", "    end", "  end", "  methods (Static)",
      "    function r = s(varargin)", "      r = class(varargin{1});", "    end", "  end", "end"],
    "main.m": ["o = Kinds(:);", "disp([o.k ' ' o.m(:) ' ' m(o, :) ' ' Kinds.s(:, 2)])", "disp(o.v(2, :))"],
  }), "char char char char\n     3     4\n");
});

test("a bare colon still indexes, in an anonymous function too", () => {
  assert.equal(run({ "main.m": [
    "A = [1 2; 3 4]; row = @(k) A(k, :); part = @(varargin) A(varargin{:});",
    "disp(A(:)')", "disp(row(2))", "disp(part(:, 1)')",
    "A(:, 1) = []; disp(A')",
  ] }), "     1     3     2     4\n     3     4\n     1     3\n     2     4\n");
});
