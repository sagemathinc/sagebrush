// Built-in sign-in in a real browser: headless Chromium signs in through the server's own forms (no header set by
// hand, unlike auth-e2e.ts), so what is tested is what a browser sends: the form's Origin under the pages' own
// Referrer-Policy (a "no-referrer" page makes a browser send `Origin: null` on its form POSTs, which the same-origin rule
// refuses: why the pages say "same-origin"), the __Host- cookies it keeps, the forced change, and a sign-out.
//   CHROME=chromium SAGEBRUSH_OVERLAY=worktree scripts/with-core.sh -- bun web/cloud/portable/test/auth-browser.ts <run dir>
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { bootstrap } from "../auth/store";
import { makeOtp, makeVerifier, normalizeOtp } from "../auth/password";

const dir = process.argv[2];
if (!dir) throw new Error("usage: auth-browser.ts <run dir>");
rmSync(dir, { recursive: true, force: true });
for (const d of ["data", "state"]) mkdirSync(join(dir, d), { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};
const port = await new Promise<number>((res) => {
  const l = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const p = l.port;
  l.stop(true);
  res(p);
});
const origin = `http://127.0.0.1:${port}`;
const s = await startSyncServer({
  port, dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket: new PortableDiskBucket(join(dir, "bucket")),
  auth: { mode: "builtin", origin },
  vars: { SESSION_KEY: "auth-browser", SYNC_URL_KEY: "u", DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 5 * 2 ** 30, max_file_bytes: 50 * 2 ** 20 }) },
});
const ADMIN = "admin@example.org", PW = "a long enough password!!";
const otp = makeOtp();
bootstrap(s.d1.db, ADMIN, (await makeVerifier(normalizeOtp(otp)))!);

const profile = mkdtempSync(join(tmpdir(), "sb-ab-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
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
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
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
  const settle = async () => {
    await Bun.sleep(300);
    for (let i = 0; i < 100 && (await ev("document.readyState")) !== "complete"; i++) await Bun.sleep(50);
  };
  const go = async (url: string) => {
    await send("Page.navigate", { url });
    await settle();
  };
  const submit = async (fields: Record<string, string>) => {
    await ev(`(() => { const f = document.querySelector("form"); ${Object.entries(fields).map(([k, v]) => `f.querySelector('[name=${k}]').value = ${JSON.stringify(v)};`).join(" ")} f.submit(); })()`);
    await settle();
  };
  const text = async () => String(await ev("document.body.innerText"));
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");

  await go(`${origin}/auth/login`);
  await submit({ email: ADMIN, password: otp });
  ok(String(await ev("location.pathname")) === "/auth/change-password", `the browser's own sign-in form, the one-time password: on to the forced change (${await ev("location.pathname")}: ${(await text()).slice(0, 80)})`);
  const pending = ((await send("Network.getAllCookies")).cookies ?? []).find((c: { name: string }) => c.name === "__Host-sb_pending");
  ok(pending && pending.secure && pending.httpOnly && pending.sameSite === "Strict", "the browser keeps the pending cookie: Secure, HttpOnly, SameSite=Strict");
  await submit({ password: PW, confirm: PW });
  const cookies = ((await send("Network.getAllCookies")).cookies ?? []) as { name: string; secure: boolean; httpOnly: boolean }[];
  const sess = cookies.find((c) => c.name === "__Host-sb_session");
  ok(sess && sess.secure && sess.httpOnly && !cookies.some((c) => c.name === "__Host-sb_pending"), "the forced change: the browser holds the session cookie, and the pending one is gone");
  ok((await ev(`fetch("/api/share/me").then((r) => r.status)`)) === 200, "…and is signed in");
  // (a wrong password through the same form: refused, with the generic answer)
  await send("Network.clearBrowserCookies");
  await go(`${origin}/auth/login`);
  await submit({ email: ADMIN, password: "not the password at all" });
  ok(/don.t match/.test(await text()), "a wrong password through the browser's form: the generic refusal");
  await go(`${origin}/auth/login`);
  await submit({ email: ADMIN, password: PW });
  ok(String(await ev("location.pathname")) === "/" && (await ev(`fetch("/api/share/me").then((r) => r.status)`)) === 200, "the chosen password signs the browser in");
  // (and signs out: the page's own POST, with its own Origin, ends the session)
  const out = await ev(`fetch("/auth/logout", { method: "POST" }).then((r) => r.status)`);
  ok(out !== 403 && (await ev(`fetch("/api/share/me").then((r) => r.status)`)) === 401, `a sign-out from the page ends the session (${out})`);
  ws.close();
} finally {
  const exited = chrome.exitCode !== null ? Promise.resolve() : new Promise((r) => chrome.once("exit", r));
  chrome.kill();
  await Promise.race([exited, Bun.sleep(5000)]);
  s.server.stop(true);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
