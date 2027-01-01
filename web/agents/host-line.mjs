// ci: none (shared by the suites about how a host's connection comes back; not shipped)
// The page in headless Chromium, paired with an assembled host through a line that can be cut, on a clock the suite holds:
// what the page does after a while (a timer of HELD ms or more) is done when the suite says so much time has gone by, and
// the clock stands still while a try to reach the host is under way. So a try is counted at the moment it's due, however
// busy the machine is.
import { spawn } from "node:child_process";
import { connect as dialTcp, createServer } from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { browser } from "./a14-cases.mjs";

const HELD = 400, STEP = 250;
const STATE = `document.querySelector("#threads .thost .conn")?.classList`;
export const ON = `!!${STATE}?.contains("on")`, OFF = `!!${STATE} && !${STATE}.contains("on") && !${STATE}.contains("wait")`;
// (in the page. A shorter timer runs as ever, and so does everything until the suite holds the clock (localStorage __held,
//  read as a page loads); `tries`: when each socket to the host was made; `ended`: what the last one that closed was closed
//  with. `__may`: what the browser says when it's asked whether this site may reach this device; "asking": nothing, till
//  __said(it))
const PAGE = `(() => {
  let hidden = false;
  Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
  Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => hidden });
  window.__look = (on) => { hidden = !on; document.dispatchEvent(new Event("visibilitychange")); return true; };
  let may = null;
  try { may = localStorage.getItem("__may"); } catch {}
  if (may) {
    const query = navigator.permissions.query.bind(navigator.permissions), asked = (window.__asked = []);
    navigator.permissions.query = (d) => (d.name !== "loopback-network" ? query(d) : may === "asking" ? new Promise((r) => asked.push(r)) : Promise.resolve({ state: may }));
    window.__said = (s) => { may = s; for (const f of asked) f({ state: s }); return true; };
  }
  try { if (localStorage.getItem("__held") !== "1") return; } catch { return; }
  const later = window.setTimeout.bind(window), every = window.setInterval.bind(window), drop = window.clearTimeout.bind(window);
  const wall = Date.now() + Number(localStorage.getItem("__ahead") ?? 0), steady = performance.now(), held = new Map(), tries = (window.__tries = []);
  let t = 0, slept = 0, n = 1e9, last = null;
  Date.now = () => wall + t + slept;
  performance.now = () => steady + t;
  const hold = (f, ms, again, a) => { held.set(++n, { at: t + ms, every: again ? ms : 0, run: () => f(...a) }); return n; };
  window.setTimeout = (f, ms = 0, ...a) => (ms < ${HELD} || typeof f !== "function" ? later(f, ms, ...a) : hold(f, ms, false, a));
  window.setInterval = (f, ms = 0, ...a) => (ms < ${HELD} || typeof f !== "function" ? every(f, ms, ...a) : hold(f, ms, true, a));
  window.clearTimeout = window.clearInterval = (id) => { if (!held.delete(id)) drop(id); };
  window.WebSocket = new Proxy(window.WebSocket, { construct(W, a) { const w = new W(...a); if (String(a[0]).endsWith("/sagebrush")) { tries.push(t); last = w; } w.addEventListener("close", (e) => { window.__ended = \`\${e.code} \${e.reason}\`; }); return w; } });
  // (one that was up and doesn't answer isn't a try, nor is a host that restarts to update (__away))
  const trying = () => {
    if (${STATE}?.contains("on") && last) last.up = true;
    return !!${STATE}?.contains("wait") && (last && !last.up && last.readyState < 2 || !window.__away && !(last?.up && last.readyState === 1));
  };
  /** why the clock stands, if it does */
  window.__how = () => ({ t, tries: tries.slice(-4), dot: document.querySelector("#threads .thost .conn")?.className, trying: trying(), socket: last?.readyState, up: last?.up === true, ended: window.__ended, held: held.size });
  /** the clock on by ms, or until stop() */
  window.__run = async (ms, stop) => {
    const from = t;
    for (;;) {
      while (trying()) await new Promise((r) => later(r, 10));
      if (stop?.() || t - from >= ms) return t - from;
      t += Math.min(${STEP}, ms - (t - from));
      for (const [id, h] of [...held].sort((a, b) => a[1].at - b[1].at)) if (h.at <= t && held.has(id)) { if (h.every) h.at = t + h.every; else held.delete(id); try { h.run(); } catch (e) { later(() => { throw e; }); } }
      // (what it brought about is drawn; and while it's connected, an answer has the time to come)
      await new Promise((r) => later(r, ${STATE}?.contains("on") || last?.up && last.readyState === 1 ? 25 : 0));
    }
  };
  /** the computer sleeps for ms, and wakes */
  window.__sleep = (ms) => { slept += ms; return window.__run(2500); };
})()`;

/** The page's site, a host, the line to it and a tab: `run` is given them, and all is taken down after it. `site`: the name
 *  the page is served under (one that isn't this device's: the browser may ask about this device then). */
export async function withHostLine(run, { site = "127.0.0.1" } = {}) {
  let server, B, H, line;
  const call0 = VerbTable.prototype.call, home = mkdtempSync(join(tmpdir(), "sb-agents-hline-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
  try {
    const port = await startServe(() => (server = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
    const origin = `http://${site}:${port}`;
    writeFileSync(join(home, "notes.txt"), "a note\n");
    // (the host's calls: `at` one of them, given what was asked and how the host itself answers)
    const at = {};
    VerbTable.prototype.call = function (name, raw, ctx) { const real = (r = raw) => call0.call(this, name, r, ctx); return at[name] ? at[name](raw, real) : real(); };
    process.env.STUB_LOG = join(home, "stub.log");
    H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
    // (while it's cut, whoever dials is hung up on, and what was open is ended)
    // (while it's frozen, nothing comes through, and nothing is ended)
    let down = false, frozen = false;
    const flow = (a, b) => { a.pipe(b); b.pipe(a); }, stop = (a, b) => { a.unpipe(b); b.unpipe(a); a.pause(); b.pause(); };
    const open = new Map();
    line = createServer((a) => {
      a.on("error", () => {});
      if (down) { a.destroy(); return; }
      const b = dialTcp({ port: H.transport.loopbackPort, host: "127.0.0.1" });
      b.on("error", () => {});
      open.set(a, b); a.on("close", () => { open.delete(a); b.destroy(); }); b.on("close", () => a.destroy());
      if (!frozen) flow(a, b);
    });
    await new Promise((r) => line.listen(0, "127.0.0.1", r));
    B = await browser(site === "127.0.0.1" ? { plain: true } : { plain: true, args: [`--host-resolver-rules=MAP ${site} 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=${origin}`] });
    const P = await B.tab();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE });
    await P.navigate(`${origin}/agents/`);
    await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
    const T = {
      P, H, at,
      cut(on) { down = on; if (on) for (const a of open.keys()) a.destroy(); },
      freeze(on) { frozen = on; for (const [a, b] of open) (on ? stop : flow)(a, b); },
      /** what the browser says of this device from the next load on */
      may: (state) => P.ev(`(localStorage.setItem("__may", ${JSON.stringify(state)}), true)`),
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
      /** the page loaded again, `ms` later (this one's clock stays as it is till it's gone) */
      async later(ms, q = "") {
        await P.ev(`(localStorage.setItem("__ahead", String(Number(localStorage.getItem("__ahead") ?? 0) + ${ms})), true)`);
        await P.navigate(`${origin}/agents/${q}`);
      },
      /** another tab of the same browser, on the same clock */
      async tab(q = "") {
        const Q = await B.tab();
        await Q.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE });
        await Q.navigate(`${origin}/agents/${q}`);
        return Object.assign(Q, { close: () => B.send("Target.closeTarget", { targetId: Q.targetId }) });
      },
      load: (q = "") => P.navigate(`${origin}/agents/${q}`),
      look: (on) => P.ev(`__look(${on})`),
      online: () => P.ev(`(window.dispatchEvent(new Event("online")), true)`),
      sleep: (ms) => P.ev(`__sleep(${ms})`),
      /** the clock on by `ms`, or until `stop` (an expression): how far it went */
      run: (ms, stop) => P.ev(`__run(${ms}${stop ? `, () => ${stop}` : ""})`, {}, 60_000).catch(async (e) => { throw new Error(`${String(e?.message ?? e)}: ${JSON.stringify(await P.ev(`__how()`).catch(() => null))}`); }),
      ended: () => P.ev(`window.__ended`),
      tries: () => P.ev(`[...__tries]`),
    };
    return await run(T);
  } finally {
    VerbTable.prototype.call = call0;
    try { H?.stop(); } catch {}
    await B?.close();
    line?.close();
    server?.kill("SIGKILL");
    rmSync(home, { recursive: true, force: true });
  }
}
