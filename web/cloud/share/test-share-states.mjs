// ci: web-sync.1 order=19
// What may be shown of a share (web/cloud/share/shown.ts, migration 0030), in Miniflare with a real D1 and R2: the share page's
// manifest, its link preview and the files host each asked, for a version that waits, is shown or is refused, for a share
// taken down, and for a private link; with approval off, as it is until it's switched on, and on.
//   node web/cloud/share/test-share-states.mjs
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { migrations } from "./migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { Miniflare, convertV4MiniflareOptions } = createRequire(join(here, "../../site/package.json"))("miniflare");
let failures = 0, count = 0;
const ok = (c, what, got) => { count++; if (!c) { failures++; console.log("FAIL", what, got === undefined ? "" : JSON.stringify(got).slice(0, 400)); } };
const eq = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), what, { got, want });
const statements = (path) => readFileSync(path, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
const sha = (b) => createHash("sha256").update(b).digest("hex");

// ---- the migration: what is there stays shown; what doesn't say, waits
{
  const d = new DatabaseSync(":memory:"), all = migrations(), at = all.findIndex((m) => m.name.startsWith("0030_"));
  for (const m of all.slice(0, at)) d.exec(readFileSync(m.path, "utf8"));
  const add = (h) => d.prepare("INSERT INTO versions (hash, collection, owner, created, size, manifest_key, manifest_bytes) VALUES (?, 'c', 'a', 1, 1, 'k', 1)").run(h);
  add("old");
  d.exec(readFileSync(all[at].path, "utf8"));
  add("new");
  eq(d.prepare("SELECT hash, state, state_at FROM versions ORDER BY rowid").all().map((r) => ({ ...r })), [{ hash: "old", state: "shown", state_at: null }, { hash: "new", state: "waiting", state_at: null }], "a version from before is shown, one written without a state waits");
  let refused = false;
  try { d.exec("UPDATE versions SET state = 'seen'"); } catch { refused = true; }
  ok(refused, "no other state can be written");
}

const SITE = "https://sagebrush.test", FILES = "https://files.test", A = "11111111-1111-4111-8111-111111111111";
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "share", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
  bindings: { SESSION_KEY: "session-key", FILES_ORIGIN: FILES, SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token" } }] }));
try {
  const db = await mf.getD1Database("SHARE_DB");
  for (const { path } of migrations()) for (const s of statements(path)) await db.prepare(s).run();
  await db.prepare("CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)").run();
  await db.prepare("INSERT INTO test_plans (account_id, plan) VALUES (?1, ?2)").bind(A, JSON.stringify({ tier: "member", storage_bytes: 1e8, max_file_bytes: 1e7, private_links: false })).run();
  let cookie = "";
  const call = (path, o = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...o, headers: { origin: SITE, ...(cookie ? { cookie } : {}), ...(o.json ? { "content-type": "application/json" } : {}), ...o.headers }, ...(o.json ? { method: "POST", body: JSON.stringify(o.json) } : {}) });
  const r = await call("/auth/dev", { json: { token: "dev-token", account_id: A } });
  cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
  ok(cookie !== "", "signed in", r.status);

  let attempt = 0;
  /** A share, or a new version of `id`, of these texts: { id, version, title } */
  const publish = async (title, texts, id) => {
    const files = [];
    for (const [path, text] of Object.entries(texts)) {
      const h = sha(text);
      const p = await call(`/api/share/blob/${h}`, { method: "PUT", body: text, headers: { "content-length": String(text.length) } });
      if (p.status !== 200) throw new Error(`blob ${p.status}: ${await p.text()}`);
      files.push({ path, sha256: h, size: text.length });
    }
    const p = id ? await call(`/api/share/collections/${id}/versions`, { json: { title, files } }) : await call("/api/share/first-upload", { json: { title, files, attempt: String(++attempt).padStart(32, "0") } });
    const j = await p.json();
    if (p.status !== 201) throw new Error(`publish ${p.status}: ${JSON.stringify(j)}`);
    return { id: j.collection, version: j.version, title };
  };
  const set = (v, state) => db.prepare("UPDATE versions SET state = ?2 WHERE hash = ?1").bind(v, state).run();
  const stateOf = async (v) => (await db.prepare("SELECT state FROM versions WHERE hash = ?1").bind(v).first()).state;
  const approval = (on) => (on ? db.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('share_approval', 'on')") : db.prepare("DELETE FROM meta WHERE k = 'share_approval'")).run();
  /** What a reader without a session gets: the version shown (or the status), the version called the latest, and the preview's title */
  const reader = async (id, at) => {
    const m = await dispatch(mf, `${SITE}/api/share/c/${id}${at ? `?at=${at.slice(0, 16)}` : ""}`, {}), p = await (await dispatch(mf, `${SITE}/__preview/${id}${at ? `@${at.slice(0, 16)}` : ""}`, {})).json();
    const j = await m.json();
    return m.status === 200 ? [j.version, j.latest, p?.title ?? null] : [m.status, null, p?.title ?? null];
  };
  const file = async (id, text, method = "GET") => { const f = await dispatch(mf, `${FILES}/c/${id}/${sha(text)}`, { method }); await f.arrayBuffer(); return f.status; };

  // (what a deploy asks before it goes back to a release from before the states: public, yes or no and nothing more)
  const held = async () => { const r = await dispatch(mf, `${SITE}/api/share/held`, {}); return [r.status, await r.text(), r.headers.get("cache-control")]; };
  const HOLDS = [200, '{"held":true}', "no-store"], FREE = [200, '{"held":false}', "no-store"];
  eq(await held(), FREE, "off, and no share at all: nothing is held back");

  // ---- off: as before, whatever an older server left unsaid
  const a = await publish("One", { "a.py": "a1", "both.py": "both" });
  eq([await stateOf(a.version), await reader(a.id), await reader(a.id, a.version), await file(a.id, "a1")], ["shown", [a.version, a.version, "One"], [a.version, a.version, "One"], 200], "off: a new share is shown");
  await set(a.version, "waiting");
  eq([await reader(a.id), await file(a.id, "a1")], [[a.version, a.version, "One"], 200], "off: a version written without a state is shown");
  eq(await held(), FREE, "off, with a version that waits: it is shown, so nothing is held back");
  await set(a.version, "refused");
  eq([await reader(a.id), await reader(a.id, a.version), await file(a.id, "a1")], [[403, null, null], [403, null, null], 404], "off: a refused version stays refused");
  eq(await held(), HOLDS, "off, with a refused version: it is held back");
  await set(a.version, "shown");
  await db.prepare("UPDATE collections SET taken_at = 1 WHERE id = ?1").bind(a.id).run();
  eq(await held(), HOLDS, "off, with a share taken down: it is held back");
  await db.prepare("UPDATE collections SET taken_at = NULL WHERE id = ?1").bind(a.id).run();
  eq(await held(), FREE, "off, and both undone: nothing is");
  await db.prepare("ALTER TABLE meta RENAME TO meta_gone").run();
  eq(await held(), [503, '{"error":"not known now"}', "no-store"], "the database can't be read: not known, and never no");
  await db.prepare("ALTER TABLE meta_gone RENAME TO meta").run();
  // (the words that a deploy looks for in a release's site, as it is built: web/cloud/deploy/prod.mjs)
  const site = execFileSync("bun", ["build", join(here, "server.ts"), "--format", "esm", "--target", "browser", "--minify", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
  eq(["m.k = 'share_approval'", "/api/share/held"].map((x) => site.includes(x)), [true, true], "a deploy sees that the site knows the states and says whether it holds shares back");

  // ---- on: a new version waits, and the one before it goes on being shown
  await approval(true);
  eq(await held(), HOLDS, "on: a release from before would show what waits");
  const a2 = await publish("Two", { "b.py": "a2", "both.py": "both" }, a.id);
  eq(await stateOf(a2.version), "waiting", "on: a new version waits");
  eq([await reader(a.id), await reader(a.id, a.version), await reader(a.id, a2.version)], [[a.version, a.version, "One"], [a.version, a.version, "One"], [403, null, null]], "readers have the version before it, called the latest, and no word of the new one's title");
  eq([await file(a.id, "a1"), await file(a.id, "both"), await file(a.id, "a2"), await file(a.id, "a2", "HEAD")], [200, 200, 404, 404], "its own file isn't served; one that a shown version has too is");
  eq((await reader(a.id, "0".repeat(64)))[0], 404, "a version there never was");
  const mine = (await (await call("/api/share/mine")).json()).collections.find((c) => c.id === a.id);
  eq([mine?.latest, mine?.title], [a2.version, "Two"], "its author's list has the new one");
  const a3 = await publish("Three", { "c.py": "a3" }, a.id);
  await set(a2.version, "shown");
  eq([await reader(a.id), await file(a.id, "a2"), await file(a.id, "a3")], [[a2.version, a2.version, "Two"], 200, 404], "approved, though a newer one waits: the newest shown");
  await set(a3.version, "refused");
  eq((await reader(a.id))[0], a2.version, "the newest one refused: the one before it");
  await set(a3.version, "shown");
  eq(await reader(a.id), [a3.version, a3.version, "Three"], "the newest one approved");
  await set(a2.version, "refused");
  eq([await reader(a.id, a2.version), await file(a.id, "a2"), await file(a.id, "both")], [[403, null, null], 404, 200], "an older one refused later isn't shown by its own address");

  const b = await publish("Waits", { "w.py": "w1" });
  eq([await reader(b.id), await reader(b.id, b.version), await file(b.id, "w1")], [[403, null, null], [403, null, null], 404], "on: a new share is shown to nobody else, and doesn't answer that it is gone");
  await approval(false);
  eq((await reader(b.id))[0], b.version, "off again: what waited is shown");
  await approval(true);

  // ---- a private link
  await db.prepare("UPDATE collections SET kind = 'private' WHERE id = ?1").bind(b.id).run();
  eq([await reader(b.id).then((x) => x[0]), await file(b.id, "w1")], [b.version, 200], "a private link doesn't wait");

  // ---- taken down, and undone
  for (const [x, text, what] of [[a, "a3", "public"], [b, "w1", "private"]]) {
    await db.prepare("UPDATE collections SET taken_at = 1 WHERE id = ?1").bind(x.id).run();
    eq([await reader(x.id), await reader(x.id, x.version), await file(x.id, text)], [[403, null, null], [403, null, null], 404], `a ${what} share taken down`);
    await db.prepare("UPDATE collections SET taken_at = NULL WHERE id = ?1").bind(x.id).run();
    eq([typeof (await reader(x.id))[0], await file(x.id, text)], ["string", 200], `a ${what} share that was taken down, undone`);
  }
} finally {
  await mf.dispose();
}
console.log(failures ? `${failures} of ${count} failed` : `share-states: ${count} checks passed`);
process.exit(failures ? 1 : 0);
