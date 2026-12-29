// ci: web-hosts.1 order=74 runner=bun chrome
// New chat on a phone: a "+" in the chat's header, on Home and over a file, wherever the chat list isn't beside it: 44 px
// to a finger, with nothing over it, and one press makes a chat where the person last worked, the cursor in its box; with
// several computers it's asked where. At a phone's widths, upright and on its side, in the page's letters and in wider ones
// (another system's font), in headless Chrome.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-phone-new.mjs
//   SHOTS=<a folder that is there>: pictures
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-phone-new", async (K) => {
  const { ok, P, H1, origin } = K, js = JSON.stringify;
  const at = Date.now() - 600_000, plainChat = { id: "plain", title: "With none", named: true, applied_seq: 0, artifacts: [], entries: [{ kind: "user", id: "plain-u", text: "begin", mode: "sent", time: at }] };
  await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` });
  await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
  await P.ev(`(localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), localStorage.setItem("sagebrush-agents-preview-v1", ${js(js({ current: "plain", threads: [plainChat, { ...plainChat, id: "lengthy", title: "A chat of this browser about elliptic curves, and what they are good for in the end" }] }))}), true)`);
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
  await load(talk); await tap("#new-top"); await sleep(1200);
  const n1 = await P.ev(NOW); await K.shot("phone-plus-pressed");
  ok(isNew(n1, [talk, relay, notes], lite), `ST-plus-press-host: from a chat on a computer: one press, a new one there, the cursor in its box  ${js(n1)}`);
  await P.send("Input.insertText", { text: "first words" }); await sleep(300);
  ok((await P.ev(`document.querySelector("#editor").innerText.trim()`)) === "first words", "ST-plus-type: what is typed then is in its box");
  await load("lengthy"); await tap("#new-top"); await sleep(1200);
  const n2 = await P.ev(NOW);
  ok(isNew(n2, ["plain", "lengthy"], "browser"), `ST-plus-press-browser: from a chat of this browser: a new one here  ${js(n2)}`);
  await home(); await tap("#home-new"); await sleep(1500);
  const n3 = await P.ev(NOW);
  ok(isNew(n3, [talk, relay, notes], lite), `ST-plus-press-home: from Home: where something was said last  ${js(n3)}`);
  await home(); await click('#home [data-home="notebook"]');
  await P.until(`!!document.querySelector("#pane-new")`, 20_000); await sleep(1500);
  const f = [];
  for (const [w, h] of PHONES) for (const font of ["", "DejaVu Sans"]) { await K.size(w, h, true); await letters(font); await sleep(300); f.push([w, await P.ev(PLUS("#pane-new")), await P.ev(`Math.round(document.querySelector("#artifacts .pane-head .tabs").getBoundingClientRect().width)`)]); await K.shot(`phone-plus-file-${w}${font && "-dejavu"}`); }
  ok(f.every(([w, a, tabs]) => (w <= 340 ? !a.shown : fine(a)) && tabs >= 90), `ST-plus-file: with a file in front too, where there's room beside its tab  ${js(f)}`);
  await letters(""); await K.size(390, 844, true); await sleep(300); await tap("#pane-new"); await sleep(1500);
  const n4 = await P.ev(NOW);
  ok(isNew(n4, [talk, relay, notes], lite), `ST-plus-press-file: from the file: a new chat too  ${js(n4)}`);

  // ---- with two computers it's asked where, as the list's own does; pressed again it's closed
  await K.size(390, 844, true); await letters("");
  await K.pair(K.H2); await load(relay); await tap("#new-top"); await sleep(500);
  const MENU = `(() => { const m = document.querySelector(".new-menu"), r = m?.getBoundingClientRect(); return { low: [...(m?.querySelectorAll("button") ?? [])].filter((b) => b.getBoundingClientRect().height < 44).map((b) => b.textContent), rows: [...(m?.querySelectorAll("button b") ?? [])].map((b) => b.textContent), inside: !!r && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }; })()`;
  const m1 = await P.ev(MENU); await K.shot("phone-plus-two");
  await tap("#new-top"); await sleep(400); const shut = !(await P.ev(NOW)).menu;
  await tap("#new-top"); await sleep(400); await K.item("On big-server"); await sleep(1200);
  const n5 = await P.ev(NOW);
  ok(m1.inside && !m1.low.length && ["On lite", "On big-server", "In this browser"].every((x) => m1.rows.includes(x)) && shut && isNew(n5, [relay, talk, notes], `host:${K.idOf(K.H2)}`), `ST-plus-two: two computers: it's asked where, in rows for a finger, and made there  ${js([m1, shut, n5])}`);
});
