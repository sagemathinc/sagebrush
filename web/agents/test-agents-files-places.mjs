// ci: web-hosts.1 order=67 runner=bun chrome
// The top rows of Files, the hosts and this browser's files (workspace/files-tree.ts, page/files.ts, page/side-order.ts), in
// headless Chrome with two hosts: dragged into any order with the mouse, the hosts' order the same one as in Agents, moved
// in either; a line shows where; Escape puts it back; near the edges the list scrolls; a place isn't taken for a file, nor a
// file for a place. And a click: on a host's name its window, as in Agents; on the triangle, the picture or left of them it
// opens and closes.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-files-places.mjs
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { rig, sleep, until } from "./two-hosts-kit.mjs";

await rig("agents-files-places", async (K) => {
  const { ok, P, H1, H2, origin, seen } = K, js = JSON.stringify;
  const home = dirname(H1.dir ?? dirname(process.env.STUB_LOG) + "/x");
  mkdirSync(join(home, "sub")); writeFileSync(join(home, "sub", "note.txt"), "a note\n");
  await K.pair(H1); await K.pair(H2);
  const L = `host:${K.idOf(H1)}`, G = `host:${K.idOf(H2)}`, NAMES = { [L]: "lite", [G]: "big-server", browser: "browser" };
  const place = (key) => `#side-files-body .ft-place[data-place="${key === "browser" ? key : key.replace("host:", "machine:")}"]`;
  const FILES = `[...document.querySelectorAll("#side-files-body .ft-place .ft-name")].map((e) => e.textContent).join()`, AGENTS = `[...document.querySelectorAll("#threads .thost .thost-name")].map((e) => e.textContent).join()`;
  const files = () => P.ev(FILES), agents = () => P.ev(AGENTS);
  const inFiles = (...n) => seen(`${FILES} === ${js(n.join())}`, 5000), inAgents = (...n) => seen(`${AGENTS} === ${js(n.join())}`, 5000);
  const OPEN = (key) => `document.querySelector(${js(place(key))})?.getAttribute("aria-expanded") === "true"`;
  const LINE = `(() => { const e = document.querySelector("#side-files-body .ft-above, #side-files-body .ft-below"); return e ? (e.classList.contains("ft-above") ? "above " : "below ") + e.querySelector(".ft-name").textContent : ""; })()`;
  await P.until(`document.querySelectorAll("#side-files-body .ft-place").length === 3`, 20_000);
  ok(await inFiles("big-server", "lite", "This browser") && await inAgents("On big-server", "On lite", "In this browser"), "(both lists: the hosts by name, then this browser)", [await files(), await agents()]);

  // ---- The computer of the chat at hand goes first in Files alone, without moving the hosts in Agents.
  const chat = K.chat(H1, "On the smaller computer"), other = K.chat(H2, "On the larger computer");
  const show = async (id) => {
    const row = `document.querySelector('#threads .thread[data-thread="${id}"]')`;
    await P.until(`!!${row}`); await P.ev(`(${row}.click(), true)`); await P.until(`${row}?.classList.contains("on")`);
  };
  await show(chat);
  ok(await inFiles("lite", "big-server", "This browser") && await inAgents("On big-server", "On lite", "In this browser"), "FP-chat: the chat's computer first in Files alone", await files());
  await show(other);
  const switched = await inFiles("big-server", "lite", "This browser");
  await show(chat);
  ok(switched && await inFiles("lite", "big-server", "This browser"), "FP-other: another chat and back, each computer first in turn", await files());
  await P.ev(`(document.querySelector("#brand").click(), true)`); await P.until(`document.body.classList.contains("file-main")`);

  // ---- the click
  const box = (key, part) => P.ev(`(() => { const e = document.querySelector(${js(place(key))} + ${js(part ? ` ${part}` : "")}), r = (e.scrollIntoView({ block: "nearest" }), e.getBoundingClientRect()); return { x: r.left + ${part ? "r.width / 2" : "1"}, y: r.top + r.height / 2 }; })()`);
  const click = async (p) => { await K.mouse("mousePressed", p); await K.mouse("mouseReleased", p); await sleep(150); };
  const D = `document.querySelector("dialog.host-page-dlg[open]")`, shut = () => P.ev(`(${D}?.close(), true)`);
  const at = (path, host = L) => `#side-files-body .ft-row[data-place="${host.replace("host:", "machine:")}"][data-path$="${path}"]`;
  // The first host's listing pushes the second heading down. Measure the click once both lists are here.
  await P.until(`!!document.querySelector(${js(at("/sub", G))}) && !!document.querySelector(${js(at("/sub"))})`, 20_000);
  const was = await P.ev(OPEN(L));
  await click(await box(L, ".ft-name"));
  ok(await seen(`/lite/.test(${D}?.textContent ?? "")`, 5000) && (await P.ev(OPEN(L))) === was, "FP-name: a click on a host's name: its window, and its files stay as they were", await P.ev(OPEN(L)));
  const files1 = await P.ev(`${D}?.querySelector("h3, h2")?.textContent ?? ""`);
  await shut(); await P.ev(`(document.querySelector('${K.sec(L)} .thost-name').click(), true)`);
  ok(await seen(`!!${D}`, 5000) && (await P.ev(`${D}.querySelector("h3, h2")?.textContent ?? ""`)) === files1, "FP-same: …the same window as by its name in Agents", files1);
  await shut();
  const turned = [];
  for (const part of [".ft-caret", ".ft-ic", ""]) { const before = await P.ev(OPEN(L)); await click(await box(L, part)); turned.push((await P.ev(OPEN(L))) !== before && !(await P.ev(`!!${D}`))); await click(await box(L, part)); turned.push((await P.ev(OPEN(L))) === before); }
  ok(turned.every(Boolean), "FP-left: on the triangle, on the picture and left of them: opened or closed, and no window", turned);
  const b0 = await P.ev(OPEN("browser")); await click(await box("browser", ".ft-name"));
  ok((await P.ev(OPEN("browser"))) !== b0 && !(await P.ev(`!!document.querySelector("dialog[open]")`)), "FP-browser: This browser has no window: its name opens and closes it", [b0, await P.ev(OPEN("browser")), await P.ev(`[...document.querySelectorAll("dialog[open]")].map((d) => d.className + d.textContent.slice(0, 80))`)]);
  await click(await box("browser", ".ft-name"));
  const key = async (k) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: k, code: k, ...(k === "Enter" ? { text: "\r", windowsVirtualKeyCode: 13 } : { windowsVirtualKeyCode: { ArrowLeft: 37, ArrowRight: 39 }[k] }) }); await sleep(150); };
  await P.ev(`(document.querySelector(${js(place(L))}).focus(), true)`);
  await key("Enter"); const byKey = await P.ev(`!!${D}`); await shut();
  await P.ev(`(document.querySelector(${js(place(L))}).focus(), true)`);
  await key("ArrowLeft"); const closed = !(await P.ev(OPEN(L))); await key("ArrowRight");
  ok(byKey && closed && await P.ev(OPEN(L)), "FP-keys: Enter on a host: its window; the arrows close and open it", [byKey, closed]);
  const hint = await P.ev(`[...document.querySelectorAll(${js(`${place(L)} .ft-name, ${place(L)} .ft-caret, ${place("browser")} .ft-name`)})].map((e) => e.title)`);
  ok(/^Hide its files$/.test(hint[0]) && /Click for this host's page; drag to move it$/.test(hint[1]) && /Click to open or close it; drag to move it$/.test(hint[2]), "FP-hint: each says what a click on it does", hint);

  // ---- dragged
  for (const k of [L, G, "browser"]) if (await P.ev(OPEN(k))) await click(await box(k, ".ft-caret"));
  let d = await K.dragged(place("browser"));
  await d.over(place(G));
  ok((await P.ev(LINE)) === "above big-server" && await P.ev(`!document.querySelector("#side-files-body .dropto, #side-files-body .droparea")`), "FP-line: a place over another: a line where it would stand, and no folder lit", await P.ev(LINE));
  await d.shot("w1-over");
  await d.drop();
  ok(await inFiles("This browser", "big-server", "lite") && await inAgents("On big-server", "On lite", "In this browser"), "FP-top: this browser's files to the top; its chats in Agents stay where they are", [await files(), await agents()]);
  d = await K.dragged(place(G)); await d.over(place(L));
  ok((await P.ev(LINE)) === "below lite", "FP-below: from above: the line is below", await P.ev(LINE));
  await d.drop();
  ok(await inFiles("This browser", "lite", "big-server") && await inAgents("On lite", "On big-server", "In this browser"), "FP-both: a host moved in Files is moved in Agents", [await files(), await agents()]);
  await K.shot("w1-done");
  d = await K.dragged(`${K.sec(G)} .thost-name`); await d.over(K.sec(L)); await d.drop();
  ok(await inAgents("On big-server", "On lite", "In this browser") && await inFiles("This browser", "big-server", "lite"), "FP-agents: …and moved in Agents, in Files, this browser's files still at the top", [await agents(), await files()]);
  await K.open();
  ok(await inFiles("This browser", "big-server", "lite"), "FP-kept: kept: the page opened again", await files());
  await show(other); await show(chat);
  ok(await inFiles("This browser", "big-server", "lite"), "FP-chat-kept: opening both chats after a drag keeps the order chosen in Files", await files());
  await P.ev(`(document.querySelector("#brand").click(), true)`); await P.until(`document.body.classList.contains("file-main")`);

  // (nothing can be kept, this browser's room is full: it's moved all the same)
  await P.ev(`(() => { const put = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === "sb-side-order") throw new DOMException("Full", "QuotaExceededError"); return put.call(this, k, v); }; window.room = () => { Storage.prototype.setItem = put; }; return true; })()`);
  d = await K.dragged(place(G)); await d.over(place(L)); await d.drop();
  ok(await inFiles("This browser", "lite", "big-server") && await inAgents("On lite", "On big-server", "In this browser"), "FP-full: with this browser's storage full, a place is moved all the same", [await files(), await agents()]);
  await P.ev(`(window.room(), true)`);
  d = await K.dragged(place(L)); await d.over(place(G)); await d.drop(); await inFiles("This browser", "big-server", "lite");

  // ---- let go in the room between two rows (a place has some above it)
  const between = (a, b) => P.ev(`(() => { const [a, b] = ${js([a, b].map(place))}.map((q) => document.querySelector(q).getBoundingClientRect()); return { x: a.left + 60, y: (a.bottom + b.top) / 2, room: b.top - a.bottom }; })()`);
  d = await K.dragged(place("browser")); let gap = await between(G, L); await d.over(gap);
  const downTo = await P.ev(LINE); await d.drop();
  ok(gap.room >= 2 && downTo === "below big-server" && await inFiles("big-server", "This browser", "lite"), "FP-between: let go between two rows, from above them: the line is between them, and there it goes", [gap, downTo, await files()]);
  d = await K.dragged(place(L)); gap = await between(G, "browser"); await d.over(gap);
  const upTo = await P.ev(LINE); await d.drop();
  ok(gap.room >= 2 && upTo === "above This browser" && await inFiles("big-server", "lite", "This browser"), "FP-between-up: …from below them, the same", [gap, upTo, await files()]);
  d = await K.dragged(place("browser")); await d.over(await between(G, L));
  ok((await P.ev(LINE)) === "above lite", "FP-between-next: the row under the room itself, moved up into it: above the one that was over it", await P.ev(LINE));
  await d.over(place(G)); await d.drop(); await inFiles("This browser", "big-server", "lite");

  // ---- given up
  const over = (sel) => P.ev(`(document.querySelector(${js(sel)}).dispatchEvent(new DragEvent("dragend", { bubbles: true })), true)`);
  d = await K.dragged(place("browser")); await d.over(place(G)); await d.cancel(); await over(place("browser")); await sleep(200);
  ok((await files()) === "This browser,big-server,lite" && !(await P.ev(LINE)) && !(await P.ev(`!!document.querySelector("#side-files-body .dragging")`)), "FP-escape: Escape: as it was, and no line stays", [await files(), await P.ev(LINE)]);
  // (over the chats: not a place for it)
  d = await K.dragged(place(G)); await d.over(K.sec(L)); await d.drop(); await over(place(G)); await sleep(200);
  ok((await files()) === "This browser,big-server,lite" && (await agents()) === "On big-server,On lite,In this browser", "FP-elsewhere: let go over Agents: nothing is moved", [await files(), await agents()]);

  // ---- files go on as they do
  await click(await box(L, ".ft-caret"));
  await P.until(`!!document.querySelector(${js(at("/sub"))})`, 10_000);
  await P.ev(`(document.querySelector(${js(at("/sub"))}).click(), true)`);
  await P.until(`!!document.querySelector(${js(at("/note.txt"))})`, 10_000);
  d = await K.dragged(place(G)); await d.over(at("/sub"));
  ok((await P.ev(`document.querySelectorAll("#side-files-body .dropto, #side-files-body .droparea").length`)) === 0, "FP-notfile: a host over a folder isn't put into it");
  await d.over(place(L)); await d.drop();
  ok(await inFiles("This browser", "lite", "big-server") && existsSync(join(home, "sub", "note.txt")), "FP-open: …it goes below the host whose files are shown", await files());
  d = await K.dragged(at("/note.txt")); await d.over(place(L));
  const lit = await P.ev(`[document.querySelector(${js(place(L))}).classList.contains("dropto"), ${LINE}]`);
  await d.drop();
  ok(lit[0] && !lit[1] && await until(() => existsSync(join(home, "note.txt")) && !existsSync(join(home, "sub", "note.txt"))) && (await files()) === "This browser,lite,big-server", "FP-file: a file let go over a host's row is moved there, and the rows stay", [lit, await files()]);

  // ---- a long list
  for (let i = 0; i < 60; i++) writeFileSync(join(home, `f${i}.txt`), "");
  await P.until(`document.querySelectorAll("#side-files-body .ft-row").length > 50`, 20_000);
  const Y = `document.querySelector("#side-files-body .ft-scroll").scrollTop`;
  await P.ev(`(document.querySelector("#side-files-body .ft-scroll").scrollTop = 0, true)`);
  d = await K.dragged(place("browser"));
  const r = await P.ev(`(() => { const r = document.querySelector("#side-files-body .ft-scroll").getBoundingClientRect(); return { x: Math.round(r.left + 60), bottom: Math.round(r.bottom), top: Math.round(r.top) }; })()`);
  for (let i = 0; i < 100 && (await P.ev(`${Y} + document.querySelector("#side-files-body .ft-scroll").clientHeight < document.querySelector("#side-files-body .ft-scroll").scrollHeight - 2`)); i++) { await d.over({ x: r.x, y: r.bottom - 9 }); await sleep(40); }
  await sleep(200); await d.over({ x: r.x, y: r.bottom - 9 });
  const down = await P.ev(Y);
  ok(down > 300 && await P.ev(`!!document.querySelector("#side-files-body .ft-below")`), "FP-scroll: held near the edge, the list scrolls to its end, and the line is under the last row", down);
  const under = [await P.ev(LINE), await P.ev(`document.elementFromPoint(${r.x}, ${r.bottom - 9}).outerHTML.slice(0, 120)`)];
  await d.drop();
  ok(await inFiles("lite", "big-server", "This browser"), "FP-end: let go there: the last", [await files(), under]);

  // (the dragged one is far away by the end: its own row, kept out of sight for the drag, takes neither room nor the drop)
  const SC = `document.querySelector("#side-files-body .ft-scroll")`;
  for (let i = 60; i < 360; i++) writeFileSync(join(home, `f${i}.txt`), "");
  await P.until(`${SC}.scrollHeight > 360 * 24`, 30_000);
  await P.ev(`(${SC}.scrollTop = 0, true)`); await sleep(300);
  d = await K.dragged(place(L)); const tall = await P.ev(`${SC}.scrollHeight`);
  for (let i = 0; i < 400 && (await P.ev(`${Y} + ${SC}.clientHeight < ${SC}.scrollHeight - 2`)); i++) { await d.over({ x: r.x, y: r.bottom - 9 }); await sleep(30); }
  await sleep(200); await d.over({ x: r.x, y: r.bottom - 9 });
  const end = await P.ev(`({ tall: ${SC}.scrollHeight, away: [...document.querySelectorAll("#side-files-body .ft-row[hidden]")].map((e) => e.getBoundingClientRect().height) })`), endLine = await P.ev(LINE);
  await d.drop();
  const dropped = `(() => {
    const row = document.querySelector(${js(place(L))})?.getBoundingClientRect(), list = ${SC}.getBoundingClientRect();
    return row?.height > 0 && row.top >= list.top - 1 && row.bottom <= list.bottom + 1;
  })()`;
  ok(end.away.length === 1 && end.away[0] === 0 && Math.abs(end.tall - tall) < 3 && endLine === "below This browser" && await seen(`${FILES} === "big-server,This browser,lite" && ${dropped}`, 5000), "FP-far: a host with 360 files shown, dragged to the end of the list: it's put there", [tall, end, endLine, await files(), await P.ev(Y)]);

  // ---- the page loaded again with the files of one computer scrolled down, then a chat on the other: its files in sight
  const IN_SIGHT = `(() => { const v = ${SC}.getBoundingClientRect(); return [...new Set([...document.querySelectorAll("#side-files-body .ft-row[data-place]")].filter((e) => { const b = e.getBoundingClientRect(); return b.height > 0 && b.top < v.bottom - 2 && b.bottom > v.top + 2; }).map((e) => e.dataset.place))].join(); })()`;
  const M = (key) => key.replace("host:", "machine:"), top = () => P.ev(`${SC}.scrollTop`);
  await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` }); await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
  await P.ev(`(localStorage.removeItem("sb-side-order"), ["sb-files-open-v1", "sb-files-seen-v1"].forEach((x) => localStorage.removeItem(x)), sessionStorage.removeItem("sb-files-at-v1"), true)`);
  await P.navigate(`${origin}/agents/?chat=${chat}`); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(chat)}`, 20_000);
  // (a long list draws only what's near the view: the first place says whose are first)
  await P.until(`${FILES}.startsWith("lite") && ${SC}.scrollHeight > 700 * 20`, 30_000); await sleep(500);
  await P.ev(`(${SC}.scrollTop = 1100, true)`); await sleep(300);
  await P.navigate(`${origin}/agents/?chat=${chat}`); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(chat)} && ${SC}.scrollTop > 0`, 20_000);
  await P.until(`${SC}.scrollHeight > 700 * 20`, 30_000); await sleep(500);
  const again = [await top(), await P.ev(IN_SIGHT)];
  ok(Math.abs(again[0] - 1100) < 30 && again[1] === M(L), "FP-reload: the page loaded again: Files where it was scrolled to", again);
  await show(other); await sleep(2000);
  const went = [await files(), await top(), await P.ev(IN_SIGHT)];
  ok(went[0].startsWith("big-server") && went[1] === 0 && went[2] === M(G), "FP-reload-other: …then a chat on the other computer: that one's files are what's in sight", went);
});
