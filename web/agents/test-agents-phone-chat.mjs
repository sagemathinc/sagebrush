// ci: web-hosts.1 order=73 runner=bun chrome
// The header names the chat on one line as tall before the name is known,
// and the chat list opens where somebody waits for the person, in headless Chrome. On phones and wider screens, in the page's
// letters and in wider ones (another system's font).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-phone-chat.mjs
//   SHOTS=<a folder that is there>: pictures
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-phone-chat", async (K) => {
  const { ok, P, H1, origin, seen } = K, js = JSON.stringify;
  const at = Date.now() - 600_000, plainChat = { id: "plain", title: "With none", named: true, applied_seq: 0, artifacts: [], entries: [{ kind: "user", id: "plain-u", text: "begin", mode: "sent", time: at }] };
  await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` });
  await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
  await P.ev(`(localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), localStorage.setItem("sagebrush-agents-preview-v1", ${js(js({ current: "plain", threads: [plainChat] }))}), true)`);
  const relay = K.chat(H1, "Relay tests"), notes = K.chat(H1, "Its notes");
  let n = 0;
  const say = async (id, text) => { const was = H1.chats.get(id)?.last ?? 0; H1.chats.send(id, { id: `said-${++n}`, text }); for (let i = 0; i < 200 && !((H1.chats.get(id)?.last ?? 0) > was && !H1.chats.isRunning(id)); i++) await sleep(50); };
  await say(relay, "hello"); await say(notes, "hello");
  await K.pair(H1);
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const click = (sel) => P.ev(`(document.querySelector(${js(sel)}).click(), true)`);
  const load = async (id) => { await P.navigate(`${origin}/agents/?chat=${id}&n=${Math.random()}`); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 20_000); await sleep(1000); };

  const PHONES = [[320, 568], [360, 740], [390, 844], [430, 932]];
  // ---- the chat's name in the header, in one line that is as tall before it is known
  const long = "A long talk about elliptic curves and what they are good for";
  const talk = K.chat(H1, long); await say(talk, "hello");
  const HEAD = `(() => { const w = document.querySelector("#who"), b = getComputedStyle(w, "::before"), t = document.querySelector("main > .top").getBoundingClientRect(), r = w.getBoundingClientRect(); return { name: b.content, shown: b.display !== "none" && b.position === "static", cut: w.scrollWidth > w.clientWidth, h: Math.round(r.height), top: Math.round(t.height), title: document.title, dot: w.querySelector(".conn.on")?.getBoundingClientRect().width, agent: [...w.childNodes].some((n) => { if (!n.textContent.includes("Claude Code")) return false; const r = document.createRange(); r.selectNode(n); return (n.getBoundingClientRect ? n : r).getBoundingClientRect().width > 1; }) }; })()`;
  const head = () => P.ev(HEAD);
  // (the page's own letters, and wider ones, as another system has them)
  const letters = (font) => P.ev(`((document.querySelector("#wide-font") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "wide-font" }))).textContent = ${js(font ? `* { font-family: "${font}" !important; }` : "")}, true)`);
  // (what the header's words and buttons may not do: run out of the window, or lie over each other)
  const OVER = `(() => { const t = document.querySelector("main > .top"), all = [...t.querySelectorAll("button, a")].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== "hidden" && !b.closest("#who-info, .vh")).map((b) => [b.id || b.title || b.textContent.trim(), b.getBoundingClientRect()]).filter(([, r]) => r.width > 1); const bad = []; for (const [i, [n, r]] of all.entries()) { if (r.left < -.5 || r.right > innerWidth + .5) bad.push([n, "out of the window"]); for (const [m, q] of all.slice(i + 1)) if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1) bad.push([n, "over", m]); } return bad; })()`;
  for (const [width, height] of [[320, 568], [360, 740], [390, 844], [780, 360], [1280, 800]]) for (const font of ["", "DejaVu Sans"]) {
    const tag = `${width}${font ? "-dejavu" : ""}`;
    await K.size(width, height, width < 900); await load(relay); await letters(font); await sleep(200); await K.shot(`phone-name-${tag}`);
    const a = await head(), o = await P.ev(OVER); await load(talk); await letters(font); await sleep(200); await K.shot(`phone-name-long-${tag}`); const b = await head(), p = await P.ev(OVER);
    ok(a.name === '"Relay tests"' && a.shown && a.dot > 1 && !a.agent && a.title === "Relay tests · Sagebrush" && b.name === js(long) && (width > 700 || b.cut) && a.h === b.h && a.top === b.top && !o.length && !p.length, `ST-name-${tag}: the header and the tab name the chat, with its dot and without the program; a long one is cut where needed, the line as tall, nothing over anything  ${js([a, b, o, p])}`);
  }
  // (a chat with no agent yet: its name whole where there's room, else cut, and "Choose an agent" beside it whole)
  const LONG = "A chat of this browser about elliptic curves, and what they are good for in the end";
  await P.ev(`(() => { const k = "sagebrush-agents-preview-v1", v = JSON.parse(localStorage.getItem(k)); v.threads.push(...${js([["trip", "Trip"], ["short", "A longer name than most"], ["lengthy", LONG], ["arabic", "ABC بالعربي 数学 📚"]].map(([id, title]) => ({ ...plainChat, id, title })))}); localStorage.setItem(k, JSON.stringify(v)); return true; })()`);
  const NAME = `(() => { const w = document.querySelector("#who"), b = getComputedStyle(w, "::before"), c = Object.assign(document.createElement("canvas").getContext("2d"), { font: b.font }), full = c.measureText(w.dataset.chat).width, r = document.createRange(), t = w.querySelector(".who-choose") ?? [...w.childNodes].find((x) => x.nodeType === 3 && x.data.trim()); r.selectNode(t); const q = (t.getBoundingClientRect ? t : r).getBoundingClientRect(), o = w.getBoundingClientRect(); return { words: w.textContent.trim(), name: Math.round(parseFloat(b.width)), whole: !(t.scrollWidth > t.clientWidth), full: Math.round(full), beside: q.left >= o.left && q.right <= o.right + 1, right: Math.round(q.right), h: Math.round(o.height) }; })()`;
  for (const [width, height] of [[800, 844], [500, 390], [780, 390], ...PHONES, ...PHONES.map(([w, h]) => [h, w]).filter(([w]) => w <= 900)]) for (const font of ["", "DejaVu Sans"]) {
    await K.size(width, height, true);
    const at = []; for (const id of ["short", "lengthy", "trip"]) { await load(id); await letters(font); await sleep(200); at.push(await P.ev(NAME)); await K.shot(`phone-choose-${id}-${width}${font && "-dejavu"}`); }
    const [a, b, c] = at, o = await P.ev(OVER);
    ok(at.every((x) => x.words === "Choose an agent" && x.beside && x.right <= width && (x.whole || width <= 390 || width === 500 || width === 568)) && a.name >= 36 && b.name >= 36 && a.h === b.h && (width < 800 || a.name >= a.full - 2) && b.name < b.full && c.name >= c.full - 2 && !o.length, `ST-choose-${width}x${height}${font && "-dejavu"}: no agent yet: the chat's name is cut only where there's no room for it, and "Choose an agent" is beside it  ${js([a, b, c, o])}`);
  }
  // (what the button is called has the chat's whole name, also where the header shows its first letters alone)
  await P.send("Accessibility.enable");
  for (const width of [320, 360, 490, 780]) {
    await K.size(width, 844, true); await load("arabic"); await load("arabic");
    const { root } = await P.send("DOM.getDocument"), { nodeId } = await P.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#who" });
    const { nodes } = await P.send("Accessibility.getPartialAXTree", { nodeId, fetchRelatives: false }), called = nodes[0]?.name?.value, first = await P.ev(`document.querySelector("#who").style.getPropertyValue("--chat-letters")`);
    ok(called === "ABC بالعربي 数学 📚, Choose an agent" && first === "17", `ST-choose-called-${width}: the button is called by the chat's whole name  ${js([called, first])}`);
  }
  // (every frame of a load: where the name's line is, once the header is drawn, and where the chat's words begin)
  const s = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__h = []; { const look = () => { const t = document.querySelector("main > .top"), l = document.querySelector("#log"); if (t && l && document.readyState !== "loading") { const x = (({ top, height }) => Math.round(top + height / 2))(document.querySelector("#who").getBoundingClientRect()) + "/" + Math.round(l.getBoundingClientRect().top + parseFloat(getComputedStyle(l).paddingTop)); if (__h.at(-1) !== x) __h.push(x); } requestAnimationFrame(look); }; look(); }` });
  for (const [w, h] of [[390, 844], [780, 390]]) for (const [k, id] of [["browser", "plain"], ["host", talk]]) { await K.size(w, h, true); await load(id); await load(id); const h1 = await P.ev("window.__h"); ok(h1.length === 1, `ST-name-still-${w}-${k}: nothing in the header or under it moves as the name comes  ${js(h1)}`); }
  // (a narrow window with a mouse, too; and the room a short name keeps is its own from the first paint)
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  for (const [k, id] of [["browser", "plain"], ["host", talk]]) { await K.size(360, 740); await load(id); await load(id); const h1 = await P.ev("window.__h"); ok(h1.length === 1, `ST-name-still-mouse-${k}: …nor in a narrow window with a mouse  ${js(h1)}`); }
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: s.identifier });
  await K.size(1400, 900); await load(relay);
  await click("#new"); await click(".new-menu .on-host");
  ok(await seen(`document.querySelector("#threads .thread.on .tname")?.textContent === "New chat" && getComputedStyle(document.querySelector("#who"), "::before").content === '"New chat"' && document.title === "New chat · Sagebrush"`), "ST-name-new: a new chat has the same name in the list, header and browser tab");

  // ---- somebody waits for the person: in sight as the list is opened, wherever the chat shown is in it
  for (let i = 0; i < 25; i++) { const id = K.chat(H1, `Chat ${i}`); await say(id, "hello"); }
  await H1.tools.call(notes, "ask_person", { questions: [{ title: "Branch", question: "Which branch?", options: [{ label: "main" }, { label: "next" }] }] });
  const ASKS = `(() => { const l = document.querySelector("#threads"), r = document.querySelector("#threads .asks-row").getBoundingClientRect(); let top = 0, bottom = innerHeight; for (let e = l; e; e = e.parentElement) if (getComputedStyle(e).overflowY !== "visible") { const b = e.getBoundingClientRect(); top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom); } return { inSight: r.top >= top - 1 && r.bottom <= bottom + 1 && r.left >= 0, row: [r.top, r.bottom].map(Math.round), list: [top, bottom].map(Math.round), rows: l.querySelectorAll(".thread").length }; })()`;
  for (const [w, h] of [...PHONES, ...PHONES.map(([w, h]) => [h, w]), [780, 360]]) for (const font of ["", "DejaVu Sans"]) {
    await K.size(w, h, true); await load(relay); await letters(font); await seen(`!!document.querySelector("#threads .asks-h")`);
    // (beside the chat, where there's room: put away and taken out again)
    await click(await P.ev(`document.querySelector("#sidetoggle").getBoundingClientRect().left >= 0`) ? "#sidetoggle" : "#menu"); await sleep(600);
    if (w > 900) { await click("#menu"); await sleep(600); }
    const a = await P.ev(ASKS); await K.shot(`phone-waiting-${w}${font && "-dejavu"}`);
    ok(a.inSight && a.rows > 25, `ST-waits-${w}x${h}${font && "-dejavu"}: an agent asked: it's in sight as the list opens  ${js(a)}`);
  }
});
