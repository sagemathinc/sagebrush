// ci: web-hosts.1 order=61 runner=bun chrome
// Recent chats on Home, in Chrome. Hold the script over a reload, then take a computer away.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-home-recent.mjs
import { rig, until } from "./projects-kit.mjs";

await rig("agents-home-recent", async (K) => {
  const { P, B, H1, H2, ok, seen, press, origin } = K;
  const rows = '[...document.querySelectorAll("#home-recent button")]';
  const names = rows + '.map(b => b.querySelector("b").textContent).join("|")';
  const top = 'document.querySelector("#home .start").getBoundingClientRect().top';
  const home = origin + "/agents/?home";
  await K.size(1280, 900);
  await P.navigate(home);
  await P.until('document.body.classList.contains("home-empty")');
  const before = await P.ev(top);
  const chat = (id, title, age) => ({ id, title, named: true, entries: [{ kind: "user", mode: "sent", id: id + "-q", text: "My question", time: Date.now() - age * 60000 }], artifacts: [], applied_seq: 0 });
  const mine = chat("mine", "A walk on the unit circle", 21), old = chat("old", "Old notes", 83);
  mine.entries = Array.from({ length: 40 }, (_, i) => ({ ...mine.entries[0], id: "note-" + i, text: "My question " + i }));
  await P.open(origin + "/robots.txt");
  await P.until('location.pathname === "/robots.txt"');
  await P.ev(`(async () => {
    const db = await new Promise(r => { const q = indexedDB.open("sagebrush-agents-chats"); q.onsuccess = () => r(q.result); });
    const tx = db.transaction("threads", "readwrite");
    const threads = ${JSON.stringify([mine, { ...old, pinned: true }])};
    localStorage.setItem("sagebrush-agents-index-v1", JSON.stringify({ current: "old", threads: threads.map(({ id, title, pinned }) => ({ id, title, pinned })) }));
    for (const t of threads) tx.objectStore("threads").put({ id: t.id, rev: 1, at: 1, json: JSON.stringify(t) });
    await new Promise(r => tx.oncomplete = r); db.close();
  })()`);
  await P.navigate(home);
  await P.until('document.querySelector("#threads [data-thread=mine]") !== null');
  ok(await P.ev(`${names} === "A walk on the unit circle|Old notes" && ${top} === ${before} && getComputedStyle(document.querySelector("#home .ltag")).visibility === "hidden"`), "the latest first despite a pin, in the introduction's place, the buttons unmoved", await P.ev(names));
  await seen('JSON.parse(localStorage.getItem("sb-first-paint-v1"))?.recent?.[0]?.[0] === "mine" && localStorage.getItem("sagebrush-agents-index-v1")?.includes("mine")', 3000);
  const hold = (m) => { if (m.sessionId === P.sessionId && m.method === "Fetch.requestPaused") pending.push(m.params.requestId); };
  const pending = [];
  B.handlers.add(hold);
  await P.send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/agents*.js*" }] });
  await P.send("Page.reload", { ignoreCache: true });
  await until(() => pending.length);
  await P.until('!!document.querySelector("#first-note")');
  const early = await P.ev(`[${names}, ${top}]`);
  await P.ev(`${rows}[0]?.click()`);
  await P.send("Fetch.disable"); B.handlers.delete(hold);
  ok(early[0].startsWith(mine.title) && early[1] === before && await seen('location.search.includes("chat=mine") && document.querySelector("#log").innerText.includes("My question")'), "before the page script arrives the chat is there, and a press opens it", early);

  const offset = 'document.querySelector("#log").scrollTop';
  await seen('window.__sbFirst.done && document.querySelector("#log").scrollHeight > 1000', 2500);
  await P.ev(`(document.querySelector("#log").dispatchEvent(new WheelEvent("wheel")), ${offset} = 360)`);
  await press("#brand"); await seen('document.body.classList.contains("home-empty")');
  await P.ev(`${rows}[0]?.click()`);
  ok(await seen(`!document.body.classList.contains("file-main") && Math.abs(${offset} - 360) < 2`, 2000), "back from Home at the same line of a long chat");

  const a = K.chat(H1, "Heat flow on a plate"), b = K.chat(H2, "Contour plots");
  await K.pair(H1); await K.pair(H2);
  const project = await K.project("Examples");
  H1.messages.setAgent(a, { handle: "heat", tags: [project] });
  H2.chats.send(b, { id: "plot", text: "Plot the contours" });
  await until(() => !H2.chats.isRunning(b));
  H1.chats.send(a, { id: "heat", text: "Find the temperature" });
  await until(() => !H1.chats.isRunning(a));
  await K.open();
  await press("#brand");
  const three = '"Heat flow on a plate|Contour plots|A walk on the unit circle"';
  ok(await seen(`${names} === ${three}`, 3000) && await P.ev(`${rows}.map(b => b.querySelector("small").textContent).join() === "lite,big-server,This browser" && ${rows}.every(b => b.querySelector(".ask-ago")?.innerText)`), "three across computers and a project, each with where and when", await P.ev(names));
  // While the site checks the account, only the browser's row can be named.
  await seen('JSON.parse(localStorage.getItem("sb-first-paint-v1"))?.recent?.filter(x => x === null).length === 2', 2000);
  const y = rows + '.find(b => b.innerText.includes("unit circle"))?.getBoundingClientRect().top';
  const at = await P.ev(y);
  pending.length = 0; B.handlers.add(hold);
  await P.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/share/me*" }] });
  await P.send("Page.reload", { ignoreCache: true });
  await until(() => pending.length);
  await seen('document.body.classList.contains("hosts-ask")', 2000);
  const waiting = await P.ev(`[${names}, ${y}, document.body.classList.contains("hosts-ask")]`);
  await P.send("Fetch.disable"); B.handlers.delete(hold);
  ok(await seen(`${names} === ${three} && ${y} === ${at}`, 4000) && waiting[2] && waiting[0] === mine.title && waiting[1] === at, "while the account is checked the browser chat stays in place, the computers unnamed", waiting);
  for (const font of ["system", "dejavu"]) {
    if (font === "dejavu") await P.ev('document.body.style.fontFamily = "DejaVu Sans"');
    for (const w of [1280, 390, 320]) {
      await K.size(w, w === 320 ? 720 : 900);
      const fits = await P.ev(`(() => {
        const h = document.querySelector("#home"), y = ${top}, rows = ${rows};
        const nav = document.querySelector("#home-recent");
        if (!nav || rows.length !== 3) return false;
        nav.hidden = true; const was = ${top}; nav.hidden = false;
        return y === was && h.scrollWidth <= h.clientWidth && rows.every(b => b.offsetHeight >= 30 && b.scrollHeight <= b.clientHeight + 1);
      })()`);
      ok(fits, `${font} ${w}: the rows fit and the start buttons stay put`);
      await K.shot(font + "-" + w);
    }
  }
  await K.size(390, 840);
  await H2.tools.call(b, "ask_person", { question: "Which colours should I use?" });
  H1.chats.send(a, { id: "heat-2", text: "Change the boundary" });
  await until(() => !H1.chats.isRunning(a));
  const dot = 'getComputedStyle(document.querySelector("#home-side"), "::after")';
  await seen('document.body.classList.contains("asks-wait")');
  ok(await P.ev(`${dot}.width === "8px" && ${dot}.backgroundColor === "rgb(180, 83, 9)" && document.querySelector("#home-side").offsetWidth > 0`), "an orange dot on the phone's Home list button");
  ok(await seen(`${rows}[0]?.querySelector("b").textContent === "Contour plots" && ${rows}[0]?.innerText.includes("Waiting for you") && ${rows}.length === 3`, 2000), "the older chat that waits comes first, once", await P.ev(names));
  await K.shot("waiting-390");
  await P.ev(`${rows}[0]?.click()`);
  ok(await seen('document.querySelector("#ask-drawer")?.innerText.includes("Which colours") && !document.querySelector("#ask-drawer").hidden', 2000), "one press opens the question");
  await press("#brand");
  await K.size(1280, 900);
  await press(K.row(a)); await P.until('document.querySelector("#log").innerText.includes("Find the temperature")');
  await press("#brand");
  await K.stop(H1);
  await K.open();
  await press("#brand");
  await seen(`${names}.includes("Heat flow")`, 2500);
  await P.ev(`${rows}.find(b => b.innerText.includes("Heat flow"))?.click()`);
  ok(await seen(`location.search.includes("chat=${a}") && document.querySelector("#log").innerText.includes("Find the temperature")`, 3000), "a computer away after a reload, its chat opens with the words kept here");
  await press("#brand");
  H2.chats.remove(b);
  ok(await seen(`${names} === "Heat flow on a plate|A walk on the unit circle|Old notes"`, 3000), "a removed chat makes room for the next one", await P.ev(names));
  await K.signed(null);
  ok(await seen(`${names} === "A walk on the unit circle|Old notes" && !document.querySelector("#home").outerHTML.includes("Heat flow")`), "signing out leaves only this browser's chats, no name of a host's");

  // ---- a chat of this browser whose agent waits for Allow, with a note under it, and three others answered since
  await P.open(origin + "/robots.txt"); await P.until('location.pathname === "/robots.txt"');
  await P.ev('(localStorage.clear(), sessionStorage.clear(), true)');
  await P.navigate(origin + "/agents/?ui=next&speed=20&chat");
  const on = 'document.querySelector("#threads .thread.on")?.dataset.thread', type = async (text) => { await P.ev('(document.querySelector("#editor").querySelector("textarea, [contenteditable]") ?? document.querySelector("#editor")).focus()'); await P.send("Input.insertText", { text }); };
  const begin = async (text) => { const was = await P.ev(on); await press("#new"); await seen(`${on} !== ${JSON.stringify(was)} && !document.querySelector("#log .turn")`, 3000); await type(text); await press("#send"); await P.until('!!document.querySelector("#log .turn")'); return P.ev(on); };
  const asker = await begin("Please fix the failing tests in src/stats.py");
  await P.until('!!document.querySelector("#log .att-actions")', 20_000);
  await type("look at this later");
  for (const t of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type: t, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 });
  ok(await seen('document.querySelector("#log").innerText.includes("look at this later")', 3000), "(a note under what the agent asked)");
  for (const text of ["hello one", "hello two", "hello three"]) { await begin(text); await P.until('document.querySelector("#stop").hidden', 30_000); }
  await press("#brand");
  const first = `${rows}[0]?.dataset.was === "${asker}"`;
  ok(await seen(`${first} && ${rows}[0].innerText.includes("Waiting for you") && ${rows}.length === 3`, 3000), "a chat of this browser that waits for Allow comes first, before three newer ones", await P.ev(rows + ".map(b => b.innerText)"));
  await K.shot("waiting-here");
  await P.ev(`${rows}[0]?.click()`);
  const there = await seen(`${on} === "${asker}" && !!document.querySelector("#log .att-actions button")`, 3000);
  await P.ev('([...document.querySelectorAll("#log .att-actions button")].find(b => /Allow/.test(b.textContent))?.click(), true)');
  await P.until('document.querySelector("#stop").hidden && !document.querySelector("#log .att-actions")', 30_000);
  await press("#brand");
  ok(there && await seen(`${first} && !${rows}[0].innerText.includes("Waiting for you")`, 3000), "a press opens it; allowed and done last, it's first by that, though its note is older", await P.ev(rows + ".map(b => b.innerText)"));
});
