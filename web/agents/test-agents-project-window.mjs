// ci: web-hosts.1 order=68 runner=bun chrome
// A project's window, from its name in the chat list (page/project-page.ts), in headless Chrome with two hosts: who is in
// it, on which computer, and how each is, drawn in place as that changes; what it gives them and what it doesn't; its notes
// in Memory. The fold is the arrow's alone.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-project-window.mjs
import { rig, sleep, until } from "./projects-kit.mjs";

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
  ok(await are(["Relay tests @relay-tests on lite idle since …", "Upgrade the kernels @upgrade-the-kernels on big-server idle since …"]), "PW-who: its agents: what others call each, its computer, how it is", await rows());
  ok(await P.ev(`(() => { const d = ${D}.querySelector(".hp-details"), few = !/can write to each other/.test(${D}.innerText) && /Agents that work on one thing\\./.test(${D}.innerText); d.open = true; const t = d.innerText; d.open = false; return few && /can write to each other by their names, also from one host to another when the two work together/.test(t) && /as its word, never as yours/.test(t) && /on the host they were written on\\. They aren't copied to the others/.test(t) && /no files, terminals or commands of one host to agents on another/.test(t); })()`), "PW-says: what it gives them, and what it doesn't", await P.ev(`${D}.innerText`));
  await K.shot("a14-window");
  // (one comes in from elsewhere, one is renamed: in place)
  await P.ev(`(window.__row = ${D}.querySelector(".pp-row"), true)`);
  H1.messages.setAgent(loose, { handle: "tries", tags: [S] }); H1.chats.set(relay, { title: "Relay suites" });
  ok(await are(["Relay suites @relay-tests on lite idle since …", "Try something @tries on lite idle since …", "Upgrade the kernels @upgrade-the-kernels on big-server idle since …"]) && await P.ev(`window.__row.isConnected`), "PW-now: it changes while it's open, each line in its place", await rows());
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
  ok(await seen(`/messages/.test(${text(relay)}) && /wakes on messages/.test(${text(up)})`, 500), "PW-wakes: each is woken by messages, also one nobody named", await rows());
  const alarm = H2.watches.add(up, { kind: "time", in_minutes: 60, note: "Later" });
  ok(await seen(`/reminder/.test(${text(up)})`, 1800), "PW-reminder: an armed reminder appears while open", await rows());
  H2.watches.cancel(null, alarm.watch.id);
  ok(await seen(`!/reminder/.test(${text(up)})`, 1800), "PW-cancel: removing the last wake changes the line");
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

  // ---- the list's columns: each chat's place ends where the others' do, whether its agent works, waits, is pinned or has a
  // long name, in a wide panel and a narrow one, with the page larger and smaller; and so do the headings' counts
  await K.press(`${K.sec(S)} .tcaret`);
  const alone = K.chat(H1, "In no project"), idle = K.chat(H2, "Notes");
  H2.messages.setAgent(idle, { tags: [S] });
  H1.chats.set(relay, { title: "Relay suites with a name longer than the panel is wide" });
  H2.chats.send(up, { id: "goes-on", text: "cutoff" });
  await seen(`!!document.querySelector('${K.row(up)} .dot') && !!document.querySelector('${K.row(idle)} .tplace') && !!document.querySelector('${K.row(alone)}') && /longer/.test(document.querySelector('${K.row(relay)}').textContent)`, 15_000);
  await K.press(`.trow:has([data-thread="${idle}"]) .thread-more`); await K.item("Pin");
  await seen(`!!document.querySelector('.trow:has([data-thread="${idle}"]) .tpin')`);
  const COLUMNS = `(() => { const box = (e) => e.getBoundingClientRect(), rows = [...document.querySelectorAll("#threads .trow")].filter((r) => r.querySelector(".tplace"));
    return { ends: rows.map((r) => box(r.querySelector(".tplace")).right), dots: [...document.querySelectorAll("#threads .trow .dot")].map((d) => box(d).left - box(d.closest(".thread").querySelector(".tplace")).right), names: rows.map((r) => box(r.querySelector(".tname")).width), places: rows.map((r) => box(r.querySelector(".tplace")).width / box(r.querySelector(".thread")).width),
      over: rows.map((r) => box(r.querySelector(".tplace")).left - box(r.querySelector(".tname")).right), more: [...document.querySelectorAll("#threads .trow > .thread-more")].map((b) => box(b).right), wide: document.querySelector("#threads").scrollWidth <= document.querySelector("#threads").clientWidth }; })()`;
  const same = (l) => l.length > 1 && Math.max(...l) - Math.min(...l) < 0.6, seenAt = {}, side = (px) => P.ev(`(document.querySelector("nav.side").style.width = "${px || ""}" , true)`);
  for (const [zoom, panel] of [[1, ""], [1, "200px"], [1, "420px"], [0.8, ""], [1.25, ""], [1.5, ""]]) {
    await P.send("Emulation.setDeviceMetricsOverride", { width: Math.round(1400 / zoom), height: Math.round(900 / zoom), deviceScaleFactor: zoom, mobile: false }); await side(panel); await sleep(120);
    const c = await P.ev(COLUMNS);
    seenAt[`${zoom * 100}% ${panel}`] = { ...c, ok: c.ends.length === 4 && same(c.ends) && same(c.more) && c.dots.length >= 1 && c.dots.every((d) => d > 2 && d < 12) && c.names.every((n) => n > 24) && c.places.every((x) => x < 0.5) && c.over.every((x) => x >= 0) && c.wide };
  }
  ok(Object.values(seenAt).every((x) => x.ok), "PW-columns: the computers' names end in one column, with the dot or without, pinned or not, beside a long name, in a narrow panel and at 80 to 150 %", Object.fromEntries(Object.entries(seenAt).filter(([, x]) => !x.ok)));
  await P.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 2, mobile: false }); await side("");
  for (const [d, how] of [[false, "light"], [true, "dark"]]) { await K.dark(d); await K.shot(`columns-${how}`); await side("200px"); await K.shot(`columns-narrow-${how}`); await side(""); }
  await K.dark(false);
  for (const k of [S, `host:${K.idOf(H1)}`]) await K.press(`${K.sec(k)} .tcaret`);
  await seen(`document.querySelectorAll('#threads .tcaret[aria-expanded="false"]').length === 2`);
  const counts = await P.ev(`[...document.querySelectorAll("#threads .tcount")].map((e) => e.getBoundingClientRect().right)`);
  ok(counts.length >= 2 && same(counts), "PW-counts: how many chats each project and computer has, open or closed: under one another", counts);
  await K.shot("columns-counts");
  for (const k of [S, `host:${K.idOf(H1)}`]) await K.press(`${K.sec(k)} .tcaret`);

  // ---- a heading stays as it is, whatever its agents do: a long name, eleven of them, a wide panel and a narrow one, open
  // and closed; how many there are is in sight always
  const L = await K.project("A project with a name that is longer than the panel"), many = Array.from({ length: 11 }, (_, i) => K.chat(H1, `Agent number ${i + 1}`));
  for (const x of many) H1.messages.setAgent(x, { tags: [L] });
  await seen(`document.querySelector('${K.sec(L)} .tcount')?.textContent === "11"`, 15_000);
  const head = () => P.ev(`(() => { const h = document.querySelector('${K.sec(L)}'), box = (q) => { const r = h.querySelector(q).getBoundingClientRect(); return [r.left, r.right].map((x) => Math.round(x * 10) / 10); }, list = document.querySelector("#threads"), t = h.querySelector(".tcount"), r = t.getBoundingClientRect();
    return { at: { name: box(".thost-name"), count: box(".tcount"), add: box(".tnew-host") }, name: box(".thost-name")[1] - box(".thost-name")[0], says: [h.querySelector(".truns").textContent, t.textContent].join(" "), marks: h.querySelector(".tmarks")?.textContent ?? "", seen: r.right <= list.getBoundingClientRect().right && document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2) === t && list.scrollWidth <= list.clientWidth }; })()`);
  const four = async () => { const out = {}; for (const w of ["", "200px"]) { await side(w); for (const how of ["open", "closed"]) { await sleep(80); out[`${w || "wide"}, ${how}`] = await head(); if (how === "closed" || w) await K.shot(`heading-${w || "wide"}-${how}-${out[`${w || "wide"}, ${how}`].says.length > 3 ? "works" : "idle"}`); await K.press(`${K.sec(L)} .tcaret`); } } await side(""); return out; };
  const idles = await four();
  // (its first message comes with who else is in the project, before the words the stand-in goes by)
  H1.chats.send(many[3], { id: "w0", text: "Hello" }); await until(() => H1.chats.list().find((c) => c.id === many[3])?.last && !H1.chats.list().find((c) => c.id === many[3]).running, 15_000);
  H1.chats.send(many[3], { id: "w1", text: "cutoff" }); await H1.tools.call(many[5], "ask_person", { question: "Which port may it use?" });
  const began = await seen(`document.querySelector('${K.sec(L)} .truns')?.textContent === "1 of" && !!document.querySelector('${K.row(many[5])} .twait')`, 15_000);
  const work = await four(), all = [...Object.values(idles), ...Object.values(work)];
  ok(Object.keys(idles).every((k) => began && JSON.stringify(idles[k].at) === JSON.stringify(work[k].at) && idles[k].says === " 11" && work[k].says === "1 of 11") && work["wide, closed"].marks === "?" && idles["wide, closed"].marks === "", "PW-heading-still: an agent begins to work and another one waits: the heading's name, counts and buttons stay where they are, to the pixel", { began, runs: H1.chats.list().filter((c) => c.running).map((c) => c.title), idles, work });
  ok(all.every((x) => x.seen && x.name >= 24), "PW-heading-total: …and how many there are is in sight, beside a long name, in a narrow panel too", all.map((x) => [x.seen, x.name]));
  // (two wait and two stopped: their marks, over the end of the name, leave its beginning in sight at every width)
  const waits = H1.chats.times.waits; H1.chats.times.waits = [];
  for (const i of [6, 7]) {
    H1.chats.send(many[i], { id: `a${i}`, text: "Hello" }); await until(() => H1.chats.endsOf(many[i]).length && !H1.chats.isRunning(many[i]), 15_000);
    H1.chats.send(many[i], { id: `b${i}`, text: "do:odd The last" }); await seen(`!!document.querySelector('${K.row(many[i])} .tstop')`, 15_000);
  }
  await H1.tools.call(many[8], "ask_person", { question: "Which color?" }); await seen(`!!document.querySelector('${K.row(many[8])} .twait')`, 15_000);
  await K.press(`${K.sec(L)} .tcaret`); await seen(`document.querySelector('${K.sec(L)} .tmarks')?.textContent === "?2!2"`, 5000);
  const marked = await P.ev(`(() => { const h = document.querySelector('${K.sec(L)}'), side = document.querySelector("nav.side"), out = [];
    for (const w of [200, 208, 220, 240, 245, 246, 250, 272, 300]) { side.style.width = w + "px"; const n = h.querySelector(".thost-name").getBoundingClientRect(), m = h.querySelector(".tmarks > span").getBoundingClientRect(); out.push({ w, name: Math.round(m.left - n.left), says: h.querySelector(".tmarks").innerText.replace(/\\s/g, ""), tip: h.querySelector(".tmarks .twait").title }); }
    side.style.width = "200px"; return out; })()`);
  await K.shot("heading-200px-marks");
  ok(marked.every((x) => x.name >= 20 && x.tip === "2 chats wait for you, 2 chats stopped") && marked[0].says === "?" && marked.at(-1).says === "?2!2", "PW-heading-marks: two agents wait and two stopped, in a closed project: the name's beginning stays in sight, at every width of the panel", marked);
  await side(""); await K.press(`${K.sec(L)} .tcaret`); H1.chats.times.waits = waits;
  await K.size(1400, 900); await P.ev(`(document.querySelector("nav.side").removeAttribute("style"), true)`);

  // ---- a wake-up that comes as an agent works waits for its turn's end: said so on its line, as an ordinary thing; what
  // does hold one is said as that, in the left list's words too
  await name(S); await are(["x"], 300);
  H1.chats.send(relay, { id: "count", text: "slower Count" });
  await seen(`/running since/.test(${text(relay)})`, 3000);
  H1.watches.add(relay, { kind: "time", in_minutes: 0, note: "Look" }); H1.watches.tick();
  const lineOf = () => P.ev(`(() => { const e = ${one(relay)}.querySelector(".pp-line"), row = document.querySelector('#threads .thread[data-thread="${relay}"]'); row.onfocus(); return { words: e.textContent.trim(), holds: e.classList.contains("holds"), plain: getComputedStyle(e).color === getComputedStyle(${one(relay)}.querySelector(".pp-wake")).color, tip: row.title.split("\\n").includes(e.textContent.trim()) }; })()`);
  await seen(`/update came/.test(${text(relay)})`, 3000);
  const calm = await lineOf();
  ok(calm.words === "1 update came. relay-tests sees it when this turn ends." && !calm.holds && calm.plain && calm.tip, "PW-wait: what comes during a turn waits for its end: said calmly", calm);
  await K.shot("wait-light"); await K.dark(true); await K.shot("wait-dark"); await K.dark(false);
  H1.watches.setPaused(true); await seen(`/are paused/.test(${text(relay)})`, 3000);
  const held = await lineOf();
  ok(held.words === "Wake-ups are paused on lite. 1 update waits until you resume." && held.holds && !held.plain && held.tip, "PW-held: paused by the person: said as what holds it", held);
  await K.shot("held-light"); await K.dark(true); await K.shot("held-dark"); await K.dark(false);
  H1.watches.setPaused(false);
  await until(() => !H1.watches.held().length && !H1.chats.isRunning(relay), 15_000);
  await P.ev(`(${D}.close(), true)`);

  // ---- a name for messages: changed in the window; beside a title that says otherwise in the list, whose row stays as high
  {
    const it = `${D}.querySelector('.pp-item:has([data-agent="${relay}"])')`, high = (sel) => P.ev(`document.querySelector('${sel}').getBoundingClientRect().height`), nameIn = (v) => P.ev(`(() => { const i = ${it}.querySelector(".pp-naming input"); i.value = ${JSON.stringify(v)}; ${it}.querySelector(".pp-naming .primary").click(); return true; })()`);
    H1.chats.set(relay, { title: "Relay tests" }); await seen(`!document.querySelector('${K.row(relay)} .tas') && document.querySelector('${K.row(relay)}').textContent.includes("Relay tests")`);
    const plain = await high(K.row(relay));
    await name(S); await are(["x"], 300);
    const rowHigh = await P.ev(`${it}.getBoundingClientRect().height`);
    await P.ev(`(${it}.querySelector(".pp-edit").click(), true)`);
    ok(await P.ev(`${it}.querySelector(".pp-naming input").value === "relay-tests" && ${it}.getBoundingClientRect().height === ${rowHigh}`), "PW-name: an agent's name can be changed in its row, which stays as high");
    await nameIn("tries");
    ok(await seen(`/@tries already there/.test(${it}.querySelector(".pp-naming small")?.textContent ?? "")`), "PW-name-taken: one another there has: said in the row, and it stays open", await P.ev(`${it}.innerText`));
    await nameIn("relay");
    ok(await seen(`!${it}.querySelector(".pp-naming") && / @relay/.test(${it}.querySelector(".pp-as").textContent)`) && H1.messages.directory().find((a) => a.conversation === relay).handle === "relay", "PW-name-saved: it's so on its computer, and in the row", await rows());
    await P.ev(`(${D}.close(), true)`);
    ok(await seen(`document.querySelector('${K.row(relay)} .tas')?.textContent === "@relay"`) && (await high(K.row(relay))) === plain, "PW-beside: the list says @relay beside the title Relay tests, in a row as high as before", [plain, await high(K.row(relay))]);
    H1.messages.setAgent(relay, { handle: "relay-tests" });
    ok(await seen(`!document.querySelector('${K.row(relay)} .tas')`), "PW-one: a name that is the title isn't said twice");
    await K.press(`.trow:has([data-thread="${relay}"]) .thread-more`); await K.item("Rename");
    await seen(`!!document.querySelector("#threads .trow input")`);
    await P.ev(`(() => { const i = document.querySelector("#threads .trow input"); i.value = "Night runs"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()`);
    ok(await seen(`/Other agents still write to it as @relay-tests/.test(document.querySelector("#toast").innerText) && document.querySelector('${K.row(relay)} .tas')?.textContent === "@relay-tests"`) && H1.chats.list().find((c) => c.id === relay).title === "Night runs" && H1.messages.directory().find((a) => a.conversation === relay).handle === "relay-tests", "PW-retitled: a new title: the name others write to stays, and that's said, with a way to change it", [await K.said(), H1.chats.list().find((c) => c.id === relay).title]);
    H1.chats.set(relay, { title: "Relay suites" });
  }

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
  // (open to begin with, however the rows before left it)
  if (!(await P.ev(`document.querySelector('${K.sec(S)} .tcaret').getAttribute("aria-expanded") === "true"`))) await K.press(`${K.sec(S)} .tcaret`);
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
  ok(await seen(`${ROWS}.some((t) => t.startsWith("Upgrade the kernels") && / offline, last active …$/.test(t))`, 30_000), "PW-away: its computer isn't connected: that is said, and when it was last active", await rows());
  await K.size(390, 800, true); await K.shot("a14-narrow");
  ok(await P.ev(`${D}.scrollWidth <= ${D}.clientWidth + 1`), "PW-narrow: on a phone nothing in it is wider than it");
});
