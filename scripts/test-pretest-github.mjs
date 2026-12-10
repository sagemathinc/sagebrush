// ci: checks.6 order=35
// ci/pretest/github.mjs: the neutral `pretest` check run (the App JWT signed through KMS, the narrowed installation
// token, the one POST), against a fake fetch and a fake KMS that signs the digest with a local RSA key the way KMS's
// RSA_SIGN_PKCS1_2048_SHA256 does, so the JWT is checked as RS256 with the public key.  And C4: the check's text holds
// only the controller's own words.
//   node scripts/test-pretest-github.mjs
import { spawnSync } from "node:child_process";
import { constants, createHash, generateKeyPairSync, privateEncrypt, verify } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as G from "../ci/pretest/github.mjs";
import * as C from "../ci/pretest/controller.mjs";

let failures = 0;
const ok = (c, what) => (c ? console.log("ok  ", what) : (failures++, console.log("FAIL", what)));

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
// (PKCS#1 v1.5 over a precomputed SHA-256: the DigestInfo prefix, then the digest)
const DIGEST_INFO = Buffer.from("3031300d060960864801650304020105000420", "hex");
const rsaSignDigest = (digest) => privateEncrypt({ key: privateKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.concat([DIGEST_INFO, digest]));
const SA_TOKEN = "ya29.SA-TOKEN-never-shown";
const INST_TOKEN = "ghs_INSTALLATION-never-shown";
const NOW = Date.UTC(2026, 11, 4, 2, 0, 0);
const now = () => NOW;
const H = "b".repeat(40), M = "a".repeat(40), T = "c".repeat(40);

// a fake fetch: KMS, then GitHub's installation, access token and check-runs; each answer can be overridden
function fakeFetch(over = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, method: init.method, headers: init.headers, body });
    const answer = (status, json) => ({ status, json: typeof json === "function" ? json : async () => json });
    for (const [re, a] of Object.entries(over)) if (new RegExp(re).test(url)) return answer(...a);
    if (url.endsWith(":asymmetricSign")) return answer(200, { signature: rsaSignDigest(Buffer.from(body.digest.sha256, "base64")).toString("base64") });
    if (url.endsWith("/repos/sagemathinc/sagebrush/installation")) return answer(200, { id: 4242 });
    if (url.endsWith("/app/installations/4242/access_tokens")) return answer(201, { token: INST_TOKEN });
    if (url.endsWith("/repos/sagemathinc/sagebrush/check-runs")) return answer(201, { id: 1 });
    return answer(404, {});
  };
  return { f, calls };
}
const signer = (f) => G.kmsSigner({ token: async () => SA_TOKEN, fetch: f });

// ---- the JWT
{
  const { f, calls } = fakeFetch();
  const jwt = await G.appJwt({ appId: "123456", sign: signer(f), now });
  const [h, p, s] = jwt.split(".");
  const header = JSON.parse(Buffer.from(h, "base64url"));
  const payload = JSON.parse(Buffer.from(p, "base64url"));
  ok(header.alg === "RS256" && header.typ === "JWT" && payload.iss === "123456" && payload.iat === NOW / 1000 - 60 && payload.exp === NOW / 1000 + 540 && Object.keys(payload).length === 3,
    "the App JWT: RS256, iss the App, issued a minute back and good for 9 minutes (GitHub's limit is 10)");
  ok(verify("sha256", Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s, "base64url")), "the JWT verifies with the App's public key: KMS's digest signature is RS256");
  const k = calls[0];
  ok(calls.length === 1 && k.url === `https://cloudkms.googleapis.com/v1/${G.KMS_KEY}:asymmetricSign` && k.method === "POST" && k.headers.Authorization === `Bearer ${SA_TOKEN}`
    && k.body.digest.sha256 === createHash("sha256").update(`${h}.${p}`).digest("base64") && Object.keys(k.body).join() === "digest",
    "KMS gets only the digest, from the controller's own token, for the App's key version");
  let threw = false;
  try { await G.appJwt({ appId: "12; rm", sign: signer(f), now }); } catch { threw = true; }
  ok(threw, "an App id that isn't a number is refused");
}

// ---- the installation token: this repository only, checks: write only
{
  const { f, calls } = fakeFetch();
  const t = await G.installationToken({ jwt: "J.W.T", fetch: f });
  ok(t === INST_TOKEN && calls[0].method === "GET" && calls[0].headers.Authorization === "Bearer J.W.T" && calls[1].method === "POST"
    && JSON.stringify(calls[1].body) === JSON.stringify({ repositories: ["sagebrush"], permissions: { checks: "write" } }),
    "the installation token is narrowed to this repository and checks: write");
}

// ---- the installation and the key version: app.json's (ci/pretest/app.json)
{
  const { f, calls } = fakeFetch();
  ok(await G.installationToken({ jwt: "J.W.T", fetch: f, installationId: "4242" }) === INST_TOKEN, "the installation app.json names is used");
  let why = "";
  const before = calls.length;
  try { await G.installationToken({ jwt: "J.W.T", fetch: f, installationId: "188830525" }); } catch (e) { why = e.message; }
  ok(/not app.json's/.test(why) && calls.length === before + 1 && /\/installation$/.test(calls.at(-1).url), "an installation that isn't app.json's is refused before a token is minted");
  const logs = [];
  const { f: f2, calls: c2 } = fakeFetch();
  ok(await G.postCheck({ v: 1, run: "7-x", pr: 7, master: M, head: H, tree: T, outcome: "red", wall_seconds: 1, vm_minutes: 1, jobs: { checks: "pass" }, seconds: {} }, { shadow: true, appId: "123456", installationId: "7", sign: signer(f2), fetch: f2, now, log: (s) => logs.push(s) }) === false
    && !c2.some((c) => /access_tokens|check-runs/.test(c.url)) && logs.length === 1, "postCheck with another installation's number: no token, no post, one line logged");
  ok(G.KMS_KEY === G.kmsKey(1) && G.kmsKey(3).endsWith("/cryptoKeys/github-app/cryptoKeyVersions/3"), "the key version is a parameter, 1 by default");
  for (const v of [0, -1, 1.5, "2", NaN, 10000]) {
    let threw = false;
    try { G.kmsKey(v); } catch { threw = true; }
    ok(threw, `a key version of ${JSON.stringify(v) ?? String(v)} is refused`);
  }
  const { f: f3, calls: c3 } = fakeFetch();
  await G.appJwt({ appId: "123456", sign: G.kmsSigner({ token: async () => SA_TOKEN, fetch: f3, key: G.kmsKey(2) }), now });
  ok(c3[0].url.endsWith("/cryptoKeyVersions/2:asymmetricSign"), "the signer signs with the version it is given");
}

// ---- wire(): the controller's own posters, with the real signer and posters and a fake fetch: the configured key version
// reaches KMS, and an installation that isn't the configured one mints no token and writes no check (Codex on #4381)
{
  const wired = async (extra) => {
    const { f, calls } = fakeFetch();
    const a = C.parseArgs(["--prs", "1", "--bare", "b", "--master-checkout", "m", "--out", "o", "--post", "--app-id", "123456", ...extra]);
    const w = await C.wire(a, { vmModule: { pretestVm: () => ({}), metadataToken: async () => SA_TOKEN }, fetch: f });
    const logs = [];
    const real = console.log;
    console.log = (s) => logs.push(String(s));
    try {
      const posted = await w.post({ v: 1, run: "7-x", pr: 7, master: M, head: H, tree: T, outcome: "red", wall_seconds: 1, vm_minutes: 1, jobs: { checks: "pass" }, seconds: {} });
      const checked = await w.check(null, { head_sha: H, status: "in_progress" });
      return { calls, logs, posted, checked };
    } finally { console.log = real; }
  };
  const v2 = await wired(["--kms-key-version", "2", "--installation-id", "4242"]);
  const signs = v2.calls.filter((c) => c.url.endsWith(":asymmetricSign"));
  ok(signs.length === 2 && signs.every((c) => c.url === `https://cloudkms.googleapis.com/v1/${G.kmsKey(2)}:asymmetricSign`) && v2.posted === true && v2.checked === 1,
    "wire(): with key version 2, both posters sign with version 2, and with the matching installation both write");
  const v1 = await wired([]);
  ok(v1.calls.filter((c) => c.url.endsWith(":asymmetricSign")).every((c) => c.url.endsWith("/cryptoKeyVersions/1:asymmetricSign")) && v1.posted === true, "wire(): no key version named: version 1");
  const mis = await wired(["--installation-id", "43"]);
  ok(mis.posted === false && mis.checked === null && !mis.calls.some((c) => /access_tokens|check-runs/.test(c.url)) && mis.logs.length === 2 && mis.logs.every((l) => /not posted/.test(l)),
    "wire(): installation 43 configured, 4242 returned: no token request and no check write from either poster, one line logged each");
}

// ---- the post
const line = { v: 1, run: "7-x", pr: 7, master: M, head: H, tree: T, outcome: "red", wall_seconds: 2280, vm_minutes: 131.5,
  jobs: { checks: "pass", "web-sync": "fail", "engine-wasm": "missing", modes: "pass" }, seconds: {} };
{
  const { f, calls } = fakeFetch();
  const logs = [];
  const r = await G.postCheck(line, { shadow: true, appId: "123456", sign: signer(f), fetch: f, now, log: (s) => logs.push(s) });
  const c = calls.at(-1);
  ok(r === true && c.url === "https://api.github.com/repos/sagemathinc/sagebrush/check-runs" && c.method === "POST" && c.headers.Authorization === `token ${INST_TOKEN}`,
    "one check run, posted with the installation token");
  ok(JSON.stringify(Object.keys(c.body).sort()) === JSON.stringify(["completed_at", "conclusion", "head_sha", "name", "output", "status"]) && c.body.name === "pretest"
    && c.body.conclusion === "neutral" && c.body.status === "completed" && c.body.head_sha === H && c.body.completed_at === new Date(NOW).toISOString(),
    "it's `pretest`, completed and neutral, on the head the controller measured, and nothing else");
  ok(calls.length === 4 && logs.length === 0, "KMS, the installation, the token and the post: four calls, nothing logged");
}
{
  for (const [what, over] of [["KMS refuses", { asymmetricSign: [403, {}] }], ["no installation", { "/installation$": [404, {}] }], ["no token", { access_tokens: [422, {}] }], ["the post is refused", { "check-runs$": [500, { message: "x" }] }]]) {
    const { f } = fakeFetch(over);
    const logs = [];
    const r = await G.postCheck(line, { shadow: true, appId: "123456", sign: signer(f), fetch: f, now, log: (s) => logs.push(s) });
    const text = logs.join("\n");
    ok(r === false && logs.length === 1 && /not posted/.test(text) && !text.includes(SA_TOKEN) && !text.includes(INST_TOKEN) && !text.includes("eyJ"),
      `${what}: not posted, one line logged with no token or JWT in it, and nothing thrown`);
  }
  {
    // (GitHub's stateless installation tokens are about 520 characters: forwarded unchanged: Codex round 2 on #3717)
    const LONG = "ghs_" + "A".repeat(516);
    const { f, calls } = fakeFetch({ access_tokens: [201, { token: LONG }] });
    const r = await G.postCheck(line, { shadow: true, appId: "123456", sign: signer(f), fetch: f, now });
    ok(r === true && calls.at(-1).headers.Authorization === `token ${LONG}`, "a 520-character installation token is used as it is");
  }
  // (Codex on #3717: a 201 whose body isn't JSON, and a token holding a newline, log one line with nothing of the
  //  response in it; JSON.parse's own message quotes the text it failed on)
  const LEAK = "ghs_LEAKED-fragment";
  for (const [what, over] of [
    ["a 201 that isn't JSON", { access_tokens: [201, async () => JSON.parse(`{"token": "${LEAK}`)] }],
    ["a token holding a newline", { access_tokens: [201, { token: `${LEAK}\nsecond line` }] }],
  ]) {
    const { f } = fakeFetch(over);
    const logs = [];
    const r = await G.postCheck(line, { shadow: true, appId: "123456", sign: signer(f), fetch: f, now, log: (s) => logs.push(s) });
    const text = logs.join("\n");
    ok(r === false && logs.length === 1 && !text.includes("\n") && !text.includes(LEAK) && !text.includes("LEAKED") && /not posted/.test(text),
      `${what}: not posted, one single-line log with no fragment of the response`);
  }
  {
    // (any other exception, the network's or a signer's, is logged by its class only: its message may hold data)
    const { f } = fakeFetch();
    const logs = [];
    const r = await G.postCheck(line, { shadow: true, appId: "123456", sign: async () => { throw new TypeError(`fetch failed: ${LEAK}`); }, fetch: f, now, log: (s) => logs.push(s) });
    ok(r === false && logs.length === 1 && !logs[0].includes(LEAK) && /\(TypeError\)/.test(logs[0]), "another exception: logged by its class only, never its message");
  }
  const { f, calls } = fakeFetch();
  ok((await G.postCheck({ ...line, head: "HEAD" }, { shadow: true, appId: "123456", sign: signer(f), fetch: f, now })) === false && calls.length === 0, "a line with no full head sha posts nothing");
}

// ---- F2: the conclusion, by outcome: gating posts success only for green and failure for every other outcome, never
// neutral; neutral only with shadow: true
{
  const want = { green: "success", red: "failure", infra: "failure", conflict: "failure", rights: "failure", error: "failure", capacity: "failure", "": "failure", undefined: "failure" };
  for (const [o, c] of Object.entries(want)) {
    for (const shadow of [false, true]) {
      const { f, calls } = fakeFetch();
      const r = await G.postCheck({ ...line, outcome: o === "undefined" ? undefined : o }, { shadow, appId: "123456", sign: signer(f), fetch: f, now, log: () => {} });
      const got = calls.at(-1).body?.conclusion;
      ok(r === true && got === (shadow ? "neutral" : c), `outcome ${JSON.stringify(o)}, ${shadow ? "shadow" : "gating"}: ${shadow ? "neutral" : c} (${got})`);
    }
  }
  for (const s of [undefined, "true", 1, null]) {
    let threw = false;
    try { await G.postCheck(line, { shadow: s, appId: "123456", sign: async () => Buffer.alloc(0), fetch: async () => { throw new Error("no call"); }, now }); } catch { threw = true; }
    ok(threw, `shadow ${JSON.stringify(s)}: refused, never taken for either mode`);
  }
  ok(G.conclusionOf("green", "true") === "success" && G.conclusionOf("red", 1) === "failure", "only shadow === true is neutral");
}

// ---- wire(): app.json's mode reaches the PR poster (the real poster through a fake fetch): neutral only with --shadow
for (const [extra, want] of [[[], "failure"], [["--shadow"], "neutral"]]) {
  const { f, calls } = fakeFetch();
  const a = C.parseArgs(["--prs", "1", "--bare", "b", "--master-checkout", "m", "--out", "o", "--post", "--app-id", "123456", ...extra]);
  const w = await C.wire(a, { vmModule: { pretestVm: () => ({}), metadataToken: async () => SA_TOKEN }, fetch: f });
  await w.post(line);
  const post = calls.find((c) => c.url.endsWith("/check-runs") && c.method === "POST");
  ok(post?.body?.conclusion === want, `wire(): ${extra.length ? "--shadow" : "no --shadow"}: a red measurement posts ${want} (${post?.body?.conclusion})`);
}

// ---- C4: the text is the controller's own words only
{
  const t = G.checkText(line, { shadow: true });
  ok(t.title === "measured: red vs master aaaaaaaa, 4 jobs, 38 min", `the title: outcome, master, jobs and minutes (${t.title})`);
  ok(/- fail: web-sync/.test(t.summary) && /- missing: engine-wasm/.test(t.summary) && /- jobs: 1 fail, 1 missing, 2 pass/.test(t.summary) && /neutral/.test(t.summary) && /VM-minutes: 131.5/.test(t.summary),
    "the summary: the failing and missing jobs by name, the passing ones counted, informational in shadow mode");
  const g = G.checkText(line);
  ok(g.title === t.title && !/neutral|informational/.test(g.summary) && /success only when every job passed/.test(g.summary), "gating (the default): the summary says what a success means, and nothing of neutral");
  const hostile = G.checkText({ ...line, outcome: "green <b>", master: "@everyone", tree: "x".repeat(40),
    jobs: { "@everyone": "fail", "a](https://evil.example)": "fail", "<img src=x>": "pass", ok: "pass\n<script>", fine: "fail" } });
  const all = hostile.title + "\n" + hostile.summary;
  ok(!/[@<>]|\]\(|https?:/.test(all) && /- fail: fine$/m.test(hostile.summary) && /outcome: error/.test(hostile.summary) && /master: \?/.test(hostile.summary),
    "names, statuses, SHAs and an outcome outside the controller's forms are dropped: no mention, link, HTML or image can reach GitHub");
  const many = G.checkText({ ...line, jobs: Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`job-${i}-${"x".repeat(60)}`, "fail"])) });
  ok(many.summary.length <= 4000 && many.title.length <= 200, "the text is capped");
  ok(G.checkText({ ...line, outcome: "conflict", jobs: {} }).title === "measured: conflicts with master aaaaaaaa", "a conflict says so");
}

// ---- the controller: --post needs the App's number; a measured head is posted once, after its line is written
{
  let threw = false;
  try { C.parseArgs(["--prs", "1", "--bare", "b", "--master-checkout", "m", "--out", "o", "--post"]); } catch { threw = true; }
  ok(threw && C.parseArgs(["--prs", "1", "--bare", "b", "--master-checkout", "m", "--out", "o", "--post", "--app-id", "123456"]).appId === "123456", "--post needs --app-id");
  const base = ["--prs", "1", "--bare", "b", "--master-checkout", "m", "--out", "o", "--post", "--app-id", "123456"];
  for (const bad of [["--app-id", "0"], ["--app-id", "0123"]]) {
    let t = false;
    try { C.parseArgs([...base.slice(0, -2), ...bad]); } catch { t = true; }
    ok(t, `--post ${bad.join(" ")} is refused`);
  }
  const p = C.parseArgs([...base, "--installation-id", "188830525", "--kms-key-version", "2"]);
  ok(p.installationId === "188830525" && p.kmsKeyVersion === "2", "--installation-id and --kms-key-version are taken");
  for (const bad of [["--installation-id", "1; x"], ["--installation-id", "0"], ["--installation-id", "042"], ["--kms-key-version", "0"], ["--kms-key-version", "10000"], ["--kms-key-version", "1a"]]) {
    let t = false;
    try { C.parseArgs([...base, ...bad]); } catch { t = true; }
    ok(t, `${bad.join(" ")} is refused`);
  }
  // (the VMs get the day's ledger, in the controller's state directory unless --ledger says otherwise)
  const opts = [];
  const fakeModule = { pretestVm: (o) => (opts.push(o), {}) };
  C.makeVm(fakeModule, C.parseArgs(["--prs", "1", "--bare", "b", "--master-checkout", "m", "--out", "o"]));
  C.makeVm(fakeModule, C.parseArgs(["--prs", "1", "--bare", "b", "--master-checkout", "m", "--out", "o", "--ledger", "/var/lib/x/l.jsonl"]));
  let rel = false;
  try { C.makeVm(fakeModule, C.parseArgs(["--prs", "1", "--bare", "b", "--master-checkout", "m", "--out", "o", "--ledger", "l.jsonl"])); } catch { rel = true; }
  ok(opts.length === 2 && opts[0].ledger === "/var/lib/pretest-ctl/ledger.jsonl" && opts[1].ledger === "/var/lib/x/l.jsonl" && rel,
    "the VMs get the day's ledger (the state directory's by default, --ledger otherwise, an absolute path)");
  const dir = mkdtempSync(join(tmpdir(), "pretest-post-"));
  try {
    const sh = (cwd, ...args) => {
      const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" } });
      if (r.status !== 0) throw new Error(r.stderr);
      return r.stdout.trim();
    };
    const origin = join(dir, "origin");
    mkdirSync(origin);
    sh(origin, "init", "-q", "-b", "master");
    writeFileSync(join(origin, "c.txt"), "base\n");
    sh(origin, "add", ".");
    sh(origin, "commit", "-q", "-m", "base");
    sh(origin, "checkout", "-q", "-b", "pr");
    writeFileSync(join(origin, "c.txt"), "theirs\n");
    sh(origin, "commit", "-q", "-am", "theirs");
    const head = sh(origin, "rev-parse", "HEAD");
    sh(origin, "checkout", "-q", "master");
    writeFileSync(join(origin, "c.txt"), "ours\n");
    sh(origin, "commit", "-q", "-am", "ours");
    sh(origin, "update-ref", "refs/pull/9/head", head);
    sh(origin, "checkout", "-q", "-b", "clean");
    writeFileSync(join(origin, "d.txt"), "new\n");
    sh(origin, "add", ".");
    sh(origin, "commit", "-q", "-m", "clean");
    const head11 = sh(origin, "rev-parse", "HEAD");
    sh(origin, "checkout", "-q", "master");
    sh(origin, "update-ref", "refs/pull/11/head", head11);
    const bare = join(dir, "bare.git");
    sh(dir, "init", "-q", "--bare", bare);
    const out = join(dir, "runs.jsonl");
    const posted = [];
    // (PR 9 conflicts: no VM, but a measured head; PR 10 has no ref: an error line, no head, nothing posted; PR 11
    //  merges cleanly, then master's plan fails (no master checkout): an error line that keeps the resolved head and
    //  master, and its check goes to that head: Codex on #3717)
    await C.main({ prs: [9, 10, 11], bare, masterCheckout: join(dir, "m"), out, shards: 1, repo: origin, long: false }, {}, () => {}, Date.now, undefined, () => true,
      async (l) => { posted.push({ pr: l.pr, head: l.head, master: l.master, outcome: l.outcome, written: existsSync(out) && readFileSync(out, "utf8").includes(`"pr":${l.pr}`) }); return false; });
    ok(posted.length === 2 && posted[0].pr === 9 && posted[0].head === head && !posted[0].written, "a measured head is posted once, before its line is written; a line with no head isn't posted");
    ok(posted[1].pr === 11 && posted[1].outcome === "error" && posted[1].head === head11 && /^[0-9a-f]{40}$/.test(posted[1].master) && !posted[1].written,
      "a failure after the fetch: the error line keeps the resolved head and master, and its check is posted on that head");
    const ls = readFileSync(out, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    ok(ls.length === 3 && ls.map((l) => l.posted).join() === "false,,false",
      "a post that fails: every PR still gets its line, and a posted head's line says posted: false (#4438)");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// (Codex on #3717: every job counts, and a failure is named even after 200 passes)
{
  const jobs = Object.fromEntries([...Array.from({ length: 200 }, (_, i) => [`job-${i}`, "pass"]), ["zz", "fail"]]);
  const t = G.checkText({ ...line, jobs });
  ok(/, 201 jobs/.test(t.title) && /- fail: zz$/m.test(t.summary) && /- jobs: 1 fail, 0 missing, 200 pass/.test(t.summary), "201 jobs, the one failure after 200 passes: counted and named");
  // (Codex's round-2 input: 70 failures with 64-character ids, one missing, one passing: every count shown, every
  //  listed name a whole id, the rest counted, within 4000 characters)
  const id = (i) => `linux-regress-${String(i).padStart(3, "0")}-` + "x".repeat(46);
  const many = { ...Object.fromEntries(Array.from({ length: 70 }, (_, i) => [id(i), "fail"])), "gone-job": "missing", "ok-job": "pass" };
  const u = G.checkText({ ...line, jobs: many });
  const fl = u.summary.split("\n").find((l) => l.startsWith("- fail: ")) ?? "";
  const m = / and (\d+) more$/.exec(fl);
  const listed = fl.replace(/^- fail: /, "").replace(/ and \d+ more$/, "").split(", ");
  ok(u.summary.length <= 4000 && /- jobs: 70 fail, 1 missing, 1 pass/.test(u.summary) && m && listed.every((n) => n in many) && listed.length + Number(m[1]) === 70,
    "70 long failures: all counts shown, only whole ids listed, the rest counted, within 4000 characters");
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
