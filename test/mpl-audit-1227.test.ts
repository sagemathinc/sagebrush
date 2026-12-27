import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");

function both(name: string): [string[], string[]] {
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), join(TEST, name + ".py")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return [got.trimEnd().split("\n"), readFileSync(join(TEST, name + ".out"), "utf8").trimEnd().split("\n")];
}

test("plot(data=), labels, categories, bins by rule, limits, colours and the current image as Matplotlib 3.11.1's", () => {
  const [got, want] = both("mpl_audit_1227_cases");
  assert.deepEqual(got, want);
});

test("data=: every call that takes it looks its names up as Matplotlib 3.11.1's, the others refuse it", () => {
  const [got, want] = both("mpl_data_names_cases");
  assert.deepEqual(got, want);
});

test("contourf's bands and the places of tick labels as Matplotlib 3.11.1 draws them", () => {
  const [got, want] = both("mpl_audit_1227_pixels");
  assert.equal(got.length, want.length);
  want.forEach((line, i) => {
    if (line.startsWith("contourf")) {
      // (the samples on a band's edge may differ: the edges' smoothing)
      const wrong = [...line].filter((c, j) => c !== got[i][j]).length;
      assert.ok(wrong <= 40, `${line.slice(0, 12)}: ${wrong} of 841 samples differ`);
    } else if (line.startsWith("error")) assert.equal(got[i], line);
    else {
      const [name, a] = line.split(" | "), [mine, b] = got[i].split(" | ");
      assert.equal(mine, name);
      const x = a.trim().split(" "), y = b.trim().split(" ");
      assert.equal(y.length, x.length, got[i]);
      x.forEach((v, k) => assert.ok(v === y[k] || Math.abs(Number(v) - Number(y[k])) <= 3, `${got[i]} (Matplotlib: ${a})`));
    }
  });
});
