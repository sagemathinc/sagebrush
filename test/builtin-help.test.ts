import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { notebookSession } from "../src/notebook-session";

interface Documentation {
  doc: string;
  clean_doc: string;
  text_signature: string | null;
  signature: string | null;
  help: string;
}
const root = join(__dirname, "../..");
const cli = join(__dirname, "../src/cli.js");
// Immutable public-attribute and help() observations from CPython 3.14.10, never implementation source.
const oracle: { reference: string; functions: Record<string, Documentation> } = JSON.parse(
  readFileSync(join(root, "test/builtin-help-cpython.json"), "utf8"),
);
const names = Object.keys(oracle.functions);
const py = (code: string) => execFileSync(process.execPath, [cli, "-c", code], { encoding: "utf8" });
const metadata = `import json, inspect
rows = {}
for full in ${JSON.stringify(names)}:
    module, name = full.rsplit('.', 1)
    obj = getattr(__import__(module), name)
    try:
        signature = str(inspect.signature(obj))
    except ValueError:
        signature = None
    rows[full] = [type(obj).__name__, obj.__module__, obj.__name__, obj.__qualname__, obj.__doc__, obj.__text_signature__, signature]
print(json.dumps(rows))`;

test("native builtin metadata carries CPython 3.14.10's public docs and signatures through argument-checking wrappers", () => {
  assert.equal(oracle.reference, "CPython 3.14.10");
  assert.equal(names.length, 24);
  const want = Object.fromEntries(names.map((full) => {
    const [module, name] = full.split(".");
    const row = oracle.functions[full];
    return [full, ["builtin_function_or_method", module, name, name, row.doc, row.text_signature, row.signature]];
  }));
  assert.deepEqual(JSON.parse(py(metadata)), want);
});

test("recorded builtin metadata still matches the pinned real CPython oracle", (t) => {
  const version = execFileSync("python3", ["-I", "-c", "import sys; print('.'.join(map(str, sys.version_info[:3])))"], { encoding: "utf8" }).trim();
  if (version !== "3.14.10") return t.skip(`python3 is ${version}; runtime regression tests still use the immutable 3.14.10 recording`);
  assert.equal(py(metadata), execFileSync("python3", ["-I", "-c", metadata], { encoding: "utf8" }));
});

function helpText(full: string, row: Documentation): string {
  const [module, name] = full.split(".");
  return `Help on function ${name} in module ${module}:\n\n${name}${row.signature ?? ""}\n` +
    row.clean_doc.split("\n").map((line) => line ? "    " + line : "").join("\n") + "\n";
}

test("help(math.sqrt) and representative builtins show their real signature and docstring", () => {
  for (const full of ["math.sqrt", ...names.filter((name) => name !== "math.sqrt")]) {
    const row = oracle.functions[full];
    // The public CPython help page actually includes this doc, independent of Sagebrush's formatter.
    assert.ok(row.help.includes(row.doc.split("\n")[0]), `${full}: oracle help omitted its docstring`);
    const got = py(`import math, builtins\nhelp(${full})`);
    assert.equal(got, helpText(full, row), full);
    assert.ok(got.length < 3000 && !got.includes("$raw") && !got.includes("$sig"), full);
  }
});

test("the synchronized CPython package helper also shows a native builtin signature", () => {
  const code = `import sys, math
sys.path.insert(0, ${JSON.stringify(join(root, "engine/py/python/sagebrush/_sagelib"))})
import _pyjs_help
_pyjs_help.help(math.sqrt)`;
  assert.equal(execFileSync("python3", ["-I", "-c", code], { encoding: "utf8" }),
    helpText("math.sqrt", oracle.functions["math.sqrt"]));
});

test("the actual notebook question-mark path displays native builtin docs, including aliases and double question marks", async () => {
  const messages: any[] = [];
  const session = notebookSession((message) => messages.push(message), { captureStreams: true });
  await session.ready;
  let id = 0;
  const run = async (code: string) => {
    const n = ++id;
    await session.handle({ id: n, code });
    const out = messages.filter((m) => m.id === n && m.stream === "stdout").map((m) => m.text).join("");
    const err = messages.filter((m) => m.id === n && m.stream === "stderr").map((m) => m.text).join("");
    const done = messages.find((m) => m.id === n && m.done);
    assert.ok(done, code + ": no completion message");
    assert.equal(!!done.error, false, code + "\n" + err);
    assert.equal(err, "", code);
    return out;
  };
  await run("import math, builtins");
  for (const full of names) {
    const row = oracle.functions[full];
    assert.equal(await run(full + "?"),
      (row.signature ? `Signature: ${full}${row.signature}\n` : "") +
      `Docstring:\n${row.clean_doc}\nType:      builtin_function_or_method\n`, full);
  }
  await run("from math import sqrt as root");
  assert.equal(await run("root??"), `Signature: root(x, /)\nDocstring:\n${oracle.functions["math.sqrt"].clean_doc}\nType:      builtin_function_or_method\n`);
});

test("documentation preserves calls, arity errors, compiled functions and explicit unknown signatures", () => {
  assert.equal(py(`import math
print(math.sqrt(9), len([1, 2]), sum([1, 2], 4), sorted([3, 1]))
print(math.isclose(1.0, 1.01, rel_tol=0.1), math.gcd(12, 18, 24))
for call in (lambda: math.sqrt(), lambda: math.sqrt(1, 2), lambda: len([], [])):
    try:
        call()
    except TypeError:
        print('TypeError')
def f(a, /, b=2, *, c=3):
    'User documentation.'
import _pyjs_help
print(_pyjs_help.signature(f))
print(_pyjs_help.signature(math.log), _pyjs_help.signature(max))
print(math.sqrt is __import__('math').sqrt)
try:
    math.sqrt.__doc__ = 'replacement'
except AttributeError:
    print('read only')`),
  "3.0 2 7 [1, 3]\nTrue 6\nTypeError\nTypeError\nTypeError\n(a, /, b=2, *, c=3)\nNone None\nTrue\nread only\n");
  const r = spawnSync(process.execPath, [cli, "-c", "import math\nmath.sqrt?"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "Signature: math.sqrt(x, /)\nDocstring:\n" + oracle.functions["math.sqrt"].clean_doc + "\nType:      builtin_function_or_method\n");
});
