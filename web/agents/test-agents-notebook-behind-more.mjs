// ci: web-artifacts-files.1 order=55 runner=bun chrome
// More of notebooks that go on when nobody looks at them (test-agents-notebook-behind.mjs): what must not end one, or make
// a second of the same file. A click on another file, a deletion called off, many opened after it, Shut down and a Run
// elsewhere; and what's said of one: its tab where another is shown, its interpreter's state, Activity over the board; and
// at a sign-out, one left as its chat was being made on its host.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-notebook-behind-more.mjs
import "../own-home.mjs";
import { CODE, H, ok, sleep, suite } from "./notebook-behind-rig.mjs";

await suite(async ({ ev, seen, until, send, press, kernels, left, row, nb, cell, out, run, idle, opened, show, chats, toChat, newChat, current, act, shut, exceptions }) => {
  const tab = (name) => `[...document.querySelectorAll("#artifacts .tab-wrap")].find((t) => t.textContent.includes(${JSON.stringify(name)}))`;
  const runs = (name) => `/· running/.test(${tab(name)}?.textContent ?? "")`;
  const pick = async (name) => { await until(`!!${tab(name)}`, 5000); await press(`${tab(name)}.querySelector("[data-tab]")`); await until(`${tab(name)}.classList.contains("on")`, 5000); };
  const open = async (name) => { await show(name); await until(`${tab(name)}?.classList.contains("on")`, 10000); await opened(); };
  const first = async () => { await run("first"); await until(`/made x/.test(${out("first")}) && ${idle("first")}`, 60000); };
  const long = async () => { await run("long"); await until(`${cell("long")}.classList.contains("running")`, 60000); };
  const book = (name) => `[...document.querySelectorAll(".act-notebooks .act-run")].find((b) => b.innerText.includes(${JSON.stringify(name)}))`;
  const inBook = (name, what) => `[...(${book(name)}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === ${JSON.stringify(what)})`;
  const books = `document.querySelectorAll(".act-notebooks .act-run").length`;
  const shutDown = async (name) => { await until(`!!${book(name)}`, 5000); if (await ev(`!!${inBook(name, "Stop")}`)) await press(inBook(name, "Stop")); await until(`!!${inBook(name, "Shut down")}`, 10000); await sleep(600); await press(inBook(name, "Shut down")); };
  const state = `document.querySelector("#artifacts .pane-host:not([hidden]) .hnb-kstate")`;
  const start = async () => { await press(state); await until(`[...document.querySelectorAll(".hnb-kacts button")].some((b) => b.offsetParent && b.textContent === "Start")`, 5000); await press(`[...document.querySelectorAll(".hnb-kacts button")].find((b) => b.offsetParent && b.textContent === "Start")`); await until(`${state}.textContent === "idle"`, 60000); };
  const running = `document.querySelector("#close-running")`;
  const del = async (id) => {
    await ev(`(${chats}.find((b) => b.dataset.thread === ${JSON.stringify(id)}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })), true)`);
    await until(`!!document.querySelector(".tmenu")`, 5000);
    await press(`[...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete")`);
  };

  const A = await newChat("chat A");
  await open("run.ipynb"); await first(); await long();
  await open("n3.ipynb"); // (beside it, and the one shown)
  const B = await newChat("chat B");

  // ---- opened beside another chat by a single click, then another file clicked: it goes on
  await open("run.ipynb");
  ok("NM-kept", !(await ev(`${tab("run.ipynb")}.classList.contains("preview")`)) && (await kernels()) === 1, "a running notebook opened beside another chat by one click: a kept tab", await ev(`${tab("run.ipynb")}?.className`));
  await open("n1.ipynb");
  ok("NM-click", (await kernels()) === 1 && await ev(runs("run.ipynb")), "…and another file clicked then: it runs on, its tab says so", [await kernels(), await ev(`document.querySelector("#artifacts .tabs")?.innerText`)]);
  // (one whose interpreter was started by hand, no cell run)
  await start();
  await act();
  ok("NM-started", await seen(`/Idle in this browser/.test(${book("n1.ipynb")}?.innerText)`, 5000), "an interpreter started by hand is listed in Activity", await ev(`document.querySelector(".act-notebooks")?.innerText`));
  await shut();
  await open("n2.ipynb");
  ok("NM-started-kept", (await kernels()) === 2 && await ev(`!!${tab("n1.ipynb")}`), "…and a click on another file doesn't end it", [await kernels(), await ev(`document.querySelector("#artifacts .tabs")?.innerText`)]);
  await pick("n1.ipynb");
  await act();
  await shutDown("n1.ipynb");
  ok("NM-state", await left(1, 5000) && await seen(`${state}.textContent === "not started"`, 3000), "shut down in Activity: its own line says so", await ev(`${state}?.textContent`));
  await shut();
  // ---- the kernel's own dialog (its state clicked) has Stop beside Restart: the same as Activity's Shut down
  const inPop = (what) => `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) .hnb-kacts button")].find((b) => b.offsetParent && b.textContent === ${JSON.stringify(what)})`;
  const pop = `document.querySelector("#artifacts .pane-host:not([hidden]) .hnb-kpop")?.innerText`;
  await start();
  await until(`${state}.textContent === "idle"`, 60000);
  await press(state);
  ok("NM-stop-there", await ev(`!!${inPop("Restart")} && ${inPop("Restart")}.nextElementSibling === ${inPop("Stop")} && /variables are gone; the next run/.test(${inPop("Stop")}.title)`), "a kernel's dialog: Stop beside Restart, and what it loses", await ev(pop));
  const key = async (key, vk) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: vk, text: type === "keyDown" && vk === 13 ? "\r" : "" }); };
  await ev(`(${inPop("Stop")}.focus(), true)`);
  await key("Enter", 13);
  ok("NM-stop", await left(1, 5000) && await seen(`${state}.textContent === "not started" && /next run starts it/.test(${pop}) && !${inPop("Stop")} && !!${inPop("Start")}`, 3000), "…it ends the kernel, and the dialog says so and how it starts again", [await kernels(), await ev(pop)]);
  const focused = await ev(`document.activeElement === ${inPop("Start")}`);
  await key("Escape", 27);
  ok("NM-stop-focus", focused && await ev(`document.activeElement === ${state} && !${inPop("Start")}`), "Stop takes the keyboard to Start and Escape closes details", [focused, await ev("document.activeElement.className")]);
  await act();
  ok("NM-stop-activity", await seen(`!!${book("run.ipynb")}`, 5000) && !(await ev(`!!${book("n1.ipynb")}`)), "…and Activity no longer lists it", await ev(`document.querySelector(".act-notebooks")?.innerText`));
  await shut();

  // ---- the first chat again, another notebook shown there: the tab of the one that runs says it
  await toChat(A);
  await until(`${tab("n3.ipynb")}?.classList.contains("on")`, 5000);
  ok("NM-tab", await seen(runs("run.ipynb"), 3000), "a tab not shown says that its notebook runs, started from another chat", await ev(`document.querySelector("#artifacts .tabs")?.innerText`));

  // ---- a deletion called off
  await pick("run.ipynb"); await opened();
  await del(A);
  const asked = await seen(`${running}.open`, 5000);
  await ev(`(${running}.close(""), true)`);
  await sleep(600);
  ok("NM-cancel", asked && (await current()) === A && await ev(`!!${nb} && ${cell("long")}?.classList.contains("running")`), "the chat shown to be deleted, then not: its notebook is still there, and runs", { asked, at: await current(), nb: await ev(`!!${nb}`) });

  // ---- shut down from elsewhere, run in another chat: that one, not a second
  await toChat(B);
  await act();
  await shutDown("run.ipynb");
  await left(0, 5000);
  await shut();
  await open("run.ipynb"); await first();
  await open("n2.ipynb"); // (the file this chat shows again: not that notebook, which would be taken back)
  await toChat(A);
  await pick("run.ipynb"); await opened();
  await run("after");
  ok("NM-one", await seen(`${out("after")}.trim() === "x is 41"`, 60000) && (await kernels()) === 1, "shut down, run beside another chat, then opened in the first: the one that runs, with its variables", [await kernels(), await ev(out("after"))]);

  // ---- opened in one chat, run in another, and four more after it: opened in the first again, it's still there
  await open("n1.ipynb"); // (not run here)
  await toChat(B);
  await open("n1.ipynb"); await first();
  const C = await newChat("chat C");
  for (const f of ["n2", "n3", "n4", "n5"]) { await open(`${f}.ipynb`); await first(); }
  await toChat(A);
  await until(`${tab("n1.ipynb")}?.classList.contains("on")`, 5000);
  ok("NM-evict", await seen(`!!${nb} && !!${cell("after")}`, 10000), "opened again after four more were run: it's shown", await ev(`document.querySelector("#artifacts .pane-body")?.innerText.slice(0, 200)`));
  await sleep(1000);
  await run("after");
  ok("NM-evict-vars", await seen(`${out("after")}.trim() === "x is 41"`, 60000), "…with its variables", await ev(out("after")));
  ok("NM-evict-four", await left(6, 5000), "…and of those behind, the last four left (with the two of this chat)", await kernels());

  // ---- Activity's Open with the board over the notebook
  await press(`document.querySelector("#side-board")`);
  await until(`document.body.classList.contains("board-on")`, 5000);
  await act();
  await press(inBook("n1.ipynb", "Open"));
  ok("NM-board", await seen(`!document.body.classList.contains("board-on") && !!${nb} && ${nb}.getBoundingClientRect().width > 0`, 5000), "opened from Activity with the board over it: the board goes");

  // ---- on a phone, one touch on a cell's text, another cell chosen before: the cursor is in it, and nothing covers it
  await send("Emulation.setDeviceMetricsOverride", { width: 402, height: 874, deviceScaleFactor: 1, mobile: true });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await sleep(500);
  const touched = [];
  for (const part of [0.1, 0.5, 0.9]) {
    await ev(`(${cell("first")}.querySelector("textarea").focus(), true)`);
    await sleep(100);
    const at = await ev(`(() => { const t = ${cell("after")}.querySelector("textarea"); t.scrollIntoView({ block: "center" }); const b = t.getBoundingClientRect(); return { x: b.left + b.width * ${part}, y: b.top + 12 }; })()`);
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await sleep(60);
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(300);
    touched.push(await ev(`(() => { const c = ${cell("after")}, t = c.querySelector("textarea"), b = t.getBoundingClientRect(), h = c.querySelector(".head"); return { cursor: document.activeElement === t, tools: getComputedStyle(h).visibility === "visible" && h.getBoundingClientRect().top >= b.bottom, free: [0.1, 0.5, 0.9].every((x) => c.querySelector(".ed").contains(document.elementFromPoint(b.left + b.width * x, b.top + 12))) }; })()`));
  }
  ok("NM-touch", touched.every((x) => x.cursor && x.tools && x.free), "on a phone: one touch at the left, the middle or the right of a cell's text puts the cursor in it, its controls under it", touched);
  // (each cell chosen in turn, on two widths: all of its text can be touched, and + Code and + Text)
  const over = [];
  for (const width of [402, 320]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 874, deviceScaleFactor: 1, mobile: true });
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 }); // (no cell is under a pointer)
    await sleep(400);
    over.push(...await ev(`(async () => {
      // (as if none had run: with no result under it, the controls are right below the text)
      const out = [], bare = document.createElement("style"); bare.textContent = ".sbnb .cell :is(.out, .time) { display: none !important }"; document.head.append(bare);
      for (const c of ${nb}.querySelectorAll(".cell:not(.markdown):not(.raw)")) {
        const t = c.querySelector("textarea"), a = c.querySelector(".adder"), h = c.querySelector(".head");
        t.focus(); c.scrollIntoView({ block: "center" }); await new Promise((r) => setTimeout(r, 80));
        const b = t.getBoundingClientRect(), covers = (x, y, e) => { const at = document.elementFromPoint(x, y); return e.contains(at) ? null : at?.outerHTML.slice(0, 60) ?? "nothing"; };
        for (const x of [b.left + 5, (b.left + b.right) / 2, b.right - 55, b.right - 5]) for (const y of [b.top + 3, b.bottom - 3]) { const by = covers(x, y, c.querySelector(".ed")); if (by) out.push([${width}, c.dataset.id ?? "", "text", Math.round(x - b.left), Math.round(y - b.top), by]); }
        if (a.offsetParent) for (const e of [...a.querySelectorAll("button"), ...h.querySelectorAll("button, select")]) { const r = e.getBoundingClientRect(); if (!r.width) continue; const by = covers((r.left + r.right) / 2, (r.top + r.bottom) / 2, e); if (by) out.push([${width}, c.dataset.id ?? "", e.textContent.slice(0, 8), by]); }
      }
      bare.remove();
      return out;
    })()`));
  }
  ok("NM-touch-all", !over.length, "…and in every cell, on a screen 402 or 320 wide: no control covers its text or another control", over.slice(0, 8));
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(300);

  // ---- signed out in another tab just after a new chat on the host had its first message, its notebook left behind
  const was = await current();
  await press(`document.querySelector("#new")`);
  await until(`!!document.querySelector(".new-menu")`, 5000);
  await press(`[...document.querySelectorAll(".new-menu button")].find((b) => /lab box/.test(b.innerText))`);
  await until(`new URLSearchParams(location.search).get("chat") !== ${JSON.stringify(was)}`, 10000);
  const before = await kernels();
  await open("run.ipynb"); await run("first"); await until(`/made x/.test(${out("first")})`, 60000);
  // (the box, drawn while a cell was being run, written in by a click on it)
  if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
    const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await until(`!!document.querySelector("#editor textarea")`, 5000);
  }
  await ev(`(() => { const t = document.querySelector("#editor textarea"); t.focus(); t.value = "hello there"; t.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#send").click(); return true; })()`);
  await press(`${chats}.find((b) => b.dataset.thread === ${JSON.stringify(A)})`);
  await until(`new URLSearchParams(location.search).get("chat") === ${JSON.stringify(A)}`, 10000);
  const there = await kernels();
  await ev(`(window.dispatchEvent(new CustomEvent("sb-hosts-forgotten", { detail: "signed out" })), true)`);
  ok("NM-out", there >= before && await seen(`![...document.querySelectorAll('#artifacts .nb-root')].some((x) => !x.offsetParent && x.querySelector(".cell"))`, 8000), "signed out: no notebook of a host's is left out of sight", { before, there, n: await ev(`document.querySelectorAll('#artifacts .nb-root').length`), kernels: await kernels() });
  ok("NM-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
});
