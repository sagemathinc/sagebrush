// ci: none (the My files suites' rig: test-my-files-used.mjs and the like)
// My files (web/workspace/my-files.ts) in headless Chromiums, each its own profile and session of one account, against the
// real /api/cloud/v1 in Miniflare (test-harness.mjs startCloud). Two pages:
//   - a bare one (`bare`): the workspace and My files, no Agents page: `boot()` opens My files, `put`, `get`, `settled`;
//   - the built Agents page (`built`): web/dist, its Cloud chunk built with keys of the tests' (my-files-test-keys.mjs).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { TEST_KEYS } from "./my-files-test-keys.mjs";
import { WASM_NAME } from "./cloud-core-pick.mjs";
import { device, deviceOrigin, open } from "../../workspace/cloud-devices.mjs";

const here = dirname(fileURLToPath(import.meta.url)), ws = join(here, "../../workspace"), DIST = join(here, "../../dist");
const J = JSON.stringify;
export const PASS = "correct horse battery staple, more of my files";

/** ok(cond, what, detail) and done(): what a suite prints, and its exit. */
export function checks() {
  let count = 0, failures = 0;
  return {
    ok(c, msg, detail) {
      count++;
      console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 700) : ""));
      if (!c) failures++;
    },
    done() {
      console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
      process.exit(failures ? 1 : 0);
    },
  };
}

/** `more`: [file (from web/workspace), names] the page has too, in `m`. */
function barePage(account, more = []) {
  const wasm = join(here, "../../../wasm", WASM_NAME);
  const dir = mkdtempSync(join(tmpdir(), "sb-my-files-rig-"));
  writeFileSync(join(dir, "entry.ts"), [["api.ts", "Workspace"], ["cloud-client.ts", "CloudClient"], ["my-files.ts", "MyFiles, MY_FILES, NeedsKeys"], ["cloud-volume.ts", "VolumeSync"],
    ["../sync-protocol/protocol.ts", "accountHash"], ["location-browser.ts", "browserLocation"], ["size-words.ts", "sizeWords"], ["paths.ts", "TRASH"], ...more].map(([f, names]) => `export ${names[0] === "*" ? names : `{ ${names} }`} from ${J(join(ws, f))};`).join("\n")
    + `\nexport * as signedIn from ${J(join(ws, "signed-in.ts"))};\nexport * as coreModule from ${J(join(ws, existsSync(wasm) ? "cloud-core-wasm.ts" : "cloud-core-mock.ts"))};`);
  const js = execFileSync("bun", ["build", join(dir, "entry.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
  rmSync(dir, { recursive: true, force: true });
  const body = `<!doctype html><title>my files</title><script type="module">
import * as m from "/m.js";
window.m = m;
const core = m.coreModule.wasmCore ?? m.coreModule.mockCore ?? m.coreModule.core ?? m.coreModule.default;
Object.assign(m.MY_FILES, { pullMs: 1500, pullUpMs: 100, settleMs: 100, countMs: 50, requestMs: 8000, retryMs: 300 });
${TEST_KEYS}
const enc = new TextEncoder(), dec = new TextDecoder();
window.requests = [];
const fetch0 = window.fetch;
window.fetch = (u, i) => { window.requests.push((i?.method ?? "GET") + " " + String(u)); return fetch0(u, i); };
window.boot = async (device) => {
  giveKey(${J(PASS)});
  window.ws ??= await m.Workspace.open({ name: "mf-ws", mainName: "mf-main" });
  await m.signedIn.setSignedInHere(${J(account)});
  window.mf = new m.MyFiles({ ws, account: ${J(account)}, core, device, keys: testKeys(${J(account)}, core) });
  await mf.start();
  return true;
};
window.settled = () => mf.view.holder && mf.view.state === "saved" && mf.view.pending === 0;
window.put = async (p, text) => { await ws.putFile(p, enc.encode(text)); return true; };
window.get = async (p) => { try { const r = await ws.read(p); return r.entry.kind === "file" ? dec.decode(r.content) : r.content.cells.map((c) => c.code); } catch { return null; } };
window.ready = true;
</script>`;
  const pages = { "/": { type: "text/html", body }, "/m.js": { type: "text/javascript", body: js } };
  if (more.length) pages["/sagebrush-tt.js"] = { type: "text/javascript", body: execFileSync("bun", ["build", join(ws, "../timetravel/view.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 }) };
  if (more.some(([, names]) => names === "* as hist")) pages["/sagebrush-history.js"] = { type: "text/javascript", body: `import { hist } from "/m.js";\nexport const { NotebookHistory } = hist;` };
  if (existsSync(wasm)) pages[`/wasm/${WASM_NAME}`] = { type: "application/wasm", body: readFileSync(wasm) };
  return pages;
}

/** The built page's Cloud chunk as web/build.ts makes it, but for what opens My files. */
function cloudChunk() {
  const dir = mkdtempSync(join(tmpdir(), "sb-my-files-rig-"));
  const from = (f, names) => `import { ${names} } from ${J(join(ws, f))};`;
  const keys = [from("cloud-client.ts", "CloudClient"), from("cloud-volume.ts", "VolumeSync"), from("my-files.ts", "NeedsKeys"), from("../sync-protocol/protocol.ts", "accountHash"),
    "const m = { CloudClient, VolumeSync, NeedsKeys, accountHash };", TEST_KEYS,
    // (what the page asks of the real ones besides: this browser as one of the account's, which none here is)
    `export const wantsSignIn = (e) => ["sign_in", "fresh_auth_required"].includes(e?.code);
export class DriveKeys {
  current = null; unfinished = null;
  constructor(o) { Object.assign(this, window.testKeys(o.account, o.core)); }
  onChange() { return () => {}; }
  async device() { return null; }
  async devices() { return []; }
  async undecided() { return false; }
  async undecide() {} async codeSaved() {} async finish() {}
}`].join("\n");
  const define = { __SB_CLOUD_CORE_HASH__: J(createHash("sha256").update(readFileSync(join(DIST, "sagebrush-cloud-core.wasm"))).digest("hex")) };
  writeFileSync(join(dir, "build.ts"), `const r = await Bun.build({ entrypoints: [${J(join(ws, "cloud-boot.ts"))}], target: "browser", format: "esm", define: ${J(define)},
    plugins: [{ name: "test keys", setup(b) { b.onLoad({ filter: /my-files-keys\\.ts$/ }, () => ({ contents: ${J(keys)}, loader: "ts" })); } }] });
  if (!r.success) throw new Error(r.logs.join("\\n"));
  await Bun.write(${J(join(dir, "cloud.js"))}, await r.outputs[0].text());`);
  execFileSync("bun", [join(dir, "build.ts")], { stdio: ["ignore", "ignore", "inherit"] });
  const body = readFileSync(join(dir, "cloud.js"));
  rmSync(dir, { recursive: true, force: true });
  return { type: "text/javascript", body };
}

/** The tree's place for this browser's files, as an expression: its name, its line, what it takes. */
export const PLACE = `(() => { const row = document.querySelector('#side-files-body .ft-place[data-place="browser"]'); const t = (c) => row?.querySelector(c)?.textContent ?? ""; return row ? { label: t(".ft-name"), line: t(".ft-status") || (row.querySelector(".ft-dot")?.title ?? ""), used: t(".ft-root"), usedTitle: row.querySelector(".ft-root")?.title ?? "" } : null; })()`;

/** `n` devices of one account on the bare page, or the built one: { h, bucket, tab(i), origins, close() }. */
export async function rig({ account, n = 2, built = false, more = {}, code = [] }) {
  if (built && !(existsSync(join(DIST, "agents", "agents.js")) && existsSync(join(DIST, "sagebrush-cloud.js")))) throw new Error("web/dist has no built Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first");
  const pages = built ? { "/sagebrush-cloud.js": cloudChunk() } : barePage(account, code);
  const h = await startCloud({ accounts: [account], cloud: true, ...more });
  const devices = [], origins = [];
  const close = async () => {
    for (const d of devices) await d.close().catch(() => {});
    for (const o of origins) await o.close().catch(() => {});
    await h.stop();
  };
  try {
    for (let i = 0; i < n; i++) {
      origins.push(await deviceOrigin({ target: h.url, cookie: await h.signIn(account), pages, ...(built ? { files: DIST, isolated: true } : {}) }));
      const d = await device(), tab = d.tab.bind(d);
      // (web/workspace/tt-on.ts)
      d.tab = async (...a) => { const P = await tab(...a); if (globalThis.sbHistories) await P.send("Page.addScriptToEvaluateOnNewDocument", { source: "globalThis.sbHistories = true" }); return P; };
      devices.push(d);
    }
    const bucket = await h.mf.getR2Bucket("CLOUD_BUCKET", "sync");
    return {
      h, bucket, origins, devices, close,
      async tab(i) {
        const P = await devices[i].tab();
        if (!built) { await open(P, origins[i].origin + "/"); return P; }
        await P.send("Page.navigate", { url: origins[i].origin + "/agents/?ui=next&chat&speed=20" });
        await P.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000);
        await P.ev(`(localStorage.setItem("test-my-files-key", ${J(PASS)}), true)`);
        await P.until(`(${PLACE})?.label === "My files" && (${PLACE}).line === "saved"`, 40000);
        return P;
      },
      /** what a volume's objects take in the bucket */
      async stored(vid) {
        let n = 0;
        for (let cursor; ; ) {
          const l = await bucket.list({ prefix: `v/${vid}/`, cursor });
          for (const o of l.objects) n += o.size;
          if (!l.truncated) return n;
          cursor = l.cursor;
        }
      },
    };
  } catch (e) { await close(); throw e; }
}
