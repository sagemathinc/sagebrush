// ci: web-artifacts-hosts.1 order=14 runner=bun chrome
// The account deleted on the Agents page itself (page/delete-account.ts, page/signed-out.ts, web/workspace/account.ts), in
// headless Chrome on the built page: the site's word that the account is closed is there, and still there two seconds
// later, until the person closes it, and only then is the page loaded again, signed out. So with no computer paired, with one
// paired (a real host, host/src/main.ts), and with the account's My files in this browser; and found signed out by another
// tab before the site's answer has come. Done asks for the page once, and a person who stays then is told that it can't
// save. A site that refuses: the dialog is as before, and a real sign-out in another tab closes it, as it does one that
// was only opened; where that sign-out came first, the dialog says what the site said and can only be closed.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-account-closed.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
// (several browsers on one host here: each is let in at once)
import { startHost } from "../../host/test/host-yes.mjs";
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
    if (refuses) await held;
    if (refuses) return Response.json({ error: "x" }, { status: 403 });
    who = null;
    await held;
    return Response.json({ ok: true, request_id: "r-1" });
  }
  if (u.pathname === "/auth/logout") { who = null; return Response.json({ ok: true }); }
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
  P.asked = 0;
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { P.asked++; void P.send("Page.handleJavaScriptDialog", { accept: !P.keeps }); } });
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
    await seen(`!!window.__pageFiles?.w`);
    await P.ev(`new Promise((yes, no) => { const t = window.__pageFiles.w.ws.transaction("meta", "readwrite"); t.objectStore("meta").put({ account: localStorage.getItem("sagebrush-signed-in"), vid: "v", at: 1, held: [] }, "myfiles-keys"); t.oncomplete = () => yes(true); t.onerror = () => no(t.error); })`);
    await P.load(() => P.open(`${origin}/agents/?ui=next&speed=20&n=2`));
    await seen(`${IN} && !!window.__pageFiles?.w`);
    ok(await P.ev(`window.__pageFiles?.w?.filesOf === localStorage.getItem("sagebrush-signed-in") && localStorage.getItem("sagebrush-myfiles-bound") === localStorage.getItem("sagebrush-signed-in")`), `(${what}: its files are open, and the account's)`);
  }
  ok(await P.ev(IN), `(${what}: signed in)`);
  await P.ev(`(window.same = true, document.querySelector("#acctslot .sbacct-btn").click(), [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((b) => b.textContent === "Delete account…").click(), true)`);
  await seen(`!!${DLG}`);
  // (as a person: the button is grey until the page knows of folders that were put away, which it asks a paired computer)
  P.press = async () => {
    await P.ev(`(() => { const i = ${DLG}.querySelector("input"); i.value = ${J(W.PHRASE)}; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    await seen(`${button(W.TITLE)}?.disabled === false`);
    await P.ev(`(${button(W.TITLE)}.click(), true)`);
  };
  await run(P, what);
  errors.push(...P.errors);
  // (all of it gone, the files' binding too: the next case begins as a new browser does)
  P.keeps = false;
  await P.load(() => P.open(`${origin}/nothing-here`)).catch(() => {});
  await P.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  await B.send("Target.closeTarget", { targetId: P.targetId });
}
/** Signed out in another tab, as a person does it there. */
async function signOutElsewhere() {
  const Q = await B.tab(), press = (t, at) => Q.until(`(() => { const b = [...document.querySelectorAll(${J(at)})].find((x) => x.textContent === ${J(t)}); b?.click(); return !!b; })()`, 10_000);
  await Q.load(() => Q.open(`${origin}/agents/?ui=next&speed=20&n=3`));
  await Q.until(`!!document.querySelector("#acctslot .sbacct-btn")`, 10_000);
  await Q.ev(`(document.querySelector("#acctslot .sbacct-btn").click(), true)`);
  await press("Sign out", "#acctslot .sbacct-menu button");
  await press("Sign out", "dialog[open] .sbacct-foot button");
  await Q.until(`!!document.querySelector("#acctslot a.sbacct-in")`, 20_000);
  await B.send("Target.closeTarget", { targetId: Q.targetId });
}
const OUT = `!!document.querySelector("#acctslot a.sbacct-in")`;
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
  await page("the account's My files here, and the person stays", async (P) => {
    await P.press();
    ok(await P.seen(`${SAID} === ${J(W.DONE)}`), "(closed, with My files here)");
    await sleep(3000);
    P.keeps = true;
    await P.ev(`(addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = ""; }), true)`);
    await P.ev(`(${button("Done")}.click(), true)`, { userGesture: true });
    const told = await P.seen(`!!document.querySelector("#sagebrush-reload-notice button")`, 8000);
    ok(P.asked === 1, "Done asks once whether to leave the page", P.asked);
    ok(told && (await P.ev(`window.same === true`)), "…and one who stays is told that the page can't save, with Reload");
  }, { files: true });
  // (Done at once, while the page still saves what it has open, which then loads it again too)
  await page("the account's My files here, and the person stays, at once", async (P) => {
    P.keeps = true;
    await P.ev(`(addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = ""; }), true)`);
    await P.ev(`(() => { const w = globalThis.__sbAccountHooks, f = w.flush; window.flushed = 0; w.flush = async function (...a) { await new Promise((r) => setTimeout(r, 1500)); window.flushed++; return f?.apply(this, a); }; return true; })()`);
    await P.press();
    ok(await P.seen(`${SAID} === ${J(W.DONE)}`), "(closed, with My files here)");
    await P.ev(`(${button("Done")}.click(), true)`, { userGesture: true });
    await P.seen(`!!document.querySelector("#sagebrush-reload-notice button")`, 8000);
    ok(P.asked === 1 && (await P.ev(`window.same === true && window.flushed > 0`)), "Done while the page still saves: asked once too, and the one who stays, stays", [P.asked, await P.ev(`window.flushed`)]);
  }, { files: true });
  for (const [what, paired] of [["no computer paired", false], ["a computer paired", true]]) {
    await page(`only opened, ${what}`, async (P) => {
      await signOutElsewhere();
      ok(await P.seen(`!${DLG} && ${OUT}`, 15_000), `only opened, ${what}: signed out in another tab, the dialog goes`);
      ok(posts === 0, "…and the site wasn't asked", posts);
    }, { paired });
    await page(`refused, ${what}, then signed out`, async (P) => {
      refuses = true; await P.press();
      ok(await P.seen(`${SAID} === ${J(W.REFUSED)}`), "(refused)");
      await signOutElsewhere();
      ok(await P.seen(`!${DLG} && ${OUT}`, 15_000), `refused, ${what}: signed out in another tab, the dialog goes`);
    }, { paired });
  }
  await page("signed out elsewhere, then refused", async (P) => {
    let let_go; refuses = true; held = new Promise((r) => (let_go = r));
    await P.press();
    for (let i = 0; i < 50 && !posts; i++) await sleep(100);
    await signOutElsewhere();
    ok(await P.seen(`${OUT} && !!${DLG}`, 15_000), "(signed out behind the dialog, which waits for the answer)");
    let_go();
    ok(await P.seen(`${SAID} === ${J(W.REFUSED)}`), "signed out before a refusal: it's said all the same");
    ok(await P.ev(`${DLG}.querySelectorAll("button").length === 1 && !!${button("Close")} && !${DLG}.textContent.includes("ada@example.org")`), "…with nothing but Close, and no address", await P.ev(`${DLG}?.innerText ?? null`));
    await P.ev(`(${button("Close")}?.click(), true)`);
    ok(await P.seen(`!${DLG}`, 5000), "…which closes it");
  });
  await page("refused", async (P) => {
    refuses = true; await P.press();
    ok(await P.seen(`${SAID} === ${J(W.REFUSED)}`), "a site that refuses: said so", { posts, page: await P.ev(`${DLG}?.innerText.slice(-300) ?? null`) });
    who = null;
    await P.ev(`(() => { const k = "sagebrush-signed-in", was = localStorage.getItem(k); localStorage.setItem(k, ""); dispatchEvent(new StorageEvent("storage", { key: k, oldValue: was, newValue: "" })); return true; })()`);
    ok(await P.seen(`!${DLG}`, 5000), "…and signed out after that, the dialog goes with the rest");
  }, { paired: true });
  ok(!errors.length, "no page exceptions", errors.slice(0, 3));
} catch (e) { ok(false, `the test ran to its end: ${String(e?.stack ?? e).slice(0, 600)}`); }
finally { await B.close(); H.stop(); site.stop(true); dist.kill(); rmSync(home, { recursive: true, force: true }); }
await done();
