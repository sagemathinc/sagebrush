// ci: web-hosts.1 order=67 runner=bun chrome
// An agent dragged into a project and out of it (page/sidebar.ts, page/projects.ts moveTo), with the mouse, in headless
// Chrome with two hosts: anywhere in the project's part of the list, which is marked meanwhile; what it can do there is
// said, with an Undo; a window only where its host refuses. Escape and the places that aren't one change nothing; the list
// stays as it is under the pointer, and scrolls near its edges, over what is above and below it, and by the wheel, while
// nothing else on the page scrolls. By touch, a finger that moves scrolls the list and one that stays opens the chat's menu.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-project-drag.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rig, sleep, until } from "./projects-kit.mjs";

await rig("agents-project-drag", async (K) => {
  const { ok, P, H1, H2, seen } = K;
  const relay = K.chat(H1, "Relay tests"), docs = K.chat(H1, "Docs"), kernel = K.chat(H1, "Kernel"), twin = K.chat(H1, "Docs"), up = K.chat(H2, "Upgrade");
  await K.pair(H1); await K.pair(H2);
  const S = await K.project("Sagebrush"), C = await K.project("CoCalc");
  H1.messages.setAgent(docs, { handle: "docs", tags: [S] }); H1.messages.setAgent(kernel, { handle: "kernel", tags: [S] }); H1.messages.setAgent(twin, { handle: "docs", tags: [] });
  const LITE = `${K.LIST}.find((s) => s[0] === "On lite")?.includes("Relay tests")`;
  ok(await K.has("Sagebrush", ["Docs", "Kernel"]) && await seen(LITE), "(two in the project, two not)", await K.list());
  const MARK = `(() => { const m = document.querySelector(".drop-here"); if (!m) return ""; const r = m.getBoundingClientRect(); return m.dataset.says + ": " + [...document.querySelectorAll("#threads .thost, #threads .trow, #threads .tnone")].filter((e) => { const q = e.getBoundingClientRect(); return q.top >= r.top - 2 && q.bottom <= r.bottom + 2; }).map((e) => (e.querySelector(".thost-name, .tname") ?? e).textContent).join(", "); })()`;
  const mark = () => P.ev(MARK), of = (id, H = H1) => JSON.stringify([H.messages.handleOf(id) ?? "", H.messages.tagsOf(id)]), said = (re) => seen(`(() => { const t = document.querySelector("#toast"); return !!t && !t.hidden && ${re}.test(t.textContent); })()`), dlg = () => P.ev(`!!document.querySelector("dialog.project-dlg[open]")`);
  const undo = () => P.ev(`(document.querySelector("#toast:not([hidden]) .toast-act").click(), true)`);
  // (its host named it by its title as it was made)
  const free = JSON.stringify(["relay-tests", []]);

  // ---- among its chats
  let d = await K.drag(K.row(relay));
  await d.over(K.row(kernel));
  ok(/^Move here: Sagebrush, (Docs, Kernel|Kernel, Docs)$/.test(await mark()), "PD-mark: over a chat of the project: the project's whole part of the list is marked", await mark());
  await d.shot("a5-over");
  await d.over(K.row(up));
  ok(await seen(`!${MARK}`, 2000), "PD-not: another computer's part isn't a place for it", await mark());
  // (something else in the list changes meanwhile)
  await P.ev(`(window.__row = document.querySelector('${K.row(docs)}'), true)`);
  H1.chats.set(docs, { title: "Docs of the relay" });
  await sleep(1200);
  ok(await P.ev(`window.__row.isConnected`), "PD-calm: the list isn't drawn anew under the pointer");
  await d.over(K.row(docs)); await d.drop();
  ok(await until(() => of(relay) === JSON.stringify(["relay-tests", [S]])) && !(await dlg()), "PD-in: let go there: it's in the project, under the name its title gave it, and no window", [of(relay), await dlg()]);
  ok(await said(`/^Relay tests is in Sagebrush now\\. It can now write to the 2 agents of Sagebrush, and they to it\\.Undo$/`), "PD-said: …and what it can do now is said", await K.said());
  ok(await K.has("Sagebrush", ["Docs of the relay", "Kernel", "Relay tests"]) && !(await mark()), "PD-drawn: …the list has it there, and what changed meanwhile", await K.list());
  await K.shot("a5-done");
  await undo();
  ok(await until(() => of(relay) === free) && await said(`/^Relay tests is in no project again/`), "PD-undo: Undo: in no project, as before", [of(relay), await K.said()]);

  // ---- given up
  d = await K.drag(K.row(relay));
  await d.over(K.sec(S)); await d.cancel();
  await sleep(400);
  ok(of(relay) === free && !(await mark()) && !(await P.ev(`!!document.querySelector("#threads .dragging")`)), "PD-escape: Escape: nothing is changed, and no mark stays", [of(relay), await mark()]);

  // ---- on a folded project's heading; from one project to another; out
  await K.press(`${K.sec(C)} .tcaret`);
  d = await K.drag(K.row(docs)); await d.over(K.sec(C));
  ok((await mark()) === "Move here: CoCalc", "PD-folded: a folded project's heading is marked", await mark());
  await d.drop();
  ok(await until(() => of(docs) === JSON.stringify(["docs", [C]])) && await said(`/^Docs of the relay is in CoCalc now\\. No other agent is there yet/`), "PD-moved: from one project to another, under the name it has", [of(docs), await K.said()]);
  await undo();
  ok(await until(() => of(docs) === JSON.stringify(["docs", [S]])), "…and back", of(docs));
  d = await K.drag(K.row(docs)); await d.over(K.sec(`host:${K.idOf(H1)}`));
  ok(/^Out of its project: On lite/.test(await mark()), "PD-home: its own computer's part of the list is marked too", await mark());
  await d.shot("a5-out");
  await d.drop();
  ok(await until(() => of(docs) === JSON.stringify(["docs", []])) && await said(`/^Docs of the relay is out of Sagebrush now\\./`), "PD-out: let go there, it's out of the project, its name kept", [of(docs), await K.said()]);
  await undo();
  ok(await until(() => of(docs) === JSON.stringify(["docs", [S]])), "…and in again", of(docs));

  // ---- a tag another browser gave it, which this page hasn't heard of
  const tell = H1.transport.notify;
  H1.transport.notify = () => {}; H1.messages.setAgent(docs, { tags: [S, "external"] }); H1.transport.notify = tell;
  d = await K.drag(K.row(docs)); await d.over(K.sec(C)); await d.drop();
  ok(await until(() => of(docs) === JSON.stringify(["docs", [C, "external"]])), "PD-tags: moved, it keeps a tag another browser gave it meanwhile", of(docs));
  await said(`/^Docs of the relay is in CoCalc now/`); await undo();
  ok(await until(() => of(docs) === JSON.stringify(["docs", [S, "external"]])), "…and so with Undo", of(docs));
  H1.messages.setAgent(docs, { tags: [S] });

  // ---- another there has its name
  d = await K.drag(K.row(twin)); await d.over(K.row(kernel)); await d.drop();
  ok(await seen(`/@docs already there/.test(document.querySelector("dialog.project-dlg[open] .pj-no")?.textContent ?? "") && document.querySelector("dialog.project-dlg[open] select").value === ${JSON.stringify(S)}`) && of(twin) === JSON.stringify(["docs", []]), "PD-taken: another agent there has its name: the window, with why, and nothing done", of(twin));
  await K.shot("a5-taken");
  await P.ev(`(document.querySelector("dialog.project-dlg[open]").close(), true)`);

  // ---- one whose title gives no name: it has one of its host's making, before and after
  const none = K.chat(H1, "作業"); await seen(`!!document.querySelector('${K.row(none)}')`);
  d = await K.drag(K.row(none)); await d.over(K.sec(S)); await d.drop();
  const its = await until(() => H1.messages.tagsOf(none).join() === S && H1.messages.handleOf(none));
  ok(/^agent-\d+$/.test(its) && await said(`/is in Sagebrush now\\. It can now write to/`), "PD-unnamed: a title no name can be made of: it goes in under the name its host gave it", [its, await K.said()]);
  await undo();
  ok(await until(() => !H1.messages.tagsOf(none).length) && H1.messages.handleOf(none) === its && await said(`/is in no project again/`), "…and Undo takes it out", [of(none), await K.said()]);

  // ---- on two computers that don't work together
  d = await K.drag(K.row(up)); await d.over(K.sec(S)); await d.drop();
  ok(await until(() => of(up, H2) === JSON.stringify(["upgrade", [S]])) && await said(`/It can write to none of the others yet: big-server doesn't work with lite now\\./`), "PD-apart: where the two computers don't work together, that is said", [of(up, H2), await K.said()]);

  // ---- a chat of this browser's own
  await P.ev(`(document.querySelector('#threads .thost[data-key="browser"] .tnew-host').click(), true)`);
  await P.until(`!!document.querySelector("#threads .thread.on")`);
  const mine = await P.ev(`document.querySelector("#threads .thread.on").dataset.thread`), listed = () => P.ev(`(() => { let e = document.querySelector('${K.row(mine)}').parentElement; while (e && !e.matches(".thost")) e = e.previousElementSibling; return e?.dataset.key ?? ""; })()`);
  d = await K.drag(K.row(mine)); await d.over(K.sec(S)); await d.drop();
  ok(await said(`/is listed in Sagebrush now\\. A chat in this browser gets no messages/`) && (await listed()) === `project:${S}`, "PD-own: a chat of this browser's is listed there, and no more is promised", [await listed(), await K.said()]);
  await undo();
  ok(await seen(`(() => { let e = document.querySelector('${K.row(mine)}').parentElement; while (e && !e.matches(".thost")) e = e.previousElementSibling; return e?.dataset.key === "browser"; })()`), "…and back", await listed());

  // (in another project by its window since: Undo of the drag leaves it there)
  d = await K.drag(K.row(mine)); await d.over(K.sec(S)); await d.drop();
  await said(`/is listed in Sagebrush now/`);
  const choose = async () => {
    await K.press(`.trow:has([data-thread="${mine}"]) .thread-more`); await K.item("Project…"); await P.until(`!!document.querySelector("dialog.project-dlg[open]")`);
    await P.ev(`(() => { const d = document.querySelector("dialog.project-dlg[open]"), s = d.querySelector("select"); s.value = ${JSON.stringify(C)}; s.dispatchEvent(new Event("change")); d.querySelector(".primary").click(); return true; })()`);
    await seen(`!document.querySelector("dialog.project-dlg[open]")`);
  };
  await K.press(`${K.sec(C)} .tcaret`); await choose(); await undo();
  ok(await said(`/^Not undone: its project/`) && (await listed()) === `project:${C}`, "PD-own-since: Undo doesn't put it back over a newer choice", [await K.list(), await K.said()]);
  // (a browser's only chat, still empty, but begun in a project: it isn't taken by + for the new one)
  const SHOWN = `(() => { let e = document.querySelector("#threads .thread.on")?.parentElement; while (e && !e.matches(".thost")) e = e.previousElementSibling; return e?.dataset.key ?? ""; })()`;
  {
    const A = await K.another();
    // (without a computer: with one, the page's own first chat isn't the one shown, and + makes another)
    await A.P.navigate(`${A.origin}/agents/?ui=next&speed=20&chat`); await A.P.until(`!!document.querySelector("#threads .thread.on") && document.querySelector("#new-project")?.checkVisibility()`);
    await A.press("#new-project"); await A.P.until(`!!document.querySelector("dialog.project-dlg[open] input")`);
    ok(await A.P.ev(`document.querySelector("dialog.project-dlg[open]").innerText.includes("A project groups chats. Claude and Codex can message other agents by name on the same computer or on computers that work together. Open models there can receive agent messages but can't send them. Browser-only chats are listed here and receive no messages from agents.")`), "a new project says what it lets agents do");
    await A.P.send("Input.insertText", { text: "Fresh" }); await A.press("dialog.project-dlg[open] .row .primary");
    const FRESH = `[...document.querySelectorAll("#threads .thost")].find((x) => x.querySelector(".thost-name").textContent === "Fresh")`;
    await A.P.until(`!!${FRESH}`); await A.P.ev(`(${FRESH}.querySelector(".tnew-host").click(), true)`);
    if (await A.seen(`!!document.querySelector(".new-menu")`, 1000)) await A.item("In this browser");
    const first = await A.seen(`${SHOWN} === ${FRESH}?.dataset.key`), its = `document.querySelector("#threads .thread.on").dataset.thread`, id = await A.P.ev(its);
    await A.press('#threads .thost[data-key="browser"] .tnew-host'); await sleep(500);
    ok(first && (await A.P.ev(SHOWN)) === "browser" && (await A.P.ev(its)) !== id, "PD-own-new: + under In this browser, after a project's own +: another chat, in no project", [first, id, await A.P.ev(`[${SHOWN}, ${its}]`)]);
  }
  // (…and by the address of a new chat, from an empty one in a project: this browser's own, and a computer's)
  await choose(); await sleep(600);
  const newly = async () => { await P.navigate(`${K.origin}/agents/?new&speed=20&n=${Math.random()}`); await P.until(`document.querySelectorAll("#threads .conn.on").length === 2 && !!document.querySelector("#threads .thread.on")`, 20_000); await sleep(500); return P.ev(SHOWN); };
  const was1 = await P.ev(SHOWN), own1 = await newly();
  await K.press(`${K.sec(C)} .tnew-host`); await P.until(`!!document.querySelector("dialog.new-where[open]")`); await K.item("On lite");
  await seen(`${SHOWN} === "project:${C}"`); await sleep(600);
  const was2 = await P.ev(SHOWN), own2 = await newly();
  ok(was1 === `project:${C}` && own1 === "browser" && was2 === was1 && own2 === "browser", "PD-own-address: ?new: a chat in no project, whichever empty one was shown", [was1, own1, was2, own2]);

  // (one that the person gave a name, and a project, is kept as it is, though nothing was said in it yet)
  await K.press('#threads .thost[data-key="browser"] .tnew-host'); await sleep(300);
  await K.press("#threads .trow:has(.thread.on) .thread-more"); await K.item("Rename"); await P.until(`!!document.querySelector("#threads input")`);
  await P.ev(`(() => { const i = document.querySelector("#threads input"); i.value = "Notes"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()`);
  await P.until(`document.querySelector("#threads .thread.on .tname")?.textContent === "Notes"`);
  await P.ev(`(document.querySelector("#threads .trow:has(.thread.on) .thread-more").click(), true)`); await K.item("Project…"); await P.until(`!!document.querySelector("dialog.project-dlg[open]")`);
  await P.ev(`(() => { const d = document.querySelector("dialog.project-dlg[open]"), s = d.querySelector("select"); s.value = ${JSON.stringify(C)}; s.dispatchEvent(new Event("change")); d.querySelector(".primary").click(); return true; })()`);
  await seen(`${SHOWN} === "project:${C}"`); await sleep(600);
  const own3 = await newly(), LISTED = `${K.LIST}.find((s) => s[0] === "CoCalc")?.includes("Notes")`;
  ok(own3 === "browser" && await seen(LISTED), "PD-own-named: ?new beside an empty chat with a name and a project: another chat, and that one stays in its project", [own3, await K.list()]);

  // ---- a long list
  for (let i = 0; i < 40; i++) K.chat(H1, `Chat ${i}`);
  await P.until(`document.querySelectorAll("#threads .trow").length > 40`, 20_000);
  const Y = `document.querySelector("#threads").scrollTop`;
  await P.ev(`(document.querySelector("#threads").scrollTop = 0, true)`);
  d = await K.drag(K.row(kernel));
  const box = await P.ev(`(() => { const r = document.querySelector("#threads").getBoundingClientRect(); return { x: Math.round(r.left + 80), top: Math.round(r.top), bottom: Math.round(r.bottom) }; })()`);
  await d.over({ x: box.x, y: box.bottom - 6 });
  ok(await seen(`${Y} > 300`, 4000), "PD-scroll: held near the list's end, it scrolls", await P.ev(Y));
  await d.over({ x: box.x, y: Math.round((box.top + box.bottom) / 2) });
  const at = await P.ev(Y); await sleep(500);
  ok((await P.ev(Y)) === at, "PD-stops: …and stays, away from it", [at, await P.ev(Y)]);
  await d.over({ x: box.x, y: box.top + 6 });
  ok(await seen(`${Y} === 0`, 6000), "PD-back: …and back up", await P.ev(Y));
  // (what else could scroll, as it is before: a tall box in the chat's own part, scrolled halfway)
  await P.ev(`(() => { const b = document.createElement("div"); b.id = "tall"; b.style.cssText = "position:fixed;right:20px;top:120px;width:300px;height:300px;overflow:auto;z-index:50"; b.innerHTML = "<div style='height:3000px'></div>"; document.body.append(b); b.scrollTop = 500; return true; })()`);
  const others = () => P.ev(`JSON.stringify([...document.querySelectorAll("*")].filter((e) => e.id !== "threads" && e.scrollTop).map((e) => [e.id || e.className || e.tagName, e.scrollTop]))`);
  const had = await others(), set = (y) => P.ev(`(document.querySelector("#threads").scrollTop = ${y}, ${Y})`), mid = { x: box.x, y: Math.round((box.top + box.bottom) / 2) };
  const goes = async (p, from, ms = 400) => { await d.over(mid); await set(from); await d.over(p); await sleep(ms); await d.over(mid); return (await P.ev(Y)) - from; };
  const edge = Math.min(90, (box.bottom - box.top) / 4), slow = await goes({ x: box.x, y: Math.round(box.bottom - edge * 0.8) }, 200), fast = await goes({ x: box.x, y: box.bottom - 3 }, 200);
  ok(slow > 5 && fast > slow * 2, "PD-faster: …faster the nearer the edge", { slow, fast });
  const head = await K.at("#side-agents .sec-h"), files = await K.at("#side-files .sec-h");
  const up1 = await goes(head, 600), down1 = await goes(files, 200);
  ok(head.y < box.top && up1 < -100, "PD-above: over the heading above the list, it scrolls up", { head, box, up1 });
  ok(files.y > box.bottom && down1 > 100, "PD-below: …and over the one below it, down", { files, box, down1 });
  await d.over(mid); await set(100); await d.wheel(240); await sleep(300);
  const wheeled = await P.ev(Y);
  await d.wheel(-120); await sleep(300);
  ok(wheeled === 340 && (await P.ev(Y)) === 220, "PD-wheel: the wheel scrolls it during the drag", [wheeled, await P.ev(Y)]);
  await d.over(await K.at("#tall", "nearest")); await d.wheel(200); await sleep(300);
  ok((await P.ev(Y)) === 420 && (await others()) === had, "PD-only: …also with the pointer elsewhere, and nothing else on the page has scrolled", [await P.ev(Y), had, await others()]);
  await d.over({ x: box.x, y: box.bottom - 6 }); await sleep(150);
  const tags = of(kernel);
  await d.escape();
  const stood = await P.ev(Y); await sleep(400);
  ok((await P.ev(Y)) === stood && !(await mark()) && !(await P.ev(`!!document.querySelector("#threads .dragging, .row-dragged, html.row-drags")`)), "PD-escape-scroll: Escape while it scrolls: it stops, and nothing of the drag stays", [stood, await P.ev(Y)]);
  await d.drop(); await sleep(300);
  ok(of(kernel) === tags && !(await dlg()), "…and the button let go after it changes nothing", of(kernel));
  await P.ev(`(document.querySelector("#tall").remove(), true)`);

  // (the report: from the list's end to a project above what is in sight, in one drag)
  const low = await P.ev(`(() => { const t = document.querySelector("#threads"), all = [...t.querySelectorAll(".thread")].filter((e) => /^Chat \\d+$/.test(e.querySelector(".tname").textContent)); const e = all.at(-1); e.scrollIntoView({ block: "center" }); return e.dataset.thread; })()`);
  d = await K.drag(K.row(low));
  const hidden = await P.ev(`document.querySelector('${K.sec(S)}').getBoundingClientRect().bottom < ${box.top}`);
  await d.over({ x: box.x, y: box.top + 8 }); await sleep(250);
  await d.shot("scrolls-up");
  await seen(`${Y} === 0`, 8000);
  const to = await P.ev(`(() => { const r = document.querySelector('${K.sec(S)}').getBoundingClientRect(); return { x: Math.round(r.left + 80), y: Math.round(r.top + r.height / 2) }; })()`);
  await d.over(to); await d.shot("over-project"); await d.drop();
  ok(hidden && await until(() => H1.messages.tagsOf(low).join() === S), "PD-far: from the list's end into a project that was out of sight above, in one drag", [hidden, H1.messages.tagsOf(low)]);

  // ---- by touch, as it was
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await set(300);
  const finger = (type, p) => P.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] });
  await finger("touchStart", mid); for (let k = 10; k <= 100; k += 10) { await finger("touchMove", { x: mid.x, y: mid.y - k }); await sleep(16); } await finger("touchEnd"); await sleep(400);
  ok((await P.ev(Y)) > 340 && !(await P.ev(`!!document.querySelector("#threads .dragging, .row-dragged")`)), "PD-touch: a finger that moves scrolls the list, and drags nothing", await P.ev(Y));
  await finger("touchStart", mid); await sleep(800);
  ok(await P.ev(`!!document.querySelector(".tmenu") && !document.querySelector(".row-dragged")`), "PD-touch-hold: …and one that stays opens the chat's menu");
  await finger("touchEnd"); await P.ev(`(document.querySelector(".tmenu")?.remove(), true)`);
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: false });

  // ---- on a short phone, the chats and Files scroll together
  await K.size(844, 390);
  await K.press("#menu"); await sleep(400);
  const shared = 'document.querySelector("#side-list")', sharedY = shared + ".scrollTop";
  d = await K.drag(K.row(kernel));
  const short = await P.ev(`(() => { const r = ${shared}.getBoundingClientRect(); return { x: Math.round(r.left + 80), top: r.top, bottom: r.bottom }; })()`);
  const start = await P.ev(sharedY);
  await d.over({ x: short.x, y: Math.round(short.bottom - 5) });
  const scrolled = await seen(`${sharedY} > ${start + 100}`, 3000);
  await d.over({ x: short.x, y: Math.round((short.top + short.bottom) / 2) }); await sleep(100);
  const then = await P.ev(sharedY);
  await d.wheel(120); await sleep(300);
  ok(scrolled && await P.ev(sharedY) === then + 120, "PD-short-drag: at 844 by 390 the edge and wheel scroll the whole list during a drag", [start, then, await P.ev(sharedY)]);
  await d.escape(); await d.drop();
  await K.mouse("mouseMoved", { x: 700, y: 100 }, { buttons: 0 });
  await P.ev(`(${sharedY} = 700, true)`); await sleep(200);
  const anchor = await P.ev(`(() => { const t = [...document.querySelectorAll("#threads .thread")].find((e) => e.getBoundingClientRect().top > 100); return [t.dataset.thread, t.getBoundingClientRect().top]; })()`);
  const topOf = () => P.ev(`document.querySelector('${K.row(anchor[0])}').getBoundingClientRect().top`);
  await H1.tools.call(kernel, "ask_person", { questions: [{ title: "Branch", question: "Which branch?", options: [{ label: "main" }, { label: "next" }] }] });
  // (the list lies over the page: the question's sign is on the chat's own row)
  const sign = `!!document.querySelector('${K.row(kernel)} .twait')`;
  await P.until(sign);
  const during = await topOf();
  for (const q of H1.chats.openQuestions(kernel)) H1.chats.dismiss(kernel, q.id);
  await P.until(`!(${sign})`);
  const after = await topOf();
  ok(Math.abs(during - anchor[1]) < 1 && Math.abs(after - anchor[1]) < 1, "PD-short-wait: at 844 by 390 the chats in sight stay put as a question comes and goes", [anchor, during, after]);
  await K.press("#sidetoggle"); await K.size(1280, 900);

  // ---- …and after a reload in the middle of Files, the list opened: who waits is in sight, and stays there as Files fills in
  const { home } = K; mkdirSync(join(home, "eighty")); for (let i = 0; i < 80; i++) writeFileSync(join(home, "eighty", `e${String(i).padStart(2, "0")}.txt`), "x");
  const fileRow = (end) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => (r.dataset.path ?? "").endsWith(${JSON.stringify(end)}))`;
  await P.until(`!!${fileRow("/eighty")}`, 20_000); await P.ev(`(${fileRow("/eighty")}.click(), true)`); await P.until(`!!${fileRow("/eighty/e79.txt")}`, 20_000);
  for (const [w, h] of [[320, 568], [844, 390]]) {
    await K.size(w, h); await sleep(400);
    await H1.tools.call(kernel, "ask_person", { questions: [{ title: "Branch", question: "Which branch?", options: [{ label: "main" }, { label: "next" }] }] });
    await P.until('!!document.querySelector("#threads .asks-row")');
    await K.press("#menu"); await sleep(400);
    // (on a phone the files are folded till they're opened, and stay open over a reload)
    if (!(await P.ev(`document.querySelector("#side-files").classList.contains("open")`))) { await P.ev(`(document.querySelector("#side-files .sec-h").click(), true)`); await P.until(`!!${fileRow("/eighty/e00.txt")}`, 20_000); }
    await P.ev(`(${fileRow("/eighty/e60.txt")}.scrollIntoView({ block: "start" }), true)`); await sleep(300);
    const deep = await P.ev(sharedY);
    await K.open(); await P.until(`!!document.querySelector("#threads .asks-row") && !!${fileRow("/eighty/e79.txt")}`, 20_000); await sleep(500);
    const again = await P.ev(sharedY);
    await K.press("#menu"); await sleep(400);
    const ASKS = `(() => { const q = document.querySelector("#threads .asks-row").getBoundingClientRect(), r = ${shared}.getBoundingClientRect(); return [q.top >= r.top - 1 && q.bottom <= r.bottom + 1, Math.round(q.top), Math.round(q.bottom)]; })()`, a0 = await P.ev(ASKS);
    writeFileSync(join(home, "eighty", `new-${w}.txt`), "x");
    const came = await seen(`!!${fileRow(`/eighty/new-${w}.txt`)}`, 20_000); await sleep(400);
    const a1 = await P.ev(ASKS);
    ok(deep > 500 && again > 500 && a0[0] && came && a1[0], `PD-short-back-${w}: at ${w} by ${h}, a reload in the middle of Files, then the list opened: the question that waits is in sight, also once a file is added`, [deep, again, a0, came, a1]);
    for (const q of H1.chats.openQuestions(kernel)) H1.chats.dismiss(kernel, q.id);
    await K.press("#sidetoggle"); await P.until('!document.querySelector("#threads .asks-row")');
  }
  await K.size(1280, 900);

  // ---- its computer can't be reached
  await K.stop(H2);
  await P.until(`!!document.querySelector('${K.sec(`host:${K.idOf(H2)}`)} .conn:not(.on)')`, 30_000);
  d = await K.drag(K.row(up)); await d.over(K.sec(C)); await d.drop();
  ok(await seen(`/^Not moved: big-server can't be reached now\\./.test(document.querySelector("#toast:not([hidden])")?.textContent ?? "")`, 60_000) && !(await dlg()), "PD-away: its computer can't be reached: it isn't moved, and that is said", await K.said());
});
