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
const B = await browser({ plain: true });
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

  // (in another tab of this browser too, which can't answer it but shows its card)
  await sleep(1000); // (the chat is kept a moment after a change)
  const Q = await B.tab();
  await Q.navigate(url);
  ok(await seen(Q, `!!${mine}?.querySelector('.twait')`), "…and in another tab");
  await B.send("Target.closeTarget", { targetId: Q.targetId });
  await P.send("Page.bringToFront");

  // (the person goes to another chat before it asks)
  await P.draft("Please fix the failing tests in src/stats.py");
  await click(P, "#send");
  await P.until(`document.querySelectorAll('#log .turn').length > 0`);
  const early = await P.ev(`document.querySelector('#threads .thread.on').dataset.thread`), was = await P.ev(`!!document.querySelector('#log .att-actions')`);
  await click(P, `#threads .thread[data-thread="${id}"]`);
  ok(!was && await seen(P, `!!document.querySelector('#threads .thread[data-thread="${early}"] .twait')`, 15000), "one that comes to ask while another chat is shown is marked at once", was);

  // ---- typed and not sent: the chat is called by the beginning of it, also from another chat
  await click(P, "#new");
  await P.until(`!document.querySelectorAll('#log .turn').length`);
  await P.draft("Compare the two printers we looked at\nand say which is cheaper");
  const begun = await P.ev(`document.querySelector('#threads .thread.on').dataset.thread`), itsName = `document.querySelector('#threads .thread[data-thread="${begun}"] .tname')?.textContent`;
  ok(await seen(P, `/^Compare the two printers/.test(${itsName})`), "what is typed in a new chat is its name in the list", await P.ev(itsName));
  await click(P, `#threads .thread[data-thread="${id}"]`);
  await P.until(`document.querySelector('#threads .thread.on')?.dataset.thread === ${JSON.stringify(id)}`);
  ok(await P.ev(`/^Compare the two printers/.test(${itsName}) && /^Not sent yet: /.test(document.querySelector('#threads .thread[data-thread="${begun}"]').title)`), "…also from another chat, and it says it isn't sent", await P.ev(itsName));
  await click(P, `#threads .thread[data-thread="${begun}"]`);
  await P.until(`document.querySelector('#threads .thread.on')?.dataset.thread === ${JSON.stringify(begun)}`);
  await P.draft("!");
  await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2, commands: ["selectAll"] });
  await P.send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 });
  await P.key("Backspace", { windowsVirtualKeyCode: 8 });
  ok(await seen(P, `!/^Compare/.test(${itsName} ?? "")`), "…and with it taken out again, a new chat's", await P.ev(itsName));

  // (words that are a new chat's own name: not sent either)
  await P.draft("New chat");
  ok(await seen(P, `document.querySelector('#threads .thread[data-thread="${begun}"]').title === "Not sent yet: New chat"`), "typed words that are \"New chat\": said not to be sent", await P.ev(`document.querySelector('#threads .thread[data-thread="${begun}"]').title`));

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
  // (opened while the list is folded away: in sight once it's there again)
  const head = `document.querySelector('#side-agents .sec-h')`;
  await scrollList(P, 0);
  await click(P, "#brand"); await P.until(`document.body.classList.contains('file-main')`);
  await P.ev(`(${head}.click(), true)`); await P.until(`!document.querySelector('#threads').getClientRects().length`);
  await P.ev(`(history.back(), true)`); await P.until(`!document.body.classList.contains('file-main')`); await sleep(300);
  await P.ev(`(${head}.click(), true)`);
  await sleep(500);
  const again = await inSight(P);
  ok(again?.in && again.over > 100, "opened while the list was folded: in sight once it's unfolded", again);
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
