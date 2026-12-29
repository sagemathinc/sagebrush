// ci: web-hosts.1 order=69 runner=bun chrome
// A project's coordinator in the page (page/project-page.ts, projects.ts coordinate): the person chooses it in the
// project's window, the list has its sign, both computers hear of it, and it's right again as that agent is renamed, moved
// out (with an Undo) or deleted. What its agents are told of it: host/test/test-projects.mjs, test-peer-messages.mjs.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-project-coordinator.mjs
import { rig, sleep, until } from "./projects-kit.mjs";

await rig("agents-project-coordinator", async (K) => {
  const { ok, P, H1, H2, seen } = K;
  const relay = K.chat(H1, "Relay tests"), docs = K.chat(H1, "Docs"), up = K.chat(H2, "Upgrade the kernels");
  await K.pair(H1); await K.pair(H2);
  const S = await K.project("Sagebrush");
  const D = `document.querySelector("dialog.project-page[open]")`, W = `document.querySelector("dialog.project-dlg[open]:not(.project-page)")`, js = JSON.stringify;
  const on = (H) => K.names(H).find((p) => p.id === S)?.coordinator, both = (want) => until(() => [H1, H2].every((H) => js(on(H)) === js(want)));
  const window_ = async () => { await P.ev(`(document.querySelector('${K.sec(S)} .thost-name').click(), true)`); await P.until(`!!${D}`); }, close = () => P.ev(`(${D}?.close(), true)`);
  const pick = (v) => P.ev(`(() => { const s = ${D}.querySelector(".pp-lead select"); s.value = ${js(v)}; s.dispatchEvent(new Event("change")); return true; })()`), OPTS = `[...${D}.querySelectorAll(".pp-lead option")].map((o) => o.textContent).join()`, says = `${D}.querySelector(".pp-lead-says").textContent`;
  const SIGN = `[...document.querySelectorAll("#threads .tlead")].map((e) => e.closest(".thread").dataset.thread + " " + e.getAttribute("aria-label")).join()`, sign = (id) => seen(`${SIGN} === ${js(id ? `${id} coordinator of Sagebrush` : "")}`);

  await window_();
  ok(await P.ev(`${D}.querySelector(".pp-lead").getClientRects().length === 0 && ${D}.querySelector(".pp-lead-says").getClientRects().length === 0`), "PC-nobody: with nobody in it there's no coordinator to choose, and none is spoken of", await P.ev(`${D}.innerText`));
  await close();
  H1.messages.setAgent(relay, { handle: "relay-tests", tags: [S] }); H1.messages.setAgent(docs, { tags: [S] }); H2.messages.setAgent(up, { handle: "upgrades", tags: [S] });
  await K.has("Sagebrush", ["Relay tests", "Docs", "Upgrade the kernels"]);
  await window_();
  ok(await seen(`${D}.querySelector(".pp-lead").getClientRects().length > 0 && ${OPTS}.split(",").sort().join() === "@docs on lite,@relay-tests on lite,@upgrades on big-server,None"`) && /It gets no right over them/.test(await P.ev(says)), "PC-may: the person can choose any of them, on either computer; what it means stands there", [await P.ev(OPTS), await P.ev(says)]);
  await pick(up);
  const c = { host: K.idOf(H2), chat: up, name: "upgrades" };
  ok(await both(c) && await seen(`/@upgrades, *coordinator/.test(${D}.querySelector('.pp-row[data-agent="${up}"]').textContent)`), "PC-chosen: both computers have it, signed by this browser, and its line says so", [on(H1), on(H2)]);
  await K.shot("coordinator-window");
  await close();
  ok(await sign(up), "PC-sign: …and the list has its sign, in words too", await P.ev(SIGN));
  await K.shot("coordinator-list");

  // ---- renamed, in its window
  await K.press(`${K.row(up)} ~ .thread-more`); await K.item("Name and project…"); await P.until(`!!${W}`);
  const fill = (v) => P.ev(`(() => { const i = [...${W}.querySelectorAll("input")].find((x) => x.maxLength === 41); i.value = ${js(v)}; i.dispatchEvent(new Event("input")); ${W}.querySelector(".row .primary").click(); return true; })()`);
  await fill("kernels");
  ok(await both({ ...c, name: "kernels" }) && await sign(up), "PC-renamed: its new name is in the project's record", [on(H1), on(H2)]);

  // ---- moved out, and back
  let d = await K.drag(K.row(up)); await d.over(K.sec(`host:${K.idOf(H2)}`)); await d.drop();
  ok(await both(null) && await seen(`/is out of Sagebrush now\\. Sagebrush has no coordinator now\\./.test(document.querySelector("#toast").textContent)`) && await sign(""), "PC-out: moved out of the project: there's none, and that is said", [on(H1), await K.said()]);
  await P.ev(`(document.querySelector("#toast .toast-act").click(), true)`);
  ok(await both({ ...c, name: "kernels" }) && await sign(up), "PC-undo: Undo: in the project again, and its coordinator", on(H1));

  // ---- moved out, another chosen, and only then taken back
  d = await K.drag(K.row(up)); await d.over(K.sec(`host:${K.idOf(H2)}`)); await d.drop();
  await both(null); await seen(`/has no coordinator now/.test(document.querySelector("#toast").textContent)`); await window_(); await pick(relay); const later = { host: K.idOf(H1), chat: relay, name: "relay-tests" }, had = await both(later);
  await close(); await P.ev(`(document.querySelector("#toast .toast-act").click(), true)`);
  ok(had && await until(() => H2.messages.tagsOf(up).includes(S)) && (await sleep(1000), await both(later)) && await sign(relay), "PC-undo-later: another chosen meanwhile: Undo brings the agent back, and that choice stays", [on(H1), on(H2)]);

  // ---- taken away, and out of it by another way than this page
  await window_(); await pick("");
  ok(await both(null) && await sign(""), "PC-none: taken away in the window", on(H1));
  await pick(relay); await both({ host: K.idOf(H1), chat: relay, name: "relay-tests" });
  H1.messages.setAgent(relay, { tags: [] });
  ok(await seen(`/^@relay-tests was its coordinator and is out of the project now, so there's none\\.$/.test(${says}) && ${D}.querySelector(".pp-lead select").value === ""`) && await sign(""), "PC-left: it left while this page looked on: there's none, and the window says so", await P.ev(says));
  H1.messages.setAgent(relay, { tags: [S] });
  ok(await sign(relay), "…and it is again as it comes back");
  await close();

  // ---- the project renamed: it keeps its coordinator
  await K.press(`${K.sec(S)} .thread-more`); await K.item("Rename"); await P.until(`!!${W}`);
  await P.ev(`(() => { const i = ${W}.querySelector("input"); i.value = "Sagebrush 2"; ${W}.querySelector(".row .primary").click(); return true; })()`);
  ok(await until(() => K.names(H2).some((p) => p.name === "Sagebrush 2" && p.coordinator?.chat === relay)), "PC-kept: the project renamed: the same coordinator", K.names(H2));

  // ---- deleted
  await K.press(`${K.row(relay)} ~ .thread-more`); await K.item("Delete");
  ok(await both(null) && await seen(`/Sagebrush 2 has no coordinator now/.test(document.querySelector("#toast").textContent)`), "PC-deleted: its chat deleted: there's none, and that is said", [on(H1), await K.said()]);

  // ---- nobody is signed in any more: the names are out of sight with the rest, and kept. (At a chat of this browser's own
  //      in the project, which stays on the screen: its header has the name)
  await K.press('#threads .thost[data-key="browser"] .tnew-host'); await P.until(`!!document.querySelector("#threads .thread.on")`);
  await P.until(`!!document.querySelector("#editor textarea, #editor .mb-block")`);
  if (await P.ev(`!document.querySelector("#editor textarea")`)) { const [x, y] = await P.ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); await P.until(`!!document.querySelector("#editor textarea")`); }
  await P.ev(`(document.querySelector("#editor textarea").focus(), true)`); await P.send("Input.insertText", { text: "say hello" }); await K.press("#send");
  await P.until(`!!document.querySelector("#log .user")`);
  const mine = await P.ev(`document.querySelector("#threads .thread.on").dataset.thread`), PLACE = `document.querySelector("#in-project:not([hidden])")?.textContent`;
  d = await K.drag(K.row(mine)); await d.over(K.sec(S)); await d.drop();
  ok(await seen(`${PLACE} === "Sagebrush 2"`), "PC-own: (a chat of this browser's own in it)", [await P.ev(PLACE), await K.list()]);
  const NAMED = `/Sagebrush 2/.test(document.body.innerText)`, OUT = `document.querySelector("#signed-out")`;
  await K.signed(null);
  ok(await seen(`!!${OUT} && !!document.querySelector("#log .user") && !${NAMED} && document.readyState === "complete"`, 15_000) && await P.ev(`/Sagebrush 2/.test(localStorage.getItem("sb-projects-v1"))`), "PC-hidden: signed out elsewhere: no project's name is shown, and they're still kept here", await P.ev(`[${PLACE}, document.querySelector("#threads")?.innerText.slice(0, 300)]`).catch(String));
  await K.signed("acct-1");
  ok(await seen(`!${OUT} && ${PLACE} === "Sagebrush 2" && ${NAMED}`, 15_000), "…signed in again: they're back", await P.ev(PLACE));
});
