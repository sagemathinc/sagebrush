// ci: web-hosts.1 order=66 runner=bun chrome
// Where a new agent runs (page/host-agents.ts newChatMenu, page/host-state.ts), in headless Chrome with two hosts: how each
// computer is, in a word and a dot, under its name, which is there in full; the ones that can be used first; it changes while the list is open,
// and nothing in it moves; one that's off can be chosen, and the list says what that means. The same word in the window
// that clones an agent.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-new-where.mjs
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-new-where", async (K) => {
  const { ok, P, H1, H2, seen } = K;
  const one = K.chat(H1, "Relay tests");
  await K.pair(H1); await K.pair(H2);
  await P.until(`!!document.querySelector('${K.row(one)}')`, 20_000);
  /** The list: each row's name, how its computer is (with the dot's own class), and the line under it ("New project…", where the page has it, isn't this suite's). */
  const ROWS = `[...document.querySelectorAll(".new-menu button")].filter((b) => b.querySelector("b").textContent !== "New project…").map((b) => { const s = b.querySelector(".host-state"); return [b.querySelector("b").textContent, s ? s.textContent + "/" + s.querySelector(".conn").className.slice(5) : "", s ? b.lastElementChild.textContent : ""].join("|"); })`;
  const rows = () => P.ev(ROWS), are = (want, ms) => seen(`JSON.stringify(${ROWS}) === ${JSON.stringify(JSON.stringify(want))}`, ms);
  const tops = () => P.ev(`[...document.querySelectorAll(".new-menu button")].map((b) => Math.round(b.getBoundingClientRect().top) + " " + Math.round(b.getBoundingClientRect().height)).join()`);
  const USE = "Claude Code or Codex", LATER = "Write now, send once it's back", REST = ["In this browser||", "Import an agent…||", "Connect a computer…||"];
  await K.press("#new");
  ok(await are([`On big-server|online/on|${USE}`, `On lite|online/on|${USE}`, ...REST]), "NW-online: each computer says that it's online, in a word and a dot", await rows());
  await K.shot("a4-online");

  // ---- one goes off while the list is open
  const was = await tops(), port = H2.transport.loopbackPort;
  await K.stop(H2);
  ok(await are([`On big-server|offline/off|${LATER}`, `On lite|online/on|${USE}`, ...REST], 30_000), "NW-changes: one goes off while the list is open: it says so there, and what choosing it means", await rows());
  ok((await tops()) === was, "NW-still: …and nothing in the list moves", [was, await tops()]);
  // (it's tried again every second or two: that isn't said each time)
  const words = await P.ev(`new Promise((r) => { const s = new Set(), t = setInterval(() => s.add(document.querySelector(".new-menu .host-state").textContent), 20); setTimeout(() => { clearInterval(t); r([...s].join()); }, 6000); })`);
  ok(words === "offline", "NW-calm: …it stays offline while it's tried again and again", words);
  await P.ev(`(document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`);
  await P.until(`!document.querySelector(".new-menu")`);
  await K.press("#new");
  ok(await are([`On lite|online/on|${USE}`, "In this browser||", `On big-server|offline/off|${LATER}`, "Import an agent…||", "Connect a computer…||"]), "NW-first: opened again: what can be used comes first", await rows());
  ok(await P.ev(`[...document.querySelectorAll(".new-menu button")].find((b) => b.textContent.startsWith("On big-server")).innerText.includes("offline")`), "NW-said: the word is part of the row's own name, for a screen reader");
  await K.shot("a4-offline"); await K.dark(true); await K.shot("a4-offline-dark"); await K.dark(false);

  // ---- chosen all the same
  await K.item("On big-server");
  ok(await seen(`/on big-server: (not connected|connecting…)/.test(document.querySelector("#who")?.innerText ?? "")`), "NW-chosen: one that's off can be chosen: the new chat is there, and says it isn't connected", await P.ev(`document.querySelector("#who")?.innerText`));
  await K.press("#new");
  await P.until(`document.querySelector(".new-menu .host-state")`);
  const H3 = K.start("big-server", port);
  ok(await seen(`${ROWS}.includes(${JSON.stringify(`On big-server|online/on|${USE}`)})`, 30_000), "NW-back: it's back while the list is open: online again", await rows());
  await P.ev(`(document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`);

  // ---- opened and closed again and again, the connections as they are: nothing of a closed list is kept
  for (const [how, close] of [["a press elsewhere", `document.querySelector("#log").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))`], ["Escape", `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`], ["＋ New chat again", `document.querySelector("#new").click()`]]) {
    await P.ev(`(window.menus = [], true)`);
    for (let i = 0; i < 20; i++) {
      await K.press("#new"); await P.until(`document.querySelector(".new-menu .host-state")`);
      await P.ev(`(window.menus.push(new WeakRef(document.querySelector(".new-menu"))), ${close}, true)`);
      await P.until(`!document.querySelector(".new-menu")`);
    }
    let kept = -1;
    for (let i = 0; i < 10 && kept; i++) { await sleep(300); await P.send("HeapProfiler.collectGarbage"); kept = await P.ev(`window.menus.filter((m) => m.deref()).length`); }
    ok(kept === 0, `NW-let-go: 20 lists opened, and closed by ${how}, while the connections stay as they are: none is kept in memory`, kept);
  }

  // ---- a narrow window
  await K.size(390, 800, true);
  await P.ev(`(document.body.classList.add("nav-open"), true)`);
  await K.press("#new"); await P.until(`document.querySelector(".new-menu")`);
  ok(await P.ev(`[...document.querySelectorAll(".new-menu, .new-menu *")].every((e) => e.getBoundingClientRect().right <= innerWidth && e.getBoundingClientRect().left >= 0)`), "NW-narrow: on a phone it's all in sight");
  await K.shot("a4-narrow");
  await P.ev(`(document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), document.body.classList.remove("nav-open"), true)`);
  await K.size(1280, 900);

  // ---- the clone window
  await P.ev(`(document.querySelector('${K.row(one)}').parentElement.querySelector(".thread-more").click(), true)`); await K.item("Clone…");
  const C = `document.querySelector("dialog.host-chat-dlg[open] .muted")`;
  ok(await seen(`${C}?.textContent === "A new chat on lite (online) with the same agent, model and folder, and none of the messages."`), "NW-clone: the window that clones an agent says it too", await P.ev(`${C}?.textContent`));
  await K.stop(H1);
  ok(await seen(`${C}.textContent.includes("lite (offline)")`, 30_000), "NW-clone-off: …and that the computer went off", await P.ev(`${C}?.textContent`));
  await H3.stop();

  // ---- two whose long names differ only at the end: each is there in full, here and on a phone
  const NAMES = [1, 2].map((n) => `the-computer-in-the-machine-room-downstairs-${n}`), more = NAMES.map((n) => K.start(n));
  for (const H of more) await K.pair(H);
  const FULL = `[...document.querySelectorAll(".new-menu .on-host")].filter((b) => /downstairs/.test(b.textContent)).map((b) => { const n = b.querySelector("b"), g = document.createRange(), box = b.getBoundingClientRect(); g.selectNodeContents(n); const last = document.createRange(), t = n.firstChild; last.setStart(t, t.length - 1); last.setEnd(t, t.length); const r = last.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { name: n.textContent, title: b.title, whole: n.scrollWidth <= n.clientWidth && [...g.getClientRects()].every((x) => x.left >= box.left && x.right <= box.right && x.top >= box.top && x.bottom <= box.bottom), end: at === n }; })`;
  for (const [w, h, phone] of [[1280, 900, false], [390, 800, true]]) {
    await K.size(w, h, phone); await P.ev(`(document.body.classList.toggle("nav-open", ${phone}), true)`);
    await K.press("#new"); await P.until(`document.querySelectorAll(".new-menu .on-host").length >= 4`);
    const its = await P.ev(FULL);
    ok(its.length === 2 && its.every((x, i) => x.name === `On ${NAMES[i]}` && x.title === NAMES[i] && x.whole && x.end), `NW-names-${w}: names that differ only at the end are told apart: whole in the list, and in its tooltip`, its);
    await K.shot(`a4-names-${w}`);
    await P.ev(`(document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`);
  }
  // (a low window: the list is taller than it, and its last choice is reached all the same)
  await K.size(844, 390); await P.ev(`(() => { const c = document.body.classList; c.remove("nav-open"); const r = document.querySelector("#new").getBoundingClientRect(); if (!r.width || r.right <= 0) c.add("nav-open"); })()`);
  await K.press("#new"); await P.until(`document.querySelectorAll(".new-menu .on-host").length >= 4`);
  const low = await P.ev(`(() => { const m = document.querySelector(".new-menu"), r = m.getBoundingClientRect(), b = [...m.querySelectorAll("button")], whole = b.every((x) => x.scrollHeight <= x.clientHeight + 1); m.scrollTop = 1e6; const l = b.at(-1).getBoundingClientRect(), at = document.elementFromPoint(l.left + l.width / 2, l.top + l.height / 2); return { over: m.scrollHeight > m.clientHeight, inside: r.top >= 0 && r.bottom <= innerHeight, whole, last: b.at(-1).textContent, hit: b.at(-1).contains(at) }; })()`);
  ok(low.over && low.inside && low.whole && low.last === "Connect a computer…" && low.hit, "NW-low: in a low window the list is within it and scrolls to its last choice, no row squeezed", low);
  await K.shot("a4-low");
  for (const H of more) await H.stop();
});
