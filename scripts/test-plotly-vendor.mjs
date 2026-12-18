// ci: checks.3 order=133 test
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { withoutPlotlyNotice } from "./plotly-notices.mjs";
const root = fileURLToPath(new URL("..", import.meta.url));
const dir = join(root, "web/vendor/plotly");
const read = (f) => readFileSync(join(dir,f));
const sha = (b) => createHash("sha256").update(b).digest("hex");
test("the pinned strict Plotly bundle has complete source and permissive closure bindings", () => {
  const p = JSON.parse(read("provenance.json"));
  assert.equal(p.version,"3.1.0"); assert.equal(p.license,"MIT"); assert.equal(p.strict,true);
  assert.equal(p.source_archive_sha256,"d92b6bb05d9d997b5406943b02991a046808a967d893f79972f2f7e5e6c137b3");
  assert.deepEqual(p.traces,["scatter","scattergl","bar","histogram","heatmap","contour","surface","scatter3d","mesh3d"]);
  assert.equal(sha(read("plotly-sagebrush.min.js")),p.bundle_sha256);
  assert.equal(read("plotly-sagebrush.min.js").length,p.bundle_bytes);
  assert.equal(sha(read("LICENSE")),p.pins.LICENSE);
  assert.match(read("plotly-sagebrush.min.js").toString(),/^\/\*! ported from Plotly.js 3.1.0, MIT/);
  assert.ok(Object.keys(p.input_hashes).length>100);
  const notices=read("THIRD-PARTY-NOTICES.txt").toString();
  for(const d of p.dependencies) {
    assert.match(d.license,/^(MIT|ISC|BSD-3-Clause|Zlib)$/);
    assert.match(d.archive_integrity,/^sha(?:512|1)-/);
    assert.equal(d.declaration.value,d.license);
    assert.match(d.declaration.sha256,/^[a-f0-9]{64}$/);
    assert.ok(notices.includes(`${d.name} ${d.version} (${d.license})`));
    if(d.fallback) { assert.equal(d.license,"MIT"); assert.ok(notices.includes(`Fallback license text for ${d.name}@${d.version}`)); }
  }
  assert.ok(p.dependencies.length>100);
  for(const file of ["provenance.json","THIRD-PARTY-NOTICES.txt","plotly-sagebrush.min.js"]) assert.doesNotMatch(read(file).toString(),/\/scratch\/|\/home\/user\//);
});
test("optional Plotly notices remain complete in the package without entering browser startup metadata", () => {
  const full=readFileSync(join(root,"packages/sagebrush/THIRD-PARTY-NOTICES.txt"),"utf8");
  assert.ok(full.includes("Plotly Technologies"));
  const core=withoutPlotlyNotice(full,root);
  assert.ok(!core.includes("Plotly Technologies"));
  assert.ok(!core.includes("abs-svg-path"));
  assert.ok(core.includes("JavaScript packages in the notebook page"));
  assert.throws(()=>withoutPlotlyNotice(full.replace("### Plotly.js","### Other"),root),/exact Plotly block once/);
});
