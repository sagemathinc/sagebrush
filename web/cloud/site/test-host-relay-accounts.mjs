// ci: web-sync.11 order=31
// Who may use the hosted relay for Sagebrush hosts (web/cloud/hostrelay) on each site, as web/cloud/site/cloudflare.config.ts
// binds it: the lists, objects and limits of the two sites, read from the config's own text, then the relay itself run in
// Miniflare with DEV's list, and with one of two accounts, as production's secret has.  A listed account makes a token and its host registers; an account not listed gets
// nothing: no token, no pipe to a listed account's host by its session, and a token it has from before admits neither a
// host nor a client.  And the relay bound before its migrations are applied, all of them or only the last, refuses plainly:
// 503 for tokens, no socket admitted, and the rest of the site as before.
//   node web/cloud/site/test-host-relay-accounts.mjs
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { ed25519 } from "@noble/curves/ed25519.js";
import { migrations } from "../share/migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const SYNTHETIC = "5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5", UNLISTED = "99999999-9999-4999-8999-999999999999";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) failures++; console.log(c ? "ok  " : "FAIL", what, c || detail === undefined ? "" : JSON.stringify(detail)); };
const watchdog = setTimeout(() => { console.log("FAIL the suite finished within 150 s"); process.exit(1); }, 150_000);

// ---- the config's two env branches (DEV's first, then production's), each with its own relay
const config = readFileSync(join(here, "cloudflare.config.ts"), "utf8");
const envDev = config.indexOf("...(dev\n          ? {"), envEnd = config.indexOf("\n          : {", envDev), prodEnd = config.indexOf("\n            }),", envEnd);
ok(envDev > 0 && envEnd > envDev && prodEnd > envEnd, "the config's two env branches are where this test expects them");
const part = { dev: config.slice(envDev, envEnd), prod: config.slice(envEnd, prodEnd) };
const worker = { dev: "sagebrush-site-dev", prod: "sagebrush-site" }, lists = {}, namespaces = {};
for (const site of ["dev", "prod"]) {
  const all = (re) => [...part[site].matchAll(re)].map((m) => m.slice(1));
  ok(JSON.stringify(all(/\bHOST_RELAY: bindings\.durableObject\(\{ worker: "([^"]*)", exportName: "([^"]*)" \}\)/g)) === JSON.stringify([[worker[site], "HostRelay"]]), `${site}: HOST_RELAY is ${worker[site]}'s own HostRelay`);
  // (without either limit the relay runs unlimited, so both have to be bound)
  const limits = ["HOST_RELAY_PREAUTH", "HOST_RELAY_REG"].map((k) => all(new RegExp(`\\b${k}: bindings\\.rateLimit\\(\\{ namespace: "(\\d+)", simple: \\{ limit: (\\d+), period: (\\d+) \\} \\}\\)`, "g")));
  ok(limits.every((l) => l.length === 1) && limits[0][0].slice(1).join() === "120,60" && limits[1][0].slice(1).join() === "30,60", `${site}: both per-IP limits are bound, 120 sockets and 30 registrations a minute`, limits);
  namespaces[site] = limits.map((l) => l[0]?.[0]);
  const bound = all(/\bHOST_RELAY_ACCOUNTS: bindings\.text\("([^"]*)"\)/g), remotes = all(/(?<!\w)REMOTE_ACCOUNTS: bindings\.text\("([^"]*)"\)/g);
  if (site === "prod") {
    ok(bound.length === 1 && bound[0][0] === "" && all(/\bHOST_RELAY_ACCOUNTS_PRIVATE: bindings\.(\w+)\(\)/g).join() === "secret", "prod: the list in the config names nobody; HOST_RELAY_ACCOUNTS_PRIVATE is a secret, no value in the config", bound);
    continue;
  }
  lists[site] = bound[0]?.[0] ?? "";
  const ids = lists[site].split(",");
  ok(bound.length === 1 && ids.length >= 1 && ids.every((x) => UUID.test(x)) && new Set(ids).size === ids.length, `${site}: HOST_RELAY_ACCOUNTS is a list of distinct account ids, never "*"`, bound);
  ok(remotes.length === 1 && remotes[0][0] === lists[site], `${site}: …the same accounts as REMOTE_ACCOUNTS`, { remotes, list: lists[site] });
}
ok(lists.dev.split(",").includes(SYNTHETIC), "DEV's list has the end-to-end check's synthetic account");
ok(!config.includes("HOST_RELAY_ADMIT:"), "neither site lets every account in (HOST_RELAY_ADMIT)");
// (production's, as a person may type it in: two made-up accounts)
lists.prod = "7e7e7e7e-0001-4e7e-8e7e-7e7e7e7e7e01, 7e7e7e7e-0002-4e7e-8e7e-7e7e7e7e7e02";
{
  // (rate-limit ids are account-wide: no other binding of the site's config, nor the files' or the support Worker's, has one)
  const others = ["cloudflare.config.ts", "../files/cloudflare.config.ts", "../support/cloudflare.config.ts"].map((f) => readFileSync(join(here, f), "utf8")).join("\n");
  const used = [...others.matchAll(/"(4[12]\d\d)"/g)].map((m) => m[1]);
  ok(namespaces.dev.every((n) => /^41\d\d$/.test(n)) && namespaces.prod.every((n) => /^42\d\d$/.test(n)) && [...namespaces.dev, ...namespaces.prod].every((n) => used.filter((x) => x === n).length === 1), "the four limits have a namespace each, DEV's 41xx and production's 42xx, that nothing else uses", namespaces);
  const devNames = [...new Set([...part.dev.matchAll(/namespace: "(\d+)"/g)].map((m) => m[1]))];
  ok(devNames.length > 0 && !part.prod.includes("sagebrush-site-dev") && !devNames.some((n) => part.prod.includes(`"${n}"`)) && !part.prod.includes("dev.sagebrush.space"), "production's branch names neither DEV's Worker, site, nor any of DEV's namespaces");
  ok(!/worker: "sagebrush-site"/.test(part.dev) && !/namespace: "42/.test(part.dev), "…nor DEV's branch production's");
}
ok(config.includes('        HostRelay: exports.durableObject({ storage: "sqlite" }),') && !/\.\.\.\(dev \? \{[^}]*HostRelay/.test(config), "both sites export HostRelay, with SQLite storage");
for (const f of ["dev.ts", "prod.ts"]) ok(/^export \{ HostRelay \} from "\.\.\/\.\.\/hostrelay\/relay\.ts";$/m.test(readFileSync(join(here, "src", f), "utf8")), `src/${f} exports the class`);

// ---- the relay with each site's list
const script = execFileSync("bun", ["build", join(here, "../hostrelay/test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const b64u = (b) => Buffer.from(b).toString("base64url"), B32 = "abcdefghijklmnopqrstuvwxyz234567";
const idOf = (pub) => { const h = createHash("sha256").update("sb-relay/1 id ").update(pub).digest(); let bits = 0, v = 0, out = ""; for (const x of h) { v = ((v << 8) | x) & 0xffff; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } return out.slice(0, 26); };
const MIGRATION = "0023_relay_tokens.sql", TOKEN_HOST = "relay_token_host.sql";
/** A site's database from before the relay had its tables: without the migration that makes them, and without each later
 *  one that changes them, which can't run there either. */
const before0023 = (p) => /\brelay_tokens\b/.test(readFileSync(p, "utf8").replace(/--.*$/gm, ""));

async function start(origin, list, { without, admit, secret } = {}) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [{ name: "hostrelay", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
      bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", HOST_RELAY_ACCOUNTS: list, ...(secret === undefined ? {} : { HOST_RELAY_ACCOUNTS_PRIVATE: secret }), ...(admit ? { HOST_RELAY_ADMIT: admit } : {}) },
      durableObjects: { HOST_RELAY: { className: "TestHostRelay", useSQLite: true } } }],
  }));
  const db = await mf.getD1Database("SHARE_DB");
  const files = migrations().map((m) => m.path);
  ok(files.some((p) => p.endsWith(MIGRATION)), `(the migrations have ${MIGRATION})`);
  for (const p of files.filter((p) => !without?.(p)))
    for (const s of readFileSync(p, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
  const ask = (path, init = {}) => dispatch(mf, origin + path, { redirect: "manual", ...init });
  const post = (path, body, headers = {}) => ask(path, { method: "POST", headers: { "content-type": "application/json", origin, ...headers }, body: JSON.stringify(body) });
  const session = async (account_id) => {
    const r = await post("/auth/dev", { token: "dev-token", account_id });
    return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
  };
  /** Open one of the relay's sockets, say `first` (or what it makes of the relay's first message), and the answer: the
   *  first message after it, or the close code */
  const say = async (path, first, headers = {}) => {
    const r = await ask(path, { headers: { upgrade: "websocket", ...headers } });
    if (!r.webSocket) return { status: r.status };
    const ws = r.webSocket;
    return await new Promise((done) => {
      const t = setTimeout(() => done({ silent: true, ws }), 5000), end = (v) => { clearTimeout(t); done(v); };
      ws.addEventListener("close", (e) => end({ closed: e.code, reason: e.reason }));
      ws.addEventListener("message", (e) => {
        const m = JSON.parse(String(e.data));
        if (typeof first === "function" && m.nonce) ws.send(JSON.stringify(first(m.nonce))); else end({ said: m, ws });
      });
      ws.accept();
      if (typeof first !== "function") ws.send(JSON.stringify(first));
    });
  };
  const sk = ed25519.utils.randomSecretKey(), pub = ed25519.getPublicKey(sk), id = idOf(pub);
  const register = (token) => say(`/relay/v1/host?host=${id}`, (nonce) => ({ t: "register", pub: b64u(pub), sig: b64u(ed25519.sign(new TextEncoder().encode(`sb-relay/1 register ${origin.replace(/^http/, "ws")} ${nonce}`), sk)), token }));
  const connect = (hello, headers = {}) => say(`/relay/v1/connect?host=${id}`, { t: "connect", ...hello }, headers);
  return { mf, db, ask, post, session, register, connect };
}
const rows = async (db, sql, ...a) => (await db.prepare(sql).bind(...a).first()).n;

for (const [site, origin] of [["dev", "https://dev.sagebrush.space"], ["prod", "https://sagebrush.space"]]) {
  // (each site with its list where it has it: DEV's in the config, production's in the secret)
  const S = site === "prod" ? await start(origin, "", { secret: lists.prod }) : await start(origin, lists.dev);
  try {
    const out = await S.ask("/api/relay/v1/tokens");
    ok(out.status === 401 && (await out.json()).invitation === true, `${site}: the sign-in prompt can say that connecting a computer is by invitation`);
    let mine = null;
    for (const account of lists[site].split(",").map((x) => x.trim())) {
      const cookie = await S.session(account), r = await S.post("/api/relay/v1/tokens", { label: "box" }, { cookie }), t = await r.json();
      ok(r.status === 200 && /^sbr_/.test(t.token ?? ""), `${site}: a listed account (${account.slice(0, 8)}…) makes a relay token`, r.status);
      mine = t.token;
    }
    const up = await S.register(mine);
    ok(up.said?.t === "ok", `${site}: …and its host registers with it`, up.said ?? up.closed);
    // (every account not on this site's list: a stranger, and each of the other site's)
    for (const account of [UNLISTED, ...lists[site === "dev" ? "prod" : "dev"].split(",").map((x) => x.trim())]) {
      const who = `${site}: an account not on the list (${account.slice(0, 8)}…)`, cookie = await S.session(account);
      const got = [(await S.post("/api/relay/v1/tokens", { label: "box" }, { cookie })).status, (await S.ask("/api/relay/v1/tokens", { headers: { cookie } })).status, (await S.post("/api/relay/v1/tokens/revoke", { id: "rt" + "a".repeat(16) }, { cookie })).status];
      ok(got.join() === "403,403,403" && (await rows(S.db, "SELECT COUNT(*) AS n FROM relay_tokens WHERE account_id = ?1", account)) === 0, `${who}: no token made, listed or revoked (403)`, got);
      const c = await S.connect({}, { cookie, origin });
      ok(c.closed === 4403, `${who}: its session opens no pipe (4403)`, c.closed ?? c.said);
      // (a token it had while it was listed)
      const token = `sbr_${site}${account}`;
      await S.db.prepare("INSERT INTO relay_tokens (id, hash, account_id, label, created) VALUES (?1, ?2, ?3, 'old', 1)").bind("rt" + account.slice(0, 16), createHash("sha256").update(token).digest("hex"), account).run();
      const h = await S.register(token), k = await S.connect({ token });
      ok(h.closed === 4403 && k.closed === 4403, `${who}: a token from before admits no host and no client (4403)`, { h: h.closed ?? h.said, k: k.closed ?? k.said });
      ok((await rows(S.db, "SELECT COUNT(*) AS n FROM relay_token_hosts WHERE account_id = ?1", account)) === 0 && (await rows(S.db, "SELECT COUNT(*) AS n FROM relay_usage WHERE account_id = ?1", account)) === 0, `${who}: nothing registered or metered for it`);
    }
  } finally { await S.mf.dispose(); }
}

// ---- nobody is let in by a value of the list that names no account, and everybody only by the binding for that
// (missing or empty, it fails closed: nobody. Each entry is compared whole: one that isn't an account's id lets in nobody,
// also not somebody whose id is a part of it; the entries beside it count as they are)
for (const [secret, admit, status] of [["", undefined, 403], ["*", undefined, 403], ["all", undefined, 403], ["*", "*", 403], ["", "all", 200], [SYNTHETIC, "all", 200], [undefined, undefined, 403],
  [" , ,\n", undefined, 403], [JSON.stringify([UNLISTED]), undefined, 403], [`${UNLISTED};${SYNTHETIC}`, undefined, 403], [`${UNLISTED} ${SYNTHETIC}`, undefined, 403], [`"${UNLISTED}"`, undefined, 403], [UNLISTED.slice(0, -1), undefined, 403], [`${SYNTHETIC},`, undefined, 403],
  [`${UNLISTED},`, undefined, 200], [`${SYNTHETIC};x, ${UNLISTED} `, undefined, 200], [`${SYNTHETIC},${UNLISTED};x`, undefined, 403]]) {
  const S = await start("https://sagebrush.space", secret === "*" ? "*" : "", { admit, secret });
  try {
    if (!secret || admit === "all") {
      const out = await S.ask("/api/relay/v1/tokens");
      ok(out.status === 401 && !("invitation" in await out.json()), "no invitation notice when the site is closed or open to everyone");
    }
    const r = await S.post("/api/relay/v1/tokens", { label: "box" }, { cookie: await S.session(UNLISTED) });
    ok(r.status === status, `HOST_RELAY_ACCOUNTS_PRIVATE ${secret === undefined ? "not bound" : JSON.stringify(secret)}, HOST_RELAY_ADMIT ${admit ? JSON.stringify(admit) : "not bound"}: the account ${UNLISTED.slice(0, 8)}… gets ${status}`, r.status);
  } finally { await S.mf.dispose(); }
}

// ---- bound, but the site's database doesn't have migration 0023 yet: a refusal, never an error, and the site as before
{
  const S = await start("https://dev.sagebrush.space", lists.dev, { without: before0023 });
  try {
    ok((await S.db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'relay_%'").first()).n === 0, "(the relay's tables aren't there)");
    const cookie = await S.session(SYNTHETIC);
    for (const [what, r] of [["list", await S.ask("/api/relay/v1/tokens", { headers: { cookie } })], ["make", await S.post("/api/relay/v1/tokens", { label: "box" }, { cookie })], ["revoke", await S.post("/api/relay/v1/tokens/revoke", { id: "rt" + "a".repeat(16) }, { cookie })]]) {
      const body = await r.text();
      ok(r.status === 503 && body === '{"error":"the relay isn\'t ready on this site yet"}', `without migration 0023, to ${what} tokens is refused plainly (503)`, { status: r.status, body });
    }
    ok((await S.post("/api/relay/v1/tokens", { label: "box" })).status === 401, "…signed out, 401 as ever");
    const h = await S.register("sbr_" + "a".repeat(43)), k = await S.connect({ token: "sbr_" + "a".repeat(43) }), s = await S.connect({}, { cookie, origin: "https://dev.sagebrush.space" });
    ok(h.closed === 4408 && k.closed === 4408 && s.closed === 4404, "…no host registers and no client is admitted, each told to try again (4408), and a signed-in page finds no host (4404)", { h: h.closed ?? h.said, k: k.closed ?? k.said, s: s.closed ?? s.said });
    ok((await S.ask("/api/share/me", { headers: { cookie } })).status === 200, "…and the rest of the site answers as before");
  } finally { await S.mf.dispose(); }
}

// ---- the same for a database that has the relay's tables, without the columns for a token's one host yet
{
  ok(migrations().some((m) => m.path.endsWith(TOKEN_HOST)), `(the migrations have ${TOKEN_HOST})`);
  const S = await start("https://dev.sagebrush.space", lists.dev, { without: (p) => p.endsWith(TOKEN_HOST) });
  try {
    const cookie = await S.session(SYNTHETIC), token = "sbr_" + "b".repeat(43), id = "rt" + "b".repeat(16);
    await S.db.prepare("INSERT INTO relay_tokens (id, hash, account_id, label, created) VALUES (?1, ?2, ?3, 'old', 1)").bind(id, createHash("sha256").update(token).digest("hex"), SYNTHETIC).run();
    for (const [what, r] of [["list", await S.ask("/api/relay/v1/tokens", { headers: { cookie } })], ["make", await S.post("/api/relay/v1/tokens", { label: "box" }, { cookie })]]) {
      const body = await r.text();
      ok(r.status === 503 && body === '{"error":"the relay isn\'t ready on this site yet"}', `without the columns for its host, to ${what} tokens is refused plainly (503)`, { status: r.status, body });
    }
    const h = await S.register(token), k = await S.connect({ token });
    ok(h.closed === 4408 && k.closed === 4408, "…a token from before is told to try again (4408), host and client", { h: h.closed ?? h.said, k: k.closed ?? k.said });
    ok((await S.post("/api/relay/v1/tokens/revoke", { id }, { cookie })).status === 200 && (await rows(S.db, "SELECT COUNT(*) AS n FROM relay_tokens WHERE id = ?1 AND revoked IS NOT NULL", id)) === 1, "…and it can still be revoked");
    ok((await S.ask("/api/share/me", { headers: { cookie } })).status === 200, "…and the rest of the site answers as before");
  } finally { await S.mf.dispose(); }
}

clearTimeout(watchdog);
console.log(failures ? `host-relay-accounts: ${failures} of ${count} FAILED` : `host-relay-accounts: all ${count} passed`);
process.exit(failures ? 1 : 0);
