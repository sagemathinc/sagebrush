// ci: web-hosts.1 order=67 runner=bun chrome
// An agent dragged into a project and out of it (page/sidebar.ts, page/projects.ts moveTo), with the mouse, in headless
// Chrome with two hosts: anywhere in the project's part of the list, which is marked meanwhile; what it can do there is
// said, with an Undo; a window only where its host refuses. Escape and the places that aren't one change nothing; the list
// stays as it is under the pointer, and scrolls near its edges.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-project-drag.mjs
import { rig, sleep, until } from "./projects-kit.mjs";

await rig("agents-project-drag", async (K) => {
  const { ok, P, H1, H2, seen } = K;
  const relay = K.chat(H1, "Relay tests"), docs = K.chat(H1, "Docs"), kernel = K.chat(H1, "Kernel"), twin = K.chat(H1, "Try something"), up = K.chat(H2, "Upgrade");
  await K.pair(H1); await K.pair(H2);
  const S = await K.project("Sagebrush"), C = await K.project("CoCalc");
  H1.messages.setAgent(docs, { handle: "docs", tags: [S] }); H1.messages.setAgent(kernel, { handle: "kernel", tags: [S] }); H1.messages.setAgent(twin, { handle: "docs", tags: [] });
  const LITE = `${K.LIST}.find((s) => s[0] === "On lite")?.includes("Relay tests")`;
  ok(await K.has("Sagebrush", ["Docs", "Kernel"]) && await seen(LITE), "(two in the project, two not)", await K.list());
  const MARK = `(() => { const m = document.querySelector(".drop-here"); if (!m) return ""; const r = m.getBoundingClientRect(); return m.dataset.says + ": " + [...document.querySelectorAll("#threads .thost, #threads .trow, #threads .tnone")].filter((e) => { const q = e.getBoundingClientRect(); return q.top >= r.top - 2 && q.bottom <= r.bottom + 2; }).map((e) => (e.querySelector(".thost-name, .tname") ?? e).textContent).join(", "); })()`;
  const mark = () => P.ev(MARK), of = (id, H = H1) => JSON.stringify([H.messages.handleOf(id) ?? "", H.messages.tagsOf(id)]), said = (re) => seen(`(() => { const t = document.querySelector("#toast"); return !!t && !t.hidden && ${re}.test(t.textContent); })()`), dlg = () => P.ev(`!!document.querySelector("dialog.project-dlg[open]")`);
  const undo = () => P.ev(`(document.querySelector("#toast:not([hidden]) .toast-act").click(), true)`);
  const free = of(relay);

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
  ok(await until(() => of(relay) === JSON.stringify(["relay-tests", [S]])) && !(await dlg()), "PD-in: let go there: it's in the project, with a name of its title, and no window", [of(relay), await dlg()]);
  ok(await said(`/^Relay tests is in Sagebrush now, as @relay-tests\\. It can now write to the 2 agents of Sagebrush, and they to it\\.Undo$/`), "PD-said: …and what it can do now is said", await K.said());
  ok(await K.has("Sagebrush", ["Docs of the relay", "Kernel", "Relay tests"]) && !(await mark()), "PD-drawn: …the list has it there, and what changed meanwhile", await K.list());
  await K.shot("a5-done");
  await undo();
  ok(await until(() => of(relay) === free) && await said(`/^Relay tests is in no project again/`), "PD-undo: Undo: no name and no project, as before", [of(relay), await K.said()]);

  // ---- given up
  d = await K.drag(K.row(relay));
  await d.over(K.sec(S)); await d.cancel();
  await P.ev(`(document.querySelector('${K.row(relay)}').parentElement.dispatchEvent(new DragEvent("dragend", { bubbles: true })), true)`);
  await sleep(400);
  ok(of(relay) === free && !(await mark()) && !(await P.ev(`!!document.querySelector("#threads .dragging")`)), "PD-escape: Escape: nothing is changed, and no mark stays", [of(relay), await mark()]);

  // ---- on a folded project's heading; from one project to another; out
  await K.press(`${K.sec(C)} .tcaret`);
  d = await K.drag(K.row(docs)); await d.over(K.sec(C));
  ok((await mark()) === "Move here: CoCalc", "PD-folded: a folded project's heading is marked", await mark());
  await d.drop();
  ok(await until(() => of(docs) === JSON.stringify(["docs", [C]])) && await said(`/^Docs of the relay is in CoCalc now\\. No other agent there has a name/`), "PD-moved: from one project to another, under the name it has", [of(docs), await K.said()]);
  await undo();
  ok(await until(() => of(docs) === JSON.stringify(["docs", [S]])), "…and back", of(docs));
  d = await K.drag(K.row(docs)); await d.over(K.sec(`host:${K.idOf(H1)}`));
  ok(/^Out of its project: On lite/.test(await mark()), "PD-home: its own computer's part of the list is marked too", await mark());
  await d.shot("a5-out");
  await d.drop();
  ok(await until(() => of(docs) === JSON.stringify(["docs", []])) && await said(`/^Docs of the relay is out of Sagebrush now\\./`), "PD-out: let go there, it's out of the project, its name kept", [of(docs), await K.said()]);
  await undo();
  ok(await until(() => of(docs) === JSON.stringify(["docs", [S]])), "…and in again", of(docs));

  // ---- another there has its name
  d = await K.drag(K.row(twin)); await d.over(K.row(kernel)); await d.drop();
  ok(await seen(`/@docs already there/.test(document.querySelector("dialog.project-dlg[open] .pj-no")?.textContent ?? "") && document.querySelector("dialog.project-dlg[open] select").value === ${JSON.stringify(S)}`) && of(twin) === JSON.stringify(["docs", []]), "PD-taken: another agent there has its name: the window, with why, and nothing done", of(twin));
  await K.shot("a5-taken");
  await P.ev(`(document.querySelector("dialog.project-dlg[open]").close(), true)`);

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
  await d.cancel(); await P.ev(`(document.querySelector('${K.row(kernel)}').parentElement.dispatchEvent(new DragEvent("dragend", { bubbles: true })), true)`);

  // ---- its computer can't be reached
  await K.stop(H2);
  await P.until(`!!document.querySelector('${K.sec(`host:${K.idOf(H2)}`)} .conn:not(.on)')`, 30_000);
  d = await K.drag(K.row(up)); await d.over(K.sec(C)); await d.drop();
  ok(await seen(`/^Not moved: big-server can't be reached now\\./.test(document.querySelector("#toast:not([hidden])")?.textContent ?? "")`, 60_000) && !(await dlg()), "PD-away: its computer can't be reached: it isn't moved, and that is said", await K.said());
});
