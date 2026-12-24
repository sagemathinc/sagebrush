// ci: checks.3 order=121
// sw.js's DIGESTS in its short form (web/sw-digests.mjs; the coordinator's ruling Dec 18 2026, with SEC-8D6-1 /
// SEC-522-1: a kept copy is served with its record's headers).  Records of the long form, as a build wrote them before
// (web/fixtures/sw-digests-long-form.json: one of each file type and the notebook page, from a Dec 15 build), are
// shortened and expanded by web/sw.js's own TYPES and headersOf: every one must be served with exactly its long
// record's headers, byte for byte, and a page keeps its whole record.  Then the same on web/dist when it is built.
//
//   node web/test-sw-digests.mjs
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { shortDigests, checkExpansion, swHeadersOf, isPage } from "./sw-digests.mjs";

const here = dirname(fileURLToPath(import.meta.url));
let failed = 0;
const ok = (c, msg) => (c ? console.log(`ok   ${msg}`) : (failed++, console.log(`FAIL ${msg}`)));
const refuses = (f, re) => { try { f(); return false; } catch (e) { return re.test(String(e.message)); } };
const J = JSON.stringify;

const template = readFileSync(join(here, "sw.js"), "utf8");
const long = JSON.parse(readFileSync(join(here, "fixtures", "sw-digests-long-form.json"), "utf8"));
// (an .svg record, the one type no build file had: the build's default for it)
long["badge/x.svg"] = { sha256: "0".repeat(64), size: 1, headers: { "Content-Type": "image/svg+xml", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" } };
const short = shortDigests(long);
const headersOf = swHeadersOf(template);

ok(Object.keys(long).length === 11 && new Set(Object.keys(long).map((p) => (p === "./" ? "./" : p.split(".").pop()))).size === 11, `the long records cover every type the build serves and the page (${Object.keys(long).length})`);
ok(checkExpansion(template, long, short) === Object.keys(long).length, "every record expanded by web/sw.js's headersOf is served with its long record's headers, byte for byte");
for (const [p, d] of Object.entries(long)) {
  const s = short[p];
  ok(J(headersOf(p, s)) === J(d.headers) && s.sha256 === d.sha256 && s.size === d.size, `${p}: served headers ${J(headersOf(p, s)).length} B, the same names, order and values as its long record`);
  ok(isPage(p) ? J(s) === J(d) : J(Object.keys(s)) === J(["sha256", "size"]), `${p}: ${isPage(p) ? "a page keeps its whole record (policy, X-Frame-Options)" : "written as { sha256, size }"}`);
}
ok(J(short["./"].headers) === J(long["./"].headers) && "Content-Security-Policy" in short["./"].headers && "X-Frame-Options" in short["./"].headers, "the notebook page's record keeps its policy and X-Frame-Options");
// (the check itself refuses an expansion that differs: a changed type, a dropped isolation header, a reordered record)
const tweak = (f) => template.replace(/^const headersOf = .*;$/m, (l) => f(l));
ok(refuses(() => checkExpansion(tweak((l) => l.replace('"require-corp"', '"credentialless"')), long, short), /entries served with headers other/), "a changed default header is refused");
ok(refuses(() => checkExpansion(template.replace('"js":"text/javascript"', '"js":"application/javascript"'), long, short), /entries served with headers other/), "a changed type in TYPES is refused");
ok(refuses(() => checkExpansion(template, long, { ...short, "./": { sha256: short["./"].sha256, size: short["./"].size } }), /entries served with headers other/), "a page written short is refused (it would lose its policy)");
ok(refuses(() => checkExpansion(template.replace(/^const headersOf = .*$/m, ""), long, short), /no TYPES or headersOf/), "a sw.js without headersOf is refused");

// (a built web/dist: every short entry is a non-page, every page entry whole, and the shipped sw.js's expansion is the
// template's)
const dist = join(here, "dist", "sw.js");
if (existsSync(dist)) {
  const sw = readFileSync(dist, "utf8"), D = JSON.parse(/^const DIGESTS = (.*);$/m.exec(sw)[1]);
  const shipped = swHeadersOf(sw), keys = Object.keys(D);
  ok(keys.every((p) => (isPage(p) ? typeof D[p].headers === "object" : J(Object.keys(D[p])) === J(["sha256", "size"]))), `web/dist/sw.js: ${keys.length} entries, every page's whole and every other's { sha256, size }`);
  ok(keys.every((p) => J(shipped(p, D[p])) === J(headersOf(p, D[p]))) && keys.every((p) => typeof shipped(p, D[p])["Content-Type"] === "string"), "web/dist/sw.js: the shipped expansion is the template's, and gives every entry a type");
} else console.log("skip web/dist/sw.js (not built)");

if (failed) (console.log(`FAIL: ${failed}`), process.exit(1));
console.log("all passed");
