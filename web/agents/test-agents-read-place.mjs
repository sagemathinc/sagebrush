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

  // Home at once after a move: the last place counts
  const home = async () => { await P.until(`document.body.classList.contains('file-main')`); await sleep(400); };
  const back = async (n) => { await click(P, row(n ? a : b)); await P.until(`!document.body.classList.contains('file-main') && document.querySelectorAll('#log .turn').length === ${n || 1}`); await sleep(300); };
  await P.ev(`(document.querySelector('#log').dispatchEvent(new WheelEvent('wheel')), document.querySelector('#log').scrollTop = 430, true)`); await sleep(400);
  await P.ev(`(async () => { const l = document.querySelector('#log'); l.scrollTop = l.scrollHeight; await new Promise((r) => setTimeout(r, 40)); document.querySelector('#brand').click(); return true; })()`);
  await home(); await back(9);
  ok((await P.ev(LEFT)) < 5, "moved to the end, and Home at once: at the end", await P.ev(LEFT));

  // the page loaded again on Home: a chat drawn there and never shown keeps its place, as the next is opened
  await click(P, "#brand"); await home();
  await P.navigate(url.replace("&chat", "&home")); await home();
  await back(0); await back(9);
  ok((await P.ev(LEFT)) < 5, "left at its end, loaded again on Home, another chat and back: at the end", await P.ev(LEFT));
  const mid = await read(P);
  await click(P, "#brand"); await home();
  await P.navigate(url.replace("&chat", "&home")); await home();
  await back(0); await back(9);
  ok(mid[0] >= 0 && await same(P, mid), "…read further up: there", [mid, await at(P)]);
  // (and behind the board)
  await click(P, "#side-board"); await P.until(`document.body.classList.contains('board-on')`); await sleep(500);
  await click(P, row(a)); await P.until(`!document.body.classList.contains('board-on')`);
  ok(await same(P, mid), "the board and back: the same", [mid, await at(P)]);

  // formulas, set a moment after the chat is drawn: they change the height above and at the place
  await click(P, "#new");
  await P.until(`document.querySelectorAll('#log .turn').length === 0`);
  for (let n = 0; n < 5; n++) {
    await P.draft(`note ${n}\n\n` + Array.from({ length: n === 2 ? 8 : 2 }, () => "$$\\frac{1}{\\frac{2}{\\frac{3}{4}}}$$").join("\n\n"));
    await click(P, "#note");
    await P.until(`document.querySelectorAll('#log .user').length === ${n + 1}`);
  }
  await P.until(`document.querySelectorAll('#log .user .katex').length >= 16`, 20000);
  await sleep(300);
  ok((await P.ev(LEFT)) < 5, "formulas sent: at the end once they are set", await P.ev(LEFT));
  const c = await shown(P), high = await P.ev(`document.querySelector('#log').scrollHeight`);
  const settled = async () => { for (let i = 0; i < 100 && (await P.ev(`document.querySelector('#log').scrollHeight`)) !== high; i++) await sleep(50); await sleep(400); };
  await click(P, row(b)); await P.until(`document.querySelectorAll('#log .turn').length === 1`);
  await click(P, row(c)); await P.until(`document.querySelectorAll('#log .user').length === 5`); await settled();
  ok((await P.ev(LEFT)) < 5, "formulas, left at the end: at the end once they are set", await P.ev(LEFT));
  await P.ev(`(() => { const l = document.querySelector('#log'), u = l.querySelectorAll('.user')[2]; l.scrollTop += u.getBoundingClientRect().top - l.getBoundingClientRect().top + u.getBoundingClientRect().height * .7; return true; })()`); await sleep(400);
  const deep = await at(P);
  await click(P, row(b)); await P.until(`document.querySelectorAll('#log .turn').length === 1`);
  await click(P, row(c)); await P.until(`document.querySelectorAll('#log .user').length === 5`); await settled();
  ok(deep[0] === 2 && deep[1] < -200 && await same(P, deep), "…far down in one with many: the same place", [deep, await at(P)]);
  await sleep(1200);
  await P.reload();
  await P.until(`document.querySelectorAll('#log .user').length === 5`); await settled();
  ok(await same(P, deep), "…the page loaded again: the same", [deep, await at(P)]);
  // (a move after that stays where it was made)
  await P.ev(`(document.querySelector('#log').scrollTop = 60, true)`); await sleep(500);
  ok((await P.ev(`document.querySelector('#log').scrollTop`)) === 60, "…moved then: it stays where it was moved to", await P.ev(`document.querySelector('#log').scrollTop`));
  ok(!P.errors.length, "no page errors", P.errors);
} catch (e) { failures++; console.log("FAIL " + (e?.stack ?? e)); }
finally { await B.close(); server.kill(); }
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
