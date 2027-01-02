// ci: web-artifacts-hosts.1 order=98 runner=bun chrome
// A long chat on a host opens at its end (hostlink/host-chats.ts toEnd, page/host-past.ts), in headless Chromium: its last
// messages are there and it can be written in with nothing more of it loaded; what's before comes as one scrolls up, what's
// on the screen staying where it is, also as an equation above gets its height later; a tool's output comes as its row is
// opened; find, Turns, Copy and a link reach what isn't loaded; a page loaded again goes on from what it kept, which a page
// from before this takes for nothing; and a host from before this gives the end first, too, and then the rest.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-long.mjs
import { join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { chatId, filler, synthChat, turnEvents } from "../../host/test/synth-chats.mjs";
import { hostPage } from "./host-page-kit.mjs";

const J = JSON.stringify, LONG = chatId(1), BIG = chatId(2), OLD = chatId(3), FEW = chatId(4), FIND = chatId(5), ASK = chatId(6), SMALL = chatId(9), TURNS = 900;
await hostPage("host-long", { ms: 0 }, async (K) => {
  const { ok, ev, seen, until, send, sleep, home, origin, go } = K, dir = join(home, ".lab-box"), chats = join(dir, "chats");
  const say = (i) => (i === 3 ? { person: "Question 3: the first aardvark" } : i === 5 ? { person: "Question 5: write $\\newcommand{\\zed}{\\mathbb{Z}}\\zed$ from now on" } : i === 898 ? { agent: "Answer 898: so $\\zed/2$ it is" } : i === 870 ? { output: `${filler(1, 400)} a capybara deep in the output` } : i === 895 ? { output: `${filler(2, 400)} the end of it` } : i % 10 === 5 ? { agent: `Answer ${i}: $$\\begin{pmatrix} a & b \\\\ c & d \\\\ e & f \\end{pmatrix}$$ and ${filler(i, 30)}` } : {});
  synthChat(chats, { id: LONG, title: "Long one", turns: TURNS, say, at: Date.now() - 3e6 });
  synthChat(chats, { id: FIND, title: "To look in", turns: TURNS, say, at: Date.now() - 7e6 });
  synthChat(chats, { id: ASK, title: "To ask again", turns: TURNS, say, at: Date.now() - 8e6 });
  // (one turn of thousands of steps)
  const steps = () => { const all = turnEvents(4, { person: "Question 4: do all of it, please", agent: "Answer 4: all done", calls: 3000 }); return all; };
  synthChat(chats, { id: BIG, title: "Big turn", turns: 4, events: (i) => (i === 4 ? steps() : turnEvents(i)), at: Date.now() - 4e6 });
  synthChat(chats, { id: OLD, title: "On an older host", turns: TURNS, at: Date.now() - 5e6 });
  // (much of it in a few lines on the screen)
  synthChat(chats, { id: FEW, title: "Few lines", turns: 40, events: (i) => (i === 40 ? turnEvents(i, { calls: 900, agent: "Answer 40: short" }) : turnEvents(i)), at: Date.now() - 6e6 });
  synthChat(chats, { id: SMALL, title: "Small one", turns: 1, at: Date.now() });
  // (the host's calls; `at` one of them: held before the host sees it; `older`: it knows nothing of a chat's end)
  const calls = [], at = {}; let older = false;
  const call0 = VerbTable.prototype.call;
  VerbTable.prototype.call = async function (name, raw, ctx) {
    calls.push([name, raw]); const no = await at[name]?.(raw); if (no?.error) return no;
    if (older && (name === "chat.body" || name === "chat.files")) return { error: { code: -32601, message: "unknown method" } };
    const r = await call0.call(this, name, older && name === "chat.events" ? { conversation: raw.conversation, after: raw.after, ...(raw.max ? { max: raw.max } : {}) } : raw, ctx);
    return older && name === "chat.list" && r.result ? { ...r, result: { ...r.result, can: ["rename"] } } : r;
  };
  const asked = (chat, from = 0) => calls.slice(from).filter(([m, p]) => m === "chat.events" && p.conversation === chat).map(([, p]) => p);
  const H = K.host("lab box", { origins: [] });
  await K.pair(H);
  const log = `document.querySelector("#log")`, atEnd = `(${log}.scrollHeight - ${log}.scrollTop - ${log}.clientHeight < 5)`;
  const pick = async (id) => { await until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`); await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${id}"`, 5000); };
  const answers = () => ev(`[...document.querySelectorAll("#log .msg")].map((m) => Number(/^Answer (\\d+):/.exec(m.textContent)?.[1])).filter(Boolean)`);
  const gapless = (l) => l.every((n, i) => !i || n === l[i - 1] + 1);
  // (all that came is drawn: what's far from the screen holds its place first, as an empty box, and is drawn while the page is idle)
  const drawn = () => seen(`!${log}.querySelector(".not-yet")`, 20000);
  const places = () => ev(`(() => { const l = ${log}.getBoundingClientRect(); return [...document.querySelectorAll("#log .msg, #log .bubble")].map((m) => [m.textContent.replace(/\\s+/g, " ").slice(0, 24), m.getBoundingClientRect()]).filter(([, r]) => r.top >= l.top && r.top < l.bottom).map(([t, r]) => [t, Math.round(r.top)]); })()`);
  const stayed = (a, b, by = 2) => { const m = new Map(b); return a.length > 0 && a.every(([t, y]) => Math.abs((m.get(t) ?? 1e9) - y) <= by); };
  await pick(SMALL);
  // (as Safari, which has no scroll anchoring of its own)
  await ev(`(document.head.append(Object.assign(document.createElement("style"), { textContent: "#log { overflow-anchor: none }" })), true)`);

  // ---- opened: its end, and nothing else of it; written in while nothing more comes
  let free; const held = new Promise((r) => (free = r));
  at["chat.events"] = (p) => (p.conversation === LONG && p.before ? held : undefined);
  const n0 = calls.length;
  await pick(LONG);
  const there = await seen(`/Answer ${TURNS}:/.test(${log}.textContent) && ${atEnd}`, 8000), first = (await answers())[0], got = asked(LONG, n0);
  ok("LO-opens", there && first > 600 && got[0]?.end === true && got[0].bytes <= 200_000, "a long chat opens with its last messages in view", { first, got });
  ok("LO-macro", await seen(`(() => { const m = [...document.querySelectorAll("#log .msg")].find((x) => x.textContent.startsWith("Answer 898:"))?.querySelector(".math"); return !!m && /<mi mathvariant="double-struck">Z</.test(m.innerHTML) && !m.querySelector(".katex-error"); })()`, 10000), "a formula with a macro that was defined at the chat's beginning, which isn't here: typeset with it", await ev(`[...document.querySelectorAll("#log .msg")].find((x) => x.textContent.startsWith("Answer 898:"))?.innerHTML.slice(0, 500)`));
  await K.say("written at once");
  ok("LO-write", await seen(`/stub reply to: written at once/.test(${log}.textContent) && ${atEnd}`, 10000), "…and can be written in before anything else of it has come", asked(LONG, n0));
  // (as a person's wheel does it: else the log goes on to its end as the answer is drawn)
  await sleep(500); await ev(`(${log}.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 })), ${log}.scrollTop = 0, true)`);
  // (more of what's here may still be drawn above: on up, as a person does; never back to the end)
  const ups = [];
  for (let i = 0; i < 30; i++) { await sleep(100); const [y, end] = await ev(`[${log}.scrollTop, ${atEnd}]`); ups.push(end ? "end" : Math.round(y)); if (y < 1 && i > 3) break; await ev(`(${log}.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 })), ${log}.scrollTop = 0, true)`); }
  ok("LO-line", !ups.includes("end") && await seen(`document.querySelector("#past-above span")?.getClientRects().length === 1 && document.querySelector("#past-above").textContent === "Loading earlier messages…"`, 4000), "at the top: a quiet line that earlier messages are on their way", { ups, line: await ev(`document.querySelector("#past-above")?.textContent`) });
  const x0 = await places();
  free(); delete at["chat.events"];
  await seen(`[...document.querySelectorAll("#log .msg")].some((m) => m.textContent.startsWith("Answer ${first - 1}:"))`, 5000); await sleep(700);
  ok("LO-line-still", stayed(x0, await places()), "…and as they come, what's on the screen stays where it is", { x0, now: await places() });

  // ---- scrolling up, a piece after the other
  let still = true, moved = null;
  for (let i = 0; i < 8; i++) {
    const a = (await answers())[0];
    await ev(`(${log}.scrollTop = 300, true)`);
    const x = await places();
    await seen(`Number(/^Answer (\\d+):/.exec([...document.querySelectorAll("#log .msg")][0]?.textContent)?.[1]) < ${a}`, 4000);
    await sleep(250);
    const y = await places();
    if (!stayed(x, y)) { still = false; moved ??= { x, y }; }
  }
  const all1 = await drawn(), l1 = await answers();
  ok("LO-up", all1 && gapless(l1) && l1[0] < first && l1.at(-1) === TURNS, "scrolling up brings what's before, without a gap", { from: first, to: l1[0], n: l1.length });
  ok("LO-up-still", still, "…with equations and tools among it: what's on the screen stays where it is", moved);

  // (a picture far above that gets its height only now)
  await ev(`(${log}.scrollTop = 5000, true)`); await sleep(300); await drawn();
  const x2 = await places(), n9 = (await answers()).length;
  await ev(`(document.querySelectorAll("#log .msg")[0].style.paddingBottom = "180px", true)`); await sleep(200);
  ok("LO-late-height", stayed(x2, await places()) && (await answers()).length === n9, "…nor does it move as something above gets its height later", { x2, now: await places() });

  // (…nor in a chat gone back to, held where it was left till one moves in it)
  await pick(SMALL); await pick(LONG); await sleep(400);
  const x4 = await places();
  await ev(`(document.querySelectorAll("#log .msg")[1].style.paddingBottom = "150px", true)`); await sleep(400);
  ok("LO-late-held", stayed(x2, x4, 6) && stayed(x4, await places()), "…nor in a chat gone back to, where it was left", { x2, x4, now: await places() });

  // ---- a tool's output
  const row = (i, k = 0) => `[...document.querySelectorAll("#log .turn")].find((t) => t.textContent.includes("Answer ${i}:"))?.querySelectorAll("details .left-out, details pre.out")[${k}]?.closest("details")`;
  const n1 = calls.length;
  await ev(`(() => { const t = [...document.querySelectorAll("#log .turn")].find((t) => t.textContent.includes("Answer 895:")); for (const d of t.querySelectorAll("details")) d.open = true; return true; })()`);
  ok("LO-output", await seen(`/the end of it/.test([...document.querySelectorAll("#log .turn")].find((t) => t.textContent.includes("Answer 895:")).textContent)`, 5000) && calls.slice(n1).some(([m]) => m === "chat.body"), "a tool's row opened: its output comes from the host", calls.slice(n1).map(([m]) => m));

  // ---- it stops by itself: what's far enough above isn't asked for
  // (what has come already may still be drawn, on a slow computer for a while: once that has ended)
  let n8, a8; for (let t = 0; t < 30; t++) { n8 = calls.length; a8 = (await answers())[0]; await sleep(900); if (asked(LONG, n8).length === 0 && (await answers())[0] === a8) break; }
  ok("LO-stops", asked(LONG, n8).length === 0 && a8 > 100 && (await answers())[0] === a8, "with enough above what's on the screen, nothing more is asked for", { a8, more: asked(LONG, n8) });

  // ---- loaded again: what was kept, and a page from before this has nothing of it
  await sleep(1500);
  const rows = await ev(`(async () => { const d = (await indexedDB.databases()).find((x) => /host-chats/.test(x.name)); const db = await new Promise((r) => { const q = indexedDB.open(d.name); q.onsuccess = () => r(q.result); }); const l = await new Promise((r) => { const q = db.transaction("chats").objectStore("chats").getAll(); q.onsuccess = () => r(q.result); }); db.close(); return l.map((x) => ({ chat: x.chat, last: x.last ?? null, part: !!x.part })); })()`);
  ok("LO-kept", rows.some((r) => r.chat === LONG && r.part && r.last === null), "a chat of which a part is here is kept as one, and without the number that an older page goes by", rows);
  await ev(`(${log}.scrollTop = 1e9, true)`);
  // (what's above gets its height just after one has scrolled there, twice)
  await ev(`(async () => { const frame = () => new Promise((r) => requestAnimationFrame(r)), l = [...document.querySelectorAll("#log .msg")]; for (const k of [12, 9]) { await frame(); await frame(); l.at(-k).style.paddingBottom = "80px"; } await frame(); return true; })()`); await sleep(400);
  ok("LO-late-end", await ev(atEnd), "at the chat's end, scrolled to: it stays there as something above gets its height later", await ev(`${log}.scrollHeight - ${log}.scrollTop - ${log}.clientHeight`));
  const n2 = calls.length;
  await go(`${origin}/agents/?speed=61&chat=${LONG}`);
  ok("LO-again", await seen(`/stub reply to: written at once/.test(${log}.textContent) && ${atEnd}`, 8000) && await drawn() && await ev(atEnd) && gapless(await answers()), "loaded again: at its end, from what was kept", asked(LONG, n2));

  // ---- find: early in it, and in an output that isn't here
  const find = async (q) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "f", code: "KeyF", windowsVirtualKeyCode: 70, modifiers: 2 }); await until(`!!document.querySelector(".sb-find input")?.getClientRects().length`, 4000); await ev(`(() => { const i = document.querySelector(".sb-find input"); i.focus(); i.value = ${J(q)}; i.dispatchEvent(new Event("input")); return true; })()`); };
  const marked = `[...(CSS.highlights?.get("sb-find-cur") ?? [])].map((r) => r.toString()).join()`;
  await pick(FIND); await until(`/Answer ${TURNS}:/.test(${log}.textContent)`, 8000);
  const n4 = calls.length;
  await find("aardvark");
  ok("LO-find", await seen(`${marked} === "aardvark" && document.querySelector(".sb-find-count").textContent === "1 of 1"`, 8000), "find in the chat reaches its beginning, which isn't loaded", await ev(`({ m: ${marked}, c: document.querySelector(".sb-find-count")?.textContent })`));
  await find("capybara");
  ok("LO-find-output", await seen(`${marked} === "capybara"`, 8000), "…and a word in a tool's output that isn't here", await ev(`({ m: ${marked}, c: document.querySelector(".sb-find-count")?.textContent, past: window.__sbFind?.past?.() })`));
  ok("LO-find-all", !calls.slice(n4).some(([m, p]) => m === "chat.search" && ["aardvark", "capybara"].includes(p.query)) && (await answers())[0] === 1, "…all of the chat is here for it: nothing depends on how far its host has read its chats", (await answers()).slice(0, 2));
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await ev(`(document.querySelector("#past-jump button")?.getClientRects().length && document.querySelector("#past-jump button").click(), true)`);

  // ---- its first message, without what's between
  await go(`${origin}/agents/?speed=66&chat=${LONG}`);
  // (it opens where it was left: to its end)
  await until(`!!document.querySelector("#log .turn") && !!document.querySelector("#threads .thost .conn.on")`, 15000); await sleep(800);
  await ev(`([...document.querySelectorAll("#past-jump button, #to-end")].find((b) => b.getClientRects().length)?.click(), true)`);
  await until(`${atEnd} && !document.body.classList.contains("past-shown")`, 10000); await sleep(300);
  await ev(`(${log}.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 })), ${log}.scrollTop -= 600, true)`);
  const START = `document.querySelector("#to-start")`, first1 = `(() => { const b = document.querySelector("#log .bubble"), y = b && b.getBoundingClientRect().top - ${log}.getBoundingClientRect().top; return ${log}.scrollTop === 0 && /^Question 1:/.test(b?.textContent ?? "") && y >= 0 && y < 200; })()`;
  await until(`${START}.getClientRects().length === 1`, 4000);
  const n6 = calls.length; let free6; const held6 = new Promise((r) => (free6 = r));
  at["chat.events"] = () => held6;
  await ev(`(${START}.click(), true)`); const waits = await seen(`${START}.disabled`, 2000); free6(); delete at["chat.events"];
  const to1 = await seen(first1, 8000), read6 = asked(LONG, n6);
  ok("LO-start", waits && to1 && read6.length <= 4 && read6.every((p) => p.after < 2000), "To the first message: there, with only the chat's beginning read", { waits, to1, read6 });
  ok("LO-start-back", await seen(`document.querySelector("#past-jump button")?.getClientRects().length === 1`, 2000) && await ev(`(document.querySelector("#past-jump button").click(), true)`) && await seen(`${atEnd} && !document.body.classList.contains("past-shown") && !${START}.disabled`, 10000), "…and Jump to latest goes back", await answers());
  await ev(`(document.activeElement?.blur(), true)`);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Home", code: "Home", windowsVirtualKeyCode: 36 });
  ok("LO-home", await seen(first1, 8000), "the Home key, too", await ev(`${log}.scrollTop`));
  await ev(`(document.querySelector("#past-jump button").click(), true)`); await until(`${atEnd} && !document.body.classList.contains("past-shown")`, 10000);
  // (gone somewhere else while the beginning is on its way: it stays there, whenever that comes)
  const slow = async (go, up = 600) => {
    await ev(`([...document.querySelectorAll("#past-jump button, #to-end")].find((b) => b.getClientRects().length)?.click(), true)`); await until(`${atEnd} && !document.body.classList.contains("past-shown")`, 10000); await sleep(300);
    await ev(`(${log}.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 })), ${log}.scrollTop -= ${up}, true)`); await until(`${START}.getClientRects().length === 1`, 4000); await sleep(200);
    let free, came = 0; const held = new Promise((r) => (free = r)), n = calls.length; at["chat.events"] = (p) => { if (p.after === 0) { came++; return held; } };
    await K.press(START); for (let i = 0; i < 40 && !came; i++) await sleep(50);
    await go(); const on = !(await ev(`${START}.disabled`)), x = await places(); free(); delete at["chat.events"]; await sleep(1200);
    return { came, on, stayed: stayed(x, await places()), past: await ev(`document.body.classList.contains("past-shown")`), n: asked(LONG, n).length };
  };
  const s1 = await slow(async () => { await K.press(`document.querySelector("#to-end")`); await until(atEnd, 3000); });
  ok("LO-start-latest", s1.came === 1 && s1.on && s1.stayed && !s1.past && await ev(atEnd), "To the latest message pressed before the beginning has come: at the end, and it stays there", s1);
  const s3 = await slow(async () => { await sleep(200); await ev(`(${log}.scrollTop = ${log}.scrollHeight, true)`); await until(atEnd, 3000); await sleep(200); }, 60);
  ok("LO-start-end", s3.came === 1 && s3.on && s3.stayed && !s3.past && await ev(atEnd), "…scrolled back to the very end meanwhile, from a few lines above it: it stays there", s3);
  const s4 = await slow(async () => { await sleep(200); }, 60);
  ok("LO-start-few", s4.came === 1 && !s4.on && s4.past && (await answers())[0] === 1, "…nothing done meanwhile, from there: the first message", s4);
  const s2 = await slow(async () => { await pick(SMALL); await sleep(300); await pick(LONG); await until(`!!document.querySelector("#log .turn")`, 5000); await sleep(500); });
  ok("LO-start-back-again", s2.came === 1 && s2.on && s2.stayed && !s2.past, "…another chat looked at meanwhile, and this one again: where it was left", s2);
  // (its host doesn't answer: said, and the chat stays)
  at["chat.events"] = (p) => (p.after === 0 ? { error: { code: -32000, message: "not now" } } : undefined);
  const x9 = await places(); await K.press(START);
  ok("LO-start-not", await seen(`/^Couldn't go to the first message: /.test(document.querySelector("#toast").textContent) && !${START}.disabled`, 4000) && stayed(x9, await places()), "it can't be had: that's said, and nothing moves", await ev(`document.querySelector("#toast").textContent`));
  delete at["chat.events"];
  await ev(`(document.querySelector("#to-end").click(), true)`); await until(atEnd, 4000);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await ev(`([...document.querySelectorAll("#past-jump button, #to-end")].find((b) => b.getClientRects().length)?.click(), true)`); await until(`${atEnd} && !document.body.classList.contains("past-shown")`, 10000);

  // ---- the rest of a chat, for find, that couldn't be had is asked for again by itself; Enter meanwhile: gone to as it comes
  await pick(ASK); await until(`/Answer ${TURNS}:/.test(${log}.textContent)`, 8000); await sleep(900);
  let free7, tries7 = 0; const held7 = new Promise((r) => (free7 = r));
  at["chat.events"] = (p) => (p.conversation === ASK && p.before ? (tries7++ ? held7 : { error: { code: -32000, message: "not now" } }) : undefined);
  await find("first aardvark"); const none7 = await seen(`document.querySelector(".sb-find-count").textContent === "None here"`, 5000);
  for (let i = 0; i < 40 && tries7 < 2; i++) await sleep(100);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await sleep(200); free7(); delete at["chat.events"];
  const inView7 = `(() => { const [r] = [...(CSS.highlights?.get("sb-find-cur") ?? [])], b = r?.getBoundingClientRect(), l = ${log}.getBoundingClientRect(); return !!b && b.top >= l.top && b.bottom <= l.bottom; })()`;
  ok("LO-find-enter", none7 && tries7 >= 2 && await seen(`${marked} === "first aardvark" && ${inView7} && document.querySelector(".sb-find-count").textContent === "1 of 1"`, 8000), "Enter while find asks its host again: the match is gone to as it comes", { none7, tries7, now: await ev(`[document.querySelector(".sb-find-count").textContent, ${marked}, ${inView7}]`) });
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });

  // ---- Turns
  await go(`${origin}/agents/?speed=62&chat=${LONG}`);
  await until(`/Answer ${TURNS}:/.test(${log}.textContent)`, 8000);
  await ev(`([...document.querySelectorAll("header button, .top button")].find((b) => /^Turns/.test(b.textContent.trim())).click(), true)`);
  const count = `document.querySelector("#reader-list .rl-count").textContent`;
  ok("LO-turns", await seen(`/^Latest \\d+ turns$/.test(${count}) && !document.querySelector("#reader-list .rl-before").hidden`, 5000), "the Turns view says that these are the latest, and that earlier ones aren't loaded", await ev(count));
  const words = `document.querySelector("#reader-list .rl-unread").textContent`, nums = `[...document.querySelectorAll("#reader-list .rl-num")].map((n) => n.textContent).join("")`;
  const first0 = await ev(`[${words}, ${nums}]`);
  ok("LO-turns-unnumbered", first0[1] === "" && first0[0] === "No unread", "no row has a number while the chat's first turn isn't here; all before them read: the count is of the whole chat", first0);
  await ev(`(document.querySelector("#reader-list .rl-all").click(), true)`);
  ok("LO-turns-all", await seen(`${count} === "${TURNS + 1} turns" && document.querySelector("#reader-list .rl-before").hidden`, 20000), "…Load all: all of them", await ev(count));
  // (read long ago, in another tab: its marks as that page left them, and nothing else of the chat kept here)
  await ev(`(async () => { for (const d of await indexedDB.databases()) if (/chat/i.test(d.name)) await new Promise((r) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = r; }); return true; })()`);
  await ev(`(localStorage.setItem("sb-host-reader-v1", JSON.stringify([{ host: ${JSON.stringify(H.transport.keys.id)}, chat: ${JSON.stringify(LONG)}, page: "another", base: {}, mine: { w: 1 } }])), true)`);
  await go(`${origin}/agents/?speed=62&chat=${LONG}`); await until(`/Answer ${TURNS}:/.test(${log}.textContent)`, 8000);
  await ev(`(document.body.classList.contains("reader-list") || [...document.querySelectorAll("header button, .top button")].find((b) => /^Turns/.test(b.textContent.trim())).click(), true)`);
  const of = await seen(`/^(\\d+) unread in the latest \\1 turns$/.test(${words})`, 10000), once = await ev(`document.querySelector("#reader-list .rl-count").hidden`), tip = await ev(`document.querySelector('.rd-toggle [data-view="turns"]').title`);
  ok("LO-turns-of", of && once && / unread in the latest \d+ turns/.test(tip), "others before these may be unread: the count says that it is of the latest turns, in the list and on the Turns button, and how many these are is said once", { now: await ev(`[${words}, ${count}]`), tip });
  // (one of them read: those before them aren't taken for read)
  await ev(`(document.querySelector("#reader-list .rl-row.unread").click(), true)`); await until(`!document.querySelector("#reader-bar").hidden`, 5000); await ev(`(document.querySelector("#reader-bar .rb-back").click(), true)`);
  ok("LO-turns-read", await seen(`((m) => m && Number(m[2]) === Number(m[1]) + 1)(/^(\\d+) unread in the latest (\\d+) turns$/.exec(${words}))`, 5000), "…one read: one fewer, still of the latest", await ev(words));
  const pos = await ev(`document.querySelector("#reader-bar .rb-pos").textContent`);
  ok("LO-turns-pos", /^Turn \d+ of the latest \d+$/.test(pos), "…and an open turn says which of the latest it is", pos);
  // (all of these read; then a message of their own, sent from an older one: nothing before the latest is read by that)
  for (let i = 0; i < 400 && await ev(`((r) => (r?.click(), !!r))(document.querySelector("#reader-list .rl-row.unread"))`); i++) { await until(`!document.querySelector("#reader-bar").hidden`, 5000); await ev(`(document.querySelector("#reader-bar .rb-back").click(), true)`); await until(`!document.querySelector("#reader-list").hidden`, 5000); }
  const none = await ev(words); await ev(`([...document.querySelectorAll("#reader-list .rl-row")].at(-3).click(), true)`); await until(`!document.querySelector("#reader-bar").hidden`, 5000);
  await K.say("from further up"); for (let i = 0; i < 100 && !H.chats.get(LONG).after(TURNS, 100_000).some((e) => e.method === "chat.message" && e.params.text === "from further up"); i++) await sleep(100); await sleep(300); await ev(`(document.querySelector("#reader-bar .rb-back").click(), true)`);
  ok("LO-turns-sent", /^No unread in the latest \d+ turns$/.test(none) && await seen(`/ in the latest \\d+ turns$/.test(${words})`, 5000), "…all of these read, and a message sent from an older one: the count is still of the latest, as those before them may be unread", [none, await ev(words)]);

  // ---- Copy, of a chat that isn't all here
  await ev(`(() => { window.copied = null; navigator.clipboard.write = async (l) => { window.copied = await (await l[0].getType("text/plain")).text(); }; navigator.clipboard.writeText = async (t) => { window.copied = t; }; return true; })()`);
  await pick(OLD); // (this host is a new one yet)
  await until(`/Answer ${TURNS}:/.test(${log}.textContent)`, 8000);
  const part = (await answers())[0];
  await ev(`(document.querySelector("#copychat").click(), true)`);
  ok("LO-copy", part > 100 && await seen(`!!window.copied`, 20000) && await ev(`(() => { const l = [...window.copied.matchAll(/^Answer (\\d+):/gm)].map((m) => Number(m[1])); return l.length === ${TURNS} && l.every((n, i) => n === i + 1); })()`), "Copy the chat, with only its end here: all of it is copied", { part, n: await ev(`window.copied?.length`) });

  // ---- a turn of thousands of steps, and one of which little shows
  await pick(BIG);
  ok("LO-big", await seen(`/Answer 4: all done/.test(${log}.textContent) && /Question 4: do all of it, please/.test(${log}.textContent) && !!document.querySelector("#log .turn .status.above")`, 8000), "a turn far longer than what's loaded: what was asked is there, and that steps between are still to come", await ev(`${log}.textContent.slice(0, 300)`));
  await pick(FEW);
  ok("LO-foot", await seen(`/Answer 40: short/.test(${log}.textContent)`, 8000) && await seen(`(() => { const a = [...document.querySelectorAll("#log .msg")].at(-1).getBoundingClientRect(), l = ${log}.getBoundingClientRect(); return l.bottom - a.bottom < 200; })()`, 3000), "one whose end is a few lines on the screen has them at the window's foot", await ev(`[...document.querySelectorAll("#log .msg")].at(-1).getBoundingClientRect().bottom`));
  const more = `document.querySelector("#past-above:not([hidden]) button[aria-disabled=false]")`, before = `[...document.querySelectorAll("#log .msg")].some((m) => /^Answer 39:/.test(m.textContent))`;
  const offered = await seen(`${more}?.textContent === "Load earlier messages"`, 8000);
  for (let i = 0; i < 20 && !(await ev(before)); i++) { await seen(`!!${more} || ${before}`, 5000); await ev(`(${more}?.click(), true)`); await sleep(200); }
  ok("LO-foot-more", offered && await seen(before, 5000) && await ev(atEnd), "…and a button over them brings what's before, above them");

  // ---- a host from before this
  older = true;
  await ev(`(async () => { for (const d of await indexedDB.databases()) if (/chat/i.test(d.name)) await new Promise((r) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = r; }); return true; })()`);
  await go(`${origin}/agents/?speed=63&chat=${SMALL}`);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  let go1; const held1 = new Promise((r) => (go1 = r)), n3 = calls.length;
  at["chat.events"] = (p) => (p.conversation === OLD && p.after < 3000 ? held1 : undefined);
  await pick(OLD);
  ok("LO-older", await seen(`/Answer ${TURNS}:/.test(${log}.textContent) && ${atEnd}`, 8000), "a host from before this: its chat's end first, too", asked(OLD, n3).slice(0, 4));
  await ev(`(${log}.scrollTop -= 200, true)`); await sleep(200);
  const x3 = await places();
  go1(); delete at["chat.events"];
  const whole = await seen(`!!document.querySelector("#log") && [...document.querySelectorAll("#log .msg")].filter((m) => /^Answer \\d+:/.test(m.textContent)).length === ${TURNS}`, 30000);
  ok("LO-older-all", whole && gapless(await answers()) && stayed(x3, await places()), "…then all the rest, by itself, and nothing on the screen moves", { n: (await answers()).length, x3, y: await places() });

  // ---- its host off, the page loaded again with only the chat's end kept
  older = false;
  await go(`${origin}/agents/?speed=64&chat=${LONG}`);
  await until(`/Answer ${TURNS}:/.test(${log}.textContent) && !!document.querySelector("#threads .thost .conn.on")`, 15000);
  await sleep(2000);
  H.stop();
  await until(`!document.querySelector("#threads .thost .conn.on")`, 10000);
  await go(`${origin}/agents/?speed=65&chat=${LONG}`);
  await until(`/Answer ${TURNS}:/.test(${log}.textContent)`, 12000);
  const found = `document.querySelector(".sb-find-count").textContent`, said = {};
  for (const [q, want] of [["aardvark", "None here"], ["capybara", "None here"], [`Answer ${TURNS}`, "1 of 1 here"]]) { await find(q); await seen(`${found} === "${want}"`, 8000); said[q] = [await ev(found), want]; }
  ok("LO-off-find", (await answers())[0] > 100 && Object.values(said).every(([a, b]) => a === b), "its host off, find says that it looked only in what's here", said);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await ev(`(${log}.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 })), ${log}.scrollTop = 0, true)`);
  const line = `document.querySelector("#past-above")?.textContent`, cannot = `${line} === "Couldn't load earlier messages: lab box can't be reached now"`;
  const told = await seen(cannot, 15000), lines = new Set();
  for (let i = 0; i < 40; i++) { lines.add(await ev(line)); await sleep(100); }
  ok("LO-off-up", told && lines.size === 1, "…and at the top, why what's before doesn't come", [...lines]);

  // ---- its host back: both go on by themselves, in the same page
  const first9 = (await answers())[0], again = () => K.host("lab box", { origins: [], port: H.transport.loopbackPort }), H2 = again();
  let now = first9;
  for (let i = 0; i < 90 && !(now < first9); i++) { await sleep(500); now = (await answers())[0]; }
  ok("LO-back-up", now < first9 && now > 100 && !/Couldn't/.test((await ev(line)) ?? ""), "its host back, what's before comes by itself", { first9, now, line: await ev(line) });
  H2.stop();
  await until(`!document.querySelector("#threads .thost .conn.on")`, 10000);
  await find("aardvark");
  const off = await seen(`${found} === "None here"`, 8000);
  again();
  const counted = off && await seen(`${found} === "1 found"`, 45000), n10 = asked(LONG).length;
  // (the arrow: the one there is isn't shown yet)
  const arrow = await ev(`(() => { const b = document.querySelector('button[title="Next match (Enter)"]'), on = !b.disabled; b.click(); return [b.textContent, on]; })()`);
  ok("LO-back-find", counted && arrow[1] && await seen(`${found} === "1 of 1" && ${marked} === "aardvark"`, 15000), "…and find, still open, looks in the whole chat, however soon that is", { off, counted, arrow, found: await ev(found) });
  await sleep(2500);
  ok("LO-back-once", asked(LONG).length === n10, "…and isn't asked again after that", asked(LONG).slice(n10));
  VerbTable.prototype.call = call0;
});
