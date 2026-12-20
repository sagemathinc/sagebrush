// ci: web-sync.10 order=48 chrome
// The cloud drive from two devices at once (plans/cloud-drive-interfaces.md §3; the drive's fault rows): two
// headless Chromiums (cloud-devices.mjs), each its own profile and its own session, on one account's volume, against the
// REAL /api/cloud/v1 in Miniflare (web/cloud/sync/test-harness.mjs's startCloud, cloud on). Each device reaches the
// Worker through its own origin (deviceOrigin: its cookie, the Worker's Origin).
//
// First the plumbing, with raw calls from the pages:
//   - each device's page gets its own token; a volume made on one is read on the other;
//   - a commit from one device is heard on the other's account socket (volume_head), through its origin;
//   - two devices committing from one base at once: one 200, one 409 with HEAD, and HEAD is the winner's.
// Then the fault rows (cloud-rows.mjs), through VolumeSync (cloud-volume.ts) over a real Workspace folder, with the
// core the first line names: a tab killed mid-push, two devices from one base, both editing one file, offline then
// reconnect, a stale HEAD, a corrupt or missing pack, an unreadable HEAD, and the volume gone. The core:
//   - CLOUD_CORE=<module> when set;
//   - else the Wasm core (cloud-core-wasm.ts) when wasm/sagebrush-cloud-core.wasm is its pin's bytes (node
//     scripts/wasm-fetch.mjs gets them; CI's web-sync job has them), or a local build under SAGEBRUSH_WASM_LOCAL=1;
//   - else the stand-in (cloud-core-mock.ts), outside CI only: under CI=true the pinned core is required.
// A missing module, a CLOUD_CORE naming nothing, or (under CI) no pinned core, fails the run.
//
//   CHROME=chromium node web/cloud/sync/test-cloud-two-tabs.mjs
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { loadPins, moduleState, runMode } from "../../../scripts/wasm-modules.mjs";
import { device, deviceOrigin, open } from "../../workspace/cloud-devices.mjs";
import { PAGE as ROWS_PAGE, pageEntry, runRows } from "../../workspace/cloud-rows.mjs";

const here = join(dirname(fileURLToPath(import.meta.url)), "../../workspace");

// The fault rows' core (the header), named on the run's first line
const WASM_NAME = "sagebrush-cloud-core.wasm";
const CORE = (() => {
  if (process.env.CLOUD_CORE) return { path: resolve(process.cwd(), process.env.CLOUD_CORE), label: `CLOUD_CORE=${process.env.CLOUD_CORE}` };
  const s = moduleState(WASM_NAME, loadPins()[WASM_NAME]);
  const wasm = { path: join(here, "cloud-core-wasm.ts") };
  if (s.state === "pinned") return { ...wasm, label: `the Wasm core, the pinned wasm/${WASM_NAME} (sha256 ${s.sha256.slice(0, 16)})` };
  if (s.state === "local" && runMode() === "local") return { ...wasm, label: `the Wasm core, a local build of wasm/${WASM_NAME} (sha256 ${s.sha256.slice(0, 16)}, SAGEBRUSH_WASM_LOCAL=1)` };
  const why = s.state === "missing" ? "missing (node scripts/wasm-fetch.mjs gets it)" : `${s.state}, not its pin (node scripts/wasm-fetch.mjs --force)`;
  if (process.env.CI === "true") return { path: null, label: `none: under CI the pinned core is required, and wasm/${WASM_NAME} is ${why}` };
  return { path: join(here, "cloud-core-mock.ts"), label: `the stand-in (cloud-core-mock.ts): wasm/${WASM_NAME} is ${why}` };
})();
console.log(`cloud core for the fault rows: ${CORE.label}`);

const A = "c1c1c1c1-0003-4c1c-8c1c-c1c1c1c1c103";
let failures = 0, count = 0;
const ok = (c, msg, detail) => {
  count++;
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""));
  if (!c) failures++;
};

// The page: a token for this device, a JSON call, a staged PUT (its name is its SHA-256), and the account socket.
const PAGE = `<!doctype html><title>cloud two tabs</title><script type="module">
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
window.sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
let token = null;
window.api = async (method, path, json) => {
  token ??= (await (await fetch("/api/cloud/v1/token")).json()).token;
  const r = await fetch("/api/cloud/v1/" + path, { method, headers: { authorization: "Bearer " + token, ...(json !== undefined ? { "content-type": "application/json" } : {}) }, ...(json !== undefined ? { body: JSON.stringify(json) } : {}) });
  let body = null;
  try { body = await r.json(); } catch {}
  return { status: r.status, body };
};
window.stage = async (vid, push, text) => {
  const name = await sha(text);
  const r = await fetch("/api/cloud/v1/volumes/" + vid + "/pushes/" + push + "/objects/" + name, { method: "PUT", headers: { authorization: "Bearer " + token }, body: new TextEncoder().encode(text) });
  return { status: r.status, name };
};
window.heard = [];
window.listen = (device) => new Promise((resolve, reject) => {
  const ws = new WebSocket(location.origin.replace(/^http/, "ws") + "/api/sync/v1/account");
  ws.onopen = () => ws.send(JSON.stringify({ t: "hello", v: 3, device, name: device, index_after: 0 }));
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === "welcome") resolve("welcome"); if (m.t === "error") reject(new Error(JSON.stringify(m))); if (m.t === "volume_head") heard.push(m); };
  ws.onerror = () => reject(new Error("socket error"));
});
window.ready = true;
</script>`;

const h = await startCloud({ accounts: [A], cloud: true });
const devices = [], origins = [];
try {
  const cookies = [await h.signIn(A), await h.signIn(A)];
  if ((await h.enable(cookies[0])).status !== 200) throw new Error("sync couldn't be enabled for the account");
  for (const cookie of cookies) origins.push(await deviceOrigin({ target: h.url, cookie, pages: { "/": { type: "text/html", body: PAGE } } }));
  for (let i = 0; i < 2; i++) devices.push(await device());
  const [a, b] = await Promise.all(devices.map((d) => d.tab()));
  await open(a, origins[0].origin + "/");
  await open(b, origins[1].origin + "/");

  // ---- a volume made on one device is read on the other
  const made = await a.ev(`api("POST", "volumes", { sealed_meta: "sealed", config: btoa("config"), key_commitment: "kc" })`);
  const vid = made.body?.vid;
  ok(made.status === 201 && /^[a-z2-7]{26}$/.test(vid ?? ""), "device a makes a volume through its own origin", made);
  const head0 = await b.ev(`api("GET", "volumes/${vid}/head")`);
  ok(head0.status === 200 && head0.body.generation === 0, "device b reads its HEAD (generation 0) through its own origin", head0);

  // ---- a commit on a is heard on b's account socket
  ok((await b.ev(`listen("device-b")`)) === "welcome", "device b's account socket opens through its origin");
  const one = await a.ev(`(async () => {
    const p = (await api("POST", "volumes/${vid}/pushes", { base_generation: 0 })).body.push_id;
    const s = await stage("${vid}", p, "snapshot from a");
    const c = await api("POST", "volumes/${vid}/commit", { push_id: p, base_generation: 0, snapshot: s.name, index: [], packs: [], locator: null, declared_bytes: 1, on_conflict: "reject" });
    return { staged: s.status, commit: c.status, generation: c.body?.generation, snapshot: s.name };
  })()`);
  ok(one.staged === 200 && one.commit === 200 && one.generation === 1, "device a stages and commits: generation 1", one);
  await b.until(`heard.some((m) => m.vid === ${JSON.stringify(vid)} && m.generation === 1)`);
  ok(true, "device b hears volume_head for generation 1 on its socket");

  // ---- both devices commit from generation 1 at once: one wins, the other gets 409 with HEAD
  const prep = (P, label) => P.ev(`(async () => {
    window.p = (await api("POST", "volumes/${vid}/pushes", { base_generation: 1 })).body.push_id;
    window.s = await stage("${vid}", p, "snapshot from ${label}");
    return s.status;
  })()`);
  ok((await prep(a, "a again")) === 200 && (await prep(b, "b")) === 200, "both devices stage a push on generation 1");
  const commitNow = (P) => P.ev(`api("POST", "volumes/${vid}/commit", { push_id: p, base_generation: 1, snapshot: s.name, index: [], packs: [], locator: null, declared_bytes: 1, on_conflict: "reject" }).then((r) => ({ ...r, snapshot: s.name }))`);
  const [ra, rb] = await Promise.all([commitNow(a), commitNow(b)]);
  const winner = ra.status === 200 ? ra : rb, loser = ra.status === 200 ? rb : ra;
  ok(winner.status === 200 && winner.body.generation === 2 && loser.status === 409 && loser.body?.head?.generation === 2,
    "two devices commit from one base at once: one 200 (generation 2), the other 409 with HEAD at 2", { ra, rb });
  const head2 = await b.ev(`api("GET", "volumes/${vid}/head")`);
  ok(head2.body.generation === 2 && head2.body.snapshot === winner.snapshot, "HEAD is the winner's snapshot", head2);

  // ---- the six fault rows, on VolumeSync (cloud-rows.mjs), once its modules exist
  const mods = { workspace: join(here, "api.ts"), client: join(here, "cloud-client.ts"), volume: join(here, "cloud-volume.ts"), ws: join(here, "cloud-volume-ws.ts"), core: CORE.path };
  const missing = Object.entries(mods).filter(([, p]) => p === null || !existsSync(p)).map(([k]) => k);
  // (every module is on the base: one missing, a CLOUD_CORE that names nothing, or no pinned core under CI, fails the
  // run, never skips the rows)
  ok(missing.length === 0, "the rows' modules are all there: " + (missing.join(", ") || "yes"));
  if (missing.length === 0) {
    const dir = mkdtempSync(join(tmpdir(), "sb-cloud-rows-"));
    writeFileSync(join(dir, "entry.ts"), pageEntry(mods));
    const js = execFileSync("bun", ["build", join(dir, "entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
    rmSync(dir, { recursive: true, force: true });
    const pages = { "/": { type: "text/html", body: ROWS_PAGE("/rows.js") }, "/rows.js": { type: "text/javascript", body: js } };
    // (the Wasm core fetches ../../wasm/sagebrush-cloud-core.wasm from the bundle's URL:
    // the device's origin serves the built file there; scripts/build-cloud-core.mjs makes it)
    const wasm = join(here, "../../wasm/sagebrush-cloud-core.wasm");
    if (!mods.core.endsWith("cloud-core-mock.ts") && existsSync(wasm)) pages["/wasm/sagebrush-cloud-core.wasm"] = { type: "application/wasm", body: readFileSync(wasm) };
    await runRows({ h, cookies: [await h.signIn(A), await h.signIn(A)], serve: (cookie) => deviceOrigin({ target: h.url, cookie, pages }), ok });
  }
} finally {
  for (const d of devices) await d.close().catch(() => {});
  for (const o of origins) await o.close().catch(() => {});
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
