// ci: web-artifacts-hosts.1 order=14 runner=bun chrome
// The account deleted on the Agents page itself (page/delete-account.ts, page/signed-out.ts, web/workspace/account.ts), in
// headless Chrome on the built page: the site's word that the account is closed is there, and still there two seconds
// later, until the person closes it, and only then is the page loaded again, signed out. So with no computer paired, with one
// paired (a real host, host/src/main.ts), and with the account's My files in this browser; and found signed out by another
// tab before the site's answer has come. A site that refuses: the dialog is as before, and a sign-out closes it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-account-closed.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startHost } from "../../host/src/main.ts";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";
import * as W from "./page/delete-account.ts";

const { ok, done } = check("agents-account-closed"), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify;
let dist, who = "acct-1", refuses = false, held = null, posts = 0;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") return who ? Response.json({ account_id: who, name: "Ada", email: "ada@example.org", delete_account: true }) : Response.json({ error: "sign in first" }, { status: 401 });
  if (u.pathname === W.DELETE_URL) {
    posts++;
    if (refuses) return Response.json({ error: "x" }, { status: 403 });
    who = null;
    await held;
    return Response.json({ ok: true, request_id: "r-1" });
  }
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`;
const home = mkdtempSync(join(tmpdir(), "sb-account-closed-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
mkdirSync(join(home, "work"));
process.env.STUB_LOG = join(home, "stub.log");
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
const B = await browser({ plain: true });
const errors = [];
const DLG = `document.querySelector("dialog.sbacct-delete[open]")`, SAID = `${DLG}?.querySelector("[role=status]")?.textContent`;
const button = (t) => `[...${DLG}.querySelectorAll("button")].find((b) => b.textContent === ${J(t)})`;

/** A new browser profile's page, signed in; `run` gets it once it is there. */
async function page(what, run, { paired = false, files = false } = {}) {
  who = "acct-1"; refuses = false; held = null; posts = 0;
  const P = await B.tab();
  const seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  P.seen = seen;
  const IN = `!!document.querySelector("#acctslot .sbacct-btn")`;
  await P.load(() => P.open(`${origin}/agents/?ui=next&speed=20`));
  if (paired && !(await P.ev(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length`))) {
    await P.load(() => P.open(`${origin}/agents/?ui=next&speed=20&n=1#${H.transport.pairing().query}`));
    await seen(`!!document.querySelector("dialog[open] .sb-yes")`);
    await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
    ok(await seen(`!!document.querySelector("#threads .thost .conn.on")`, 15_000), `(${what}: a computer is paired)`);
  }
  await seen(`${IN} && !!localStorage.getItem("sagebrush-signed-in")`);
  // (this browser's files are the account's)
  if (files) {
    await P.ev(`(localStorage.setItem("sagebrush-myfiles-bound", localStorage.getItem("sagebrush-signed-in")), true)`);
    await P.load(() => P.open(`${origin}/agents/?ui=next&speed=20&n=2`));
    await seen(IN);
  }
  ok(await P.ev(IN), `(${what}: signed in)`);
  await P.ev(`(window.same = true, document.querySelector("#acctslot .sbacct-btn").click(), [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((b) => b.textContent === "Delete account…").click(), true)`);
  await seen(`!!${DLG}`);
  P.press = () => P.ev(`(() => { const i = ${DLG}.querySelector("input"); i.value = ${J(W.PHRASE)}; i.dispatchEvent(new Event("input", { bubbles: true })); ${button(W.TITLE)}.click(); return true; })()`);
  await run(P, what);
  errors.push(...P.errors);
  await P.ev(`(localStorage.clear(), true)`).catch(() => {});
  await P.close?.();
}
/** Closed: said, still said two seconds later and with the side signed out, on the same page; and Done loads it again. */
async function closed(P, what) {
  ok(await P.seen(`${SAID} === ${J(W.DONE)}`), `${what}: it says that the account is closed`, await P.ev(`document.body.innerText.slice(0, 300)`));
  await sleep(2000);
  // (the side is read anew at most every five seconds: signed-out.ts SOON_MS. The dialog is looked at after that)
  await P.seen(`!document.querySelector("#acctslot .sbacct-btn")`, 8000);
  const v = await P.ev(`({ same: window.same === true, said: ${SAID}, shown: !!${DLG}?.getClientRects().length, out: !document.querySelector("#acctslot .sbacct-btn") })`);
  ok(v.same && v.said === W.DONE && v.shown && v.out && posts === 1, "…and still two seconds later, on the same page, signed out behind it", v);
  await P.ev(`(${DLG} && ${button("Done")}?.click(), true)`);
  ok(await P.seen(`window.same !== true && document.readyState === "complete" && !!document.querySelector("#acctslot a.sbacct-in") && !${DLG}`, 15_000), "…Done: the page loads again, signed out");
}
try {
  await page("no computer paired", async (P, what) => { await P.press(); await closed(P, what); });
  await page("the account's My files here", async (P, what) => { await P.press(); await closed(P, what); }, { files: true });
  await page("a computer paired", async (P, what) => { await P.press(); await closed(P, what); }, { paired: true });
  await page("another tab finds it out before the answer", async (P, what) => {
    let let_go; held = new Promise((r) => (let_go = r));
    await P.press();
    for (let i = 0; i < 50 && !posts; i++) await sleep(100);
    const out = `(() => { const k = "sagebrush-signed-in", was = localStorage.getItem(k); localStorage.setItem(k, ""); dispatchEvent(new StorageEvent("storage", { key: k, oldValue: was, newValue: "" })); return true; })()`;
    await P.ev(out); await sleep(700);
    ok(await P.ev(`window.same === true && /Deleting your account/.test(${SAID})`), "(the dialog waits for the site's answer)", await P.ev(`${SAID} ?? null`));
    let_go();
    await closed(P, what);
  }, { paired: true });
  await page("refused", async (P) => {
    refuses = true; await P.press();
    ok(await P.seen(`${SAID} === ${J(W.REFUSED)}`), "a site that refuses: said so");
    who = null;
    await P.ev(`(() => { const k = "sagebrush-signed-in", was = localStorage.getItem(k); localStorage.setItem(k, ""); dispatchEvent(new StorageEvent("storage", { key: k, oldValue: was, newValue: "" })); return true; })()`);
    ok(await P.seen(`!${DLG}`, 5000), "…and signed out after that, the dialog goes with the rest");
  }, { paired: true });
  ok(!errors.length, "no page exceptions", errors.slice(0, 3));
} catch (e) { ok(false, `the test ran to its end: ${String(e?.stack ?? e).slice(0, 600)}`); }
finally { await B.close(); H.stop(); site.stop(true); dist.kill(); rmSync(home, { recursive: true, force: true }); }
await done();
