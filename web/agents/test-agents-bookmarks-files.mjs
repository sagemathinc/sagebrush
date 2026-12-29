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
  await K.press("#close"); await seen(`!document.querySelector("#artifacts .tab.on")`);
  writeFileSync(join(home, "old.ipynb"), old(src.slice(20))); await to();
  ok(await here(5), "…moved up since: there", await P.ev(`document.querySelector("#toast")?.innerText`));
  await P.ev(`(${CELLS}[5].querySelector(".mark-cell").click(), true)`);
  ok(await until(() => !marks().some((m) => /old\.ipynb/.test(m.to)), 15_000), "…and its icon takes that bookmark off", marks().map((m) => m.to));

  // ---- on a phone a file lies over the whole chat: the bookmark of a message in that chat shows the message all the same
  writeFileSync(join(home, "over.txt"), "Lies over the chat.\n".repeat(40));
  await K.size(390, 844, true); await K.open(); await P.ev(`(document.querySelector(${js(K.row(sums))}).click(), true)`); await P.until(`!!document.querySelector("#log .turn .mark-msg")`, 20_000);
  await P.ev(`(document.querySelector("#log .turn .mark-msg").click(), document.querySelector(".top .mark-chat").click(), true)`);
  await until(() => ["message", "chat"].every((k) => marks().some((m) => m.kind === k)), 15_000);
  const over = `!!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("#artifacts")`, its = `[...document.querySelectorAll("#marks-page .k-e")].filter((e) => e.innerText.includes("Partial sums"))`;
  for (const [w, h] of [[390, 844], [360, 740]]) {
    await K.size(w, h, true); await sleep(200); const got = [];
    for (const i of [0, 1]) {
      await open("/over.txt"); await P.until(over, 10_000);
      await P.ev(`(document.querySelector(${js(ROW)}).click(), true)`); await P.until(`${its}.length === 2`, 15_000); await P.ev(`(${its}[${i}].querySelector(".k-go").click(), true)`);
      const chat = await seen(`!document.body.classList.contains("marks-on") && !!document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("main") && !(${over})`, 5000);
      got.push({ chat, marked: await seen(`!!document.querySelector("#log .msg-here")?.checkVisibility()`, 1000) });
      await seen(`!document.querySelector("#log .msg-here")`, 5000);
    }
    ok(got.every((x) => x.chat) && got.filter((x) => x.marked).length === 1, `${w} px, a file over the chat: the bookmarks of its message and of the chat itself show the chat, the message marked`, got);
    await K.shot(`phone-over-${w}`);
  }
  // (typed in the file and the bookmark pressed at once: written there, and in the file as it's opened again)
  const words = "Typed just before.", ED = `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) textarea")].find((t) => /Lies over/.test(t.value))`;
  await open("/over.txt"); await P.until(over, 10_000);
  if (!(await seen(`!!${ED}`, 1500))) await P.ev(`([...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .mode-toggle")].find((b) => !b.hidden && /Edit/.test(b.textContent)).click(), true)`);
  await P.until(`!!${ED}`, 10_000); await P.ev(`(${ED}.focus(), ${ED}.setSelectionRange(0, 0), true)`);
  await P.send("Input.insertText", { text: words });
  await P.ev(`(document.querySelector(${js(ROW)}).click(), true)`); await P.until(`${its}.length === 2`, 15_000); await P.ev(`(${its}[0].querySelector(".k-go").click(), true)`);
  const onDisk = await until(() => readFileSync(join(home, "over.txt"), "utf8").startsWith(words), 10_000);
  await open("/over.txt"); await P.until(over, 10_000);
  ok(onDisk && await seen(`(document.querySelector("#artifacts").innerText + [...document.querySelectorAll("#artifacts textarea")].map((t) => t.value).join()).includes(${js(words)})`, 5000), "typed in the file and gone to the message at once: the words are in the file, and there as it's opened again", [onDisk, readFileSync(join(home, "over.txt"), "utf8").slice(0, 60)]);
});
