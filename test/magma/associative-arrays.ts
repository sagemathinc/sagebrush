// Associative arrays: what the recorded sessions (test_stdin_assoc*.m) can't hold, the refusals of Sagebrush's own.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

const run = (...lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

// (1 and 6 are equal in GF(5): Magma 2.18-5 keeps the value of one of them, by its own order of the indexes)
test("a new index that would make two indexes of an associative array equal is refused in words, and the array stays as it was", () => {
  const out = run(
    "A := AssociativeArray({1,6,2}); A[1] := 10; A[6] := 60; A[2] := 20;",
    "A[GF(5)!3] := 30;",
    "A[1], A[6], A[2], #A; Keys(A);",
    "A[7] := 70; A[7], A[6];",
  );
  assert.match(out.replace(/\s+/g, " "), /an index in whose universe two indexes of the array are equal is not supported yet/);
  assert.match(out, /\n10 60 20 3\n\{ 1, 2, 6 \}\n70 60\n$/);
});

test("no collision, no refusal: the values follow their indexes into the larger universe, whatever the order they were given in", () => {
  for (const given of [[1, 2, 4], [4, 2, 1], [2, 4, 1]]) {
    const out = run(
      `A := AssociativeArray({1,2,4}); ${given.map((i) => `A[${i}] := ${10 * i};`).join(" ")}`,
      "A[GF(5)!3] := 30; A[1], A[2], A[3], A[4], A[6]; Universe(A);",
    );
    assert.equal(out, "10 20 30 40 10\nFinite field of size 5\n");
  }
});
