// ci: web-hosts.1 order=77 runner=bun chrome
// How much of a phone's screen is the chat's (#28150), in headless Chromium against an assembled host: one row over it (the
// list, whom a message goes to, Turns | Chat, "…" with every other button of the bars), one row under it while the message
// box is empty, and an open turn without a bar of its own: the two arrows go up and down in it and to the next, its number
// beside them. Measured as on a phone of 402 x 874 points, whose browser leaves the page 710 of them: at least 70 % is chat.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-phone-room.mjs
//   SHOTS=<a folder that is there>: pictures; PLAIN=1: only those and the measure, of any version of the page
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage } from "./host-page-kit.mjs";

const SCREEN = 874, PAGE = 710, PLAIN = !!process.env.PLAIN;
const LIST = `Three things are left before the proof is whole:\n\n- The bound for small n, where the estimate of the second term is too weak and has to be done by hand.\n- The case of equality.\n  - It holds for squares.\n  - It fails for the others, by the lemma.\n- A reference for the lemma.\n\n1. First the lemma,\n2. then the bound,\n3. then the case of equality.\n\n`;
const PARA = `The sum over the divisors converges for every s with real part above one, and its value there is a product over the primes. That is what the second step uses.\n\n`;
await hostPage("agents-phone-room", { ms: 5 }, async (K) => {
  const { ok, ev, until, seen, sleep } = K, js = JSON.stringify;
  const size = async (w, h) => { await K.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: process.env.SHOTS ? 2 : 1, mobile: true }); await K.send("Emulation.setTouchEmulationEnabled", { enabled: true }); await sleep(350); };
  const shot = async (n) => { if (process.env.SHOTS) { await sleep(400); writeFileSync(join(process.env.SHOTS, `${n}.png`), Buffer.from((await K.send("Page.captureScreenshot", { format: "png" })).data, "base64")); } };
  const A = K.host("hub"); await K.pair(A);
  const make = async (title, handle, texts) => {
    const { id } = A.chats.create("claude", title);
    A.chats.set(id, { model: "claude-opus-5-6", effort: "high" });
    for (const [i, text] of texts.entries()) { A.chats.send(id, { id: `m-${i}-${id.slice(0, 12)}`, text }); for (let k = 0; k < 400 && A.chats.isRunning(id); k++) await sleep(25); }
    A.messages.setAgent(id, { handle, tags: [] });
    return id;
  };
  const short = await make("Which steps are left", "proofs", ["Which steps are left?"]);
  const long = await make("The proof, step by step", "sagebrush", [LIST, PARA.repeat(9), "And the reference?", LIST + PARA.repeat(6)]);
  const longName = await make("Relay", "the-relay-tests-on-the-second-machine", ["Hello."]);
  const asks = await make("May it build", "builder", ["Hello."]);
  // (six short exchanges; the fifth with another thinking level)
  const talk = await make("Short words", "talker", ["Is it done?", "Which one is left?", "Why?", "And then?"]);
  A.chats.set(talk, { effort: "low" }); for (const t of ["Good. Go on.", "How long will it take?"]) { A.chats.send(talk, { id: `m-${t.length}-${talk.slice(0, 12)}`, text: t }); for (let k = 0; k < 400 && A.chats.isRunning(talk); k++) await sleep(25); }
  await size(402, PAGE);
  await K.go(`${K.origin}/agents/?speed=91&chat=${short}`);
  if (!PLAIN) {
    await until(`!!document.querySelector("#who .conn.on")`); await sleep(1500);
    const at = await ev(`[document.querySelector(".composer").classList.contains("slim"), document.querySelector("#editor").contains(document.activeElement), Math.round(document.querySelector(".composer").getBoundingClientRect().height)]`);
    ok("PR-load", at[0] && !at[1] && at[2] <= 48, "just loaded, nothing touched: the box is one row, without the caret", at);
    // (a text begun, and the page loaded again: it's there, the caret after it, and what is typed next goes on in it; nor is
    //  what's typed lost while the page's own program is still coming)
    const has = `(document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").innerText)`;
    const at0 = await ev(`(() => { const r = document.querySelector("#editor").getBoundingClientRect(); return [r.x + 40, r.y + r.height / 2]; })()`);
    const touch = async ([x, y]) => { await K.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await K.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
    await touch(at0); await sleep(500); await K.send("Input.insertText", { text: "half a thought" }); await sleep(900);
    await K.go(`${K.origin}/agents/?speed=91&again=1&chat=${short}`); await until(`!!document.querySelector("#who .conn.on")`); await sleep(1200);
    const back = await ev(`[${has}, document.querySelector("#editor").contains(document.activeElement), !document.querySelector(".composer").classList.contains("slim")]`);
    await K.send("Input.insertText", { text: ", and more" }); await sleep(300);
    ok("PR-load-draft", back[0].trim() === "half a thought" && back[1] && back[2] && (await ev(has)).trim() === "half a thought, and more", "loaded again with a text begun: it's there, the box open, the caret after it", [back, await ev(has)]);
    await ev(`(() => { const t = document.querySelector("#editor textarea"); t.select(); })()`); await K.send("Input.insertText", { text: "" }); await K.key?.("Backspace"); await sleep(700);
  }
  if (!PLAIN) {
    // (written in as it comes into the page, by an observer that is there before the page: however briefly it stands)
    const { identifier } = await K.send("Page.addScriptToEvaluateOnNewDocument", { source: `new MutationObserver((_, o) => {
      const b = document.querySelector("#first-box"); if (!b) return;
      o.disconnect();
      const was = [document.querySelector(".composer").classList.contains("slim"), document.activeElement === b];
      b.focus(); document.execCommand("insertText", false, "typed early"); window.__early = { was, typed: b.value };
    }).observe(document, { childList: true, subtree: true });` });
    await K.send("Page.navigate", { url: `${K.origin}/agents/?speed=91&early=1&chat=${short}` });
    await until(`!!document.querySelector("#who .conn.on")`); await sleep(1200);
    const now2 = await ev(`[(document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").innerText), document.querySelector("#editor").contains(document.activeElement)]`);
    await K.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    const early = await ev("window.__early ?? null");
    ok("PR-load-early", early?.was[0] && !early.was[1] && early.typed === "typed early" && /typed early$/.test(now2[0].trim()) && now2[1], "tapped and written in before the page's own program is there: nothing lost, the caret stays", { early, now2 });
    await ev(`(() => { const t = document.querySelector("#editor textarea"); t?.select(); })()`); await K.send("Input.insertText", { text: "" }); await sleep(700);
  }
  const go = async (id, view = "log") => {
    await until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`);
    await ev(`(document.activeElement?.blur(), document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`);
    await until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)} && !!document.querySelector("#who .conn.on")`);
    await ev(`(document.querySelector('.rd-toggle [data-view="${view}"]')?.click(), true)`); await sleep(500);
    // (a turn was open there: to the list of them)
    if (view === "turns" && await ev(`document.body.classList.contains("reader-item")`)) { await ev(`(document.querySelector("#reader-bar .rb-back").click(), true)`); await sleep(300); }
  };
  /** the parts, and how much of the screen's height is free for the chat between the bars over it and the box */
  const now = () => ev(`(() => {
    const q = (s) => document.querySelector(s), r = (e) => { const x = e.getBoundingClientRect(); return { l: Math.round(x.left), r: Math.round(x.right), t: Math.round(x.top), b: Math.round(x.bottom), w: Math.round(x.width), h: Math.round(x.height) }; }, seen = (e) => !!e && e.checkVisibility({ opacityProperty: true }) && r(e).w > 0;
    const top = r(q("main > .top")), box = r(q(".composer")), bar = q("#reader-bar"), over = seen(bar) ? r(bar).b : top.b, on = (s) => [...document.querySelectorAll(s)].filter(seen);
    const small = [...on("main > .top button"), ...on(".composer.slim button")].filter((b) => r(b).h < 43.5 || r(b).w < 39.5).map((b) => [b.id || b.className || b.textContent, r(b).w, r(b).h]);
    const nameless = [...on("main > .top button"), ...on(".composer button")].filter((b) => !(b.getAttribute("aria-label") || b.textContent.trim() || b.title)).map((b) => b.id);
    const out = [...on("main > .top button"), ...on(".composer button")].filter((b) => r(b).l < -.5 || r(b).r > innerWidth + .5).map((b) => b.id || b.className);
    const rows = new Set(on("main > .top button").map((b) => Math.round((r(b).t + r(b).b) / 8)));
    return { top, box, share: Math.round((box.t - over) / ${SCREEN} * 1000) / 10, slim: q(".composer").classList.contains("slim"), small, nameless, out, rows: rows.size, stop: seen(q("#stop")), send: seen(q("#send")), arrows: [seen(q("#to-start")), seen(q("#to-end"))], at: seen(q("#turn-at")) ? q("#turn-at").textContent : "", wide: document.documentElement.scrollWidth > innerWidth };
  })()`);
  const row = (id, x, msg, more = true) => PLAIN ? console.log(id, x.share) : ok(id, more && !x.small.length && !x.nameless.length && !x.out.length && x.rows === 1 && !x.wide, msg, x);
  const tap = async (sel) => { const [x, y] = await ev(`(() => { const e = document.querySelector(${js(sel)}); if (e.matches(".rl-row, .msg-more")) e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); await K.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await K.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(450); };
  const scroll = async (y) => { await ev(`(document.querySelector("#log").scrollTop = ${y}, true)`); await sleep(120); };

  await go(long); let x = await now();
  row("PR-share", x, `a chat, the box empty: ${x.share} % of the phone's height is the chat's (at least 70)`, x.share >= 70 && x.slim);
  await go(long, "turns"); await tap("#reader-list .rl-row"); x = await now();
  row("PR-share-turn", x, `an open turn: ${x.share} %`, x.share >= 70 && x.slim);
  // (a chat of short messages: how many lines of what was said are seen whole)
  await go(talk); await ev(`(document.querySelector("#log").scrollTop = 1e9, true)`); await sleep(300);
  const lines = await ev(`(() => { const top = document.querySelector("main > .top").getBoundingClientRect().bottom, end = document.querySelector(".composer").getBoundingClientRect().top, at = []; for (const e of document.querySelectorAll("#log .bubble, #log .msg")) { const r = document.createRange(); r.selectNodeContents(e); for (const x of r.getClientRects()) if (x.width > 2 && x.top >= top && x.bottom <= end) at.push(x.bottom); } return at.sort((a, b) => a - b).filter((y, i) => !i || y - at[i - 1] > 6).length; })()`);
  await shot("room-talk");
  if (PLAIN) console.log("PR-lines", lines);
  else {
    ok("PR-lines", lines >= 9, `short messages: ${lines} lines of what was said on the screen (at least 9)`, lines);
    const who = await ev(`[...document.querySelectorAll("#log .turn")].map((t) => { const w = t.querySelector(".who"); return [w.getBoundingClientRect().height > 2, Math.round(w.getBoundingClientRect().height), w.textContent]; })`);
    ok("PR-who", js(who.map((x) => x[0])) === js([true, false, false, false, true, false]) && who[0][1] < 30 && /high/.test(who[0][2]) && /low/.test(who[4][2]), "who answers and with what: one line, at the first and where it changed", who);
    for (const [k, sel, all] of [["mine", "#log .user:has(> .msg-more)", 4], ["answer", "#log .turn:nth-last-child(1 of .turn)", 3]]) {
      const b = await ev(`(() => { const e = document.querySelector(${js(sel)}); e.scrollIntoView({ block: "center" }); const r = e.querySelector(".msg-more").getBoundingClientRect(); return [r.width, r.height, r.left, r.right]; })()`);
      await tap(`${sel} > .msg-more`);
      const m = await ev(`[...document.querySelectorAll("#chat-more-menu button")].map((x) => x.textContent)`), says = await ev(`document.querySelector("#chat-more-menu .tm-says")?.textContent ?? ""`), box = await ev(`(() => { const r = document.querySelector("#chat-more-menu")?.getBoundingClientRect(); return r && [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom]; })()`);
      ok(`PR-msg-${k}`, b[0] >= 44 && b[1] >= 43.5 && b[2] >= 0 && b[3] <= 402 && m.length >= all && ["Copy", "Copy link", "Bookmark"].every((x) => m.includes(x)) && (k === "mine" ? m.includes("Remember") : /Claude Code.*low.*hub/.test(says)) && box?.every((x) => x >= 0), "a message's “…” has its buttons, and an answer's what it was made with", { b, m, says, box });
      if (k === "answer") await shot("room-msg"); await tap("#who"); await ev(`(document.querySelector("dialog[open]")?.close(), document.querySelector("#chat-more-menu")?.remove(), true)`);
    }
    // (the box open and empty, then a button in the chat: the box folds once that press has done what it does)
    await ev(`(document.querySelector("#log").scrollTop = 1e9, true)`); await tap("#editor");
    const wide1 = await ev(`!document.querySelector(".composer.slim")`);
    await tap("#log .turn:nth-last-child(1 of .turn) > .msg-more");
    ok("PR-tap-open", wide1 && await ev(`!!document.querySelector("#chat-more-menu")`), "the empty box open, then “…” in the chat pressed: its menu opens at the first tap", { wide1 });
    await ev(`(document.querySelector("#chat-more-menu")?.remove(), true)`); await tap("#who"); await ev(`(document.querySelector("dialog[open]")?.close(), true)`); await sleep(200);
    // (a part of a message selected, then its "…", whose press may take the selection away in a phone's browser: Remember takes that part)
    await ev(`(() => { const e = [...document.querySelectorAll("#log .user:has(> .msg-more)")].find((x) => /Which one is left/.test(x.textContent)); e.dataset.part1 = ""; const w = document.createTreeWalker(e.querySelector(".bubble"), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && !n.data.includes("Which one")); const r = document.createRange(); r.setStart(n, n.data.indexOf("one")); r.setEnd(n, n.data.indexOf("one") + 3); getSelection().removeAllRanges(); getSelection().addRange(r); })()`);
    await tap("#log .user[data-part1] > .msg-more"); await ev(`(getSelection().removeAllRanges(), true)`);
    await ev(`[...document.querySelectorAll("#chat-more-menu button")].find((x) => x.textContent === "Remember").click()`);
    const kept = `document.querySelector('dialog.win [data-key^="line new"]')?.value`;
    await until(`!!${kept}`, 5000).catch(() => {});
    ok("PR-msg-part", (await ev(kept)) === "one", "a part of a message selected, then “…” and Remember: that part alone", await ev(kept));
    await ev(`(document.querySelector("dialog[open]")?.close(), getSelection().removeAllRanges(), true)`); await sleep(200);
    await tap("#log .user:has(> .msg-more) > .msg-more"); await ev(`([...document.querySelectorAll("#chat-more-menu button")].find((x) => x.textContent === "Bookmark").click(), true)`);
    ok("PR-msg-marked", await seen(`(() => { const e = document.querySelector('#log .user > .mark-msg[aria-pressed="true"]'); return !!e && e.checkVisibility(); })()`, 4000), "a bookmarked message shows that it is");
    await size(1280, 800); ok("PR-wide", await ev(`!document.querySelector(".msg-more")?.checkVisibility() && document.querySelector("#log .user > .copy-msg").checkVisibility() && document.querySelectorAll("#log .turn > .who")[1].getBoundingClientRect().height > 10 && !document.querySelector("#chat-more").checkVisibility()`), "a wide window: as it was"); await size(402, PAGE);
  }
  if (!PLAIN) {
    // (the header's "…": a second press shuts it; New chat isn't in it, being on the row)
    await size(390, 684); await go(long); const list = () => ev(`[...document.querySelectorAll("#chat-more-menu button")].map((b) => b.textContent)`);
    await tap("#chat-more"); const l = await list(); await tap("#chat-more");
    ok("PR-more-shut", l.length > 2 && !(await list()).length && !l.includes("New chat") && await ev(`(() => { const r = document.querySelector("#new-top").getBoundingClientRect(); return r.width >= 44 && r.height >= 44; })()`), "the header's “…” opens, and the same press again shuts it; New chat is on the row, not in it", l);
    // (too narrow for Turns and Chat beside New chat: the other of the two is in "…", and in an open turn the way back to their list too)
    await size(223, 684); await go(long); x = await now(); const at = () => ev(`["list", "item"].find((v) => document.body.classList.contains("reader-" + v)) ?? "chat"`), views = [await at()], seenIn = [];
    for (const t of ["Turns", "Turns", "Chat"]) { await tap("#chat-more"); seenIn.push((await list()).filter((n) => n === "Turns" || n === "Chat").join()); await ev(`[...document.querySelectorAll("#chat-more-menu button")].find((b) => b.textContent === ${js(t)})?.click()`); await sleep(400); views.push(await at()); }
    ok("PR-narrow", x.rows === 1 && !x.wide && !x.small.length && !x.out.length && !(await ev(`document.querySelector("main > .top .rd-toggle").checkVisibility()`)) && js(seenIn) === js(["Turns", "Turns,Chat", "Chat"]) && js(views) === js(["chat", "item", "list", "chat"]), "223 px: one row, every button whole, and Turns and Chat in the header's “…”", { x, seenIn, views });
  }
  for (const [w, h] of [[390, 684], [360, 640], [320, 568]]) {
    await size(w, h);
    for (const [n, id] of [["short", short], ["long", long], ["name", longName]]) { await go(id); x = await now(); row(`PR-row-${w}-${n}`, x, `${w} px: one row over it and one under it, every button whole, big enough to press and named`, x.slim); }
  }

  if (!PLAIN) {
    await size(390, 844); await go(long);
    ok("PR-clear", await ev(`(() => { const l = document.querySelector("#log"); l.scrollTop = 1e9; const e = [...l.querySelectorAll(".turn")].at(-1).getBoundingClientRect(); return e.bottom <= document.querySelector(".composer").getBoundingClientRect().top; })()`), "the chat's last line is clear of the box");
    await scroll(400); x = await now(); ok("PR-arrows", x.arrows[0] && x.arrows[1], "scrolled: the arrows are there", x);
    ok("PR-arrows-go", await seen(`getComputedStyle(document.querySelector("#to-end")).opacity === "0"`, 4000), "…and gone once it rests, off the text");
    // (an open turn: down in it, then to the next; up in it, then to the one before)
    await go(long, "turns"); await tap("#reader-list .rl-row:nth-child(1)"); await scroll(0); await scroll(5); await scroll(0);
    const n0 = (await now()).at, first = await ev(`document.querySelector("#reader-bar .rb-pos").textContent`);
    ok("PR-no", /^\d of 4/.test(n0) && first.includes(n0.slice(0, 6)), "its number is beside the arrows", [n0, first]);
    await ev(`(document.querySelector("#reader-bar .rb-prev").click(), document.querySelector("#reader-bar .rb-prev").click(), document.querySelector("#reader-bar .rb-prev").click(), true)`); await sleep(400);
    const at = () => ev(`[document.querySelector("#turn-at").textContent, document.querySelector("#log").scrollHeight - document.querySelector("#log").scrollTop - document.querySelector("#log").clientHeight < 31]`), steps = [];
    for (let i = 0; i < 14; i++) { const [n, end] = await at(); steps.push(`${n[0]}${end ? "e" : ""}`); if (await ev(`document.querySelector("#to-end").hidden`)) break; await ev(`(document.querySelector("#to-end").click(), true)`); await sleep(300); }
    ok("PR-down", steps.at(-1) === "4e" && ["1e", "2e", "3e", "4e"].every((s) => steps.includes(s)), "down: to each turn's end, then the next, to the last one's end", steps);
    const back = [];
    for (let i = 0; i < 12 && !(await ev(`document.querySelector("#to-start").hidden`)); i++) { await ev(`(document.querySelector("#to-start").click(), true)`); await sleep(300); back.push((await at())[0][0]); }
    ok("PR-up", back.at(-1) === "1" && back.includes("3") && back.includes("2"), "up: to its start, then the one before, to the first", back);
    ok("PR-stay", await ev(`(() => { document.querySelector("#log").scrollTop = 1e9; return true; })()`) && (await sleep(2300), (await now()).arrows[1] || (await now()).arrows[0]) && await ev(`[...document.querySelectorAll("#log p, #log li, #log button")].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height).at(-1).getBoundingClientRect().bottom <= document.querySelector("#to-end").getBoundingClientRect().top || document.querySelector("#to-end").hidden`), "at a turn's end they stay, in room of their own under its last line");
    await tap('.rd-toggle [data-view="turns"]'); ok("PR-back", await ev(`document.body.classList.contains("reader-list")`), "Turns, pressed in an open turn: back to the list of them");
    // ("…": every button that was in the bars)
    await tap("#reader-list .rl-row"); await tap("#chat-more");
    const menu = await ev(`[...document.querySelectorAll("#chat-more-menu button")].map((b) => [b.textContent, Math.round(b.getBoundingClientRect().height)])`), has = (re) => menu.some(([t]) => re.test(t));
    ok("PR-more", [/star/i, /unread/i, /bookmark/i, /copy chat/i, /search|find/i, /terminal/i, /close this chat/i].every(has) && menu.every(([, h]) => h >= 44) && menu.every(([t]) => t && !/undefined/.test(t)), "“…” has the bars' other buttons, by name", menu);
    await shot("room-more");
    await tap("#log"); ok("PR-more-shut", !(await ev(`!!document.querySelector("#chat-more-menu")`)), "…and goes at a press elsewhere");
    const pick = async (re) => { await tap("#chat-more"); await ev(`([...document.querySelectorAll("#chat-more-menu button")].find((b) => ${re}.test(b.textContent)).click(), true)`); await sleep(500); };
    await pick(/star/i); ok("PR-star", await ev(`document.querySelector("#reader-bar .rb-star").getAttribute("aria-pressed") === "true"`), "Star, from there, stars the turn");
    await pick(/search|find/i); const f = await ev(`(() => { const e = document.querySelector(".sb-find:not([hidden]), .cl-dlg, dialog[open]"); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.right, r.top, innerWidth]; })()`);
    ok("PR-find", f && f[0] >= -1 && f[1] <= f[3] + 1 && f[2] >= -1, "…and the search opens, whole", f); await shot("room-find"); await K.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await ev(`(document.querySelector("dialog[open]")?.close(), true)`);
    // (the box: opens where it's tapped, stays open with words in it, and is one row again without)
    await go(short); await tap("#editor"); x = await now();
    ok("PR-open", !x.slim && await ev(`document.querySelector("#editor").contains(document.activeElement)`), "tapped, the box opens, with the caret in it", x);
    await K.send("Input.insertText", { text: "a draft" }); await ev(`(document.activeElement.blur(), true)`); await sleep(400); ok("PR-draft", !(await now()).slim, "with a draft it stays open", await ev(`[document.querySelector("#editor").innerText, document.activeElement?.tagName, document.querySelector("#editor").innerHTML.slice(0, 400)]`));
    await tap("#editor"); for (let i = 0; i < 9; i++) { for (const type of ["keyDown", "keyUp"]) await K.send("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }); }
    await ev(`(document.activeElement.blur(), true)`); await sleep(400); ok("PR-shut", (await now()).slim, "emptied and left: one row again", await ev(`document.querySelector("#editor").innerText`));
    await tap("#agent-opts .om-line"); const m = await ev(`(() => { const r = document.querySelector(".om-menu")?.getBoundingClientRect(); return r && [r.left >= 0, r.right <= innerWidth, r.top >= 0]; })()`);
    ok("PR-model", m?.every(Boolean), "the model's sign in the one row opens its choice, whole", m); await shot("room-model"); await K.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(200);
    await tap("#attach-add"); ok("PR-plus", await ev(`(() => { const r = document.querySelector("#plus-menu")?.getBoundingClientRect(); return !!r && r.left >= 0 && r.right <= innerWidth && r.top >= 0; })()`), "+ opens its menu, whole"); await tap("#log");
  }

  // ---- pictures, and the measure with a turn running, a question, the keyboard
  await size(390, 844);
  await go(short); await shot("room-short"); await go(long); await ev(`(document.querySelector("#log").scrollTop = 1e9, true)`); await sleep(1800); await shot("room-long"); await scroll(300); await shot("room-long-scrolled");
  await go(longName); await shot("room-name");
  await go(long, "turns"); await shot("room-list"); await tap("#reader-list .rl-row"); await ev(`(document.querySelector("#log").scrollTop = 1e9, true)`); await sleep(300); await shot("room-turn-end"); await scroll(60); await shot("room-turn");
  await go(asks); A.chats.set(asks, { mode: "default" }); A.chats.send(asks, { id: "m-ask", text: "ask make all" }); await sleep(1500); x = await now(); row("PR-asks", x, "a question waiting: still one row over it"); await shot("room-asks");
  await size(390, 470); await go(short); await tap("#editor"); x = await now(); row("PR-keyboard", x, "the keyboard open"); await shot("room-keyboard");
  await size(390, 844); await go(short); A.chats.send(short, { id: "m-slower", text: "slower, please" }); await until(`!document.querySelector("#stop").hidden`, 8000); await sleep(300); x = await now();
  row("PR-running", x, "a turn running: Stop is where Send was", x.slim && x.stop && !x.send); await shot("room-running");
  await K.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] }); await go(long); await shot("room-dark");
});
