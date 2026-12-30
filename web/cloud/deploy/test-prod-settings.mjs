// ci: web-sync.11 order=46
// The one deploy that may go past cf's refusal (prod-settings.mjs, and cloud-prod.yml's cf deploy step as written): only
// for the commit named, only when PROD's settings are ours, never a value said.  A made-up Cloudflare answers; no network.
//   node --test web/cloud/deploy/test-prod-settings.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { addressless, CF, MAY, SOURCES, WORKERS, compare, observed, ours, pastStrict, read, run } from "./prod-settings.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const S = "sagebrush-site", F = "sagebrush-files", P = "sagebrush-pay", M = "a".repeat(40), V = (c) => `${c.repeat(8)}-1111-2222-3333-${c.repeat(12)}`, PLANT = "planted-value-7f3e";
const sum = (s) => createHash("sha256").update(s).digest("hex");
const config = (name) => name === P ? { name, compatibilityDate: "2026-10-01", workersDev: false, previewUrls: false, exports: {}, env: { D: { type: "d1", name: "db", id: "db-id" }, O: { type: "durable-object", worker: name, exportName: "Till" } }, manifest: {} } : name === "sagebrush-files" ? { name, compatibilityDate: "2026-10-01", domains: ["files.example"], env: { B: { type: "r2", name: "bucket" }, K: { type: "secret" } }, manifest: {} } : {
  name, compatibilityDate: "2026-10-01", assets: {}, domains: ["site.example"], triggers: [{ type: "scheduled", schedule: "17 3 * * *" }], exports: {}, manifest: {},
  env: { ASSETS: { type: "assets" }, B: { type: "r2", name: "bucket" }, T: { type: "text", value: "plain" }, D: { type: "d1", name: "db", id: "db-id" }, L: { type: "rate-limit", namespace: "42", simple: { limit: 10, period: 60 } },
    O: { type: "durable-object", worker: name, exportName: "Doc" }, SECRET_ONE: { type: "secret" }, SECRET_TWO: { type: "secret" } } };
/** Cloudflare as it answers when PROD's settings are ours, for one Worker; edit changes the answers. */
function cloud(name, edit = () => {}) {
  const c = config(name), kinds = { assets: () => ({ type: "assets" }), r2: (b) => ({ type: "r2_bucket", bucket_name: b.name }), text: (b) => ({ type: "plain_text", text: b.value }), d1: (b) => ({ type: "d1", id: b.id }), secret: () => ({ type: "secret_text" }), worker: (b) => ({ type: "service", service: b.worker, environment: "production", ...(b.exportName ? { entrypoint: b.exportName } : {}) }),
    "rate-limit": (b) => ({ type: "ratelimit", namespace_id: b.namespace, simple: b.simple }), "durable-object": (b) => ({ type: "durable_object_namespace", class_name: b.exportName, namespace_id: "x" }) };
  const a = {
    service: { default_environment: { environment: "production", script: { last_deployed_from: "dash" } } }, bindings: Object.entries(c.env).map(([n, b]) => ({ name: n, ...kinds[b.type](b) })), routes: [],
    domains: (c.domains ?? []).map((hostname) => ({ hostname, zone_name: "example", enabled: true, previews_enabled: false })), subdomain: { enabled: false, previews_enabled: false }, meta: { script: { compatibility_date: c.compatibilityDate, compatibility_flags: [], observability: { enabled: false } } },
    schedules: { schedules: (c.triggers ?? []).map((t) => ({ cron: t.schedule })) }, deployments: { deployments: [{ versions: [{ version_id: V(name === "sagebrush-site" ? "a" : "b"), percentage: 100 }] }, { versions: [{ version_id: V("0"), percentage: 100 }] }] },
  };
  edit(a);
  return a;
}
function server(answers, seen = []) {
  return async (url, init) => {
    const u = new URL(url), name = Object.keys(answers).find((n) => url.includes(n)), a = answers[name], p = u.pathname;
    seen.push(`${init.method ?? "GET"} ${p}`);
    const what = p.endsWith("/bindings") ? "bindings" : p.endsWith("/routes") ? "routes" : p.endsWith("/domains/records") ? "domains" : p.endsWith("/subdomain") ? "subdomain" : p.endsWith("/schedules") ? "schedules" : p.endsWith("/deployments") ? "deployments" : p.endsWith("/environments/production") ? "meta" : "service";
    const r = a[what];
    if (r instanceof Error) throw r;
    if (typeof r === "number") return new Response(JSON.stringify({ success: false, errors: [{ message: PLANT }] }), { status: r });
    return new Response(JSON.stringify({ success: true, result: r }), { status: 200 });
  };
}
const FAKE = "x;" + CF.from + ";y", cf = { ...CF, before: sum(FAKE), after: sum(FAKE.replace(CF.from, CF.to)) };
/** Every file of a folder with its sum. */
const files = (d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort().map((f) => `${f.slice(d.length)} ${sum(readFileSync(f))}`);
/** One run of the check on made-up folders (a `before` is preceded by `look` on the same: the same words and end, nothing written): what it says, its error, and whether each Worker's cf goes past its refusal. */
async function go(phase, edits = {}, { env = {}, seen = [], file = FAKE, art = () => {}, answers, was = { [S]: V("c"), [F]: V("d") }, broken = false, look = phase === "before", pay = false, ...more } = {}) {
  const d = mkdtempSync(join(tmpdir(), "settings-")), said = [];
  // (`pay`: a commit that has the payments Worker)
  const those = WORKERS.filter((w) => pay || !w.inner); if (pay && phase === "after" && was) was = { [P]: V("e"), ...was };
  try {
    for (const w of those) {
      const c = config(w.name); art(c);
      mkdirSync(join(d, "rel", w.out, "output/v0/workers/default"), { recursive: true }); writeFileSync(join(d, "rel", w.out, "output/v0/workers/default/worker.config.json"), JSON.stringify(c));
      mkdirSync(dirname(join(d, w.dir, cf.file)), { recursive: true }); writeFileSync(join(d, w.dir, cf.file), file);
    }
    const note = join(d, "prod-settings-live.json");
    if (phase === "after" && was) writeFileSync(note, typeof was === "string" ? was : JSON.stringify(was));
    if (broken) writeFileSync(join(d, "rel/prod/output/v0/workers/default/worker.config.json"), `{"${PLANT}`);
    const all = answers ?? Object.fromEntries(those.map((w) => [w.name, cloud(w.name, edits[w.name])]));
    const one = async (phase, seen, said) => { let error = "";
    try { await run(phase, join(d, "rel"), { ...more, root: d, cf, say: (l) => said.push(l), wait: async () => {}, fetchImpl: server(all, seen), env: { RUNNER_TEMP: d, COMMIT: M, PAST_STRICT_ONCE: M, CLOUDFLARE_API_TOKEN: "made-up-token", CLOUDFLARE_ACCOUNT_ID: "c".repeat(32), ...env } }); } catch (e) { error = e.message; }
    return error; };
    if (look) {
      const was = files(d), words = [], end = await one("look", [], words);
      assert.deepEqual(files(d), was, "look writes nothing"); assert.ok(!words.join("\n").includes(PLANT) && !end.includes(PLANT)); said.look = [end, words];
    }
    const error = await one(phase, seen, said);
    if (look) assert.deepEqual(said.look, [error, said.filter((l) => !l.endsWith("cf goes past its refusal, in this run only"))], "look and before say the same");
    const past = those.map((w) => readFileSync(join(d, w.dir, cf.file), "utf8") !== file), text = said.join("\n") + "\n" + error;
    assert.ok(!text.includes(PLANT) && !text.includes("made-up-token"), `a value was said: ${text}`);
    return { said, error, past, text, note: existsSync(note) ? readFileSync(note, "utf8") : "" };
  } finally { rmSync(d, { recursive: true, force: true }); }
}
const site = (edit) => ({ [S]: edit }), bind = (n, x) => site((a) => Object.assign(a.bindings.find((b) => b.name === n), x));

test("equal, and last changed in the dashboard: goes past, says the version live before; only GETs", async () => {
  const seen = [], r = await go("before", {}, { seen });
  assert.equal(r.error, ""); assert.deepEqual(r.past, [true, true]);
  assert.match(r.text, new RegExp(`${S}: last change from dash\n${S}: live before this deploy, the way back: ${V("a")}\n`)); assert.match(r.text, /every secret ours declares is there: 2/);
  assert.deepEqual(JSON.parse(r.note), { [S]: V("a"), [F]: V("b") }); assert.equal(seen.length, 16); assert.ok(seen.every((l) => l.startsWith("GET ")));
});
test("a Worker not last changed in the dashboard keeps cf's refusal; one changed through the API stops it all", async () => {
  const r = await go("before", { [F]: (a) => { a.service.default_environment.script.last_deployed_from = "wrangler"; } });
  assert.equal(r.error, ""); assert.deepEqual(r.past, [true, false]);
  for (const n of [S, F]) { const x = await go("before", { [n]: (a) => { a.service.default_environment.script.last_deployed_from = "api"; } }); assert.match(x.error, /through the API/); assert.deepEqual(x.past, [false, false]); }
  const odd = await go("before", site((a) => { a.service.default_environment.script.last_deployed_from = `${PLANT} 12`; })); assert.match(odd.text, /last change from a source not known here/); assert.deepEqual(odd.past, [false, true]);
  for (const x of [undefined, null, "", 5]) { const r = await go("before", { [F]: (a) => { a.service.default_environment.script.last_deployed_from = x; } }); assert.match(r.error, /service can't be read/); assert.deepEqual(r.past, [false, false]); }
  assert.deepEqual([...SOURCES], ["dash", "api", "wrangler", "terraform"]);
});
test("only for the commit named: empty, missing, short, or another commit reads nothing", async () => {
  for (const env of [{ PAST_STRICT_ONCE: "" }, { PAST_STRICT_ONCE: undefined }, { PAST_STRICT_ONCE: "b".repeat(40) }, { PAST_STRICT_ONCE: "a".repeat(12), COMMIT: "a".repeat(12) }, { PAST_STRICT_ONCE: "", COMMIT: "" }]) {
    const seen = [], r = await go("before", {}, { env, seen }); assert.match(r.error, /cf's refusal stands/); assert.deepEqual([r.past, seen.length], [[false, false], 0]);
  }
});
const SITE_ONLY = ["STRIPE_SECRETS", "DAILY_HEARTBEAT"], PAY_ONLY = ["STRIPE_KEY", "STRIPE_REFUND_KEY"];
/** SITE_LICENCE_DOMAINS there, though our settings don't declare it */
const more = (name, x, n = 1) => ({ [name]: (a) => { for (let k = 0; k < n; k++) a.bindings.push({ name: "SITE_LICENCE_DOMAINS", ...x }); } });
test("a secret that may be there or not: equal with it on both Workers, on one, on none, and said which; never its value", async () => {
  const x = { type: "secret_text", text: PLANT };
  for (const on of [[S, F], [S], [F], []]) for (const phase of ["before", "after"]) {
    const r = await go(phase, Object.assign({}, ...on.map((n) => more(n, x)))); assert.equal(r.error, "");
    for (const n of [S, F]) assert.ok(r.said.includes(`${n}: SITE_LICENCE_DOMAINS, which may be there or not: ${on.includes(n) ? "there" : "not there"}`), r.text);
  }
  // (once our settings declare it, it must be there)
  const art = (c) => { c.env.SITE_LICENCE_DOMAINS = { type: "secret" }; };
  assert.equal((await go("before", { ...more(S, x), ...more(F, x) }, { art })).error, "");
  const r = await go("before", more(S, x), { art }); assert.match(r.text, /sagebrush-files: SITE_LICENCE_DOMAINS \(secret_text\): not there/); assert.deepEqual(r.past, [false, false]);
  assert.deepEqual([...MAY], [["SITE_LICENCE_DOMAINS", [S, F]], ...SITE_ONLY.map((n) => [n, [S]]), ...PAY_ONLY.map((n) => [n, [P]])], "the reviewed names");
});
for (const name of SITE_ONLY) test(`${name}, which the site alone may have: there or not is equal; on the files Worker, or as plain text, it stops; declared, it must be there`, async () => {
  const on = (w, type = "secret_text") => ({ [w]: (a) => a.bindings.push({ name, type, text: PLANT }) }), art = (c) => { if (c.name === S) c.env[name] = { type: "secret" }; };
  for (const phase of ["before", "after"]) {
    for (const [edits, word] of [[on(S), "there"], [{}, "not there"]]) { const r = await go(phase, edits); assert.equal(r.error, ""); assert.deepEqual(r.said.filter((l) => l.includes(name)), [`${S}: ${name}, which may be there or not: ${word}`]); }
    const f = await go(phase, on(F)); assert.match(f.text, /sagebrush-files: 1 of kind secret_text there that ours doesn't name/); assert.notEqual(f.error, "");
    const p = await go(phase, on(S, "plain_text")); assert.ok(p.said.includes(`${S}: ${name}: plain_text there, secret_text in ours`)); assert.notEqual(p.error, "");
    // (declared by our settings while it still stands in MAY)
    const d = await go(phase, on(S), { art }); assert.equal(d.error, ""); assert.ok(!d.text.includes(`${name}, which may`)); assert.match(d.text, /sagebrush-site: \d+ bindings.*every secret ours declares is there: 3/);
    const m = await go(phase, {}, { art }); assert.ok(m.said.includes(`${S}: ${name} (secret_text): not there`)); assert.notEqual(m.error, "");
  }
});
for (const name of PAY_ONLY) test(`${name}, which the payments Worker alone may have: there or not is equal; on the site or the files Worker it stops`, async () => {
  const on = (w, type = "secret_text") => ({ [w]: (a) => a.bindings.push({ name, type, text: PLANT }) });
  for (const phase of ["before", "after"]) {
    for (const pay of [true, false]) for (const w of [S, F]) {
      const r = await go(phase, on(w), { pay });
      assert.notEqual(r.error, ""); assert.ok(r.text.includes(`${w}: 1 of kind secret_text there that ours doesn't name`), r.text); assert.ok(!r.text.includes(PLANT));
    }
    for (const [edits, word] of [[on(P), "there"], [{}, "not there"]]) { const r = await go(phase, edits, { pay: true }); assert.equal(r.error, "", r.text); assert.deepEqual(r.said.filter((l) => l.includes(name)), [`${P}: ${name}, which may be there or not: ${word}`]); }
    const r = await go(phase, on(P, "plain_text"), { pay: true }); assert.ok(r.said.includes(`${P}: ${name}: plain_text there, secret_text in ours`)); assert.notEqual(r.error, "");
  }
});
test("a commit with the payments Worker: read and compared as the others, its live version noted; without it, it isn't asked for", async () => {
  const seen = [], r = await go("before", {}, { pay: true, seen });
  assert.equal(r.error, "", r.text); assert.deepEqual(r.past, [true, true, true]); assert.equal(seen.length, 24); assert.deepEqual(Object.keys(JSON.parse(r.note)), [P, S, F]);
  const none = []; await go("before", {}, { seen: none }); assert.ok(!none.some((l) => l.includes(P)));
  assert.match((await go("after", {}, { pay: true, was: { [P]: null, [S]: V("c"), [F]: V("d") } })).error, /aren't all known/);
  // (not there yet at Cloudflare: its first deploy isn't one that goes past anything)
  const first = await go("before", { [P]: (a) => { a.service = 404; } }, { pay: true }); assert.match(first.error, /sagebrush-pay: its service can't be read \(404\)/); assert.deepEqual(first.past, [false, false, false]);
});
test("the payments Worker has no address: a workers.dev name, a preview address, a domain or a route there, or in ours, stops", async () => {
  for (const [edit, word] of [[(a) => { a.subdomain.enabled = true; }, /workers.dev address: on/], [(a) => { a.subdomain.previews_enabled = true; }, /preview addresses: on/],
    [(a) => { a.domains = [{ hostname: PLANT, enabled: true, previews_enabled: false }]; }, /domains: differ/], [(a) => { a.routes = [{ pattern: PLANT }]; }, /routes: 1 there/]])
    for (const phase of ["before", "after"]) { const r = await go(phase, { [P]: edit }, { pay: true }); assert.match(r.text, word); assert.notEqual(r.error, ""); }
  const w = WORKERS.find((x) => x.name === P), c = config(P);
  addressless(c, w);
  for (const x of [{ workersDev: true }, { workersDev: undefined }, { previewUrls: true }, { previewUrls: undefined }, { domains: ["pay.example"] }, { routes: ["pay.example/*"] }, { assets: { a: 1 } }, { assets: {} }, { env: { ASSETS: { type: "assets" } } }, { name: S }]) {
    assert.throws(() => addressless({ ...c, ...x }, w), /sagebrush-pay: /, JSON.stringify(x));
    const seen = [], r = await go("before", {}, { pay: true, seen, art: (y) => { if (y.name === P) Object.assign(y, x); } }); assert.notEqual(r.error, ""); assert.equal(seen.length, 0, JSON.stringify(x));
  }
});
test("the site's binding to it: the same Worker and entrypoint, or it stops", async () => {
  const art = (c) => { if (c.name === S) c.env.PAY = { type: "worker", worker: P, exportName: "Pay" }; }, there = (x = {}) => site((a) => a.bindings.push({ name: "PAY", type: "service", service: P, environment: "production", entrypoint: "Pay", ...x }));
  assert.equal((await go("before", there(), { pay: true, art })).error, "");
  for (const x of [{ service: S }, { entrypoint: "Till" }, { entrypoint: undefined }, { environment: "other" }]) { const r = await go("before", there(x), { pay: true, art }); assert.match(r.text, /PAY \(service\): differs/); assert.notEqual(r.error, ""); }
  assert.match((await go("before", {}, { pay: true, art })).text, /PAY \(service\): not there/);
});
const DIFFERS = {
  "a secret saved as plain text": [bind("SECRET_ONE", { type: "plain_text", text: PLANT }), /SECRET_ONE: plain_text there, secret_text in ours/],
  "a secret missing": [site((a) => { a.bindings = a.bindings.filter((b) => b.name !== "SECRET_TWO"); }), /SECRET_TWO \(secret_text\): not there/],
  "a plain value changed": [bind("T", { text: PLANT }), /T \(plain_text\): differs/],
  "one more, its name not said": [site((a) => a.bindings.push({ name: PLANT, type: "secret_text" })), /1 of kind secret_text there that ours doesn't name/],
  "one more of an unknown kind": [site((a) => a.bindings.push({ name: "X", type: PLANT })), /1 of kind a kind not known here/],
  "one of ours of an unknown kind": [bind("T", { type: PLANT }), /T: a kind not known here there/],
  "a secret that may be there, as plain text": [more(S, { type: "plain_text", text: PLANT }), /sagebrush-site: SITE_LICENCE_DOMAINS: plain_text there, secret_text in ours/],
  "the same on the files Worker": [more(F, { type: "plain_text", text: PLANT }), /sagebrush-files: SITE_LICENCE_DOMAINS: plain_text there, secret_text in ours/],
  "a secret that may be there, twice": [more(S, { type: "secret_text" }, 2), /SITE_LICENCE_DOMAINS: there twice/],
  "one twice": [site((a) => a.bindings.push({ name: "T", type: "plain_text", text: "plain" })), /T: there twice/],
  "another bucket": [bind("B", { bucket_name: PLANT }), /B \(r2_bucket\): differs/], "a bucket's jurisdiction": [bind("B", { jurisdiction: "eu" }), /B \(r2_bucket\): differs/], "another database": [bind("D", { id: PLANT }), /D \(d1\): differs/],
  "a limit": [bind("L", { simple: { limit: 11, period: 60 } }), /L \(ratelimit\): differs/], "another Worker's object": [bind("O", { script_name: PLANT }), /O \(durable_object_namespace\): differs/],
  "a route": [site((a) => a.routes.push({ pattern: PLANT })), /routes: 1 there/], "another domain": [site((a) => { a.domains[0].hostname = PLANT; }), /domains: differ/], "a domain more": [site((a) => a.domains.push({ ...a.domains[0], hostname: PLANT })), /domains: differ/],
  "a domain's previews": [site((a) => { a.domains[0].previews_enabled = true; }), /serves previews/], "workers.dev on": [site((a) => { a.subdomain.enabled = true; }), /workers\.dev address: on/], "previews on": [site((a) => { a.subdomain.previews_enabled = true; }), /preview addresses: on/],
  "a schedule more": [site((a) => a.schedules.schedules.push({ cron: "* * * * *" })), /schedules: differ/], "no schedule": [site((a) => { a.schedules.schedules = []; }), /schedules: differ/], "another date": [site((a) => { a.meta.script.compatibility_date = "2026-10-02"; }), /compatibility date/],
  "a flag": [site((a) => { a.meta.script.compatibility_flags = [PLANT]; }), /compatibility flags/], "logs on": [site((a) => { a.meta.script.observability = { enabled: true }; }), /observability: differs/], "limits": [site((a) => { a.meta.script.limits = { cpu_ms: 5 }; }), /limits: set there/],
  "logpush": [site((a) => { a.meta.script.logpush = true; }), /logpush: set there/], "a domain off": [site((a) => { a.domains[0].enabled = false; }), /one is off/],
  "a tail consumer": [site((a) => { a.meta.script.tail_consumers = [{ service: PLANT }]; }), /tail consumers: set there/], "placement": [site((a) => { a.meta.script.placement_mode = "smart"; }), /placement: set there/],
  "two versions live": [site((a) => { a.deployments.deployments[0].versions = [{ version_id: V("a"), percentage: 50 }, { version_id: V("b"), percentage: 50 }]; }), /isn't one alone at 100 %/], "a version that is no id": [site((a) => { a.deployments.deployments[0].versions[0].version_id = PLANT; }), /isn't one alone/],
  "the files Worker": [{ [F]: (a) => { a.bindings[1].type = "plain_text"; } }, /sagebrush-files: K: plain_text there/],
};
for (const [name, [edits, says]] of Object.entries(DIFFERS)) test(`differs, ${name}: stops before the deploy, no cf goes past; after it: fails loudly`, async () => {
  const r = await go("before", edits); assert.match(r.text, says); assert.match(r.error, /nothing was deployed/); assert.deepEqual(r.past, [false, false]);
  const x = await go("after", edits); assert.match(x.text, says); assert.match(x.error, /AFTER the deploy/);
});
test("what can't be read stops it: each of the eight reads refused, broken, or of another shape", async () => {
  const shapes = { service: {}, bindings: [{ name: 5 }], routes: null, domains: Array(5).fill({ hostname: "x" }), subdomain: {}, meta: { script: null }, schedules: [], deployments: { deployments: [] } };
  for (const k of Object.keys(shapes)) for (const bad of [403, 500, new Error(PLANT), shapes[k]]) { const r = await go("before", site((a) => { a[k] = bad; })); assert.match(r.error, /can't be read/, k); assert.deepEqual(r.past, [false, false]); }
  // (a field left out, or of another type, is no good answer)
  for (const x of [undefined, null, "false", 0]) for (const edit of [(a) => { a.domains[0].enabled = x; }, (a) => { a.domains[0].previews_enabled = x; }, (a) => { a.subdomain.enabled = x; }, (a) => { a.subdomain.previews_enabled = x; }]) { const r = await go("before", site(edit)); assert.match(r.error, /can't be read/); assert.deepEqual(r.past, [false, false]); }
  for (const edit of [(s) => { delete s.compatibility_date; }, (s) => { s.compatibility_flags = PLANT; }, (s) => { s.compatibility_flags = [5]; }, (s) => { s.observability = PLANT; }]) assert.match((await go("before", site((a) => edit(a.meta.script)))).error, /settings can't be read/);
  // (what was never set may be left out)
  assert.equal((await go("before", site((a) => { delete a.meta.script.compatibility_flags; delete a.meta.script.observability; }))).error, "");
  const b = await go("before", {}, { broken: true }); assert.match(b.error, /sagebrush-site: the artifact's settings can't be read/); assert.deepEqual(b.past, [false, false]);
  for (const env of [{ RUNNER_TEMP: "" }, { CLOUDFLARE_API_TOKEN: "" }, { CLOUDFLARE_ACCOUNT_ID: "" }, { CLOUDFLARE_ACCOUNT_ID: "../x" }]) assert.match((await go("before", {}, { env })).error, /is missing/);
});
test("our own settings with something this check doesn't know, or not complete: stops", async () => {
  for (const art of [(c) => { c.placement = {}; }, (c) => { c.env.X = { type: "queue" }; }, (c) => { c.env.X = { type: "constructor" }; }, (c) => { c.triggers = [{ type: "queue" }]; }, (c) => { c.name = "x"; }, (c) => { c.domains = []; }, (c) => { delete c.env.B.name; }])
    { const r = await go("before", {}, { art }); assert.notEqual(r.error, ""); assert.deepEqual(r.past, [false, false]); }
});
test("cf's file: another one, or the place not there exactly once, isn't touched", async () => {
  const r = await go("before", {}, { file: FAKE + " " }); assert.match(r.error, /isn't the one that was read/); assert.deepEqual(r.past, [false, false]);
  const d = mkdtempSync(join(tmpdir(), "cf-")); mkdirSync(dirname(join(d, CF.file)), { recursive: true });
  for (const t of [CF.from + CF.from, "none"]) { writeFileSync(join(d, CF.file), t); assert.throws(() => pastStrict(d, { ...cf, before: sum(t) }), /exactly once/); assert.equal(readFileSync(join(d, CF.file), "utf8"), t); }
  rmSync(d, { recursive: true, force: true });
});
test("after: equal passes, changes no cf, warns when the mark is still the dashboard's; an old answer is asked again", async () => {
  const r = await go("after"); assert.equal(r.error, ""); assert.deepEqual(r.past, [false, false]); assert.match(r.text, /::warning::sagebrush-site: its last change still counts as dash/); assert.match(r.text, /live now: /);
  let n = 0; const all = Object.fromEntries(WORKERS.map((w) => [w.name, cloud(w.name)])), good = all[S].bindings; Object.defineProperty(all[S], "bindings", { get: () => (n++ < 2 ? [] : good) });
  assert.equal((await go("after", {}, { answers: all })).error, ""); assert.equal(n, 3);
  n = 0; assert.match((await go("before", {}, { answers: all, look: false })).error, /nothing was deployed/); assert.equal(n, 1, "before: asked once");
});
/** Answers whose site version changes: ids[k] at the k-th reading, the last one from then on. */
const versions = (name, ids) => { const all = Object.fromEntries(WORKERS.map((w) => [w.name, cloud(w.name)])); let n = 0; Object.defineProperty(all[name], "deployments", { get: () => { const id = ids[Math.min(n++, ids.length - 1)]; return { deployments: [{ versions: [{ version_id: id, percentage: 100 }] }] }; } }); return { all, n: () => n }; };
test("after: the old version never counts, whatever the settings say", async () => {
  for (const [name, old] of [[S, V("c")], [F, V("d")]]) {
    let v = versions(name, [old]); let r = await go("after", {}, { answers: v.all }); assert.match(r.error, /or it isn't live/); assert.match(r.text, new RegExp(`${name}: still the version from before the deploy`)); assert.equal(v.n(), 7, "a minute, no longer");
    v = versions(name, [old, old, V("e")]); r = await go("after", {}, { answers: v.all }); assert.equal(r.error, ""); assert.equal(v.n(), 3); assert.match(r.text, new RegExp(`${name}: live now: ${V("e")}`));
    v = versions(name, [old, V("e")]); v.all[name].bindings[0].type = "json"; assert.match((await go("after", {}, { answers: v.all })).error, /AFTER the deploy/);
  }
});
test("a version id is a string: a list with one id in it is none, before and after", async () => {
  const list = (a) => { a.deployments.deployments[0].versions[0].version_id = [V("a")]; };
  assert.match((await go("before", site(list))).error, /nothing was deployed/);
  const r = await go("after", site(list), { was: { [S]: V("a"), [F]: V("d") } }); assert.match(r.text, /isn't one alone/); assert.match(r.error, /or it isn't live/);
  assert.match((await go("after", {}, { was: { [S]: [V("a")], [F]: V("d") } })).error, /the versions live before the deploy aren't all known/);
});
test("after: without both versions from before it fails", async () => {
  for (const was of [null, "", `{"${PLANT}`, "null", {}, { [S]: V("c") }, { [S]: V("c"), [F]: PLANT }]) { const seen = [], r = await go("after", {}, { was, seen }); assert.match(r.error, /the versions live before the deploy/); assert.equal(seen.length, 0); }
});
test("after a deploy that failed: the one that went out is compared, the other is only said to be old or not", async () => {
  let r = await go("after", { [F]: (a) => { a.bindings = []; } }, { deployed: ["site"], was: { [S]: V("c"), [F]: V("b") } }); assert.equal(r.error, ""); assert.match(r.text, /sagebrush-files: its deploy didn't succeed; the version from before is live/); assert.match(r.text, /sagebrush-site: \d+ bindings/);
  r = await go("after", {}, { deployed: [], was: { [S]: V("c"), [F]: V("b") } }); assert.match(r.text, /::warning::sagebrush-site: its deploy didn't succeed, but another version than before is live/);
  r = await go("after", bind("T", { text: PLANT }), { deployed: ["site"] }); assert.match(r.error, /AFTER the deploy/);
  assert.match((await go("after", {}, { deployed: [PLANT] })).error, /^usage/);
});
test("the program itself: an error in fixed words, exit 1", () => {
  const f = join(ROOT, "web/cloud/deploy/prod-settings.mjs"), x = (args, env) => spawnSync(process.execPath, [f, ...args], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
  let r = x([]); assert.deepEqual([r.status, r.stderr], [1, ""]); assert.match(r.stdout, /^::error::usage/);
  r = x(["before", `/no/${PLANT}`], { COMMIT: M, PAST_STRICT_ONCE: M, RUNNER_TEMP: "/no" }); assert.deepEqual([r.status, r.stdout, r.stderr], [1, "::error::sagebrush-site: the artifact's settings can't be read\n", ""]);
  const d = mkdtempSync(join(tmpdir(), "settings-")), o = join(d, "prod/output/v0/workers/default"); mkdirSync(o, { recursive: true }); writeFileSync(join(o, "worker.config.json"), JSON.stringify({ ...config(S), triggers: PLANT }));
  r = x(["before", d], { COMMIT: M, PAST_STRICT_ONCE: M, RUNNER_TEMP: d }); rmSync(d, { recursive: true, force: true });
  assert.deepEqual([r.status, r.stdout, r.stderr], [1, "::error::prod-settings.mjs: an error it doesn't know\n", ""]);
});
test("observability as cf fills it in", () => { assert.deepEqual(observed(undefined), observed({ enabled: false })); assert.notDeepEqual(observed({ enabled: false, logs: { enabled: true } }), observed(undefined)); });

// ---- the workflow's step, as written, with stand-ins for node, npx and tail's log
const wf = readFileSync(join(ROOT, ".github/workflows/cloud-prod.yml"), "utf8"), lines = wf.split("\n");
const script = (name) => { const at = lines.findIndex((l) => l.startsWith(`      - name: ${name}`)), from = lines.indexOf("        run: |", at) + 1; assert.ok(at > 0 && from > at); return lines.slice(from, lines.findIndex((l, i) => i > from && /^ {6}- /.test(l))).map((l) => l.replace(/^ {10}/, "")).join("\n"); };
const step = script("deploy the PROD site and files Workers"), lookStep = script("PROD's settings read and compared");
function runStep({ once, commit = M, look = 0, before = 0, after = 0, deploy = 0, files = 0, change = false, text = step, pay = false, made = pay }) {
  const d = mkdtempSync(join(tmpdir(), "step-")), calls = join(d, "calls");
  try {
    for (const p of ["bin", "tmp/release/prod/output", "tmp/release/files-prod/output", "web/cloud/site", "web/cloud/files", ".workflow/web/cloud/deploy"]) mkdirSync(join(d, p), { recursive: true });
    if (pay) mkdirSync(join(d, "web/cloud/pay"), { recursive: true }); if (made) mkdirSync(join(d, "tmp/release/pay-prod/output"), { recursive: true });
    for (const w of ["site", "files", ...(pay ? ["pay"] : [])]) writeFileSync(join(d, `web/cloud/${w}/cloudflare.config.ts`), "export default {}");
    mkdirSync(join(d, "web/cloud/deploy"), { recursive: true }); copyFileSync(join(ROOT, "web/cloud/deploy/scan-log.mjs"), join(d, "web/cloud/deploy/scan-log.mjs"));
    copyFileSync(join(ROOT, "web/cloud/deploy/prod-settings.mjs"), join(d, ".workflow/web/cloud/deploy/prod-settings.mjs"));
    if (change) writeFileSync(join(d, ".workflow/web/cloud/deploy/prod-settings.mjs"), "// another\n");
    const bin = (n, t) => { writeFileSync(join(d, "bin", n), `#!/bin/bash\n${t}\n`); chmodSync(join(d, "bin", n), 0o755); };
    bin("node", `case "$1" in *prod-settings.mjs) shift; echo "settings $1 \${*:3}" | sed "s/ *$//" >> ${calls}; set -- x "$@"; [ "$2" = look ] && exit ${look}; [ "$2" = before ] && exit ${before}; exit ${after};; *) exec ${process.execPath} "$@";; esac`);
    bin("npx", `echo "deploy $(basename "$PWD")" >> ${calls}; echo "${PLANT}"; echo "  - ${PLANT}: x"; [ "$(basename "$PWD")" = files ] && exit ${files}; exit ${deploy}`);
    writeFileSync(join(d, "step.sh"), text);
    const r = spawnSync("bash", ["-e", join(d, "step.sh")], { cwd: d, encoding: "utf8", env: { PATH: `${join(d, "bin")}:/usr/bin:/bin`, RUNNER_TEMP: join(d, "tmp"), COMMIT: commit, PAST_STRICT_ONCE: once, PROD_MESSAGE: "x", SCAN_NAMES: "CLOUDFLARE_API_TOKEN", CLOUDFLARE_API_TOKEN: "made-up-token" } });
    return { rc: r.status, out: r.stdout + r.stderr, calls: existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [], step: existsSync(join(d, "tmp/step")) ? readFileSync(join(d, "tmp/step"), "utf8").trim() : "" };
  } finally { rmSync(d, { recursive: true, force: true }); }
}
const PLAIN = ["deploy site", "deploy files"];
test("the step: no commit named, or another: deploys as always, and the check never runs", () => {
  for (const once of ["", "b".repeat(40)]) { const r = runStep({ once }); assert.deepEqual([r.rc, r.calls], [0, PLAIN]); assert.ok(r.out.includes(PLANT)); }
  const r = runStep({ once: "", commit: "" }); assert.deepEqual(r.calls, PLAIN);
});
test("the step: the commit named: before, both deploys, after; cf's log stays unseen", () => {
  const r = runStep({ once: M }); assert.deepEqual([r.rc, r.calls], [0, ["settings before", ...PLAIN, "settings after site files"]], r.out); assert.ok(!r.out.includes(PLANT)); assert.match(r.out, /site: deployed\nfiles: deployed/); assert.equal(r.step, "cf-deploy-settings-after");
});
test("the step: a check that stops, or another file, deploys nothing; a deploy that fails, or a check after it, fails the job", () => {
  let r = runStep({ once: M, before: 1 }); assert.deepEqual([r.rc, r.calls, r.step], [1, ["settings before"], "settings-before"]);
  r = runStep({ once: M, change: true }); assert.notEqual(r.rc, 0); assert.deepEqual(r.calls, []);
  r = runStep({ once: M, deploy: 7 }); assert.deepEqual([r.rc, r.calls], [7, ["settings before", "deploy site", "settings after"]], r.out); assert.ok(!r.out.includes(PLANT)); assert.match(r.out, /a line without a field|a name not in our settings/);
  r = runStep({ once: M, files: 9 }); assert.deepEqual([r.rc, r.calls, r.step], [9, ["settings before", ...PLAIN, "settings after site"], "cf-deploy-files"]); assert.ok(!r.out.includes(PLANT));
  r = runStep({ once: M, files: 9, after: 1 }); assert.equal(r.rc, 9);
  r = runStep({ once: "", files: 9 }); assert.deepEqual([r.rc, r.calls], [9, PLAIN]);
  r = runStep({ once: M, after: 1 }); assert.equal(r.rc, 1); assert.equal(r.step, "cf-deploy-settings-after", "a step begun with cf-deploy: PROD may run the new version");
});
test("the step, with the payments Worker: it goes first; one whose output isn't in the artifact, or whose folder isn't in the commit, stops before anything is deployed", () => {
  let r = runStep({ once: "", pay: true }); assert.deepEqual([r.rc, r.calls], [0, ["deploy pay", ...PLAIN]], r.out);
  r = runStep({ once: M, pay: true }); assert.deepEqual([r.rc, r.calls], [0, ["settings before", "deploy pay", ...PLAIN, "settings after pay site files"]], r.out); assert.ok(!r.out.includes(PLANT));
  r = runStep({ once: "", pay: true, made: false }); assert.notEqual(r.rc, 0); assert.deepEqual([r.calls, r.step], [[], "cf-deploy-pay"]);
  r = runStep({ once: "", pay: true, deploy: 7 }); assert.deepEqual([r.rc, r.calls], [7, ["deploy pay"]]);
});
test("the workflow's two loops name the Workers as WORKERS does, in its order", () => {
  assert.ok(step.includes(`for w in ${WORKERS.map((w) => `${w.dir.slice("web/cloud/".length)}:${w.out}`).join(" ")}; do`)); for (const w of WORKERS) assert.equal(w.dir, `web/cloud/${w.short}`);
  assert.ok(wf.includes(`          for w in ${WORKERS.filter((w) => w.inner).map((w) => w.short).join(" ")}; do [ ! -d "web/cloud/$w" ] || (cd "web/cloud/$w" && npm ci --ignore-scripts); done\n`));
});
test("the look's step: reads only for the commit named, runs nothing else; a stop, or another file, fails the job and says that nothing was changed", () => {
  for (const once of ["", "b".repeat(40)]) { const r = runStep({ once, text: lookStep }); assert.deepEqual([r.rc, r.calls, r.step], [0, [], ""]); }
  let r = runStep({ once: M, text: lookStep }); assert.deepEqual([r.rc, r.calls, r.step], [0, ["settings look"], "settings-look (nothing was changed)"], r.out);
  r = runStep({ once: M, text: lookStep, look: 1 }); assert.deepEqual([r.rc, r.calls, r.step], [1, ["settings look"], "settings-look (nothing was changed)"]);
  r = runStep({ once: M, text: lookStep, change: true }); assert.notEqual(r.rc, 0); assert.deepEqual(r.calls, []);
  const f = spawnSync(process.execPath, [join(ROOT, "web/cloud/deploy/prod.mjs"), "failure", M, r.step, `the PROD deploy failed at ${r.step}`], { encoding: "utf8" }), p = JSON.parse(f.stdout); assert.deepEqual([p.deployed, p.step, p.reason], ["false", r.step, "the PROD deploy failed at settings-look (nothing was changed)"]);
});
test("the workflow: the commit that may go past stands in one place, empty or a whole commit", () => {
  const m = [...wf.matchAll(/^ +PAST_STRICT_ONCE: (.*)$/gm)]; assert.equal(m.length, 1); assert.match(m[0][1], /^"([0-9a-f]{40})?"$/);
  assert.equal(wf.split(`echo "${sum(readFileSync(join(ROOT, "web/cloud/deploy/prod-settings.mjs")))}  $CHECK" | sha256sum -c -`).length, 3, "both steps name this file's sum");
});
