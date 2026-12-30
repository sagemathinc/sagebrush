// ci: web-hosts.1 order=72 runner=bun chrome
// The agents of a project, or of a host, sorted by the person (page/agent-order.ts, page/sidebar.ts), in headless Chrome with
// two hosts and real mouse, touch and key presses: a row dragged up or down in its own part, a line where it lands, Escape;
// into another part, to the place the line shows; the order stays as agents work, over a reload, and is the same in another
// browser of theirs, also when both sort at once; a new agent at the top; pinned ones among themselves; by the ⋯ menus.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-agent-order.mjs
import { rig, sleep, until } from "./projects-kit.mjs";

await rig("agents-agent-order", async (K) => {
  const { ok, P, H1, H2, seen } = K, js = JSON.stringify;
  const chat = (H, t) => K.chat(H, t), [a, b, c, d] = ["Ada", "Ben", "Cai", "Dot"].map((t) => chat(H1, t)), up = chat(H2, "Upgrade");
  /** An agent works: the latest of all then. */
  let n = 0;
  const works = async (H, id) => { await sleep(5); H.chats.send(id, { id: `w${++n}`, text: "Go on" }); await until(() => H.chats.list().find((x) => x.id === id)?.running !== true); };
  for (const x of [d, c, b, a]) await works(H1, x);
  await K.pair(H1); await K.pair(H2);
  // The last choice must be reachable even if the menu is taller than the window.
  for (const height of [300, 220]) {
    await K.size(1280, height); await K.press("#new");
    const fits = await P.ev(`(() => {
      const menu = document.querySelector(".new-menu"), last = menu.querySelector(".new-name input");
      if (!menu.firstElementChild.matches("button.on-host:focus") || !menu.lastElementChild.contains(last)) return false;
      last.scrollIntoView({ block: "nearest" });
      const r = last.getBoundingClientRect(), m = menu.getBoundingClientRect();
      return m.top >= 0 && m.bottom <= innerHeight && r.bottom <= m.bottom && r.top >= m.top &&
        last.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) &&
        (menu.scrollHeight <= menu.clientHeight || getComputedStyle(menu).overflowY === "auto");
    })()`);
    ok(fits && !(await P.ev(`!!document.querySelector("#new-project")?.checkVisibility()`)), `AO-short-${height}: the first computer has focus, the name comes last and is in reach and New project is only in the menu`);
    await K.press("#new");
  }
  await K.size(1280, 1400);
  // (the empty chat the page began with, shown once and left: it goes)
  /** The empty chats the page began with go. */
  const empties = async (Q) => { await Q.press(K.row(up)); for (let i = 0; i < 3 && (await Q.P.ev(`[...document.querySelectorAll("#threads .thread")].some((x) => x.textContent === "New chat")`)); i++) { await Q.P.ev(`([...document.querySelectorAll("#threads .trow")].find((x) => x.querySelector(".tname").textContent === "New chat").querySelector(".thread-more").click(), true)`); await Q.item("Delete"); await sleep(700); } };
  await empties(K);
  const lite = `host:${K.idOf(H1)}`, part = (Q, name) => Q.P.ev(`(${K.LIST}.find((s) => s[0] === ${js(name)}) ?? []).slice(1).join()`), is = async (name, want, Q = K) => ok1(await Q.seen(`(${K.LIST}.find((s) => s[0] === ${js(name)}) ?? []).slice(1).join() === ${js(want)}`, 8000), Q, name), ok1 = async (yes, Q, name) => (yes ? true : (console.log("  has", await part(Q, name)), false));
  const LINE = `(() => { const l = document.querySelector("#threads .drop-line"); if (!l) return ""; const y = l.getBoundingClientRect(), m = (y.top + y.bottom) / 2, rows = [...document.querySelectorAll("#threads .trow")], n = (r) => r?.querySelector(".tname").textContent ?? ""; return n(rows.findLast((r) => r.getBoundingClientRect().bottom <= m + 3)) + "|" + n(rows.find((r) => r.getBoundingClientRect().top >= m - 3)); })()`;
  const line = (Q = K) => Q.P.ev(LINE), box = (Q = K) => Q.P.ev(`document.querySelector("#threads .drop-here")?.dataset.says ?? ""`);
  /** a point in a row's upper or lower half */
  const by = (id, low = false, Q = K) => Q.P.ev(`(() => { const r = document.querySelector('${K.row(id)}').parentElement.getBoundingClientRect(); return { x: Math.round(r.left + 60), y: Math.round(r.top + r.height * ${low ? 0.8 : 0.2}) }; })()`);
  const LITE = "On lite", away = (Q = K) => Q.mouse("mouseMoved", { x: 900, y: 500 }, { buttons: 0, button: "none" });

  // ---- one part of the list, with the mouse (no project yet)
  ok(await is(LITE, "Ada,Ben,Cai,Dot"), "AO-first: by the latest activity");
  let g = await K.drag(K.row(d));
  await g.over(await by(b)); await sleep(80);
  ok((await line()) === "Ada|Ben" && !(await box()), "AO-line: over a row's upper half: a line above it", [await line(), await box()]);
  await g.shot("sort-line");
  await g.over(await by(b, true)); await sleep(80);
  ok((await line()) === "Ben|Cai", "…over its lower half: below it", await line());
  await g.over(await by(c, true)); await sleep(80);
  ok(!(await line()), "AO-same: where it is already: no line", await line());
  await g.over(await by(a));  await g.cancel(); await sleep(200);
  ok(await is(LITE, "Ada,Ben,Cai,Dot") && !(await line()) && !(await P.ev(`!!document.querySelector("#threads .dragging, .row-dragged") || !!localStorage.getItem("sb-agent-order-v1")`)), "AO-escape: Escape: as it was, and nothing is kept");
  g = await K.drag(K.row(d)); await g.over(await by(b)); await g.drop();
  ok((await part(K, LITE)) === "Ada,Dot,Ben,Cai", "AO-drop: let go: it's there at once, with the mouse still over the list", await part(K, LITE));
  ok(await P.ev(`!document.querySelector("dialog[open]") && !/Dot|sorted/.test(document.querySelector("#toast")?.textContent ?? "")`), "…and nothing asks or says anything", await K.said());
  await away();

  // ---- it stays
  await P.ev(`(window.__moved = 0, new MutationObserver(() => { const l = (${K.LIST}.find((s) => s[0] === "On lite") ?? []).slice(1).join(); if (l !== "Ada,Dot,Ben,Cai") window.__moved++; }).observe(document.querySelector("#threads"), { childList: true, subtree: true }), true)`);
  await works(H1, c); await works(H1, b); await sleep(2000);
  ok((await part(K, LITE)) === "Ada,Dot,Ben,Cai" && (await P.ev(`window.__moved`)) === 0, "AO-stays: agents work, and no row moves, not for a moment", [await part(K, LITE), await P.ev(`window.__moved`)]);
  const e = chat(H1, "Eve"); H1.chats.send(e, { id: "e1", text: "Hello" });
  ok(await is(LITE, "Eve,Ada,Dot,Ben,Cai"), "AO-new: a new agent is at the top");
  const f = chat(H1, "Fay"); H1.chats.send(f, { id: "f1", text: "Hello" }); await is(LITE, "Fay,Eve,Ada,Dot,Ben,Cai"); await works(H1, e); await sleep(1000);
  ok(await is(LITE, "Fay,Eve,Ada,Dot,Ben,Cai"), "…the newest first, whichever works");
  const { identifier } = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__drawn = []; new MutationObserver(() => { /* (a list half drawn: its next change) */ try { const l = document.querySelector("#threads") && (${K.LIST}.find((s) => s[0] === "On lite") ?? []).slice(1).join(); if (l && window.__drawn.at(-1) !== l) window.__drawn.push(l); } catch {} }).observe(document, { childList: true, subtree: true });` });
  await K.open(); await sleep(1500);
  ok((await P.ev(`window.__drawn.join(" ")`)) === "Fay,Eve,Ada,Dot,Ben,Cai", "AO-reload: the page opened again: in that order from its first drawing", await P.ev(`window.__drawn`));
  await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  ok(await until(() => [H1, H2].every((H) => [...H.global.all()].filter((k) => k.rec.kind === "order").length === 1)), "AO-record: both hosts have it for their other browsers");

  // ---- by the keyboard
  const key = async (name, code = name, more = {}) => { for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type: type === "rawKeyDown" && name === "Enter" ? "keyDown" : type, ...(name === "Enter" && type === "rawKeyDown" ? { text: "\r" } : {}), key: name, code, windowsVirtualKeyCode: { ArrowDown: 40, Enter: 13, ContextMenu: 93, Escape: 27 }[name], ...more }); };
  const items = () => P.ev(`[...document.querySelectorAll(".tmenu button")].map((b) => b.textContent)`), on = () => P.ev(`document.activeElement?.dataset.thread ?? document.activeElement?.className`);
  const pick = async (id, label) => { await P.ev(`(document.querySelector('${K.row(id)}').focus(), true)`); await key("ContextMenu"); await P.until(`!!document.querySelector(".tmenu")`); for (const t of await items()) { if (t === label) break; await key("ArrowDown"); } const at = await P.ev(`document.activeElement.textContent`); await key("Enter"); return at; };
  ok((await pick(d, "Move up")) === "Move up" && await is(LITE, "Fay,Eve,Dot,Ada,Ben,Cai") && (await on()) === d, "AO-key-up: Move up, by the keyboard alone: one place up, and the keyboard stays on it", await on());
  ok((await pick(d, "Move down")) === "Move down" && await is(LITE, "Fay,Eve,Ada,Dot,Ben,Cai") && (await on()) === d, "AO-key-down: Move down: back", await on());
  const menuOf = async (id) => { await P.ev(`(document.querySelector('${K.row(id)}').focus(), true)`); await key("ContextMenu"); await P.until(`!!document.querySelector(".tmenu")`); const l = await items(); await key("Escape"); return l.filter((t) => /^Move/.test(t)).join(); };
  ok((await menuOf(f)) === "Move down" && (await menuOf(c)) === "Move up" && (await menuOf(up)) === "", "AO-ends: at an end only the way there is, alone neither", [await menuOf(f), await menuOf(c), await menuOf(up)]);

  // ---- pinned ones
  await P.ev(`(document.querySelector('${K.row(b)}').focus(), true)`); await key("ContextMenu"); await K.item("Pin"); await is(LITE, "Ben,Fay,Eve,Ada,Dot,Cai");
  await P.ev(`(document.querySelector('${K.row(d)}').focus(), true)`); await key("ContextMenu"); await K.item("Pin");
  ok(await is(LITE, "Dot,Ben,Fay,Eve,Ada,Cai"), "AO-pinned: pinned ones above the others, in the order they had");
  g = await K.drag(K.row(d)); await g.over(await by(a)); await sleep(80);
  const stops = await line(); await g.drop();
  ok(stops === "Ben|Fay" && await is(LITE, "Ben,Dot,Fay,Eve,Ada,Cai"), "AO-pinned-drag: dragged among the others, it lands at the end of the pinned ones", stops);
  await away();
  for (const x of [b, d]) { await P.ev(`(document.querySelector('${K.row(x)}').focus(), true)`); await key("ContextMenu"); await K.item("Unpin"); await seen(`!document.querySelector('${K.row(x)} .tpin')`); }
  ok(await is(LITE, "Fay,Eve,Ada,Ben,Dot,Cai"), "…and no longer pinned, each is at its place again");

  // ---- into a project, to the place
  const S = await K.project("Sagebrush"), PJ = "Sagebrush", tags = (id) => H1.messages.tagsOf(id).join();
  for (const x of [e, f]) H1.messages.setAgent(x, { handle: x === e ? "eve" : "fay", tags: [S] });
  await works(H1, e); await works(H1, f); await is(PJ, "Fay,Eve");
  g = await K.drag(K.row(a)); await g.over(await by(e)); await sleep(80);
  ok((await line()) === "Fay|Eve" && (await box()) === "Move here", "AO-into-line: over a project's agents: the project is marked, and a line where it lands", [await line(), await box(), await K.list(), await by(e), await P.ev(`document.querySelector("#threads").scrollTop`)]);
  await g.shot("sort-into"); await g.drop();
  ok(await until(() => tags(a) === S) && await is(PJ, "Fay,Ada,Eve") && await is(LITE, "Ben,Dot,Cai"), "AO-into: it's in the project, at that place", tags(a));
  await P.ev(`(document.querySelector("#toast:not([hidden]) .toast-act").click(), true)`);
  ok(await until(() => tags(a) === "") && await is(PJ, "Fay,Eve") && await is(LITE, "Ada,Ben,Dot,Cai"), "AO-undo: Undo: where it was before");
  await away(); await works(H1, e);
  ok(await is(PJ, "Eve,Fay"), "…and the project goes by the latest activity, as before");
  g = await K.drag(K.row(a)); await g.over(await K.at(K.sec(S))); await sleep(80);
  ok((await box()) === "Move here" && !(await line()), "AO-heading: on its heading: into the project, and no place meant", [await line(), await box()]);
  await g.drop(); await until(() => tags(a) === S); await away(); await works(H1, f);
  ok(await is(PJ, "Fay,Eve,Ada") || await is(PJ, "Fay,Ada,Eve"), "…so it still goes by the latest activity");

  // ---- the ⋯ of a project, and back
  const pmenu = async (sel) => { await P.ev(`(document.querySelector('${sel} .thread-more').click(), true)`); const l = await P.ev(`[...document.querySelectorAll(".tmenu button")].map((b) => (b.getAttribute("aria-checked") === "true" ? "✓ " : "") + b.textContent)`); await key("Escape"); return l.join(); }, SORT = "Sort by latest activity", NAME = "Sort by name";
  /** Its item pressed. */
  const sort = async (sel, Q = K) => { await Q.P.ev(`(document.querySelector('${sel} .thread-more').click(), true)`); await Q.item(SORT); };
  ok((await pmenu(K.sec(S))) === `About…,Rename,✓ ${SORT},${NAME}`, "AO-no-sort: a project nobody sorted: ticked in its menu", await pmenu(K.sec(S)));
  g = await K.drag(K.row(e)); await g.over(await by(f)); await g.drop();
  const last = await P.ev(`(${K.LIST}.find((s) => s[0] === "Sagebrush") ?? []).slice(1).at(-1)`);
  await g.drop(); await away(); await works(H1, f);
  if (last === "Eve") throw new Error("Eve wasn't sorted up");
  await sleep(500);
  ok((await pmenu(K.sec(S))) === `About…,Rename,${SORT},${NAME}`, "AO-sorted: once it's sorted, no longer ticked", await pmenu(K.sec(S)));
  await K.shot("sort-done");
  const byHand = await part(K, PJ);
  await sort(K.sec(S));
  ok((await is(PJ, "Fay,Eve,Ada") || await is(PJ, "Fay,Ada,Eve")) && (await pmenu(K.sec(S))) === `About…,Rename,✓ ${SORT},${NAME}`, "AO-back: …and it goes by the latest activity again, ticked");
  // (turned off: the order it had before, also after a reload; and once more on)
  await K.open(); await sort(K.sec(S));
  ok(await is(PJ, byHand) && (await pmenu(K.sec(S))) === `About…,Rename,${SORT},${NAME}`, "AO-off: turned off in the same menu: the order they had is back", [byHand, await part(K, PJ)]);
  await works(H1, f); await sleep(500); ok((await part(K, PJ)) === byHand, "…and stays as agents work", await part(K, PJ));
  await sort(K.sec(S)); await is(PJ, "Fay,Eve,Ada") || await is(PJ, "Fay,Ada,Eve"); await away();
  const heads = () => P.ev(`document.querySelector('${K.sec(lite)} .tcount').getBoundingClientRect().x`), x0 = await heads();
  ok((await pmenu(K.sec(lite))) === `${SORT},${NAME}` && (await pmenu(K.sec(`host:${K.idOf(H2)}`))) === `✓ ${SORT},${NAME}`, "AO-host-menu: a host has a menu for it, sorted or not", [await pmenu(K.sec(lite)), await pmenu(K.sec(`host:${K.idOf(H2)}`))]);
  await works(H1, d); await works(H1, c);
  await sort(K.sec(lite));
  ok(await is(LITE, "Cai,Dot,Ben") && (await pmenu(K.sec(lite))) === `✓ ${SORT},${NAME}` && (await heads()) === x0, "…back by activity, and the heading's counts stay where they are", [x0, await heads()]);

  // ---- by their names, and back to the order they had
  {
    const press = async (label) => { await P.ev(`(document.querySelector('${K.sec(S)} .thread-more').click(), true)`); await K.item(label); };
    await press(SORT); const hand = await part(K, PJ); await press(NAME);
    ok(await is(PJ, "Ada,Eve,Fay") && (await pmenu(K.sec(S))) === `About…,Rename,${SORT},✓ ${NAME}`, "AO-name: by name, ticked", [await part(K, PJ), await pmenu(K.sec(S))]);
    await works(H1, f); await K.open(); ok(await is(PJ, "Ada,Eve,Fay"), "…it stays, as agents work and after a reload", await part(K, PJ));
    await press(NAME); ok(await is(PJ, hand) && (await pmenu(K.sec(S))) === `About…,Rename,${SORT},${NAME}`, "…turned off: the order made by hand is back", [hand, await part(K, PJ)]);
    await press(NAME); await is(PJ, "Ada,Eve,Fay"); await away(); g = await K.drag(K.row(f)); await g.over(await by(e)); await g.drop(); await away();
    ok(await is(PJ, "Ada,Fay,Eve") && (await pmenu(K.sec(S))) === `About…,Rename,${SORT},${NAME}`, "AO-name-drag: one dragged: there it lands, the others stay, by hand from then on", [await part(K, PJ), await pmenu(K.sec(S))]);
    await press(SORT); await away();
  }

  // ---- two browsers
  const Q = await K.another(); await Q.size(1280, 1400); await Q.pair(H1); await Q.pair(H2);
  const keyOf = (R) => R.P.ev(`(async () => { const g = await (await import("/agents/global.js")).openGlobal(); const k = g.copy.key; g.stop(); return k; })()`), vouch = (R, k) => R.P.ev(`(async () => { const g = await (await import("/agents/global.js")).openGlobal(); await g.copy.vouch(${js(k)}, true); g.stop(); return true; })()`);
  const kp = await keyOf(K), kq = await keyOf(Q); await vouch(K, kq); await vouch(Q, kp);
  // (what it has from before it was known whose it is: asked once)
  await Q.open({ asked: true });
  const KEEP = `[...document.querySelectorAll("dialog[open] button")].find((x) => x.textContent === "Keep them")`;
  if (await Q.seen(`!!${KEEP}`, 5000)) { await sleep(300); const q = await Q.P.ev(`(() => { const r = ${KEEP}.getBoundingClientRect(); return { x: r.left + 20, y: r.top + 10 }; })()`); await Q.mouse("mousePressed", q); await Q.mouse("mouseReleased", q); await Q.seen(`!${KEEP}`); }
  await empties(Q);
  ok(kp !== kq && await is(LITE, "Cai,Dot,Ben", Q) && await is(PJ, await part(K, PJ), Q), "(another browser of theirs, with the same list)");
  await P.ev(`(document.querySelector('${K.row(b)}').focus(), true)`); await key("ContextMenu"); await K.item("Move up");
  ok(await is(LITE, "Cai,Ben,Dot") && await is(LITE, "Cai,Ben,Dot", Q), "AO-two: sorted in one browser: the same in the other");
  await sort(K.sec(lite)); await is(LITE, "Cai,Dot,Ben", Q); await sleep(500);
  await Q.P.send("Page.bringToFront"); await sort(K.sec(lite), Q);
  ok(await is(LITE, "Cai,Ben,Dot", Q) && await is(LITE, "Cai,Ben,Dot"), "AO-off-two: by the latest activity in one, turned off in the other: the order it had, in both", [await part(K, LITE), await part(Q, LITE)]);
  // (a menu left open while the other browser changes it: the press wants what is so already)
  await Q.P.ev(`(document.querySelector('${K.sec(lite)} .thread-more').click(), true)`);
  await P.send("Page.bringToFront"); await sort(K.sec(lite)); await is(LITE, "Cai,Dot,Ben", Q); await sleep(300);
  await Q.P.send("Page.bringToFront"); await Q.item(SORT); await sleep(800);
  const same = await part(Q, LITE);
  await sort(K.sec(lite), Q);
  ok(same === "Cai,Dot,Ben" && await is(LITE, "Cai,Ben,Dot", Q) && await is(LITE, "Cai,Ben,Dot"), "…pressed in a menu that was open since before the other browser did: nothing more happens, and the order isn't lost", [same, await part(Q, LITE)]);
  await Q.P.send("Page.bringToFront"); g = await Q.drag(K.row(d)); await g.over(await by(c, false, Q)); await g.drop(); await away(Q);
  ok(await is(LITE, "Dot,Cai,Ben", Q) && await is(LITE, "Dot,Cai,Ben"), "…and the other way");
  // (by name in one: in the other too, and nothing left that the hosts wouldn't take)
  const named = async () => { await P.ev(`(document.querySelector('${K.sec(lite)} .thread-more').click(), true)`); await K.item(NAME); };
  await P.send("Page.bringToFront"); await named();
  const names = await is(LITE, "Ben,Cai,Dot") && await is(LITE, "Ben,Cai,Dot", Q);
  ok(names && await P.until(`!JSON.parse(localStorage.getItem("sb-agent-order-v1") ?? "{}").unsaved?.length`, 5000).then(() => true, () => false), "AO-name-two: by name in one browser: so in the other, and the hosts have it", [await part(Q, LITE), await P.ev(`localStorage.getItem("sb-agent-order-v1")`)]);
  await named(); ok(await is(LITE, "Dot,Cai,Ben") && await is(LITE, "Dot,Cai,Ben", Q), "…turned off: the order made by hand, in both", await part(Q, LITE));
  // (both at once, neither knowing of the other's)
  const press = (R, id, label) => R.P.ev(`(document.querySelector('${K.row(id)}').parentElement.querySelector(".thread-more").click(), [...document.querySelectorAll(".tmenu button")].find((x) => x.textContent === ${js(label)}).click(), true)`);
  await Promise.all([press(K, b, "Move up"), press(Q, d, "Move down")]);
  await sleep(3000);
  const both = [await part(K, LITE), await part(Q, LITE)];
  ok(both[0] === both[1] && both[0].split(",").sort().join() === "Ben,Cai,Dot", "AO-at-once: both sort at once: the same list in both, and every agent in it", both);

  // ---- by touch
  await P.send("Page.bringToFront"); await P.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const finger = (type, p) => P.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] }), order = both[0].split(","), id = { Ben: b, Cai: c, Dot: d };
  const open1 = () => P.ev(`document.querySelector("#threads .thread.on")?.dataset.thread ?? ""`), shown = await open1();
  let p = await by(id[order[2]]);
  await finger("touchStart", p); await sleep(750);
  const held = await P.ev(`!!document.querySelector(".tmenu")`), top = await by(id[order[0]]);
  for (let k = 1; k <= 8; k++) { await finger("touchMove", { x: p.x, y: Math.round(p.y + ((top.y - p.y) * k) / 8) }); await sleep(30); }
  const l1 = await line(), gone = !(await P.ev(`!!document.querySelector(".tmenu")`));
  await K.shot("sort-touch");
  await finger("touchEnd");
  ok(held && gone && l1.endsWith(`|${order[0]}`) && await is(LITE, [order[2], order[0], order[1]].join()), "AO-touch: a finger held on a row, then moved: the menu goes, a line shows, and it lands there", { held, gone, l1 });
  p = await by(id[order[0]]);
  await finger("touchStart", p); await sleep(750); await finger("touchEnd"); await sleep(600);
  ok(await P.ev(`!!document.querySelector(".tmenu")`) && (await open1()) === shown && await is(LITE, [order[2], order[0], order[1]].join()), "AO-touch-menu: held and let go: the chat's menu stays open, no chat is opened and nothing moves", [await items(), shown, await open1()]);
  await K.item("Move up");
  ok(await is(LITE, [order[0], order[2], order[1]].join()), "…and Move up is there too");
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: false });

  // ---- this browser's own
  const mine = [];
  for (const t of ["One", "Two", "Three"]) { await P.ev(`(document.querySelector('#threads .thost[data-key="browser"] .tnew-host').click(), true)`); await P.until(`!!document.querySelector("#threads .thread.on") && !${js(mine)}.includes(document.querySelector("#threads .thread.on").dataset.thread)`); mine.push(await open1()); await pick(mine.at(-1), "Rename"); await P.until(`!!document.querySelector("input.trename")`); await P.send("Input.insertText", { text: t }); await key("Enter"); }
  await is("In this browser", "Three,Two,One");
  g = await K.drag(K.row(mine[0])); await g.over(await by(mine[2])); await g.drop(); await away();
  ok(await is("In this browser", "One,Three,Two") && (await pmenu(`#threads .thost[data-key="browser"]`)) === `Sort by newest,${NAME}`, "AO-own: this browser's own chats are sorted the same way");
  // (one nobody sorted, turned off: it stays as it is now)
  const HOST2 = K.sec(`host:${K.idOf(H2)}`), up2 = chat(H2, "Second"); await works(H2, up); await works(H2, up2);
  const name2 = await P.ev(`${K.LIST}.find((s) => s.includes("Upgrade"))[0]`); await is(name2, "Second,Upgrade");
  // (the pointer over the list keeps it still, whatever its agents do: what is seen is what stays)
  await K.mouse("mouseMoved", await by(up2), { buttons: 0, button: "none" }); await works(H2, up); await sleep(450);
  const shows = await part(K, name2); await sort(HOST2); await away(); await sleep(1500);
  const told = await K.said(); await works(H2, up); await sleep(1000);
  ok(shows === "Second,Upgrade" && (await part(K, name2)) === shows && /stay in this order/.test(told) && (await pmenu(HOST2)) === `${SORT},${NAME}`, "AO-freeze: turned off where nobody had sorted: it stays as it was then, and the page says so", [await part(K, name2), told]);
  await sort(HOST2); ok(await is(name2, "Upgrade,Second"), "…and back by the latest activity");
  await K.open();
  ok(await is("In this browser", "One,Three,Two") && !JSON.stringify([...H1.global.all()].map((k) => k.rec.data)).includes(mine[0]), "…after a reload too, and only here");

  // ---- one that only this browser has keeps its place, whoever sorts the others
  const l = (await part(K, PJ)).split(","), who = { Fay: f, Eve: e, Ada: a };
  g = await K.drag(K.row(mine[0])); await g.over(await by(who[l[1]])); await g.drop(); await away();
  ok(await is(PJ, [l[0], "One", l[1], l[2]].join()) && await is(PJ, l.join(), Q), "AO-only-here: a chat of this browser's own among a project's: here it is at its place, and elsewhere it isn't listed");
  await sleep(1500); await press(Q, who[l[2]], "Move up");
  ok(await is(PJ, [l[0], l[2], l[1]].join(), Q) && await is(PJ, [l[0], "One", l[2], l[1]].join()), "…and the other browser sorts the rest: it stays where it was");

  // ---- a new chat put elsewhere before anything was sent in it
  await K.press("#new"); await K.item("On lite"); await P.until(`(document.querySelector("#threads .thread.on")?.dataset.thread ?? "").startsWith("host-")`);
  const fresh = await P.ev(`document.querySelector("#threads .thread.on").dataset.thread`), listNow = () => part(K, LITE);
  await P.ev(`(document.querySelector("#editor textarea, #editor .cm-content").focus(), true)`); await P.send("Input.insertText", { text: "Zebra crossing" });
  await press(K, fresh, "Move down"); const put = (await listNow()).split(",").indexOf("New chat");
  await K.press("#send-primary");
  const sent = await until(() => H1.chats.list().find((x) => x.title === "Zebra crossing")?.id, 15_000);
  ok(put === 1 && await seen(`!!document.querySelector('${K.row(sent)}')`) && await seen(`(${K.LIST}.find((s) => s[0] === ${js(LITE)}) ?? []).indexOf("Zebra crossing") === 2`), "AO-sent: a new chat moved down before its first message stays there once it's sent", [put, await listNow()]);

  // ---- two parts changed while the first is still being written
  const kept = (H, part) => JSON.stringify([...H.global.all()].find((k) => k.rec.kind === "order" && k.rec.of === `or-${part}`)?.rec.data ?? null), parts = [H1, H2].map((H) => K.idOf(H)), was = parts.map((x) => kept(H1, x));
  await P.ev(`new Promise((done) => { const r = indexedDB.open("sagebrush-global-v1"); r.onsuccess = () => { const db = r.result, t = db.transaction("records", "readwrite"), s = t.objectStore("records"), end = Date.now() + 15000; window.busy = true; t.oncomplete = () => db.close(); const read = () => { s.get("none").onsuccess = () => { if (window.busy && Date.now() < end) read(); }; }; read(); done(true); }; })`);
  for (const H of [H1, H2]) { await sort(K.sec(`host:${K.idOf(H)}`)); await away(); await sleep(400); }
  const slow = parts.every((x, i) => kept(H1, x) === was[i]); await P.ev(`(window.busy = false, true)`);
  ok(slow && await until(() => [H1, H2].every((H) => parts.every((x, i) => kept(H, x) !== was[i])), 8000), "AO-both: two parts sorted while this browser was slow to write: both reach every computer", [slow, was, parts.map((x) => kept(H2, x))]);

  // A browser without a paired computer starts a chat in one press. There is no heading for its Sort menu.
  const local = await K.another(), tab = local.P;
  await local.size(1280, 900);
  await tab.navigate(`${local.origin}/agents/?ui=next&speed=20&chat`);
  await tab.until(`!!document.querySelector("#threads .thread.on[data-thread]")`);
  const offer = await tab.ev(`document.querySelector("#new + #new-project")?.checkVisibility() && document.querySelector("#new-project").textContent.includes("New project")`);
  for (const title of ["Older", "Newer"]) {
    if (title === "Newer") {
      await local.press("#new");
      await tab.until(`document.querySelector("#threads .thread.on .tname")?.textContent === "New chat"`);
    }
    await local.press("#threads .thread.on + .thread-more"); await local.item("Rename");
    await tab.until(`!!document.querySelector("input.trename")`);
    await tab.send("Input.insertText", { text: title });
    await tab.ev(`(document.querySelector("input.trename").blur(), true)`);
    await tab.until(`document.querySelector("#threads .thread.on .tname")?.textContent === ${js(title)}`);
  }
  const namesHere = `[...document.querySelectorAll("#threads .tname")].map((e) => e.textContent).join()`;
  await tab.until(`${namesHere} === "Newer,Older"`);
  await local.press("#threads .trow:last-child .thread-more"); await local.item("Move up");
  await tab.until(`${namesHere} === "Older,Newer"`);
  await local.press("#threads .trow:first-child .thread-more");
  const reset = await tab.ev(`[...document.querySelectorAll(".tmenu button")].some((b) => b.textContent === "Sort by newest")`);
  if (reset) await local.item("Sort by newest");
  else await local.press("#threads .thread.on");
  ok(reset && await local.seen(`${namesHere} === "Newer,Older"`), "AO-local: after Move up without a heading, Sort by newest on a chat restores the order", await local.list());
  if (offer) {
    await local.press("#new-project");
    await tab.until(`!!document.querySelector("dialog.project-dlg[open] input")`);
    await tab.send("Input.insertText", { text: "First project" });
    await local.press("dialog.project-dlg[open] .row .primary");
  }
  ok(offer && await local.has("First project", []), "AO-project: New project is offered on the first visit, and makes a project without a paired computer", await local.list());
});
