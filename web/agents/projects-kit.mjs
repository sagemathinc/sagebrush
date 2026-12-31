// ci: none (imported by the suites of projects in the chat list, not one itself)
// The Agents page in headless Chrome with two assembled hosts paired, lite and big-server, for the suites about projects,
// the bookmarks, the history and where an agent runs:
// the list as text, its menus, a project made, agents put in it, and a real drag with the mouse.
//   SHOTS=<a folder that is there>: pictures
import { spawn } from "node:child_process";
import { chmodSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/test/host-yes.mjs";
import { projectsOf } from "../../host/src/global/projects.ts";
import { check, tempHome, until } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname, js = JSON.stringify;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export { until };

/** For a headless Chrome on a machine without a mouse, which says "(hover: none)": the page is beside a mouse, till a suite says touch. */
export const MOUSE = ["--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2"];
/** `run(K)`, then everything is stopped. */
export async function rig(suite, run, chromeArgs = []) {
  const { ok, done } = check(suite);
  let dist, who = "acct-1";
  const port = await startServe(() => (dist = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
    const u = new URL(r.url);
    if (u.pathname === "/api/share/me") return !who ? new Response("", { status: 401 }) : Response.json({ account_id: who, name: "Ada", email: "ada@example.com", usage: 0, limits: null });
    const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
    for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
    return new Response(a.body, { status: a.status, headers });
  } });
  const origin = `http://127.0.0.1:${site.port}`, home = tempHome(`sb-${suite}-`);
  chmodSync(join(STUBS, "claude"), 0o755);
  process.env.STUB_LOG = join(home, "stub.log");
  const start = (name, port = 0) => startHost({ dir: join(home, name), name, home, work: join(home, `${name}-w`), port, origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: null }, log: () => {} });
  const H1 = start("lite"), H2 = start("big-server"), stopped = new Set(), B = await browser({ args: chromeArgs });
  try {
    /** Everything done in one browser: this one's page is P. */
    const kitOf = async (P) => {
    const seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
    const K = {
      ok, P, B, H1, H2, origin, seen, start, home,
      idOf: (H) => H.transport.keys.id,
      stop: async (H) => { stopped.add(H); await H.stop(); },
      names: (H) => [...projectsOf(H.global.all()).values()],
      chat: (H, title) => H.chats.create("claude", title).id,
      shot: async (name) => { if (process.env.SHOTS) { await sleep(250); writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); } },
      /** somebody else signed in in another tab: the page hasn't heard */
      as(id) { who = id; },
      /** the site says from now on that `id` is signed in here (null: nobody), and the page is looked at again */
      async signed(id) { who = id; await sleep(5100); await P.ev(`(window.dispatchEvent(new Event("focus")), true)`); },
      dark: (on) => P.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: on ? "dark" : "light" }] }),
      size: (width, height, mobile = false) => P.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }),
      async pair(H) {
        const q = new URLSearchParams(String(H.transport.pairing().query)); q.delete("relay");
        await P.navigate(`${origin}/agents/?speed=20&n=${Math.random()}#${q}`);
        await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
        await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
        await P.until(`!!document.querySelector('#threads .thost[data-key="host:${H.transport.keys.id}"] .conn.on')`, 20_000);
      },
      /** (and it's settled whose this browser's copy is, a moment after: what is pressed before that is asked about.
       *  asked: it's asked whose it is, and the suite answers) */
      async open({ asked = false } = {}) { const n = Math.random(); await P.navigate(`${origin}/agents/?speed=20&n=${n}`); await P.until(`document.querySelectorAll("#threads .thost-name").length >= 3 && document.querySelectorAll("#threads .conn.on").length === ${2 - stopped.size}`, 20_000); if (!asked) await P.until(`localStorage.getItem("sb-global-whose") === null`, 20_000); },
      press: (sel) => P.ev(`(document.querySelector(${js(sel)}).click(), true)`),
      row: (id) => `#threads .thread[data-thread="${id}"]`,
      sec: (key) => `#threads .thost[data-key="${/^pj-/.test(key) ? "project:" : ""}${key}"]`,
      /** a row of an open menu, by how it begins, pressed */
      menu: ".tmenu button, .new-menu button",
      async item(label) { await P.until(`[...document.querySelectorAll("${K.menu}")].some((b) => b.textContent.startsWith(${js(label)}))`); await P.ev(`([...document.querySelectorAll("${K.menu}")].find((b) => b.textContent.startsWith(${js(label)})).click(), true)`); },
      /** The list: each section's name, and its chats. */
      LIST: `(() => { const out = []; for (const e of document.querySelectorAll("#threads > *")) { if (e.matches(".thost")) out.push([e.querySelector(".thost-name").textContent]); else if (e.matches(".trow")) (out.at(-1) ?? (out.push(["-"]), out.at(-1))).push(e.querySelector(".tname").textContent); } return out; })()`,
      list: () => P.ev(K.LIST),
      /** whether a section (by its name) has exactly these chats, in any order */
      has: (name, chats, ms) => seen(`${js([...chats].sort().join())} === (${K.LIST}.find((s) => s[0] === ${js(name)}) ?? ["", "no such section"]).slice(1).sort().join()`, ms),
      said: () => P.ev(`(() => { const t = document.querySelector("#toast"); return t && !t.hidden ? t.innerText : ""; })()`),
      /** a project made in the page: its id */
      async project(name) {
        await K.press("#new"); await K.item("New project…");
        await P.until(`!!document.querySelector("dialog.project-dlg[open] input")`);
        await P.ev(`(() => { const d = document.querySelector("dialog.project-dlg[open]"), i = d.querySelector("input"); i.value = ${js(name)}; i.dispatchEvent(new Event("input")); d.querySelector(".row .primary").click(); return true; })()`);
        await P.until(`!document.querySelector("dialog.project-dlg[open]")`);
        return until(() => K.names(H1).find((p) => p.name === name)?.id && K.names(H2).find((p) => p.name === name)?.id);
      },
      /** the middle of an element, in the window */
      at: (sel, block = "nearest") => P.ev(`(() => { const e = document.querySelector(${js(sel)}); e.scrollIntoView({ block: ${js(block)} }); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + Math.min(r.width / 2, 60)), y: Math.round(r.top + r.height / 2) }; })()`),
      mouse: (type, p, more = {}) => P.send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...more }),
      /** A real drag from `sel` with the mouse: pressed and moved. */
      async drag(sel) {
        await P.until(`!!document.querySelector(${js(sel)})`);
        const from = await K.at(sel);
        await K.mouse("mousePressed", from); await K.mouse("mouseMoved", { x: from.x + 4, y: from.y + 4 }); await K.mouse("mouseMoved", { x: from.x + 12, y: from.y + 8 });
        if (!(await P.ev(`!!document.querySelector("#threads .trow.dragging")`))) { await K.mouse("mouseReleased", from); throw new Error(`no drag began at ${sel}`); }
        let last = from;
        return {
          /** (a row is brought to the list's middle, for near its edges the list scrolls) */
          async over(p) { last = typeof p === "string" ? await K.at(p, "center") : p; await K.mouse("mouseMoved", last); return last; },
          wheel: (deltaY) => P.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: last.x, y: last.y, deltaX: 0, deltaY, buttons: 1 }),
          drop: () => K.mouse("mouseReleased", last),
          async shot(name) { if (process.env.SHOTS) await K.shot(name); },
          /** Escape, the button still down */
          async escape() { for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); },
          async cancel() { await this.escape(); await K.mouse("mouseReleased", last); },
        };
      },
      /** …and of what the browser drags itself (a file's row, a place's, a section's): its own drag begins, and its events are given on. */
      async dragged(sel) {
        await P.send("Input.setInterceptDrags", { enabled: true });
        await P.until(`!!document.querySelector(${js(sel)})`);
        const from = await K.at(sel), begun = new Promise((r) => { const f = (m) => { if (m.sessionId === P.sessionId && m.method === "Input.dragIntercepted") { B.handlers.delete(f); r(m.params.data); } }; B.handlers.add(f); setTimeout(() => { B.handlers.delete(f); r(null); }, 5000); });
        await K.mouse("mousePressed", from); await K.mouse("mouseMoved", { x: from.x + 4, y: from.y + 4 }); await K.mouse("mouseMoved", { x: from.x + 12, y: from.y + 8 });
        const data = await begun;
        if (!data) throw new Error(`no drag began at ${sel}`);
        let last = from, first = true;
        const to = async (type, p) => { last = p; await P.send("Input.dispatchDragEvent", { type, x: p.x, y: p.y, data }); };
        return {
          /** (twice: the browser tells the page of the first one over another element as dragenter only. A row is brought to
           *  the list's middle, for near its edges the list scrolls) */
          async over(p) { const q = typeof p === "string" ? await K.at(p, "center") : p; if (first) { first = false; await to("dragEnter", q); } await to("dragOver", q); await to("dragOver", q); return q; },
          async drop() { await to("drop", last); await K.mouse("mouseReleased", last); await P.send("Input.setInterceptDrags", { enabled: false }); },
          /** (a picture taken ends the drag's own state in the browser: pointed there anew) */
          async shot(name) { if (process.env.SHOTS) { await K.shot(name); await to("dragEnter", last); await to("dragOver", last); await to("dragOver", last); } },
          /** as Escape does */
          async cancel() { await to("dragCancel", last); await K.mouse("mouseReleased", last); await P.send("Input.setInterceptDrags", { enabled: false }); },
        };
      },
    };
    await P.navigate(`${origin}/agents/?speed=20&setup=1`);
    await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
    pages.push(P);
    return K;
    };
    const pages = [], K = await kitOf(await B.tab());
    /** Another browser of the same person's: nothing in it yet. */
    K.another = async () => { const { browserContextId } = await B.send("Target.createBrowserContext"); return kitOf(await B.attach((await B.send("Target.createTarget", { url: "about:blank", browserContextId, width: 1280, height: 900 })).targetId)); };
    await run(K);
    ok(pages.every((P) => !P.errors.length), "no error on the page", pages.map((P) => P.errors));
  } catch (e) { ok(false, `it ran to its end: ${e.stack}`); }
  await B.close();
  for (const H of [H1, H2]) if (!stopped.has(H)) H.stop();
  site.stop(true); dist.kill();
  done();
}
