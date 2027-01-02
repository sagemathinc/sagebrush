// ci: web-hosts.1 order=68 runner=bun chrome
// A file dragged onto an agent in the chat list (page/drop-file.ts), by its tab or its row in Files, with the browser's own
// drag, in headless Chrome with two hosts: that chat opens with the file beside it, one tab of it, what was typed in it
// kept and a notebook's session going on. The row lights up and the pointer says what letting go does, over a folder too;
// a closed project opens, the list scrolls near its edges and stays as it is under the pointer. Let go elsewhere, or
// Escape: nothing. Tabs are still put in order, and files still moved. The same from a file's menu. The keyboard's frame
// goes round a whole tab.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-drop-file.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { rig, sleep, until } from "./projects-kit.mjs";

await rig("agents-drop-file", async (K) => {
  const { ok, P, H1, H2, seen } = K, js = JSON.stringify, home = dirname(process.env.STUB_LOG);
  mkdirSync(join(home, "notes"));
  for (const n of ["a.txt", "b.txt", "c.txt", "d.txt", "e.txt"]) writeFileSync(join(home, n), `${n}, as it was\n`);
  const one = K.chat(H1, "claude-1"), two = K.chat(H1, "claude-2"), far = K.chat(H2, "claude-far"), docs = K.chat(H1, "docs");
  await K.pair(H1); await K.pair(H2);
  const S = await K.project("Sagebrush");
  H1.messages.setAgent(docs, { handle: "docs", tags: [S] });
  ok(await K.has("Sagebrush", ["docs"]), "(one agent in a project, three on their hosts)", await K.list());

  const L = `machine:${K.idOf(H1)}`, file = (path, place = L) => `#side-files-body .ft-row[data-place="${place}"][data-path$="${path}"]`, tab = (name) => `#artifacts .tab-wrap:has(button[aria-label="Close ${name}"])`;
  const TABS = `[...document.querySelectorAll("#artifacts .tab-wrap")].map((e) => e.querySelector(".tab").childNodes[1].textContent.trim() + (e.matches(".on") ? "*" : "") + (e.matches(".preview") ? "?" : "")).join()`;
  const WHERE = `(document.body.classList.contains("file-main") ? "home" : document.querySelector("#threads .thread.on")?.dataset.thread ?? "?")`;
  const at = () => P.ev(`${WHERE} + " " + ${TABS}`), is = (where, tabs) => seen(`${WHERE} + " " + ${TABS} === ${js(`${where} ${tabs}`)}`, 8000);
  const SAYS = `document.querySelector(".drag-says")?.textContent ?? ""`, says = () => P.ev(SAYS), LIT = `[...document.querySelectorAll("#threads .file-over")].map((e) => e.querySelector(".tname")?.textContent ?? "?").join()`, lit = () => P.ev(LIT), quiet = () => P.ev(`!(${SAYS}) && !(${LIT})`);
  const click = async (sel, twice) => { const p = await K.at(sel); for (const clickCount of twice ? [1, 2] : [1]) { await K.mouse("mousePressed", p, { clickCount }); await K.mouse("mouseReleased", p, { clickCount }); } };
  const goHome = async () => { if ((await P.ev(WHERE)) !== "home") await K.press("#brand"); await P.until(`${WHERE} === "home"`); };
  const inHome = async (name) => { await goHome(); await click(file(`/${name}`), true); await P.until(`!!document.querySelector(${js(`${tab(name)}.on:not(.preview)`)})`); };
  const TEXT = `(document.querySelector("#artifacts .pane-host:not([hidden]) textarea")?.value ?? document.querySelector("#artifacts .pane-host:not([hidden]) pre.code, #artifacts .pane-host:not([hidden]) .code-view")?.textContent ?? "")`;
  await P.until(`!!document.querySelector(${js(file("/a.txt"))})`, 20_000);

  // ---- a tab of Home's
  await inHome("a.txt"); await inHome("b.txt");
  ok(await is("home", "a.txt,b.txt*"), "(two files in Home)", await at());
  let d = await K.dragged(tab("a.txt"));
  await d.over(K.row(one));
  ok((await lit()) === "claude-1" && (await says()) === "Open beside claude-1", "DF-over: over an agent its row lights up, and the pointer says what letting go does", [await lit(), await says()]);
  await d.shot("dropfile-tab-light");
  await d.over(K.row(two));
  ok((await lit()) === "claude-2" && (await says()) === "Open beside claude-2", "DF-next: …only the one under the pointer", [await lit(), await says()]);
  await d.over(K.row(one)); await d.drop();
  ok(await is(one, "a.txt*") && await quiet(), "DF-tab: let go: that chat, with the file beside it in a tab that stays", [await at(), await says(), await lit()]);
  await K.shot("dropfile-opened-light");
  await goHome();
  ok(await is("home", "a.txt,b.txt*"), "DF-home: Home's tabs are as they were", await at());

  // ---- one tab, and what was typed
  await click(tab("a.txt") + " .tab"); await P.until(`${TEXT}.startsWith("a.txt, as it was")`);
  await P.until(`(() => { const h = "#artifacts .pane-host:not([hidden])"; if (document.querySelector(h + " textarea")) return true; [...document.querySelectorAll(h + " button")].find((b) => /Edit/.test(b.textContent) && b.offsetParent)?.click(); return false; })()`);
  await P.until(`!!document.querySelector("#artifacts .pane-host:not([hidden]) textarea")`);
  await P.ev(`(() => { const t = document.querySelector("#artifacts .pane-host:not([hidden]) textarea"); t.focus(); t.setSelectionRange(0, 0); return true; })()`);
  await P.send("Input.insertText", { text: "typed just now " });
  d = await K.dragged(tab("a.txt")); await d.over(K.row(one)); await d.drop();
  ok(await is(one, "a.txt*"), "DF-once: open there already: its one tab, shown", await at());
  ok(await seen(`${TEXT}.startsWith("typed just now a.txt, as it was")`) && await until(() => readFileSync(join(home, "a.txt"), "utf8").startsWith("typed just now a.txt")), "DF-typed: what was typed a moment before is there, and in the file", [await P.ev(TEXT), readFileSync(join(home, "a.txt"), "utf8")]);

  // ---- a tab beside an agent, onto another
  d = await K.dragged(tab("a.txt")); await d.over(K.row(two)); await d.drop();
  ok(await is(two, "a.txt*"), "DF-beside: a tab beside one agent dropped on another: open beside that one too", await at());

  // ---- not a place for it
  const before = await at(), toast = () => P.ev(`(() => { const t = document.querySelector("#toast"); return !!t && !t.hidden; })()`);
  await P.ev(`(document.querySelector("#toast").hidden = true, true)`);
  for (const [what, sel] of [["a host's name", K.sec(`host:${K.idOf(H1)}`)], ["a project's name", K.sec(S)], ["the box", ".composer"]]) {
    d = await K.dragged(tab("a.txt")); await d.over(K.row(one)); await d.over(sel);
    const still = await quiet(); await d.drop(); await sleep(250);
    ok(still && (await at()) === before && !(await toast()), `DF-not: over ${what}: nothing lit, nothing said, and nothing happens`, [await says(), await lit(), await at(), await toast()]);
  }
  d = await K.dragged(tab("a.txt")); await d.over(K.row(one)); await d.cancel(); await sleep(250);
  ok((await at()) === before && await quiet(), "DF-escape: Escape: nothing, and nothing stays", [await at(), await says(), await lit()]);

  // ---- tabs in order
  await inHome("a.txt");
  d = await K.dragged(tab("a.txt"));
  const right = await P.ev(`(() => { const r = document.querySelector(${js(tab("b.txt"))}).getBoundingClientRect(); return { x: Math.round(r.right - 4), y: Math.round(r.top + r.height / 2) }; })()`);
  await d.over(right); await d.drop();
  ok(await is("home", "b.txt,a.txt*"), "DF-order: a tab is still put in another place among the tabs", await at());

  // ---- from Files: an agent, or a folder
  d = await K.dragged(file("/c.txt")); await d.over(file("/notes"));
  const moves = await says();
  await d.shot("dropfile-folder-light");
  await d.over(K.row(one));
  ok(moves === "Move to notes" && (await says()) === "Open beside claude-1" && (await lit()) === "claude-1" && !(await P.ev(`!!document.querySelector("#side-files-body .dropto")`)), "DF-both: one drag: over a folder it says it moves there, over an agent that it opens", [moves, await says()]);
  await K.dark(true); await d.shot("dropfile-files-dark"); await K.dark(false);
  await d.drop();
  ok(await is(one, "a.txt,c.txt*") && existsSync(join(home, "c.txt")), "DF-files: let go on the agent: open there, and the file is where it was", await at());
  d = await K.dragged(file("/d.txt")); await d.over(file("/notes")); await d.drop();
  ok(await until(() => existsSync(join(home, "notes", "d.txt")) && !existsSync(join(home, "d.txt"))) && (await at()) === `${one} a.txt,c.txt*`, "DF-moved: …and on the folder: moved, nothing opened", await at());
  // (a folder isn't a file)
  d = await K.dragged(file("/notes")); await d.over(K.row(two));
  ok(await quiet(), "DF-dir: a folder over an agent: nothing", [await says(), await lit()]);
  await d.drop();
  // (several)
  await click(file("/b.txt")); await is(one, "a.txt,c.txt,b.txt*?");
  const e = await K.at(file("/e.txt")); for (const type of ["mousePressed", "mouseReleased"]) await K.mouse(type, e, { modifiers: 2 });
  d = await K.dragged(file("/b.txt")); await d.over(K.row(two));
  const several = await says(); await d.drop();
  ok(several === "Open 2 files beside claude-2" && await seen(`${WHERE} === ${js(two)} && /b\\.txt/.test(${TABS}) && /e\\.txt/.test(${TABS})`), "DF-several: two files chosen: both", [several, await at()]);

  // ---- a notebook of this browser's, its session going on
  await goHome(); await K.press("#brand");
  await P.ev(`(document.querySelector('#home [data-home="notebook"]').click(), true)`);
  const NB = `[...document.querySelectorAll("#artifacts .nb-root")].find((x) => x.offsetParent !== null)`, CELL = `${NB}?.querySelector(".cell")`;
  await P.until(`!!${CELL}?.querySelector("textarea")`, 30_000);
  const nbTab = await P.ev(`document.querySelector("#artifacts .tab-wrap.on .tab").childNodes[1].textContent.trim()`);
  await P.ev(`(() => { const t = ${CELL}.querySelector("textarea"); t.focus(); t.value = "import sys\\nsys.n = getattr(sys, 'n', 40) + 1\\nsys.n"; t.dispatchEvent(new Event("input", { bubbles: true })); ${CELL}.querySelector(".runb").click(); return true; })()`);
  ok(await seen(`/41/.test(${CELL}?.querySelector(".out")?.innerText ?? "")`, 60_000), "(a notebook ran a cell in Home)", await P.ev(`${CELL}?.innerText`));
  await sleep(500);
  await P.ev(`(window.__nb = ${NB}, true)`);
  d = await K.dragged(tab(nbTab)); await d.over(K.row(far)); await d.drop();
  ok(await seen(`${WHERE} === ${js(far)} && window.__nb.isConnected && window.__nb.offsetParent !== null`), "DF-session: a notebook that has run: the very same one is beside the agent, its session going on", [await at(), await P.ev(`[window.__nb.isConnected, window.__nb.offsetParent !== null]`)]);

  await K.shot("dropfile-notebook-light");
  const now = await P.ev(`[${CELL}?.querySelector("textarea")?.value, ${CELL}?.querySelector(".out")?.innerText]`);
  await P.ev(`(${CELL}.querySelector(".runb").click(), true)`);
  ok(/^import sys/.test(now[0]) && /41/.test(now[1]) && await seen(`/42/.test(${CELL}?.querySelector(".out")?.innerText ?? "")`), "DF-variables: …its cells as they were, and its variables still there", [now, await P.ev(`${CELL}?.innerText`)]);

  // ---- a closed project opens
  await K.press(`${K.sec(S)} .tcaret`); await P.until(`!document.querySelector(${js(K.row(docs))})`);
  d = await K.dragged(tab(nbTab)); await d.over(K.sec(S)); await sleep(200);
  const early = await P.ev(`!!document.querySelector(${js(K.row(docs))})`);
  ok(!early && await seen(`!!document.querySelector(${js(K.row(docs))})`, 2000), "DF-closed: held over a closed project's name, it opens after a moment", early);
  // (something else changes meanwhile)
  await d.over(K.row(docs));
  await P.ev(`(window.__row = document.querySelector(${js(K.row(docs))}), true)`);
  H1.chats.set(two, { title: "claude-2 again" }); await sleep(900);
  ok(await P.ev(`window.__row.isConnected`) && (await lit()) === "docs", "DF-still: the list isn't drawn anew under the pointer", await lit());
  await d.drop();
  ok(await seen(`${WHERE} === ${js(docs)} && window.__nb.isConnected && window.__nb.offsetParent !== null`) && await seen(`/42/.test(${CELL}?.querySelector(".out")?.innerText ?? "")`) && await seen(`/claude-2 again/.test(document.querySelector("#threads").textContent)`), "DF-inside: …and an agent in it takes the file; what changed meanwhile is drawn then", await at());

  // ---- a long list
  for (let i = 0; i < 40; i++) K.chat(H1, `Chat ${i}`);
  for (const c of H1.chats.list?.() ?? []) if (/^Chat /.test(c.title)) H1.chats.set(c.id, { title: c.title });
  await P.until(`document.querySelectorAll("#threads .trow").length > 30`, 20_000);
  const Y = `document.querySelector("#threads").scrollTop`, box = await P.ev(`(() => { const r = document.querySelector("#threads").getBoundingClientRect(); return { x: Math.round(r.left + 80), top: Math.round(r.top), bottom: Math.round(r.bottom) }; })()`);
  await P.ev(`(document.querySelector("#threads").scrollTop = 0, true)`);
  d = await K.dragged(file("/c.txt")); await d.over({ x: box.x, y: box.bottom - 6 });
  ok(await seen(`${Y} > 200`, 4000), "DF-scroll: held near the list's end, it scrolls", await P.ev(Y));
  await d.over({ x: box.x, y: Math.round((box.top + box.bottom) / 2) });
  const stood = await P.ev(Y); await sleep(500);
  ok((await P.ev(Y)) === stood, "DF-stops: …and stays, away from it", [stood, await P.ev(Y)]);
  await d.over({ x: box.x, y: box.top + 6 });
  ok(await seen(`${Y} === 0`, 6000), "DF-back: …and back up", await P.ev(Y));
  await d.over(file("/notes")); const y0 = await P.ev(Y); await sleep(400);
  ok((await P.ev(Y)) === y0 && !(await lit()), "DF-left: over Files again the chat list rests", [y0, await P.ev(Y), await lit()]);
  await d.cancel(); await sleep(200);

  // ---- from the menu
  const D = `document.querySelector("dialog.project-dlg[open]")`, menuOf = async (sel) => { await P.ev(`(() => { const e = document.querySelector(${js(sel)}); e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + 8 })); return true; })()`); };
  await menuOf(file("/e.txt"));
  const has = await P.ev(`[...document.querySelectorAll(".ft-menu button")].map((b) => b.textContent)`);
  ok(has.includes("Open beside an agent…"), "DF-menu: a file's menu has it", has);
  await P.ev(`([...document.querySelectorAll(".ft-menu button")].find((b) => b.textContent === "Open beside an agent…")?.click(), document.querySelector(".ft-menu")?.remove(), true)`);
  ok(await seen(`!!${D} && document.activeElement === ${D}.querySelector("input")`, 3000), "DF-pick: a list of the agents, the keyboard in its box");
  if (await P.ev(`!!${D}`)) {
    const n = await P.ev(`${D}.querySelectorAll("[role=option]").length`), high = await P.ev(`${D}.getBoundingClientRect().height`);
    await K.shot("dropfile-menu-light"); await K.dark(true); await K.shot("dropfile-menu-dark"); await K.dark(false);
    await K.size(390, 800, true); await K.shot("dropfile-menu-phone");
    ok(await P.ev(`(() => { const r = ${D}.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()`), "DF-phone: it fits a phone"); await P.send("Emulation.clearDeviceMetricsOverride"); await sleep(200);
    await P.send("Input.insertText", { text: "claude nobody" });
    ok(n >= 40 && await seen(`${D}.querySelectorAll("[role=option]").length === 0`, 2000) && (await P.ev(`${D}.getBoundingClientRect().height`)) === high, "DF-none: words no agent has: none, and the window stays as large", [n, high]);
    await P.ev(`(() => { const i = ${D}.querySelector("input"); i.value = "far"; i.dispatchEvent(new Event("input")); return true; })()`);
    ok((await P.ev(`[...${D}.querySelectorAll("[role=option]")].map((b) => b.textContent).join("|")`)) === "claude-farbig-server", "DF-filter: typed, those of that name, each with where it is", await P.ev(`[...${D}.querySelectorAll("[role=option]")].map((b) => b.textContent)`));
    await P.ev(`(${D}.querySelector("input").focus(), true)`);
    for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  }
  ok(await seen(`${WHERE} === ${js(far)} && /e\\.txt\\*/.test(${TABS})`), "DF-chosen: Enter: that agent, with the file beside it", await at());

  // ---- one that asked something, under Waiting for you
  await H1.tools.call(two, "ask_person", { question: "Which port may it use?" });
  await P.until(`!!document.querySelector('#threads .asks-row[data-asks="${two}"]')`);
  await inHome("c.txt");
  d = await K.dragged(tab("c.txt")); await d.over(`#threads .asks-row[data-asks="${two}"]`);
  const asks = await says(); await d.drop();
  ok(asks === "Open beside claude-2 again" && await seen(`${WHERE} === ${js(two)} && /c\\.txt\\*/.test(${TABS})`), "DF-asks: its line under Waiting for you takes it too", [asks, await at()]);

  // ---- while the Board is shown, onto the chat behind it
  await K.press("#side-board"); await P.until(`document.body.classList.contains("board-on")`);
  d = await K.dragged(file("/e.txt")); await d.over(K.row(two)); await d.drop();
  ok(await seen(`!document.body.classList.contains("board-on") && ${WHERE} === ${js(two)} && /e\\.txt\\*/.test(${TABS})`), "DF-board: the Board shown over that chat: the chat is there again, the file beside it", await at());

  // ---- the keyboard on a tab
  await inHome("a.txt");
  const RING = `(() => { const w = document.querySelector(${js(tab("a.txt"))}), t = w.querySelector(".tab"), x = w.querySelector(".tab-x"), r = w.getBoundingClientRect(), s = getComputedStyle(w); return { wrap: s.outlineStyle, tab: getComputedStyle(t).outlineStyle, in: -parseFloat(s.outlineOffset) >= parseFloat(s.outlineWidth), around: r.right >= x.getBoundingClientRect().right, box: [r.x, r.y, r.width, r.height].join() }; })()`;
  await P.ev(`(document.activeElement?.blur(), true)`); const plain = await P.ev(RING);
  await P.ev(`(document.querySelector(${js(tab("b.txt"))}).querySelector(".tab-x").focus(), true)`);
  const tabKey = async () => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 }); };
  await tabKey();
  for (let i = 0; i < 6 && !(await P.ev(`document.activeElement?.matches(${js(`${tab("a.txt")} .tab`)})`)); i++) await tabKey();
  const ring = await P.ev(RING);
  ok(ring.wrap === "solid" && ring.tab === "none" && ring.in && ring.around && ring.box === plain.box, "DF-frame: the keyboard on a tab: the frame is round the whole of it, its × too, inside its room, and nothing moves", [plain, ring]);
  await K.shot("dropfile-focus-light"); await K.dark(true); await K.shot("dropfile-focus-dark"); await K.dark(false);

  // ---- its computer can't be reached
  await K.stop(H2);
  await P.until(`!!document.querySelector('${K.sec(`host:${K.idOf(H2)}`)} .conn:not(.on)')`, 30_000);
  d = await K.dragged(tab("b.txt")); await d.over(K.row(far)); await d.drop();
  ok(await seen(`${WHERE} === ${js(far)} && /b\\.txt\\*/.test(${TABS})`), "DF-away: an agent whose computer is off: opened as a click opens it, the file beside it", await at());
});
