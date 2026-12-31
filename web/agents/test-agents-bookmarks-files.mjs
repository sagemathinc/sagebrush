// ci: web-artifacts.2 order=99 runner=bun chrome
// Bookmarks of files, whiteboards and notebooks' cells (page/bookmark-files.ts), in real Chrome with
// two hosts: the icon in a file's head; its name, first lines and folder in the list; a press opens it beside the chat;
// renamed in Files, its bookmark goes along; deleted, it says so; this browser's own file is said to be another browser's
// where it is.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-bookmarks-files.mjs   (SHOTS=<folder>: pictures)
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { rig, sleep, until } from "./projects-kit.mjs";

await rig("agents-bookmarks-files", async (K) => {
  const { ok, P, H1, seen } = K, js = JSON.stringify, home = dirname(process.env.STUB_LOG), ROW = "#side-marks", B = "#mark-file";
  mkdirSync(join(home, "teaching"));
  writeFileSync(join(home, "teaching", "backups.md"), "# Backups\n\nNightly to the second disk, weekly off site.\n");
  copyFileSync(new URL("../../examples/board/calculus/gallery-calculus.board.json", import.meta.url).pathname, join(home, "relay.board.json"));
  const nb = (cells) => JSON.stringify({ cells: cells.map(([id, source, type = "code"]) => ({ cell_type: type, id, metadata: {}, source, ...(type === "code" ? { outputs: [], execution_count: null } : {}) })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 });
  const cells = [["intro", "# Fourier", "markdown"], ...Array.from({ length: 30 }, (_, i) => [`c${i}`, `x${i} = ${i}`]), ["peak", "N = 25\nplot(partial(N))"]];
  writeFileSync(join(home, "fourier.ipynb"), nb(cells));
  const sums = K.chat(H1, "Partial sums");
  H1.chats.send(sums, { id: "u1", text: "hello" });
  await K.pair(H1); await K.pair(K.H2); await K.open(); await K.press(K.row(sums)); await P.until(`!!document.querySelector("#log .turn")`, 20_000);
  const marks = () => [...H1.global.all()].filter((r) => r.rec.kind === "mark" && !r.rec.data.gone).map((r) => r.rec.data), PLACE = `machine:${K.idOf(H1)}`;
  const LIST = `[...document.querySelectorAll("#marks-page .k-e")].map((e) => e.innerText.replace(/\\s+/g, " ").trim())`, list = () => P.ev(LIST);
  const row = (path) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place === ${js(PLACE)} && r.dataset.path === ${js(path)} && !r.classList.contains("ft-place"))`;
  const open = async (path) => { await P.until(`!!${row(path)}`, 15_000); await P.ev(`(${row(path)}.scrollIntoView({ block: "center" }), ${row(path)}.click(), true)`); };
  const tab = (name) => seen(`document.querySelector("#artifacts .tab.on")?.innerText.includes(${js(name)}) && !!document.querySelector(${js(B)}) && !document.body.classList.contains("marks-on")`, 15_000);
  const on = (is) => seen(`document.querySelector(${js(B)})?.getAttribute("aria-pressed") === ${js(String(is))}`);

  // ---- a file
  await open("/teaching"); await open("/teaching/backups.md");
  ok(await tab("backups.md") && await seen(`/Nightly/.test(document.querySelector("#artifacts .pane-body").innerText)`) && await on(false), "a file's head has the icon", await P.ev(`document.querySelector("#artifacts")?.innerText.slice(0, 300)`));
  await K.press(B); await on(true);
  ok(await until(() => marks().length === 1, 15_000) && /^lite:~\/teaching\/backups\.md$/.test(marks()[0].to), "bookmarked by its address", marks());
  await K.shot("file");
  await open("/relay.board.json"); await tab("relay"); await sleep(1500); await on(false); await K.press(B);
  ok(await until(() => marks().some((m) => m.kind === "board"), 15_000) && marks().find((m) => m.kind === "board").lines?.length > 20, "a whiteboard too, with what it says", marks());
  await K.press(ROW);
  ok(await seen(`${LIST}.length === 2 && /^relay\\.board\\.json .* lite:~ · /.test(${LIST}[0]) && /^backups\\.md # Backups Nightly.* lite:~\\/teaching · /.test(${LIST}[1])`), "in the list: its name, its first lines, its folder", await list());
  await K.shot("files-list");
  await K.press("#marks-page .k-e:nth-child(2) .k-go");
  ok(await tab("backups.md") && await on(true), "a press opens it beside the chat");
  await K.press("#close"); await seen(`!document.querySelector("#artifacts .tab.on")`);
  await K.press(ROW); await seen(`${LIST}.length === 2`); await K.press("#marks-page .k-e:nth-child(2) .k-go");
  ok(await tab("backups.md"), "…also once its tab is closed");

  // ---- renamed here, and deleted
  await P.ev(`(${row("/teaching/backups.md")}.focus(), ${row("/teaching/backups.md")}.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true })), true)`);
  await P.until(`!!document.querySelector("#side-files-body input.ft-input")`); await sleep(50);
  await P.ev(`(document.querySelector("#side-files-body input.ft-input").focus(), true)`); await P.send("Input.insertText", { text: "copies" });
  for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  ok(await until(() => marks().some((m) => m.to === "lite:~/teaching/copies.md" && m.title === "copies.md") && marks().length === 2, 15_000) && await on(true), "renamed in Files, its bookmark goes along", marks().map((m) => m.to));
  rmSync(join(home, "teaching", "copies.md"));
  await K.press(ROW);
  ok(await seen(`${LIST}.some((x) => /^copies\\.md .*it isn't there any more/.test(x))`, 15_000), "deleted, it says so, and its lines are there", await list());
  await K.press("#marks-page .k-e:nth-child(2) .k-go");
  ok(await seen(`/isn't there any more/.test(document.querySelector("#toast").innerText) && document.body.classList.contains("marks-on")`, 3000), "…and why, as it's pressed");

  // ---- a notebook's cell
  await K.press("#threads .thread.on"); await open("/fourier.ipynb");
  const cell = (id) => `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .cell")].find((e) => e.cell?.id === ${js(id)})`;
  ok(await seen(`!!${cell("peak")}?.querySelector(".head > .mark-cell")`, 20_000), "a cell's toolbar has the icon");
  const vis = (id) => P.ev(`getComputedStyle(${cell(id)}.querySelector(".mark-cell")).visibility`);
  await P.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
  await P.ev(`(${cell("peak")}.querySelector(".mark-cell").click(), true)`);
  ok(await until(() => marks().some((m) => m.kind === "cell" && m.to === "cell:peak lite:~/fourier.ipynb" && m.lines === "N = 25\nplot(partial(N))"), 15_000), "one press bookmarks the cell: its code, and which it is", marks().filter((m) => m.kind === "cell"));
  await P.ev(`(document.querySelector("#artifacts .pane-host:not([hidden])").scrollTop = 0, true)`);
  ok((await vis("peak")) === "visible" && (await vis("c12")) === "hidden", "it stays in sight there", [await vis("peak"), await vis("c12")]);
  await P.ev(`(${cell("peak")}.scrollIntoView({ block: "center" }), true)`); await K.shot("cell");
  const head = await P.ev(`(() => { const l = [...document.querySelectorAll(".top button")].filter((b) => b.checkVisibility()).map((b) => b.getBoundingClientRect()); return l.flatMap((a, i) => l.slice(i + 1).filter((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1).map((b) => [a.left, a.right, b.left, b.right].map(Math.round).join(" "))); })()`);
  ok(!head.length, "beside an open file the chat's header has room for its buttons: none lies over another", head);
  await K.press("#close"); await seen(`!document.querySelector("#artifacts .tab.on")`);
  // (put elsewhere in the notebook meanwhile)
  writeFileSync(join(home, "fourier.ipynb"), nb([cells[0], cells.at(-1), ...cells.slice(1, -1)]));
  await K.press(ROW); await seen(`${LIST}.length === 3`); await K.shot("cells-list"); await K.press("#marks-page .k-e:nth-child(1) .k-go");
  ok(await seen(`(() => { const e = ${cell("peak")}; if (!e?.classList.contains("msg-here")) return false; const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`, 20_000), "a press opens the notebook at the cell, wherever it is by then, and marks it");
  await K.press("#close"); await seen(`!document.querySelector("#artifacts .tab.on")`);
  writeFileSync(join(home, "fourier.ipynb"), nb(cells.slice(0, -1)));
  await K.press(ROW); await seen(`${LIST}.length === 3`); await K.press("#marks-page .k-e:nth-child(1) .k-go");
  ok(await seen(`/That cell isn't in the notebook any more/.test(document.querySelector("#toast").innerText)`, 20_000), "deleted from it: said");
  // (another cell begins with the same line: it isn't that one, and its icon isn't of that bookmark)
  writeFileSync(join(home, "twin.ipynb"), nb([["one", "value = 25\nplot(partial(N))"], ["last", "last = 1"]]));
  await K.press("#threads .thread.on"); await open("/twin.ipynb"); await P.until(`!!${cell("one")}?.querySelector(".mark-cell")`, 20_000); await P.ev(`(${cell("one")}.querySelector(".mark-cell").click(), true)`);
  await until(() => marks().some((m) => /twin/.test(m.to)), 15_000); await K.press("#close"); await seen(`!document.querySelector("#artifacts .tab.on")`);
  writeFileSync(join(home, "twin.ipynb"), nb([["two", "value = 25\nprint(N)"], ["last", "last = 1"]]));
  await P.ev(`(document.querySelector("#toast").textContent = "", true)`); await K.press(ROW); await P.until(`[...document.querySelectorAll("#marks-page .k-e")].some((e) => /twin/.test(e.innerText))`, 15_000);
  await P.ev(`([...document.querySelectorAll("#marks-page .k-e")].find((e) => /twin/.test(e.innerText)).querySelector(".k-go").click(), true)`);
  const gone = await seen(`/That cell isn't in the notebook any more/.test(document.querySelector("#toast").innerText)`, 20_000), icon = () => P.ev(`${cell("two")}.querySelector(".mark-cell").getAttribute("aria-pressed")`), was = await icon();
  await P.ev(`(${cell("two")}.querySelector(".mark-cell").click(), true)`); const both = await until(() => marks().filter((m) => /twin/.test(m.to)).length === 2, 10_000);
  ok(gone && was === "false" && both, "deleted, and another cell begins with the same line: said too, and that cell's icon is its own", { gone, was, marks: marks().filter((m) => /twin/.test(m.to)) });
  await P.ev(`(${cell("two")}.querySelector(".mark-cell").click(), true)`); await until(() => marks().filter((m) => /twin/.test(m.to)).length === 1, 10_000); await K.press("#close"); await seen(`!document.querySelector("#artifacts .tab.on")`);

  // ---- bookmarked while its computer is away: once the file can be read, by the id alone where it keeps ids
  const away = [["mine", "value = 25\nplot(value)"], ["other", "value = 25\nprint(value)"], ["last", "last = 1"]], H2 = `machine:${K.idOf(K.H2)}`;
  const theirs = (path) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place === ${js(H2)} && (${js(path)} ? r.dataset.path === ${js(path)} : r.classList.contains("ft-place")))`;
  const marked = (id) => P.ev(`${cell(id)}?.querySelector(".mark-cell")?.getAttribute("aria-pressed")`), online = (is) => P.until(`document.querySelector('#threads .thost[data-key="host:${K.idOf(K.H2)}"] .conn')?.classList.contains("on") === ${is}`, 60_000);
  // (and one whose file keeps none)
  const plain = (l) => JSON.stringify({ cells: l.map((source) => ({ cell_type: "code", metadata: {}, source, outputs: [], execution_count: null })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 4 }), first = `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .cell")].find((e) => /shown_here/.test(e.cell?.ta.value))`;
  writeFileSync(join(home, "away.ipynb"), nb(away)); writeFileSync(join(home, "none.ipynb"), plain(["a = 1", "b = 2", "shown_here = 3", "c = 4"]));
  await K.press("#threads .thread.on"); await P.until(`!!${theirs("")}`, 15_000);
  if (!(await seen(`!!${theirs("/away.ipynb")}`, 4000))) await P.ev(`(${theirs("")}.click(), true)`);
  await P.until(`!!${theirs("/away.ipynb")}`, 15_000); await P.ev(`(${theirs("/away.ipynb")}.click(), true)`); await P.ev(`(${theirs("/away.ipynb")}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, detail: 2 })), true)`); await P.until(`!!${cell("other")}?.querySelector(".mark-cell")`, 20_000);
  await P.until(`!!${theirs("/none.ipynb")}`, 15_000); await P.ev(`(${theirs("/none.ipynb")}.click(), true)`); await P.until(`!!${first}?.querySelector(".mark-cell")`, 20_000);
  const port = K.H2.transport.loopbackPort; await K.stop(K.H2); await online(false);
  await P.ev(`(${first}.querySelector(".mark-cell").click(), true)`); await until(() => marks().some((m) => /none/.test(m.to)), 20_000);
  await P.ev(`([...document.querySelectorAll("#artifacts .tab")].find((t) => t.innerText.includes("away")).click(), true)`); await P.until(`!!${cell("mine")}?.checkVisibility()`, 10_000);
  await P.ev(`(${cell("mine")}.querySelector(".mark-cell").click(), true)`);
  ok(await until(() => marks().some((m) => /away/.test(m.to)), 20_000) && marks().find((m) => /away/.test(m.to)).unsure === true && (await marked("mine")) === "true", "its computer away, a cell can be bookmarked", marks().filter((m) => /away/.test(m.to)));
  for (let i = 0; i < 2; i++) { await K.press("#close"); await sleep(400); } await seen(`!document.querySelector("#artifacts .tab.on")`);
  // (its own format, 4.5, is what counts, not the one its metadata says of another)
  { const { metadata, ...x } = JSON.parse(nb(away.slice(1))); writeFileSync(join(home, "away.ipynb"), JSON.stringify({ ...x, metadata: { ...metadata, source: { nbformat: 4, nbformat_minor: 4 } } })); } writeFileSync(join(home, "none.ipynb"), plain(["b = 2", "shown_here = 3", "c = 4"]));
  let again = K.start("big-server", port);
  try {
    await online(true); await P.ev(`(document.querySelector("#toast").textContent = "", true)`); await K.press(ROW);
    const one = `[...document.querySelectorAll("#marks-page .k-e")].find((e) => /away/.test(e.innerText))`; await P.until(`!!${one}`, 15_000); await P.ev(`(${one}.querySelector(".k-go").click(), true)`);
    const lost = await seen(`/That cell isn't in the notebook any more/.test(document.querySelector("#toast").innerText)`, 25_000);
    ok(lost && (await marked("other")) === "false" && !(await P.ev(`${cell("other")}.classList.contains("msg-here")`)), "…deleted there meanwhile: said, and the cell that begins as it did isn't taken for it", [lost, await marked("other"), await P.ev(`document.querySelector("#toast").innerText`)]);
    ok(await until(() => { const m = marks().find((m) => /away/.test(m.to)); return m && m.unsure === undefined && m.nth === undefined; }, 10_000), "…and from then on it's known that its notebook keeps ids", marks().filter((m) => /away/.test(m.to)));
    const it = `[...document.querySelectorAll("#marks-page .k-e")].find((e) => /none/.test(e.innerText))`; await K.press(ROW); await P.until(`!!${it}`, 15_000); await P.ev(`(${it}.querySelector(".k-go").click(), true)`);
    ok(await seen(`${first}?.classList.contains("msg-here")`, 25_000) && await until(() => { const m = marks().find((m) => /none/.test(m.to)); return m && m.unsure === undefined && m.nth === 2; }, 10_000), "…where it keeps none: by its words, as ever", [await P.ev(`[document.querySelector("#toast").innerText, document.querySelector("#artifacts")?.innerText.slice(0, 300)]`), marks().filter((m) => /none/.test(m.to))]);
    for (let i = 0; i < 2; i++) { await K.press("#close"); await sleep(400); } await seen(`!document.querySelector("#artifacts .tab.on")`);
    // (a notebook of one cell, open as its computer comes back: known without the bookmark being opened. And one that has
    //  only an empty cell left)
    writeFileSync(join(home, "lone.ipynb"), nb([["alone", "lone = 1"]])); writeFileSync(join(home, "blank.ipynb"), nb([["full", "full = 1"], ["empty", ""]]));
    const mark = (re) => marks().find((m) => re.test(m.to)), pressMark = (id) => P.ev(`(${cell(id)}.querySelector(".mark-cell").click(), true)`);
    await K.press("#threads .thread.on");
    for (const [f, id] of [["/blank.ipynb", "full"], ["/lone.ipynb", "alone"]]) {
      await P.until(`!!${theirs(f)}`, 20_000); await P.ev(`(${theirs(f)}.click(), true)`); await P.ev(`(${theirs(f)}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, detail: 2 })), true)`); await P.until(`!!${cell(id)}?.querySelector(".mark-cell")`, 20_000);
    }
    await again.stop(); await online(false);
    await pressMark("alone"); await P.ev(`([...document.querySelectorAll("#artifacts .tab")].find((t) => t.innerText.includes("blank")).click(), true)`); await P.until(`!!${cell("full")}?.checkVisibility()`, 10_000); await pressMark("full");
    const both = await until(() => mark(/lone/)?.unsure && mark(/blank/)?.unsure, 20_000);
    await P.ev(`([...document.querySelectorAll("#artifacts .tab")].find((t) => t.innerText.includes("lone")).click(), true)`); await P.until(`!!${cell("alone")}?.checkVisibility()`, 10_000);
    writeFileSync(join(home, "lone.ipynb"), nb([["alone", "lone = 2"]])); writeFileSync(join(home, "blank.ipynb"), nb([["empty", ""]]));
    again = K.start("big-server", port); await online(true);
    ok(both && await until(() => mark(/lone/).unsure === undefined && mark(/lone/).nth === undefined, 20_000), "a notebook of one cell, open as its computer is back: known, with nothing pressed", marks().filter((m) => /lone|blank/.test(m.to)));
    await P.ev(`(document.querySelector("#toast").textContent = "", true)`); await K.press(ROW);
    const b1 = `[...document.querySelectorAll("#marks-page .k-e")].find((e) => /blank/.test(e.innerText))`; await P.until(`!!${b1}`, 15_000); await P.ev(`(${b1}.querySelector(".k-go").click(), true)`);
    ok(await seen(`/That cell isn't in the notebook any more/.test(document.querySelector("#toast").innerText)`, 25_000), "one that has only an empty cell left: said that the bookmarked one is gone", await P.ev(`[document.querySelector("#toast").innerText, ${cell("empty")}?.checkVisibility()]`));
    for (let i = 0; i < 2; i++) { await K.press("#close"); await sleep(400); } await seen(`!document.querySelector("#artifacts .tab.on")`);
  } finally { await again.stop(); }

  // ---- a notebook whose cells have no ids (nbformat 4.4): found by its first words and its place, after a reload too
  const old = (l) => JSON.stringify({ cells: l.map((source) => ({ cell_type: "code", metadata: {}, source, outputs: [], execution_count: null })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 4 });
  const src = [...Array.from({ length: 12 }, (_, i) => `x${i} = ${i}`), "same = 1\nshow(same)", ...Array.from({ length: 12 }, (_, i) => `y${i} = ${i}`), "same = 1\nshow(same)", "last = 1"], CELLS = `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .cell")]`;
  writeFileSync(join(home, "old.ipynb"), old(src));
  await K.press("#threads .thread.on"); await open("/old.ipynb"); await P.until(`${CELLS}.length === ${src.length} && !!${CELLS}[25].querySelector(".mark-cell")`, 20_000);
  await P.ev(`(${CELLS}[25].querySelector(".mark-cell").click(), true)`); await until(() => marks().some((m) => /old\.ipynb/.test(m.to)), 15_000);
  const here = (i) => seen(`(() => { const e = ${CELLS}[${i}]; if (!e?.classList.contains("msg-here")) return false; const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`, 20_000), to = async () => { await K.press(ROW); await P.until(`[...document.querySelectorAll("#marks-page .k-e")].some((e) => /old\\.ipynb/.test(e.innerText))`, 15_000); await P.ev(`([...document.querySelectorAll("#marks-page .k-e")].find((e) => /old\\.ipynb/.test(e.innerText)).querySelector(".k-go").click(), true)`); };
  await K.press("#close"); await K.open(); await to();
  ok(await here(25), "a cell without an id: after a reload its bookmark opens at it, not at the one with the same words before it", await P.ev(`document.querySelector("#toast")?.innerText`));
  ok(await seen(`${CELLS}[25].querySelector(".mark-cell").getAttribute("aria-pressed") === "true" && ${CELLS}.filter((e) => e.querySelector(".mark-cell")?.getAttribute("aria-pressed") === "true").length === 1`), "…and its icon says that it's bookmarked, no other's");
  // ---- opened while the page still starts (its storage opens only as this test lets it): it stays, whatever the start's end would show
  {
    const { identifier } = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const open = IDBFactory.prototype.open, let_ = new Promise((r) => { window.letGo = r; }); window.asked = 0;
      IDBFactory.prototype.open = function (name, ...v) { const r = open.call(this, name, ...v); if (name === "sagebrush-workspace") { asked++; let f = null; Object.defineProperty(r, "onsuccess", { get: () => f, set: (g) => { f = g; r.addEventListener("success", (e) => void let_.then(() => g.call(r, e))); } }); } return r; }; }` }).then((r) => r.result ?? r);
    // (the address follows the place from the start's end on: the place first in it)
    const BEGUN = `/^\\?(chat=|home)/.test(location.search)`, held = () => P.ev(`asked > 0 && !${BEGUN}`), started = async () => { await P.ev(`(letGo(), true)`); await P.until(BEGUN, 15_000); await sleep(1500); };
    const stays = () => P.ev(`${CELLS}.length === ${src.length} && ${CELLS}[25].checkVisibility()`), shown = () => P.ev(`[location.search, document.body.className, document.querySelector("#artifacts .tab.on")?.innerText, ${CELLS}.length]`);
    await K.press("#close"); await K.open(); const h1 = await held(); await to(); const there = await here(25), still = await held(); await started();
    ok(h1 && there && still && await stays(), "a bookmark pressed while the page still starts: its file stays, the page's first place doesn't come over it", [h1, there, still, await shown()]);
    // (at an address that names a file of the chat)
    await K.press(K.row(sums)); await P.until(`!!document.querySelector("#log .turn")`, 20_000); await open("/fourier.ipynb"); await P.until(`/fourier/.test(document.querySelector("#artifacts .tab.on")?.innerText)`, 15_000); await sleep(500);
    const at = await P.ev(`"/agents/?speed=20&chat=" + encodeURIComponent(${js(sums)}) + "&file=" + encodeURIComponent(document.querySelector("#artifacts .tab.on [data-tab], #artifacts .tab.on").closest("[data-tab]").dataset.tab)`);
    const go = async () => { await P.navigate(new URL(at, await P.ev("location.origin")).href); await P.until(`document.querySelectorAll("#threads .conn.on").length > 0`, 20_000); }; // (one of the computers is off by now)
    await go(); await started(); ok(await P.ev(`/fourier/.test(document.querySelector("#artifacts .tab.on")?.innerText)`), "(an address that names a chat's file opens it)", [at, await shown()]);
    await go(); const h2 = await held(); await to(); const there2 = await here(25), still2 = await held(); await started();
    ok(h2 && there2 && still2 && await stays(), "…nor the file that the address names", [h2, there2, still2, await shown()]);
    // (the bookmarks themselves, or the board, asked for so: the file that the start's end shows comes under them; the chat's, which the
    //  address names, another being the last one open there, and Home's)
    const over = async (name, row, cls, at, load, where) => {
      await load(); const h = await held(); await K.press(row); const there = await seen(`document.body.classList.contains("${cls}")`, 15_000), still = await held();
      await P.ev(`(letGo(), true)`); const under = await seen(`/fourier/.test(document.querySelector("#artifacts .tab.on")?.textContent)`, 15_000); await sleep(500);
      ok(h && there && still && under && await P.ev(`document.body.classList.contains("${cls}") && /^\\?${at}/.test(location.search)`), `${name} pressed while the page still starts: it stays, ${where}`, [h, there, still, under, await shown()]);
    };
    const BOARD = ["Board", "#side-board", "board-on", "board"], MARKS = ["Bookmarks", ROW, "marks-on", "bookmarks"];
    for (const x of [BOARD, MARKS]) await over(...x, async () => {
      await open("/old.ipynb"); await P.until(`/^\\?chat=/.test(location.search) && /old/.test(document.querySelector("#artifacts .tab.on")?.innerText)`, 15_000); await sleep(500); await go();
    }, "at an address that names a chat's file");
    await K.press("#brand"); await open("/fourier.ipynb"); await P.until(`/^\\?home&file=.*fourier/.test(decodeURIComponent(location.search)) && /fourier/.test(document.querySelector("#artifacts .tab.on")?.innerText)`, 15_000);
    await over(...BOARD, K.open, "with a file open on Home"); await over(...MARKS, K.open, "with a file open on Home");
    await K.press(K.row(sums)); await P.until(`!!document.querySelector("#log .turn") && !document.body.classList.contains("marks-on")`, 20_000);
    await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  }
  await K.press("#close"); await seen(`!document.querySelector("#artifacts .tab.on")`);
  writeFileSync(join(home, "old.ipynb"), old(src.slice(20))); await to();
  ok(await here(5), "…moved up since: there", await P.ev(`document.querySelector("#toast")?.innerText`));
  await P.ev(`(${CELLS}[5].querySelector(".mark-cell").click(), true)`);
  ok(await until(() => !marks().some((m) => /old\.ipynb/.test(m.to)), 15_000), "…and its icon takes that bookmark off", marks().map((m) => m.to));
  // (the person changes the words of bookmarked cells: still those cells, before it's saved; and after, when the file has
  //  their ids, in the same page and in one opened anew. Also where another cell has the words that one had)
  await K.press("#close"); await seen(`!document.querySelector("#artifacts .tab.on")`);
  writeFileSync(join(home, "older.ipynb"), old(["df.head()", "df.head()", "df.describe()", "y = 1", "total_sum = 1"]));
  await K.press(K.row(sums)); await open("/older.ipynb"); await P.until(`${CELLS}.length === 5 && !!${CELLS}[1].querySelector(".mark-cell")`, 20_000);
  const changed = [[1, "df.head()", "df.tail()"], [3, "y = 1", "y = 2"], [4, "total_sum = 1", "grand_total = 7"]];
  for (const [i] of changed) await P.ev(`(${CELLS}[${i}].querySelector(".mark-cell").click(), true)`);
  await until(() => marks().filter((m) => /older/.test(m.to)).length === 3, 15_000);
  await P.ev(`(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get(${js(PLACE)}), w = l.writeIfUnchanged, gate = new Promise((r) => { window.__save = r; }); l.writeIfUnchanged = async (...a) => { await gate; return w.apply(l, a); }; return true; })()`);
  for (const [i, , text] of changed) { await P.ev(`(() => { const t = ${CELLS}[${i}].cell.ta; t.focus(); t.select(); return true; })()`); await P.send("Input.insertText", { text }); await P.until(`${CELLS}[${i}].cell.ta.value === ${js(text)}`, 5000); }
  const kept = () => JSON.parse(readFileSync(join(home, "older.ipynb"), "utf8")), each = async () => {
    const l = [];
    for (const [i, was] of changed) {
      const o = `[...document.querySelectorAll("#marks-page .k-e")].find((e) => /older/.test(e.innerText) && e.innerText.includes(${js(was)}))`;
      await P.ev(`(document.querySelector("#toast").textContent = "", true)`); await K.press(ROW); await P.until(`!!${o}`, 15_000); await P.ev(`(${o}.querySelector(".k-go").click(), true)`);
      l.push((await seen(`${CELLS}.some((e) => e.classList.contains("msg-here")) || !!document.querySelector("#toast").textContent`, 15_000)) && (await P.ev(`${CELLS}.findIndex((e) => e.classList.contains("msg-here"))`)) === i);
      await seen(`!${CELLS}.some((e) => e.classList.contains("msg-here"))`, 5000);
    }
    return l;
  }, icons = () => P.ev(`${CELLS}.flatMap((e, i) => (e.querySelector(".mark-cell")?.getAttribute("aria-pressed") === "true" ? [i] : [])).join()`);
  const before = await each(), was1 = kept();
  ok(before.every(Boolean) && was1.nbformat_minor === 4, "cells without ids whose words the person has just changed, not saved yet: their bookmarks open at them", [before, was1.nbformat_minor]);
  await P.ev(`(window.__save(), true)`); const saved = await until(() => kept().nbformat_minor >= 5 && /df\.tail.*y = 2.*grand_total = 7/.test(JSON.stringify(kept())), 20_000);
  const same = await each(), i1 = await icons();
  ok(saved && same.every(Boolean) && i1 === "1,3,4", "…saved, which gives the cells ids: there, and only their icons say so", [saved, same, i1]);
  await K.press("#close"); await K.open(); const after = await each(), i2 = await icons();
  ok(after.every(Boolean) && i2 === "1,3,4", "…and in a page opened anew", [after, i2, await P.ev(`[document.querySelector("#toast").textContent, ${CELLS}.map((e) => e.cell?.id + (e.classList.contains("msg-here") ? "*" : ""))]`), marks().filter((m) => /older/.test(m.to))]);

  // (a file slow to answer: `then` is done as its first answer comes. Read again `cut` ms or more after the first time, it fails)
  const slowly = (re, then = "", cut = Infinity) => P.ev(`(() => {
    const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get(${js(PLACE)}), read = l.read; let from = 0, told = false;
    window.__answered = false; window.__fast = () => { l.read = read; };
    l.read = async (...a) => {
      if (!${re}.test(a[0])) return read.apply(l, a);
      from ||= Date.now(); if (Date.now() - from > ${cut === Infinity ? "Infinity" : cut}) throw new Error("away");
      await new Promise((r) => setTimeout(r, 2600)); const got = await read.apply(l, a);
      if (!told) { told = true; window.__answered = true; ${then} } return got;
    };
    document.querySelector("#toast").textContent = ""; return true;
  })()`);
  const toast = () => P.ev(`document.querySelector("#toast").textContent`), entry = (re, words) => `[...document.querySelectorAll("#marks-page .k-e")].find((e) => ${re}.test(e.innerText) && e.innerText.includes(${js(words)}))`;
  const press = async (re, words, before = "") => { await K.press(ROW); await P.until(`!!${entry(re, words)}`, 15_000); return async () => { await P.ev(`(() => { ${before} ${entry(re, words)}.querySelector(".k-go").click(); return true; })()`); }; };
  const HERE = `${CELLS}[4]?.classList.contains("msg-here")`;
  // (the cell is drawn only after the answer: the time until it's said to be gone begins with that)
  { const go = await press("/older/", "total_sum", `window.__e.classList.remove("cell");`); await P.ev(`(window.__e = ${CELLS}[4], true)`); await slowly("/older/", `setTimeout(() => window.__e.classList.add("cell"), 800);`); await go();
    await seen(`(window.__answered && ${HERE}) || !!document.querySelector("#toast").textContent`, 15_000);
    ok(await P.ev(HERE) && (await toast()) === "", "a file slow to answer, its cell drawn just after: it's found, not said to be gone", await toast()); await P.ev(`(window.__fast(), true)`); await seen(`!${CELLS}.some((e) => e.classList.contains("msg-here"))`, 5000); }
  // (the cell is shown at once by its words, which are others a moment later, as the notebook shown from before is read again)
  { const go = await press("/older/", "total_sum", `const t = window.__e.cell.ta; t.value = "total_sum = 1"; setTimeout(() => { t.value = "grand_total = 7"; }, 300);`); await P.ev(`(window.__e = ${CELLS}[4], true)`); await slowly("/older/"); await go();
    const early = await seen(`!window.__answered && ${HERE}`, 2000); await seen(`!!document.querySelector("#toast").textContent || window.__answered`, 15_000); await sleep(300);
    ok(early && await P.ev(HERE) && (await toast()) === "", "shown at once, its words others before its slow file has answered: still that cell, not said to be gone", [early, await toast()]); await P.ev(`(window.__fast(), true)`); await seen(`!${CELLS}.some((e) => e.classList.contains("msg-here"))`, 5000); }
  // (only an empty cell is left: its file is read once for all that is asked of it, and its computer is away just after)
  await K.press("#close"); await seen(`!document.querySelector("#artifacts .tab.on")`); writeFileSync(join(home, "hollow.ipynb"), old(["full = 1", ""]));
  await K.press(K.row(sums)); await open("/hollow.ipynb"); await P.until(`${CELLS}.length === 2 && !!${CELLS}[0].querySelector(".mark-cell")`, 20_000);
  await P.ev(`(${CELLS}[0].querySelector(".mark-cell").click(), true)`); await until(() => marks().some((m) => /hollow/.test(m.to)), 15_000);
  await K.press("#close"); await seen(`!document.querySelector("#artifacts .tab.on")`); writeFileSync(join(home, "hollow.ipynb"), old([""]));
  await K.press(K.row(sums)); await open("/hollow.ipynb"); await P.until(`${CELLS}.length === 1 && ${CELLS}[0].cell?.ta.value === ""`, 20_000);
  { const go = await press("/hollow/", "full = 1"); await slowly("/hollow/", "", 2550); await go();
    ok(await seen(`/^That cell isn't in the notebook any more/.test(document.querySelector("#toast").textContent)`, 12_000), "only an empty cell left, its slow file answering just before its computer goes: said that the cell is gone", await toast()); await P.ev(`(window.__fast(), true)`); }
  await K.press("#close"); await seen(`!document.querySelector("#artifacts .tab.on")`);

  // ---- on a phone a file lies over the whole chat: the bookmark of a message in that chat shows the message all the same
  writeFileSync(join(home, "over.txt"), "Lies over the chat.\n".repeat(40));
  await K.size(390, 844, true); await K.open(); await P.ev(`(document.querySelector(${js(K.row(sums))}).click(), true)`); await P.until(`!!document.querySelector("#log .turn .mark-msg")`, 20_000);
  await P.ev(`(document.querySelector("#log .turn .mark-msg").click(), document.querySelector(".top .mark-chat").click(), true)`);
  await until(() => ["message", "chat"].every((k) => marks().some((m) => m.kind === k)), 15_000);
  const over = `!!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("#artifacts")`, its = `[...document.querySelectorAll("#marks-page .k-e")].filter((e) => e.innerText.includes("Partial sums"))`;
  let its1 = 0; // (which of the two is the message's)
  for (const [w, h] of [[390, 844], [360, 740]]) {
    await K.size(w, h, true); await sleep(200); const got = [];
    for (const i of [0, 1]) {
      await open("/over.txt"); await P.until(over, 10_000);
      await P.ev(`(document.querySelector(${js(ROW)}).click(), true)`); await P.until(`${its}.length === 2`, 15_000); await P.ev(`(${its}[${i}].querySelector(".k-go").click(), true)`);
      const chat = await seen(`!document.body.classList.contains("marks-on") && !!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("main") && !(${over})`, 5000);
      got.push({ chat, marked: await seen(`!!document.querySelector("#log .msg-here")?.checkVisibility()`, 1000) });
      await seen(`!document.querySelector("#log .msg-here")`, 5000);
    }
    its1 = got.findIndex((x) => x.marked);
    ok(got.every((x) => x.chat) && got.filter((x) => x.marked).length === 1, `${w} px, a file over the chat: the bookmarks of its message and of the chat itself show the chat, the message marked`, got);
    await K.shot(`phone-over-${w}`);
  }
  // (typed in the file and the bookmark pressed at once: written as the file is put away, not a moment later as it saves
  //  itself, and there as it's opened again)
  const words = "Typed just before. ", ED = `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) textarea")].find((t) => /Lies over/.test(t.value))`;
  await open("/over.txt"); await P.until(over, 10_000);
  if (!(await seen(`!!${ED}`, 1500))) await P.ev(`([...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .mode-toggle")].find((b) => !b.hidden && /Edit/.test(b.textContent)).click(), true)`);
  await P.until(`!!${ED}`, 10_000);
  const put = await P.ev(`(async () => {
    const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get(${js(PLACE)}), w = l.writeIfUnchanged, t = ${ED}, t0 = performance.now(); let written = 0, away = 0;
    l.writeIfUnchanged = function (...a) { written ||= performance.now() - t0; return w.apply(l, a); };
    t.focus(); t.setSelectionRange(0, 0); document.execCommand("insertText", false, ${js(words)}); ${its}[${its1}].querySelector(".k-go").click();
    while (performance.now() - t0 < 5000 && !(written && away)) { if (!document.body.classList.contains("has-artifact")) away ||= performance.now() - t0; await new Promise((r) => setTimeout(r, 5)); }
    l.writeIfUnchanged = w; return { written, away }; })()`);
  const onDisk = await until(() => readFileSync(join(home, "over.txt"), "utf8").startsWith(words), 10_000);
  await open("/over.txt"); await P.until(over, 10_000);
  ok(put.away > 0 && put.written > 0 && put.written - put.away < 400 && onDisk && await seen(`${ED}?.value.startsWith(${js(words)})`, 5000), "typed in the file and gone to the message at once: written as the file is put away, and there as it's opened again", [put, onDisk]);
  // ---- the page loaded again at another chat: a result of Search chats shows its message, also once its chat's files are
  //  here, which are read only then; in a wide window they open beside it
  const other = H1.chats.create("claude", "Elsewhere").id, files = `(document.querySelector("#arts-top")?.innerText ?? "")`;
  for (const [w, h] of [[390, 844], [1400, 900]]) {
    await K.size(w, h, w < 900); await sleep(200);
    await P.until(`!!document.querySelector(${js(K.row(other))})`, 15_000); await P.ev(`(document.querySelector(${js(K.row(other))}).click(), true)`); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(other)}`, 10_000); await sleep(500);
    await P.navigate(await P.ev(`location.href`)); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(other)}`, 15_000);
    await P.ev(`(document.querySelector('.sb-cs input[type=search]') ?? document.querySelector(".sb-cs-btn").click(), true)`); await P.until(`!!document.querySelector('.sb-cs input[type=search]')`, 5000);
    await P.ev(`(() => { const i = document.querySelector('.sb-cs input[type=search]'); i.value = "hello"; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true; })()`);
    const hit = `document.querySelector('.sb-cs-group[data-chat="${sums}"] .sb-cs-hit')`; await P.until(`!!${hit}`, 15_000); await P.ev(`(${hit}.click(), true)`);
    await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(sums)} && !!document.querySelector("#log .user")`, 10_000);
    const came = await seen(w < 900 ? `/\\d/.test(${files})` : `document.body.classList.contains("has-artifact")`, 10_000); await sleep(1500);
    ok(came && (await P.ev(over)) === false && (await P.ev(`document.body.classList.contains("has-artifact")`)) === w > 900 && await P.ev(`(() => { const e = [...document.querySelectorAll("#log .user")].find((x) => /hello/.test(x.innerText)), r = e?.getBoundingClientRect(); return !!r && !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("#log"); })()`), `${w} px, a search result in a chat that wasn't read yet: its message is in sight once the chat's files are here${w > 900 ? ", which are beside it" : ""}`, [came, await P.ev(files), await P.ev(`document.body.className`)]);
  }
  // ---- a file in full screen, and Search chats by its keys: the list is in sight, the file beside the chat
  await P.until(`!!document.querySelector("#full")`, 5000); await P.ev(`(document.querySelector("#full").click(), true)`);
  const full = await seen(`!document.querySelector("main")?.checkVisibility() || document.querySelector("#artifacts").getBoundingClientRect().left < 20`, 5000);
  for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "F", code: "KeyF", windowsVirtualKeyCode: 70, modifiers: 10 });
  const box = `document.querySelector('.sb-cs input[type=search]')`;
  ok(full && await seen(`(() => { const r = ${box}?.getBoundingClientRect(); return !!r?.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === ${box}; })()`, 5000) && await P.ev(`document.body.classList.contains("has-artifact")`), "a file in full screen, Ctrl+Shift+F: the search is in sight, and the file is beside the chat", [full, await P.ev(`document.body.className`)]);
});
