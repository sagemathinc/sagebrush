// ci: web-artifacts.1 order=99 runner=bun chrome
// Bookmarks on the Agents page (page/bookmark-button.ts, page/bookmarks.ts, bookmarks/view.ts), in
// real Chrome with two hosts: the icon on a message, an answer and a chat; the page with what was bookmarked, searched and
// narrowed; a press that goes there; one taken off that stays in view until they leave; a host that's off and a chat that
// was deleted, whose words stay; another tab; signed out; a phone, and the keyboard alone.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-bookmarks.mjs   (SHOTS=<folder>: pictures)
import { VerbTable } from "../../host/src/verbs.ts";
import { rig, sleep, until } from "./projects-kit.mjs";

let hold = null; // (a chat is made on its host once this is done, or, if it gives an error, not)
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { const no = name === "chat.create" && await hold; return no || call0.call(this, name, raw, ctx); };

await rig("agents-bookmarks", async (K) => {
  const { ok, P, H1, H2, seen } = K, js = JSON.stringify;
  const sums = K.chat(H1, "Partial sums"), relay = K.chat(H2, "Relay tests"), other = K.chat(H1, "Homework");
  const say = async (H, chat, id, text) => { H.chats.send(chat, { id, text }); await until(() => H.chats.list().find((c) => c.id === chat)?.running !== true && true); };
  await say(H1, sums, "u1", "Why do the partial sums overshoot near the jump?"); await say(H2, relay, "u2", "Run the relay tests again"); await say(H1, other, "u3", `Number seven, my key is ghp_${"a1B2c3D4e5".repeat(4)}`);
  await K.pair(H1); await K.pair(H2); await K.open();
  const project = await K.project("Teaching");
  const marks = () => [...H1.global.all()].filter((r) => r.rec.kind === "mark");
  const go = async (id) => { await K.press(K.row(id)); await P.until(`!!document.querySelector('#log .turn .mark-msg') && document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 20_000); await sleep(200); };
  const click = async (sel) => { const p = await K.at(sel, "center"); await K.mouse("mouseMoved", { ...p }, { button: "none", buttons: 0 }); await K.mouse("mousePressed", p); await K.mouse("mouseReleased", p); };
  const LIST = `[...document.querySelectorAll("#marks-page .k-e")].map((e) => e.innerText.replace(/\\s+/g, " ").trim())`, list = () => P.ev(LIST);
  const has = (re, n, ms = 8000) => seen(`(() => { const l = ${LIST}; return l.length === ${n} && l.some((x) => ${re}.test(x)); })()`, ms);
  const type = (q) => P.ev(`(() => { const i = document.querySelector("#marks-page input"); i.value = ${js(q)}; i.dispatchEvent(new Event("input")); return true; })()`);
  const pressed = (sel) => P.ev(`document.querySelector(${js(sel)})?.getAttribute("aria-pressed")`), U = "#log .user > .mark-msg", T = "#log .turn > .mark-msg", C = ".top .mark-chat", ROW = "#side-marks";

  ok(await P.ev(`document.querySelector("#side-marks").textContent.trim() === "Bookmarks and history"`), "the sidebar names both Bookmarks and history");

  // ---- the icon
  await go(sums);
  const shows = (sel) => P.ev(`getComputedStyle(document.querySelector(${js(sel)})).opacity`);
  // (this Chrome has no pointer that hovers, as a phone: there the icons always show, as Copy does; with one, as Copy too)
  ok((await shows(T)) === "0.8" && (await shows(U)) === "0.8" && await P.ev(`[...document.styleSheets].flatMap((x) => [...x.cssRules]).some((x) => x.selectorText === ".copy-msg" && x.style.opacity === "0")`), "it shows where a message's Copy does", [await shows(T), await shows(U)]);
  const apart = await P.ev(`[".user", ".turn"].map((q) => { const l = [...document.querySelectorAll("#log " + q + " > .copy-msg")].map((b) => b.getBoundingClientRect()).sort((a, b) => a.left - b.left); return l.length >= 3 && l.every((r, i) => !i || r.left >= l[i - 1].right - 0.5) && l[0].left >= 0; })`);
  ok(apart.every(Boolean), "beside Copy link and Copy, over neither", apart);
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  // (on a phone they're in the message's own "…", at a finger's size; a bookmark that's there stays in sight beside it)
  const tap = async (e) => { const p = await P.ev(`(() => { const r = (${e}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`); await P.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] }); await P.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(300); };
  const MENU = `[...document.querySelectorAll("#chat-more-menu button")]`, dots = (q) => `document.querySelector("#log ${q} > .msg-more")`;
  // (each message's "…": whole in the window, over neither its words nor its name, and what a finger there presses)
  const more = () => P.ev(`[".user", ".turn"].map((q) => { const row = document.querySelector("#log " + q + ":has(> .copy-msg)"), b = row.querySelector(":scope > .msg-more"); b?.scrollIntoView({ block: "center" }); const r = b?.getBoundingClientRect();
    if (!r) return null;
    const words = []; const all = document.createTreeWalker(row, NodeFilter.SHOW_TEXT); for (let n; (n = all.nextNode());) { if (!n.data.trim() || !n.parentElement.checkVisibility()) continue; const x = document.createRange(); x.selectNodeContents(n); words.push(...[...x.getClientRects()].filter((c) => c.width > 2 && c.height > 2)); }
    return { one: row.querySelectorAll(":scope > .msg-more").length, size: [r.width, r.height], in: r.left >= 0 && r.right <= innerWidth, over: words.filter((c) => c.left < r.right - 0.5 && r.left < c.right - 0.5 && c.top < r.bottom - 0.5 && r.top < c.bottom - 0.5).length, words: words.length, hit: b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)), loose: [...row.querySelectorAll(":scope > .copy-msg")].filter((x) => x.checkVisibility()).length }; })`);
  const fits = (l) => l.every((x) => x && x.one === 1 && x.size.every((n) => n >= 43.5) && x.in && !x.over && x.words > 0 && x.hit && !x.loose);
  const menuRows = () => P.ev(`${MENU}.map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent, w: r.width, h: r.height, in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, cut: b.scrollWidth > b.clientWidth + 1, hit: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b, top: r.top, bottom: r.bottom }; })`);
  const whole = (l, all) => all.every((t) => l.some((x) => x.t === t)) && l.every((x, i) => x.w >= 36 && x.h >= 36 && x.in && !x.cut && x.hit && (!i || x.top >= l[i - 1].bottom - 0.5));
  const ALL = ["Copy", "Copy link", "Bookmark"];
  for (const [w, h] of [[320, 568], [390, 844]]) {
    await K.size(w, h, true); await sleep(200);
    for (const large of [false, true]) {
      // (a browser that draws no letters smaller than 16 px: the buttons' and the name's)
      if (large) { await P.ev(`(document.head.append(Object.assign(document.createElement("style"), { id: "large", textContent: "#log :is(.copy-msg, .msg-more, .who, .who *), #chat-more-menu * { font-size: 16px !important; }" })), true)`); await sleep(100); }
      const at = await more(), menus = {};
      for (const q of [".user", ".turn"]) {
        await P.ev(`(${dots(q)}.scrollIntoView({ block: "center" }), true)`); await tap(dots(q)); menus[q] = await menuRows();
        if (q === ".turn") await K.shot(`messages-${large ? "large-" : ""}${w}`);
        await tap(dots(q)); // (the same press shuts it)
      }
      const open = await P.ev(`${MENU}.length`);
      ok(fits(at) && [".user", ".turn"].every((q) => whole(menus[q], ALL)) && !open, large ? `…also with letters of 16 px at least at ${w} px: none over another, nor over the name` : `At ${w} px by touch, the message's and the answer's “…” is 44 px across, and each button in it at least 36 px and apart`, { open, at: fits(at) || at, menus: Object.values(menus).map((l) => whole(l, ALL) || l.map((x) => [x.t, Math.round(x.top), Math.round(x.bottom), x.in, x.cut, x.hit].join())) });
    }
    await P.ev(`(document.querySelector("#large").remove(), true)`);
    // (a bookmark made by a finger, seen on the message, and taken off again by one)
    const there = () => marks().filter((m) => m.rec.data && !m.rec.data.gone); // (one taken off is kept as gone)
    const shown = `(() => { const b = document.querySelector(${js(T)}); return b.checkVisibility() && b.getAttribute("aria-pressed") === "true"; })()`, pick = async (re) => { await tap(dots(".turn")); await tap(`${MENU}.find((b) => ${re}.test(b.textContent))`); };
    await pick(/^Bookmark$/); const on = await seen(shown), kept = await until(() => there().length === 1, 15_000); await K.shot(`marked-${w}`);
    await pick(/ookmark/); const gone = await seen(`!document.querySelector(${js(T)}).checkVisibility()`), none = await until(() => there().length === 0, 15_000);
    ok(on && !!kept && gone && !!none, `At ${w} px by touch, Bookmark in an answer's “…” bookmarks it, which shows there, and takes the bookmark off again`, { on, kept: !!kept, gone, none: !!none, left: there().length });
  }
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: false }); await K.size(1500, 900); await sleep(250);
  await click(T);
  ok(await seen(`document.querySelector(${js(T)}).getAttribute("aria-pressed") === "true"`), "one press at an answer bookmarks it");
  await P.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 }); await sleep(250);
  ok((await shows(T)) === "1" && (await shows(U)) === "0.8", "…and it stays in sight there, and only there");
  await K.shot("chat");
  await click(C);
  ok(await seen(`document.querySelector(${js(C)}).getAttribute("aria-pressed") === "true"`), "…and one in the chat's header the chat");
  ok(await until(() => marks().length === 2, 15_000), "they're on the host, as the person's records", marks().length);
  H2.messages.setAgent(relay, { handle: "relay", tags: [project] });
  await go(relay); await seen(`document.querySelector("#threads .thost[data-key='project:${project}']")`); await sleep(300);
  ok((await pressed(C)) === "false" && (await pressed(T)) === "false", "another chat has none");
  await click(U);
  await go(other); await click(U);
  ok(await until(() => marks().length === 4, 15_000) && !JSON.stringify(marks()).includes("ghp_"), "a key in a message's words isn't kept", marks().map((m) => m.rec.data.lines));

  // ---- the page
  await K.press(ROW);
  ok(await has(/Why do|partial sums overshoot/, 4) && /^\?bookmarks/.test(await P.ev("location.search")) && (await P.ev("document.title")).startsWith("Bookmarks"), "the page has all four, at an address of its own", [await list(), await P.ev("location.search")]);
  const l = await list();
  ok(/Number seven.*\[key\].*You in Homework · lite/.test(l[0]) && /Run the relay tests again You in Relay tests · big-server/.test(l[1]) && /^Partial sums Why do the partial sums overshoot near the jump\? Chat with Claude Code · lite/.test(l[2]) && /Claude Code in Partial sums · lite/.test(l[3]), "the newest first, each with its words, whose, and where", l);
  await K.shot("page");
  await type("RELAY again");
  ok(await has(/relay tests/, 1), "searched: all the words, in what is said or where", await list());
  await type("nothing has this"); ok((await list()).length === 0 && /No bookmark fits/.test(await P.ev(`document.querySelector("#marks-page").innerText`)), "none that fits: said"); await type("");
  await P.ev(`(() => { const s = document.querySelector('#marks-page select[aria-label="Kind"]'); s.value = "chat"; s.dispatchEvent(new Event("change")); return true; })()`);
  ok(await has(/^Partial sums/, 1), "narrowed to chats", await list());
  await P.ev(`(() => { const s = document.querySelector('#marks-page select[aria-label="Kind"]'); s.value = ""; s.dispatchEvent(new Event("change")); return true; })()`);

  await P.ev(`(() => { const s = document.querySelector('#marks-page select[aria-label="Project"]'); s.value = ${js(project)}; s.dispatchEvent(new Event("change")); return true; })()`);
  ok(await has(/relay tests/, 1), "…and to a project", await list());
  await P.ev(`(() => { const s = document.querySelector('#marks-page select[aria-label="Project"]'); s.value = ""; s.dispatchEvent(new Event("change")); return true; })()`);

  // ---- going there, and back
  const at = (n) => `#marks-page .k-e:nth-child(${n}) .k-go`;
  await click(at(2));
  ok(await seen(`!document.body.classList.contains("marks-on") && document.querySelector("#threads .thread.on")?.dataset.thread === ${js(relay)} && !!document.querySelector("#log .msg-here")`), "a press goes to the message and marks it for a moment");
  await P.ev("(history.back(), true)");
  ok(await seen(`document.body.classList.contains("marks-on") && ${LIST}.length === 4`), "Back is the bookmarks again");
  await click(at(3));
  ok(await seen(`!document.body.classList.contains("marks-on") && document.querySelector("#threads .thread.on")?.dataset.thread === ${js(sums)}`), "…and a chat's shows the chat");
  await K.press(ROW); await has(/./, 4); await click(at(4));
  ok(await seen(`!document.body.classList.contains("marks-on") && !!document.querySelector("#log .turn .msg-here, #log .turn.msg-here") && !location.search.includes("bookmarks")`), "a message of the chat that lies behind it, too", await P.ev("location.search"));

  // ---- taken off
  await K.press(ROW); await has(/./, 4);
  await click("#marks-page .k-e:nth-child(2) .mark-b");
  ok(await until(() => marks().filter((m) => m.rec.data.gone).length === 1, 15_000) && (await list()).length === 4 && (await pressed("#marks-page .k-e:nth-child(2) .mark-b")) === "false", "taken off, it stays in view");
  const icons = () => P.ev(`[...document.querySelectorAll("#marks-page .k-e")].map((e) => [e.querySelector(".k-w").innerText, e.querySelector(".mark-b").getAttribute("aria-pressed") === "true"])`);
  await sleep(300);
  ok((await icons()).map(([, x]) => x).join() === "true,false,true,true", "…and its own icon is off, no other", await icons());
  await click("#marks-page .k-e:nth-child(2) .mark-b");
  ok(await until(() => marks().every((m) => !m.rec.data.gone), 15_000) && /relay tests again/.test((await list())[1]), "a second press puts it back where it was", await list());
  await click("#marks-page .k-e:nth-child(1) .mark-b"); await go(sums); await K.press(ROW);
  ok(await has(/relay/, 3), "once they've left it's gone from the list", await list());
  ok(await until(() => !JSON.stringify(marks()).includes("Number seven"), 15_000), "…and its words from the host");

  // ---- the keyboard alone
  await K.press(ROW); await P.ev(`(document.querySelector("#marks-page input").focus(), true)`);
  const key = async (k, code = k, vk = 0) => { for (const t of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type: t, key: k, code, windowsVirtualKeyCode: vk, ...(k === "Enter" && t === "keyDown" ? { text: "\r" } : {}) }); };
  await key("ArrowDown", "ArrowDown", 40); await key("ArrowDown", "ArrowDown", 40);
  ok(await P.ev(`document.activeElement === document.querySelector(${js(at(2))})`), "down from the search into the list");
  await key("Enter", "Enter", 13);
  ok(await seen(`!document.body.classList.contains("marks-on") && document.querySelector("#threads .thread.on")?.dataset.thread === ${js(sums)}`), "…and Enter goes there");
  await P.ev(`(document.querySelector(${js(U)}).focus(), true)`); await key("Enter", "Enter", 13);
  ok(await seen(`document.querySelector(${js(U)}).getAttribute("aria-pressed") === "true"`) && (await shows(U)) === "1", "a message's icon works with the keyboard");
  await key("Enter", "Enter", 13); await seen(`document.querySelector(${js(U)}).getAttribute("aria-pressed") === "false"`);

  // ---- over the board, and it over this
  await K.press("#side-board"); await seen(`document.body.classList.contains("board-on")`); await K.press(ROW);
  ok(await seen(`document.body.classList.contains("marks-on") && !document.body.classList.contains("board-on") && document.querySelector("#board-page").checkVisibility() === false`), "in the board's place");
  await K.press("#side-board");
  ok(await seen(`document.body.classList.contains("board-on") && !document.body.classList.contains("marks-on") && /[?&]board/.test(location.search) && !/bookmarks/.test(location.search)`), "…and the board in its place", await P.ev("location.search"));
  await P.ev("(history.back(), true)");
  ok(await seen(`document.body.classList.contains("marks-on") && !document.body.classList.contains("board-on")`), "Back between them");

  // ---- a new chat, bookmarked while its host still makes it
  {
    await go(sums);
    const here = `document.querySelector("#threads .thread.on")?.dataset.thread ?? ""`, live = () => marks().filter((m) => !m.rec.data.gone).map((m) => m.rec.data), had = live().map((m) => m.to);
    let make = () => {}; hold = new Promise((r) => { make = r; });
    await K.press(`#threads .thost[data-key="host:${H1.transport.keys.id}"] .tnew-host`); await seen(`/^host-/.test(${here})`); await sleep(300);
    await click("#editor .mb, #editor .me-c, #editor textarea"); await P.send("Input.insertText", { text: "Bookmarked at once" }); await K.press("#send");
    await seen(`!!document.querySelector(${js(U)}) && /Bookmarked at once/.test(document.querySelector("#log").innerText)`); await sleep(200);
    const making = await P.ev(`/^host-/.test(${here})`);
    await click(C); await click(C); await click(U); await sleep(300);
    ok(making && live().length === had.length, "a new chat its host hasn't made yet: a press waits for that", live());
    await go(sums); hold = null; make();
    ok(await until(() => live().length === had.length + 2, 15_000), "…and counts once it's made, for the chat and a message, also with another chat in view", live());
    const id = H1.chats.list().find((c) => /Bookmarked at once/.test(c.title))?.id, l = live().filter((m) => !had.includes(m.to));
    ok(!!id && l.some((m) => m.kind === "chat" && m.to === id) && l.some((m) => m.kind === "message" && m.to.startsWith(`message:${id}/`) && m.lines === "Bookmarked at once") && (await pressed(C)) === String(had.includes(sums)), "…each its own, and none for the chat in view", l);
    await go(id); ok(await seen(`[${js(C)}, ${js(U)}].every((q) => document.querySelector(q).getAttribute("aria-pressed") === "true")`), "…and there its icons are on");
    await click(C); await click(U); await until(() => live().length === had.length, 15_000);
    // (its host couldn't make it: the message is in the box again, and goes from there as it was, or changed)
    for (const more of ["", " and changed"]) {
      const first = `Not made at first${more ? ", again" : ""}`, box = `(document.querySelector("#editor .mb, #editor .me-c, #editor textarea")?.innerText ?? "") + (document.querySelector("#editor textarea")?.value ?? "")`;
      hold = new Promise((r) => { make = r; });
      await K.press(`#threads .thost[data-key="host:${H1.transport.keys.id}"] .tnew-host`); await seen(`/^host-/.test(${here}) && !document.querySelector(${js(U)})`); await sleep(300);
      await click("#editor .mb, #editor .me-c, #editor textarea"); await P.send("Input.insertText", { text: first }); await K.press("#send");
      await seen(`!!document.querySelector(${js(U)})`); await sleep(200); await click(U); await sleep(300);
      make({ error: { code: -32000, message: "not now" } }); hold = null;
      const back = await seen(`(${box}).includes(${js(first)}) && !document.querySelector(${js(U)})`);
      if (more) { await click("#editor .mb, #editor .me-c, #editor textarea"); await sleep(200); await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35, modifiers: 2 }); await P.send("Input.insertText", { text: more }); }
      await K.press("#send"); await seen(`/^[a-z2-7]{16}$/.test(${here}) && !!document.querySelector(${js(U)})`);
      const now = await P.ev(here), of = () => live().filter((m) => m.to.startsWith(`message:${now}/`));
      if (!more) { ok(back && await until(() => of().length === 1, 15_000) && of()[0].lines === first && await seen(`document.querySelector(${js(U)}).getAttribute("aria-pressed") === "true"`), "a message its host couldn't take at first, sent again as it was: bookmarked", of()); await click(U); await until(() => live().length === had.length, 15_000); }
      else {
        ok(await seen(`/was changed before it was sent, so it isn't bookmarked/.test(document.querySelector("#toast").innerText)`, 6000), "…changed before it was sent again: said that it isn't", await P.ev(`document.querySelector("#toast").innerText`));
        await sleep(1000); ok(back && live().length === had.length && (await pressed(U)) === "false" && (await P.ev(`document.querySelector("#log .user").innerText`)).replace(/\s+/g, " ").includes(first + more), "…and nothing is kept of the words that didn't go", [await P.ev(`document.querySelector("#log .user").innerText`), await pressed(U), back, had.length, live().map((m) => m.to)]);
      }
    }
  }

  // ---- opened at its address; what's off and what's gone
  H1.chats.remove(sums); await K.stop(H2);
  await P.navigate(`${K.origin}/agents/?bookmarks&speed=20&n=1`);
  ok(await seen(`${LIST}.length === 3 && ${LIST}.filter((x) => /the chat was deleted/.test(x)).length === 2 && ${LIST}.some((x) => /big-server is off/.test(x))`, 30_000), "opened at its address: a deleted chat's words are there and say so, and a host's that is off", await list());
  await K.shot("gone");
  await click("#marks-page .k-e:nth-child(2) .k-go");
  ok(await seen(`/deleted/.test(document.querySelector("#toast").innerText)`, 3000) && (await P.ev(`document.body.classList.contains("marks-on")`)), "pressed, it says why, and stays");

  // ---- a phone
  await K.size(390, 844, true); await P.navigate(`${K.origin}/agents/?bookmarks&speed=20&n=2`); await has(/./, 3, 20_000);
  const wide = await P.ev(`({ over: document.querySelector("#marks-page").scrollWidth - innerWidth, small: [...document.querySelectorAll("#marks-page .k-e > .mark-b")].filter((b) => b.getBoundingClientRect().width < 28).length })`);
  ok(wide.over <= 0 && !wide.small, "on a phone it fits its width", wide);
  await K.shot("phone");
  await K.size(1500, 900);

  // ---- a chat's header in a window between the two: one row, its ✕ at the right end
  await go(other); const rows = [];
  for (const w of [820, 640, 500]) { await K.size(w, 844); await sleep(300); rows.push(await P.ev(`(() => { const l = [...document.querySelectorAll(".top button")].filter((b) => b.checkVisibility()).map((b) => b.getBoundingClientRect()), x = document.querySelector("#chat-close").getBoundingClientRect(); return Math.max(...l.map((r) => r.top)) < Math.min(...l.map((r) => r.bottom)) && l.every((r) => r.right <= x.right && r.right <= innerWidth) && l.sort((a, b) => a.left - b.left).every((r, i) => !i || r.left >= l[i - 1].right - 1); })()`)); }
  ok(rows.every(Boolean), "in a narrow window the header is one row, its buttons beside each other", rows);
  await K.size(1500, 900);

  // ---- signed out
  await P.navigate(`${K.origin}/agents/?bookmarks&speed=20&n=3`); await has(/./, 3, 20_000);
  await K.signed(null);
  ok(await seen(`document.readyState === "complete" && /^(Sign in to see your bookmarks\\.)?$/.test(document.querySelector("#marks-page")?.innerText ?? "?") && document.querySelector(${js(ROW)}).hidden`, 20_000), "signed out: nothing of them is on the page", await P.ev(`document.querySelector("#marks-page")?.innerText`));
});
