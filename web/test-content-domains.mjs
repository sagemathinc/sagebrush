// ci: web-runner order=124 runner=bun
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTENT_DOMAINS, LEGACY_CONTENT_ROOTS, PROJECT_PAGE_LABEL, agentOrigin, checkContentDomains, contentHostProblem, filesOrigin, filesHost, filesHosts, forbiddenContentRoots } from "./content-domains.mts";
import { HOST_RE } from "./cocalc-entry-worker/worker.mjs";
import { SITES, checkSites } from "./output-shell/sites.mts";
const it = (name, f) => { f(); console.log("ok   " + name); };
const legacy = ["cocalcusercontent.com", "cocalcusercontent.dev"];
const empty = () => ({ dev: { root: "", filesOrigin: "", runOrigin: "", renderOrigin: "" }, prod: { root: "", filesOrigin: "", runOrigin: "", renderOrigin: "" } });
const configured = () => ({ dev: { root: "content-example.dev", filesOrigin: "https://files.content-example.dev", runOrigin: "", renderOrigin: "" }, prod: { root: "content-example.com", filesOrigin: "https://files.content-example.com", runOrigin: "", renderOrigin: "" } });
const rootProblem = "dev: choose a dedicated .dev content root";
const originProblem = "dev: filesOrigin must be the exact https files origin under its content root";
it("keeps deployed files routes and all hosted roles unchanged", () => {
  assert.deepEqual(checkContentDomains(), []);
  assert.deepEqual(LEGACY_CONTENT_ROOTS, legacy);
  for (const [env, root] of [["dev", legacy[1]], ["prod", legacy[0]]]) {
    assert.equal(filesOrigin(env), `https://files.${root}`);
    assert.equal(filesHost(env), `files.${root}`);
    assert.deepEqual(filesHosts(env), [`files.${root}`]);
  }
  assert(Object.values(CONTENT_DOMAINS).every((c) => Object.values(c).every((v) => v === "")), "every role unset");
  assert(Object.values(SITES).every((s) => s.shell === ""));
  assert.deepEqual(checkSites(), []);
});
it("rejects the wrong environment suffix without another broken rule", () => {
  const c = empty(); c.dev.root = "content-example.com";
  assert.deepEqual(checkContentDomains(c), [rootProblem]);
});
it("rejects a legacy root with the correct environment suffix", () => {
  const c = empty(); c.dev.root = "cocalcusercontent.dev";
  assert.deepEqual(checkContentDomains(c), [rootProblem]);
});
it("rejects extra labels after a superficially valid root", () => {
  const c = empty(); c.dev.root = "content-example.dev.extra.dev";
  assert.deepEqual(checkContentDomains(c), [rootProblem]);
});
it("requires exact role origins, with a valid corresponding root", () => {
  assert.deepEqual(checkContentDomains(configured()), []);
  for (const value of ["http://files.content-example.dev", "https://files.content-example.com", "https://files.content-example.dev/", "https://files.content-example.dev/x", "https://files.content-example.dev?key=1", "https://user@files.content-example.dev", "https://files.content-example.dev:443"]) {
    const c = configured(); c.dev.filesOrigin = value;
    assert.deepEqual(checkContentDomains(c), [originProblem], value);
  }
});
it("refuses an origin whose root has not been configured", () => {
  for (const origin of ["https://files.content-example.dev", "https://files."]) {
    const c = empty(); c.dev.filesOrigin = origin;
    assert.deepEqual(checkContentDomains(c), [originProblem], origin);
  }
});
it("reports a shared environment root as well as the suffix mismatch", () => {
  const c = empty(); c.dev.root = c.prod.root = "content-example.com";
  assert.deepEqual(checkContentDomains(c), [rootProblem, "dev and prod must use different content roots"]);
});
it("filesOrigin refuses an invalid configuration before returning a route", () => {
  const c = empty(); c.dev.root = "cocalcusercontent.dev";
  assert.throws(() => filesOrigin("dev", c), { message: rootProblem });
});
it("configured routes retain each environment's legacy host alongside its new one", () => {
  const c = configured();
  assert.equal(filesOrigin("dev", c), "https://files.content-example.dev");
  assert.equal(filesHost("prod", c), "files.content-example.com");
  assert.deepEqual(filesHosts("dev", c), ["files.cocalcusercontent.dev", "files.content-example.dev"]);
  assert.deepEqual(filesHosts("prod", c), ["files.cocalcusercontent.com", "files.content-example.com"]);
});
it("legacy and pending content roots stay forbidden for hosted rendering", () => {
  assert.deepEqual(forbiddenContentRoots(), legacy);
  assert.deepEqual(forbiddenContentRoots(configured()), [...legacy, "content-example.dev", "content-example.com"]);
  for (const root of legacy) {
    const problems = checkSites({ ...SITES, dev: { ...SITES.dev, shell: `https://render.${root}/` } });
    assert.deepEqual(problems, [`dev: the shell may not share the app's or the user-content site (${root})`]);
  }
});
it("SEC G-O1, permanent: the agent guest is never on the content root (project pages run people's code there; no PSL listing, ever)", () => {
  assert.equal(agentOrigin("dev"), "");
  assert.equal(agentOrigin("prod"), "");
  const g = "dev: agentOrigin can never be on the content root: project pages (p-<k>) run people's code there (SEC G-O1)";
  // (even the exact agent origin, with no run or render host set: the root always has the p-<k> project pages)
  const c = configured(); c.dev.agentOrigin = "https://agent.content-example.dev";
  assert.deepEqual(checkContentDomains(c), [g]);
  assert.throws(() => agentOrigin("dev", c), /SEC G-O1/);
  for (const role of ["run", "render"]) {
    const d = configured(); d.dev.agentOrigin = "https://agent.content-example.dev"; d.dev[`${role}Origin`] = `https://${role}.content-example.dev`;
    assert.deepEqual(checkContentDomains(d), [g], role);
  }
  // (a malformed one is refused for its form as well)
  for (const bad of ["https://agent.other-example.dev", "http://agent.content-example.dev", "https://x.agent.content-example.dev", "https://agent.content-example.dev/"]) {
    const d = configured(); d.dev.agentOrigin = bad;
    assert.deepEqual(checkContentDomains(d), ["dev: agentOrigin must be the exact https agent origin under its content root", g], bad);
  }
  // (no listing to record: the config has no such key)
  assert.ok(!("pslAdopted" in CONTENT_DOMAINS.dev) && !("pslAdopted" in CONTENT_DOMAINS.prod));
  // (run or render on a root, with no guest anywhere: as before)
  const r = configured(); r.prod.runOrigin = "https://run.content-example.com";
  assert.deepEqual(checkContentDomains(r), []);
});
it("sec2 U3: p- names on a content root are the project pages'; only role hosts and the entry's wildcard otherwise", () => {
  const root = "sagebrushusercontent.com";
  for (const label of ["files", "run", "render", "agent", "*"]) assert.equal(contentHostProblem(`${label}.${root}`, root), "", label);
  const K = "abcdefghijklmnopqrst234567";
  assert.ok(PROJECT_PAGE_LABEL.test(`p-${K}`) && HOST_RE.test(`p-${K}.${root}`), "the entry answers exactly the reserved form");
  for (const label of [`p-${K}`, "p-files", "p-", "p-x"]) assert.match(contentHostProblem(`${label}.${root}`, root), /project pages' \(sec2 U3\)/, label);
  for (const label of ["www", "pfiles", "x.files", "files.x", "Files", ""]) assert.match(contentHostProblem(`${label}.${root}`, root), /only the role hosts/, label);
  assert.match(contentHostProblem("files.sagebrushusercontent.dev", root), /not on/);
  assert.match(contentHostProblem(root, root), /not on/);
});
it("sec2 U3, the deployment: every host a tracked config serves on a content root is a role host or the entry's wildcard", () => {
  const top = join(dirname(fileURLToPath(import.meta.url)), "..");
  const files = execFileSync("git", ["ls-files", "-z", "--", "web", "scripts", ".github"], { cwd: top, encoding: "utf8" }).split("\0")
    .filter((f) => /\.(?:m?[jt]s|jsonc?|toml|ya?ml)$/.test(f) && !/(?:^|\/)test-[^/]*$|\/fixtures\/|node_modules/.test(f));
  const HOST = /([a-z0-9*][a-z0-9*.-]*)\.((?:sagebrush|cocalc)usercontent\.(?:com|dev))\b/g;
  const seen = [], problems = [];
  for (const f of files) {
    // (comments describe hosts, e.g. "p-<k>.<root>"; only what the code and config name is served)
    const text = readFileSync(join(top, f), "utf8").replace(/^\s*(?:\/\/|#|\*).*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, label, root] of text.matchAll(HOST)) {
      const host = `${label}.${root}`, problem = contentHostProblem(host, root);
      seen.push(`${f}: ${host}`);
      if (problem) problems.push(`${f}: ${problem}`);
    }
  }
  assert.deepEqual(problems, []);
  // (the scan sees the deployment: the entry's wildcard routes and the legacy files hosts)
  for (const want of ["web/cocalc-entry-worker/wrangler.jsonc: *.sagebrushusercontent.com", "web/cocalc-entry-worker/wrangler.jsonc: *.sagebrushusercontent.dev"]) assert.ok(seen.includes(want), want);
  assert.ok(seen.some((s) => s.endsWith(": files.cocalcusercontent.com")) && seen.some((s) => s.endsWith(": files.cocalcusercontent.dev")), "the deploy configs' files hosts");
  for (const env of ["dev", "prod"]) for (const h of filesHosts(env)) assert.equal(contentHostProblem(h, h.slice(h.indexOf(".") + 1)), "", h);
});
