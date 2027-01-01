// ci: web-sync.12 order=20 runner=bun
// Production has sync for SYNC_ACCOUNTS only, never DEV's test accounts (PROD sync GO, Nov 1): SYNC_TEST_ACCOUNTS
// (DEV's synthetic accounts, a reviewed text binding) is named in web/cloud/site/cloudflare.config.ts only inside the dev
// branch of the env; the production entry (src/prod.ts) routes sync (its bundle has sync's routes, as the dev
// entry's does) and, run without sync's bindings, answers them with sync's own refusal (404 "sync is not enabled
// here", the bindings being the flag), never the assets' page; and the config, evaluated, gives production that
// entry, with exactly sharing's and sync's bindings (production's own D1, R2, objects and rate-limit namespaces,
// sign-in with WorkOS and nothing of CoCalc's), sync's two classes and no other export, and no dev, probe or test binding; and the files
// Worker production's sharing plus sync's signed reads, for https://sagebrush.space only.
//   bun web/cloud/site/test-no-test-accounts-in-prod.mjs     (after the site build: src/build-id.ts exists; node on the PATH)
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { migrations as shareMigrations } from "../share/migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ID = "5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5";
if (process.argv[2] === "--serve") {
  const require = createRequire(join(here, "package.json"));
  const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
  const mf = new Miniflare(convertV4MiniflareOptions({
    // (the bundle as built: workerd provides cloudflare:workers' env, the module's own bindings)
    modules: [{ type: "ESModule", path: process.argv[3] }],
    modulesRoot: dirname(process.argv[3]),
    compatibilityDate: "2026-10-01",
    bindings: { SYNC_TEST_ACCOUNTS: ID, SYNC_ACCOUNTS: ID },
    serviceBindings: { ASSETS: () => new Response("not found", { status: 404 }) },
  }));
  const answers = [];
  try {
    for (const [method, path] of [["GET", "/api/sync/v1/status"], ["POST", "/api/sync/v1/enable"], ["GET", "/api/sync/v1/account"]]) {
      const r = await dispatch(mf, "https://sagebrush.space" + path, { method, headers: { origin: "https://sagebrush.space" } });
      answers.push({ method, path, status: r.status, body: await r.text() });
    }
  } finally {
    await mf.dispose();
  }
  console.log(JSON.stringify(answers));
  process.exit(0);
}
if (process.argv[2] === "--serve-bound") {
  // The production bundle with ALL of sync's bindings (runs d1-d4 below), with production's sign-in (WorkOS) and its
  // plan source, the interim list (the gate tested in d1-d4 is the allow-list's: REAL's and T's addresses are listed, so
  // each has a plan once admitted): D1 with the share migrations, R2, both object classes, both rate limits, the
  // secrets.  Sessions are D1 rows, as a sign-in leaves them.  Whether an account object
  // was ever made for an id is observed, not inferred: its SQLite file in the persisted storage (named by the object's
  // id), beside D1's sync_accounts row.  Prints each answer as JSON, for the checks below.
  const require = createRequire(join(here, "package.json"));
  const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
  const { createHash, randomBytes } = await import("node:crypto");
  const O = "https://sagebrush.space", REAL = "7e7e7e7e-0001-4e7e-8e7e-7e7e7e7e7e01", T = ID, OTHER = "7e7e7e7e-0002-4e7e-8e7e-7e7e7e7e7e02";
  const script = readFileSync(process.argv[3], "utf8");
  const hex = (b) => createHash("sha256").update(b).digest("hex");
  const files = (d) => { try { return readdirSync(d, { recursive: true }).map(String); } catch { return []; } };
  const out = {};
  // (production's sign-in: WorkOS sessions and identities, so the interim list is the only plan source (and DEV's fixed
  // plan, with SHARE_DEV 1); opts.emails: each id's identity { email, at } (at: seconds ago); opts.after: more asks once
  // the first ones are done, given the run's tools)
  const WORKOS = { AUTH_PROVIDER: "workos", AUTH_ENV: "prod", AUTH_ORIGIN: O, WORKOS_CLIENT_ID: "client_01TEST", WORKOS_ISSUER: "https://auth.example.test", WORKOS_API_KEY: "sk_test_x", REFRESH_KEYS: "v1:" + Buffer.alloc(32, 7).toString("base64") };
  let mfNow = () => null;
  // (opts.cloud: cloud volumes' bucket and object too, as production binds them)
  const run = async (name, lists, who, opts = {}) => {
    const dir = mkdtempSync(join(tmpdir(), "prod-bound-"));
    const mf = new Miniflare(convertV4MiniflareOptions({ resourcePersistencePath: dir, workers: [{
      name: "prod", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET", ...(opts.cloud ? ["CLOUD_BUCKET"] : [])],
      durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true }, ...(opts.cloud ? { SYNC_VOLUME: { className: "SyncVolume", useSQLite: true } } : {}) },
      ratelimits: { SYNC_PREAUTH: { namespace_id: "9201", simple: { limit: 100000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "9203", simple: { limit: 1000000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "9204", simple: { limit: 1000000, period: 60 } } },
      bindings: { SITE_ORIGIN: O, FILES_ORIGIN: "https://files.cocalcusercontent.com", ...WORKOS, SESSION_KEY: "session-key", SYNC_URL_KEY: "url-key", ...lists },
      serviceBindings: { ASSETS: () => new Response("not found", { status: 404 }) },
      routes: ["sagebrush.space/*"],
    }] }));
    mfNow = () => mf;
    try {
      const db = await mf.getD1Database("SHARE_DB", "prod");
      for (const { path: m } of shareMigrations())
        for (const q of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean)) await db.prepare(q).run();
      const t = Math.floor(Date.now() / 1000);
      if (opts.before) await opts.before({ db, t });
      const session = async (id) => {
        const token = randomBytes(32).toString("base64url");
        await db.prepare("INSERT INTO accounts (account_id, email, name, created, last_login) VALUES (?1, ?2, ?3, ?4, ?4)").bind(id, id + "@test", "t", t).run();
        // (a WorkOS identity, with the verified address its sign-in stored, and a WorkOS session validated now)
        const e = opts.emails?.[id] ?? { email: null, at: 0 };
        const iid = "ident-" + id;
        await db.prepare("INSERT INTO identities (identity_id, issuer, subject, account_id, created, email, email_at, email_obs) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1)").bind(iid, WORKOS.WORKOS_ISSUER, "user_" + id, id, t, e.email, t - e.at).run();
        await db.prepare("INSERT INTO sessions (token_hash, account_id, created, expires, kind, identity_id, provider_sid, abs_expires, validated) VALUES (?1, ?2, ?3, ?4, 'workos', ?5, ?6, ?4, ?3)").bind(hex(token), id, t, t + 3000, iid, "session_" + id.slice(0, 8)).run();
        return "__Host-sb_session=" + token;
      };
      const ask = async (key, path, init = {}) => {
        const r = await dispatch(mf, O + path, { redirect: "manual", ...init });
        out[`${name} ${key}`] = { status: r.status, body: (await r.text()).slice(0, 300) };
      };
      const sameSite = (cookie, extra = {}) => ({ headers: { origin: O, ...(cookie ? { cookie } : {}), ...extra } });
      // (the deploy smoke's exact request, no Origin and no cookie; the paired control: the account route's gate answers)
      await ask("probe no-origin POST", "/api/sync/dev/size-probe", { method: "POST" });
      await ask("account no-origin GET", "/api/sync/v1/account");
      await ask("status unauthenticated", "/api/sync/v1/status", sameSite());
      const cookies = {};
      for (const id of who) {
        const c = (cookies[id] = await session(id));
        await ask(`${id} status`, "/api/sync/v1/status", sameSite(c));
        await ask(`${id} enable`, "/api/sync/v1/enable", { method: "POST", body: "{}", ...sameSite(c, { "content-type": "application/json" }) });
        await ask(`${id} account`, "/api/sync/v1/account", sameSite(c, { upgrade: "websocket" }));
      }
      if (opts.after) await opts.after({ ask, sameSite, cookies, db, session });
      const ns = await mf.getDurableObjectNamespace("SYNC_ACCOUNT", "prod");
      for (const id of who) {
        const oid = ns.idFromName("acct:" + hex("sagebrush-account\n" + id)).toString();
        const row = await db.prepare("SELECT COUNT(*) AS n FROM sync_accounts WHERE account_hash = ?1").bind(hex("sagebrush-account\n" + id)).first();
        out[`${name} ${id} admitted`] = { object: files(dir).some((f) => f.includes(oid)), row: row.n };
      }
    } finally {
      await mf.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  };
  // (the d runs' plans: REAL's and T's addresses on the interim list, so whichever is admitted has a plan; the gate under
  // test is admission)
  const dEmails = { [REAL]: { email: "real@example.test", at: 60 }, [T]: { email: "t@example.test", at: 60 }, [OTHER]: { email: "other@example.test", at: 60 } };
  const dList = "real@example.test,t@example.test";
  // (d1) the real list REAL, a stray test list T, no SHARE_DEV: REAL admitted (the control), T refused
  await run("d1", { SYNC_ACCOUNTS: REAL, SYNC_TEST_ACCOUNTS: T, SYNC_EMAILS: dList }, [REAL, T], { emails: dEmails });
  // (d2) the kill switch: the real list empty, the stray test list T still bound: T and a never-listed id refused
  await run("d2", { SYNC_ACCOUNTS: "", SYNC_TEST_ACCOUNTS: T, SYNC_EMAILS: dList }, [T, OTHER], { emails: dEmails });
  // (d3) the positive control: T in the real list (the same session form as d1's): available
  await run("d3", { SYNC_ACCOUNTS: T, SYNC_TEST_ACCOUNTS: T, SYNC_EMAILS: dList }, [T], { emails: dEmails });
  // (d4) DEV's positive: SHARE_DEV 1, T in the test list only: available (its fixed plan), as test-sync-guard's run 1
  await run("d4", { SHARE_DEV: "1", SYNC_TEST_ACCOUNTS: T }, [T], { emails: dEmails });
  // (e1-e3) production after the switch: WorkOS sign-in, nothing of CoCalc's, the interim list SYNC_EMAILS (synthetic
  // addresses; spaces and case in the list on purpose).  Who may sync is still SYNC_ACCOUNTS; the plan, the list.
  const [U4, U5, U6] = ["7e7e7e7e-0004-4e7e-8e7e-7e7e7e7e7e04", "7e7e7e7e-0005-4e7e-8e7e-7e7e7e7e7e05", "7e7e7e7e-0006-4e7e-8e7e-7e7e7e7e7e06"];
  const LIST = " Listed@Example.TEST , second@example.test ";
  const emails = {
    [REAL]: { email: "listed@example.test", at: 60 }, // listed, verified, fresh: the plan
    [T]: { email: "other@example.test", at: 60 }, // verified but not listed
    [OTHER]: { email: "second@example.test", at: 60 }, // listed, but not in SYNC_ACCOUNTS: the admission gate
    [U4]: { email: null, at: 60 }, // no verified address stored
    [U5]: { email: "listed@example.test", at: 40 * 86400 }, // listed, but not confirmed by WorkOS for 40 days
    [U6]: { email: "listed@example.test.invalid", at: 60 }, // a longer address that merely starts like a listed one
  };
  await run("e1", { SYNC_ACCOUNTS: [REAL, T, U4, U5, U6].join(","), SYNC_EMAILS: LIST }, [REAL, T, OTHER, U4, U5, U6], { emails });
  // (e2) no exact address, only domain forms: nobody gets the plan
  await run("e2", { SYNC_ACCOUNTS: REAL, SYNC_EMAILS: "example.test,@example.test,*@example.test" }, [REAL], { emails });
  // (e3) a listed account turns sync on; then its address changes, is no longer verified, or leaves the list: the
  // stored plan goes at the next check, though its id is still in SYNC_ACCOUNTS
  const [U7, U8] = ["7e7e7e7e-0007-4e7e-8e7e-7e7e7e7e7e07", "7e7e7e7e-0008-4e7e-8e7e-7e7e7e7e7e08"];
  await run("e3", { SYNC_ACCOUNTS: [REAL, U7, U8].join(","), SYNC_EMAILS: LIST }, [REAL], { emails: { ...emails, [U7]: { email: "second@example.test", at: 60 }, [U8]: { email: "later@example.test", at: 60 } }, after: async ({ ask, sameSite, cookies, db, session }) => {
    // (accounts never registered, asked twice in a row, nothing remembered between: U7 listed, then its address leaves
    // the list, or is no longer verified; U8 not listed, then its address is listed)
    const post = (c) => ({ method: "POST", body: "{}", ...sameSite(c, { "content-type": "application/json" }) });
    const c7 = await session(U7), c8 = await session(U8);
    await ask("unregistered listed", "/api/sync/v1/status", sameSite(c7));
    await db.prepare("UPDATE identities SET email = 'gone@example.test' WHERE account_id = ?1").bind(U7).run();
    await ask("unregistered removed", "/api/sync/v1/status", sameSite(c7));
    await ask("unregistered removed enable", "/api/sync/v1/enable", post(c7));
    await db.prepare("UPDATE identities SET email = 'second@example.test' WHERE account_id = ?1").bind(U7).run();
    await ask("unregistered relisted", "/api/sync/v1/status", sameSite(c7));
    await db.prepare("UPDATE identities SET email = NULL WHERE account_id = ?1").bind(U7).run();
    await ask("unregistered unverified", "/api/sync/v1/status", sameSite(c7));
    await ask("unregistered unverified enable", "/api/sync/v1/enable", post(c7));
    await ask("unregistered unlisted", "/api/sync/v1/status", sameSite(c8));
    await ask("unregistered unlisted enable", "/api/sync/v1/enable", post(c8));
    await db.prepare("UPDATE identities SET email = 'second@example.test' WHERE account_id = ?1").bind(U8).run();
    await ask("unregistered newly listed", "/api/sync/v1/status", sameSite(c8));
    await ask("unregistered newly listed enable", "/api/sync/v1/enable", post(c8));
    const c = cookies[REAL];
    for (const [k, email] of [["changed", "listed.new@example.test"], ["unverified", null]]) {
      await db.prepare("UPDATE identities SET email = 'listed@example.test' WHERE account_id = ?1").bind(REAL).run();
      await ask(`${k} before`, "/api/sync/v1/status", sameSite(c));
      await db.prepare("UPDATE identities SET email = ?2 WHERE account_id = ?1").bind(REAL, email).run();
      await ask(`${k} status`, "/api/sync/v1/status", sameSite(c));
      await ask(`${k} enable`, "/api/sync/v1/enable", { method: "POST", body: "{}", ...sameSite(c, { "content-type": "application/json" }) });
    }
  } });
  await run("e4", { SYNC_ACCOUNTS: REAL, SYNC_EMAILS: "second@example.test" }, [REAL], { emails });
  // (e5) classes (sagebrush#4142): SYNC_ADMIT "all", SYNC_ACCOUNTS and SYNC_EMAILS empty.  REAL's address is on an active
  // class's list (2 GiB per student): the plan, at the class's storage.  T is on no list, U5's listed address is 40 days
  // unconfirmed, and OTHER's address is on a revoked class's list: each is let ask, and none has a plan
  const classes = async ({ db, t }) => {
    // (REAL is on two active classes, 2 GiB and 3 GiB: the larger; U4's only class gives 16 bytes: the free plan's 256 MiB
    // floor, as sharing gives it; OTHER's class is revoked)
    for (const [id, revoked, email, bytes] of [["c".repeat(26), null, "class@example.test", 2 * 1024 ** 3], ["e".repeat(26), null, "class@example.test", 3 * 1024 ** 3],
      ["f".repeat(26), null, "tiny@example.test", 16], ["d".repeat(26), t - 60, "revoked@example.test", 2 * 1024 ** 3]]) {
      await db.prepare("INSERT INTO accounts (account_id, created) VALUES (?1, ?2) ON CONFLICT DO NOTHING").bind("holder-" + id, t).run();
      await db.prepare("INSERT INTO grants (id, account_id, seats, valid_from, valid_until, source, source_ref, created_at, created_by, revoked_at, revoked_by) VALUES (?1, ?2, 5, ?3, ?4, 'admin', ?1, ?3, 'admin', ?5, ?6)")
        .bind(id, "holder-" + id, t - 600, t + 86400, revoked, revoked === null ? null : "admin").run();
      await db.prepare("INSERT INTO grant_classes (grant_id, term_ends_at, storage_bytes, created_at) VALUES (?1, ?2, ?3, ?2)").bind(id, t, bytes).run();
      await db.prepare("INSERT INTO grant_emails (grant_id, email, added_at, added_by, added_edit) VALUES (?1, ?2, ?3, 'admin', 'seed')").bind(id, email, t).run();
    }
  };
  await run("e5", { SYNC_ADMIT: "all", SYNC_ACCOUNTS: "", SYNC_EMAILS: "" }, [REAL, T, U5, OTHER, U4], { before: classes, emails: {
    [REAL]: { email: "class@example.test", at: 60 }, [T]: { email: "other@example.test", at: 60 }, [U5]: { email: "class@example.test", at: 40 * 86400 }, [OTHER]: { email: "revoked@example.test", at: 60 },
    [U4]: { email: "tiny@example.test", at: 60 },
  }, after: async ({ ask, sameSite, cookies, db }) => {
    // (REAL, registered with sync on, both classes active: its plan now comes from the registered account's refresh, not
    // the unregistered answer "status" read before enable (sagebrush#4761))
    await ask("registered status", "/api/sync/v1/status", sameSite(cookies[REAL]));
    await ask("registered floor status", "/api/sync/v1/status", sameSite(cookies[U4]));
    // (REAL, registered with sync on, loses both its classes: read-only, as a lapsed membership)
    await db.prepare("UPDATE grants SET revoked_at = ?1, revoked_by = 'admin' WHERE id IN (?2, ?3)").bind(Math.floor(Date.now() / 1000) - 1, "c".repeat(26), "e".repeat(26)).run();
    await ask("lapsed status", "/api/sync/v1/status", sameSite(cookies[REAL]));
  } });
  // (a1) /admin as production has it: REAL the only admin, OTHER signed in just the same; REAL finds OTHER by its address
  await run("a1", { ADMIN_ACCOUNTS: REAL, SYNC_ACCOUNTS: "" }, [REAL, OTHER], { emails: dEmails, after: async ({ ask, sameSite, cookies, db }) => {
    await ask("admin signed out", "/admin");
    for (const [id, c] of Object.entries(cookies)) for (const p of ["/admin", "/admin/accounts", "/admin/health"]) await ask(`${id} ${p}`, p, sameSite(c));
    const find = (c) => ({ method: "POST", body: "q=other%40example.test&page=0", ...sameSite(c, { "content-type": "application/x-www-form-urlencoded", "sec-fetch-site": "same-origin" }) });
    for (const [id, c] of Object.entries(cookies)) {
      const r = await dispatch(mfNow(), O + "/admin/accounts/search", { redirect: "manual", ...find(c) }), t = await r.text();
      out[`a1 ${id} finds`] = { status: r.status, body: t.includes(OTHER) ? "OTHER's id" : t.slice(0, 200) };
    }
    out["a1 recorded"] = { status: 200, body: JSON.stringify((await db.prepare("SELECT admin_id, view FROM admin_views ORDER BY id").all()).results.map((x) => (x.admin_id === REAL ? "REAL " : "OTHER ") + x.view)) };
  } });
  // (f1-f4) My files (cloud volumes and their key chain), every signed-in account let sync as production has it: REAL, in
  // CLOUD_ACCOUNTS, has them; OTHER, signed in and syncing just the same, hasn't; and nobody has with no list, with one
  // that has anything but ids in it, or with volumes off.  The rest of it: ../sync/test-my-files-on.mjs
  const CLOUD = { SYNC_ADMIT: "all", SYNC_ACCOUNTS: "", SYNC_EMAILS: "real@example.test,other@example.test", CLOUD_VOLUMES: "1", CLOUD_BUCKET_NAME: "sagebrush-cloud" };
  const drive = async ({ ask, sameSite, cookies }) => {
    for (const [id, c] of [["nobody", null], ...Object.entries(cookies)]) {
      await ask(`${id} token`, "/api/cloud/v1/token", sameSite(c));
      await ask(`${id} own`, "/api/cloud/v1/own", sameSite(c));
      await ask(`${id} chain`, "/api/sync/v1/e2e/chain", sameSite(c));
      await ask(`${id} begin`, "/api/sync/v1/e2e/chain", { method: "POST", body: "{}", ...sameSite(c, { "content-type": "application/json" }) });
      await ask(`${id} status after`, "/api/sync/v1/status", sameSite(c));
    }
  };
  for (const [name, list] of [["f1", { CLOUD_ACCOUNTS: " " + REAL + " " }], ["f2", {}], ["f3", { CLOUD_ACCOUNTS: REAL + ",all" }], ["f4", { CLOUD_ACCOUNTS: REAL, CLOUD_VOLUMES: "" }]])
    await run(name, { ...CLOUD, ...list }, [REAL, OTHER], { cloud: true, emails: dEmails, after: drive });
  console.log(JSON.stringify(out));
  process.exit(0);
}
let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (!cond) (failures++, console.log("FAIL", what));
};

// the config: the binding only inside the dev branch of the env, with exactly the recorded id
const cfg = readFileSync(join(here, "cloudflare.config.ts"), "utf8");
const envDev = cfg.indexOf("...(dev\n          ? {"), envEnd = cfg.indexOf("\n          : {", envDev);
ok(envDev > 0 && envEnd > envDev, "the config's dev env branch is where this test expects it");
// (code only: the header's prose names the binding too, which configures nothing)
let pos = 0;
const at = [];
for (const line of cfg.split("\n")) {
  if (!/^\s*\/\//.test(line)) for (const m of line.matchAll(/SYNC_TEST_ACCOUNTS/g)) at.push(pos + m.index);
  pos += line.length + 1;
}
ok(at.length > 0 && at.every((i) => i > envDev && i < envEnd), `the config's code names SYNC_TEST_ACCOUNTS only inside the dev branch (${at.length} mention(s))`);
// (the recorded ids, in order: the end-to-end check's, then the sync fuzz harness's two scratch accounts, plan-fuzz-F3b A4,
//  then the six whose deletion is tried)
const RECORDED = [ID, "623fcb7a-2eab-4172-9f29-f2a7554031dd", "3e851d8a-5efe-4dd3-82c5-7f890bc4c2f8",
  "9f8f907d-dcb3-42c2-bee3-540c8eaa0304", "c6720ca2-ab5a-4424-addd-735c07ca05d2", "53ce7890-725b-465b-b046-9c809f48c5bb", "aff4d612-47bc-4a96-912d-635f885b3d8c", "8d6684b7-5180-4b3e-bcc4-4caf9fdde7f6", "c82d1759-9c8e-4e2a-a145-9546445643b4"];
ok(cfg.includes(`SYNC_TEST_ACCOUNTS: bindings.text("${RECORDED.join(",")}")`), "DEV's binding is a text binding with exactly the recorded synthetic ids: " + RECORDED.join(","));
// (every entry a lowercase v4 UUID: no stray case, space or partial id can widen or miss the list, auth)
const listed = (cfg.match(/SYNC_TEST_ACCOUNTS: bindings\.text\("([^"]*)"\)/)?.[1] ?? "").split(",");
ok(listed.length > 0 && listed.every((x) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x)), "every SYNC_TEST_ACCOUNTS entry is a lowercase v4 UUID, nothing else: " + JSON.stringify(listed));

// the bundles: production's routes sync, as the dev entry's does (production's own entry, src/prod.ts)
async function bundle(entry) {
  const outdir = mkdtempSync(join(tmpdir(), "no-test-accounts-"));
  const r = await Bun.build({ entrypoints: [join(here, "src", entry)], outdir, target: "browser", format: "esm", external: ["cloudflare:workers"] });
  if (!r.success) throw new Error(`bun build ${entry}: ${r.logs.map(String).join("\n")}`);
  const f = readdirSync(outdir).find((x) => x.endsWith(".js"));
  return { file: join(outdir, f), text: readFileSync(join(outdir, f), "utf8") };
}
const prod = await bundle("prod.ts"), dev = await bundle("dev.ts");
ok(prod.text.includes("/api/sync/v1/") && dev.text.includes("/api/sync/v1/"), "both bundles have sync's routes");
// (the probe is the dev entry's only: test-no-probe-in-prod.mjs; its export name here as a second check)
ok(!prod.text.includes("SyncDocProbe") && dev.text.includes("SyncDocProbe"), "production's bundle has no SyncDocProbe (the dev bundle's does: the control)");

// the production entry, run with both lists bound but none of sync's object or limit bindings: sync answers its own
// routes, and refuses them (the bindings are the flag, LIMIT-321-1), never reaching an object or the assets
// (in Node: Miniflare's dispatch doesn't reach its runtime under Bun; this file, `--serve <bundle>`, prints the answers)
const run = spawnSync("node", [fileURLToPath(import.meta.url), "--serve", prod.file], { encoding: "utf8" });
let answers = [];
try {
  answers = JSON.parse(run.stdout);
} catch {}
ok(run.status === 0 && answers.length === 3, `the production entry ran in Miniflare (exit ${run.status}${run.stderr ? ": " + run.stderr.slice(0, 300) : ""})`);
for (const { method, path, status, body } of answers)
  ok(status === 404 && body.includes("sync is not enabled here"), `production without sync's bindings: ${method} ${path} is sync's own 404 (${status} ${JSON.stringify(body.slice(0, 80))})`);

// the production entry with ALL of sync's bindings (the code's gate: SHARE_DEV 1 for the test list; DEV's routes 404
// before sync's gates; runs d1-d4): run in Node, `--serve-bound <bundle>`
{
  const r = spawnSync("node", [fileURLToPath(import.meta.url), "--serve-bound", prod.file], { encoding: "utf8" });
  let a = {};
  try {
    a = JSON.parse(r.stdout);
  } catch {}
  ok(r.status === 0 && Object.keys(a).length > 0, `the fully bound production entry ran in Miniflare (exit ${r.status}${r.stderr ? ": " + r.stderr.slice(0, 300) : ""})`);
  const REAL = "7e7e7e7e-0001-4e7e-8e7e-7e7e7e7e7e01", OTHER = "7e7e7e7e-0002-4e7e-8e7e-7e7e7e7e7e02", T = ID;
  const is = (k, status, text) => ok(a[k]?.status === status && (text === undefined || a[k].body.includes(text)), `fully bound: ${k}: ${status}${text ? " " + JSON.stringify(text) : ""} (${a[k]?.status} ${JSON.stringify((a[k]?.body ?? "").slice(0, 100))})`);
  const available = (k) => ok(a[k]?.status === 200 && /"available":true/.test(a[k].body), `fully bound: ${k}: available (${a[k]?.status} ${(a[k]?.body ?? "").slice(0, 120)})`);
  // (production's wording for a refusal, with the interim list its only plan source: "Sync isn't available yet")
  const refused = (run, id) => {
    is(`${run} ${id} status`, 200, '"reason":"not_allowlisted"');
    is(`${run} ${id} enable`, 403, "Sync isn't available yet");
    is(`${run} ${id} account`, 403, "Sync isn't available yet");
    ok(a[`${run} ${id} admitted`]?.object === false && a[`${run} ${id} admitted`]?.row === 0, `fully bound, ${run}: ${id} never admitted: no account object, no sync_accounts row (${JSON.stringify(a[`${run} ${id} admitted`])})`);
  };
  for (const run of ["d1", "d2", "d3", "d4"]) {
    // (the post-deploy check: the probe's route is absent before any gate; the control: the account route's gate)
    is(`${run} probe no-origin POST`, 404);
    is(`${run} account no-origin GET`, 403, "cross-site request");
    is(`${run} status unauthenticated`, 401, "sign in first");
  }
  // (d1): REAL, in SYNC_ACCOUNTS, is admitted: available, and its account object made (the observation's control)
  available(`d1 ${REAL} status`);
  ok(a[`d1 ${REAL} admitted`]?.object === true, `fully bound, d1: REAL's account object made (the observation works) (${JSON.stringify(a[`d1 ${REAL} admitted`])})`);
  // ... T, in the stray test list only, with no SHARE_DEV: refused before any object
  refused("d1", T);
  // (d2): the kill switch, the stray test list notwithstanding: T and a never-listed id refused
  refused("d2", T);
  refused("d2", OTHER);
  // (d3): the same T, in SYNC_ACCOUNTS: available (the refusals above are the gate's, not a broken session's)
  available(`d3 ${T} status`);
  // (d4): DEV (SHARE_DEV 1), T in the test list only: available, as on dev.sagebrush.space
  available(`d4 ${T} status`);

  // the interim plan (e1-e4): WorkOS sign-in, nothing of CoCalc's.  Either gate's miss says "Sync isn't available yet",
  // never that the plan can't be checked; only a listed, verified, fresh, exact address in SYNC_ACCOUNTS gets the plan
  const NOT_YET = "Sync isn't available yet";
  const [U4, U5, U6] = ["7e7e7e7e-0004-4e7e-8e7e-7e7e7e7e7e04", "7e7e7e7e-0005-4e7e-8e7e-7e7e7e7e7e05", "7e7e7e7e-0006-4e7e-8e7e-7e7e7e7e7e06"];
  const noPlan = (run, id, what) => {
    is(`${run} ${id} status`, 200, '"reason":"plan_has_no_sync"');
    is(`${run} ${id} status`, 200, NOT_YET);
    is(`${run} ${id} enable`, 403, NOT_YET);
    // (the account object answered status, so it exists; what admission makes is D1's sync_accounts row and a state)
    ok(a[`${run} ${id} admitted`]?.row === 0 && a[`${run} ${id} status`]?.body.includes('"state":"off"'), `interim plan, ${run}: ${what}: never admitted: no sync_accounts row, state off (${JSON.stringify(a[`${run} ${id} admitted`])})`);
  };
  available(`e1 ${REAL} status`);
  is(`e1 ${REAL} enable`, 200);
  ok(a[`e1 ${REAL} admitted`]?.object === true && a[`e1 ${REAL} admitted`]?.row === 1, `interim plan, e1: a listed account (the list's case and spaces ignored) is admitted (${JSON.stringify(a[`e1 ${REAL} admitted`])})`);
  noPlan("e1", T, "a verified address not on the list");
  noPlan("e1", U4, "no verified address stored");
  noPlan("e1", U5, "a listed address WorkOS hasn't confirmed for 40 days");
  noPlan("e1", U6, "an address that only starts like a listed one");
  is(`e1 ${OTHER} status`, 200, '"reason":"not_allowlisted"');
  is(`e1 ${OTHER} status`, 200, NOT_YET);
  is(`e1 ${OTHER} enable`, 403, NOT_YET);
  noPlan("e2", REAL, "only domain forms in the list");
  noPlan("e4", REAL, "another listed address, not this account's");
  // (e5: classes, with every signed-in account let ask)
  // (the quota as a number: a body that only starts with the expected digits, such as 10x the limit, doesn't pass)
  const limit = (k) => {
    try { return JSON.parse(a[k]?.body ?? "").limit_bytes; } catch { return undefined; }
  };
  available(`e5 ${REAL} status`);
  is(`e5 ${REAL} enable`, 200);
  ok(a[`e5 ${REAL} admitted`]?.row === 1, `classes, e5: an account on an active class's list is admitted with no SYNC_ACCOUNTS entry (${JSON.stringify(a[`e5 ${REAL} admitted`])})`);
  ok(limit(`e5 ${REAL} status`) === 3 * 1024 ** 3, `classes, e5: on classes of 2 and 3 GiB, its plan's storage is the larger (${a[`e5 ${REAL} status`]?.body})`);
  available(`e5 ${U4} status`);
  ok(limit(`e5 ${U4} status`) === 256 * 1024 * 1024, `classes, e5: a class of 16 bytes gives sync the free plan's 256 MiB floor, as sharing has it (${a[`e5 ${U4} status`]?.body})`);
  is("e5 registered status", 200, '"state":"active"');
  ok(limit("e5 registered status") === 3 * 1024 ** 3, `classes, e5: registered with sync on, on classes of 2 and 3 GiB, its plan's storage is still the larger (${a["e5 registered status"]?.body})`);
  is("e5 registered floor status", 200, '"state":"active"');
  ok(limit("e5 registered floor status") === 256 * 1024 * 1024, `classes, e5: registered with sync on, a class of 16 bytes still gives the 256 MiB floor (${a["e5 registered floor status"]?.body})`);
  is("e5 lapsed status", 200, '"state":"readonly"');
  noPlan("e5", T, "on no list, though every account may ask");
  noPlan("e5", U5, "a class-listed address WorkOS hasn't confirmed for 40 days");
  noPlan("e5", OTHER, "on a revoked class's list");
  available("e3 unregistered listed");
  for (const k of ["removed", "unverified", "unlisted"]) {
    is(`e3 unregistered ${k}`, 200, '"reason":"plan_has_no_sync"');
    is(`e3 unregistered ${k}`, 200, NOT_YET);
    is(`e3 unregistered ${k} enable`, 403, NOT_YET);
  }
  available("e3 unregistered relisted");
  available("e3 unregistered newly listed");
  is("e3 unregistered newly listed enable", 200);
  for (const k of ["changed", "unverified"]) {
    available(`e3 ${k} before`);
    // (a registered account listed no longer keeps its plan with sync off, as a lapsed membership does: read-only, its
    // downloads still served (sagebrush#4692); "before" in the next round shows it writable again once relisted)
    is(`e3 ${k} status`, 200, '"state":"readonly"');
    is(`e3 ${k} enable`, 200, '"state":"readonly"');
  }
  // (f1-f4) My files: the accounts in CLOUD_ACCOUNTS only, though every account may sync; sync itself as before for
  // every other one, and not to be turned on beside My files
  for (const f of ["f1", "f2", "f3", "f4"]) {
    for (const id of f === "f1" ? [OTHER] : [REAL, OTHER]) { is(`${f} ${id} enable`, 200); is(`${f} ${id} status after`, 200, '"state":"active"'); }
    is(`${f} nobody chain`, 401);
    if (f !== "f4") is(`${f} nobody token`, 401);
    for (const id of f === "f1" ? [OTHER] : [REAL, OTHER]) for (const k of ["token", "own", "chain", "begin"]) is(`${f} ${id} ${k}`, 404);
  }
  is(`f1 ${REAL} enable`, 403, "can't be turned on any more");
  is(`f1 ${REAL} status after`, 200, '"reason":"closed"');
  is(`f1 ${REAL} token`, 200, '"token":');
  is(`f1 ${REAL} own`, 401, "a cloud token is required");
  is(`f1 ${REAL} chain`, 200, '"head":null');
  is(`f1 ${REAL} begin`, 400);
  // (a1) /admin: signed out, to the sign-in and back; the one admin, every page; anybody else, refused, and that's kept
  is("a1 admin signed out", 302);
  for (const p of ["/admin", "/admin/accounts", "/admin/health"]) { is(`a1 ${REAL} ${p}`, 200); is(`a1 ${OTHER} ${p}`, 403, "not an admin"); }
  is(`a1 ${REAL} finds`, 200, "OTHER's id");
  is(`a1 ${OTHER} finds`, 403, "not an admin");
  is("a1 recorded", 200, '["REAL overview","REAL accounts","REAL health","OTHER denied","REAL search"]');
  const unreachable = Object.entries(a).filter(([k, v]) => /^e\d/.test(k) && /plan_unavailable|cocalc_unreachable|can't be checked/.test(JSON.stringify(v)));
  ok(Object.keys(a).some((k) => /^e\d/.test(k)) && unreachable.length === 0, `interim plan: no answer says the plan can't be checked (${unreachable.map(([k]) => k).join(", ")})`);
}
// the test entry's seams (web/cloud/sync/test-entry.ts) are not in production's bundle (the control: the
// test entry's own bundle has them)
{
  const testEntry = await Bun.build({ entrypoints: [join(here, "../sync/test-entry.ts")], outdir: mkdtempSync(join(tmpdir(), "no-test-entry-")), target: "browser", format: "esm", external: ["cloudflare:workers"] });
  const t = readFileSync(testEntry.outputs[0].path, "utf8");
  for (const seam of ["/__test/", "testPark", "testThrowAt", "testProbeAbort", "testFailPurge"]) {
    ok(!prod.text.includes(seam), `production's bundle has no test seam ${JSON.stringify(seam)}`);
    ok(t.includes(seam), `(control) the test entry's bundle has ${JSON.stringify(seam)}`);
  }
}
// the config's own selection: the worker the config gives production's mode (none, or
// "production") has src/prod.ts as its entry, the one bundled and run above, sync's and connected computers' bindings
// on production's own objects and namespaces, no test, probe or dev binding, the host relay's, the cloud volumes', and exactly their six classes; dev's mode has src/dev.ts
// (the control).  The two entries are loaded as markers: which one the config picks
// is all this needs (evaluated last: the runtime plugin is this process's own, the bundles above are already built)
Bun.plugin({ name: "entry-marker", setup(b) {
  b.onLoad({ filter: /[\\/]web[\\/]cloud[\\/]site[\\/]src[\\/](index|dev|prod)\.ts$/ }, (a) => ({ contents: `export const __entry = ${JSON.stringify(a.path.match(/(index|dev|prod)\.ts$/)[1])};`, loader: "ts" }));
} });
const config = (await import(join(here, "cloudflare.config.ts"))).default;
// (production has sharing (Oct 25), sync (Nov 1), active users' ACTIVE_LIMIT (phase 1), connected computers, the host relay, Linux in a tab (its origin and its relay) and My files' cloud volumes: exactly these bindings, and none of dev's, the probe's or the tests')
const PROD_BINDINGS = ["ACTIVE_LIMIT", "ADMIN_ACCOUNTS", "ASSETS", "AUTH_ENV", "AUTH_ORIGIN", "AUTH_PROVIDER", "CLOUD_BUCKET", "CLOUD_BUCKET_NAME", "CLOUD_VOLUMES", "ENGINES", "FILES_ORIGIN", "HOST_RELAY", "HOST_RELAY_ACCOUNTS", "HOST_RELAY_ACCOUNTS_PRIVATE", "HOST_RELAY_PREAUTH", "HOST_RELAY_REG", "LINUX_ASSET_HMAC", "LINUX_ORIGIN", "REFRESH_KEYS", "RELAY_ACCOUNTS", "RELAY_HMAC", "RELAY_LIMIT", "RELAY_URL", "REMOTE_ACCOUNT", "REMOTE_ACCOUNTS", "REMOTE_CHAL_KEY", "REMOTE_PREAUTH", "REMOTE_RELAY", "SESSION_KEY", "SHARE_BUCKET", "SHARE_DB", "SIGNER_ORIGIN", "SITE_ORIGIN", "SYNC_ACCOUNT", "SYNC_ACCOUNTS", "SYNC_ACCOUNT_INGRESS", "SYNC_ADMIT", "SYNC_DOC", "SYNC_EMAILS", "SYNC_INGRESS_IP", "SYNC_LAPSED_DELETES", "SYNC_PREAUTH", "SYNC_URL_KEY", "SYNC_VOLUME", "WORKOS_API_KEY", "WORKOS_CLIENT_ID", "WORKOS_ISSUER"];
const FORBIDDEN = /^(SYNC_TEST_|SYNC_DOC_PROBE$|SHARE_DEV$|DEV_AUTH_TOKEN$|CF_VERSION_METADATA$|REMOTE_TIERS$|REMOTE_CHAL_DERIVE$)/;
const DEV_NAMESPACES = ["4101", "4102", "4103", "4104", "4105", "4106", "4107", "4108", "4109", "4110", "4111", "4112", "4113"];
const PROD_D1 = "45ab1876-8005-4aeb-a6bb-dce86856eb2f";
const val = (b) => JSON.stringify(b ?? null);
// (the reviewed production allow-list's hash: see its row below)
const PROD_ACCOUNTS_SHA256 = "2f63376fe9a48c9a8b046ecdb701d08f5485e1e7217dc44c7bbf7df6c02368df";
const hashOf = (t) => new Bun.CryptoHasher("sha256").update(t).digest("hex");
for (const mode of [undefined, "production"]) {
  const w = config.worker({ mode });
  const bound = Object.keys(w.env ?? {}).sort();
  ok(w.entrypoint?.__entry === "prod" && w.name === "sagebrush-site" && !bound.some((k) => FORBIDDEN.test(k)) && JSON.stringify(Object.keys(w.exports ?? {}).sort()) === '["HostRelay","RemoteAccount","RemoteRelay","SyncAccount","SyncDoc","SyncVolume"]', `the config's production worker (mode ${JSON.stringify(mode)}): entry src/prod.ts, no test, probe or dev binding, sync's, connected computers' and the host relay's five classes only [${Object.keys(w.exports ?? {})}]`);
  ok(["SyncAccount", "SyncDoc", "SyncVolume", "RemoteRelay", "RemoteAccount", "HostRelay"].every((c) => val(w.exports?.[c]).includes('"storage":"sqlite"')), `production's six classes are SQLite Durable Objects, declared by the exports (no migrations block: the CLI derives the classes from them, as DEV's) (${val(w.exports)})`);
  // (sync's objects are production's own Worker's, its limits in namespaces of its own, its secrets secrets)
  ok(val(w.env?.SYNC_ACCOUNT).includes('"sagebrush-site"') && val(w.env?.SYNC_DOC).includes('"sagebrush-site"') && !val(w.env?.SYNC_ACCOUNT).includes("-dev") && !val(w.env?.SYNC_DOC).includes("-dev"), `production's sync objects are sagebrush-site's (${val(w.env?.SYNC_ACCOUNT)}, ${val(w.env?.SYNC_DOC)})`);
  ok(["SYNC_INGRESS_IP", "SYNC_PREAUTH", "SYNC_ACCOUNT_INGRESS", "ACTIVE_LIMIT"].every((k) => !DEV_NAMESPACES.some((n) => val(w.env?.[k]).includes(`"${n}"`))), `production's sync and active-users limits are in namespaces of its own, never DEV's (${val(w.env?.SYNC_INGRESS_IP)}, ${val(w.env?.SYNC_PREAUTH)}, ${val(w.env?.SYNC_ACCOUNT_INGRESS)}, ${val(w.env?.SYNC_ADMIN_LIMIT)}, ${val(w.env?.ACTIVE_LIMIT)})`);
  ok(["SYNC_ACCOUNTS", "SYNC_URL_KEY", "SYNC_EMAILS"].every((k) => val(w.env?.[k]) === val(w.env?.SESSION_KEY)), "production's sync secrets (the interim plan's list too) are secret bindings, like SESSION_KEY: no value in the config");
  // (who may ask to sync: every signed-in account (sagebrush#4142); only a plan, from SYNC_EMAILS or a class, gives sync)
  ok(val(w.env?.SYNC_ADMIT).includes('"all"') && val(w.env?.SYNC_ADMIT) !== val(w.env?.SESSION_KEY), `production's SYNC_ADMIT is the reviewed text "all" (${val(w.env?.SYNC_ADMIT)})`);
  // (nobody's synced data is deleted by a clock after a plan ends: off by a written "0", here and on DEV)
  const off = [w, config.worker({ mode: "dev" })].map((x) => val(x.env?.SYNC_LAPSED_DELETES));
  ok(off.every((x) => x.includes('"0"') && !x.includes('"1"')), `SYNC_LAPSED_DELETES is the text "0" on production and on DEV (${off})`);
  // (a document's history can be cleared in tests only: no deployment names that switch)
  ok([w, config.worker({ mode: "dev" })].every((x) => !("SYNC_TEST_CLEAR_HISTORY" in (x.env ?? {}))), "SYNC_TEST_CLEAR_HISTORY is set on neither production nor DEV");
  // (sign-in with WorkOS, production, as DEV's: its client id, issuer and API key and the refresh-token keys secrets, like
  // SESSION_KEY; nothing of CoCalc's bound: no origin, client secret, purge key or plan key)
  ok(val(w.env?.AUTH_PROVIDER).includes('"workos"') && val(w.env?.AUTH_ENV).includes('"prod"') && val(w.env?.AUTH_ORIGIN).includes('"https://sagebrush.space"') && !val(w.env?.AUTH_ORIGIN).includes("dev."), `production signs in with WorkOS, its own environment and origin (${val(w.env?.AUTH_PROVIDER)}, ${val(w.env?.AUTH_ENV)}, ${val(w.env?.AUTH_ORIGIN)})`);
  ok(["WORKOS_CLIENT_ID", "WORKOS_ISSUER", "WORKOS_API_KEY", "REFRESH_KEYS"].every((k) => k in (w.env ?? {}) && val(w.env?.[k]) === val(w.env?.SESSION_KEY)), "production's WorkOS settings and refresh-token keys are secret bindings, like SESSION_KEY: no value in the config");
  ok(["COCALC_ORIGIN", "COCALC_CLIENT_SECRET", "PURGE_KEY", "LIMITS_KEY"].every((k) => !(k in (w.env ?? {}))), `production binds nothing of CoCalc's: no COCALC_ORIGIN, COCALC_CLIENT_SECRET, PURGE_KEY or LIMITS_KEY [${bound}]`);
  // (My files' cloud volumes: production's own bucket and object, never DEV's, and the bucket requests are signed for is
  // that one.  Whose they are, and the bucket's token, are set on the Worker by hand: in no config, so unset is nobody.
  // The notebook page's encrypted sync is DEV's, not turned on with them)
  ok(val(w.env?.CLOUD_BUCKET).includes('"sagebrush-cloud"') && val(w.env?.CLOUD_BUCKET_NAME).includes('"sagebrush-cloud"') && val(w.env?.CLOUD_VOLUMES).includes('"1"'), `production's cloud volumes are in its own bucket (${val(w.env?.CLOUD_BUCKET)}, ${val(w.env?.CLOUD_BUCKET_NAME)}, ${val(w.env?.CLOUD_VOLUMES)})`);
  ok(val(w.env?.SYNC_VOLUME).includes('"sagebrush-site"') && val(w.env?.SYNC_VOLUME).includes('"SyncVolume"') && !val(w.env?.SYNC_VOLUME).includes("-dev"), `production's volume objects are sagebrush-site's (${val(w.env?.SYNC_VOLUME)})`);
  ok(["CLOUD_ACCOUNTS", "R2_ACCOUNT_ID", "R2_PARENT_ACCESS_KEY_ID", "R2_PARENT_SECRET_ACCESS_KEY", "SYNC_E2E", "CLOUD_DELETES", "CLOUD_CLI"].every((k) => !(k in (w.env ?? {}))), "the config binds no list of whose they are, no token, no encrypted sync for the notebook page, no deletes and no command line's way in");
  // (connected computers: production's own objects and limit namespace; the challenge key a secret, like SESSION_KEY;
  // the allow-list a value with no synthetic account)
  ok(val(w.env?.REMOTE_RELAY).includes('"sagebrush-site"') && val(w.env?.REMOTE_ACCOUNT).includes('"sagebrush-site"') && !val(w.env?.REMOTE_RELAY).includes("-dev") && !val(w.env?.REMOTE_ACCOUNT).includes("-dev"), `production's remotes objects are sagebrush-site's (${val(w.env?.REMOTE_RELAY)}, ${val(w.env?.REMOTE_ACCOUNT)})`);
  ok(!DEV_NAMESPACES.some((n) => val(w.env?.REMOTE_PREAUTH).includes(`"${n}"`)) && /"42\d\d"/.test(val(w.env?.REMOTE_PREAUTH)), `production's remotes limit is in a namespace of its own (${val(w.env?.REMOTE_PREAUTH)})`);
  // (Linux in a tab: its keys and its list of accounts are secrets, its limit and its addresses production's own)
  ok(["RELAY_HMAC", "RELAY_ACCOUNTS", "LINUX_ASSET_HMAC"].every((k) => k in (w.env ?? {}) && val(w.env?.[k]) === val(w.env?.SESSION_KEY)), "production's relay key, its accounts and the Linux asset key are secret bindings, like SESSION_KEY: no value in the config");
  ok(val(w.env?.RELAY_LIMIT) === val({ type: "rate-limit", namespace: "4212", simple: { limit: 10, period: 60 } }) && val(w.env?.RELAY_URL).includes('"wss://relay.sagebrush.space"') && val(w.env?.LINUX_ORIGIN).includes('"https://linux.sagebrush.space"'), `production's relay limit is 10 tokens a minute in namespace 4212, and its relay and Linux origin are production's (${val(w.env?.RELAY_LIMIT)}, ${val(w.env?.RELAY_URL)}, ${val(w.env?.LINUX_ORIGIN)})`);
  ok(val(w.env?.REMOTE_CHAL_KEY) === val(w.env?.SESSION_KEY), "production's challenge key is a secret binding, like SESSION_KEY: no value in the config");
  ok(!val(w.env?.REMOTE_ACCOUNTS).includes("5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5"), `production's allow-list has no synthetic account (${val(w.env?.REMOTE_ACCOUNTS)})`);
  // (who may connect a computer on production is a reviewed decision, pinned here by its hash: the account ids the
  // binding holds, sorted and comma-joined.  Adding, removing or changing an account fails this row, so the change
  // comes with a reviewed edit of this constant.  Today: exactly one account, until connected computers are tested.)
  const prodIds = (val(w.env?.REMOTE_ACCOUNTS).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? []).sort();
  ok(prodIds.length === 1 && hashOf(prodIds.join(",")) === PROD_ACCOUNTS_SHA256, `production's allow-list is exactly the reviewed one (${prodIds.length} account(s), sha256 ${hashOf(prodIds.join(",")).slice(0, 12)}…)`);
  // (who may see /admin: exactly that same one account, the owner's)
  ok(val(w.env?.ADMIN_ACCOUNTS) === val(w.env?.REMOTE_ACCOUNTS), `production's admin is exactly the reviewed account (${val(w.env?.ADMIN_ACCOUNTS)})`);
  // (the host relay: production's own objects and limit namespaces; who may use it a secret, like SESSION_KEY)
  ok(val(w.env?.HOST_RELAY).includes('"sagebrush-site"') && !val(w.env?.HOST_RELAY).includes("-dev"), `production's host relay objects are sagebrush-site's (${val(w.env?.HOST_RELAY)})`);
  ok(["HOST_RELAY_PREAUTH", "HOST_RELAY_REG"].every((k) => /"42\d\d"/.test(val(w.env?.[k])) && !DEV_NAMESPACES.some((n) => val(w.env?.[k]).includes(`"${n}"`))), `production's host relay limits are in namespaces of its own (${val(w.env?.HOST_RELAY_PREAUTH)}, ${val(w.env?.HOST_RELAY_REG)})`);
  ok(val(w.env?.HOST_RELAY_ACCOUNTS_PRIVATE) === val(w.env?.SESSION_KEY) && /"value":""/.test(val(w.env?.HOST_RELAY_ACCOUNTS)) && !("HOST_RELAY_ADMIT" in (w.env ?? {})), "production's list of who may use the host relay is a secret binding, the list in the config names nobody, and nothing lets everyone in");
  ok(JSON.stringify(bound) === JSON.stringify(PROD_BINDINGS), `the config's production worker (mode ${JSON.stringify(mode)}): exactly the reviewed bindings [${bound}]`);
  ok(val(w.env?.FILES_ORIGIN).includes('"https://files.cocalcusercontent.com"') && val(w.env?.SHARE_DB).includes(PROD_D1) && val(w.env?.SHARE_DB).includes('"sagebrush-share"') && val(w.env?.SHARE_BUCKET).includes('"sagebrush-share"'), `production's sharing is production's: files at files.cocalcusercontent.com, D1 and R2 sagebrush-share (${val(w.env?.SHARE_DB)})`);
  ok(!val(w.env?.SHARE_DB).includes("-dev") && !val(w.env?.SHARE_BUCKET).includes("-dev") && !val(w.env?.FILES_ORIGIN).includes(".dev"), "production's storage and files origin are never DEV's");
  ok(val(w.env?.SITE_ORIGIN).includes('"https://sagebrush.space"') && !val(w.env?.SITE_ORIGIN).includes("dev."), `production's canonical site origin is https://sagebrush.space (${val(w.env?.SITE_ORIGIN)})`);
  // (the signer origin SignerGate serves, production's keys Worker's: never DEV's keys-dev)
  ok(val(w.env?.SIGNER_ORIGIN).includes('"https://keys.sagebrush.space"') && !val(w.env?.SIGNER_ORIGIN).includes("keys-dev"), `production's signer origin is https://keys.sagebrush.space (${val(w.env?.SIGNER_ORIGIN)})`);
  ok((w.triggers ?? []).length === 1, `production has sharing's daily scheduled job (${val(w.triggers)})`);
}
// the files Worker: production serves sharing, from production's bucket and database, and sync's signed reads for
// https://sagebrush.space only, in a rate-limit namespace of its own
{
  Bun.plugin({ name: "files-entry-marker", setup(b) {
    b.onLoad({ filter: /[\\/]web[\\/]cloud[\\/]files[\\/]src[\\/](index|dev|prod)\.ts$/ }, (a) => ({ contents: `export const __entry = ${JSON.stringify(a.path.match(/(index|dev|prod)\.ts$/)[1])};`, loader: "ts" }));
  } });
  // (CI installs web/cloud/site's packages only: a copy of the files config, beside it so its own imports resolve, with its
  // cf/config resolved from web/cloud/site's install; removed after)
  const filesCfg = join(here, "../files/cloudflare.config.ts"), copy = join(here, "../files/.cloudflare.config.test-copy.ts");
  writeFileSync(copy, readFileSync(filesCfg, "utf8").replace('from "cf/config"', `from ${JSON.stringify(Bun.resolveSync("cf/config", here))}`));
  let files;
  try {
    files = (await import(copy)).default;
  } finally {
    rmSync(copy, { force: true });
  }
  for (const mode of [undefined, "production"]) {
    const w = files.worker({ mode });
    const bound = Object.keys(w.env ?? {}).sort();
    ok(w.entrypoint?.__entry === "prod" && w.name === "sagebrush-files" && JSON.stringify(bound) === '["SHARE_BUCKET","SHARE_DB","SYNC_FILES_LIMIT","SYNC_SITE_ORIGIN","SYNC_URL_KEY"]' && JSON.stringify(w.domains) === '["files.cocalcusercontent.com"]', `the files Worker in production (mode ${JSON.stringify(mode)}): entry src/prod.ts, sharing's and sync's bindings [${bound}], on files.cocalcusercontent.com`);
    ok(val(w.env?.SYNC_SITE_ORIGIN).includes('"https://sagebrush.space"') && !val(w.env?.SYNC_SITE_ORIGIN).includes("dev.") && !DEV_NAMESPACES.some((n) => val(w.env?.SYNC_FILES_LIMIT).includes(`"${n}"`)), `…its sync reads for https://sagebrush.space only, its limit in a namespace of its own (${val(w.env?.SYNC_SITE_ORIGIN)}, ${val(w.env?.SYNC_FILES_LIMIT)})`);
    ok(val(w.env?.SHARE_DB).includes(PROD_D1) && val(w.env?.SHARE_BUCKET).includes('"sagebrush-share"') && !val(w.env).includes("-dev"), "…from production's database and bucket, the site's");
  }
  const d = files.worker({ mode: "dev" });
  ok(d.entrypoint?.__entry === "dev" && "SYNC_URL_KEY" in (d.env ?? {}), "(control) the files Worker on dev: entry src/dev.ts, with sync's SYNC_URL_KEY");
}
{
  const w = config.worker({ mode: "dev" });
  ok(w.entrypoint?.__entry === "dev" && "SYNC_TEST_ACCOUNTS" in (w.env ?? {}), "(control) the config's dev worker: entry src/dev.ts, with SYNC_TEST_ACCOUNTS");
}
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
