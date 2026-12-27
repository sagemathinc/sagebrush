// ci: web-sync.10 order=52 chrome
// A site without the drive's API (/api/cloud/v1), as the site is until My files is turned on: nothing in this browser is
// ever made an account's My files, so the classic page (web/index.html) always opens this browser's own files and
// notebooks, never the empty store it shows when they are closed (signed-in.ts filesLocked). The built pages
// (web/dist) in headless Chrome, one browser through all of it, against the site's own sign-in in Miniflare: a browser
// that has files from before, signed out; signed in; the Agents page; signed out from the menu; signed out everywhere;
// another account in after. After each: the files from before are there, no file is anyone's, and a file can be made.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-files-stay-open.mjs
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { device, deviceOrigin } from "../../workspace/cloud-devices.mjs";

const DIST = join(dirname(fileURLToPath(import.meta.url)), "../..", "dist"), J = JSON.stringify;
const A = "f5f1f5f1-0001-4f5f-8f5f-f5f1f5f1f501", B = "f5f1f5f1-0002-4f5f-8f5f-f5f1f5f1f502";
const hashOf = (account) => createHash("sha256").update("sagebrush-account\n" + account).digest("hex");
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
if (!existsSync(join(DIST, "index.html")) || !existsSync(join(DIST, "agents", "agents.js"))) {
  console.log("FAIL web/dist has no built pages: SAGEBRUSH_AGENTS=1 bun web/build.ts first");
  process.exit(1);
}

const h = await startCloud({ accounts: [A, B], bindings: { AUTH_PROVIDER: "workos", SIGN_OUT_EVERYWHERE: "1" } });
let D = null, site = null;
try {
  site = await deviceOrigin({ target: h.url, cookie: "", files: DIST });
  D = await device();
  const P = await D.tab();
  D.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
  await P.send("Page.enable");
  const go = async (path, ready) => { await P.ev(`(window.before = true)`); await P.send("Page.navigate", { url: site.origin + path }); await P.until(`!window.before && location.pathname === ${J(path.split("?")[0])} && document.readyState === "complete" && (${ready})`, 40000); };
  const classic = () => go("/", `!!window.__sbTestWs`);
  const agents = async () => {
    await go("/agents/?ui=next&chat&speed=20", `!!window.__pageFiles?.w && !!document.querySelector("#acctslot .sbacct-btn")`);
    await P.until(`performance.getEntriesByType("resource").some((e) => e.name.endsWith("/sagebrush-cloud.js"))`, 15000);
    await new Promise((r) => setTimeout(r, 1500));
  };
  const me = (state) => P.until(state === "in" ? `!!document.querySelector(".sbacct-btn")` : `!!document.querySelector("a.sbacct-in")`, 20000);
  // (what the workspace itself says of whose its files are, what the page knows before it opens it, and the files)
  const look = () => P.ev(`(async () => {
    const w = window.__sbTestWs, meta = (k) => new Promise((ok, no) => { const r = w.ws.transaction("meta").objectStore("meta").get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const text = await w.read("/before.txt").then((r) => new TextDecoder().decode(r.content), (e) => String(e)), nb = await w.read("/before.ipynb").then((r) => JSON.stringify(r.content.cells ?? r.content), (e) => String(e));
    const made = "/made-" + Math.random().toString(36).slice(2) + ".txt", wrote = await w.putFile(made, new Uint8Array([65])).then(() => w.remove(made)).then(() => true, (e) => String(e));
    return { bound: localStorage.getItem("sagebrush-myfiles-bound"), says: (await meta("myfiles-keys")) ?? null, who: localStorage.getItem("sagebrush-signed-in"), other: (await indexedDB.databases()).some((d) => d.name === "sagebrush-signed-out"),
      files: text === "from before", notebook: nb.includes("6 * 7"), wrote, closed: /are an account's My files/.test(document.body.textContent) };
  })()`);
  const open = (v, who) => v.bound === null && v.says === null && !v.other && v.files && v.notebook && v.wrote === true && !v.closed && v.who === who;
  const menu = async (label) => {
    await P.ev(`(document.querySelector(".sbacct-btn").click(), true)`);
    await P.ev(`(() => { window.before = true; [...document.querySelectorAll(".sbacct-menu button")].find((b) => b.textContent === ${J(label)}).click(); return true; })()`);
  };
  const reloaded = () => P.until(`!window.before && !!window.__sbTestWs && !!document.querySelector("a.sbacct-in")`, 40000);

  const drive = await h.fetchAt(h.url, "/api/cloud/v1/volume", { headers: { cookie: await h.signIn(A), origin: h.url } });
  ok(drive.status === 404, "(this site has no drive)", drive.status);

  // ---- a browser from before: files, a notebook, and nothing that says who is signed in
  await classic();
  await P.ev(`(async () => {
    const w = window.__sbTestWs;
    await w.putFile("/before.txt", new TextEncoder().encode("from before"));
    await w.create("/before.ipynb", { content: { cells: [{ id: "c1", type: "code", code: "6 * 7", outputs: [] }] } });
    for (const k of Object.keys(localStorage)) if (/^sagebrush-(signed-in|myfiles)/.test(k)) localStorage.removeItem(k);
    return true; })()`);
  await classic();
  await me("out");
  let v = await look();
  ok(open(v, ""), "a browser with files from before, nobody signed in: they are open, and nobody's", v);

  site.session(await h.signIn(A));
  await classic();
  await me("in");
  v = await look();
  ok(open(v, hashOf(A)), "signed in: the same", v);

  await agents();
  const asked = await P.ev(`({ bound: localStorage.getItem("sagebrush-myfiles-bound"), place: [...document.querySelectorAll("#side-files-body .ft-name")].map((x) => x.textContent).find((x) => x === "My files" || x === "This browser") ?? null })`);
  ok(asked.bound === null && asked.place === "This browser", "the Agents page, signed in: its files are this browser's, and are bound to no account", asked);
  await classic();
  await me("in");
  v = await look();
  ok(open(v, hashOf(A)), "…and the classic page after it: open as before", v);

  await menu("Sign out");
  // (it asks first)
  const out = `[...document.querySelectorAll("dialog.sbacct-dlg[open] button")].find((b) => b.textContent === "Sign out" && !b.disabled)`;
  await P.until(`!!${out}`, 20000);
  await P.ev(`(${out}.click(), true)`);
  await reloaded();
  v = await look();
  ok(open(v, ""), "signed out from the menu: open, and the same files", v);

  site.session(await h.signIn(A));
  await classic();
  await me("in");
  await menu("Sign out everywhere…");
  const sure = `[...document.querySelectorAll("dialog.sbacct-dlg[open] button")].find((b) => b.textContent === "Sign out everywhere" && !b.disabled)`;
  await P.until(`!!${sure}`, 20000);
  await P.ev(`(${sure}.click(), true)`);
  await reloaded();
  v = await look();
  ok(open(v, ""), "signed out everywhere: the same", v);

  site.session(await h.signIn(B));
  await classic();
  await me("in");
  v = await look();
  ok(open(v, hashOf(B)), "another account signed in after: the same", v);
  await agents();
  await classic();
  await me("in");
  v = await look();
  ok(open(v, hashOf(B)), "…and after the Agents page with that account", v);

  // (a note of another account's left alone in the page's storage, which the workspace itself doesn't confirm)
  await P.ev(`(localStorage.setItem("sagebrush-myfiles-bound", ${J(hashOf(A))}), true)`);
  await go("/", `!!window.__sbTestWs && localStorage.getItem("sagebrush-myfiles-bound") === null`);
  await P.until(`performance.getEntriesByType("navigation")[0]?.type === "reload" && !!window.__sbTestWs`, 20000);
  v = await look();
  ok(v.bound === null && v.says === null && v.files && v.notebook && v.wrote === true && !v.closed, "a note that says otherwise, and the files are nobody's: the page loads again with the files open", v);
} catch (e) {
  ok(false, "the suite ran to its end", String(e?.stack ?? e).slice(0, 700));
} finally {
  await D?.close?.();
  await site?.close();
  await h.stop();
}
console.log(failures ? `${failures} of ${count} FAILED` : `files-stay-open: all ${count} passed`);
process.exit(failures ? 1 : 0);
