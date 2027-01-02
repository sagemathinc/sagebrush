// try ... catch (magma-tests/test_stdin_try*.m have Magma's answers): what catch must not take, and the depth it goes.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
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

test("an error's kind decides what catch takes, whatever its words: _Fault is taken, _Refusal never, and every new error has one", () => {
  // (both ways: a fault in words that sound like a refusal, a refusal in words that sound like a fault)
  const py = `import _magma as m, _magma_try as t
for kind in (m._Fault, m._Refusal, m.MagmaError):
    print([t._words(kind(words, "'f'", False)) is not None for words in ("argument 1 can't be zero", "Argument 1 is zero", "this is not supported yet")])
print(t._words(m._arg_error("f", "the limit of f is 3", m._Fault)) is not None, m._refuses(m._Fault("x")), m._refuses(m._Refusal("x is not supported yet")))`;
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, "[True, True, True]\n[False, False, False]\n[False, True, False]\nTrue False True\n", r.stderr);
  const check = spawnSync("python3", [join(__dirname, "..", "..", "..", "test", "magma_errors.py"), "--check"], { encoding: "utf8" });
  assert.equal(check.stdout, "[]\n", check.stderr);
});

test("catch takes the errors in our own words that Magma gives too, and none of the cases that no record settles", () => {
  const faults = ["Stabilizer(Sym(3), {1,7})", "Stabilizer(Sym(3), 7)", "pCore(Sym(4), 4)", "SL(0, 3)", "GL(2, 6)", "GL(2, 3) ! [1,1,1,1]", "GL(2, 3).5",
    "GL(2, 3).1 * GL(2, 5).1", "CharacterTable(Sym(3))[3]^-1", "IsDiagonal(Matrix(2, 3, [1,0,0,0,1,0]))"];
  const refusals = ["sub< SL(2, 3) | [2,0,0,1] >", "SylowSubgroup(GL(2, 3), 4)", "Index(SL(2, 3), GL(2, 3))", "CharacterTable(Sym(3))[1] + 1", "1 - CharacterTable(Sym(3))[1]",
    "CharacterTable(Sym(3))[1]^(1/2)", "CharacterTable(Sym(3))[1](2)"];
  const said = (calls: string[]) => run([...calls.map((x) => `try x := ${x}; print "no error"; catch e print "caught"; end try;\nprint "@@";`)].join("\n"))
    .split("@@\n").slice(0, -1).map((out) => out.replace(/\s+/g, " ").trim());
  assert.deepEqual(said(faults), faults.map(() => "caught"));
  const refused = said(refusals);
  assert.equal(refused.length, refusals.length);
  refused.forEach((out, i) => assert.match(out, /^(?!.*(caught|no error)$).*Runtime error.*not supported yet/, refusals[i]));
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

test("a call of a name that holds different things is checked when it runs", () => {
  // (the calls a definition alone doesn't settle: in a branch not taken, in a loop before a second definition, a
  // comprehension's and a where's variable; one that is settled is a direct call)
  const p = "p := procedure(x) print x; end procedure; ", c = " catch e print \"caught\"; end try;";
  assert.equal(run(p + "if false then function p(x) return x; end function; end if; try z := p(3);" + c), "caught\n");
  assert.equal(run("procedure p(x) print x; end procedure; try [j(5) : j in [* p *]];" + c), "caught\n");
  assert.equal(run("function add(a, b) return a + b; end function; try print j(1) where j is add;" + c), "caught\n");
  assert.equal(run("try map<{1,2}->{3,4} | <1,3>, 7>(1);" + c), "caught\n");
  assert.match(magmaToPython("function f(x) return x; end function; f(1) + 1;"), /_m\._first\(f\(1\)\)/);
});

test("a loop's variable is undeclared after its loop, inside the statement too", () => {
  const undeclared = /User error: Identifier 'i' has not been declared or assigned/;
  assert.match(run("if true then for i in [1] do ; end for; print i; end if;"), undeclared);
  assert.match(run('if true then for i in [1] do ; end for; try print i; catch e print "caught"; end try; end if;'), undeclared);
  assert.match(run("if true then for i in [1..2] do for j in [1..2] do ; end for; end for; print i; end if;"), undeclared);
  assert.equal(run('if true then i := 1; delete i; for i in [1] do ; end for; try print i; catch e print "caught"; end try; end if;'), "caught\n");
});

test("a parameter an intrinsic doesn't have here is a refusal, which a program doesn't catch", () => {
  // (Magma may have it: the program would go on with a wrong answer.  The last one's answer is Magma's own)
  for (const call of ['MinimumWeight(HammingCode(GF(2),3) : Method := "x")', "Factorization(12 : Foo := 1)", "Sin(1.5 : Foo := 1)"]) {
    const out = run(`try x := ${call}; print "answered"; catch e print "handler"; end try;`);
    assert.match(out, /with the parameter (?:Method|Foo) is not\s+supported\s+yet/, call);
    assert.doesNotMatch(out, /^(?:handler|answered)$/m, call);
  }
  assert.equal(run('try x := IsPrime(13 : Bar := 1); catch e print "handler"; end try;'), "handler\n");
});
