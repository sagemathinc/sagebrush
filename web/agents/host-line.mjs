// ci: none (shared by the suites about how a host's connection comes back; not shipped)
// The page in headless Chromium, paired with an assembled host through a line that can be cut, on a clock the suite holds:
// what the page does after a while (a timer of HELD ms or more) is done when the suite says so much time has gone by, and
// the clock stands still while a try to reach the host is under way. So a try is counted at the moment it's due, however
// busy the machine is.
import { spawn } from "node:child_process";
import { connect as dialTcp, createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { browser } from "./a14-cases.mjs";

const HELD = 400, STEP = 250;
const STATE = `document.querySelector("#threads .thost .conn")?.classList`;
export const ON = `!!${STATE}?.contains("on")`, OFF = `!!${STATE} && !${STATE}.contains("on") && !${STATE}.contains("wait")`;
// (in the page. A shorter timer runs as ever, and so does everything until the suite holds the clock (localStorage __held,
//  read as a page loads); `tries`: when each socket to the host was made; `ended`: what the last one that closed was closed
//  with)
const PAGE = `(() => {
  let hidden = false;
  Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
  Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => hidden });
  window.__look = (on) => { hidden = !on; document.dispatchEvent(new Event("visibilitychange")); return true; };
  try { if (localStorage.getItem("__held") !== "1") return; } catch { return; }
  const later = window.setTimeout.bind(window), every = window.setInterval.bind(window), drop = window.clearTimeout.bind(window);
  const wall = Date.now(), steady = performance.now(), held = new Map(), tries = (window.__tries = []);
  let t = 0, slept = 0, n = 1e9;
  Date.now = () => wall + t + slept;
  performance.now = () => steady + t;
  const hold = (f, ms, again, a) => { held.set(++n, { at: t + ms, every: again ? ms : 0, run: () => f(...a) }); return n; };
  window.setTimeout = (f, ms = 0, ...a) => (ms < ${HELD} || typeof f !== "function" ? later(f, ms, ...a) : hold(f, ms, false, a));
  window.setInterval = (f, ms = 0, ...a) => (ms < ${HELD} || typeof f !== "function" ? every(f, ms, ...a) : hold(f, ms, true, a));
  window.clearTimeout = window.clearInterval = (id) => { if (!held.delete(id)) drop(id); };
  window.WebSocket = new Proxy(window.WebSocket, { construct(W, a) { if (String(a[0]).endsWith("/sagebrush")) tries.push(t); const w = new W(...a); w.addEventListener("close", (e) => { window.__ended = \`\${e.code} \${e.reason}\`; }); return w; } });
  const trying = () => ${STATE}?.contains("wait");
  /** the clock on by ms, or until stop() */
  window.__run = async (ms, stop) => {
    const from = t;
    for (;;) {
      while (trying()) await new Promise((r) => later(r, 10));
      if (stop?.() || t - from >= ms) return t - from;
      t += Math.min(${STEP}, ms - (t - from));
      for (const [id, h] of [...held].sort((a, b) => a[1].at - b[1].at)) if (h.at <= t && held.has(id)) { if (h.every) h.at = t + h.every; else held.delete(id); try { h.run(); } catch (e) { later(() => { throw e; }); } }
    }
  };
  /** the computer sleeps for ms, and wakes */
  window.__sleep = (ms) => { slept += ms; return window.__run(2500); };
})()`;

/** The page's site, a host, the line to it and a tab: `run` is given them, and all is taken down after it. */
export async function withHostLine(run) {
  let server, B, H, line;
  const home = mkdtempSync(join(tmpdir(), "sb-agents-hline-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
  try {
    const port = await startServe(() => (server = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
    const origin = `http://127.0.0.1:${port}`;
    process.env.STUB_LOG = join(home, "stub.log");
    H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
    // (while it's cut, whoever dials is hung up on, and what was open is ended)
    let down = false;
    const open = new Map();
    line = createServer((a) => {
      a.on("error", () => {});
      if (down) { a.destroy(); return; }
      const b = dialTcp({ port: H.transport.loopbackPort, host: "127.0.0.1" });
      b.on("error", () => {});
      open.set(a, b); a.on("close", () => { open.delete(a); b.destroy(); }); b.on("close", () => a.destroy());
      a.pipe(b); b.pipe(a);
    });
    await new Promise((r) => line.listen(0, "127.0.0.1", r));
    B = await browser();
    const P = await B.tab();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE });
    await P.navigate(`${origin}/agents/`);
    await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
    const T = {
      P, H,
      cut(on) { down = on; if (on) for (const a of open.keys()) a.destroy(); },
      /** a relay between them ends the connection: a close frame of its own, and nothing from the host after it */
      relayEnds(code, why) {
        for (const [a, b] of open) {
          b.unpipe(a); a.unpipe(b);
          a.once("data", () => a.end()); a.resume();
          a.write(Buffer.from([0x88, 2 + why.length, code >> 8, code & 255, ...Buffer.from(why)]));
        }
      },
      seen: async (expr, ms = 30_000) => { try { await P.until(expr, ms); return true; } catch { return false; } },
      /** paired (on the ordinary clock), then loaded on the held one */
      async pair() {
        await P.ev(`(localStorage.removeItem("__held"), true)`);
        await P.navigate(`${origin}/agents/?pairing#${H.transport.pairing().query.replace(/port=\d+/, `port=${line.address().port}`)}`);
        await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
        await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
        await P.until(ON);
        await P.ev(`(localStorage.setItem("__held", "1"), true)`);
      },
      /** the browser's key and the hosts it knows forgotten */
      async newKey() {
        await P.send("Page.navigate", { url: "about:blank" });
        await P.until(`location.href === "about:blank"`);
        await P.send("Storage.clearDataForOrigin", { origin, storageTypes: "indexeddb" });
        await P.navigate(`${origin}/agents/`);
        await P.ev(`(localStorage.removeItem("sb-hosts-v1"), true)`);
      },
      load: () => P.navigate(`${origin}/agents/`),
      look: (on) => P.ev(`__look(${on})`),
      online: () => P.ev(`(window.dispatchEvent(new Event("online")), true)`),
      sleep: (ms) => P.ev(`__sleep(${ms})`),
      /** the clock on by `ms`, or until `stop` (an expression): how far it went */
      run: (ms, stop) => P.ev(`__run(${ms}${stop ? `, () => ${stop}` : ""})`, {}, 60_000),
      ended: () => P.ev(`window.__ended`),
      tries: () => P.ev(`[...__tries]`),
    };
    return await run(T);
  } finally {
    try { H?.stop(); } catch {}
    await B?.close();
    line?.close();
    server?.kill("SIGKILL");
    rmSync(home, { recursive: true, force: true });
  }
}
