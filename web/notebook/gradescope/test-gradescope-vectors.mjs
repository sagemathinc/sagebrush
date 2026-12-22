// ci: web-sync.4 order=39 runner=bun
// "PDF for Gradescope": the shared test vectors (vectors.json) over the pure parts, outline.ts and layout.ts, so an
// implementation that vendors those files byte-identical runs the same cases: headings, detection with repeated
// numbers, readOutline's checks and limits, an exercise whose first cell is gone (sections, outlineFor), the layout's
// short name, pages packed and fitted, and the fixed and variable plans with their errors. A case's outline is given
// alone and stored with withOutline(), so those vectors don't name the metadata key; the metadataRead and metadataWrite
// cases do, to pin the shared key metadata.gradescope and the earlier metadata.sagebrush.gradescope.
//   bun web/notebook/gradescope/test-gradescope-vectors.mjs            (--update: write each case's out from this code)
import { readFileSync, writeFileSync } from "node:fs";

const { headingOf, detect, readOutline, withOutline, sections, outlineFor, outlineHash, LIMITS } = await import("./outline.ts");
const { contentBox, paginate, fit, plan, pageList, STAGES, TEXT_FLOOR, PAPER, MARGIN, HEADER } = await import("./layout.ts");

const file = new URL("./vectors.json", import.meta.url);
const V = JSON.parse(readFileSync(file, "utf8"));
const update = process.argv.includes("--update");
const J = JSON.stringify;
// (a value with every object's keys sorted: two results that differ only in key order are the same result)
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const same = (a, b) => J(sorted(a)) === J(sorted(b));
// (a stored outline value in a notebook's metadata, wherever withOutline() keeps it: a marker outline is stored and then
// replaced by the value as is, so malformed values (false, 0, "") are stored too; null means none)
const MARK = { v: 1, paper: "letter", exercises: [{ id: "m", title: "M", cell: "m", pages: 1 }] };
const meta = (value) => {
  if (value === null) return {};
  const md = withOutline({}, MARK);
  const put = (o) => { for (const k of Object.keys(o)) { if (o[k] === MARK || (o[k] && J(o[k]) === J(MARK))) { o[k] = value; return true; } if (o[k] && typeof o[k] === "object" && put(o[k])) return true; } return false; };
  if (!put(md)) throw new Error("withOutline() stored the marker nowhere");
  return md;
};
const run = {
  headingOf: (c) => headingOf(c.in),
  detect: (c) => detect(c.cells),
  readOutline: (c) => readOutline(meta(c.outline)),
  sections: (c) => {
    const r = sections(c.cells, c.exercises);
    return { sections: r.sections.map((s) => [s.exercise, s.cells.map((x) => x.id)]), missing: r.missing };
  },
  outlineFor: (c) => outlineFor({ cells: c.cells, metadata: meta(c.outline) }),
  outlineHash: (c) => outlineHash(c.outline),
  // (the keys themselves, given as whole metadata: which one is read, and what writing an outline leaves)
  metadataRead: (c) => readOutline(c.metadata),
  metadataWrite: (c) => { const given = structuredClone(c.metadata); return { result: withOutline(given, c.outline), given }; },
  contentBox: (c) => contentBox(c.paper),
  paginate: (c) => paginate(c.blocks, c.H),
  fit: (c) => fit(c.stages, c.H, c.budget),
  constants: () => ({ STAGES, TEXT_FLOOR, PAPER, MARGIN, HEADER, LIMITS }),
  plan: (c) => {
    const r = plan(c.exercises, c.mode);
    return "error" in r ? r : { ...r, pageList: pageList(r.exercises) };
  },
};

let checks = 0;
const fails = [];
// (every group has cases, and every group in the file is run, in both modes; a group is one of run's own keys, so a name
// run only inherits (toString, constructor, __proto__, ...) is an unknown group too, and the check itself is checked)
const known = (k) => ["version", "about"].includes(k) || Object.hasOwn(run, k);
for (const k of ["toString", "constructor", "hasOwnProperty", "valueOf", "__proto__"]) if (known(k)) fails.push(`the runner takes the inherited name ${k} for a group`);
for (const k of Object.keys(V)) if (!known(k)) fails.push(`vectors.json has a group this runner doesn't know: ${k}`);
for (const [section, f] of Object.entries(run)) {
  if (!Array.isArray(V[section]) || !V[section].length) { fails.push(`vectors.json has no ${section} cases`); continue; }
  V[section].forEach((c, i) => {
    const got = JSON.parse(J(f(c)) ?? "null");
    if (update) { c.out = got; return; }
    checks++;
    if (!same(got, c.out)) fails.push(`${section}[${i}] ${c.name ?? J(c.in ?? c.paper ?? "")}: expected ${J(c.out)}, got ${J(got)}`);
  });
}
if (update && fails.length) {
  for (const f of fails) console.log("FAIL", f);
  console.log("vectors.json not written");
  process.exit(1);
} else if (update) {
  writeFileSync(file, JSON.stringify(V, null, 1) + "\n");
  console.log("vectors.json: every out written from this code");
} else {
  for (const f of fails) console.log("FAIL", f);
  console.log(`${checks} vectors, ${fails.length} failed`);
  if (fails.length) process.exit(1);
}
