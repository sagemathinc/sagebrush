// ci: web-artifacts.1 order=23 runner=bun chrome
// The Agents page starts this browser's account sync, as the notebook page does (web/workspace/page-sync.ts): the
// regression the functional audit found (the next UI's Files tree never started the sync owner, so nothing made on
// that page went up while it was the only tab). On the built page, in both UIs:
//   - the page's sync owner is started once the workspace opens (its first reconcile done), with no client while sync
//     isn't on in this browser (nothing at all happens for a person who never turned it on);
//   - with sync on here for the account (the workspace's lease) and that account signed in (/api/share/me, answered
//     through the tab's own request interception), the owner starts its client: the outbox's sender runs from this page.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium bun web/agents/test-agents-page-sync.mjs
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";
import { accountHash } from "../sync-protocol/protocol.ts";

const here = dirname(fileURLToPath(import.meta.url));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};
const ACCOUNT = "a9e5a9e5-0001-4a9e-8a9e-a9e5a9e5a901";
const NS = (await accountHash(ACCOUNT)) + ":main";

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const B = await browser();
let code = 1;
try {
  const P = await B.tab();
  // (the session: /api/share/me answered as the account when `signedIn`, else 401; nothing else intercepted)
  let signedIn = false;
  await P.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/share/me*" }] });
  B.handlers.add((m) => {
    if (m.sessionId !== P.sessionId || m.method !== "Fetch.requestPaused") return;
    const body = signedIn ? JSON.stringify({ account_id: ACCOUNT, email: "page-sync@example.com", name: "Page Sync" }) : JSON.stringify({ error: "sign in" });
    void P.send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: signedIn ? 200 : 401, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(body).toString("base64") });
  });
  // (the page's own exceptions, from each load on: the page torn down by fresh's clearing isn't this page's)
  let since = 0;
  const errors = [];
  const load = async (query) => {
    errors.push(...P.errors.slice(since));
    const n = P.loads;
    await P.send("Page.navigate", { url: `${origin}/agents/?speed=20&chat${query}` });
    for (const t = Date.now(); P.loads === n && Date.now() - t < 15000; ) await new Promise((r) => setTimeout(r, 50));
    await P.until(`document.readyState === "complete" && !!window.__pageSync?.owner && window.__pageSync.owner.stats.reconciles > 0 && !window.__pageSync.owner.reconciling`, 20000);
    since = P.errors.length;
  };
  const fresh = async (query) => {
    errors.push(...P.errors.slice(since));
    since = Infinity;
    await P.send("Page.navigate", { url: `${origin}/agents/?speed=20&chat${query}` });
    await P.until(`document.readyState === "complete"`);
    await P.ev(`(async () => { localStorage.clear(); for (const d of (await indexedDB.databases?.()) ?? []) await new Promise((r) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => r(); }); })()`);
    since = Infinity;
    await load(query);
  };
  // (sync on in this browser for the account: the workspace's lease, as turning sync on writes it)
  const leaseOn = () => P.ev(`new Promise((res, rej) => { const w = window.__pageSync.owner.w; const tx = w.ws.transaction("meta", "readwrite"); const m = tx.objectStore("meta"); m.put({ ns: ${JSON.stringify(NS)} }, "sync:current"); m.put(1, "sync:epoch"); m.put(2, "sync:proto"); tx.oncomplete = () => res(true); tx.onerror = () => rej(tx.error); })`);

  for (const ui of ["next", "classic"]) {
    signedIn = false;
    await fresh(`&ui=${ui}`);
    const s0 = await P.ev(`({ client: !!__pageSync.owner.client, own: __pageSync.owner.own.state, reconciles: __pageSync.owner.stats.reconciles })`);
    ok(`PS-${ui}-started`, s0.reconciles >= 1 && !s0.client && s0.own === "off", `${ui} UI: the page starts its sync owner once the workspace opens; sync off here, no client`, s0);
    await leaseOn();
    signedIn = true;
    await load(`&ui=${ui}`);
    await P.until(`!!__pageSync.owner.client`, 20000).catch(() => {});
    const s1 = await P.ev(`({ client: !!__pageSync.owner.client, own: __pageSync.owner.own.state })`);
    ok(`PS-${ui}-client`, s1.client, `${ui} UI: sync on here for the account signed in: the page's owner runs the sync client (the outbox's sender)`, s1);
  }
  errors.push(...P.errors.slice(since));
  const real = errors.filter((e) => !/WebSocket|api\/sync|Failed to fetch|NetworkError/.test(String(e)));
  ok("PS-no-errors", real.length === 0, "no page exceptions", real.slice(0, 3));
  code = fails ? 1 : 0;
} catch (e) {
  console.error(e);
  checks++;
  fails++;
  code = 1;
} finally {
  await B.close().catch(() => {});
  server?.kill();
}
console.log(`${checks - fails}/${checks} passed${fails ? `, ${fails} failed` : ", all passed"}`);
process.exit(code);
