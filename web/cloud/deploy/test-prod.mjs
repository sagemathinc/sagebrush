// ci: web-sync.11 order=45
// The PROD promotion's order rule (prod.mjs order): PROD never goes back; equal only for the same commit, a retry.
//   node --test web/cloud/deploy/test-prod.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { order, floor, artifactFloor, verifyServed, held, knowsStates, knowsLinks, readHeld, KNOWS_STATES, KNOWS_LINKS, SAYS_LINKS } from "./prod.mjs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const S = (c) => c.repeat(40);
const M = S("a"), OLD = S("b");
const rec = (o) => ({ cloud: OLD, core: OLD, n: 80, state: "success", ...o });
test("prod order: the first deploy, or an n above PROD's last success, passes", () => {
  assert.equal(order([], { n: 90, core: M }, M).ok, true);
  assert.equal(order([rec({})], { n: 90, core: M }, M).ok, true);
  // (a failure record is never the last deploy)
  assert.equal(order([rec({ n: 95, state: "failure" }), rec({})], { n: 90, core: M }, M).ok, true);
});
test("prod order: below PROD's n, or equal for another commit, refused; equal for the same commit is a retry", () => {
  assert.match(order([rec({})], { n: 70, core: M }, M).reason, /never goes back/);
  assert.match(order([rec({})], { n: 80, core: M }, M).reason, /isn't above PROD's n80/);
  assert.equal(order([rec({ cloud: M, core: M })], { n: 80, core: M }, M).ok, true);
});
test("prod order: a release that isn't the commit's, or isn't a release, refused", () => {
  assert.match(order([], { n: 90, core: OLD }, M).reason, /not aaaaaaaa's/);
  for (const r of [null, { n: 0, core: M }, { n: 1.5, core: M }, { n: 9, core: "x" }]) assert.equal(order([], r, M).ok, false, JSON.stringify(r));
});
test("prod floor: the artifact's registry pruned at or below PROD's C passes; above it (DEV raised C first) refused", () => {
  assert.equal(floor(0, 0).ok, true);
  assert.equal(floor(40, 50).ok, true);
  assert.equal(floor(50, 50).ok, true);
  assert.match(floor(60, 50).reason, /above PROD's C 50: PROD would refuse its own clients from n50 to n59/);
  assert.equal(floor(51, 50).ok, false, "one above");
  for (const [b, p] of [[null, 0], [-1, 0], [0, null], [1.5, 2]]) assert.equal(floor(b, p).ok, false, JSON.stringify([b, p]));
});
test("prod floor: FLOOR.json counts only as the artifact's MANIFEST lists it", () => {
  const d = mkdtempSync(join(tmpdir(), "floor-"));
  try {
    const put = (text, listed = text) => {
      writeFileSync(join(d, "FLOOR.json"), text);
      writeFileSync(join(d, "MANIFEST.json"), JSON.stringify({ files: listed === null ? {} : { "FLOOR.json": { size: Buffer.byteLength(listed), sha256: createHash("sha256").update(listed).digest("hex") } } }));
    };
    put('{"compat":3}\n');
    assert.equal(artifactFloor(d), 3);
    put('{"compat":0}\n', '{"compat":3}\n');
    assert.equal(artifactFloor(d), null, "edited after the MANIFEST");
    put('{"compat":3}\n', null);
    assert.equal(artifactFloor(d), null, "not in the MANIFEST");
    put('{"compat":3,"x":1}\n');
    assert.equal(artifactFloor(d), null, "another shape");
    assert.equal(floor(artifactFloor(d), 5).ok, false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test("prod held: while PROD holds shares back, a release whose site or files host doesn't know their states is refused", async () => {
  const d = mkdtempSync(join(tmpdir(), "held-"));
  try {
    const put = (out, text, name = "index.js") => { const at = join(d, out, "output/v0/workers/default/bundle/chunks"); mkdirSync(at, { recursive: true }); writeFileSync(join(at, name), text); };
    const knows = `const a="EXISTS (SELECT 1 FROM meta m WHERE ${KNOWS_STATES} AND m.v = 'on')";`;
    const said = (status, body) => readHeld("https://x.test", async (u) => { assert.equal(String(u), "https://x.test/api/share/held"); return new Response(body, { status }); });
    const yes = await said(200, '{"held":true}'), no = await said(200, '{"held":false}'), before = await said(401, '{"error":"sign in first"}');
    put("prod", "old"); put("files-prod", "old");
    assert.deepEqual(knowsStates(d), { site: false, files: false, says: false });
    assert.match(held(yes, knowsStates(d)).reason, /site and files Workers don't know .*, and PROD holds shares back$/);
    assert.equal(held(yes, knowsStates(d)).ok, false);
    assert.equal(held(no, knowsStates(d)).ok, true, "nothing is held back");
    assert.equal(held(before, knowsStates(d)).ok, true, "PROD hasn't the states");
    // (one of the two is not enough, whichever it is; and a source map isn't code)
    // (a site that knows them and can't say whether it holds shares back)
    put("prod", knows); put("files-prod", knows);
    assert.deepEqual(knowsStates(d), { site: true, files: true, says: false });
    for (const a of [yes, no, before, null]) assert.match(held(a, knowsStates(d)).reason, /knows the states of shares and has no \/api\/share\/held/);
    for (const a of [yes, no, before, null]) assert.equal(held(a, knowsStates(d)).ok, false, "states without the address");
    put("files-prod", `${knows}if(p==="/api/share/held")x();`);
    assert.equal(held(before, knowsStates(d)).ok, false, "the address in the files host's code is no address of the site's");
    // (and in another file of the site's code, as a bundle may be cut)
    put("prod", 'if(p==="/api/share/held")y();', "other.js");
    assert.deepEqual(knowsStates(d), { site: true, files: true, says: true });
    assert.equal(held(before, knowsStates(d)).ok, true, "the first release with the states and the address");
    rmSync(join(d, "files-prod"), { recursive: true });
    put("prod", knows); put("files-prod", knows, "index.js.map");
    assert.deepEqual(knowsStates(d), { site: true, files: false, says: true });
    assert.equal(held(yes, knowsStates(d)).ok, false, "the files host is old");
    assert.equal(held(yes, { site: false, files: true, says: false }).ok, false, "the site is old");
    put("files-prod", knows);
    assert.equal(held(yes, knowsStates(d)).ok, true);
    // (an answer that isn't one stops an old release)
    for (const [s, b] of [[503, '{"error":"busy"}'], [200, "<html>"], [200, '{"held":"no"}'], [200, '{"held":null}'], [200, '{"held":false,"x":1}'], [200, "null"], [404, '{"error":"not found"}'], [401, "{}"]]) assert.equal(held(await said(s, b), { site: false, files: false }).ok, false, `${s} ${b}`);
    assert.equal(held(null, null).ok, false);
    rmSync(join(d, "files-prod"), { recursive: true });
    assert.throws(() => knowsStates(d), "no Worker there");
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test("prod links: once PROD closes private links, a release whose site or files host doesn't know the rule is refused", async () => {
  const d = mkdtempSync(join(tmpdir(), "links-"));
  try {
    const put = (out, text) => { const at = join(d, out, "output/v0/workers/default/bundle"); mkdirSync(at, { recursive: true }); writeFileSync(join(at, "index.js"), text); };
    const states = `"${KNOWS_STATES}";`, says = 'if(p==="/api/share/held")x();', rule = `\`EXISTS (SELECT 1 ${KNOWS_LINKS}\${y})\`;`, saysRule = `z({held:h,${SAYS_LINKS}:!0});`;
    const go = (a) => held(a, knowsStates(d), knowsLinks(d)), said = (status, body) => ({ status, body });
    const closes = [said(200, { held: false, links_close: true }), said(200, { held: true, links_close: true })], doesnt = [said(200, { held: false }), said(200, { held: true }), said(401, { error: "sign in first" })];
    const none = [null, said(503, { error: "not known now" }), said(200, null), said(200, { held: false, links_close: false }), said(200, { held: false, links_close: "yes" }), said(200, { links_close: true }), said(200, { links_close: true, held: false }), said(200, { held: false, links_close: true, x: 1 }), said(404, { error: "not found" }), said(401, {})];
    // (it knows the states, and not the rule)
    put("prod", states + says); put("files-prod", states);
    assert.deepEqual(knowsLinks(d), { site: false, files: false, says: false });
    for (const a of closes) { assert.equal(go(a).ok, false); assert.match(go(a).reason, /site and files Workers don't know when private links close, and PROD closes them/); }
    for (const a of doesnt) assert.equal(go(a).ok, true, `PROD hasn't the rule: ${JSON.stringify(a)}`);
    for (const a of none) { assert.equal(go(a).ok, false, `no answer: ${JSON.stringify(a)}`); assert.match(go(a).reason, /a STOP for a person/); }
    // (one of the two is not enough)
    put("files-prod", states + rule);
    for (const a of closes) assert.match(go(a).reason, /site Worker doesn't know when/);
    put("prod", states + says + rule + saysRule); put("files-prod", states);
    for (const a of closes) assert.match(go(a).reason, /files Worker doesn't know when/);
    // (both: whatever PROD says, so that one that is broken can be mended)
    put("files-prod", states + rule);
    assert.deepEqual(knowsLinks(d), { site: true, files: true, says: true });
    for (const a of [...closes, ...doesnt, ...none]) assert.equal(go(a).ok, true);
    // (a site with the rule whose answer doesn't say so is always refused)
    put("prod", states + says + rule);
    for (const a of [...closes, ...doesnt, ...none]) { assert.equal(go(a).ok, false); assert.match(go(a).reason, /doesn't say so/); }
    // (a release without the states, with nothing held back, all the same)
    put("prod", "old"); put("files-prod", "old");
    assert.equal(go(closes[0]).ok, false, "without both");
    assert.equal(go(doesnt[0]).ok, true);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test("prod verify: a place that still answers with the old version is asked again, for up to 2 minutes; an answer that stays wrong fails", async () => {
  const d = mkdtempSync(join(tmpdir(), "served-"));
  try {
    const release = { n: 90, core: M }, stamp = { ...release, built: "2026-12-28T09:00:00.000Z" }, old = { n: 80, core: OLD, built: "2026-12-27T09:00:00.000Z" };
    const put = (o) => {
      const texts = { "RELEASE.json": JSON.stringify(release), "STAMP.json": JSON.stringify(o) };
      for (const [f, text] of Object.entries(texts)) writeFileSync(join(d, f), text);
      writeFileSync(join(d, "MANIFEST.json"), JSON.stringify({ cloud: M, core: M, files: Object.fromEntries(Object.entries(texts).map(([f, text]) => [f, { size: Buffer.byteLength(text), sha256: createHash("sha256").update(text).digest("hex") }])) }));
    };
    put(stamp);
    // (what PROD says at a time in seconds: the n of its floors and its stamp; the waiting is counted, not done)
    const served = async (says) => {
      let t = 0, reads = 0;
      const answer = (b) => ({ status: 200, json: async () => b, text: async () => JSON.stringify(b) });
      const get = async (url) => {
        const [n, version] = says(t / 1000);
        if (new URL(url).origin !== "https://sagebrush.space") throw new Error(`not PROD: ${url}`);
        if (new URL(url).pathname === "/api/version") return answer(version);
        reads++;
        return answer({ compat: 0, reload: 0, reload_effective: 0, served: n });
      };
      const v = await verifyServed(d, get, { sleep: async (ms) => { t += ms; }, now: () => t });
      return { ...v, reads, seconds: t / 1000 };
    };
    let v = await served(() => [90, stamp]);
    assert.deepEqual([v.ok, v.reads], [true, 2], "right from the start: two reads");
    v = await served((s) => (s < 100 ? [80, old] : [90, stamp]));
    assert.ok(v.ok && v.seconds >= 100 && v.seconds < 120, `late with the whole version: ${v.reason}`);
    v = await served((s) => [90, s < 60 ? old : stamp]);
    assert.ok(v.ok && v.seconds >= 60, `late with the stamp only: ${v.reason}`);
    v = await served((s) => (s === 5 ? [80, old] : [90, stamp]));
    assert.ok(v.ok && v.seconds >= 10, "a right answer, then an old one: not settled yet");
    for (const [says, why] of [[() => [80, old], /PROD serves n80, not the artifact's n90/], [() => [90, old], /\/api\/version is .*, not the artifact's/], [() => [90, null], /\/api\/version is null/]]) {
      v = await served(says);
      assert.equal(v.ok, false);
      assert.match(v.reason, why);
      assert.match(v.reason, /^still wrong after \d+ s, \d+ reads; /);
      assert.ok(v.seconds >= 110 && v.seconds <= 120, `asked for about two minutes: ${v.seconds} s`);
    }
    // (an artifact that isn't whole is refused at once, and PROD isn't asked)
    put({ ...stamp, n: 91 });
    v = await served(() => [90, stamp]);
    assert.deepEqual([v.ok, v.reads, v.reason], [false, 0, "STAMP.json isn't the artifact's release"]);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test("prod failure record: a failed record after a verified deploy says PROD runs it; a failed deploy step, unknown; earlier, not deployed", () => {
  const run = (step) => JSON.parse(spawnSync(process.execPath, [new URL("./prod.mjs", import.meta.url).pathname, "failure", "a".repeat(40), step, "x"], { encoding: "utf8" }).stdout).deployed;
  assert.deepEqual(["record-success", "cf-deploy-site", "cf-deploy-files", "verify", "check-artifact", "npm-ci"].map(run), ["true", "unknown", "unknown", "unknown", "false", "false"]);
});
test("engine-check's CLI: DEV's site, or PROD's only with --present (cloud-prod.yml's evidence job); any other site refused", () => {
  const cli = (site, flag) => spawnSync(process.execPath, [new URL("./engine-check.mjs", import.meta.url).pathname, site, "/nonexistent/manifest.json", ...(flag ? [flag] : [])], { encoding: "utf8" });
  const refused = (r) => r.status === 1 && /this check is for the DEV site/.test(r.stderr);
  assert.equal(refused(cli("https://sagebrush.space")), true);
  assert.equal(refused(cli("https://evil.example", "--present")), true);
  assert.equal(refused(cli("https://sagebrush.space.evil.example", "--present")), true);
  // (accepted: it gets as far as reading the manifest, which isn't there)
  for (const [site, flag] of [["https://sagebrush.space", "--present"], ["https://dev.sagebrush.space", "--present"], ["https://dev.sagebrush.space"]]) {
    const r = cli(site, flag);
    assert.notEqual(r.status, 0);
    assert.equal(/this check is for the DEV site/.test(r.stderr), false, `${site} ${flag}: ${r.stderr}`);
    assert.match(r.stderr, /ENOENT/);
  }
});
