// Magma 2.18-5, stdin. Compare the whole session, including blank lines and the func< > frame.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("iteration errors point at the failing binder in comprehensions and for statements", () => {
  const file = join(__dirname, "../../..", "magma-tests", "test_stdin_iteration_caret");
  assert.equal(session(readFileSync(file + ".m", "utf8")), readFileSync(file + ".out", "utf8"));
});

test("membership in an integer in a comprehension condition points at the in operator", () => {
  assert.equal(session("[ g : g in [1,2] | g in 3 ];\n"), `
>> [ g : g in [1,2] | g in 3 ];
                        ^
Runtime error in 'in': Bad argument types
Argument types given: RngIntElt, RngIntElt

`);
});

test("operand types name functions as Magma does, UserProgram and Intrinsic", () => {
  const file = join(__dirname, "../../..", "magma-tests", "test_stdin_program_types");
  assert.equal(session(readFileSync(file + ".m", "utf8")), readFileSync(file + ".out", "utf8"));
});

test("an intrinsic that lists its arguments' types itself names a function UserProgram too", () => {
  const out = session("u := func< x | x >;\nRandom(u, 1);\nQuadraticField(u);\n");
  assert.match(out, /'Random': Bad argument types\nArgument types given: UserProgram, RngIntElt\n/);
  assert.match(out, /'QuadraticField': Bad argument types\nArgument types given: UserProgram\n/);
});

test("a binder's position takes no bracket level of the generated Python: the nesting allowance is unchanged", () => {
  // (12 levels ran before positions were passed, and 13 were refused)
  const nested = (n: number) => `S := [1]; ${"[1 : i in ".repeat(n)}S${"]".repeat(n)};\n`;
  assert.equal(session(nested(12)), "[ 1 ]\n");
  assert.match(session(nested(13)), /User error: this statement is nested too deeply for Sagebrush/);
});

test("a bad argument types error scans a sequence held many times once, whatever the holder and operator: a count, not a time", () => {
  const py = [
    "import _magma as m",
    "class Counted(m.MSeq):",
    "    __slots__ = ()",
    "    scans = 0",
    "    def __iter__(self):",
    "        Counted.scans += 1",
    "        return m.MSeq.__iter__(self)",
    "S = Counted(['item'] * 600)",
    "A = m.MSeq([m.MSeq([S]) for _ in range(4000)])",
    "for f in (lambda: m._in(A, 3), lambda: m._in(A, m.MTuple((1, 2)))):",
    "    Counted.scans = 0",
    "    try:",
    "        f()",
    "        print('no error')",
    "    except m.MagmaError as e:",
    "        print(str(e).splitlines()[-1], Counted.scans)",
    // (one memo for all the arguments of a message)
    "Counted.scans = 0",
    "print(str(m._bad_types('Gcd', (A, A))).splitlines()[-1], Counted.scans, len(m._TYPE_MEMO))",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(60000) });
  const t = "SeqEnum[SeqEnum[SeqEnum[MonStgElt]]]";
  assert.equal(r.stdout, `Argument types given: ${t}, RngIntElt 1\nArgument types given: ${t}, Tup 1\nArgument types given: ${t}, ${t} 1 0\n`, r.stderr);
});
