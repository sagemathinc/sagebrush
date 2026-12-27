// time and vtime: a statement that is left early (Magma 2.18-5's answers, the times themselves left out)
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

const run = (input: string) => spawnSync(process.execPath, [CLI, "--magma"], { input: input + "\n", encoding: "utf8", timeout: WALL(60000) }).stdout.replace(/Time: \d+\.\d{3}/g, "T");

test("a time statement left by return, break or continue prints its time then, each as many as it leaves", () => {
  const cases: [string, string][] = [
    ['function f() vtime User1: return 7; end function; SetVerbose("User2", 1); vtime User2: x := f(); print x;', "T\n7\n"],
    ["function f() time return 7; end function; time x := f(); print x;", "T\nT\n7\n"],
    ["function f() for i in [1..3] do time if i eq 2 then break; end if; end for; return 1; end function; time x := f();", "T\nT\nT\n"],
    ["for i in [1..3] do time if i eq 2 then continue; end if; end for;", "T\nT\nT\n"],
    ["time for i in [1..3] do if i eq 2 then break; end if; end for;", "T\n"],
    ['for i in [1..2] do for j in [1..2] do time if j eq 1 then break i; end if; end for; end for; print "ok";', "T\nok\n"],
    ["for i in [1..2] do time for j in [1..2] do if j eq 1 then continue i; end if; end for; end for;", "T\nT\n"],
    ["procedure q(~x) time x := 5; time return; end procedure; q(~y); time q(~y); y;", "T\nT\nT\nT\nT\n5\n"],
    ["function f(n) time if n eq 0 then return 0; end if; time z := f(n - 1); return z; end function; time print f(1);", "T\nT\nT\n0\nT\n"],
    ["for i in [1..2] do time f := function() for j in [1..2] do break; end for; return i; end function; f(); end for;", "T\n1\nT\n2\n"],
  ];
  for (const [input, out] of cases) assert.equal(run(input), out, input);
});

test("a time statement that an error ends prints no time, and leaves none for the next", () => {
  assert.equal(run('try time error "a"; catch e print "c"; end try; time x := 1;'), "c\nT\n");
  assert.equal(run('procedure p() time error "a"; end procedure;\nfor i in [1..3] do try p(); catch e ; end try; end for;\nvtime User1: x := 1; x;'), "1\n");
  assert.match(run('time error "a";\nvtime User1: x := 1;\nx;'), /^\n?Runtime error: a\n\n?1\n$/);
});

test("a call of a name bound to an intrinsic, and defined in a branch not taken, is the intrinsic's", () => {
  assert.equal(run('s := SetVerbose; if false then function s(x, y) return 0; end function; end if; s("User1", 1); GetVerbose("User1");'), "1\n");
});
