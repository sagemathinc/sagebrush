// Magma rows: a comprehension set that reads its own variable reads its other names first (its undeclared ones).
import { test, assert, WALL, CLI, magmaToPython } from "./_shared";

// (each program on its own, all at once)
const runAll = (srcs: string[]): Promise<string[]> => {
  const { spawn } = require("node:child_process");
  return Promise.all(srcs.map((src) => new Promise<string>((resolve, reject) => {
    const p = spawn(process.execPath, [CLI, "--magma"], { timeout: WALL(60000) });
    let out = "", err = "";
    p.stdout.on("data", (d: Buffer) => (out += d));
    p.stderr.on("data", (d: Buffer) => (err += d));
    p.on("error", reject);
    p.on("close", (code: number) => (code === 0 ? resolve(out) : reject(new Error(`${src}: exit ${code}: ${err}`))));
    p.stdin.end(src);
  })));
};

test("a comprehension set's early reads skip only the quantifier witnesses of its own statement, not a later one's (#3489)", async () => {
  const undeclared = /\^\nUser error: Identifier 't' has not been declared or assigned\n/;
  const uninitialized = /Runtime error: Variable 'x' has not been initialized\n/;
  const rows: [string, RegExp | string][] = [
    // a witness of the same name in a later statement: the read here is still undeclared, said before it runs
    ["x := 3; [ x : x in [x, t] ]; print exists(t){ j : j in [1] | true };", new RegExp(`${undeclared.source}true\n$`)],
    ["x := 3; [ x : x in [x, t] ]; print forall(t){ j : j in [1] | false };", new RegExp(`${undeclared.source}false\n$`)],
    ["x := 3; [ x : x in [t, x, u] ]; print exists(t, u){ <j, j> : j in [1] | true };", new RegExp(`${undeclared.source}true\n$`)],
    ["x := 3; { x : x in {x, t} }; print exists(t){ j : j in [1] | true };", new RegExp(`${undeclared.source}true\n$`)],
    ["x := 3; exists{ x : x in [x, t] | true }; print exists(t){ j : j in [1] | true };", new RegExp(`${undeclared.source}true\n$`)],
    // an earlier statement's witness: assigned, or (none found) unassigned again
    ["x := 3; print exists(t){ j : j in [1] | true }; [ x : x in [x, t] ];", new RegExp(`^true\n[\\s\\S]*${uninitialized.source}`)],
    ["x := 3; print exists(t){ j : j in [1] | false }; [ x : x in [x, t] ];", new RegExp(`^false\n[\\s\\S]*${undeclared.source}$`)],
    // a witness the statement itself may assign (in the set, in the condition, later in the statement): not read early
    ["x := 3; [ x : x in (exists(t){ j : j in [1] | true } select [t] else [x]) ];", "[ 1 ]\n"],
    ["x := 3; [ x : x in [x, t] | exists(t){ j : j in [1] | true } ];", uninitialized],
    ["x := 3; print [ x : x in [x, t] ], exists(t){ j : j in [1] | true };", uninitialized],
    ["x := 3; for i in [1..1] do [ x : x in [x, t] ]; b := exists(t){ j : j in [1] | true }; end for;", uninitialized],
  ];
  const outs = await runAll(rows.map(([src]) => src));
  rows.forEach(([src, want], k) => {
    if (typeof want === "string") assert.equal(outs[k], want, src);
    else assert.match(outs[k], want, src);
    // (no marker of a deferred read is left in the code)
    assert.ok(!magmaToPython(src).includes("\0"), src);
  });
});

test("a comprehension set's early reads: an undeclared name said at its identifier, a skipped witness read adds no nesting, witnesses tracked in linear time (#3489)", async () => {
  // (an undeclared name read early is said at the read, not at an earlier "t" in a string)
  const undeclaredAt = (col: number, name: string) =>
    `\n>> [x : x in ["${name}", x, ${name}]];\n${" ".repeat(col + 2)}^\nUser error: Identifier '${name}' has not been declared or assigned\n`;
  // (P: [1] in 38 parentheses, as deep as a statement may be when the skipped read of t adds nothing)
  const P = "(".repeat(38) + "[1]" + ")".repeat(38);
  const rows: [string, (out: string) => void][] = [
    ['x := "x";\n[x : x in ["t", x, t]];\nprint exists(t){j : j in [1] | true};\n', (o) => assert.equal(o, undeclaredAt(20, "t") + "true\n")],
    ['x := "x";\n[x : x in ["q", x, q]];\n', (o) => assert.equal(o, undeclaredAt(20, "q"))],
    [`t := 4; x := 3;\nprint [x : x in (true select ${P} else [x, t])], exists(t){j : j in [1] | true};\nprint t;\n`, (o) => assert.equal(o, "[ 1 ]\ntrue\n1\n")],
  ];
  const outs = await runAll(rows.map(([src]) => src));
  rows.forEach(([, check], k) => check(outs[k]));
  // (many quantifiers with the same witness: translated in time linear in their number)
  const copies = (n: number) => "b := exists(t){j : j in [1] | true};\n".repeat(n);
  const time = (n: number) => {
    const t0 = process.hrtime.bigint();
    magmaToPython(copies(n), "<w>", { recover: "file" });
    return Number(process.hrtime.bigint() - t0) / 1e6;
  };
  time(4000);
  const small = time(4000), large = time(32000);
  assert.ok(large < 20 * small + WALL(500), `4000: ${small} ms, 32000: ${large} ms`);
});
