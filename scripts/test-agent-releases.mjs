// ci: checks.6 order=37
// The durable sagebrush-agent releases (scripts/agent-releases.mjs, .github/workflows/agent-releases-publish.yml):
//   - every tarball is checked against its reviewed SHA-256 (web/agents/release-sha256.json) before any request; the
//     set must be exactly the reviewed, unretired releases;
//   - a release already in the bucket with its reviewed bytes is kept, one with other bytes refuses the whole run
//     before any write (never overwritten), a missing one is put and read back; only agent/sagebrush-agent-*.tgz keys;
//   - the workflow: a dispatch on master only, no default permissions, the bucket credential only in the publish job,
//     through the wasm-publish environment, which installs nothing and runs only the publisher; the build job no secret.
//   node scripts/test-agent-releases.mjs
import { createHash } from "node:crypto";
import { linkSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KEYS, TYPE, file, key, pack, publish, readChecked, s3FromEnv, wanted } from "./agent-releases.mjs";

let n = 0, fails = 0;
const ok = (c, what) => { n++; if (!c) { fails++; console.log(`FAIL ${what}`); } };
const rejects = async (p, re, what) => { try { await p; ok(false, `${what} (no error)`); } catch (e) { ok(re.test(String(e?.message)), `${what}: ${e?.message}`); } };
const sha = (b) => createHash("sha256").update(b).digest("hex");
const bytes = { "0.1.0": Buffer.from("one"), "0.2.0": Buffer.from("two"), "0.3.0": Buffer.from("three") };
const releases = new Map(Object.entries(bytes).map(([v, b]) => [v, sha(b)]));
const dirWith = (files) => { const d = mkdtempSync(join(tmpdir(), "agent-rel-")); for (const [f, b] of Object.entries(files)) writeFileSync(join(d, f), b); return d; };
const good = () => dirWith(Object.fromEntries(Object.entries(bytes).map(([v, b]) => [file(v), b])));
// (a bucket: key -> bytes; every call recorded)
// (race: an object another publisher puts there between this run's read and its put; a put only-if-absent then finds
//  it and answers 412, as R2 does for If-None-Match: *)
const bucket = (objects = {}, { putStatus = 200, corrupt = false, race = {} } = {}) => {
  const ops = [];
  return {
    ops, objects,
    async get(k) { ops.push("get:" + k); return k in objects ? { status: 200, body: objects[k] } : { status: 404, body: null }; },
    async put(k, b, type, { onlyIfAbsent = false } = {}) {
      ops.push(`put:${k}:${type}${onlyIfAbsent ? ":if-absent" : ""}`);
      if (k in race) { objects[k] = race[k]; delete race[k]; }
      if (onlyIfAbsent && k in objects) return { status: 412 };
      if (putStatus === 200) objects[k] = corrupt ? Buffer.from("x") : b;
      return { status: putStatus };
    },
  };
};
const quiet = () => {};

// the reviewed list, as published
{
  const w = wanted();
  ok(w.get("0.8.16") === "6a5bf14a119388d7806dcbc63891b6974ef786e1eded429cd65d6d176f727613" && w.get("0.8.18") === "4a4b055092df1c3cafb1907473872595dc7d1c324923b0494a19c9afeace3237", "the reviewed releases, from web/agents/release-sha256.json");
  ok(!w.has("0.7.1") && w.size >= 22, `the retired 0.7.1 left out (${w.size} kept)`);
  ok(key("0.8.18") === "agent/sagebrush-agent-0.8.18.tgz" && KEYS.test(key("0.8.18")) && !KEYS.test("engine/x") && !KEYS.test("agent/../engine/x.tgz") && !KEYS.test("agent/sagebrush-agent-0.8.tgz"), "only agent/sagebrush-agent-X.Y.Z.tgz keys");
  ok(TYPE === "application/octet-stream", "served as the agents host serves them");
}
// a fresh bucket: all put, each read back
{
  const d = good(), b = bucket();
  const r = await publish({ dir: d, s3: b, releases, log: quiet });
  ok(r.put.length === 3 && r.kept === 0 && Object.keys(bytes).every((v) => sha(b.objects[key(v)]) === releases.get(v)), "a fresh bucket: every release put with its reviewed bytes");
  ok(b.ops.filter((o) => o.startsWith("put:")).every((o) => o.endsWith(":application/octet-stream:if-absent")) && b.ops.filter((o) => o === "get:" + key("0.2.0")).length === 2, "…each put as application/octet-stream, only where still absent, and read back");
  // (run again: nothing written)
  const again = bucket({ ...b.objects });
  const r2 = await publish({ dir: d, s3: again, releases, log: quiet });
  ok(r2.put.length === 0 && r2.kept === 3 && !again.ops.some((o) => o.startsWith("put:")), "run again: all kept, nothing written");
  rmSync(d, { recursive: true, force: true });
}
// refusals: nothing written
for (const [what, setup, re] of [
  ["a tarball with other bytes", () => ({ d: dirWith({ [file("0.1.0")]: bytes["0.1.0"], [file("0.2.0")]: Buffer.from("TWO"), [file("0.3.0")]: bytes["0.3.0"] }), b: bucket() }), /sagebrush-agent-0\.2\.0\.tgz isn't the reviewed/],
  ["a tarball missing", () => ({ d: dirWith({ [file("0.1.0")]: bytes["0.1.0"], [file("0.2.0")]: bytes["0.2.0"] }), b: bucket() }), /0\.3\.0\.tgz missing/],
  ["an extra file", () => { const d = good(); writeFileSync(join(d, "sagebrush-agent-9.9.9.tgz"), "x"); return { d, b: bucket() }; }, /9\.9\.9\.tgz extra/],
  ["a link in place of a tarball", () => { const d = dirWith({ [file("0.1.0")]: bytes["0.1.0"], [file("0.2.0")]: bytes["0.2.0"] }); symlinkSync(join(d, file("0.1.0")), join(d, file("0.3.0"))); return { d, b: bucket() }; }, /isn't a regular file/],
  ["one in the bucket with other bytes (the others missing)", () => ({ d: good(), b: bucket({ [key("0.3.0")]: Buffer.from("not three") }) }), /0\.3\.0\.tgz is in the bucket with OTHER bytes: refusing to write anything|OTHER bytes/],
  ["a read that is neither 200 nor 404", () => { const b = bucket(); b.get = async (k) => { b.ops.push("get:" + k); return { status: 403, body: null }; }; return { d: good(), b }; }, /GET 403/],
]) {
  const { d, b } = setup();
  await rejects(publish({ dir: d, s3: b, releases, log: quiet }), re, what);
  ok(!b.ops.some((o) => o.startsWith("put:")), `${what}: nothing written (${b.ops.length} reads)`);
  if (/tarball|extra|link/.test(what)) ok(b.ops.length === 0, `${what}: checked before any request`);
  rmSync(d, { recursive: true, force: true });
}
// another publisher puts a release there between the read and the put: never replaced; its bytes decide
{
  const d = good();
  const same = bucket({}, { race: { [key("0.2.0")]: bytes["0.2.0"] } });
  const r = await publish({ dir: d, s3: same, releases, log: quiet });
  ok(r.put.length === 2 && !r.put.includes("0.2.0") && r.kept === 1 && sha(same.objects[key("0.2.0")]) === releases.get("0.2.0"), `raced with the reviewed bytes: kept (412), counted as kept, the run succeeds (${JSON.stringify(r)})`);
  const other = bucket({}, { race: { [key("0.2.0")]: Buffer.from("someone else's") } });
  await rejects(publish({ dir: d, s3: other, releases, log: quiet }), /0\.2\.0\.tgz didn't read back as its reviewed bytes/, "raced with other bytes: the run fails");
  ok(other.objects[key("0.2.0")].toString() === "someone else's", "…and those bytes were never replaced (the put only-if-absent got 412)");
  rmSync(d, { recursive: true, force: true });
}
// a put that fails, or reads back other bytes
{
  const d = good();
  await rejects(publish({ dir: d, s3: bucket({}, { putStatus: 500 }), releases, log: quiet }), /PUT agent\/sagebrush-agent-0\.1\.0\.tgz: 500/, "a failed put stops the run");
  await rejects(publish({ dir: d, s3: bucket({}, { corrupt: true }), releases, log: quiet }), /didn't read back as its reviewed bytes/, "a put that reads back other bytes stops the run");
  rmSync(d, { recursive: true, force: true });
}
// pack's output directory: absent or empty, never a link, refused before anything is fetched (npm pack writes through an
// entry already there: a hard link left in it would have another file overwritten)
{
  const top = mkdtempSync(join(tmpdir(), "agent-pack-"));
  try {
    const keep = join(top, "independent"), out = join(top, "out");
    writeFileSync(keep, "independent file: retain these bytes");
    mkdirSync(out);
    linkSync(keep, join(out, file("0.1.0")));
    let err = null;
    try { pack(out, releases); } catch (e) { err = e.message; }
    ok(/must be absent or an empty directory/.test(err ?? "") && readFileSync(keep, "utf8") === "independent file: retain these bytes", `a hard link left in the output directory: refused, the other file untouched (${err})`);
    const target = join(top, "target"), linked = join(top, "linked");
    mkdirSync(target); symlinkSync(target, linked);
    err = null;
    try { pack(linked, releases); } catch (e) { err = e.message; }
    ok(/not a link/.test(err ?? ""), `an output directory that is a symbolic link: refused (${err})`);
    writeFileSync(join(top, "afile"), "x");
    err = null;
    try { pack(join(top, "afile"), releases); } catch (e) { err = e.message; }
    ok(/must be absent or an empty directory/.test(err ?? ""), "an output path that is a file: refused");
    // (the narrow check's inputs: a symbolic link to an empty directory given with a trailing / or ., and a symbolic link
    //  component followed by .., where the directory checked was empty but the one written held a hard link to another
    //  file; each refused before anything is fetched, the target untouched)
    const empty = join(top, "empty"), via = join(top, "via");
    mkdirSync(empty); symlinkSync(empty, via);
    for (const given of [via + "/", via + "/."]) {
      err = null;
      try { pack(given, releases); } catch (e) { err = e.message; }
      ok(/absolute, normalized path/.test(err ?? "") && readdirSync(empty).length === 0, `a link given as ${JSON.stringify(given.slice(top.length))}: refused, its target untouched (${err})`);
    }
    const victimDir = join(top, "victim"), deep = join(top, "a", "b"), hop = join(top, "hop");
    mkdirSync(victimDir); mkdirSync(deep, { recursive: true }); mkdirSync(join(deep, "out"));
    const other = join(top, "other-file");
    writeFileSync(other, "unrelated bytes");
    mkdirSync(join(top, "a", "out")); linkSync(other, join(top, "a", "out", file("0.1.0")));
    symlinkSync(deep, hop);
    err = null;
    try { pack(join(top, "hop") + "/../out", releases); } catch (e) { err = e.message; }
    ok(/absolute, normalized path/.test(err ?? "") && readFileSync(other, "utf8") === "unrelated bytes", `a link component then ..: refused, the unrelated file keeps its bytes (${err})`);
    // (a dangling link, and a relative path: refused plainly, before anything is fetched)
    symlinkSync(join(top, "nowhere"), join(top, "dangling"));
    err = null;
    try { pack(join(top, "dangling"), releases); } catch (e) { err = e.message; }
    ok(/must be absent or an empty directory \(not a link\)/.test(err ?? ""), `a dangling link: refused (${err})`);
    err = null;
    try { pack("relative/out", releases); } catch (e) { err = e.message; }
    ok(/absolute, normalized path/.test(err ?? ""), "a relative path: refused");
  } finally { rmSync(top, { recursive: true, force: true }); }
}
// the client: only agent keys, credentials from the environment
{
  const env = { R2_ACCOUNT_ID: "0".repeat(32), AWS_ACCESS_KEY_ID: "a", AWS_SECRET_ACCESS_KEY: "b" };
  let calls = 0;
  const s3 = s3FromEnv(env, async () => { calls++; return new Response(null, { status: 404 }); });
  await rejects(s3.get("engine/abc/manifest.json"), /refused object key/, "the client refuses an engine key");
  await rejects(s3.get("agent/../engine/x.tgz"), /refused object key/, "…and a dotted one");
  ok((await s3.get(key("0.8.18"))).status === 404 && calls === 1, "…and reads an agent release");
  let seen;
  const s3put = s3FromEnv(env, async (_u, init) => { seen = init; return new Response(null, { status: 412 }); });
  const pr = await s3put.put(key("0.8.18"), Buffer.from("x"), TYPE, { onlyIfAbsent: true });
  ok(pr.status === 412 && seen.method === "PUT" && seen.headers["if-none-match"] === "*" && /SignedHeaders=[^,]*if-none-match/.test(seen.headers.authorization), "a put only-if-absent sends If-None-Match: *, signed");
  await s3put.put(key("0.8.18"), Buffer.from("x"), TYPE);
  ok(!("if-none-match" in seen.headers), "…and a plain put none");
  for (const k of Object.keys(env)) { const e = { ...env }; delete e[k]; try { s3FromEnv(e); ok(false, `${k} missing`); } catch (err) { ok(/isn't set/.test(err.message), `${k} missing: refused`); } }
}
// the workflow
{
  const wf = readFileSync(new URL("../.github/workflows/agent-releases-publish.yml", import.meta.url), "utf8");
  // (the workflow's own lines before its jobs, its comments left out)
  const head = wf.slice(0, wf.indexOf("\njobs:\n")).split("\n").filter((l) => !l.startsWith("#")).join("\n");
  const jobOf = (name, next) => wf.slice(wf.indexOf(`\n  ${name}:\n`), next ? wf.indexOf(`\n  ${next}:\n`) : wf.length);
  const build = jobOf("build", "publish"), publishJob = jobOf("publish");
  ok(/\non:\n  workflow_dispatch:\n\n/.test(wf), "the only trigger is a dispatch");
  for (const t of ["pull_request", "pull_request_target", "merge_group", "push:", "schedule", "workflow_call", "workflow_run", "repository_dispatch"]) ok(!head.includes(t), `no ${t} trigger`);
  ok(/\npermissions: \{\}\n/.test(head) && head.includes("group: agent-releases-publish") && head.includes("cancel-in-progress: false"), "no default permissions; one run at a time, never cancelled");
  ok(build.includes("if: github.repository == 'sagemathinc/sagebrush' && github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/master'"), "build: this repository's master only");
  ok(publishJob.includes("needs: build") && !/\n    if:/.test(publishJob), "publish runs only after build (through its gate)");
  ok(!build.includes("secrets.") && !build.includes("environment:"), "build holds no secret and no environment");
  ok((wf.match(/environment:/g) ?? []).length === 1 && publishJob.includes("    environment: wasm-publish\n"), "only publish, through the wasm-publish environment");
  const secrets = [...wf.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]).sort();
  ok(JSON.stringify(secrets) === JSON.stringify(["R2_ACCESS_KEY_ID", "R2_ACCOUNT_ID", "R2_SECRET_ACCESS_KEY"]), `exactly the bucket credential's three secrets: ${secrets}`);
  const runs = [...publishJob.matchAll(/\n        run: (.*)/g)].map((m) => m[1]);
  ok(JSON.stringify(runs) === JSON.stringify(['node scripts/agent-releases.mjs publish "$RUNNER_TEMP/releases"']) && !/npm (ci|install)|pnpm|bun /.test(publishJob), `publish installs nothing and runs only the publisher: ${runs}`);
  ok([...build.matchAll(/\n        run: (.*)/g)].map((m) => m[1]).join() === 'node scripts/agent-releases.mjs pack "$RUNNER_TEMP/releases"', "build runs only the packer");
  // (the artifact handed over where the publisher reads it, and the credential under the names the publisher reads)
  ok(/name: agent-releases\n          path: \$\{\{ runner\.temp \}\}\/releases\n/.test(build) && /name: agent-releases\n          path: \$\{\{ runner\.temp \}\}\/releases\n/.test(publishJob) && runs[0].endsWith('"$RUNNER_TEMP/releases"'), "the artifact uploaded from, downloaded to, and published from the same directory");
  ok(publishJob.includes("          R2_ACCOUNT_ID: ${{ secrets.R2_ACCOUNT_ID }}\n          AWS_ACCESS_KEY_ID: ${{ secrets.R2_ACCESS_KEY_ID }}\n          AWS_SECRET_ACCESS_KEY: ${{ secrets.R2_SECRET_ACCESS_KEY }}\n"), "the credential under the names scripts/agent-releases.mjs reads");
  const src = readFileSync(new URL("./agent-releases.mjs", import.meta.url), "utf8");
  ok(!/renameSync/.test(src) && src.includes('"--pack-destination", dest]') && src.includes("readChecked(dest, releases)"), "pack writes straight into its one resolved output directory (no rename across filesystems), and checks that same directory");
  ok((wf.match(/persist-credentials: false/g) ?? []).length === 2 && (wf.match(/node-version-file: \.node-version\n/g) ?? []).length === 2 && !wf.includes("node-version:") && /^\d+\.\d+\.\d+\n$/.test(readFileSync(new URL("../.node-version", import.meta.url), "utf8")), "checkouts keep no token; CI's pinned Node (the repository's .node-version)");
  ok([...wf.matchAll(/uses: ([^\s]+)/g)].every((m) => /@[0-9a-f]{40}$/.test(m[1])), "every action pinned by commit");
}
console.log(fails ? `${fails} of ${n} failed` : `test-agent-releases: ${n} passed`);
process.exit(fails ? 1 : 0);
