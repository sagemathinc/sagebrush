// ci: none (shared by the suites about a host's updates; not shipped)
// An assembled host (host/src/main.ts) with its real updater and admin (host/src/release), installed in a folder of the
// test's own at 0.1.3; its service is this file, which starts whatever bin/current is when the host exits. Its releases
// are signed here (`release`), in a folder served to it; and the site its page is on.
import "../own-home.mjs";
import { createHash, generateKeyPairSync } from "node:crypto";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/src/main.ts";
import { exeOf, FORMAT, layout, linkVersion, markHealthy, platformKey, signManifest, startFailed, startupCheck, switchTo } from "../../host/src/release/upgrade.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { tempHome } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
let server;
export const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;

// ---- the release folder
const keys = () => { const { privateKey, publicKey } = generateKeyPairSync("ed25519"); return { privateKey, raw: Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url").toString("base64") }; };
const K = keys(), R = keys();
/** …another's, which this host doesn't take */
export const OTHER = keys(), DAY = 86_400_000;
let files = {}, away = false, down = 300, ended = false;
/** `away`: its folder doesn't answer. `down`: how long the host is away as it starts again, in ms. */
export function set(o) { ({ away = away, down = down } = o); }
const releases = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => { const n = new URL(r.url).pathname.slice(1); return away ? new Response("no", { status: 503 }) : n in files ? new Response(files[n]) : new Response("no", { status: 404 }); } });
/** The version there is now. */
export function release(version, { key = K, until = Date.now() + 30 * DAY, served } = {}) {
  const exe = Buffer.from(`#!/bin/sh\necho ${version}\n`), name = `sagebrush-host-${platformKey()}`, iso = (t) => new Date(t).toISOString();
  const m = Buffer.from(JSON.stringify({ format: FORMAT, channel: "dev", version, created: iso(until - 40 * DAY), valid_until: iso(until), files: { [platformKey()]: { name, sha256: createHash("sha256").update(exe).digest("hex"), size: exe.length } } }));
  files = { "manifest.json": m, "manifest.sig": signManifest(m, key.privateKey), [name]: served ?? exe };
}

// ---- the host, and its service
export const home = tempHome("sb-agents-hostupd-"), dir = join(home, ".sagebrush-host");
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_HOLD = join(home, "hold");
/** Its agents' turns whose words say "hold on" (or `words`: only those then) run until they're let go. */
export const hold = (words = "hold on") => writeFileSync(process.env.STUB_HOLD, words), letGo = () => rmSync(process.env.STUB_HOLD, { force: true });
{ const v = "0.1.3"; mkdirSync(dirname(exeOf(dir, v)), { recursive: true, mode: 0o700 }); writeFileSync(exeOf(dir, v), "#!/bin/sh\n"); chmodSync(exeOf(dir, v), 0o755); switchTo(dir, v); }
/** the host as it runs now: another once it has started again */
export let H = null;
let port = 0;
/** versions that don't start, and why; and every start there was */
export const broken = new Map(), starts = [];
function boot() {
  if (ended) return;
  const v = linkVersion(layout(dir).current), s = startupCheck(dir, v);
  starts.push(`${v}${s.action === "rolled-back" ? " back" : ""}`);
  if (s.action === "rolled-back") { setTimeout(boot, 50); return; }
  if (broken.has(v)) { startFailed(dir, v, broken.get(v)); setTimeout(boot, 50); return; }
  H = startHost({
    dir, name: "lab box", home, work: join(home, "work"), port, origins: [site], site, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {},
    release: { version: v, updateUrl: `http://127.0.0.1:${releases.port}`, keys: { active: K.raw, recovery: R.raw }, channel: "dev", service: true, checkAfterMs: 3_600_000, exit: () => { const h = H; setTimeout(() => { try { h.stop(); } catch {} setTimeout(boot, down); }, 0); } },
  });
  port = H.transport.loopbackPort;
  markHealthy(dir, v);
}
// (the host's calls: `at` one of them, answered before the host sees it)
export const at = {};
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { return (await at[name]?.(raw)) ?? call0.call(this, name, raw, ctx); };
release("0.1.3");
boot();
/** All of it stopped. */
export function end() {
  ended = true;
  letGo();
  try { H?.stop(); } catch {}
  releases.stop(true);
  server?.kill("SIGKILL");
}
