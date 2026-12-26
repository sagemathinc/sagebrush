// try ... catch (magma-tests/test_stdin_try*.m have Magma's answers): what catch must not take, and the depth it goes.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL, magmaToPython } from "./_shared";

const run = (input: string) => spawnSync(process.execPath, [CLI, "--magma"], { input: input + "\n", encoding: "utf8", timeout: WALL(60000) }).stdout;

test("catch doesn't take a refusal of Sagebrush's own: it is reported, and the handler never runs", () => {
  const refusals: [string, RegExp][] = [
    ["Sqrt(-1)", /not supported yet/],
    ["QuadraticField(4)", /not\s+supported yet/],
    ["Self(1)", /not implemented in Sagebrush/],
    ["5`real", /not\s+supported yet/],
  ];
  for (const [e, words] of refusals) {
    const out = run(`x := 1; try x := ${e}; catch e x := 2; print "handler"; end try; x; f := function() try return ${e}; catch e return "handler"; end try; end function; f();`);
    assert.match(out, words, e);
    assert.doesNotMatch(out, /handler\n/, e);
    assert.match(out, /^1$/m, e);
  }
});

test("a try leaves nothing half done: iterators, permutation groups, the variables of loops", () => {
  assert.equal(run(`j := "j";
for i in [1..3] do try for j in {1..5} do if j eq i then error "x"; end if; end for; catch e i, j; end try; end for; j;
G := Sym(4); for i in [1..3] do try [G | (1, 2), 1/(i-i)]; catch e "c"; end try; end for;
f := function(S) n := 0; for x in S do try for y in S do n +:= 1/(x-y); end for; catch e n +:= 100; end try; end for; return n; end function;
f({1, 2, 3});`), "1 j\n2 j\n3 j\nj\nc\nc\nc\n605/2\n");
});

test("tries in one another: as many levels as other statements, else refused in words", () => {
  const nest = (n: number) => "try ".repeat(n) + 'error "x"; ' + Array.from({ length: n }, (_, k) => `catch e${k} print e${k}\`Object; error "${k}"; end try; `).join("");
  const out = run(nest(12));
  assert.equal(out, "x\n" + Array.from({ length: 11 }, (_, k) => `${k}\n`).join("") + "Runtime error: 11\n");
  assert.match(run(nest(400) + "\n7;"), /nested|deep/);
  assert.match(run(nest(400) + "\n7;"), /\n7\n$/);
});

test("a call by reference tells the runtime its variables, an intrinsic that changes its argument doesn't", () => {
  const py = magmaToPython("procedure p(~x, y) x := y; end procedure; a := 1; p(~a, 2); S := [1]; Append(~S, 2);");
  assert.match(py, /_mto=\(globals\(\), \(1, 52\), "a"\)/);
  assert.equal(py.match(/_mto=/g)!.length, 1);
});
