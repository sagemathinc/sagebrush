// ci: web-artifacts.1 order=55 runner=bun chrome
// The Agents page's chat, with the scripted demo agent: read further up, a round button over the message box leads back
// to the end, with a dot once something new came there; and a file dropped anywhere on the chat is attached.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-chat-end.mjs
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
const BTN = `document.querySelector('#to-end')`, SHOWN = `(${BTN}?.getClientRects().length > 0)`, NEW = `(${BTN}?.classList.contains('new') ?? false)`;
const LEFT = `(() => { const l = document.querySelector('#log'); return l.scrollHeight - l.scrollTop - l.clientHeight; })()`;
const ev2 = (P, js) => P.ev(`(${js}, true)`);
const press = async (P, sel) => { const [x, y] = await P.ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
const say = async (P, n) => { await P.draft("What can you do?"); await click(P, "#send"); await P.until(`document.querySelector('#stop').hidden && document.querySelectorAll('#log .turn').length === ${n}`, 30000); };
/** A small PNG dragged over the middle of `sel` and dropped there: whether each was taken, and whether the box was lit. */
const drop = (P, sel) => P.ev(`(() => {
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  const dt = new DataTransfer(); dt.items.add(new File([png], "plain.png", { type: "image/png" }));
  const el = document.querySelector(${JSON.stringify(sel)}), fire = (t) => { const e = new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; };
  const over = fire("dragover"), lit = document.querySelector("main").classList.contains("drop-files");
  return { over, lit, drop: fire("drop"), after: document.querySelector("main").classList.contains("drop-files") };
})()`);
const lines = async (P) => ((await P.composer()).match(/Attachments|\.png/g) ?? []).filter((x) => x === ".png").length;
try {
  const P = await B.tab();
  await P.navigate(url);
  await P.ev(`(localStorage.clear(), true)`);
  await P.navigate(url);
  await P.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 520, deviceScaleFactor: 1, mobile: false });
  let n = 0;
  while (n < 12) { await say(P, ++n); if ((await P.ev(`document.querySelector('#log').scrollHeight - document.querySelector('#log').clientHeight`)) > 900) break; }
  ok(!(await P.ev(SHOWN)) && (await P.ev(LEFT)) < 5, "at the end of the chat: no button", [await P.ev(SHOWN), await P.ev(LEFT)]);

  await P.ev(`(document.querySelector('#log').scrollTop = 0, true)`);
  ok(await seen(P, SHOWN), "read further up: a button back to the end");
  ok(!(await P.ev(NEW)), "…without a dot while nothing new came");
  await P.ev(`(document.querySelector('#editor textarea')?.focus(), true)`);
  await press(P, "#to-end");
  ok((await seen(P, `${LEFT} < 5 && !${SHOWN}`)) && (await P.ev(`!!document.activeElement.closest('#editor')`)), "clicked: the end, the button gone, the keyboard still in the message box", [await P.ev(LEFT), await P.ev(`document.activeElement.outerHTML.slice(0, 80)`)]);

  // ---- and to its first message
  await P.ev(`(document.querySelector('#log').scrollTop = 300, true)`);
  ok(await seen(P, `document.querySelector('#to-start').getClientRects().length > 0 && ${SHOWN}`) && await P.ev(`(() => { const [a, b] = ['#to-start', '#to-end'].map((q) => document.querySelector(q).getBoundingClientRect()); return a.right <= b.left; })()`), "away from the end: a button to the first message beside it, not over it");
  await press(P, "#to-start");
  ok((await P.ev(`document.querySelector('#log').scrollTop`)) === 0 && (await P.ev(`!!document.activeElement.closest('#editor')`)), "clicked: the first message, the keyboard still in the message box");
  await press(P, "#to-end");
  ok(await seen(P, `${LEFT} < 5 && !document.querySelector('#to-start').getClientRects().length`), "at the end: neither button");

  // ---- something new while reading above
  await P.draft("Please fix the failing tests in src/stats.py");
  await click(P, "#send");
  await P.until(`[...document.querySelectorAll('#log .attention button')].some((b) => b.textContent === 'Allow')`, 15000);
  await P.ev(`(document.querySelector('#log').scrollTop = 0, true)`);
  await P.until(SHOWN);
  await P.ev(`([...document.querySelectorAll('#log .attention button')].find((b) => b.textContent === 'Allow').click(), true)`);
  ok(await seen(P, `${NEW} && /something new/.test(${BTN}.getAttribute('aria-label'))`), "an answer goes on below: the button has a dot, and says it");
  ok((await P.ev(`document.querySelector('#log').scrollTop`)) === 0, "…and what is read stays where it is");
  await P.until(`document.querySelector('#stop').hidden`, 30000);
  await P.ev(`(${BTN}.focus(), true)`);
  await P.key("Enter");
  ok(await seen(P, `${LEFT} < 5 && !${SHOWN} && !${NEW} && !!document.activeElement.closest('#editor')`), "pressed by the keyboard: the end, and the keyboard in the message box", await P.ev(`document.activeElement.outerHTML.slice(0, 80)`));

  // ---- a key held down: the box gets none of its repeats; a long draft there: the end is still in view
  await P.draft(Array(15).fill("one").join("\n"));
  await P.ev(`(document.querySelector('#log').scrollTop = 0, true)`);
  await P.until(SHOWN);
  await P.ev(`(document.activeElement.blur(), ${BTN}.focus(), true)`);
  const users = await P.users(), hold = (type, more = {}) => P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8, ...(type === "keyDown" ? { text: "\r" } : {}), ...more });
  await hold("keyDown"); await sleep(200); await hold("keyDown", { autoRepeat: true }); await hold("keyDown", { autoRepeat: true }); await hold("keyUp");
  await sleep(500);
  ok((await P.users()) === users && (await P.composer()).startsWith("one"), "Shift+Enter held on it: nothing is sent", [users, await P.users(), await P.composer()]);
  ok((await P.ev(LEFT)) < 5, "…and the end is in view under the draft", await P.ev(LEFT));
  await P.ev(`(document.querySelector('#editor textarea').select(), true)`); await P.send("Input.insertText", { text: "" });

  // ---- almost at the end isn't there yet
  await P.ev(`(() => { const l = document.querySelector('#log'); l.scrollTop = l.scrollHeight - l.clientHeight - 100; return true; })()`);
  ok(await seen(P, SHOWN, 2000), "100 pixels short of the end: the button is there");
  await P.ev(`(document.querySelector('#log').scrollTop = 1e6, true)`);
  await P.until(`!${SHOWN}`);

  // ---- a part of the last message opened: the end moves without a scroll
  const grew = await P.ev(`(() => { const d = document.createElement('details'); d.innerHTML = '<summary>More</summary><div style="height: 300px"></div>'; document.querySelector('#log').append(d); document.querySelector('#log').scrollTop = 1e6; return true; })()`);
  await P.until(`!${SHOWN}`);
  await P.ev(`(document.querySelector('#log > details').open = true)`);
  ok(grew && await seen(P, SHOWN, 2000), "a part opened at the end: the button comes, without a scroll");
  await P.ev(`(document.querySelector('#log > details').remove(), true)`);

  // ---- the button lies over the conversation, never over what is between it and the message box
  await P.ev(`(document.querySelector('#log').scrollTop = 0, true)`);
  await P.until(SHOWN);
  const lies = await P.ev(`(() => { const d = document.createElement('div'); d.style.cssText = 'flex: none; height: 120px'; document.querySelector('.composer-wrap').before(d); const b = ${BTN}.getBoundingClientRect(), l = document.querySelector('#log').getBoundingClientRect(), o = d.getBoundingClientRect(); d.remove(); return { b: b.bottom, l: l.bottom, o: o.top }; })()`);
  ok(lies.b <= lies.l && lies.b <= lies.o, "with something between the chat and the message box, as an agent's questions, it stays over the chat", lies);

  // ---- the Turns view, at the first turn: the button goes on to the last one
  await ev2(P, `document.querySelector('.rd-toggle [data-view=turns]').click()`);
  await P.until(`document.body.classList.contains('reader-list')`);
  await ev2(P, `document.querySelector('.rd-toggle [data-view=turns]').focus()`);
  for (const [key, code, vk] of [["j", "KeyJ", 74], ["Enter", "Enter", 13]]) for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, ...(type === "keyDown" ? { text: key === "Enter" ? "\r" : key } : {}) });
  await P.until(`document.body.classList.contains('reader-item')`);
  const at0 = await P.ev(`window.__sbFind.openTurn()`);
  await ev2(P, `document.querySelector('#log').scrollTop = 1e6`);
  const there = await seen(P, SHOWN, 3000);
  if (there) await press(P, "#to-end");
  const last = await seen(P, `window.__sbFind.openTurn() !== ${JSON.stringify(at0)} && ${LEFT} < 5 && !${SHOWN} && /src\\/stats/.test(document.querySelector('#log').innerText)`, 5000);
  ok(there && last, "the Turns view, the first turn at its end: the button is there, and goes to the last turn's end", { there, last, at0, now: await P.ev(`window.__sbFind.openTurn()`) });
  await ev2(P, `document.querySelector('.rd-toggle [data-view=log], .rd-toggle [data-view=chat], .rd-toggle button:not([data-view=turns])').click()`);
  await P.until(`!document.body.classList.contains('reader-item')`);

  // ---- another chat: nothing of this one's
  await P.ev(`(document.querySelector('#log').scrollTop = 0, true)`);
  await P.until(SHOWN);
  await click(P, "#new");
  ok(await seen(P, `!${SHOWN} && !${NEW}`), "a new chat has no such button");

  // ---- what is said first since the page was loaded, and a new chat before a screen reader has it: none of it follows
  {
    const Q = await B.tab(); await Q.navigate(url); await sleep(500);
    await Q.ev(`(new MutationObserver((l, o) => { if (!document.querySelector('#said')) return; o.disconnect(); setTimeout(() => { document.querySelector('#new').click(); window.__left = true; }, 20); }).observe(document.body, { childList: true }), true)`);
    await Q.draft("What can you do?"); await click(Q, "#send");
    const left = await seen(Q, `window.__left === true`, 30000); await sleep(700);
    const told = await Q.ev(`[document.querySelectorAll('#log .turn').length, document.querySelector('#said')?.textContent]`);
    ok(left && told[0] === 0 && told[1] === "", "a new chat opened as the first answer is told of: nothing of that is told in it", { left, told });
  }

  // ---- a file dropped on the conversation
  const a = await drop(P, "#log");
  ok(a.over && a.lit && a.drop && !a.after, "a file over the conversation lights the message box, and its drop is taken", a);
  const one = async (want) => { for (let i = 0; i < 80 && (await lines(P)) !== want; i++) await sleep(100); await sleep(300); return (await lines(P)) === want; };
  ok(await one(1), "…and it is attached, once", await P.composer());
  const b = await drop(P, ".composer");
  ok(b.over && b.lit && b.drop && (await one(2)), "dropped on the message box itself: once too", [b, await P.composer()]);
  ok(await seen(P, `!document.querySelector('main').classList.contains('drop-files')`, 2000), "…and it is no longer lit");
  ok(!P.errors.length, "no page errors", P.errors);
} catch (e) { failures++; console.log("FAIL " + (e?.stack ?? e)); }
finally { await B.close(); server.kill(); }
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
