// The browser of the trial of deleting an account (delete-trial.mjs): a Chrome of its own with a new profile, driven over its
// DevTools pipe, no port that anything else on the machine could reach. Not the browser tests' (web/agents/a14-cases.mjs): the
// trial runs in a job that has a secret, so all its code is owned (check-workflow.mjs, secretClosure), and it keeps Chrome's sandbox on.
//   const B = await device(), P = await B.tab(); await P.ev("1 + 1"); await P.until("!!window.x", 5000); await B.close();
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function device() {
  const profile = mkdtempSync(join(tmpdir(), "trial-browser-"));
  const chrome = spawn(process.env.CHROME ?? "google-chrome", ["--headless", "--disable-gpu", "--password-store=basic", "--no-first-run", "--remote-debugging-pipe", `--user-data-dir=${profile}`, "--window-size=1280,900", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const [, , , to, from] = chrome.stdio, waiting = new Map(), handlers = new Set();
  let n = 0, rest = [], over = null;
  const ended = new Promise((r) => { const end = (why) => { over ??= why; for (const [, no] of waiting.values()) no(new Error(over)); waiting.clear(); r(); }; chrome.once("exit", (code, sig) => end(`the browser ended (${code ?? sig})`)); chrome.once("error", (e) => end(`the browser didn't start (${e.code})`)); });
  to.on("error", () => {});
  // (messages end with a zero byte; one can come in many pieces)
  from.on("data", (d) => {
    for (let i; (i = d.indexOf(0)) >= 0; d = d.subarray(i + 1)) {
      const m = JSON.parse(Buffer.concat([...rest, d.subarray(0, i)]).toString("utf8")), w = waiting.get(m.id);
      rest = [];
      if (w) { waiting.delete(m.id); if (m.error) w[1](new Error(m.error.message)); else w[0](m.result); }
      else for (const h of handlers) h(m);
    }
    if (d.length) rest.push(d);
  });
  const send = (method, params = {}, sessionId, ms = 60_000) => new Promise((yes, no) => {
    if (over) return no(new Error(over));
    const id = ++n, late = setTimeout(() => { waiting.delete(id); no(new Error(`${method}: no answer in ${ms} ms`)); }, ms);
    const done = (f) => (x) => { clearTimeout(late); f(x); };
    waiting.set(id, [done(yes), done(no)]);
    to.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + "\0");
  });
  const tab = async () => {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const P = { sessionId, send: (method, params, ms) => send(method, params, sessionId, ms) };
    P.ev = async (expression, ms = 60_000) => {
      const r = await P.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, ms);
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
      return r.result.value;
    };
    /** Until `x` is true there; a page that is just loading is asked again */
    P.until = async (x, ms) => {
      let last;
      for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
        try { if (await P.ev(x, Math.max(1000, end - Date.now()))) return; last = null; } catch (e) { last = e; if (over) break; }
      }
      throw new Error(`not in ${ms} ms${last ? `: ${last.message}` : ""}`);
    };
    return P;
  };
  const close = async () => {
    if (!over) { send("Browser.close").catch(() => {}); await Promise.race([ended, sleep(5000)]); if (!over) { chrome.kill("SIGKILL"); await ended; } }
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  try { await send("Browser.getVersion"); } catch (e) { await close(); throw e; }
  return { handlers, tab, close };
}
