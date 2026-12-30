// ci: web-sync.13 order=46 chrome
// The notebook page asks about a new browser (web/workspace/new-browser-ask.ts), in the built page (web/dist) in real
// browsers against the sync server and key chain in Miniflare:
//   - a browser with no keys, and one signed out, fetch nothing for it;
//   - a browser that syncs, whose notebook page is open: it asks by itself about one that waits at its Storage panel, and
//     about one that waits at the Agents page; the six digits, typed in the first and confirmed in the second, add it;
//   - keys pressed while it asks change nothing in the notebook; two tabs ask once; Not me adds nothing, and isn't asked
//     again, after a reload either;
//   - soon after sync is turned on, over the Storage panel too; but not over a dialog the page has open already (Approve a new device…, which goes on as before);
//   - nor over File → Open;
//   - signed out, or with another account in: nothing is asked, nor about that one's browser;
//   - removed from the account, a browser asks nothing any more; reset and approved again it does, the page never loaded
//     again; and one whose keys were forgotten fetches nothing.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-new-browser-ask.mjs
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { device, deviceOrigin } from "../../workspace/cloud-devices.mjs";
import { offerSync } from "../../workspace/offer-sync.mjs";
import { toBlank } from "../../test-deadline.mjs";

const DIST = join(dirname(fileURLToPath(import.meta.url)), "../../dist"), J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 1200) : "")); if (!c) failures++; return c; };
if (!existsSync(join(DIST, "agents", "agents.js")) || !existsSync(join(DIST, "sagebrush-cloud.js"))) { console.log("FAIL no built site with its Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first"); process.exit(1); }

const A = "e4a5e4a5-0001-4e4a-8e4a-e4a5e4a5e401", Z = "e4a5e4a5-0002-4e4a-8e4a-e4a5e4a5e402";
const C = await startCloud({ accounts: [A, Z], cloud: true, bindings: { SYNC_E2E: "1" } }), all = [];
/** A browser signed in as `who` (null: as nobody), and tabs of it; its `session(who)`: signed in as another from now on, which no
 *  page of it has heard. */
async function person(who = A) {
  const cookie = async (x) => (x ? await C.signIn(x) : ""), o = await deviceOrigin({ target: C.url, cookie: await cookie(who), files: DIST }), B = await device();
  all.push(o, B);
  const tab = async (path = "/") => {
    const P = await B.tab();
    await P.send("Page.enable", {});
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("sagebrush-files-sidebar", "1"); window.confirm = () => true; window.answers = []; window.prompt = (t, d) => answers.shift() ?? d ?? "";` });
    P.ready = async (x, ms = 30_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await Promise.race([P.ev(`(async () => !!(${x}))()`).catch(() => false), sleep(5000)])) return true; return false; };
    P.load = async (at = path) => {
      await toBlank(P.send);
      await P.send("Page.navigate", { url: o.origin + at });
      return P.ready(at === "/" ? `location.pathname === "/" && window.sagebrush?.workspace && document.querySelector("#cells .cell")` : `document.readyState === "complete" && window.__pageFiles?.w`, 60_000);
    };
    const V = `[...document.querySelectorAll("button")].filter((b) => (b.offsetParent || b.closest("dialog[open]")) && !b.disabled)`;
    P.press = (t, ms) => P.ready(`(() => { const b = ${V}.filter((x) => x.textContent.trim() === ${J(t)}).at(-1); b?.click(); return b; })()`, ms);
    P.has = (t, ms) => P.ready(`${V}.some((x) => x.textContent.trim() === ${J(t)})`, ms);
    P.asks = (ms = 20_000) => P.ready(`document.querySelector("dialog.mfk[open] h3")?.textContent === "Is this you?"`, ms);
    P.dialogs = () => P.ev(`[...document.querySelectorAll("dialog[open]")].map((d) => d.innerText)`);
    P.type = (t) => P.ready(`(() => { const i = document.querySelector("dialog[open] input"); if (!i) return false; i.value = ${J(t)}; return true; })()`);
    P.digits = () => P.ev(`(document.querySelector("dialog.mfk .mfk-digits") ?? document.querySelector(".e2e-enroll-dialog .e2e-code"))?.textContent`);
    P.fetched = () => P.ev(`performance.getEntriesByType("resource").some((e) => e.name.endsWith("/sagebrush-cloud.js"))`);
    P.storage = async () => { await P.ready(`(() => { const b = document.querySelector("#wssidebar .fh button[aria-label=More]") ?? [...document.querySelectorAll("#wssidebar .fh button")].find((x) => x.textContent === "⋯"); b?.click(); return b; })()`); await offerSync(P); return P.press("Storage…"); };
    P.front = () => P.send("Page.bringToFront");
    /** this browser waits to be approved, from its Storage panel */
    P.waits = async () => { await P.storage(); await P.press("Set up this browser from another device…"); await P.ready(`document.querySelector(".e2e-enroll-dialog .e2e-code")`); return P.ev(`document.querySelector(".e2e-enroll-dialog .e2e-code").textContent`); };
    ok(await P.load(), `(a page at ${path} opens)`);
    return P;
  };
  return Object.assign(tab, { session: async (x) => o.session(await cookie(x)) });
}
/** Sync turned on in P's browser, the account's first. */
async function turnOn(P) {
  await P.storage();
  await P.press("Turn on sync…");
  await P.ready(`document.querySelector(".e2e-code-dialog")`);
  await P.ev(`document.querySelector(".e2e-code-dialog input[type=checkbox]").click()`);
  await P.press("Close");
  return P.has("Turn off sync here");
}
const devices = (P) => P.ev(`(async () => { const m = await import("/sagebrush-e2e.js"), acct = (await (await fetch("/api/sync/v1/e2e/chain?from=0")).json()).account; window.me = await m.DeviceKeys.load(acct); return (await me.devices()).map((d) => d.device.id); })()`);
/** `b`, which waits, approved in `a`, which asks: the digits typed there, They match pressed in `b`. */
async function approve(a, b, what) {
  await a.front();
  if (!ok(await a.asks(), `${what}: the notebook page of a browser that syncs asks about it by itself`, await a.dialogs())) return;
  await a.press("Show code");
  await b.has("They match", 30_000);
  const code = await b.digits();
  await a.type(code);
  await a.press("Go on");
  await a.ready(`/They match\\. Now choose/.test(document.querySelector("dialog.mfk[open]")?.innerText)`);
  await b.press("They match");
  ok(await a.ready(`/^Added/m.test(document.querySelector("dialog.mfk[open]")?.innerText)`), `${what}: the digits typed here and confirmed there, it is added`, { a: await a.dialogs(), b: await b.dialogs() });
  await a.press("Done");
}

try {
  // ---- nobody signed in, and a browser with no keys
  const nobody = await (await person(null))(), first = await person(), a = await first();
  await sleep(3000);
  ok(!(await nobody.fetched()) && !(await a.fetched()), "signed out, or with no keys here: nothing is fetched for it");
  ok(await turnOn(a), "(the first browser syncs)");
  // (as somebody who goes on with the other browser at once: the panel still open, the page not loaded again)
  const soon = await (await person())();
  await soon.waits();
  await a.front();
  ok(await a.asks(25_000), "sync just turned on, the Storage panel still open: it asks over the panel", await a.dialogs());
  await a.press("Not me");
  ok(await a.ready(`!document.querySelector("dialog[open]")`) && (await a.has("Approve a new device…")), "and the panel is there again after it", await a.dialogs());
  await soon.press("Cancel");
  await a.ev(`sagebrush.workspace.create("/one.txt", { content: "one" }).then(() => true)`);
  ok(await a.load(), "(and is loaded again)");

  // ---- one that waits at its Storage panel
  const b = await (await person())();
  await b.waits();
  await a.front();
  await a.ready(`document.querySelector("#cells .cell textarea")`);
  await a.ev(`(document.querySelector("#cells .cell textarea").focus(), true)`);
  const cells = `J([...document.querySelectorAll("#cells .cell")].map((c) => [c.className.replace(/\\b(selected|editing|active|focus\\w*)\\b/g, "").trim(), c.querySelector("textarea")?.value]))`.replace(/^J/, "JSON.stringify"), before = await a.ev(cells);
  await a.asks();
  for (const [key, code] of [["a", "KeyA"], ["d", "KeyD"], ["d", "KeyD"], ["m", "KeyM"], ["x", "KeyX"], ["Enter", "Enter"]]) for (const type of ["keyDown", "keyUp"]) await a.send("Input.dispatchKeyEvent", { type, key, code, ...(type === "keyDown" ? { text: key === "Enter" ? "\r" : key } : {}) });
  await sleep(300);
  ok((await a.ev(cells)) === before && (await a.asks(0 + 500)), "keys meant for the notebook, pressed as it asks, change nothing there and answer nothing", { before, now: await a.ev(cells), dialogs: await a.dialogs() });
  await approve(a, b, "one that waits at its Storage panel");
  ok(await b.ready(`(await sagebrush.workspace.list("/")).some((e) => e.path === "/one.txt")`, 40_000), "and syncs: the first one's file is listed there", [await b.dialogs(), await b.ev(`document.querySelector("#wssidebar")?.innerText`), await b.ev(`[...document.querySelectorAll(".sync, .sync-e2e")].map((x) => x.innerText)`)]);

  // ---- one that waits at the Agents page
  const c = await (await person())("/agents/?ui=next&chat");
  ok(await c.ready(`/It asks there about this one/.test(document.querySelector("dialog.mfk[open]")?.innerText)`), "(another waits at the Agents page)", await c.dialogs());
  await approve(a, c, "one that waits at the Agents page");
  ok(await c.ready(`!document.querySelector("dialog.mfk[open]")`, 40_000) && (await devices(a)).length === 3, "and opens: three browsers now", await c.dialogs());

  // ---- two tabs, and Not me
  const a2 = await first(), d = await (await person())();
  await d.waits();
  const n = async () => (await Promise.all([a, a2].map((P) => P.ev(`document.querySelectorAll("dialog.mfk[open]").length`)))).reduce((x, y) => x + y);
  for (let i = 0; i < 50 && !(await n()); i++) await (i % 2 ? a : a2).front().then(() => sleep(500));
  const at = [];
  for (let i = 0; i < 6; i++) { at.push(await n()); await (i % 2 ? a : a2).front(); await sleep(2500); }
  ok(at.every((x) => x === 1), "two tabs of a browser: one of them asks", at);
  for (const P of [a, a2]) if (await P.asks(200)) await P.press("Not me");
  await a2.front();
  await a.load();
  for (const P of [a, a2]) { await P.front(); await sleep(12_000); }
  ok((await n()) === 0 && (await devices(a)).length === 3, "Not me: nothing added, and not asked again in either tab, after a reload either", [await a.dialogs(), await a2.dialogs()]);
  await d.press("Cancel");
  await a2.send("Page.navigate", { url: "about:blank" });

  // ---- while the page has a dialog of its own
  await a.front();
  await a.storage();
  await a.has("Approve a new device…");
  await a.ev(`(() => { const x = document.createElement("dialog"); x.id = "own"; x.textContent = "the page's own"; document.body.append(x); x.showModal(); return true; })()`);
  const session = await d.waits();
  await a.front();
  await sleep(13_000);
  ok(J(await a.dialogs()) === J(["the page's own"]), "not asked over a dialog the page has open", await a.dialogs());
  await a.ev(`(answers.push(${J(session)}), document.querySelector("#own").remove(), true)`);
  await a.press("Approve a new device…");
  await d.has("They match", 30_000);
  await a.ready(`document.querySelector(".e2e-enroll-dialog[open] input")`);
  await sleep(12_000);
  ok((await a.dialogs()).length === 1 && !(await a.asks(200)), "nor during Approve a new device…", await a.dialogs());
  await a.type(await d.digits());
  await a.press("Approve");
  await a.ready(`/digits match/.test(document.querySelector(".e2e-enroll-dialog")?.textContent)`);
  await d.press("They match");
  ok(await d.has("Turn off sync here", 40_000), "which adds the browser as before", { a: await a.dialogs(), d: await d.dialogs() });

  // ---- removed
  await b.front();
  const mine = await b.ev(`(async () => { const m = await import("/sagebrush-e2e.js"), acct = (await (await fetch("/api/sync/v1/e2e/chain?from=0")).json()).account; return (await (await m.DeviceKeys.load(acct)).devices()).find((x) => x.current).device.id; })()`);
  await devices(a);
  await a.ev(`me.removeDevice(${J(mine)}).then(() => true)`);
  await (await person())().then((e) => e.waits());
  await b.front();
  await sleep(13_000);
  ok(!(await b.asks(200)), "a browser removed from the account asks nothing any more", await b.dialogs());
  await a.front();
  ok(await a.asks(), "one that is still in does");
  await a.press("Not me");

  // ---- over File → Open, which is no <dialog>
  const key = (P, type, key, code, modifiers = 0) => P.send("Input.dispatchKeyEvent", { type, key, code, modifiers, windowsVirtualKeyCode: key === "Escape" ? 27 : 79 });
  const pressed = async (P, ...k) => { await key(P, "rawKeyDown", ...k); await key(P, "keyUp", ...k); };
  await a.ready(`!document.querySelector("dialog.mfk[open]")`);
  await pressed(a, "Escape", "Escape");
  await a.ready(`!document.querySelector(".sbfprev")`);
  await pressed(a, "o", "KeyO", 2);
  ok(await a.ready(`document.querySelector(".sbfopen [aria-modal=true]")`), "(File → Open is open)");
  const f = await (await person())();
  await f.waits();
  await a.front();
  await sleep(13_000);
  ok(!(await a.asks(200)) && (await a.ev(`!!document.querySelector(".sbfopen")`)), "not asked over File → Open", await a.dialogs());
  await pressed(a, "Escape", "Escape");
  ok(await a.asks(), "but once that is closed", await a.dialogs());

  // ---- signed out, and another account in
  const closed = `!document.querySelector("dialog.mfk[open]")`;
  await first.session(null);
  const other = await first();
  await a.front();
  ok(await a.ready(closed), "signed out in another tab: the question goes away", await a.dialogs());
  const z = await person(Z), z1 = await z();
  ok(await turnOn(z1), "(another account syncs too)");
  const z2 = await (await person(Z))();
  await z2.waits();
  await first.session(Z);
  await other.load();
  await a.front();
  await sleep(13_000);
  ok(!(await a.asks(200)), "another account signed in, which has no keys here: nothing is asked, about its browser or the first one's", await a.dialogs());
  await first.session(A);
  await other.load();
  await a.front();
  ok(await a.asks(), "signed in again, it asks again", await a.dialogs());
  await a.press("Not me");
  await first.session(Z);
  await sleep(23_000);
  ok(!(await a.asks(200)), "another account signed in, which no page here has heard yet: its browser isn't asked about", await a.dialogs());
  await first.session(A);
  await f.press("Cancel");

  // ---- reset and approved again, the page never loaded again
  await d.front();
  const its = (await d.ev(`(async () => { const m = await import("/sagebrush-e2e.js"), acct = (await (await fetch("/api/sync/v1/e2e/chain?from=0")).json()).account; return (await (await m.DeviceKeys.load(acct)).devices()).find((x) => x.current).device.id; })()`));
  await devices(a);
  await a.ev(`me.removeDevice(${J(its)}).then(() => true)`);
  // (as Reset this device… in its Storage panel, before it has seen that it was removed)
  await d.ev(`(async () => { const m = await import("/sagebrush-e2e.js"); await m.resetDevice((await (await fetch("/api/sync/v1/e2e/chain?from=0")).json()).account); return true; })()`);
  await pressed(d, "Escape", "Escape");
  await d.ready(`!document.querySelector(".sbfprev")`);
  await d.storage();
  ok(await d.press("Set up this browser from another device…"), "(a browser removed and reset at once is set up again)", await d.ev(`document.body.innerText.slice(-600)`));
  await approve(a, d, "that browser");
  ok(await d.has("Turn off sync here", 40_000), "(which syncs again)");
  await (await person())().then((x) => x.waits());
  await d.front();
  ok(await d.asks(80_000), "it asks about the next one, with the keys it has now", await d.dialogs());
  await d.press("Not me");

  // ---- its keys forgotten here, what it knew of the account's chain kept
  await d.ev(`new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onerror = () => no(r.error); r.onsuccess = () => { const tx = r.result.transaction("devices", "readwrite"); tx.objectStore("devices").clear(); tx.oncomplete = () => { r.result.close(); ok(true); }; }; })`);
  await d.load();
  await sleep(4000);
  ok(!(await d.fetched()), "a browser whose keys were forgotten fetches nothing for it");
  const bad = [a, b, d].flatMap((P) => P.errors ?? []).filter((e) => /TypeError|ReferenceError/.test(String(e)));
  ok(bad.length === 0, "no page error", bad);
} catch (e) {
  ok(false, "no exception", String(e?.stack ?? e));
} finally {
  for (const x of all) await x.close().catch(() => {});
  await C.stop();
}
console.log(failures ? `${failures} FAILED of ${count}` : `ok: the notebook page asks about a new browser (${count})`);
process.exit(failures ? 1 : 0);
