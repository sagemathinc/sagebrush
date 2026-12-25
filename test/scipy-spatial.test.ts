import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const cli = __dirname + "/../src/cli.js";
const cases = __dirname + "/../../test/scipy_spatial_cases";
const edgeCases = __dirname + "/../../test/scipy_spatial_edge_cases";

test("scipy.spatial distances and trees match the pinned SciPy 1.18.1 rows", () => {
  const want = readFileSync(cases + ".expected", "utf8").split("\n");
  const got = execFileSync(process.execPath, [cli, cases + ".py"], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++)
    assert.equal(got[i], want[i], "spatial output line " + (i + 1));
});

test("scipy.spatial with missing values, zero weights and narrow integers matches the pinned SciPy 1.18.1 rows", () => {
  const want = readFileSync(edgeCases + ".expected", "utf8").split("\n");
  const got = execFileSync(process.execPath, [cli, edgeCases + ".py"], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++)
    assert.equal(got[i], want[i], "spatial edge output line " + (i + 1));
});

test("spatial loads lazily and names unavailable sparse and structured outputs", () => {
  const code = `
import scipy
t = scipy.spatial.KDTree([[0], [1]])
for kind in ('dok_matrix', 'dok_array', 'coo_array', 'coo_matrix', 'ndarray'):
    try:
        t.sparse_distance_matrix(t, 1, output_type=kind)
    except NotImplementedError as e:
        assert kind in str(e) and "sparse_distance_matrix" in str(e)
    else:
        raise AssertionError(kind)
`;
  execFileSync(process.execPath, [cli, "-c", code]);
});
