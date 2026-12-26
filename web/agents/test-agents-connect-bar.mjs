// ci: web-runner order=167 runner=bun chrome
// Connecting an agent on the Agents page and the bar that says what it may do, in headless Chromium on the built page
// (SAGEBRUSH_AGENTS=1), old and new: the Connect dialog has the one way there is (the link an agent gives), and from the
// page's load to Revoke and a reload it asks the site nothing of the remotes' service (/api/remote). Once allowed, what
// the agent may do is a small icon in the message box's row, whose menu opens above it, by mouse and by keyboard, and at
// a phone's width. The classic page shows every example message in a new chat. And in Safari, where Connect only says why
// it can't, closing that puts the focus back on the button by Send.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-connect-bar.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { SAFARI } from "../workspace/agent-ui.ts";
import { BAR_CLEAR } from "../workspace/agent-bar-check.mjs";
import { browser, fakeAgent, pair } from "./a14-cases.mjs";

const SAFARI_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15";
const { ok, done } = check("agents-connect-bar");
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = `http://127.0.0.1:${port}`;
const B = await browser();
try {
  for (const ui of ["classic", "next"]) {
    const P = await B.tab(), asked = [], sockets = [];
    B.handlers.add((m) => {
      if (m.sessionId !== P.sessionId) return;
      if (m.method === "Network.requestWillBeSent") asked.push(new URL(m.params.request.url));
      if (m.method === "Network.webSocketCreated") sockets.push(new URL(m.params.url));
    });
    await P.send("Network.enable");
    const seen = async (expr, ms = 5000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
    const say = (what) => `${ui}: ${what}`;

    // ---- the Connect dialog: one way, an agent's link
    await P.navigate(`${site}/agents/?ui=${ui}&chat`);
    // (pressed until it opens: the button is the page's once its workspace is open)
    await P.until(`[...document.querySelectorAll(".sbag-dlg h2")].some((h) => h.textContent === "Connect an agent") || (document.querySelector("#connect").click(), false)`);
    // (whatever the dialog asks for as it opens is asked by then)
    await P.ev(`new Promise((r) => setTimeout(r, 1000))`);
    const d = await P.ev(`[...document.querySelectorAll(".sbag-dlg")].at(-1).textContent`);
    ok(/Link/.test(d) && !/Chat here|your computers/i.test(d), say("the Connect dialog asks for the agent's link, and offers no other computer"), d);

    // ---- connected
    const A = fakeAgent({ name: "Claude" });
    try {
      await pair(P, A, site, "page");
      if (await P.ev(`document.body.classList.contains("file-main")`)) await P.ev(`(document.querySelector("#new").click(), true)`);
      ok(await seen(`/Claude/.test(document.querySelector("#who").textContent) && /on your computer/.test(document.querySelector("#who").textContent)`), say("allowed: Claude, on your computer"), await P.ev(`document.querySelector("#who").textContent`));
      ok(await seen(`${BAR_CLEAR} === true`), say("the agent's bar is in its own row, over nothing the person types in or reads"), await P.ev(BAR_CLEAR));
      const foot = await P.ev(`(() => {
        const b = document.querySelector(".sbag-bar"), chip = b.querySelector("button.chip"), r = chip.getBoundingClientRect(), words = chip.querySelector(".words"), ico = chip.querySelector(".ico"), f = document.querySelector(".composer-wrap > [data-sbag-slot]");
        return { inRow: b.parentElement.matches(".composer .row > [data-sbag-footer]"), first: b.parentElement === document.querySelector(".composer .row").firstElementChild, w: Math.round(r.width), h: Math.round(r.height), ico: ico.getBoundingClientRect().width === 16 && getComputedStyle(ico).maskImage.startsWith("url("),
          wordsW: Math.round(words.getBoundingClientRect().width), words: words.textContent, title: chip.title, above: f.childElementCount === 0 && f.getBoundingClientRect().height === 0 };
      })()`);
      ok(foot.inRow && foot.first && foot.above && foot.ico && foot.w <= 32 && foot.h <= 28 && foot.wordsW <= 1 && /^Claude · /.test(foot.words) && /^Claude on your computer: /.test(foot.title), say("what it may do is a small icon at the start of the message box's row (the row above it empty, of no height), its words kept for a screen reader and as its title"), foot);
      const open = `document.querySelector(".sbag-bar").classList.contains("open")`, onIcon = `document.activeElement === document.querySelector(".sbag-bar button.chip")`;
      const escape = `(document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`;
      await P.ev(`(document.querySelector(".sbag-bar button.chip").click(), true)`);
      await seen(open);
      const menu = await P.ev(`(() => { const m = document.querySelector(".sbag-bar .menu").getBoundingClientRect(), c = document.querySelector(".sbag-bar button.chip").getBoundingClientRect();
        return { items: [...document.querySelectorAll(".sbag-bar .menu [role=menuitem]")].map((b) => b.textContent), full: document.querySelector(".sbag-bar .menu .full").textContent,
          above: m.bottom <= c.top, inside: m.left >= 0 && m.right <= innerWidth && m.top >= 0 && m.bottom <= innerHeight, focus: document.activeElement?.textContent }; })()`);
      ok(menu.items.includes("Revoke") && /^Claude on your computer: /.test(menu.full) && menu.above && menu.inside && menu.focus === menu.items[0], say("a click on it opens its menu above it, inside the window: the whole sentence and its controls, the first focused"), menu);
      await P.ev(escape);
      ok(await seen(`!${open} && ${onIcon}`), say("Escape closes it, back on the icon"));
      await P.ev(`(document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })), true)`);
      const kb = await seen(`${open} && document.activeElement?.getAttribute("role") === "menuitem"`);
      await P.ev(escape);
      ok(kb && (await seen(`!${open} && ${onIcon}`)), say("by keyboard too: ArrowDown opens it on its first control, Escape closes it"));
      // (a phone's width: the side list slides off to the left first, and only then is there nothing of it over the row)
      await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
      const slid = await seen(`innerWidth === 390 && document.querySelector("nav.side").getBoundingClientRect().right <= 0`);
      const phone = await P.ev(`(() => { const c = document.querySelector(".composer").getBoundingClientRect(), i = document.querySelector(".sbag-bar button.chip").getBoundingClientRect(), s = document.querySelector("#send").getBoundingClientRect();
        return { icon: i.width > 0 && i.left >= c.left && i.right <= c.right, send: s.width > 0 && s.right <= innerWidth && s.left >= 0 }; })()`);
      const clear = await P.ev(BAR_CLEAR);
      ok(slid && phone.icon && phone.send && clear === true, say("at a phone's width the icon stays in that row, over nothing, and Send stays in view"), { slid, phone, clear });
      await P.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

      // ---- a chat with it
      await P.ev(`(document.querySelector("#new").click(), true)`);
      // (every one, by checkVisibility with visibility and opacity: a hidden one would still take the click below)
      const tries = `[...document.querySelectorAll("[data-try]")].map((x) => x.checkVisibility({ visibilityProperty: true, opacityProperty: true }))`;
      if (ui === "classic") ok(await seen(`((b) => b.length > 0 && b.every(Boolean))(${tries})`), say("a new chat shows its example messages, every one"), await P.ev(tries));
      await P.ev(`(document.querySelector("[data-try]").click(), true)`);
      await P.until(`document.querySelectorAll(".turn").length > 0 && document.querySelector("#stop").hidden`);
      await P.ev(`new Promise((r) => setTimeout(r, 500))`); // (the chats are saved 300 ms after a change)

      // ---- ended, and the page loaded again, as Safari has it
      await P.ev(`([...document.querySelectorAll(".sbag-bar button")].find((b) => b.textContent === "Revoke").click(), true)`);
      ok(await seen(`!document.querySelector(".sbag-bar")`), say("Revoke: the bar goes"));
      await P.send("Emulation.setUserAgentOverride", { userAgent: SAFARI_UA });
      await P.reload();
      await P.ev(`new Promise((r) => setTimeout(r, 1000))`);
      const key = async (k, code) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: code, ...(k === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }); };
      const by = `document.querySelector("#send-hint-act")`, dlg = `document.querySelector(".sbag-dlg")`;
      await seen(`${by}.checkVisibility()`);
      await P.ev(`(${by}.focus(), true)`);
      await key("Enter", 13);
      const said = (await seen(`!!${dlg}`)) && (await P.ev(`${dlg}.textContent`));
      for (let i = 0; i < 20 && !(await P.ev(`!!document.activeElement.closest?.(".sbag-dlg button")`)); i++) await key("Tab", 9);
      await key("Enter", 13);
      const shut = await seen(`!${dlg}`), on = await P.ev(`document.activeElement.id || document.activeElement.tagName`);
      ok(String(said).includes(SAFARI) && shut && on === "send-hint-act", say("in Safari, Connect by Send says why it can't; closed by the keyboard, the focus is back on it"), { said, shut, on });
    } finally { A.stop(); }
    const remote = [...asked, ...sockets].filter((u) => u.pathname.startsWith("/api/remote"));
    ok(asked.some((u) => u.pathname === "/agents/") && sockets.some((u) => u.port === String(A.port)) && remote.length === 0, say("all along, nothing asked of the remotes' service"), { asked: asked.length, sockets: sockets.map(String), remote: remote.map(String) });
    ok(P.errors.length === 0, say("no exceptions on the page"), P.errors);
  }
} catch (e) {
  ok(false, "stopped", String(e?.stack ?? e).slice(0, 600));
} finally {
  await B.close();
  dist?.kill("SIGKILL");
}
done();
