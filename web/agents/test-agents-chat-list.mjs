// ci: web-artifacts.1 order=54 runner=bun chrome
// The Agents page's chat list, with the scripted demo agent: a long name ends in "…", the shown chat's row is in sight
// after a reload and then left where the person scrolls, the browser tab is named by the chat, and a chat that waits
// for Allow is marked in the list until it's answered.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-chat-list.mjs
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
const seen = (P, expr, ms = 8000) => P.until(expr, ms).then(() => true, () => false);
/** The shown chat's row: whether all of it is inside the part of the list in view. */
const inSight = (P) => P.ev(`(() => {
  const row = document.querySelector('#threads .thread.on'); if (!row) return null;
  let p = row.parentElement; while (p.scrollHeight <= p.clientHeight || !/auto|scroll/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
  const r = row.getBoundingClientRect(), b = p.getBoundingClientRect();
  return { in: r.top >= b.top - 1 && r.bottom <= b.bottom + 1, top: p.scrollTop, over: p.scrollHeight - p.clientHeight, page: [scrollX, scrollY] };
})()`);
const scrollList = (P, to) => P.ev(`(() => { let p = document.querySelector('#threads .thread'); while (p.scrollHeight <= p.clientHeight || !/auto|scroll/.test(getComputedStyle(p).overflowY)) p = p.parentElement; p.scrollTop = ${to}; return p.scrollTop; })()`);
try {
  const P = await B.tab();
  await P.navigate(url);
  await P.ev(`(localStorage.clear(), true)`);
  await P.navigate(url);
  const plain = await P.ev(`document.documentElement.dataset.title ?? document.title`);

  // ---- a chat that waits for Allow
  const long = "Please fix the failing tests in src/stats.py and then say in a few words what was wrong with each of them";
  await P.draft(long);
  await click(P, "#send");
  await P.until(`[...document.querySelectorAll('#log .attention button')].some((b) => b.textContent === 'Allow')`, 15000);
  const id = await P.ev(`document.querySelector('#threads .thread.on').dataset.thread`), mine = `document.querySelector('#threads .thread[data-thread="${id}"]')`;
  ok(await seen(P, `!!${mine}.querySelector('.twait')`), "a chat that waits for Allow is marked in the list", await P.ev(`${mine}.outerHTML`));
  await click(P, "#new");
  await P.until(`document.querySelector('#threads .thread.on')?.dataset.thread !== ${JSON.stringify(id)}`);
  ok(await seen(P, `!!${mine}.querySelector('.twait')`), "…also from another chat");

  // ---- a long name
  const cut = await P.ev(`(() => { const a = ${mine}, n = a.querySelector('.tname') ?? a, s = getComputedStyle(n), r = n.getBoundingClientRect(), b = a.getBoundingClientRect(); return { ellipsis: s.textOverflow, display: s.display, cut: n.scrollWidth > n.clientWidth, inside: r.right <= b.right + 1, text: a.textContent }; })()`);
  ok(cut.ellipsis === "ellipsis" && cut.display !== "flex" && cut.cut && cut.inside, "a name too long for the list ends in an ellipsis", cut);

  // ---- the tab's name
  await click(P, `#threads .thread[data-thread="${id}"]`);
  const title = await P.ev(`${mine}.textContent.replace(/^\\?/, "")`);
  ok(await seen(P, `document.title === ${JSON.stringify(`${title} · Sagebrush`)}`), "the browser's tab is named by the chat shown", [title, await P.ev(`document.title`)]);

  await P.ev(`([...document.querySelectorAll('#log .attention button')].find((b) => b.textContent === 'Allow').click(), true)`);
  ok(await seen(P, `!${mine}.querySelector('.twait')`), "allowed: no longer marked");
  await P.until(`document.querySelector('#stop').hidden`, 30000);

  // ---- more chats than the list has room for: the oldest is the last row
  for (let i = 0; i < 40; i++) {
    await click(P, "#new");
    await P.until(`!!document.querySelector('#editor .mb') && !document.querySelectorAll('#log .turn').length`);
    await P.draft("What can you do?");
    await click(P, "#send");
    await P.until(`document.querySelector('#stop').hidden && document.querySelectorAll('#log .turn').length > 0`, 30000);
  }
  await click(P, `#threads .thread[data-thread="${id}"]`);
  await sleep(1500); // (the chat is kept a moment after a change)
  await P.navigate(await P.ev(`location.href`));
  ok(await seen(P, `document.querySelector('#threads .thread.on')?.dataset.thread === ${JSON.stringify(id)}`), "the page opened again at a chat far down the list");
  await sleep(500);
  const at = await inSight(P);
  ok(at?.over > 100 && at.in && at.page.every((x) => x === 0), "its row is in sight, and only the list was scrolled", at);
  await scrollList(P, 0);
  await P.draft("What can you do?");
  await click(P, "#send");
  await P.until(`document.querySelector('#stop').hidden && document.querySelectorAll('#log .turn').length > 1`, 30000);
  const after = await inSight(P);
  ok(after?.top === 0, "scrolled away by the person, the list stays there while the chat goes on", after);

  // ---- Home, and Back
  await click(P, "#brand");
  ok(await seen(P, `document.title === ${JSON.stringify(plain)}`), "Home has the page's own name", await P.ev(`document.title`));
  await P.ev(`(history.back(), true)`);
  ok(await seen(P, `document.title === ${JSON.stringify(`${title} · Sagebrush`)}`), "…and Back to the chat its name again", await P.ev(`document.title`));
  ok(!P.errors.length, "no page errors", P.errors);
} catch (e) { failures++; console.log("FAIL " + (e?.stack ?? e)); }
finally { await B.close(); server.kill(); }
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
