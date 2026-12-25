// ci: web-artifacts.1 order=57 runner=bun chrome
// The Agents page: a chat shown again is where it was being read, after another chat, after Home and after a reload; one
// left at its end is at its end, and a message sent goes to the end.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-read-place.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 800) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server;
const sitePort = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const url = `http://127.0.0.1:${sitePort}/agents/?ui=next&speed=20&chat`;
const B = await browser();
const click = (P, sel) => P.ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);
const LEFT = `(() => { const l = document.querySelector('#log'); return Math.round(l.scrollHeight - l.scrollTop - l.clientHeight); })()`;
/** The message at the top of what is in view, and how far it is from there. */
const at = (P) => P.ev(`(() => { const l = document.querySelector('#log'), top = l.getBoundingClientRect().top, all = [...l.querySelectorAll('.user, .turn')], i = all.findIndex((e) => e.getBoundingClientRect().bottom > top); return [i, Math.round(all[i]?.getBoundingClientRect().top - top)]; })()`);
const same = async (P, want) => { let is; for (let i = 0; i < 40; i++) { is = await at(P); if (is[0] === want[0] && Math.abs(is[1] - want[1]) <= 3) return true; await sleep(50); } return false; };
const say = async (P, n) => { await P.draft("What can you do?"); await click(P, "#send"); await P.until(`document.querySelector('#stop').hidden && document.querySelectorAll('#log .turn').length === ${n}`, 30000); };
const row = (id) => `#threads .thread[data-thread="${id}"]`, shown = (P) => P.ev(`document.querySelector('#threads .thread.on').dataset.thread`);
const read = async (P) => { await P.ev(`(document.querySelector('#log').scrollTop = 430, true)`); await sleep(400); return at(P); };
try {
  const P = await B.tab();
  await P.navigate(url);
  await P.ev(`(localStorage.clear(), sessionStorage.clear(), true)`);
  await P.navigate(url);
  await P.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 520, deviceScaleFactor: 1, mobile: false });
  for (let n = 1; n <= 8; n++) await say(P, n);
  const a = await shown(P);
  await click(P, "#new");
  await P.until(`document.querySelector('#threads .thread.on')?.dataset.thread !== ${JSON.stringify(a)}`);
  await say(P, 1);
  const b = await shown(P);
  await click(P, row(a));
  await P.until(`document.querySelectorAll('#log .turn').length === 8`);
  await sleep(300);
  ok((await P.ev(LEFT)) < 5, "a chat left at its end is shown at its end", await P.ev(LEFT));

  const was = await read(P);
  ok(was[0] >= 0 && (await P.ev(LEFT)) > 300, "(read further up)", [was, await P.ev(LEFT)]);
  await click(P, row(b));
  await P.until(`document.querySelectorAll('#log .turn').length === 1`);
  await click(P, row(a));
  await P.until(`document.querySelectorAll('#log .turn').length === 8`);
  ok(await same(P, was), "another chat and back: where it was read", [was, await at(P)]);

  await click(P, "#brand");
  await P.until(`document.body.classList.contains('file-main')`);
  await sleep(300);
  await click(P, row(a));
  await P.until(`!document.body.classList.contains('file-main')`);
  ok(await same(P, was), "Home and back: the same", [was, await at(P)]);

  await sleep(1200); // (the chat is kept a moment after a change)
  await P.reload();
  await P.until(`document.querySelectorAll('#log .turn').length === 8`);
  ok(await same(P, was), "the page loaded again: the same", [was, await at(P)]);

  await say(P, 9);
  ok((await P.ev(LEFT)) < 5, "a message sent: at the end", await P.ev(LEFT));
  await sleep(400);
  await click(P, row(b));
  await P.until(`document.querySelectorAll('#log .turn').length === 1`);
  await click(P, row(a));
  await P.until(`document.querySelectorAll('#log .turn').length === 9`);
  await sleep(300);
  ok((await P.ev(LEFT)) < 5, "…and shown there from then on", await P.ev(LEFT));
  ok(!P.errors.length, "no page errors", P.errors);
} catch (e) { failures++; console.log("FAIL " + (e?.stack ?? e)); }
finally { await B.close(); server.kill(); }
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
