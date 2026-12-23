// The js-arraybuffer gate's checks (plan-d0-2-gate r3): the census
// (scripts/arraybuffer-sites.mjs) against the reviewed classifications in
// test/arraybuffer-sites.json.
//
//   node scripts/arraybuffer-sites-check.mjs [--check] [--report] [--seeds]
//
// --check (the default) prints the problems and exits 1 if there are any.
// --report counts the records by kind and class; --seeds prints the hashes
// of the reviewed seed sections and of the derived entries, and the edges.
//
// Since Dec 1 2026 the census's records and the derived entries are a generated
// record (scripts/records.mjs, record(): never committed), and the frozen base
// census and its deltas ledger are retired: CI computes the record for a pull
// request and for its base, and a record whose kind changed, or a declaration
// newly allocating, needs a reviewer's sign-off there (compareRecords).
//
// What is classified where:
//   lib     every lib member a call or read reaches, by its key ("lib:… :: Iface.member");
//           its class is reviewed, or "per-site" (each record needs a site entry);
//   sites   reviewed entries for single records (code sinks always), keyed by the
//           record's key, bound to its declaration's fingerprint;
//   derived the per-declaration entries: whether calling a scanned declaration may
//           make a new backing store (section 5), computed from the reference
//           graph and the reviewed lib and site classes (generated, not committed).
// A delegating record is classified by itself (section 3.2): its target is dynamic,
// and it says so; it is never no-new-store.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { census, censusText, GENERATED, generatorClosure, generatorContract, inputShas, ROOT } from "./arraybuffer-sites.mjs";

export const TABLE = "test/arraybuffer-sites.json";
const sha = (s) => createHash("sha256").update(s).digest("hex");

// the classes (section 2), and where each may stand
export const CLASSES = {
  allocates: "creates a new ArrayBuffer or SharedArrayBuffer backing store, or copies into one",
  view: "a new ArrayBufferView or DataView over an existing backing store; no new backing store",
  "no-new-store": "no new ArrayBuffer/SharedArrayBuffer/ArrayBufferView backing-store allocation or copy (body-local: excluding any dynamic target it invokes)",
  reserved: "an inbound transfer or clone: r5 1.5's reservation route",
  "wasm-domain": "a WebAssembly.Memory store: the wasm-engine's or wasm-instance's domain, not js-arraybuffer's",
  "not-a-store": "the type mentions a store but the value is never one",
  test: "test-only code",
  "unproved-generated": "a code sink: it can run code whose allocations the census doesn't see (blocks domains until D0-2g)",
  "per-site": "(lib only) each call or read needs its own site entry",
};
const RETURNS = new Set(["existing-store-possible", "no-store"]);
// the edges the derivation follows (scripts/arraybuffer-sites.mjs builds them):
// a reviewer can check the derived entries from the seeds and these
export const EDGE_KINDS = [
  "a call or new whose target resolves to a scanned declaration (through const and destructuring bindings, overload implementations)",
  "a reference to a scanned function or class as a value (passed, stored, returned)",
  "a class to its constructor and to its base class (a lib base: that lib member)",
  "a class's field initializers (their sites belong to the class)",
  "a method to every same-named member of its subclasses (overrides; an abstract member to its implementations)",
  "a getter or setter, by the reference its property access resolves to; and by NAME: a property read or write (dot, literal element key, destructuring, assignment pattern) reaches every scanned accessor of that name, and a key it can't name (a computed key, object spread, JSON.stringify, an Object.* or Reflect.* call with a non-primitive argument) every scanned accessor",
  "implicit invocations, when an operand may be an object: coercion (unary + - ~ ++ --, arithmetic, bitwise, relational, loose equality and compound assignment, in, untagged template spans, a computed key, a lib parameter of primitive type) to every scanned valueOf, toString and [Symbol.toPrimitive]; iteration (for-of, spread, array destructuring, yield*, a lib Iterable/ArrayLike parameter) to every scanned [Symbol.iterator], [Symbol.asyncIterator], next, return, throw; awaiting (await, an async return, for await, a Promise or PromiseConstructor lib call given an object or a callback) to every scanned then; JSON.stringify to every scanned toJSON",
];
const canon = (o) => JSON.stringify(Object.fromEntries(Object.entries(o ?? {}).sort((a, b) => (a[0] < b[0] ? -1 : 1))));
export const seeds = (t, derived) => ({ lib: sha(canon(t.lib)), sites: sha(canon(t.sites)), lib_entries: Object.keys(t.lib ?? {}).length, site_entries: Object.keys(t.sites ?? {}).length, derived: sha(canon(derived)), derived_entries: Object.keys(derived ?? {}).length });

// the names a scanned declaration can have that implicit invocations reach
// (iteration, coercion, awaiting, JSON): section 5's over-approximation
const IMPLICIT_NAME = /(^|\.)(\[Symbol\.(iterator|asyncIterator|toPrimitive)\]|next|return|throw|toString|valueOf|then|toJSON)$/;

export function readTable(root = ROOT) {
  return JSON.parse(readFileSync(join(root, TABLE), "utf8"));
}

// section 5: may calling this declaration make a new store?  The least fixpoint
// over the reference graph: a declaration may allocate if a lib member it calls
// or reads is `allocates`, a record in its body has a site entry of class
// `allocates` or `unproved-generated` (a code sink), or a declaration or class
// it references may allocate.  Dynamic targets are excluded (they are
// delegating records of their own).  Implicit invocations and accessors are
// edges the census adds by protocol and by name (EDGE_KINDS).
export function derive(c, table) {
  const libClass = (k) => table.lib?.[k]?.class;
  const siteClass = new Map();
  for (const r of c.records) {
    const e = table.sites?.[r.key];
    if (e) siteClass.set(r.key, e.class);
  }
  const why = new Map(); // fp -> a witness: the allocating lib member, site, or declaration
  const byFp = c.decls;
  for (const [fp, d] of byFp) {
    for (const k of d.libs) {
      if (libClass(k) === "allocates" || libClass(k) === "unproved-generated") {
        why.set(fp, k);
        break;
      }
    }
  }
  for (const r of c.records) {
    const k = siteClass.get(r.key);
    if ((k === "allocates" || k === "unproved-generated") && !why.has(r.decl)) why.set(r.decl, r.key);
    if (r.target?.lib && libClass(r.target.lib) === "per-site" && k === "allocates" && !why.has(r.decl)) why.set(r.decl, r.key);
  }
  // a protocol member the census couldn't resolve (an obligation) may allocate (fail closed)
  for (const [fp, d] of byFp) if (d.obligation && !why.has(fp)) why.set(fp, "obligation: " + d.obligation);
  const rev = new Map(); // fp -> the declarations that reference it
  const addEdge = (from, to) => (rev.get(to) ?? rev.set(to, new Set()).get(to)).add(from);
  for (const [fp, d] of byFp) for (const t of [...d.refs, ...(d.irefs ?? [])]) addEdge(fp, t);
  const run = () => {
    const work = [...why.keys()];
    while (work.length) {
      const t = work.pop();
      for (const f of rev.get(t) ?? []) {
        if (!why.has(f)) {
          why.set(f, t);
          work.push(f);
        }
      }
    }
  };
  run();
  // (implicit invocations and accessors are edges of the census's own, by protocol)
  const implicitTargets = Object.values(c.protocol ?? {}).flatMap((x) => [...x]);
  const implicitAlloc = implicitTargets.filter((fp) => why.has(fp));
  return { why, implicitTargets, implicitAlloc };
}

// the derived entries: one per declaration some record calls or constructs
export function derivedEntries(c, d) {
  const out = {};
  const name = (fp) => {
    const x = c.decls.get(fp);
    return x ? `${x.file} :: ${x.name}` : fp;
  };
  for (const r of c.records) {
    const fp = r.target?.fp;
    if (!fp || out[fp]) continue;
    const w = d.why.get(fp);
    out[fp] = { decl: `${r.target.decl} :: ${r.target.name}`, class: w ? "allocates" : "no-new-store", ...(w ? { via: c.decls.has(w) ? name(w) : w } : {}) };
  }
  return Object.fromEntries(Object.entries(out).sort((a, b) => (a[1].decl < b[1].decl ? -1 : a[1].decl > b[1].decl ? 1 : a[0] < b[0] ? -1 : 1)));
}

// each record's class: {class, returns?, by} or {problem}
export function classify(c, table, derived) {
  const out = new Map();
  const problems = [];
  const usedLib = new Set();
  const usedSites = new Set();
  for (const r of c.records) {
    const site = table.sites?.[r.key];
    if (site) {
      usedSites.add(r.key);
      // a code sink's entry is bound to its local producer fingerprint, any other to its declaration's (for a
      // module-level site, the function or statement around it: siteDecl)
      const bound = r.kind === "code-sink" ? r.producer : r.siteDecl ?? r.decl;
      if ((r.kind === "code-sink" ? site.producer : site.decl) !== bound) {
        problems.push({ problem: "stale", what: "site entry", key: r.key, detail: `its ${r.kind === "code-sink" ? "producer" : "declaration"} changed (${site.producer ?? site.decl} -> ${bound})` });
        continue;
      }
      if (!CLASSES[site.class] || site.class === "per-site") problems.push({ problem: "invalid", key: r.key, detail: `class ${site.class}` });
      if (r.kind === "delegating" || r.kind === "code-sink") {
        // a site entry can't make a dynamic call no-new-store (section 3.2), nor make a
        // sink safe without a reviewed reading of constant text (section 7.1)
        if (r.kind === "delegating") problems.push({ problem: "invalid", key: r.key, detail: "a delegating record is classified by itself; a site entry for it is refused" });
        if (r.kind === "code-sink" && site.class !== "unproved-generated" && !(r.origin === "constant" && site.class === "no-new-store" && site.text_reviewed)) {
          problems.push({ problem: "invalid", key: r.key, detail: "a code sink is unproved-generated unless its constant text has a reviewed no-new-store reason" });
        }
      }
      if (!site.reason) problems.push({ problem: "invalid", key: r.key, detail: "a site entry needs a reason" });
      out.set(r.key, { class: site.class, returns: site.returns, by: "site" });
      if (r.target?.lib) usedLib.add(r.target.lib);
      continue;
    }
    if (r.kind === "delegating") {
      out.set(r.key, { class: "delegating", by: "self" });
      continue;
    }
    if (r.kind === "code-sink") {
      problems.push({ problem: "unclassified", key: r.key, detail: "a code sink needs a site entry" });
      continue;
    }
    if (r.target?.lib) {
      usedLib.add(r.target.lib);
      const e = table.lib?.[r.target.lib];
      if (!e) problems.push({ problem: "unclassified", key: r.key, detail: `lib member ${r.target.lib}` });
      else if (e.class === "per-site") problems.push({ problem: "unclassified", key: r.key, detail: `lib member ${r.target.lib} is per-site: this record needs a site entry` });
      else out.set(r.key, { class: e.class, returns: e.returns, by: "lib" });
      continue;
    }
    if (r.target?.fp) {
      const e = derived[r.target.fp];
      out.set(r.key, { class: e?.class ?? "?", returns: "existing-store-possible", by: "declaration" });
      continue;
    }
    problems.push({ problem: "unclassified", key: r.key, detail: "no target" });
  }
  // every lib member reached (a call or read anywhere, record or not) is classified
  for (const k of c.libs.keys()) {
    usedLib.add(k);
    const e = table.lib?.[k];
    if (!e) problems.push({ problem: "unclassified", what: "lib member", key: k, detail: JSON.stringify(c.libs.get(k)) });
    else {
      if (!CLASSES[e.class]) problems.push({ problem: "invalid", key: k, detail: `class ${e.class}` });
      if (!e.reason) problems.push({ problem: "invalid", key: k, detail: "a lib entry needs a reason" });
      if (e.returns && !RETURNS.has(e.returns)) problems.push({ problem: "invalid", key: k, detail: `returns ${e.returns}` });
      // a per-site member at a call that isn't a record has no record to classify
      if (e.class === "per-site" && (c.libs.get(k).kinds.clean ?? 0) > 0) problems.push({ problem: "invalid", key: k, detail: "per-site, but some of its calls are clean (not records)" });
    }
  }
  for (const k of Object.keys(table.lib ?? {})) if (!usedLib.has(k)) problems.push({ problem: "stale", what: "lib entry", key: k, detail: "no call or read reaches it" });
  for (const k of Object.keys(table.sites ?? {})) if (!usedSites.has(k)) problems.push({ problem: "stale", what: "site entry", key: k, detail: "no record has this key" });
  return { classes: out, problems };
}

// section 4: pyparse's closure.  Every declaration pyparse/src references is
// in pyparse/src or a lib member (rules 1 and 2: the closure is closed; a
// reference outside fails the rule).  A dynamic edge (rule 2) fails the rule
// for its own site: that site is a delegating or code-sink record, classified
// by itself, never by the group (returned as `excluded`); so does an implicit
// edge outside pyparse/src (a protocol member or accessor reached by an
// untyped operand: unproved, so that declaration leaves the group, and the
// derivation counts the edge).  Typed store sites stay classified one by one
// (rule 3), like any record.
export function pyparseRule(c) {
  const problems = [];
  const excluded = [];
  const inP = (f) => f.startsWith("pyparse/src/");
  for (const r of c.records) {
    if (!inP(r.file)) continue;
    if (r.kind === "delegating" || r.kind === "code-sink") excluded.push(r.key);
  }
  for (const d of c.decls.values()) {
    if (!inP(d.file)) continue;
    for (const t of d.refs) {
      const x = c.decls.get(t);
      if (x && !inP(x.file)) problems.push({ problem: "pyparse", key: `${d.file} :: ${d.name}`, detail: `references ${x.file} :: ${x.name}, outside pyparse/src` });
    }
    for (const t of d.irefs ?? []) {
      const x = c.decls.get(t);
      if (x && !inP(x.file)) excluded.push(`${d.file} :: ${d.name} (implicit -> ${x.file} :: ${x.name})`);
    }
  }
  return { problems, excluded };
}

// section 1, since Dec 1 2026: the generated record of a tree (its census's records by kind, and the derived
// entries), and two of them compared.  Every record of the base still present with its kind needs nothing; a
// record whose kind changed, a store, code-sink or delegating record gone (deleted, or made clean: a type
// annotation can hide a store, section 1's "a store record is never a delta to clean"), and a declaration that newly
// may allocate need a reviewer's sign-off (the classes scripts/records.mjs fails on until they are accepted for the
// head).  Another record gone or new, and a declaration newly no-new-store, are reported: a new record is classified
// by the gate itself, or it fails there.
export function record(root = ROOT, { table = readTable(root), cur = census(root) } = {}) {
  const d = derive(cur, table);
  return recordOf(cur, derivedEntries(cur, d));
}

// (records: key -> kind; declOf: key -> its declaration's fingerprint; fps: every declaration's fingerprint)
export function recordOf(cur, derived) {
  const keys = cur.records.map((r) => r.key).sort();
  const by = new Map(cur.records.map((r) => [r.key, r]));
  return { records: Object.fromEntries(keys.map((k) => [k, by.get(k).kind])), declOf: Object.fromEntries(keys.map((k) => [k, by.get(k).decl])), fps: [...cur.decls.keys()].sort(), derived };
}

const GONE_SIGNOFF = new Set(["store", "code-sink", "delegating"]);
// (a record's key is "file :: declaration :: text #n": an edit of the text, or of the declaration's body, gives new
// keys and fingerprints for the same thing.  So a risky record gone is paired with a new record of the same kind in
// the same declaration (its text edited: reported), and a derived entry with no fingerprint in the base is matched
// by its declaration's name; only a declaration the base had, and didn't have allocating, needs the sign-off.  A new
// declaration that allocates is reported: most do, through what they call, and the gate classifies its records.)
export function compareRecords(base, head) {
  const out = { "arraybuffer:kind-changed": [], "arraybuffer:store-gone": [], "arraybuffer:made-clean": [], "arraybuffer:allocates": [], mechanical: [] };
  // (a record gone while its declaration's fingerprint, its whole body, is unchanged: a type elsewhere made it clean,
  // section 1's annotated "after: clean"; a base or head without fingerprints, a record from before Dec 1 2026, skips it)
  const headFps = head.fps ? new Set(head.fps) : null;
  const where = (k) => k.split(" :: ").slice(0, 2).join(" :: ");
  const fresh = new Map();
  for (const [k, kind] of Object.entries(head.records)) {
    const was = base.records[k];
    if (was === undefined) {
      out.mechanical.push(`new record (${kind}): ${k}`);
      const w = `${where(k)} ${kind}`;
      fresh.set(w, (fresh.get(w) ?? 0) + 1);
    } else if (was !== kind) out["arraybuffer:kind-changed"].push(`${was} -> ${kind}: ${k}`);
  }
  for (const [k, kind] of Object.entries(base.records)) {
    if (k in head.records) continue;
    const w = `${where(k)} ${kind}`;
    if (GONE_SIGNOFF.has(kind) && !(fresh.get(w) > 0)) out["arraybuffer:store-gone"].push(`${kind}: ${k}`);
    else if (headFps && base.declOf?.[k] && headFps.has(base.declOf[k])) out["arraybuffer:made-clean"].push(`${kind}: ${k}`);
    else {
      if (fresh.get(w) > 0) fresh.set(w, fresh.get(w) - 1);
      out.mechanical.push(`record gone: ${k}`);
    }
  }
  // (by name, conservatively: two declarations can share "file :: name", nested helpers in two functions; a name any
  // of whose base declarations didn't allocate reads as not allocating before, so an edit that makes one of them
  // allocate is signed off, at the price of a rare extra sign-off for an edited twin that allocated already)
  const byDecl = new Map();
  for (const e of Object.values(base.derived)) byDecl.set(e.decl, (byDecl.get(e.decl) ?? true) && e.class === "allocates");
  for (const [fp, e] of Object.entries(head.derived)) {
    const was = base.derived[fp];
    const before = was ? was.class === "allocates" : byDecl.get(e.decl);
    if (e.class === "allocates" && before === false) out["arraybuffer:allocates"].push(`${e.decl}, via ${e.via}`);
    else if (e.class === "allocates" && before === undefined) out.mechanical.push(`new declaration (allocates): ${e.decl}`);
    else if (was && was.class !== e.class) out.mechanical.push(`${e.decl}: ${was.class} -> ${e.class}`);
  }
  return out;
}

// the whole gate, for the test and the command line
// a reference into the excluded build output (which the census doesn't read) must be a reviewed generated
// module (GENERATED in arraybuffer-sites.mjs) whose generator still holds its contract and whose input closure
// is the one reviewed; anything else fails, by its path
export function generatedProblems(cur) {
  const out = [];
  for (const g of cur.header.generated ?? []) {
    const where = `referenced by ${g.from.join(", ")} in the excluded build output`;
    const want = GENERATED[g.path];
    if (!g.generator || !want) out.push({ problem: "generated", key: g.path, detail: `${where}, with no reviewed generator` });
    else if (g.contract) out.push({ problem: "generated", key: g.path, detail: `${where}: its generator ${g.generator} breaks the contract (${g.contract})` });
    else {
      // (each file of the closure against its reviewed row; a file with no row, or a row with no file, fails too)
      const have = g.input_sha256 ?? {};
      const files = [...new Set([...Object.keys(have), ...Object.keys(want.inputs)])].sort();
      const changed = files.filter((f) => !Object.hasOwn(have, f) || !Object.hasOwn(want.inputs, f) || have[f] !== want.inputs[f]);
      if (changed.length) out.push({ problem: "generated", key: g.path, detail: `${where}: its generator changed (${changed.map((f) => `${f}: sha256 ${Object.hasOwn(have, f) ? have[f] : "none, not in the closure"}, reviewed ${Object.hasOwn(want.inputs, f) ? want.inputs[f] : "none"}`).join("; ")}): review it and renew GENERATED` });
    }
  }
  return out;
}

export function gate(root = ROOT, { table = readTable(root), cur = census(root) } = {}) {
  const d = derive(cur, table);
  const derived = derivedEntries(cur, d);
  const { classes, problems } = classify(cur, table, derived);
  const pp = pyparseRule(cur);
  problems.push(...pp.problems);
  problems.push(...generatedProblems(cur));
  return { cur, derived, classes, problems, derivation: d, pyparseExcluded: pp.excluded };
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv.includes("--generated")) {
  // each reviewed generated module's closure and sha256 as this tree has them, for a reviewed renewal
  for (const [path, g] of Object.entries(GENERATED)) {
    const { inputs, missing } = generatorClosure(ROOT, g.generator);
    console.log(JSON.stringify({ path, generator: g.generator, inputs: inputs.map((i) => i.path), missing, input_sha256: inputShas(inputs), reviewed: g.inputs, contract: generatorContract(inputs, g.generator, path) }));
  }
  process.exit(0);
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const t0 = Date.now();
  const table = readTable();
  if (process.argv.includes("--update")) {
    console.error("--update is gone: the derived entries are a generated record now (node scripts/records.mjs build)");
    process.exit(2);
  }
  const g = gate(ROOT, { table });
  if (process.argv.includes("--seeds")) {
    console.log(JSON.stringify(seeds(table, g.derived), null, 1));
    for (const e of EDGE_KINDS) console.log("edge:", e);
  }
  if (process.argv.includes("--report")) {
    const by = new Map();
    for (const [k, v] of g.classes) {
      const r = g.cur.records.find((x) => x.key === k);
      const label = `${r.kind}${r.access ? " (read)" : ""} -> ${v.class} by ${v.by}`;
      by.set(label, (by.get(label) ?? 0) + 1);
    }
    console.log(JSON.stringify(Object.fromEntries([...by].sort()), null, 1));
    console.log(`implicit targets ${g.derivation.implicitTargets.length}, allocating ${g.derivation.implicitAlloc.length}`);
  }
  const shown = g.problems;
  for (const p of shown.slice(0, 200)) console.log(JSON.stringify(p));
  console.log(`${shown.length} problems; ${g.cur.records.length} records; ${Date.now() - t0} ms`);
  process.exitCode = shown.length ? 1 : 0;
}

// the table as committed: sections in order, one entry per line
export function tableText(t) {
  const sec = (o) => `{\n${Object.entries(o ?? {}).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n }`;
  return `{"version": 2,\n"lib": ${sec(t.lib)},\n"sites": ${sec(t.sites)},\n"parity": ${sec(t.parity)}\n}\n`;
}
