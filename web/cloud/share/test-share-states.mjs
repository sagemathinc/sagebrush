// ci: web-sync.1 order=19
// What may be shown of a share (web/cloud/share/shown.ts, migration 0030), in Miniflare with a real D1 and R2: the share page's
// manifest, its link preview and the files host each asked, for a version that waits, is shown or is refused, for a share
// taken down, and for a private link; with approval off, as it is until it's switched on, and on; and for a private link whose
// owner's plan has ended, up to 30 days after and from then on.
//   node web/cloud/share/test-share-states.mjs
import { createHash, createHmac } from "node:crypto";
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
  bindings: { SESSION_KEY: "session-key", FILES_ORIGIN: FILES, SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_URL_KEY: "url-key", SYNC_SITE_ORIGIN: SITE } }] }));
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
  const HOLDS = [200, '{"held":true,"links_close":true}', "no-store"], FREE = [200, '{"held":false,"links_close":true}', "no-store"];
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
  const [site, files] = [join(here, "server.ts"), join(here, "../files/src/shared.ts")].map((entry) => execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser", "--minify", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 }));
  eq(["m.k = 'share_approval'", "/api/share/held"].map((x) => site.includes(x)), [true, true], "a deploy sees that the site knows the states and says whether it holds shares back");
  const CLOSES = "FROM collections own WHERE own.id = c.id AND ";
  eq([site.includes(CLOSES), files.includes(CLOSES), site.includes("links_close")], [true, true, true], "…and that the site and the files host know when a private link closes, and the site says so");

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

  // ---- a private link (its account paid)
  const DAY = 86400, t0 = Math.floor(Date.now() / 1000);
  const until = async (end, from = end - 100 * DAY) => { await db.prepare("DELETE FROM grants").run(); await db.prepare("INSERT INTO grants (id, account_id, private_links, valid_from, valid_until, source, created_at, created_by) VALUES (?1, ?2, 1, ?3, ?4, 'admin', 1, 'test')").bind("p".repeat(26), A, from, end).run(); };
  await until(t0 + DAY);
  await db.prepare("UPDATE collections SET kind = 'private' WHERE id = ?1").bind(b.id).run();
  eq([await reader(b.id).then((x) => x[0]), await file(b.id, "w1")], [b.version, 200], "a private link doesn't wait");

  // ---- taken down, and undone
  for (const [x, text, what] of [[a, "a3", "public"], [b, "w1", "private"]]) {
    await db.prepare("UPDATE collections SET taken_at = 1 WHERE id = ?1").bind(x.id).run();
    eq([await reader(x.id), await reader(x.id, x.version), await file(x.id, text)], [[403, null, null], [403, null, null], 404], `a ${what} share taken down`);
    await db.prepare("UPDATE collections SET taken_at = NULL WHERE id = ?1").bind(x.id).run();
    eq([typeof (await reader(x.id))[0], await file(x.id, text)], ["string", 200], `a ${what} share that was taken down, undone`);
  }

  // ---- a private link once its owner's plan has ended: 30 days more for everybody, then closed, and never public
  const said = async (id, at) => { const r = await dispatch(mf, `${SITE}/api/share/c/${id}${at ? `?at=${at.slice(0, 16)}` : ""}`, {}); return [r.status, (await r.json()).error ?? null]; };
  const pub = [await reader(a.id), await file(a.id, "a3")], kindOf = async (id) => (await db.prepare("SELECT kind FROM collections WHERE id = ?1").bind(id).first()).kind;
  // (an hour from the 30 days' end on either side, so that how long this test takes doesn't matter)
  // (what the owner's own windows go by: the day it closes, where a plan has ended, and of each private link whether it opens for others)
  const ends = async () => { const m = await (await call("/api/share/me")).json(), l = (await (await call("/api/share/mine")).json()).collections; return [m.private_link, m.private_links_end ?? null, l.find((c) => c.id === b.id)?.opens, "opens" in l.find((c) => c.id === a.id)]; };
  eq(await ends(), ["yes", null, true, false], "with a plan: no day is named, and the private link opens");
  await until(t0 - 30 * DAY + 3600);
  eq([await said(b.id), await said(b.id, b.version), await file(b.id, "w1")], [[200, null], [200, null], 200], "an hour before the 30 days are over: it opens");
  eq(await ends(), ["no", { at: t0 + 3600 }, true, false], "…and its owner is told when it closes for others");
  await until(t0 - 30 * DAY - 3600);
  eq([await said(b.id), await said(b.id, b.version), await file(b.id, "w1"), await file(b.id, "w1", "HEAD"), (await reader(b.id))[2]], [[403, "link_closed"], [403, "link_closed"], 404, 404, null], "an hour after: neither the link nor a version of it, nor a file, and it isn't said to be gone");
  eq([await kindOf(b.id), await reader(a.id), await file(a.id, "a3")], ["private", ...pub], "it is still a private link, and the account's public share is as it was");
  eq(await ends(), ["no", { at: t0 - 3600 }, false, false], "its owner is told that it has closed");
  eq((await (await call("/api/share/mine")).json()).collections.some((c) => c.id === b.id), true, "its owner's list still has it");
  await db.prepare("DELETE FROM grants").run();
  eq([await said(b.id), await file(b.id, "w1")], [[403, "link_closed"], 404], "an account with no plan at all: closed");
  eq(await ends(), ["no", null, false, false], "…and no day is made up for it, but its owner is told that it's closed");
  await db.prepare("UPDATE collections SET taken_at = 1 WHERE id = ?1").bind(b.id).run();
  eq(await said(b.id), [403, "this collection isn't available"], "closed and taken down too: nobody is sent to whoever sent it");
  eq(await ends(), ["no", null, undefined, false], "…and its owner isn't told that it opens for them");
  await db.prepare("UPDATE collections SET taken_at = NULL WHERE id = ?1").bind(b.id).run();
  await until(t0 + DAY, t0 - 60);
  eq([await said(b.id), await said(b.id, b.version), await file(b.id, "w1")], [[200, null], [200, null], 200], "paid again: it opens at the same address");
  await db.prepare("UPDATE collections SET taken_at = 1 WHERE id = ?1").bind(b.id).run();
  eq([await said(b.id), await ends()], [[403, "this collection isn't available"], ["yes", null, undefined, false]], "taken down with a plan: it doesn't open, and its owner isn't told that it does");
  await db.prepare("UPDATE collections SET taken_at = NULL WHERE id = ?1").bind(b.id).run();
  eq(await ends(), ["yes", null, true, false], "…and put back, it opens again");

  // ---- the owner's own way (own-file.ts): the site gives a signed address at the files host, for a file others may not have
  const PAGE = { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
  const cookieA = cookie, B = "22222222-2222-4222-8222-222222222222", rb = await dispatch(mf, SITE + "/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: B }) }), cookieB = (rb.headers.get("set-cookie") ?? "").split(";")[0];
  const asOwner = (path, ck = cookieA, h = PAGE) => dispatch(mf, SITE + path, { redirect: "manual", headers: { ...(ck ? { cookie: ck } : {}), ...h } });
  const step = async (x, text, ck, h) => { const r = await asOwner(`/api/share/mine/${x.id}/${x.version}/${sha(text)}`, ck, h); await r.arrayBuffer(); return r; };
  const open = async (address, o = {}) => { const r = await dispatch(mf, address, { redirect: "manual", ...o }); return { status: r.status, text: await r.text(), h: r.headers }; };
  const list = async (x, ck, h) => { const r = await asOwner(`/api/share/mine/${x.id}?at=${x.version.slice(0, 16)}`, ck, h); return [r.status, await r.json()]; };
  await until(t0 - 40 * DAY); await approval(true);
  const w = await publish("Waiting", { "w2.py": "w2" }), ref = await publish("Refused", { "r.py": "r1" }); await set(ref.version, "refused");
  for (const [x, text, kind, what] of [[b, "w1", "private", "a closed private link"], [w, "w2", "public", "a public version that waits"], [ref, "r1", "public", "one that was refused"]]) {
    const others = [(await said(x.id, x.version))[0], await file(x.id, text)], [ls, l] = await list(x), s1 = await step(x, text), to = s1.headers.get("location") ?? "", f = await open(to);
    eq([others, ls, l.kind, l.own, l.version, s1.status, s1.headers.get("cache-control"), f.status, f.text], [[403, 404], 200, kind, true, x.version, 303, "no-store", 200, text], `${what}: others don't get it, its owner does`);
    ok(new URL(to).origin === FILES && !to.includes(A) && f.h.get("content-type") === "application/octet-stream" && f.h.get("content-disposition") === "attachment" && f.h.get("x-content-type-options") === "nosniff" && /sandbox/.test(f.h.get("content-security-policy")) && /no-store/.test(f.h.get("cache-control")) && f.h.get("access-control-allow-origin") === SITE, `${what}: from the files host, never as a page, kept nowhere, read by the site's scripts only, the account not in the address`, [to, [...f.h]]);
  }
  eq([(await step(b, "w1", cookieB)).status, (await list(b, cookieB))[0], (await step(b, "w1", null)).status, (await list(b, null))[0]], [404, 404, 401, 401], "another account, and nobody signed in: no address and no list");
  const NAV = { ...PAGE, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
  eq([(await step(b, "w1", cookieA, NAV)).status, (await list(b, cookieA, NAV))[0]], [303, 403], "a download link on the site's own page gets the file, but the list is never a page");
  for (const [what, h] of [["typed", { ...NAV, "sec-fetch-site": "none" }], ["another site", { ...PAGE, "sec-fetch-site": "cross-site" }], ["the files host", { ...PAGE, "sec-fetch-site": "same-site" }], ["no word of it", {}]])
    eq([(await step(b, "w1", cookieA, h)).status, (await list(b, cookieA, h))[0]], [403, 403], `not from the site's own page (${what}): refused`);
  eq([(await step({ ...b, version: w.version }, "w1")).status, (await step(b, "w2")).status, (await step({ ...b, version: "0".repeat(64) }, "w1")).status], [404, 404, 404], "a version of another share, a file the version hasn't, a version there isn't: no address");
  // (an address is for what was signed, and until its end)
  const good = (await step(b, "w1")).headers.get("location"), change = (f) => { const u = new URL(good); f(u); return u.href; }, wrong = {
    "another end": change((u) => u.searchParams.set("exp", String(Number(u.searchParams.get("exp")) + 1000))), "no signature": change((u) => u.searchParams.delete("sig")), "no end": change((u) => u.searchParams.delete("exp")),
    "another share's file": change((u) => { u.pathname = `/o/${w.id}/${w.version}/${sha("w2")}`; }), "past its end": change((u) => u.searchParams.set("exp", String(Date.now() - 1))), "an end far off": change((u) => u.searchParams.set("exp", String(Date.now() + 3600_000))) };
  for (const [what, u] of Object.entries(wrong)) eq((await open(u)).status, 403, `an address with ${what}: refused`);
  const life = Number(new URL(good).searchParams.get("exp")) - Date.now();
  ok(life > 0 && life <= 300_000 && (await open(good)).status === 200 && (await open(good, { method: "POST" })).status === 405, "the address itself opens, for at most five minutes", life);
  // (a synced file's address is signed with the same key, over other words)
  const mac = createHmac("sha256", "url-key").update(`p\n${new URL(good).pathname.slice(1)}\n${new URL(good).searchParams.get("exp")}`).digest("hex");
  eq((await open(change((u) => u.searchParams.set("sig", mac)))).status, 403, "a signature of the kind that synced files have: refused");
  // (taken down, blocked, being closed: no new address, and the one given out before stops at once)
  for (const [what, off, on] of [["taken down", ["UPDATE collections SET taken_at = 1 WHERE id = ?1", b.id], ["UPDATE collections SET taken_at = NULL WHERE id = ?1", b.id]],
    ["its account blocked", ["UPDATE accounts SET disabled = 1 WHERE account_id = ?1", A], ["UPDATE accounts SET disabled = NULL WHERE account_id = ?1", A]], ["its account being closed", ["UPDATE accounts SET deleting = 1 WHERE account_id = ?1", A], ["UPDATE accounts SET deleting = NULL WHERE account_id = ?1", A]]]) {
    await db.prepare(off[0]).bind(off[1]).run();
    const now = [(await step(b, "w1")).status !== 303, (await list(b))[0] !== 200, (await open(good)).status];
    await db.prepare(on[0]).bind(on[1]).run();
    eq([now, (await open(good)).status], [[true, true, 403], 200], `${what}: no address, no list, and the earlier address stops`);
  }
} finally {
  await mf.dispose();
}
console.log(failures ? `${failures} of ${count} failed` : `share-states: ${count} checks passed`);
process.exit(failures ? 1 : 0);
