// ci: web-hosts.1 order=74 runner=bun chrome
// New chat on a phone: a "+" in the chat's header, on Home and over a file, wherever the chat list isn't beside it: 44 px
// to a finger, with nothing over it, and one press makes a chat where the person last worked, the cursor in its box; with
// several computers it's asked where. At a phone's widths, upright and on its side, in the page's letters and in wider ones
// (another system's font), in headless Chrome.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-phone-new.mjs
//   SHOTS=<a folder that is there>: pictures
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-phone-new", async (K) => {
  const { ok, P, H1, origin } = K, js = JSON.stringify;
  const at = Date.now() - 600_000, plainChat = { id: "plain", title: "With none", named: true, applied_seq: 0, artifacts: [], entries: [{ kind: "user", id: "plain-u", text: "begin", mode: "sent", time: at }] };
  await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` });
  await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
  await P.ev(`(localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), localStorage.setItem("sagebrush-agents-preview-v1", ${js(js({ current: "plain", threads: [plainChat, { ...plainChat, id: "undated", title: "Without a time", entries: [{ kind: "user", id: "undated-u", text: "long ago", mode: "sent" }] }, { ...plainChat, id: "lengthy", title: "A chat of this browser about elliptic curves, and what they are good for in the end" }] }))}), true)`);
  const relay = K.chat(H1, "Relay tests"), notes = K.chat(H1, "Its notes");
  let n = 0;
  const say = async (id, text) => { const was = H1.chats.get(id)?.last ?? 0; H1.chats.send(id, { id: `said-${++n}`, text }); for (let i = 0; i < 200 && !((H1.chats.get(id)?.last ?? 0) > was && !H1.chats.isRunning(id)); i++) await sleep(50); };
  await say(relay, "hello"); await say(notes, "hello");
  await K.pair(H1);
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const click = (sel) => P.ev(`(document.querySelector(${js(sel)}).click(), true)`);
  const load = async (id) => { await P.navigate(`${origin}/agents/?chat=${id}&n=${Math.random()}`); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 20_000); await sleep(1000); };

  const PHONES = [[320, 568], [360, 740], [390, 844], [430, 932]];
  const talk = K.chat(H1, "A long talk about elliptic curves and what they are good for"); await say(talk, "hello");
  // (the page's own letters, and wider ones, as another system has them)
  const letters = (font) => P.ev(`((document.querySelector("#wide-font") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "wide-font" }))).textContent = ${js(font ? `* { font-family: "${font}" !important; }` : "")}, true)`);
  // (what the header's words and buttons may not do: run out of the window, or lie over each other)
  const OVER = `(() => { const t = document.querySelector("main > .top"), all = [...t.querySelectorAll("button, a")].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== "hidden" && !b.closest("#who-info, .vh")).map((b) => [b.id || b.title || b.textContent.trim(), b.getBoundingClientRect()]).filter(([, r]) => r.width > 1); const bad = []; for (const [i, [n, r]] of all.entries()) { if (r.left < -.5 || r.right > innerWidth + .5) bad.push([n, "out of the window"]); for (const [m, q] of all.slice(i + 1)) if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1) bad.push([n, "over", m]); } return bad; })()`;
  // ---- New chat, in sight wherever the list isn't: 44 px to a finger, and never over anything
  const PLUS = (sel) => `(() => { const b = document.querySelector(${js(sel)}), r = b?.getBoundingClientRect(); if (!r?.width) return { shown: false, list: document.querySelector("#new").checkVisibility() && document.querySelector("#new").getBoundingClientRect().left >= 0 }; const at = (x, y) => b.contains(document.elementFromPoint(x, y)), x = r.left + 22, y = r.top + 22; return { shown: true, w: Math.round(r.width), h: Math.round(r.height), hit: [[0, 0], [-20, 0], [20, 0], [0, -20], [0, 20]].filter(([a, c]) => !at(x + a, y + c)), inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0, label: b.getAttribute("aria-label") }; })()`;
  const CROSS = `(() => { const x = document.querySelector("#artifacts #close"), r = x.getBoundingClientRect(); return [[4, 4], [r.width / 2, r.height / 2], [r.width - 4, r.height - 4]].map(([a, b]) => x.contains(document.elementFromPoint(r.left + a, r.top + b))); })()`;
  const fine = (a) => a.shown && a.w >= 44 && a.h >= 44 && !a.hit.length && a.inside && a.label === "New chat";
  const home = async () => { await P.navigate(`${origin}/agents/?home&n=${Math.random()}`); await P.until(`document.body.classList.contains("home-empty") && document.querySelectorAll("#threads .thread[data-thread]").length > 2`, 20_000); await sleep(1000); };
  for (const [w, h] of [...PHONES, ...PHONES.map(([w, h]) => [h, w])]) for (const font of ["", "DejaVu Sans"]) {
    const tag = `${w}x${h}${font && "-dejavu"}`, got = [];
    await K.size(w, h, true);
    for (const id of [talk, "lengthy"]) { await load(id); await letters(font); await sleep(200); got.push([await P.ev(PLUS("#new-top")), await P.ev(OVER)]); await K.shot(`phone-plus-${id === talk ? "host" : "browser"}-${tag}`); }
    // (a phone on its side may have room for the list beside the chat: its own New chat is in sight then, and once it's put away the +)
    if (w > 900 && got.every(([a]) => !a.shown && a.list)) { await click("#sidetoggle"); await sleep(400); got.splice(0, 2, [await P.ev(PLUS("#new-top")), await P.ev(OVER)]); await K.shot(`phone-plus-put-away-${tag}`); await click("#menu"); await sleep(300); }
    ok(got.length && got.every(([a, o]) => fine(a) && !o.length), `ST-plus-${tag}: New chat is in the header, 44 px, with nothing over it  ${js(got)}`);
    if (w > 900) continue;
    await home(); await letters(font); await sleep(200);
    const at = await P.ev(PLUS("#home-new")), over = await P.ev(`(() => { const b = document.querySelector("#home-new").getBoundingClientRect(); return [...document.querySelectorAll("#home > :not(.new-top)")].filter((e) => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()].some((q) => q.width && q.right > b.left && q.left < b.right && q.bottom > b.top && q.top < b.bottom); }).map((e) => e.tagName); })()`);
    await K.shot(`phone-plus-home-${tag}`);
    ok(fine(at) && !over.length, `ST-plus-home-${tag}: …and on Home  ${js([at, over])}`);
  }
  await letters("");
  // (pressed with a finger: a new chat where the person last worked, and the cursor in its box)
  const NOW = `(() => { const t = document.querySelector("#threads .thread.on"); let s = t?.closest(".trow"); while (s && !s.matches(".thost")) s = s.previousElementSibling; return { chat: t?.dataset.thread ?? "", where: s?.dataset.key ?? "", empty: !document.querySelector("#log .turn, #log .user"), box: !!document.querySelector("#editor")?.contains(document.activeElement), menu: !!document.querySelector(".new-menu"), asked: !!document.querySelector("dialog[open]"), home: document.body.classList.contains("file-main") }; })()`;
  const tap = async (sel) => { const p = await P.ev(`(() => { const r = document.querySelector(${js(sel)}).getBoundingClientRect(); return { x: r.left + 3, y: r.bottom - 3 }; })()`); await P.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] }); await P.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
  const lite = `host:${K.idOf(H1)}`, isNew = (a, was, where) => a.where === where && a.chat && !was.includes(a.chat) && a.empty && a.box && !a.menu && !a.asked && !a.home;
  await K.size(390, 844, true);
  await home(); await tap("#home-new"); await sleep(1500);
  const n0 = await P.ev(NOW);
  ok(isNew(n0, [talk, relay, notes], lite), `ST-plus-undated: an old chat of this browser whose messages have no time isn't the latest: from Home, on the computer  ${js(n0)}`);
  await load(talk); await tap("#new-top"); await sleep(1200);
  const n1 = await P.ev(NOW); await K.shot("phone-plus-pressed");
  ok(isNew(n1, [talk, relay, notes], lite), `ST-plus-press-host: from a chat on a computer: one press, a new one there, the cursor in its box  ${js(n1)}`);
  await P.send("Input.insertText", { text: "first words" }); await sleep(300);
  ok((await P.ev(`document.querySelector("#editor").innerText.trim()`)) === "first words", "ST-plus-type: what is typed then is in its box");
  // (a draft on a computer, typed before something was said in this browser: the browser is where the person last worked)
  await P.ev(`(() => { const k = "sagebrush-agents-preview-v1", v = JSON.parse(localStorage.getItem(k)); v.threads.find((t) => t.id === "plain").entries[0].time = Date.now() + 5000; localStorage.setItem(k, JSON.stringify(v)); return true; })()`);
  await home(); const drafts = await P.ev(`[...document.querySelectorAll("#threads .thread[data-thread]")].filter((b) => b.dataset.thread === ${js(n1.chat)}).length`); await tap("#home-new"); await sleep(1500);
  const n6 = await P.ev(NOW);
  ok(drafts === 1 && isNew(n6, ["plain", "undated", "lengthy"], "browser"), `ST-plus-draft: a draft on the computer, older than what was said in this browser: the new one is in this browser  ${js([drafts, n6])}`);
  // (the way to the computer slow, each way 400 ms: the chat is made here, before its host answers, so words typed at once
  //  are its own, and none are in the chat before)
  const slow = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const W = WebSocket.prototype, send = W.send, on = Object.getOwnPropertyDescriptor(W, "onmessage"), add = W.addEventListener; W.send = function (d) { setTimeout(() => { window.__late = (window.__late ?? 0) + 1; send.call(this, d); }, 400); }; const late = (f) => function (e) { setTimeout(() => f.call(this, e), 400); }; Object.defineProperty(W, "onmessage", { ...on, set(f) { on.set.call(this, f && late(f)); } }); W.addEventListener = function (t, f, o) { return add.call(this, t, t === "message" && typeof f === "function" ? late(f) : f, o); }; }` });
  for (const wait of [0, 30, 150]) {
    const words = `at once ${wait}`;
    await load(relay); await P.until(`(window.__late ?? 0) > 0`, 20_000);
    await tap("#new-top"); if (wait) await sleep(wait);
    await P.send("Input.insertText", { text: words }); await sleep(1500);
    const n = await P.ev(NOW), has = await P.ev(`document.querySelector("#editor").innerText.trim()`), late = await P.ev("window.__late");
    await load(relay); const before = await P.ev(`document.querySelector("#editor").innerText.trim()`);
    ok(n.where === lite && n.chat !== relay && has.endsWith(words) && !before.includes("at once"), `ST-plus-slow-${wait}: typed ${wait} ms after the press, the computer far away: the words are the new chat's, not the one's before  ${js([n.chat, has, before, late])}`);
  }
  await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: slow.identifier });
  await load("lengthy"); await tap("#new-top"); await sleep(1200);
  const n2 = await P.ev(NOW);
  ok(isNew(n2, ["plain", "undated", "lengthy"], "browser"), `ST-plus-press-browser: from a chat of this browser: a new one here  ${js(n2)}`);
  await home(); await tap("#home-new"); await sleep(1500);
  const n3 = await P.ev(NOW);
  ok(isNew(n3, [talk, relay, notes], lite), `ST-plus-press-home: from Home: where something was said last  ${js(n3)}`);
  await home(); await click('#home [data-home="notebook"]');
  await P.until(`!!document.querySelector("#pane-new")`, 20_000); await sleep(1500);
  const f = [];
  for (const [w, h] of PHONES) for (const font of ["", "DejaVu Sans"]) { await K.size(w, h, true); await letters(font); await sleep(300); f.push([w, await P.ev(PLUS("#pane-new")), await P.ev(`Math.round(document.querySelector("#artifacts .pane-head .tabs").getBoundingClientRect().width)`)]); await K.shot(`phone-plus-file-${w}${font && "-dejavu"}`); }
  ok(f.every(([w, a, tabs]) => (w <= 340 ? !a.shown : fine(a)) && tabs >= 90), `ST-plus-file: with a file in front too, where there's room beside its tab  ${js(f)}`);
  // (the list put away before, on a wide screen: at 320 the + is still not there, and the file's ✕ closes it)
  await letters(""); await K.size(320, 568, true); await P.ev(`(document.body.classList.add("side-hidden"), true)`); await sleep(200);
  const hidden = [(await P.ev(PLUS("#pane-new"))).shown, ...(await P.ev(CROSS))];
  ok(!hidden[0] && hidden.slice(1).every(Boolean), `ST-plus-file-hidden: with the list put away too: no + over the file's ✕ at 320  ${js(hidden)}`);
  await P.ev(`(document.body.classList.remove("side-hidden"), true)`);
  await letters(""); await K.size(390, 844, true); await sleep(300); await tap("#pane-new"); await sleep(1500);
  const n4 = await P.ev(NOW);
  ok(isNew(n4, [talk, relay, notes], lite), `ST-plus-press-file: from the file: a new chat too  ${js(n4)}`);
  // (a file opened from a chat lies over it, header and all: a + there too, and a new chat with nothing over it)
  await K.size(1400, 900); await load(talk);
  const FILE = `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => /\\.ipynb$/.test(r.dataset.path ?? ""))`;
  await P.until(`!!${FILE}`, 20_000); await P.ev(`(${FILE}.click(), true)`); await P.until(`document.body.classList.contains("has-artifact") && !!document.querySelector("#artifacts .pane-head #close")`, 20_000); await sleep(1500);
  const g = [];
  for (const [w, h] of PHONES) for (const font of ["", "DejaVu Sans"]) { await K.size(w, h, true); await letters(font); await sleep(300); g.push([w, await P.ev(PLUS("#pane-new")), await P.ev(`Math.round(document.querySelector("#artifacts .pane-head .tabs").getBoundingClientRect().width)`), await P.ev(CROSS)]); await K.shot(`phone-plus-chat-file-${w}${font && "-dejavu"}`); }
  ok(g.every(([w, a, tabs, x]) => (w <= 340 ? !a.shown : fine(a)) && tabs >= 90 && x.every(Boolean)), `ST-plus-chat-file: over the chat it was opened from too, its tab and ✕ with their room  ${js(g)}`);
  await letters(""); await K.size(1400, 900); await sleep(300);
  const beside = await P.ev(`[...document.querySelectorAll(".new-top")].filter((b) => b.checkVisibility()).map((b) => b.id)`);
  ok(!beside.length, `ST-plus-beside: beside the chat, in a wide window, none  ${js(beside)}`);
  await K.size(390, 844, true); await sleep(300); await tap("#pane-new"); await sleep(1500);
  const n7 = await P.ev(NOW), over7 = await P.ev(`document.body.classList.contains("has-artifact")`);
  ok(isNew(n7, [talk, relay, notes], lite) && !over7, `ST-plus-press-chat-file: pressed there: a new chat, nothing over it  ${js([n7, over7])}`);

  // (a new chat not written in yet, on the computer, a file opened over it: the + shows that chat, the file put away)
  const openFile = async () => { await K.size(1400, 900); await P.until(`!!${FILE}`, 20_000); await P.ev(`(${FILE}.click(), true)`); await P.until(`document.body.classList.contains("has-artifact")`, 20_000); await sleep(1200); await K.size(390, 844, true); await sleep(400); };
  const IN_SIGHT = `(() => { const e = document.querySelector("#editor"), r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })()`;
  await load(talk); await tap("#new-top"); await sleep(1200); const b0 = await P.ev(NOW);
  await openFile(); const covered = !(await P.ev(IN_SIGHT));
  await tap("#pane-new"); await sleep(1200); await P.send("Input.insertText", { text: "over the file" }); await sleep(300);
  const b1 = [await P.ev(NOW), await P.ev(IN_SIGHT), await P.ev(`document.querySelector("#editor").innerText.trim()`)]; await K.shot("phone-plus-blank-file");
  ok(covered && b1[0].where === lite && b1[1] && b1[2] === "over the file" && b1[0].box, `ST-plus-blank-file: a file over a new chat not written in yet: the + brings a new chat into sight, what is typed is in its box  ${js([b0.chat, covered, b1])}`);

  // ---- where the person last worked: what was typed counts, sent or not
  const toHome = async () => { await click("#brand"); await P.until(`document.body.classList.contains("home-empty")`, 20_000); await sleep(500); }, clear = async () => { await P.ev(`(() => { const k = "sagebrush-agents-drafts-v1"; localStorage.removeItem(k); return true; })()`); };
  const plainAt = (ms) => P.ev(`(() => { const k = "sagebrush-agents-preview-v1", v = JSON.parse(localStorage.getItem(k)); if (v) for (const t of v.threads) if (t.id === "plain") t.entries[0].time = Date.now() + ${ms}; if (v) localStorage.setItem(k, JSON.stringify(v)); return !!v; })()`);
  // (Home without the notebook opened there before)
  await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` }); await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`); await P.ev(`(localStorage.removeItem("sb-home-tabs-v1"), true)`);
  await clear();
  await plainAt(1500); await load(notes); await sleep(2000);
  await click("#editor"); await P.ev(`(document.querySelector("#editor").querySelector("textarea, [contenteditable]")?.focus(), true)`); await P.send("Input.insertText", { text: "a reply not sent" }); await sleep(500);
  const typed = await P.ev(`document.querySelector("#editor").innerText.trim() || document.querySelector("#editor textarea")?.value`); await toHome(); await tap("#home-new"); await sleep(1500);
  const n8 = await P.ev(NOW);
  ok(!!typed && isNew(n8, [talk, relay, notes], lite), `ST-plus-typed-host: a reply typed in a chat on the computer, not sent, after something was said in this browser: from Home, on the computer  ${js([typed, n8])}`);
  await load("lengthy"); await say(relay, "later than all here"); await sleep(1500);
  await tap("#new-top"); await sleep(1200); const c0 = await P.ev(NOW);
  await P.send("Input.insertText", { text: "a draft here" }); await sleep(500); await tap("#new-top"); await sleep(1500); const c1 = await P.ev(NOW);
  await P.send("Input.insertText", { text: "another here" }); await sleep(500); await toHome(); await tap("#home-new"); await sleep(1500); const c2 = await P.ev(NOW);
  ok(c0.where === "browser" && isNew(c1, ["plain", "undated", "lengthy", c0.chat], "browser") && isNew(c2, ["plain", "undated", "lengthy", c0.chat, c1.chat], "browser"), `ST-plus-typed-browser: a new chat of this browser typed in, not sent, after something was said on the computer: the next one is here, from it and from Home  ${js([c0, c1, c2])}`);
  // (…and after the page is loaded again: when it was typed is kept with it)
  await say(relay, "said there since"); await sleep(1500);
  await click("#new"); await sleep(300); if ((await P.ev(NOW)).menu) await K.item("In this browser"); await sleep(1200);
  const c3 = await P.ev(NOW); await P.ev(`(document.querySelector("#editor").querySelector("textarea, [contenteditable]")?.focus(), true)`); await P.send("Input.insertText", { text: "typed last of all" }); await sleep(600);
  await toHome(); await home(); await tap("#home-new"); await sleep(1500); const c4 = await P.ev(NOW), kept = await P.ev(`localStorage.getItem("sb-drafts-at-v1")`);
  ok(c3.where === "browser" && isNew(c4, ["plain", "undated", "lengthy", c3.chat], "browser"), `ST-plus-typed-reloaded: a draft of this browser, newer than what was said on the computer, and the page loaded again: from Home, in this browser  ${js([c3, c4, kept])}`);
  // (another tab's words, older than what was said on the computer since, put below that draft as the chat is opened, and the
  //  page loaded once more: nobody typed them then)
  await say(relay, "said there after both"); await sleep(1500);
  const older = await P.ev(`(() => { const at = JSON.parse(localStorage.getItem("sb-drafts-at-v1"))[${js(c3.chat)}] + 1, k = "sb-host-early-v1", l = JSON.parse(localStorage.getItem(k) ?? "[]"); localStorage.setItem(k, JSON.stringify([...l, { chat: ${js(c3.chat)}, page: "closedpage", of: "", at, text: "from the other tab" }])); return at; })()`);
  await load(c3.chat); await P.until(`/from the other tab/.test(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")[${js(c3.chat)}] ?? "")`, 10_000);
  await toHome(); await home(); await tap("#home-new"); await sleep(1500); const c5 = await P.ev(NOW), at5 = await P.ev(`JSON.parse(localStorage.getItem("sb-drafts-at-v1") ?? "{}")[${js(c3.chat)}]`);
  ok(at5 === older && isNew(c5, [talk, relay, notes], lite), `ST-plus-typed-joined: two tabs' words put together after more was said on the computer, and the page loaded again: from Home, on the computer  ${js([c5, older, at5])}`);

  // (a text file over a chat with nothing typed: the + brings that chat into sight. Then a browser with no messages of its
  //  own: "In this browser" chosen, words typed and not sent, and something answered on the computer meanwhile: the next
  //  one is here too)
  const TEXT = `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => /over-a-chat\\.txt$/.test(r.dataset.path ?? ""))`;
  writeFileSync(join(K.home, "over-a-chat.txt"), "some words\n");
  await K.size(390, 844, true); await load(talk); await tap("#new-top"); await sleep(1200);
  await K.size(1400, 900); await P.until(`!!${TEXT}`, 20_000); await P.ev(`(${TEXT}.click(), true)`); await P.until(`document.body.classList.contains("has-artifact")`, 20_000); await sleep(1200); await K.size(390, 844, true); await sleep(400);
  const under = !(await P.ev(IN_SIGHT)); await tap("#pane-new"); await sleep(1200);
  const t1 = [await P.ev(NOW), await P.ev(IN_SIGHT)]; await K.shot("phone-plus-text-file");
  ok(under && t1[0].where === lite && t1[0].empty && t1[0].box && t1[1], `ST-plus-text-file: a text file over a chat not written in yet: the + brings one into sight, the cursor in its box  ${js([under, t1])}`);
  // (…a Markdown file too, over a new chat here or on the computer, the phone upright or on its side)
  const MD = TEXT.replace("over-a-chat\\.txt", "over-a-chat\\.md"); writeFileSync(join(K.home, "over-a-chat.md"), "# Some words\n");
  for (const [w, h] of [[390, 844], [844, 390]]) for (const at of ["In this browser", "On lite"]) {
    await K.size(1400, 900); await load(notes); await click("#new"); await K.item(at); await sleep(1200); const m0 = await P.ev(NOW);
    await P.until(`!!${MD}`, 20_000); await P.ev(`(${MD}.click(), true)`); await P.until(`document.body.classList.contains("has-artifact")`, 20_000); await sleep(1200); await K.size(w, h, true); await sleep(400);
    const hid = !(await P.ev(IN_SIGHT)); await tap("#pane-new"); await sleep(1200); await P.send("Input.insertText", { text: "over it" }); await sleep(300);
    const m1 = [await P.ev(NOW), await P.ev(IN_SIGHT), await P.ev(`document.querySelector("#editor").innerText.trim() || document.querySelector("#editor textarea")?.value`)];
    ok(m0.empty && hid && m1[0].empty && m1[0].box && m1[1] && m1[2] === "over it", `ST-plus-md-${at === "On lite" ? "host" : "browser"}-${w}: a Markdown file over a chat not written in yet, ${w} by ${h}: the + brings one into sight, and what is typed is in its box  ${js([m0, hid, m1])}`);
    await clear();
  }
  const only = async () => {
    await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` }); await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
    await P.ev(`(localStorage.removeItem("sagebrush-agents-preview-v1"), localStorage.removeItem("sagebrush-agents-drafts-v1"), localStorage.removeItem("sb-home-tabs-v1"), true)`);
    await K.size(1400, 900); await load(notes); await click("#new"); await K.item("In this browser"); await sleep(1200); await K.size(390, 844, true); await sleep(300);
    await P.send("Input.insertText", { text: "unsent" }); await sleep(500); return P.ev(NOW);
  };
  const u0 = await only(); await tap("#new-top"); await sleep(1200); const u1 = await P.ev(NOW);
  ok(u0.where === "browser" && isNew(u1, [u0.chat], "browser"), `ST-plus-unsent: no messages in this browser, one typed and not sent: the next chat is here too  ${js([u0, u1])}`);
  const u2 = await only(); await say(relay, "while they type"); await sleep(1500); await tap("#new-top"); await sleep(1200); const u3 = await P.ev(NOW);
  ok(u2.where === "browser" && isNew(u3, [u2.chat], "browser"), `ST-plus-unsent-later: …and with an answer on the computer since  ${js([u2, u3])}`);

  // ---- with two computers it's asked where, as the list's own does; pressed again it's closed
  await K.size(390, 844, true); await letters("");
  await K.pair(K.H2); await load(relay); await tap("#new-top"); await sleep(500);
  const MENU = `(() => { const m = document.querySelector(".new-menu"), r = m?.getBoundingClientRect(); return { low: [...(m?.querySelectorAll("button") ?? [])].filter((b) => b.getBoundingClientRect().height < 44).map((b) => b.textContent), rows: [...(m?.querySelectorAll("button b") ?? [])].map((b) => b.textContent), inside: !!r && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }; })()`;
  const m1 = await P.ev(MENU); await K.shot("phone-plus-two");
  await tap("#new-top"); await sleep(400); const shut = !(await P.ev(NOW)).menu;
  await tap("#new-top"); await sleep(400); await K.item("On big-server"); await sleep(1200);
  const n5 = await P.ev(NOW);
  ok(m1.inside && !m1.low.length && ["On lite", "On big-server", "In this browser"].every((x) => m1.rows.includes(x)) && shut && isNew(n5, [relay, talk, notes], `host:${K.idOf(K.H2)}`), `ST-plus-two: two computers: it's asked where, in rows for a finger, and made there  ${js([m1, shut, n5])}`);

  // ---- pressed at Home before the page's script is there, words typed and Send: they go to the chat that is chosen, also
  //      one from before that is still empty, and to no other. Nothing chosen: they wait for the next one, not sent
  const held = [];
  P.B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Fetch.requestPaused") held.push(m.params.requestId); });
  const early = async (text) => {
    await P.send("Network.enable"); await P.send("Network.setCacheDisabled", { cacheDisabled: true });
    await P.send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/agents*.js*" }] });
    await P.send("Page.navigate", { url: `${origin}/agents/?home&n=${Math.random()}` });
    await P.until(`!!document.querySelector("#first-box") && !!document.querySelector("#home-new")?.getClientRects().length`, 20_000); await sleep(300);
    await tap("#home-new"); await sleep(200); await click("#home-new"); await sleep(100);
    await P.send("Input.insertText", { text }); await sleep(100);
    for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
    await sleep(100);
    for (const requestId of held.splice(0)) await P.send("Fetch.continueRequest", { requestId });
    await P.send("Fetch.disable"); await P.send("Network.setCacheDisabled", { cacheDisabled: false });
    return seen(`[...document.querySelectorAll(".new-menu button b")].some((b) => b.textContent === "On lite")`, 20_000);
  };
  const { seen } = K, users = (t) => P.ev(`[...document.querySelectorAll("#log .user")].filter((e) => e.textContent.includes(${js(t)})).length`), inBox = () => P.ev(`document.querySelector("#editor").innerText.trim() || (document.querySelector("#editor textarea")?.value ?? "").trim()`);
  const newOn = async (name) => { await tap("#new-top"); await sleep(500); await K.item(name); await sleep(1500); };
  await load(relay); await newOn("On big-server"); await P.send("Input.insertText", { text: "a draft there" }); await sleep(400);
  await newOn("On lite"); const e0 = await P.ev(NOW);
  const e1 = await early("test phrase"); await K.item("On lite");
  const e2 = await seen(`[...document.querySelectorAll("#log .user")].some((e) => e.textContent.includes("test phrase"))`, 8000), e3 = await P.ev(NOW); await sleep(500);
  await newOn("On big-server"); await sleep(2500); const e4 = [await users("test phrase"), await inBox(), await P.ev(NOW)];
  ok(e0.where === lite && e1 && e2 && e3.where === lite && e4[0] === 0 && !e4[1].includes("test phrase"), `ST-early-chosen: + before the page is there, words, Send, the computer chosen whose new chat is still empty: sent there, and nothing to the other computer's next one  ${js([e0.chat, e1, e2, e3, e4])}`);
  await load(relay); const e5 = await early("for nobody yet"); await P.ev(`(document.querySelector(".new-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`); await sleep(800);
  if (await P.ev(`document.body.classList.contains("home-empty")`)) await tap("#home-new"); else await tap("#new-top");
  await sleep(500); await K.item("On big-server"); await sleep(3000);
  const e6 = [await users("for nobody yet"), await inBox(), await P.ev(NOW)];
  ok(e5 && e6[0] === 0 && e6[1].includes("for nobody yet"), `ST-early-unchosen: …closed with nothing chosen: the words wait in the box of the next new chat, and aren't sent  ${js([e5, e6])}`);
});
