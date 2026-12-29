// ci: web-runner-sync.1 order=63 runner=bun chrome
// A browser that used the Agents page there was before this one, in headless Chromium, on the built page: its chats, drafts
// and pins are here, that page's own copy of them left as it is; the choices it kept (sb-ui) and the addresses that asked
// for it (?ui=old, ?ui=classic) open this page; the addresses people have kept (?chat=<id>, ?new, an agent's ?pair= link);
// the notebook page's list of chats; and a browser that keeps nothing for the site.
//   bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-ui-switch.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser, fakeAgent } from "./a14-cases.mjs";

const { ok, done } = check("agents-ui-switch");
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`, at = (q) => `${origin}/agents/${q}`;
const KEY = "sagebrush-agents-preview-v1", T = Date.parse("2026-12-20T10:00:00Z");
const chat = (id, title, words, more = {}) => ({ id, title, entries: [{ kind: "user", id: `u-${id}`, mode: "sent", text: words, time: T }, { kind: "turn", turn_id: `t-${id}`, answers: `u-${id}`, here: true, state: "completed", outcome: "completed", parts: [{ kind: "message", id: `m-${id}`, revision: 1, text: `the answer to ${words}`, truncated: false }], tools: {}, attention: {}, started: T, finished: T + 900 }], artifacts: [], applied_seq: 0, closed: [], ...more });
const OLD = JSON.stringify({ current: "c-two", threads: [chat("c-one", "First of the old page", "one"), chat("c-two", "Second of the old page", "two", { pinned: true })] });
let errors; // (the page's exceptions, for a run that stops)
const B = await browser({ args: ["--disable-features=BackForwardCache"] });
try {
  const P = await B.tab();
  errors = async () => P.errors;
  /** The page there is, whatever was asked for, its chats read early. */
  const page = () => P.ev(`(() => { const c = document.body.classList; return { classes: c.contains("ui-next") || c.contains("ui-classic"), early: window.__sbChatsEarly !== undefined, search: location.search }; })()`);
  const isPage = (x) => !x.classes && x.early;
  const go = async (q) => { await P.navigate(at(q)); await P.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb") && document.getElementById("sep-side").hasAttribute("aria-valuenow")`); };
  const titles = () => P.ev(`[...document.querySelectorAll("#threads .thread")].map((b) => b.textContent)`);
  const seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };

  // ---- a new visitor
  await go("");
  const v = await page();
  ok(isPage(v), "a first visit: the page", v);
  ok(await P.ev(`document.title === "Sagebrush" && !/preview|scripted/i.test(document.querySelector("meta[name=description]").content)`), "its title and description don't call it a preview");

  // ---- somebody who used the old page: their chats, pin and draft
  await P.ev(`(localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(OLD)}), localStorage.setItem("sagebrush-agents-drafts-v1", JSON.stringify({ "c-one": "a draft of before" })), true)`);
  await go("");
  ok(isPage(await page()) && (await seen(`document.querySelectorAll("#threads .thread").length >= 2`)), "a browser with the old page's chats: the page");
  const l = await titles();
  ok(l.indexOf("Second of the old page") >= 0 && l.indexOf("Second of the old page") < l.indexOf("First of the old page"), "…has them all, the pinned one first", l);
  ok((await P.ev(`localStorage.getItem(${JSON.stringify(KEY)})`)) === OLD, "…and leaves the old page's own copy as it is");

  // ---- the addresses people have kept
  await go("?chat=c-one");
  ok(isPage(await page()) && (await seen(`document.querySelector("#log").textContent.includes("the answer to one")`)) && (await P.composer()).includes("a draft of before"), "?chat=<id>: that chat, with its draft", await P.composer());
  await go("?new");
  ok(await seen(`!document.body.classList.contains("file-main") && !document.querySelector("#log .user") && document.querySelector("#who").getClientRects().length > 0`), "?new: a new chat");
  await P.ev(`(document.querySelector("#who").click(), true)`);
  // (…once the page knows that nobody does)
  await seen(`/Nobody answers/.test(document.querySelector("#who-info").innerText)`);
  const who = await P.ev(`document.querySelector("#who-info").innerText`);
  ok(/Nobody answers in this chat yet/.test(who) && !who.includes("Use your own Claude"), "…whose status names no button that isn't on this page", who);
  const A = fakeAgent({ name: "Claude" });
  try {
    await P.navigate(at(`?pair=123-456&port=${A.port}`));
    ok(await seen(`[...document.querySelectorAll("dialog[open], .sbag-dlg")].some((d) => /Connect/.test(d.textContent))`), "an agent's ?pair= link: its Connect is asked about");
  } finally { A.stop?.(); }

  // ---- the notebook page's list of the chats
  await P.ev(`window.__sbChatStore.flush().then(() => true)`);
  await P.navigate(at("?chat=c-one"));
  await P.until(`!!window.__sbChatStore`);
  await P.ev(`(async () => { const b = [...document.querySelectorAll("#threads .thread")].length; await window.__sbChatStore.flush(); return b; })()`);
  await P.ev(`(() => { const k = "sagebrush-agents-index-v1", v = JSON.parse(localStorage.getItem(k)); v.threads.push({ id: "c-three", title: "Third, of the new page" }); localStorage.setItem(k, JSON.stringify(v)); localStorage.setItem("sagebrush-files-sidebar", "1"); return true; })()`);
  const listed = async () => { await P.send("Page.navigate", { url: `${origin}/` }); await seen(`location.pathname === "/"`); await seen(`document.querySelectorAll("#wssidebar .thread").length > 0`, 20_000); return P.ev(`[...document.querySelectorAll("#wssidebar .thread")].map((b) => b.textContent)`); };
  const nb = await listed();
  ok(nb.includes("Third, of the new page") && nb.includes("First of the old page"), "the notebook page lists the new page's chats too", nb);

  // ---- the old page, asked for by an address or by what the browser kept
  for (const [q, kept] of [["?ui=old", null], ["?ui=classic", null], ["", "classic"], ["", "next"], ["?ui=next", "classic"]]) {
    await P.ev(`(${kept ? `localStorage.setItem("sb-ui", ${JSON.stringify(kept)})` : `localStorage.removeItem("sb-ui")`}, true)`);
    await go(q);
    const x = await page(), there = await seen(`["First of the old page", "Second of the old page"].every((t) => [...document.querySelectorAll("#threads .thread")].some((b) => b.textContent.includes(t)))`);
    ok(isPage(x) && there, `${q || "no query"}${kept ? `, sb-ui=${kept} kept` : ""}: this page, with every chat`, [x, await titles()]);
  }

  // ---- a browser that keeps nothing for the site
  const { identifier } = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.pathname === "/agents/") for (const n of ["localStorage", "sessionStorage"]) Object.defineProperty(window, n, { configurable: true, get() { throw new DOMException("no", "SecurityError"); } });` }).then((r) => r.result ?? r);
  await go("");
  ok(isPage(await page()), "no storage at all: the page", await page());
  await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  ok(P.errors.length === 0, "no exceptions on the page", P.errors);
} catch (e) {
  ok(false, "stopped", [String(e?.stack ?? e).slice(0, 300), await errors?.()]);
} finally {
  await B.close();
  dist?.kill("SIGKILL");
}
done();
