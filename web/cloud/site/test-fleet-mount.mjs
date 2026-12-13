// ci: web-sync.11 order=60
// The fleet mounted in the site Worker (core's web/cloud/fleet, /api/fleet/v1/*): inert until its D1 is bound.
// - cloudflare.config.ts: the fleet's bindings come only from fleetBindings, which binds nothing while the mode's
//   FLEET_DB_ID is empty, and once it isn't, binds that mode's own database, audience and key id, with the seed and
//   the lease key id secrets (never values in this repository); DEV's id is committed (its database exists); PROD's stays empty until DEV's smoke test.
// - src/index.ts: the fleet branch is reached only for /api/fleet/v1/ paths and only with FLEET_DB bound, after the
//   remotes and before the engines, with the site's own session (shareSession), as core's fleet/worker.ts.
//
//   node web/cloud/site/test-fleet-mount.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (!cond) (failures++, console.log("FAIL", what));
};

// ---- the config
const cfg = readFileSync(join(here, "cloudflare.config.ts"), "utf8");
const idDecl = /const FLEET_DB_ID: \{ dev: string; prod: string \} = \{ dev: "([^"]*)", prod: "([^"]*)" \};/.exec(cfg);
ok(idDecl, "FLEET_DB_ID is declared once, as a literal of two strings");
// (DEV's database was created in the owner's Cloudflare turn, 2026-11-30: its id, not a secret; PROD's comes after
//  DEV's smoke test)
ok(idDecl && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(idDecl[1]), "DEV's FLEET_DB_ID is a D1 database id");
ok(idDecl && idDecl[2] === "", "PROD's FLEET_DB_ID is empty: nothing is bound in production before DEV's smoke test");
const setDecl = /const LEASE_KEY_SET: \{ dev: boolean; prod: boolean \} = \{ dev: (true|false), prod: (true|false) \};/.exec(cfg);
ok(setDecl, "LEASE_KEY_SET is declared once, as a literal of two booleans");
// (a deploy refuses a declared secret that has no value, auto-dev run 46485380320: the lease secrets are declared only
//  once the lease-seed command has set them, in the commit after it; DEV's has run, PROD's hasn't)
ok(setDecl && setDecl[1] === "true" && setDecl[2] === "false", "LEASE_KEY_SET: DEV's lease secrets are set and declared; PROD's are not");
const fnText = /const fleetBindings = \(dev: boolean\) => \{\n([\s\S]*?)\n\};\n/.exec(cfg);
ok(fnText, "fleetBindings is declared once");
ok((cfg.match(/FLEET_DB:|FLEET_AUD:|LEASE_KEY_ID:|LEASE_KEY_SEED:/g) ?? []).length === 4, "the four fleet bindings appear only inside fleetBindings");
ok(/\n {8}\.\.\.fleetBindings\(dev\),\n/.test(cfg), "both modes' env spread fleetBindings(dev)");
const stub = {
  d1: (o) => ({ kind: "d1", ...o }),
  text: (v) => ({ kind: "text", v }),
  secret: () => ({ kind: "secret" }),
};
const make = (ids, keys = { dev: false, prod: false }) => new Function("bindings", "FLEET_DB_ID", "LEASE_KEY_SET", `return (dev) => {\n${fnText[1]}\n};`)(stub, ids, keys);
const none = make({ dev: "", prod: "" });
ok(Object.keys(none(true)).length === 0 && Object.keys(none(false)).length === 0, "with empty ids, no fleet binding in either mode");
const set = make({ dev: "id-dev", prod: "id-prod" });
const d = set(true), p = set(false);
ok(d.FLEET_DB?.name === "sagebrush-fleet-dev" && d.FLEET_DB?.id === "id-dev", "dev binds sagebrush-fleet-dev by its own id");
ok(p.FLEET_DB?.name === "sagebrush-fleet" && p.FLEET_DB?.id === "id-prod", "production binds sagebrush-fleet by its own id");
ok(d.FLEET_AUD?.v === "https://dev.sagebrush.space" && p.FLEET_AUD?.v === "https://sagebrush.space", "each mode's audience is its own site");
ok(!("LEASE_KEY_ID" in d) && !("LEASE_KEY_SEED" in d) && !("LEASE_KEY_ID" in p) && !("LEASE_KEY_SEED" in p), "before the seed, no lease secret is declared in either mode (the lease and pairing routes answer 503)");
const keyed = make({ dev: "id-dev", prod: "id-prod" }, { dev: true, prod: false });
ok(keyed(true).LEASE_KEY_ID?.kind === "secret" && keyed(true).LEASE_KEY_SEED?.kind === "secret", "once DEV's are set, DEV declares the lease key id and seed, both secrets");
ok(!("LEASE_KEY_ID" in keyed(false)) && !("LEASE_KEY_SEED" in keyed(false)), "each mode's switch is its own: DEV's set doesn't declare PROD's");
ok(!/fleet-lease-/.test(cfg), "no fixed lease key id is committed (a core id is made with each seed)");
const devOnly = make({ dev: "id-dev", prod: "" });
ok(Object.keys(devOnly(false)).length === 0 && devOnly(true).FLEET_DB, "DEV can be bound alone (DEV first)");

// ---- the dispatch
const src = readFileSync(join(here, "src", "index.ts"), "utf8");
const at = (s) => src.indexOf(s);
const gate = 'if (url.pathname.startsWith("/api/fleet/v1/") && (env as FleetEnv).FLEET_DB) {';
ok(src.split(gate).length === 2, "one fleet branch, gated on the path prefix AND a bound FLEET_DB");
ok(/handleFleet\(request, env as FleetEnv, \{\}, shareSession\(env as FleetEnv, ctx\)\)/.test(src), "the fleet gets the site's own session (shareSession) and no test hooks");
ok(at("const remote = await handleRemote(") < at(gate) && at(gate) < at("const engine = await handleEngines("), "the fleet comes after the remotes and before the engines");
ok((src.match(/handleFleet\(/g) ?? []).length === 1, "handleFleet is called from one place");

console.log(`site fleet mount: ${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
