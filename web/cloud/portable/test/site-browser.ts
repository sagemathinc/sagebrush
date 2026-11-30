// The files origin's isolation in a real browser (a reviewer's primary witness, web/cloud/design r2 1a): headless Chromium signs in on
// http://site.localhost through the site's own forms (its cookie jar holds the real __Host- session cookie), then
// reaches the files origin, http://files.localhost, by navigation and by a credentialed fetch from the site's page.
// The files listener's own log shows what arrived: no Cookie header, ever.  And the reason hostnames, not ports, are
// the boundary: the site's hostname on the files port does carry the cookie (cookies aren't port-scoped), and is
// refused (421) before the files Worker sees anything.
//   CHROME=chromium bun web/cloud/portable/test/site-browser.ts <run dir>   (after web/build.ts)
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { PortableAssets } from "../assets";
import { buildAssetManifest } from "../asset-manifest";
import { bootstrap } from "../auth/store";
import { makeOtp, makeVerifier, normalizeOtp } from "../auth/password";

const dir = process.argv[2];
if (!dir) throw new Error("usage: site-browser.ts <run dir>");
rmSync(dir, { recursive: true, force: true });
for (const d of ["assets", "data", "state"]) mkdirSync(join(dir, d), { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};
writeFileSync(join(dir, "assets/index.html"), "<!doctype html><title>home</title><h1>home</h1>");
const free = () => {
  const l = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const p = l.port;
  l.stop(true);
  return p;
};
const port = free(), fport = free();
const origin = `http://site.localhost:${port}`, filesOrigin = `http://files.localhost:${fport}`;
const arrived: { host: string; cookie: string | null; path: string }[] = [];
const toWorker: { cookie: string | null }[] = [];
const s = await startSyncServer({
  port, dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket: new PortableDiskBucket(join(dir, "bucket")),
  auth: { mode: "builtin", origin },
  site: {
    origin, filesOrigin, assets: new PortableAssets(join(dir, "assets"), await buildAssetManifest(join(dir, "assets"))), engines: new PortableDiskBucket(join(dir, "engines")), filesPort: fport, dailyHourUtc: 24,
    onFilesArrival: (r) => arrived.push({ host: r.headers.get("host") ?? "", cookie: r.headers.get("cookie"), path: new URL(r.url).pathname }),
    onFilesRequest: (r) => toWorker.push({ cookie: r.headers.get("cookie") }),
  },
  vars: { SESSION_KEY: "site-browser", SYNC_URL_KEY: "u", DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 5 * 2 ** 30, max_file_bytes: 50 * 2 ** 20 }) },
});
const ADMIN = "admin@example.org", PW = "a long enough password!!";
const otp = makeOtp();
bootstrap(s.d1.db, ADMIN, (await makeVerifier(normalizeOtp(otp)))!);

// ---- Chromium over the DevTools protocol (as the sync client's browser tests drive it)
const profile = mkdtempSync(join(tmpdir(), "sb-br-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let code = 1;
try {
  let dport = 0;
  for (let i = 0; i < 300 && !dport; i++) {
    try {
      dport = Number(readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
    } catch {}
    if (!dport) await Bun.sleep(100);
  }
  let targets: { type: string; webSocketDebuggerUrl: string }[] = [];
  for (let i = 0; i < 300; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${dport}/json`)).json();
      if (targets.some((t) => t.type === "page")) break;
    } catch {}
    await Bun.sleep(100);
  }
  const ws = new WebSocket(targets.find((t) => t.type === "page")!.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map<number, (v: any) => void>();
  ws.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data));
    if (m.id && waiting.has(m.id)) {
      waiting.get(m.id)!(m.result ?? m.error);
      waiting.delete(m.id);
    }
  };
  const send = (method: string, params: Record<string, unknown> = {}) => new Promise<any>((r) => {
    const id = ++n;
    waiting.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async (expression: string) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  const go = async (url: string) => {
    await send("Page.navigate", { url });
    for (let i = 0; i < 100; i++) {
      if ((await ev("document.readyState")) === "complete" && (await ev("location.href")) !== "about:blank") break;
      await Bun.sleep(50);
    }
  };
  const submit = async (fields: Record<string, string>) => {
    await ev(`(() => { const f = document.querySelector("form"); ${Object.entries(fields).map(([k, v]) => `f.querySelector('[name=${k}]').value = ${JSON.stringify(v)};`).join(" ")} f.submit(); })()`);
    await Bun.sleep(300);
    for (let i = 0; i < 100 && (await ev("document.readyState")) !== "complete"; i++) await Bun.sleep(50);
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");

  // ---- sign in through the site's own forms: the one-time password, then the forced change
  await go(`${origin}/auth/login`);
  if (process.env.DEBUG) console.log("login page:", String(await ev("document.title + ' | ' + document.body.innerText")).slice(0, 300));
  await submit({ email: ADMIN, password: otp });
  if (process.env.DEBUG) console.log("after submit:", String(await ev("location.href + ' | ' + document.body.innerText")).slice(0, 300));
  ok(String(await ev("location.pathname")) === "/auth/change-password", `the one-time password leads the browser to the forced change (${await ev("location.href")})`);
  await submit({ password: PW, confirm: PW });
  const cookies = ((await send("Network.getAllCookies")).cookies ?? []) as { name: string; domain: string; secure: boolean; httpOnly: boolean }[];
  const sess = cookies.find((c) => c.name === "__Host-sb_session");
  ok(sess && sess.domain === "site.localhost" && sess.secure && sess.httpOnly, `the browser holds the site's session cookie, host-only on site.localhost (${JSON.stringify(cookies.map((c) => `${c.name}@${c.domain}`))})`);
  ok((await ev(`fetch("/api/share/me").then((r) => r.status)`)) === 200, "…and the site answers it as signed in");

  // ---- the files origin, by navigation and by a credentialed fetch from the site's page
  arrived.length = 0;
  toWorker.length = 0;
  await ev(`fetch(${JSON.stringify(filesOrigin + "/s/x")}, { credentials: "include", mode: "no-cors" }).then(() => 1, () => 0)`);
  await go(`${filesOrigin}/p/not-a-token`);
  const atFiles = arrived.filter((a) => a.host === `files.localhost:${fport}`);
  ok(atFiles.length >= 2 && atFiles.every((a) => a.cookie === null), `the browser sends no Cookie to files.localhost, by fetch or navigation (${atFiles.length} requests, cookies ${JSON.stringify(atFiles.map((a) => a.cookie))})`);
  ok(toWorker.length >= 2 && toWorker.every((w) => w.cookie === null), "…and the files Worker sees none");

  // ---- why hostnames: the site's hostname on the files port carries the cookie, and is refused before the Worker
  arrived.length = 0;
  toWorker.length = 0;
  await go(`http://site.localhost:${fport}/p/not-a-token`);
  const wrongHost = arrived.filter((a) => a.host === `site.localhost:${fport}`);
  ok(wrongHost.length >= 1 && wrongHost.some((a) => (a.cookie ?? "").includes("__Host-sb_session=")), "the site's hostname on the files port: the browser does send the site's cookie (cookies aren't port-scoped)");
  ok(toWorker.length === 0 && (await ev("document.body.innerText")).includes("misdirected"), "…and the files listener refuses it (421) before the Worker sees anything");
  ws.close();
  code = failures ? 1 : 0;
} finally {
  const exited = chrome.exitCode !== null ? Promise.resolve() : new Promise((r) => chrome.once("exit", r));
  chrome.kill();
  await Promise.race([exited, Bun.sleep(5000)]);
  s.server.stop(true);
  s.filesServer?.stop(true);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : code);
