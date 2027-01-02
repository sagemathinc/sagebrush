import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function run(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

test("digit order, padding, Lucas recurrence and collection conversions", () => {
  const src: string[] = [], want: string[] = [];
  function check(expr: string, value: number | boolean = true) {
    src.push(expr + ";");
    want.push(String(value));
  }
  for (const base of [2, 3, 7, 10, 16, 29]) {
    for (const n of [0, 1, base - 1, base, base ** 3 + 1, 9807]) {
      const digits: number[] = [];
      for (let k = n; k; k = Math.floor(k / base)) digits.push(k % base);
      check(`IntegerToSequence(${n},${base}) eq [Integers() | ${digits}]`);
      check(`SequenceToInteger([Integers() | ${digits}],${base})`, n);
      while (digits.length < 5) digits.push(0);
      check(`IntegerToSequence(${n},${base},5) eq [${digits}]`);
    }
  }
  check("SequenceToInteger([9,0,4])", 409);
  check("IntegerToSequence(302) eq [2,0,3]");
  let a = 2, b = 1;
  for (let i = 0; i <= 50; i++) {
    check(`Lucas(${i})`, a);
    [a, b] = [b, a + b];
  }
  for (const op of ["TupleToList", "Tuplist"]) {
    src.push(`t := <[2,5], "oak", true>; L := ${op}(t);`);
    check("Type(L) eq List");
    check('L[2] eq "oak" and L[3]');
    src.push("L[1][2] := 17;");
    check("L[1][2] eq 17 and t[1][2] eq 5");
    check(`#${op}(<>)`, 0);
  }
  check("Type(Isetset({@ 4,7 @})) eq SetEnum");
  check("Isetset({@ 9,4,2 @}) eq {2,4,9}");
  check("#Isetset({@ Integers() | @})", 0);
  check("Universe(Isetset({@ Integers() | @})) eq Integers()");
  assert.deepEqual(run(src.join("\n") + "\n").trim().split("\n"), want);
});

test("unsettled forms do not run a catch handler", () => {
  const pending = [
    "Lucas(-3)", "Lucas(5/3)", "SequenceToInteger([2,1],2)", "IntegerToSequence(-2)",
    "IntegerToSequence(7,true)", 'IntegerToSequence(7,"a")',
    "IntegerToSequence(7,3,false)", 'IntegerToSequence(7,3,"x")',
    "SequenceToInteger([1,2],true)", 'SequenceToInteger([1,2],"a")',
    "TupleToList([1])", "Tuplist(3)", "Isetset([2,3])",
  ];
  const source = pending.map(expr => `try v := ${expr}; print "answered"; catch e print "caught"; end try;`);
  const text = run(source.join("\n") + "\n");
  assert.doesNotMatch(text, /^(answered|caught)$/m);
  assert.equal((text.match(/not\s+supported\s+yet/g) || []).length, pending.length, text);
});
