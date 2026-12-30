// ci: web-hosts.1 order=67 runner=bun chrome
// The top rows of Files, the hosts and this browser's files (workspace/files-tree.ts, page/files.ts, page/side-order.ts), in
// headless Chrome with two hosts: dragged into any order with the mouse, the hosts' order the same one as in Agents, moved
// in either; a line shows where; Escape puts it back; near the edges the list scrolls; a place isn't taken for a file, nor a
// file for a place; a folder of 5,200 files is shown to its last. And a click: on a host's name its window, as in Agents; on the triangle, the picture or left of them it
// opens and closes.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-files-places.mjs
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { rig, sleep, until } from "./two-hosts-kit.mjs";

await rig("agents-files-places", async (K) => {
  const { ok, P, H1, H2, seen } = K, js = JSON.stringify;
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

  // ---- a folder of more files than a host lists at once
  for (let i = 0; i < 5200; i++) writeFileSync(join(home, "sub", `n${String(i).padStart(4, "0")}`), "");
  const SUB = `document.querySelector(${js(at("/sub"))})`;
  if (!(await P.ev(OPEN(L)))) await click(await box(L, ".ft-caret"));
  // (the list drawn from a place in it, till the row is there: only the rows in view are drawn)
  const shown = async (row, top) => { for (let i = 0; i < 100; i++) { await P.ev(`(${SC}.scrollTop = ${top}, true)`); await sleep(150); if (await P.ev(`!!(${row})`)) return true; } return false; };
  const PLACE = `document.querySelector(${js(place(L))})`;
  const there = await shown(PLACE, 0) || await shown(PLACE, `${SC}.scrollHeight`);
  const from = there ? await P.ev(`${PLACE}.getBoundingClientRect().top - ${SC}.getBoundingClientRect().top + ${SC}.scrollTop`) : 0;
  const open = there && await shown(SUB, from);
  if (open && !(await P.ev(`${SUB}.getAttribute("aria-expanded") === "true"`))) await P.ev(`(${SUB}.click(), true)`);
  const long = open && await seen(`${SC}.scrollHeight > 5200 * 20`, 20_000);
  const tallRow = open ? await P.ev(`${SUB}.getBoundingClientRect().height`) : 0;
  const last = long && await shown(`document.querySelector(${js(at("/sub/n5199"))})`, from + tallRow * 5195);
  ok(last && !(await P.ev(`document.querySelector("#side-files-body").textContent.includes("more not shown")`)), "FP-lots: a host's folder of 5,200 files: its last file is there too", { there, open, long, last, from, tallRow });
  // (from the first file to the last with Shift: the pages between aren't here. Held up, then refused, they show what's selected meanwhile)
  const row = (name) => `document.querySelector(${js(at("/sub/" + name))})`, atRow = (n) => from + tallRow * Math.max(0, n - 4);
  const LOC = `globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get(${js(L.replace("host:", "machine:"))})`;
  // (a real click at the middle of the row, so that Shift is held as a person holds it)
  const clickRow = async (name, shift) => {
    // (in view first: a row is drawn a little before and after what the list shows)
    await P.ev(`(${row(name)}.scrollIntoView({ block: "nearest" }), true)`); await sleep(200);
    await seen(`!!${row(name)}`, 5000);
    const p = await P.ev(`(() => { const r = ${row(name)}.getBoundingClientRect(); return { x: r.left + 60, y: r.top + r.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1, modifiers: shift ? 8 : 0 });
    await sleep(150);
  };
  const press = async (key, vk) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: vk }); await sleep(300); };
  const SEL = `document.querySelectorAll("#side-files-body .ft-row.sel").length`;
  // (this listing's pages between the first and the last forgotten: the folder listed anew, from its top)
  const anew = async () => {
    await shown(row("n0000"), from);
    await P.ev(`(() => { const l = ${LOC}, was = window.pageWas ??= l.listPage; window.listed = 0; l.listPage = async function (...a) { const r = await was.apply(this, a); if (!a[1].offset) window.listed++; return r; }; return true; })()`);
    writeFileSync(join(home, "sub", "n5199"), String(Math.random()));
    await seen("window.listed > 0", 20_000); await sleep(400);
  };
  const hold = (how) => P.ev(`(() => { const l = ${LOC}; window.go = null; const wait = new Promise((ok) => { window.go = ok; }); l.listPage = async function (...a) { if (a[1].offset === 2500) { await wait; if (${js(how)} === "refuse") throw new Error("no"); } return window.pageWas.apply(this, a); }; return true; })()`);
  const range = async () => { await shown(row("n0000"), from); await clickRow("n0000"); await shown(row("n5199"), atRow(5199)); await clickRow("n5199", true); };
  await anew(); await hold("late"); await range(); await sleep(500);
  const meanwhile = await P.ev(SEL);
  await press("Delete", 46);
  const asked = await P.ev(`!!document.querySelector("dialog[open]")`);
  await P.ev("(window.go(), true)");
  const all = await seen(`${row("n5199")}?.classList.contains("sel")`, 20_000), middle = [];
  for (const n of [0, 499, 500, 2499, 2500, 2750, 2999, 3000, 5198]) { const name = `n${String(n).padStart(4, "0")}`; middle.push(await shown(row(name), atRow(n)) && await P.ev(`${row(name)}.classList.contains("sel")`)); }
  ok(meanwhile === 0 && !asked && existsSync(join(home, "sub", "n0000")) && existsSync(join(home, "sub", "n5199")) && all && middle.every(Boolean), "FP-range: Shift-click over pages not here yet: nothing is selected, and Delete does nothing, till all of them are; then every file between", { meanwhile, asked, all, middle });
  // (one of the folder's files written: listed anew, and all of them selected still)
  const n0 = await P.ev(`(window.listed = 0, ${LOC}.listPage = async function (...a) { const r = await window.pageWas.apply(this, a); if (!a[1].offset) window.listed++; return r; }, 1)`);
  writeFileSync(join(home, "sub", "n5000"), "changed");
  const again = n0 && await seen("window.listed > 0", 20_000); await sleep(800);
  const still = []; for (const n of [0, 1700, 2750, 5199]) { const name = `n${String(n).padStart(4, "0")}`; still.push(await shown(row(name), atRow(n)) && await P.ev(`${row(name)}.classList.contains("sel")`)); }
  ok(again && still.every(Boolean), "FP-range-kept: a file in it written since: the same files are selected", { again, still });
  await shown(row("n0000"), from); await clickRow("n0000");
  await anew(); await hold("refuse"); await range(); await P.ev("(window.go(), true)");
  const said = await seen(`/not all the files in between could be read/.test(document.querySelector("#toast:not([hidden])")?.textContent ?? "")`, 10_000);
  ok(said && await P.ev(SEL) === 0, "FP-range-refused: a page between that can't be read: said, and nothing is selected", [said, await P.ev(SEL)]);
  await P.ev(`(${LOC}.listPage = window.pageWas, true)`);

  // ---- hidden files asked for while such a folder's first page is on its way
  mkdirSync(join(home, "dots"));
  for (let i = 0; i < 5100; i++) writeFileSync(join(home, "dots", `d${String(i).padStart(4, "0")}`), "");
  writeFileSync(join(home, "dots", ".first"), "");
  const DOTS = `document.querySelector(${js(at("/dots"))})`;
  const dots = await shown(DOTS, from - tallRow * 3);
  await P.ev(`(() => { const l = ${LOC}, wait = new Promise((ok) => { window.go = ok; }); let one = true; l.listPage = async function (...a) { const r = await window.pageWas.apply(this, a); if (one && "total" in r) { one = false; window.firstHere = true; await wait; } return r; }; return true; })()`);
  await P.ev(`(${DOTS}.click(), true)`);
  const held = await seen("window.firstHere", 20_000);
  await shown(PLACE, 0) || await shown(PLACE, `${SC}.scrollHeight`);
  await P.ev(`(() => { const r = ${PLACE}, b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return true; })()`);
  await P.ev(`([...document.querySelectorAll(".ft-menu button")].find((x) => x.firstElementChild.textContent === "Show hidden files").click(), true)`);
  await P.ev("(window.go(), true)");
  const dot = await shown(`document.querySelector(${js(at("/dots/.first"))})`, from - tallRow * 3);
  ok(dots && held && dot, "FP-hidden: hidden files shown while a long folder is being listed: they're there", { dots, held, dot });
  await K.shot("lots");
});
