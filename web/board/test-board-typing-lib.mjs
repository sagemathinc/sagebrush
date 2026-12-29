// ci: none (imported by web/board/test-board-typing.mjs and test-board-typing-others.mjs, not a test itself)
// What the two share: the built site and headless Chromium, a board of the workspace opened in one tab (`A`) and written by
// another writer in a second one (`agent`), and the keys and clicks that open its items and write in them. Several runs go side
// by side, each in a browser of its own: only one tab of a browser is in front, as the one a person writes in.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";
import { connectCDP } from "./find-test-cdp.mjs";
import { serve } from "./test-board-journal-lib.mjs";

export const KEEP_AT_MOST_MS = 2000; // (typing.ts)
export const SAVED_MS = 700; // (and the time a loaded machine takes to write it)
const { origin, stop } = await serve({ "": process.env.SB_DIST ?? new URL("../dist", import.meta.url).pathname });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const J = JSON.stringify, W = "window.sagebrush.workspace", S = "window.sagebrush.board.snapshot()";
const fails = [];
let checks = 0;
const check = (ok, what, got) => { checks++; console.log((ok ? "  ok " : "  -- ") + what); if (!ok) fails.push(what + (got === undefined ? "" : "  " + J(got)?.slice(0, 700))); return !!ok; };
export const near = async (f, ms = 15000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await f().catch(() => false)) return true; await sleep(60); } return false; };

/** Each of `runs` with all of it, side by side; ends the process, `name` said. */
export async function typing(name, ...runs) {
  await Promise.all(runs.map(alone));
  stop();
  if (fails.length) { for (const f of fails) console.log("FAIL " + f); console.log(`${fails.length} of ${checks} failed`); process.exit(1); }
  console.log(`ok: ${name} (${checks} checks)`);
  process.exit(0);
}
async function alone(run) {
  const profile = mkdtempSync(join(tmpdir(), "sb-typing-prof-"));
  const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,800", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  chrome.stderr.on("data", () => {});
  const port = await devtoolsPort(profile, 60_000, { child: chrome });
  async function tab() {
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
    const errors = [], paused = [];
    let c = null;
    c = await connectCDP(t.webSocketDebuggerUrl, { onEvent: (m) => {
      if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? "?");
      if (m.method === "Fetch.requestPaused") paused.push(m.params.requestId);
      // (asked whether to leave: yes)
      if (m.method === "Page.javascriptDialogOpening") c.send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
    } });
    for (const m of ["Page.enable", "Runtime.enable"]) await c.send(m);
    const ev = async (expression) => { const r = await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
    const until = async (expr, ms = 15000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } return false; };
    const close = () => fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
    return { ...c, ev, until, errors, paused, close, front: () => c.send("Page.bringToFront"), go: (url) => c.send("Page.navigate", { url }) };
  }
  const errors = [];
  try {
    const B = await tab();
    // (the page the person writes in: one that can be another by the next line, `replace`)
    let at = await tab();
    const A = Object.fromEntries(["ev", "until", "front", "go", "send"].map((k) => [k, (...a) => at[k](...a)]));
    A.replace = async (how) => { const old = at; at = await tab(); errors.push(at.errors); if (how === "crash") { old.send("Page.crash").catch(() => {}); await sleep(200); } await old.close(); };
    errors.push(at.errors, B.errors);
    await A.front();
    await A.go(`${origin}/board/?new=python`);
    check(await A.until(`/doc=local:/.test(location.search) && !!window.sagebrush?.board?.snapshot?.()?.doc`, 60000), "(a board of the workspace)");
    const id = await A.ev(`new URLSearchParams(location.search).get('doc').slice('local:'.length)`);
    await B.go(origin + "/");
    await B.until(`!!${W}`, 60000);
    let path;
    const where = async () => (path = await B.ev(`${W}.list("/").then((l) => l.find((e) => e.kind === "board" && e.ref === ${J(id)})?.path)`));
    check(await near(where), "(…in the files)");
    const agent = (f) => B.ev(`(async () => { for (;;) try { const p = (await ${W}.list("/")).find((e) => e.kind === "board" && e.ref === ${J(id)}).path, r = await ${W}.read(p), d = structuredClone(r.content); (${f})(d); return (await ${W}.write(p, d, { base: r.rev })).rev; } catch (e) { if (e.code !== "conflict" && e.code !== "missing") throw e; } })()`);
    // (a file renamed meanwhile: asked again)
    const file = async () => { for (let i = 0; ; i++) { await where(); try { return await B.ev(`${W}.read(${J(path)}).then((r) => r.content)`); } catch (e) { if (i > 5) throw e; } } };
    const boards = () => B.ev(`${W}.list("/").then((l) => l.filter((e) => e.kind === "board").map((e) => e.path))`);
    const node = (d, k) => { let f; const walk = (ns) => { for (const n of ns ?? []) { if (n.id === k) f = n; walk(n.children); } }; walk(d.nodes); return f; };
    const has = (k, p = "true") => `(() => { const n = ${S}.doc.nodes.find((n) => n.id === ${J(k)}); return !!n && (${p}); })()`;
    // (what a board from elsewhere needs to be drawn, held back: KaTeX's file, or a picture's bytes; `wait`: it is asked for,
    //  `go`: it comes)
    const held = {
      KaTeX: {
        put: `n.text = (n.text ?? "") + " $x^2$";`,
        // (asked of the server, not of the site's service worker, which is another target)
        hold: async () => { await A.send("Network.enable"); await A.send("Network.setBypassServiceWorker", { bypass: true }); await A.send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-math*" }] }); },
        wait: () => near(async () => at.paused.length > 0),
        go: async () => { for (const requestId of at.paused.splice(0)) await A.send("Fetch.continueRequest", { requestId }); await A.send("Fetch.disable"); },
      },
      "a picture": {
        put: `n.image = "img-0123456789abcdef"; (d.images ??= {})[n.image] = { w: 40, h: 30 };`,
        hold: () => A.ev(`(() => { const get = IDBObjectStore.prototype.get; window.__held = []; IDBObjectStore.prototype.get = function (k) { return window.__held && k === "img-0123456789abcdef" ? { set onsuccess(f) { window.__held.push(f); } } : get.call(this, k); }; return 1; })()`),
        wait: () => A.until("window.__held.length > 0"),
        go: () => A.ev("(() => { const l = window.__held; window.__held = null; for (const f of l) f(); return 1; })()"),
      },
    };
    const inFile = (f, ms = 3000) => near(async () => f(await file()), ms);
    const mouse = (t, type, x, y, clickCount = 1) => t.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount });
    const twice = async (t, p) => { for (const n of [1, 2]) { await mouse(t, "mousePressed", p.x, p.y, n); await mouse(t, "mouseReleased", p.x, p.y, n); } };
    const press = async (key, mods = 0, t = A) => { const code = key.length === 1 ? "Key" + key.toUpperCase() : key, vk = key.length === 1 ? key.toUpperCase().charCodeAt(0) : { Escape: 27, End: 35, Enter: 13, ArrowLeft: 37 }[key]; for (const type of ["rawKeyDown", "keyUp"]) await t.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers: mods }); };
    const type = (text, t = A) => t.send("Input.insertText", { text });
    const saved = (t = A) => t.until(`window.sagebrush.saveLog && (async () => { const q = window.sagebrush.wsFlush(); await q; return window.sagebrush.wsFlush() === q; })()`);
    const opened = async (t) => {
      await t.until(`!!window.sagebrush?.board?.snapshot?.()?.doc && ${S}.items.length > 0`, 60000);
      await t.ev(`window.sagebrush.board.editing(true), window.board.setCamera({ x: -120, y: -260, z: 1 }), window.board.render(), 1`);
      await sleep(150);
    };
    const BOARD = `d.title = "Shared"; delete d.pages; d.nodes = [{ id: "a", title: "Plan", text: "first line\\n\\nlast line", x: 0, y: 0 }, { id: "b", text: "a second note", x: 340, y: 0 }, { id: "c", text: "a third note", x: 680, y: 0 }, { id: "k", code: "x = 40", x: 0, y: 220 }, { id: "g", kind: "group", text: "a group's text", x: 340, y: 220, w: 240, h: 120, children: [] }, { id: "q", kind: "ask", input: "text", text: "Why?", x: 680, y: 220 }]; d.edges = [{ from: "a", to: "b", label: "then" }];`;
    // (the board as at first, in a page just opened)
    const start = async (t = A) => {
      await t.go(origin + "/");
      await t.until(`!!${W} && !location.pathname.startsWith("/board")`, 60000);
      if (process.env.TRACE) console.log("start", J(await boards()), J(await B.ev(`Object.entries(localStorage).filter(([k]) => k.includes("pending")).map(([k, v]) => k + v.slice(0, 40))`)));
      await where();
      // (…and nothing a page before left on it as it ended)
      await B.ev(`Object.keys(localStorage).filter((k) => /^sagebrush-board-(left|typed):/.test(k)).forEach((k) => localStorage.removeItem(k))`);
      await agent(`(d) => { ${BOARD} }`);
      await t.front();
      await t.go(`${origin}/board/?doc=local:${id}`);
      await opened(t);
    };
    // (opened again: what a person finds)
    const again = async () => { await A.front(); await A.go(`${origin}/board/?doc=local:${id}`); await opened(A); return A.ev(S + ".doc"); };
    const spot = (k, t = A) => t.ev(`(() => { window.board.render(); const s = ${S}, i = s.items.find((i) => i.id === ${J(k)}), r = window.board.el.getBoundingClientRect(), c = s.camera; return { x: r.left + (i.x + i.w / 2 - c.x) * c.z, y: r.top + (i.y + ${k === "g" ? 14 : "i.h / 2"} - c.y) * c.z }; })()`);
    const write = async (k, t = A) => {
      await t.front();
      // (drawn anew at that moment, as its fonts come say: clicked once more)
      for (let i = 0; ; i++) {
        const p = await spot(k, t);
        await twice(t, p);
        if (await t.until(`!!document.querySelector(".board-editing")`, 4000)) break;
        if (i > 1) throw new Error(`${k} isn't being written in: ` + J([p, await t.ev(`[document.elementFromPoint(${p.x}, ${p.y})?.outerHTML.slice(0, 200), ${S}.items.map((i) => [i.id, i.y, i.h])]`)]));
      }
      // (the new editor's file, the first time, on a busy machine a while later: its field takes the place of the first one)
      await t.until(`!!document.querySelector(".board-editing .me")`);
      await sleep(120);
      await press("End", 2, t);
    };
    const FIELD = `[...document.querySelectorAll(".board-editing textarea, .board-editing .me, .board-editing .be-block, .board-editing [contenteditable]")].map((x) => x.value ?? x.textContent).join("|")`;
    // (the field being written in, its caret, and that it is the very one from before)
    const mark = () => A.ev(`(window.__at = document.activeElement, 1)`);
    const same = () => A.ev(`!!document.querySelector(".board-editing") && document.activeElement === window.__at && window.__at !== document.body`);
    const label = async () => {
      const p = await A.ev(`(() => { const s = ${S}, e = s.edges[0], r = window.board.el.getBoundingClientRect(), c = s.camera; return { x: r.left + ((e.lx ?? 300) - c.x) * c.z, y: r.top + ((e.ly ?? 20) - c.y) * c.z }; })()`);
      await twice(A, p);
      await A.until(`!!document.querySelector(".board-edge-editor .be-label")`);
      await A.ev(`document.querySelector(".board-edge-editor .be-label").focus(), 1`);
      await press("End");
    };
    const TITLE = '[data-sbb="title"]';
    const title = async () => { await A.ev(`document.querySelector(${J(TITLE)}).click(), 1`); if (!await A.until(`!!document.querySelector(${J(TITLE + " input")})`, 3000)) throw new Error("the title isn't being written"); };
    await run({ A, B, id, origin, tab, errors, check, agent, file, boards, node, has, held, inFile, twice, press, type, saved, opened, start, again, spot, write, FIELD, mark, same, label, TITLE, title, where });
    const thrown = errors.flat();
    check(!thrown.length, "no error on any page", thrown.slice(0, 3));
  } catch (e) { fails.push("threw: " + (e?.stack ?? e)); }
  finally { chrome.kill(); await sleep(300); try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {} }
}
