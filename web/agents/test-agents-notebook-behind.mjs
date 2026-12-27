// ci: web-artifacts-files.1 order=54 runner=bun chrome
// Notebooks that go on when nobody looks at them, in the Agents page's next UI, in headless Chrome against the assembled
// host: a notebook whose interpreter is started runs on as another chat is shown, and is there again with its variables;
// the same notebook opened beside another chat is that one, not a second; the Activity window lists them, opens them, stops
// a cell and ends an interpreter; a chat deleted ends its notebooks, and of many that only wait the last few stay; one
// renamed or moved goes on; a notebook's notices move nothing in it.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-notebook-behind.mjs      (SHOTS=dir: pictures)
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { CODE, file, H, ok, sleep, suite } from "./notebook-behind-rig.mjs";

await suite(async ({ ev, seen, until, send, press, key, rename, go, kernels, left, shot, nb, cell, out, run, idle, opened, show, TICKS, chats, toChat, newChat, current, asked, act, book, books, bookButton, shut, exceptions, notebook }) => {
  const A = await newChat("chat A");

  // ---- a notebook beside chat A (its file a host's, run in this browser) goes on as another chat is shown
  const tabRuns = `/· running/.test(document.querySelector("#artifacts .tab.on")?.textContent ?? "")`;
  await show();
  await run("first");
  await until(`/made x/.test(${out("first")})`, 60000);
  await run("ticks");
  await until(`/t2;/.test(${out("ticks")})`, 20000);
  const B = await newChat("chat B");
  ok("NB-leave", !(await ev(asked)) && !(await ev(`!!${nb}`)) && (await kernels()) === 1, "another chat shown while a cell runs: nothing asked, the notebook goes on out of sight", [await ev(asked), await kernels()]);
  await sleep(1500);
  await toChat(A);
  ok("NB-back", await seen(`${out("ticks")}.trim() === ${JSON.stringify(TICKS)} && ${idle("ticks")}`, 20000), "its chat shown again: the cell ran on, all its output there", await ev(out("ticks")));
  await run("after");
  ok("NB-vars", await seen(`${out("after")}.trim() === "x is 41"`, 10000) && (await kernels()) === 1, "…with its variables, in the same interpreter", await ev(out("after")));

  // ---- the same notebook opened beside chat B: that one, not a second
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await toChat(B);
  await show();
  ok("NB-one", (await kernels()) === 1 && (await ev(`${out("after")}.trim()`)) === "x is 41" && (await ev(`document.querySelectorAll('#artifacts .nb-root.sbnb').length`)) === 1, "opened beside another chat: the same notebook, its outputs and interpreter", [await kernels(), await ev(out("after"))]);
  ok("NB-one-tab", await seen(tabRuns, 5000), "…its tab there says that it runs", await ev(`document.querySelector("#artifacts .pane-head")?.innerText`));
  await toChat(A);
  await opened();
  ok("NB-one-back", (await kernels()) === 1 && (await ev(`document.querySelectorAll('#artifacts .nb-root.sbnb').length`)) === 1 && await seen(tabRuns, 5000), "…and in the first again");

  // ---- Activity
  const C = await newChat("chat C"); // (one that never had it)
  await act();
  ok("NB-activity", await seen(`${books} === 1 && /run\\.ipynb/.test(${book}.innerText) && /Running in this browser, beside “/.test(${book}.innerText)`, 8000), "Activity lists the notebook that runs behind another chat, with where", await ev(`document.querySelector(".win")?.innerText`));
  await shot("activity");
  await press(bookButton("Stop"));
  ok("NB-activity-stop", await seen(`/Idle in this browser/.test(${book}?.innerText) && !!${bookButton("Shut down")}`, 10000) && (await kernels()) === 1, "Stop there stops the cell, its variables stay", await ev(`${book}?.innerText`));
  await press(bookButton("Open"));
  ok("NB-activity-open", await seen(`new URLSearchParams(location.search).get("chat") === ${JSON.stringify(A)} && /KeyboardInterrupt/.test(${out("long")})`, 10000), "Open shows it, beside its chat", [A, await current(), await ev(out("long"))]);
  await run("after");
  ok("NB-activity-kept", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`, 10000), "…its variables there");
  // (Stop held down as the cell ends by itself, and pressed twice: it's Stop that was pressed, never the Shut down it becomes)
  await run("ticks");
  await until(`${cell("ticks")}.classList.contains("running")`, 10000);
  await act();
  await until(`!!${bookButton("Stop")}`, 5000);
  const at = await ev(`(() => { const r = ${bookButton("Stop")}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const mouse = (type, clickCount = 1) => send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount });
  await mouse("mousePressed");
  await until(idle("ticks"), 20000);
  await sleep(300);
  await mouse("mouseReleased");
  await sleep(800);
  ok("NB-stop-late", (await kernels()) === 1 && /It had stopped already/.test(await ev(`document.querySelector(".win")?.innerText`)), "Stop pressed as the cell ends by itself: its interpreter and variables stay", [await kernels(), await ev(`document.querySelector(".win")?.innerText`)]);
  await shut();
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await act();
  await until(`!!${bookButton("Stop")}`, 5000);
  await press(bookButton("Stop"));
  if (await seen(`!!${bookButton("Shut down")}`, 300)) await press(bookButton("Shut down"));
  await sleep(800);
  ok("NB-stop-twice", (await kernels()) === 1 && await seen(`!!${bookButton("Shut down")}`, 5000), "…and a double click on it stops the cell only", await kernels());
  await shut();
  await toChat(C);
  await act();
  await until(`!!${bookButton("Shut down")}`, 10000);
  await press(bookButton("Shut down"));
  ok("NB-activity-end", await left(0, 5000) && await seen(`${books} === 0`, 5000), "Shut down ends its interpreter, and it's no longer listed", [await kernels(), await ev(`document.querySelector(".win")?.innerText`)]);
  await shut();
  await toChat(A);
  await opened();
  ok("NB-ended", /x is 41/.test(await ev(out("after"))), "…the notebook as it was, its outputs there", await ev(out("after")));

  // ---- a notebook of this browser's own files goes on too, from Home as from a chat
  await until(`!!globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")`, 10000);
  await ev(`(async () => { await globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").createByPerson("/mine.ipynb", new TextEncoder().encode(${JSON.stringify(notebook)})); return true; })()`);
  const mine = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.path?.split("/").pop() === "mine.ipynb")`;
  const showMine = async () => { await until(`!!${mine}`, 15000); await press(mine); await until(`/mine/.test(document.querySelector("#artifacts .tab.on")?.textContent ?? "") && !!${nb} && !!${cell("first")}`, 20000); };
  await showMine();
  await run("first");
  await until(`/made x/.test(${out("first")})`, 60000);
  await run("ticks");
  await until(`/t2;/.test(${out("ticks")})`, 20000);
  await toChat(B);
  await sleep(1000);
  await toChat(A);
  await until(`!!${nb}`, 5000);
  ok("NB-browser", await seen(`${out("ticks")}.trim() === ${JSON.stringify(TICKS)} && ${idle("ticks")}`, 20000), "a notebook of this browser's files goes on behind another chat", await ev(out("ticks")));
  await run("after");
  ok("NB-browser-vars", await seen(`${out("after")}.trim() === "x is 41"`, 10000) && (await kernels()) === 1, "…with its variables", await ev(out("after")));
  // (renamed as a cell runs, then moved into a folder: the same notebook, its interpreter and what's typed)
  const text = (p) => ev(`globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").read(${JSON.stringify(p)}).then((r) => new TextDecoder().decode(r.bytes ?? r), () => "")`);
  const within = async (f, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if (await f()) return true; return false; };
  const mineRow = (name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === "browser" && r.dataset.path?.split("/").pop() === ${JSON.stringify(name)})`;
  const tab = `(document.querySelector("#artifacts .tab.on")?.textContent ?? "")`;
  await ev(`(${nb}.__same = true)`);
  await run("ticks");
  await until(`/t2;/.test(${out("ticks")}) && !/t39;/.test(${out("ticks")})`, 20000);
  await ev(`(() => { const t = ${cell("long")}.querySelector("textarea"); t.focus(); t.value += "  # mine"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await rename(mineRow("mine.ipynb"), "kept.ipynb");
  ok("NB-rename", await seen(`/kept\\.ipynb/.test(${tab}) && ${nb}?.__same === true`) && !(await ev(asked)) && (await kernels()) === 1, "renamed while a cell runs: the same notebook and interpreter, its tab under the new name", [await ev(tab), await kernels()]);
  ok("NB-rename-runs", await seen(`${out("ticks")}.trim() === ${JSON.stringify(TICKS)} && ${idle("ticks")}`, 20000), "…the cell runs on, all its output there", await ev(`[${out("ticks")}, ${cell("ticks")}?.className]`));
  ok("NB-rename-saved", await within(async () => { const t = await text("/kept.ipynb"); return /# mine/.test(t) && /t39;/.test(t); }) && (await text("/mine.ipynb")) === "", "…saved to the file under its new name, with what was typed", [JSON.parse(await text("/kept.ipynb")).cells.filter((c) => /^(ticks|long)$/.test(c.id)), (await text("/mine.ipynb")).length]);
  await ev(`(async () => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"); await l.mkdir("/sub"); return true; })()`);
  await until(`!!${mineRow("sub")}`, 10000);
  await ev(`(${mineRow("kept.ipynb")}.focus(), true)`);
  await key("x", "KeyX", 88, 2);
  await ev(`(${mineRow("sub")}.focus(), true)`);
  await key("v", "KeyV", 86, 2);
  ok("NB-move", await within(async () => /# mine/.test(await text("/sub/kept.ipynb"))) && await seen(`${nb}?.__same === true && /sub/.test(document.querySelector("#artifacts .pane-host:not([hidden]) .place-where")?.textContent ?? "sub")`) && (await kernels()) === 1, "moved into a folder: the same again", [(await text("/sub/kept.ipynb")).length, await kernels(), await ev(`document.querySelector("#artifacts .pane-host:not([hidden])")?.innerText.slice(0, 200)`)]);
  await run("after");
  ok("NB-move-vars", await seen(`${out("after")}.trim() === "x is 41" && ${idle("after")}`) && await ev(`!/moved or removed|Trash/.test(${nb}.parentElement.innerText)`), "…its variables there", await ev(out("after")));
  await act();
  ok("NB-move-activity", await seen(`${books} === 1 && /kept\\.ipynb/.test(${book}.innerText)`), "…listed by its new name", await ev(`document.querySelector(".win")?.innerText`));
  await shut();
  await press(`document.querySelector("#artifacts .tab-wrap.on [data-close]")`);
  ok("NB-tab", await left(0, 10000), "its tab closed: it ends", await kernels());

  // ---- its chat deleted: asked while a cell runs, and it ends
  const del = async (id) => {
    await ev(`(${chats}.find((b) => b.dataset.thread === ${JSON.stringify(id)}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })), true)`);
    await until(`!!document.querySelector(".tmenu")`, 5000);
    await press(`[...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete")`);
  };
  const running = `document.querySelector("#close-running")`, listed = (id) => `${chats}.some((b) => b.dataset.thread === ${JSON.stringify(id)})`;
  await toChat(B);
  await show();
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 60000);
  await toChat(C);
  await del(B);
  ok("NB-delete-asks", await seen(`${running}.open`, 5000), "a chat deleted while its notebook runs a cell: asked first");
  await ev(`(${running}.close(""), true)`);
  await sleep(500);
  ok("NB-delete-no", (await kernels()) === 1 && await ev(listed(B)), "…no: the chat stays, and the cell runs on");
  await del(B);
  await until(`${running}.open`, 5000);
  await ev(`(${running}.close("stop"), true)`);
  ok("NB-deleted", await left(0, 10000) && await seen(`!(${listed(B)})`, 5000), "…yes: the chat goes, and its notebook ends", await kernels());

  // ---- of those that only wait, the last few stay
  for (let i = 1; i <= 5; i++) {
    await show(`n${i}.ipynb`);
    await until(`/n${i}/.test(document.querySelector("#artifacts .tab.on")?.textContent ?? "")`, 10000);
    await opened();
    await run("first");
    await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 60000);
  }
  await run("long");
  await until(`${cell("long")}.classList.contains("running")`, 10000);
  await toChat(A);
  await sleep(1500);
  ok("NB-few", (await kernels()) === 5, "four that wait and one that runs a cell all go on", await kernels());
  await act();
  await press(`[...document.querySelectorAll(".act-notebooks .act-run button")].find((b) => b.textContent === "Stop")`);
  ok("NB-many", await left(4, 10000), "the fifth stopped too: of five that only wait, four stay, at once", await kernels());
  ok("NB-many-listed", await seen(`${books} === 4`, 5000), "…and four are listed", await ev(books));
  await shut();

  // (one that's still being closed as its chat is shown again: opened anew there)
  const D = await newChat("chat D");
  await show("n6.ipynb");
  await run("first");
  await sleep(300);
  await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 60000);
  await sleep(1500);
  await toChat(C); // (chat D left first)
  await opened();
  await run("first"); // (the one here was closed above)
  await sleep(300);
  await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 60000);
  await sleep(1500);
  await ev(`window.__hold = true`);
  await toChat(A);
  await ev(`(window.__hold = false, true)`);
  await toChat(D);
  ok("NB-back-closing", (await kernels()) > 4, "(it's still being closed)", await kernels());
  await ev(`__free()`);
  ok("NB-back-closed", await left(4, 10000) && await seen(`!!${nb} && !!${cell("first")}`, 5000), "one closed as its chat is shown again: opened there again", [await kernels(), await ev(`document.querySelector("#artifacts .pane-body")?.innerText.slice(0, 200)`)]);
  await toChat(A);

  // ---- a notebook's notice is on the pane's lower edge: no cell moves as it comes
  // (its interpreter started: it goes on as its chat is left, whatever its file has no place for)
  await show();
  await run("first");
  await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 60000);
  await sleep(1000);
  const top = () => ev(`${cell("first")}.getBoundingClientRect().top`), was = await top(), warn = `document.querySelector("#artifacts .pane-host:not([hidden]) .hnb-warn:not([hidden])")`;
  writeFileSync(file, "not a notebook now");
  ok("NB-notice", await seen(`/can't be read as a notebook now/.test(${warn}?.textContent ?? "")`, 20000) && (await top()) === was, "what a notebook has to say comes without moving its cells", [was, await top(), await ev(`${warn}?.textContent`)]);
  ok("NB-notice-seen", await ev(`(() => { const w = ${warn}.getBoundingClientRect(), p = document.querySelector("#artifacts .pane-body").getBoundingClientRect(); return w.height > 0 && w.bottom <= p.bottom + 1 && w.top > (p.top + p.bottom) / 2; })()`), "…in sight, at the pane's lower edge");
  await shot("notice");
  // (an edit now, which the file has no place for: asked about on the pane's bar)
  await ev(`(() => { const t = ${cell("after")}.querySelector("textarea"); t.focus(); t.value += " # mine"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  const bar = `document.querySelector("#artifacts .pane-bar:not([hidden])")`;
  ok("NB-bar", await seen(`!!${bar}`, 15000) && (await top()) === was, "…nor does the pane's bar, under them", [was, await top(), await ev(`${bar}?.innerText`)]);
  await shot("bar");

  // ---- a chat deleted while the notebook behind it has what can't be saved: it stays, and that's said
  await toChat(C);
  await until(`!!${nb} && !!${cell("after")}`, 10000);
  await run("first");
  await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 60000);
  await sleep(1000);
  await H.stop();
  await ev(`(() => { const t = ${cell("after")}.querySelector("textarea"); t.focus(); t.value += " # kept"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  await toChat(A);
  await del(C);
  ok("NB-unsaved", await seen(`/wasn't deleted/.test(document.body.innerText)`, 30000) && await ev(listed(C)), "a chat deleted while the notebook behind it has what can't be saved: it stays, and that's said");
  ok("NB-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
});
