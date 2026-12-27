// ci: web-hosts.1 order=68 runner=bun chrome
// A project's window, from its name in the chat list (page/project-page.ts), in headless Chrome with two hosts: who is in
// it, on which computer, and how each is, drawn in place as that changes; what it gives them and what it doesn't; its notes
// in Memory. The fold is the arrow's alone.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-project-window.mjs
import { rig, until } from "./projects-kit.mjs";

await rig("agents-project-window", async (K) => {
  const { ok, P, H1, H2, seen } = K;
  const relay = K.chat(H1, "Relay tests"), up = K.chat(H2, "Upgrade the kernels"), loose = K.chat(H1, "Try something");
  await K.pair(H1); await K.pair(H2);
  const S = await K.project("Sagebrush"), C = await K.project("CoCalc");
  H1.messages.setAgent(relay, { handle: "relay-tests", tags: [S] }); H2.messages.setAgent(up, { tags: [S] });
  await K.has("Sagebrush", ["Relay tests", "Upgrade the kernels"]);
  const D = `document.querySelector("dialog.project-page[open]")`, shut = () => seen(`!${D}`), name = (id) => P.ev(`(document.querySelector('${K.sec(id)} .thost-name').click(), true)`);
  /** each agent's line, as it's read out */
  const ROWS = `[...document.querySelectorAll("dialog.project-page[open] .pp-row")].map((b) => [...b.children].slice(0,4).map(e => e.textContent).join("").replace(/ idle since .*/, " idle since …").replace(/ last active .*/, " last active …"))`, rows = () => P.ev(ROWS), are = (want, ms) => seen(`JSON.stringify([...${ROWS}].sort()) === ${JSON.stringify(JSON.stringify([...want].sort()))}`, ms);

  // A chat can write to a second project without a second row in the sidebar.
  H1.messages.setAgent(loose, { handle: "tries", tags: [S, C] });
  await P.until(`${K.LIST}.some(l => l[0] === "Sagebrush" && l.includes("Try something"))`);
  await K.press(`${K.sec(C)} .thread-more`);
  ok(await P.ev(`!document.querySelector(".tmenu .danger")`), "PW-secondary: a project with an agent listed elsewhere cannot be removed");
  await K.item("About");
  await P.ev(`(${D}.close(), true)`);
  H1.messages.setAgent(loose, { tags: [] });
  await K.has("Sagebrush", ["Relay tests", "Upgrade the kernels"]);

  await name(S);
  ok(await seen(`${D}?.querySelector("h3").textContent === "Sagebrush"`) && await K.has("Sagebrush", ["Relay tests", "Upgrade the kernels"]), "PW-open: a project's name opens its window; its chats stay as they are in the list");
  ok(await are(["Relay tests @relay-tests on lite idle since …", "Upgrade the kernels no name yet on big-server idle since …"]), "PW-who: its agents: what others call each, its computer, how it is", await rows());
  ok(await P.ev(`(() => { const t = ${D}.innerText; return /can write to each other, also from one computer to another when the two work together/.test(t) && /as its word, never as yours/.test(t) && /on the computer they were written on\\. They aren't copied to the others/.test(t) && /no files, terminals or commands of one computer to agents on another/.test(t); })()`), "PW-says: what it gives them, and what it doesn't", await P.ev(`${D}.innerText`));
  await K.shot("a14-window");
  // (one comes in from elsewhere, one is renamed: in place)
  await P.ev(`(window.__row = ${D}.querySelector(".pp-row"), true)`);
  H1.messages.setAgent(loose, { handle: "tries", tags: [S] }); H1.chats.set(relay, { title: "Relay suites" });
  ok(await are(["Relay suites @relay-tests on lite idle since …", "Try something @tries on lite idle since …", "Upgrade the kernels no name yet on big-server idle since …"]) && await P.ev(`window.__row.isConnected`), "PW-now: it changes while it's open, each line in its place", await rows());
  await P.ev(`(${D}.querySelector(".hp-details").open = true, true)`);
  ok(await seen(`/lite and big-server don't work together now|big-server and lite don't work together now/.test(${D}.innerText)`), "PW-apart: Details: which of its computers don't work together", await P.ev(`${D}.querySelector(".hp-details").innerText`));
  await K.shot("a14-details");

  // Keep the same row under the pointer, even while its turn starts and finishes.
  const one = (id) => `${D}.querySelector('.pp-row[data-agent="${id}"]')`, text = (id) => `${one(id)}.textContent`;
  await P.ev(`(${D}.querySelector(".hp-details").open = false, true)`);
  const pos = await P.ev(`${one(relay)}.getBoundingClientRect().top`);
  H1.chats.send(relay, { id: "check", text: "slow Check the relay\nSecond line" });
  ok(await seen(`/running since/.test(${text(relay)})`, 3000), "PW-run: when this turn started", await rows());
  ok(await seen(`/idle since/.test(${text(relay)}) && /stub reply to:/.test(${text(relay)}) && !/Second line/.test(${text(relay)})`, 3000), "PW-idle: time and just the first line of the reply", await rows());
  ok(await P.ev(`${one(relay)}.getBoundingClientRect().top === ${pos} && window.__row.isConnected`), "PW-still: the agent stays put");
  ok(await seen(`/messages/.test(${text(relay)}) && /nothing wakes it: write to it/.test(${text(up)})`, 500), "PW-wakes: a named peer and an agent with no wake source", await rows());
  const alarm = H2.watches.add(up, { kind: "time", in_minutes: 60, note: "Later" });
  ok(await seen(`/reminder/.test(${text(up)})`, 1800), "PW-reminder: an armed reminder appears while open", await rows());
  H2.watches.cancel(null, alarm.watch.id);
  ok(await seen(`/nothing wakes it/.test(${text(up)})`, 1800), "PW-cancel: removing the last wake changes the line");
  H1.chats.ask(loose, [{ text: "Which tests should I run?" }]);
  H2.chats.send(up, { id: "build", text: "slower Rebuild" });
  ok(await seen(`/waiting for you/.test(${text(loose)}) && /Which tests/.test(${text(loose)}) && /running since/.test(${text(up)})`, 1700), "PW-ask: what needs an answer", await rows());
  ok(await P.ev(`["${up}", "${relay}", "${loose}"].every(id => {
    const row = ${D}.querySelector('[data-agent="' + id + '"]'), tip = document.querySelector('#threads .thread[data-thread="' + id + '"]').title;
    return !!row.title && tip.endsWith(row.title);
  })`), "PW-tip: running, idle and waiting rows have the same words in the left panel");
  await P.ev(`(${D}.querySelector(".hp-details").open = true, true)`);
  await P.until(`${D}.querySelector(".hp-details").innerText.includes("big-server")`);
  H2.messages.setAgent(up, { tags: [] });
  ok(await seen(`${D}.querySelector(".hp-details").innerText.includes("all on lite")`, 2500), "PW-computers: Details follows the last agent on a computer out of the project");
  H2.messages.setAgent(up, { tags: [S] });
  await P.until(`!!${D}.querySelector('[data-agent="${up}"]')`);
  await P.ev(`(${D}.querySelector(".hp-details").open = false, true)`);
  await K.dark(false); await K.shot("project-light"); await K.dark(true); await K.shot("project-dark"); await K.dark(false);
  await P.ev(`(${one(loose)}.click(), true)`);
  ok(await seen(`document.querySelector('#ask-drawer:not([hidden]) .ask-q')?.textContent.includes("Which tests")`, 2500), "PW-answer: press to go to the question");
  await name(S); await P.until(`!!${D}`);

  // ---- to its notes, and a new chat
  await P.ev(`(async () => { ${D}.close(); return true; })()`);
  H1.memory.write({ kind: "fact", description: "The relay's port", body: "It is 8765.", scope: `group:${S}` }, { by: "agent", conversation: relay }); H1.memory.write({ kind: "fact", description: "Of lite alone", body: "Another.", scope: "host" }, { by: "agent", conversation: relay });
  await name(S); await P.until(`!!${D}`);
  await P.ev(`([...${D}.querySelectorAll("button")].find((b) => b.textContent === "Notes").click(), true)`);
  ok(await seen(`/Only what is for project Sagebrush/.test(document.body.innerText) && /The relay's port/.test(document.body.innerText) && !/Of lite alone/.test(document.body.innerText)`), "PW-notes: Notes: Memory, with only this project's", await P.ev(`document.body.innerText.slice(0, 1500)`));
  await K.shot("a14-notes");
  await P.ev(`([...document.querySelectorAll("button")].find((b) => b.textContent === "Show all notes").click(), true)`);
  ok(await seen(`/Of lite alone/.test(document.body.innerText)`), "…and all of them again, with a press");
  await P.ev(`(document.querySelector('[aria-label="Close"]')?.click(), true)`);

  // ---- empty; folded by its arrow; opened from the ⋯ too
  const key = async (key, windowsVirtualKeyCode, modifiers = 0) => {
    for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode, modifiers });
  };
  await K.press(`${K.sec(C)} .thread-more`); await K.item("About");
  ok(await seen(`/^No agents yet/.test(${D}?.querySelector(".muted").innerText ?? "")`), "PW-empty: one with nobody in it says how they come there, and its ⋯ opens the window too");
  await key("Escape", 27); await shut();
  ok(await seen(`document.activeElement.matches('${K.sec(C)} .thread-more')`, 1000), "PW-return: Escape from About returns to the project's menu button");
  for (const button of [`${K.sec(C)} .thread-more`, `${K.row(relay)} ~ .thread-more`]) {
    await K.press(button);
    await key("Tab", 9, 8);
    ok(await P.ev(`!document.querySelector(".tmenu")`), "PW-tab: Shift+Tab leaves the menu and closes it", button);
  }
  // A chat arrives after the menu opened, before Remove is pressed.
  await K.press(`${K.sec(C)} .thread-more`);
  H2.messages.setAgent(up, { tags: [C] });
  await P.until(`${K.LIST}.some(l => l[0] === "CoCalc" && l.includes("Upgrade the kernels"))`);
  await K.item("Remove");
  ok(await seen(`/has agents/.test(document.querySelector("#toast").innerText)`, 2000) && !K.names(H2).find(p => p.id === C)?.gone, "PW-arrived: Remove explains why the newly occupied project stays");
  H2.messages.setAgent(up, { tags: [S] });
  await K.has("CoCalc", []);
  await K.press(`${K.sec(S)} .tcaret`);
  ok(await K.has("Sagebrush", []) && !(await P.ev(`!!${D}`)), "PW-fold: the arrow folds it, and opens nothing");

  // ---- an agent's line is the way to its chat; one that isn't connected says so
  await name(S); await are(["x"], 300);
  await P.ev(`(${D}.querySelector('.pp-row[data-agent="${relay}"]').click(), true)`);
  ok(await shut() && await seen(`document.querySelector('${K.row(relay)}')?.classList.contains("on") || document.title.startsWith("Relay suites")`), "PW-go: a press on an agent shows its chat", await P.ev(`document.title`));
  // The project was saved on both hosts, but the browser cannot cache its name.
  const full = (key) => P.ev(`(() => {
    const put = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k, v) { if (k === ${JSON.stringify(key)}) throw new DOMException("Full", "QuotaExceededError"); return put.call(this, k, v); };
    window.restoreStorage = () => { Storage.prototype.setItem = put; };
    return true;
  })()`);
  await full("sb-projects-v1");
  const extra = await K.project("Extra");
  ok(await seen(`document.querySelector('${K.sec(extra)} .thost-name')?.textContent === "Extra"`, 2000), "PW-no-cache: a saved project appears even when its name cannot be cached");
  await P.ev("window.restoreStorage()");
  await K.press(`${K.sec(S)} .tcaret`);
  await P.until(`document.querySelector('${K.sec(S)} .tcaret').getAttribute("aria-expanded") === "true"`);
  await full("sb-side-folded");
  await K.press(`${K.sec(S)} .tcaret`);
  ok(await K.has("Sagebrush", [], 1500), "PW-full-fold: even with storage full a project can be folded");
  await P.ev("window.restoreStorage()");
  await full("sb-side-order");
  await P.ev(`(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData("text/sb-section", "project:${S}");
    document.querySelector('${K.sec(C)}').dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
    return true;
  })()`);
  ok(await P.ev(`${K.LIST}.findIndex(l => l[0] === "Sagebrush") < ${K.LIST}.findIndex(l => l[0] === "CoCalc")`), "PW-full-order: a dropped section moves even if the order cannot be saved");
  await P.ev("window.restoreStorage()");
  await K.stop(H2);
  await name(S);
  ok(await seen(`${ROWS}.some((t) => t.startsWith("Upgrade the kernels") && / not connected, last active …$/.test(t))`, 30_000), "PW-away: its computer isn't connected: that is said, and when it was last active", await rows());
  await K.size(390, 800, true); await K.shot("a14-narrow");
  ok(await P.ev(`${D}.scrollWidth <= ${D}.clientWidth + 1`), "PW-narrow: on a phone nothing in it is wider than it");
});
