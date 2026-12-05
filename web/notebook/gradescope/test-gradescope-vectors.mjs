// ci: web-sync.4 order=39 runner=bun
// "PDF for Gradescope": the shared test vectors (vectors.json) over the pure parts, outline.ts and layout.ts, so an
// implementation that vendors those files byte-identical runs the same cases: headings, detection with repeated
// numbers, readOutline's checks and limits, an exercise whose first cell is gone (sections, outlineFor), the layout's
// short name, pages packed and fitted, and the fixed and variable plans with their errors. A case's outline is given
// alone and stored with withOutline(), so the vectors don't name the metadata key.
//   bun web/notebook/gradescope/test-gradescope-vectors.mjs            (--update: write each case's out from this code)
import { readFileSync, writeFileSync } from "node:fs";

const { headingOf, detect, readOutline, withOutline, sections, outlineFor, outlineHash } = await import("./outline.ts");
const { contentBox, paginate, fit, plan, pageList } = await import("./layout.ts");

const file = new URL("./vectors.json", import.meta.url);
const V = JSON.parse(readFileSync(file, "utf8"));
const update = process.argv.includes("--update");
const J = JSON.stringify;
// (an outline, or null for none, in a notebook's metadata)
const meta = (o) => withOutline({}, o);
const run = {
  headingOf: (c) => headingOf(c.in),
  detect: (c) => detect(c.cells),
  readOutline: (c) => readOutline(meta(c.outline)),
  sections: (c) => {
    const r = sections(c.cells, c.exercises);
    return { sections: r.sections.map((s) => [s.exercise.id, s.cells.map((x) => x.id)]), missing: r.missing.map((e) => e.id) };
  },
  outlineFor: (c) => outlineFor({ cells: c.cells, metadata: meta(c.outline) }),
  outlineHash: (c) => outlineHash(c.outline),
  contentBox: (c) => contentBox(c.paper),
  paginate: (c) => paginate(c.blocks, c.H),
  fit: (c) => fit(c.stages, c.H, c.budget),
  plan: (c) => {
    const r = plan(c.exercises, c.mode);
    return "error" in r ? r : { ...r, pageList: pageList(r.exercises) };
  },
};

let checks = 0;
const fails = [];
for (const [section, f] of Object.entries(run)) {
  if (!Array.isArray(V[section]) || !V[section].length) { fails.push(`vectors.json has no ${section} cases`); continue; }
  V[section].forEach((c, i) => {
    const got = JSON.parse(J(f(c)) ?? "null");
    if (update) { c.out = got; return; }
    checks++;
    if (J(got) !== J(c.out)) fails.push(`${section}[${i}] ${c.name ?? J(c.in ?? c.paper ?? "")}: expected ${J(c.out)}, got ${J(got)}`);
  });
}
if (update) {
  writeFileSync(file, JSON.stringify(V, null, 1) + "\n");
  console.log("vectors.json: every out written from this code");
} else {
  for (const f of fails) console.log("FAIL", f);
  console.log(`${checks} vectors, ${fails.length} failed`);
  if (fails.length) process.exit(1);
}
