// ci: web-artifacts-hosts.1 order=99 runner=bun chrome
// A long chat on a host of which only the end is here (hostlink/host-chats.ts, page/host-past.ts), in headless Chromium, is
// as it is when all of it is: its formulas have the macros defined in earlier questions and replies, however long those are,
// the last definition winning; find goes through every match in order, those in what its tools gave too, and a result of
// Search chats opens there; a tool's output comes also after a reply that came in thousands of pieces; and the file its
// agent made at its beginning is open beside it the first time it's shown.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-part.mjs
import { join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { chatId, filler, synthChat, turnEvents } from "../../host/test/synth-chats.mjs";
import { hostPage } from "./host-page-kit.mjs";

const J = JSON.stringify, SMALL = chatId(9), T = 260;
await hostPage("host-part", { ms: 0 }, async (K) => {
  const { ok, ev, seen, until, send, sleep, home } = K, chats = join(home, ".lab-box", "chats");
  const ev1 = (i, event) => ["turn.event", { turn_id: `t${i}`, agent: "claude", event }];
  // (a reply that comes in `n` small pieces, then `last`)
  const inPieces = (i, n, last) => { const all = turnEvents(i, { agent: "X" }), k = all.findIndex(([, p]) => p.event?.type === "text_delta"), d = (text) => ev1(i, { ...all[k][1].event, text }); return [...all.slice(0, k), ...Array.from({ length: n }, (_, j) => d(`word${j} `)), d(last), ...all.slice(k + 1)]; };
  let n = 10;
  const made = (title, o) => { const id = chatId(++n); synthChat(chats, { id, title, turns: T, at: Date.now() - n * 1e6, ...o }); return id; };
  const SIZES = [10, 350, 450, 2000];
  const DEF = SIZES.map((size) => made(`Defined after ${size}`, { turns: 900, events: (i) => (i === 5 ? inPieces(5, size, "\n\nwrite $\\newcommand{\\zed}{\\mathbb{Z}}\\zed$ from now on") : turnEvents(i, i === 898 ? { agent: "Answer 898: so $\\zed/2$ it is" } : {})) }));
  const AGAIN = made("Defined again", { say: (i) => (i === 2 ? { person: "Question 2: $\\newcommand{\\xyztest}{A}\\xyztest$" } : i === 3 ? { agent: "Answer 3: rather $\\renewcommand{\\xyztest}{Z}\\xyztest$" } : i === T ? { agent: `Answer ${T}: so $\\xyztest$ it is` } : {}) });
  const STEER = made("Defined on both sides of a steer", { say: (i) => (i === 3 ? { agent: "Answer 3: $\\newcommand{\\xyztest}{A}\\xyztest$", steer: ["$\\renewcommand{\\xyztest}{B}\\xyztest$", " $\\renewcommand{\\xyztest}{C}\\xyztest$"] } : i === T ? { agent: `Answer ${T}: so $\\xyztest$ it is` } : {}) });
  const DRAFT = made("Defined for the box only", { say: (i) => (i === 2 ? { person: "Question 2: $\\newcommand{\\xyztest}{Y}\\xyztest$" } : {}) });
  const ECHO = made("Three of them", { turns: 1, say: () => ({ calls: 1, person: "Question 1: an echoterm", output: `${filler(1, 60)} echoterm ${filler(2, 20)}`, agent: "Answer 1: the echoterm" }) });
  const SOLE = made("One in an output", { say: (i) => (i === T - 1 ? { calls: 1, output: `${filler(1, 90)} soleword ${filler(2, 90)}` } : {}) });
  const PIECES = made("In small pieces", { turns: 1, events: () => { const all = turnEvents(1, { calls: 1, output: `${filler(3, 80)} the end of it` }), end = all.pop(), call = all.splice(2, 2); return [...all.slice(0, 3), ...Array.from({ length: 4000 }, (_, j) => ev1(1, { type: "text_delta", message: "m1", revision: 1, text: `${j ? "" : "Answer 1: "}w${j} ` })), ...call, end]; } });
  const FILE = made("With a file", { events: (i) => { const all = turnEvents(i); if (i === 2) all.splice(-1, 0, ev1(2, { type: "artifact", id: "f1", kind: "markdown", title: "The plan", body: "# The plan\n\nstep one of it" })); return all; } });
  synthChat(chats, { id: SMALL, title: "Small one", turns: 1, at: Date.now() });
  const calls = [], call0 = VerbTable.prototype.call;
  // (`reading`: its host is still reading its chats, and finds nothing yet)
  // (`slow`: what's defined in the chat is searched for a while)
  let reading = false, slow = false;
  VerbTable.prototype.call = async function (name, raw, ctx) {
    calls.push([name, raw]);
    if (slow && name === "chat.search" && /^\\/.test(raw?.query ?? "")) await sleep(2500);
    const r = await call0.call(this, name, raw, ctx);
    return reading && name === "chat.search" && r.result ? { result: { ...r.result, hits: [], reading: { done: 1, total: 4 } } } : r;
  };
  // (the new editor in the box, which these pages have off)
  await ev(`(localStorage.setItem("sagebrush-md-editor", "1"), true)`);
  const H = K.host("lab box", { origins: [] });
  await K.pair(H);
  const log = `document.querySelector("#log")`;
  const pick = async (id) => { await until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`); await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${id}" && /Answer \\d+:/.test(${log}.textContent)`, 8000); };
  const math = (i) => `[...document.querySelectorAll("#log .msg")].find((x) => x.textContent.startsWith("Answer ${i}:"))?.querySelector(".math")`;

  // ---- its first time shown: the file made in its second turn is beside it
  await pick(SMALL); await pick(FILE);
  ok("PA-file", await seen(`/step one of it/.test(document.querySelector("#artifacts")?.textContent ?? "") && !!document.querySelector("#artifacts").getClientRects().length`, 6000), "a file made at a long chat's beginning is open beside it the first time it's shown", await ev(`document.querySelector("#artifacts")?.textContent.slice(0, 200)`));

  // ---- macros
  for (const [j, size] of SIZES.entries()) {
    // (the first: its host has only begun to read its chats)
    reading = !j;
    await pick(DEF[j]);
    if (reading) { await sleep(1500); reading = false; }
    ok(`PA-def-${size}`, await seen(`(() => { const m = ${math(898)}; return !!m && /<mi mathvariant="double-struck">Z</.test(m.innerHTML) && !m.querySelector(".katex-error"); })()`, 12000), `a macro defined in an early reply, after ${size} small pieces of it${j ? "" : ", its host still reading its chats at first"}`, await ev(`(${math(898)})?.innerHTML?.slice(0, 300)`));
  }
  await pick(AGAIN);
  ok("PA-again", await seen(`/<mi>Z</.test((${math(T)})?.innerHTML ?? "")`, 8000), "one defined in a question and again in a reply: the last definition", await ev(`(${math(T)})?.innerHTML?.slice(0, 300)`));

  await pick(STEER);
  ok("PA-steer", await seen(`/<mi>C</.test((${math(T)})?.innerHTML ?? "")`, 8000), "defined in a reply, in the steer that splits it and after that: the last one", await ev(`(${math(T)})?.innerHTML?.slice(0, 300)`));
  // (the box has its formula before the definition has come)
  slow = true;
  await pick(DRAFT); await sleep(300); await ev(`(() => { const e = document.querySelector("#editor textarea, #editor .mb-block"); for (const t of ["pointerdown", "pointerup"]) e?.dispatchEvent(new PointerEvent(t, { bubbles: true })); return true; })()`);
  await until(`!!document.querySelector("#editor .me-c")`, 10000); await ev(`(document.querySelector("#editor .me-c").focus(), true)`);
  await send("Input.insertText", { text: "so $\\xyztest$ then" }); await sleep(300);
  const early = await ev(`[...document.querySelectorAll("#editor .katex")].some((x) => /<mi>Y</.test(x.innerHTML))`); slow = false;
  ok("PA-draft", !early && await seen(`[...document.querySelectorAll("#editor .katex")].some((x) => /<mi>Y</.test(x.innerHTML))`, 10000), "a formula in the box, written before its macro's definition has come from the host: drawn with it then", [early, await ev(`document.querySelector("#editor")?.innerHTML.slice(0, 500)`)]);

  // ---- find, its host having read none of its chats
  reading = true;
  const key = async (k, code, more = {}) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: code, ...more }); };
  const find = async (q) => { await key("f", 70, { modifiers: 2 }); await until(`!!document.querySelector(".sb-find input")?.getClientRects().length`, 4000); await ev(`(() => { const i = document.querySelector(".sb-find input"); i.focus(); i.value = ${J(q)}; i.dispatchEvent(new Event("input")); return true; })()`); };
  const now = `(() => { const r = [...(CSS.highlights?.get("sb-find-cur") ?? [])][0]; return [document.querySelector(".sb-find-count").textContent, r?.toString() ?? "", !!r?.startContainer.parentElement?.closest("details")]; })()`;
  await pick(ECHO); await find("echoterm");
  await seen(`/^\\d of 3$/.test(document.querySelector(".sb-find-count").textContent)`, 8000);
  // (a chat just opened may still draw the row anew: its match is marked again a moment later)
  const marked = async (not) => { await seen(`${now}[0] !== ${J(not)} && ${now}[1] !== ""`, 4000); return ev(now); };
  const went = [await marked("")];
  for (let i = 0; i < 3; i++) { await ev(`(document.querySelector('button[title="Next match (Enter)"]').click(), true)`); went.push(await marked(went.at(-1)[0])); }
  const k0 = Number(went[0][0][0]);
  ok("PA-find-each", went.every(([c, w, inRow], i) => { const k = ((k0 - 1 + i) % 3) + 1; return c === `${k} of 3` && w === "echoterm" && inRow === (k === 2); }), "find goes to each match in turn, the one in a tool's output too", went);
  await key("Escape", 27);
  await pick(SOLE); await find("soleword");
  ok("PA-find-reading", await seen(`${now}[0] === "1 of 1" && ${now}[1] === "soleword"`, 8000), "…also while its host is still reading its chats", await ev(now));
  await key("Escape", 27);
  reading = false;

  // ---- a result of Search chats in an output that isn't here
  await ev(`(location.reload(), true)`); await sleep(500);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 15000);
  await ev(`(async () => { for (const d of await indexedDB.databases()) if (/host-chats/.test(d.name)) indexedDB.deleteDatabase(d.name); return true; })()`);
  await pick(PIECES);
  // ---- (first: an output after thousands of pieces)
  const n1 = calls.length;
  await ev(`(() => { for (const d of document.querySelectorAll("#log .turn details")) d.open = true; return true; })()`);
  ok("PA-pieces", await seen(`/the end of it/.test([...document.querySelectorAll("#log .turn details")].map((d) => d.textContent).join())`, 5000), "a tool's output after a reply that came in 4,000 pieces", calls.slice(n1).filter(([m]) => m === "chat.body"));
  await ev(`(document.querySelector('[aria-label="Search chats"], [title^="Search chats"]').click(), true)`);
  await until(`!!document.querySelector(".sb-cs input[type=search]")?.getClientRects().length`, 4000);
  await ev(`(() => { const i = document.querySelector(".sb-cs input[type=search]"); i.focus(); i.value = "soleword"; i.dispatchEvent(new Event("input")); return true; })()`);
  await seen(`document.querySelectorAll(".sb-cs-hit").length > 0`, 8000);
  await ev(`(document.querySelector(".sb-cs-hit")?.click(), true)`);
  ok("PA-search", await seen(`window.__sbFind.state().thread === "${SOLE}" && ${now}[0] === "1 of 1" && ${now}[1] === "soleword"`, 10000), "a result of Search chats in a tool's output that isn't here: its row opened, the match marked", await ev(now));

  // (find, which that opened, reads all of each chat shown)
  await key("Escape", 27); await until(`!document.querySelector(".sb-find input")?.getClientRects().length`, 4000);

  // ---- its host off, the page loaded anew: what's kept of the chat shows its file
  const file = `/step one of it/.test(document.querySelector("#artifacts")?.textContent ?? "") && !!document.querySelector("#artifacts").getClientRects().length`;
  // (the small one too: what this page kept was let go of above)
  await pick(SMALL); await sleep(1000);
  await pick(FILE); const had = await seen(file, 6000); await sleep(1500);
  await H.stop();
  await ev(`(location.reload(), true)`); await sleep(500);
  await until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${FILE}" && /Answer \\d+:/.test(${log}.textContent)`, 15000);
  ok("PA-file-off", had && await seen(file, 15000), "a long chat kept here, its host off: the file made at its beginning is beside it", await ev(`[document.querySelector("#artifacts")?.textContent.slice(0, 200), document.querySelector("#artifacts")?.getClientRects().length]`));
  // ---- …and opened from the list, the page having started on another chat: nothing but the lost connection says that no more of it comes
  const kept = await ev(`(async () => { const n = (await indexedDB.databases()).find((d) => /host-chats/.test(d.name))?.name; const db = await new Promise((yes) => { const r = indexedDB.open(n); r.onsuccess = () => yes(r.result); }); try { const all = await new Promise((yes) => { const r = db.transaction("chats").objectStore("chats").getAll(); r.onsuccess = () => yes(r.result); }); return JSON.parse(all.find((r) => r.chat === "${FILE}")?.part ?? "{}").from ?? 0; } finally { db.close(); } })()`);
  await pick(SMALL); await sleep(500);
  await ev(`(location.reload(), true)`); await sleep(500);
  await until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${SMALL}" && /Answer \\d+:/.test(${log}.textContent)`, 15000);
  await pick(FILE);
  ok("PA-file-side", kept > 0 && await seen(file, 15000), "…also when it's opened from the list after the page has started on another chat", [kept, await ev(`[document.querySelector("#artifacts")?.textContent.slice(0, 200), document.querySelector("#artifacts")?.getClientRects().length]`)]);
  VerbTable.prototype.call = call0;
});
