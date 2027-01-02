// ci: web-hosts.1 order=73 runner=bun chrome
// A message's words are gone from where they were only once they're stored where they go (page/drafts.ts staysTill,
// onceStored; hostlink/sent-record.ts), in a chat that is there already, in headless Chromium against an assembled host
// whose answers can be held: the browser dies, its storage with room or full to the last characters. Back again, with
// room, each is at the host once, or in the box.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-full.mjs
import "../own-home.mjs";
import { hostPage } from "./host-page-kit.mjs";
import { inParts } from "./test-parts.mjs";
import { VerbTable } from "../../host/src/verbs.ts";

// (`door`: calls of this verb wait there, before it's done or after; let in, or lost, or refused)
let door = null;
const register = VerbTable.prototype.register, wait = (at, name) => (door?.name === name && door.at === at ? ((door.came = true), door.open) : null);
VerbTable.prototype.register = function (v) { return register.call(this, { ...v, handler: async (p, c) => { const how = await wait("before", v.name); if (how) throw new Error(how); const r = await v.handler(p, c); await wait("after", v.name); return r; } }); };
const hold = (name, at) => { let go; const open = new Promise((r) => (go = r)); door = { name, at, open, go, came: false }; };
const letIn = (how) => { door?.go(how); door = null; };

// (CHANCE=n: that many made at random, not the usual ones; SEED=n: from there)
const CHANCE = +(process.env.CHANCE ?? 12), SEED = +(process.env.SEED ?? 1), PARTS = 6;
const mine = await inParts(import.meta.url, PARTS, 47 + CHANCE + PARTS);
let k = 0;

await hostPage("agents-host-full", { ms: 5 }, async (K) => {
  const { ok, ev, until, sleep } = K, js = JSON.stringify, NAME = "lab box";
  const OFF = `!document.querySelector("#threads .thost .conn.on")`, ON = `!!document.querySelector("#threads .thost .conn.on")`;
  let H = K.host(NAME), n = 0;
  /** nothing more fits, but for a few characters */
  const fill = (gap = 60) => ev(`(() => { const s = localStorage; s.removeItem("sb-first-paint-v1"); s.removeItem("x-fill"); let l = 0, h = 6 * 1024 * 1024; while (h - l > 1) { const m = (l + h) >> 1; try { s.setItem("x-fill", ".".repeat(m)); l = m; } catch { h = m; } } s.setItem("x-fill", ".".repeat(Math.max(0, l - ${gap}))); return true; })()`);
  const room = () => ev(`(localStorage.removeItem("x-fill"), true)`);
  /** in how many boxes, as stored */
  const boxes = (t) => ev(`Object.values(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")).filter((d) => d.split("\\n\\n").includes(${js(t)})).length`);
  const enter = async () => { for (const type of ["keyDown", "keyUp"]) await K.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
  /** typed, and stored as the box's draft */
  const type = async (text, ms = 3000) => {
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const t of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type: t, x, y, button: "left", clickCount: 1 });
      await until(`!!document.querySelector("#editor textarea")`, 5000);
    }
    await ev(`(document.querySelector("#editor textarea").focus(), true)`); await K.send("Input.insertText", { text });
    for (const t = Date.now(); Date.now() - t < ms && !(await boxes(text)); ) await sleep(50);
  };
  const say = async (text, full) => { await type(text); if (full) await fill(full === true ? 60 : 0); await enter(); };
  const came = async () => { for (let i = 0; i < 300 && !door.came; i++) await sleep(50); if (!door.came) throw new Error(`nobody at the door of ${door.name}`); await sleep(200); };
  const said = (t) => H.chats.list().flatMap((c) => K.said(H, c.id)).filter((x) => x === t).length;
  /** The browser dies; back in a tab of its own (nothing of the old tab's). */
  const die = async (how, back = ON) => {
    void K.send("Page.crash"); await sleep(400); letIn(how);
    // (a call that went out as the page died has no answer)
    for (let i = 0; !(await Promise.race([K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }).then(() => true), sleep(5000)])); i++) if (i > 3) throw new Error("the browser doesn't answer");
    await sleep(400);
    await ev(`(localStorage.removeItem("x-fill"), sessionStorage.clear(), true)`);
    await K.go(`${K.origin}/agents/?ui=next&home&speed=${500 + ++n}`); await until(back, 30000);
  };
  const IN = (a) => `document.querySelector("#editor").innerText.includes(${js(a.slice(0, 16))}) || !!document.querySelector("#editor textarea")?.value.includes(${js(a.slice(0, 16))})`;
  const settled = async (name, t, what, too, both = false) => {
    let w, log = await ev(`localStorage.getItem("sb-host-sent-v1")?.replace(/x{9,}/g, "x")`);
    for (const t0 = Date.now(); Date.now() - t0 < (said(t) ? +(process.env.LOOK ?? 3000) : 12000); await sleep(200)) { w = [said(t), await boxes(t)]; if (w[0] + w[1] === 1) break; }
    // (its box's draft may have it still, where there was no room for more than how it's known: it goes from there as the
    //  chat is opened)
    const c = w[0] && w[1] ? H.chats.list().find((x) => K.said(H, x.id).includes(t)) : null;
    if (c) { await K.go(`${K.origin}/agents/?ui=next&speed=${500 + ++n}&chat=${c.id}`); await until(ON, 30000); for (let i = 0; i < 100 && (await boxes(t)); i++) await sleep(50); }
    // (and nothing more comes)
    await sleep(700); w = [said(t), await boxes(t)];
    ok(name, (w[0] + w[1] === 1 || (both && w.join() === "1,1")) && (!too || (await too())), `${what}: at the host once, or in a box${both ? " (or both)" : ""}`, [...w, log, await ev(`localStorage.getItem("sb-host-sent-v1")?.replace(/x{9,}/g, "x")`)]);
  };
  const big = (s) => `${s} ${"x".repeat(1500)}`;

  for (const ms of [0, 40]) {
    if (!mine(k++)) continue;
    // (a chat of this browser's own, whose record takes a moment to be written: a note, which goes as any message there does)
    const a = big(`fk-own-${ms}`), HAS = `document.querySelector("#log").innerText.includes("fk-own-${ms} ")`;
    await K.go(`${K.origin}/agents/?ui=next&home&speed=${800 + ms}`);
    const own = await ev(`(() => { const t = document.querySelector("#threads .thread"); t.click(); return t.dataset.thread; })()`);
    await until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(own)}`); await type(a);
    await ev(`(document.querySelector("#note").click(), true)`); await until(HAS, 5000); await sleep(ms); await die(undefined, `!!document.querySelector("#threads .thread")`);
    await K.go(`${K.origin}/agents/?ui=next&chat=${own}&speed=${850 + ms}`); await sleep(500);
    const w = [await ev(HAS), await boxes(a)];
    ok(`HF-own-${ms}`, w[0] || w[1] === 1, "sent in a chat of this browser's own, the browser dead before its record was surely written: in the chat, or in the box", w);
  }
  await K.pair(H); await K.chat(H);
  const fresh = async () => { await K.go(`${K.origin}/agents/?ui=next&home&speed=${500 + ++n}`); await until(ON, 30000); await ev(`(document.querySelector("#threads .thost .tnew-host").click(), true)`); await until(`/^host-/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`, 8000); await sleep(200); };
  for (const full of [false, true, "all"]) for (const at of ["before", "after"]) {
    if (!mine(k++)) continue;
    const a = big(`fa-${full}-${at}`); await K.chat(H); hold("chat.send", at); await say(a, full); await came(); await die(at === "before" ? "lost on the way" : "");
    await settled(`HF-sent-${full === "all" ? "none" : full ? "full" : "room"}-${at}`, a, `sent, and the browser dead ${at} its host took it, its storage ${full ? "full" : "with room"}`);
  }
  for (const full of [false, true]) {
    if (!mine(k++)) continue;
    // (its host says no: the words come back to the box)
    const a = big(`fb-refused-${full}`); await K.chat(H); hold("chat.send", "before"); await say(a, full); await came(); letIn("not now");
    await until(`document.querySelector("#editor").innerText.includes(${js(a.slice(0, 16))}) || !!document.querySelector("#editor textarea")?.value.includes(${js(a.slice(0, 16))})`); await sleep(500); await die();
    const w = [said(a), await boxes(a)];
    ok(`HF-refused-${full ? "full" : "room"}`, js(w) === "[0,1]", "refused by its host, then the browser dead: in the box once", w);
  }
  for (const full of [false, true, "all"]) {
    if (!mine(k++)) continue;
    // (no answer: taken back)
    const a = big(`fc-back-${full}`); await K.chat(H); hold("chat.send", "before"); await say(a); await came(); H.stop(); await until(OFF);
    const TAKE = `[...document.querySelectorAll("#log .att-actions button")].find((b) => b.textContent === "Take back")`; await until(`!!${TAKE}`); if (full) await fill(full === true ? 60 : 0);
    await ev(`(${TAKE}.click(), true)`); await sleep(700); letIn("lost on the way"); H = K.host(NAME); await die(); await sleep(2500);
    const w = [said(a), await boxes(a)];
    ok(`HF-back-${full === "all" ? "none" : full ? "full" : "room"}`, js(w) === "[0,1]", "taken back, then the browser dead: in the box once, and never sent", w);
  }
  for (const at of ["before", "after"]) {
    if (!mine(k++)) continue;
    // (its host said no; sent again as it is, with no room at all)
    const a = big(`fl-again-${at}`); await K.chat(H); hold("chat.send", "before"); await say(a); await came(); letIn("not now");
    await until(IN(a)); await sleep(700); await fill(0); await ev(`(document.querySelector("#editor textarea") ?? document.querySelector("#editor .mb-block")).click()`); hold("chat.send", at); await enter(); await came(); await die(at === "before" ? "lost on the way" : "");
    await settled(`HF-again-${at}`, a, `refused, sent again unchanged with no room left, and the browser dead ${at} its host took it`);
  }
  if (mine(k++)) {
    // (what its agent may do is being changed as it's sent; the browser dies, and the host doesn't take the change)
    const a = big("fm-mode"), c = await K.chat(H); hold("chat.set", "before");
    await ev(`(document.querySelector("#attach-add").click(), true)`); await until(`!!document.querySelector("#plus-menu button:nth-child(2)")`, 5000);
    await ev(`(document.querySelector("#plus-menu button:nth-child(2)").click(), true)`); await until(`!!document.querySelector('dialog.use-dlg input[value="plan"]')`, 5000);
    await ev(`(document.querySelector('dialog.use-dlg input[value="plan"]').click(), true)`); await came(); await ev(`(document.querySelector("dialog.use-dlg .use-x").click(), true)`);
    await say(a); await sleep(500); await die("the disk is full"); await sleep(1500);
    const w = [said(a), await boxes(a), H.chats.get(c).meta.mode ?? ""];
    ok("HF-mode", js(w) === `[0,1,""]`, "sent while what its agent may do was being changed, the browser dead, the change refused: in the box, not run", w);
  }
  for (const full of [false, "all"]) for (const [verb, at] of [["chat.create", "before"], ["chat.create", "after"], ["chat.send", "before"], ["chat.send", "after"]]) {
    if (!mine(k++)) continue;
    // (a new chat's first message)
    const a = big(`fn-${full}-${verb}-${at}`); await fresh(); hold(verb, at); await say(a, full); await came(); await die(at === "before" ? "lost on the way" : "");
    await settled(`HF-first-${full ? "none" : "room"}-${verb.slice(5)}-${at}`, a, `a new chat's first message, the browser dead ${at} its host did ${verb}, its storage ${full ? "full" : "with room"}`);
  }
  for (const [verb, at] of [["chat.create", "before"], ["chat.send", "before"], ["chat.send", "after"]]) {
    if (!mine(k++)) continue;
    // (in a new chat where one has waited for days, and asks: what is written there now goes at once, with no room left)
    const a = big(`ft-behind-${verb}-${at}`), old = `fu-old-${verb}-${at}`, id = `host-${Date.now().toString(36)}-behind`, days = Date.now() - 2 * 86_400_000;
    await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(400);
    await ev(`(sessionStorage.clear(), localStorage.setItem("sb-host-new-v1", ${js(js([{ id, host: H.transport.keys.id, key: id, choice: { agent: "claude", mode: "default" }, artifacts: [], page: "gone", at: days, typed: days, queue: [{ id: `m-${id}`, text: old, at: days }] }]))}), true)`);
    await K.go(`${K.origin}/agents/?ui=next&home&speed=${500 + ++n}`); await until(ON, 30000);
    const T = `document.querySelector('#threads .thread[data-thread="${id}"]')`; await until(`!!${T}`); await ev(`(${T}.click(), true)`); await until(`${T}?.classList.contains("on")`); await sleep(200);
    hold(verb, at); await say(a, "all"); await came(); await die(at === "before" ? "lost on the way" : "");
    // (the old one still waits, or is in a box; it isn't sent)
    await settled(`HF-behind-${verb.slice(5)}-${at}`, a, `written behind one that waits, no room left, the browser dead ${at} its host did ${verb}`, async () => !said(old) && ((await boxes(old)) > 0 || (await ev(`(localStorage.getItem("sb-host-new-v1") ?? "").includes(${js(old)})`))));
    await ev(`(localStorage.removeItem("sb-host-new-v1"), true)`);
  }
  if (mine(k++)) {
    // (written for the next message while the chat is made: under its new id only once there's room)
    const a = big("fo-first"), b = big("fp-next"); await fresh(); hold("chat.create", "before"); await say(a); await came(); await type(b); await fill(0); const w0 = await boxes(b);
    letIn(); for (let i = 0; i < 100 && !said(a); i++) await sleep(50); await sleep(300); const w1 = await boxes(b); await die();
    const w = [w0, w1, await boxes(b), said(a), said(b)];
    ok("HF-next", js(w) === "[1,1,1,1,0]", "words for the next message, the chat made meanwhile with no room left: stored all the while, in one box", w);
  }
  if (mine(k++)) {
    // (the next words, for which there's no room, as the first message arrives: what's stored of that goes from its box)
    const a = big("fv-first"), b = big("fw-next"); await fresh(); await type(a); await fill(200); hold("chat.create", "before"); await enter(); await came(); await type(b, 700); const w0 = await boxes(b);
    letIn(); for (let i = 0; i < 100 && !said(a); i++) await sleep(50); for (let i = 0; i < 60 && (await boxes(a)); i++) await sleep(100);
    const w = [w0, said(a), await boxes(a), said(b), await ev(IN(b))];
    ok("HF-next-none", js(w) === "[0,1,0,0,true]", "words for the next message, no room for them, the first one sent meanwhile: that one is in no box any more, and they're in theirs", w); await room();
  }
  if (mine(k++)) {
    // (the draft of a chat no list has yet: another draft that goes as the page starts doesn't take it along)
    const a = big("fj-unlisted"), id = "unlisted".padEnd(16, "a"), other = await K.chat(H); H.stop(); await until(OFF);
    await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(400);
    await ev(`(localStorage.setItem("sagebrush-agents-drafts-v1", ${js(js({ [id]: a, "0gone": "of a chat that is no more" }))}), true)`);
    await K.go(`${K.origin}/agents/?ui=next&speed=${500 + ++n}&chat=${other}`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(other)}`); await type("other words"); await sleep(500);
    const w = [await boxes(a), await boxes("other words"), await boxes("of a chat that is no more")];
    ok("HF-unlisted", js(w) === "[1,1,0]", "a draft of a host's chat that no list has, its host away: it stays as another is written, and one of no chat goes", w);
    H = K.host(NAME); await until(ON, 30000);
  }
  if (mine(k++)) {
    // (an answer written for a question that is closed meanwhile, moved to the message box: kept with the question till the
    //  box has it stored)
    const a = big("fi-answer"), c = await K.chat(H), KEPT = `(localStorage.getItem("sb-host-answers-v1") ?? "")`;
    await H.tools.call(c, "ask_person", { questions: [{ question: "Colour?" }] });
    await until(`!!document.querySelector("#host-ask button") || !!document.querySelector("#ask-drawer .ask")`, 8000);
    await ev(`(document.querySelector("#ask-drawer .ask") || document.querySelector("#host-ask button").click(), true)`);
    await until(`!!document.querySelector("#ask-drawer .ask textarea")`, 5000);
    await ev(`(document.querySelector("#ask-drawer .ask textarea").focus(), true)`); await K.send("Input.insertText", { text: a });
    await until(`${KEPT}.includes("fi-answer")`, 5000);
    H.chats.dismiss(c, H.chats.openQuestions(c)[0].id);
    await until(`!!document.querySelector("#ask-drawer .ask-move")`, 8000);
    await fill(); await ev(`(document.querySelector("#ask-drawer .ask-move").click(), true)`);
    await die();
    const w = [await boxes(a), await ev(`${KEPT}.split("fi-answer").length - 1`)];
    ok("HF-answer", w[0] + w[1] >= 1, "an answer moved to the message box, the storage full, then the browser dead: in the box or kept with its question", w);
  }
  for (const [name, was] of [["part", "yesterday"], ["again", "yes"], ["space", "yes "], ["tab", "yes\t"], ["last", "alpha\n\nyes "], ["first", " yes"]]) {
    if (!mine(k++)) continue;
    // (…and a short one, whose letters the box's draft has already, in another word or as the same words once before)
    await room(); const c = await K.chat(H), KEPT = `Object.values(JSON.parse(localStorage.getItem("sb-host-answers-v1") ?? "{}")).filter((x) => x?.text === "yes").length`;
    // (letter for letter: the marks this test's page may leave at the end aside)
    const BOXES = `Object.values(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")).map((x) => x.replace(/[\\u2060-\\u2064\\u200b-\\u200d\\ufeff]+$/, ""))`, HAS = `${BOXES}.some((x) => x === ${js(was)} || x.startsWith(${js(was + "\n\n")}))`;
    const PARTS = `${BOXES}.join("\\n\\n").split("\\n\\n").filter((x) => x === "yes").length`;
    await type(was, 700); const before = [await ev(PARTS), await ev(KEPT)];
    const raw = await ev(HAS);
    await H.tools.call(c, "ask_person", { questions: [{ question: "Colour?" }] });
    await until(`!!document.querySelector("#host-ask button") || !!document.querySelector("#ask-drawer .ask")`, 8000);
    await ev(`(document.querySelector("#ask-drawer .ask") || document.querySelector("#host-ask button").click(), true)`);
    await until(`!!document.querySelector("#ask-drawer .ask textarea")`, 5000);
    await ev(`(document.querySelector("#ask-drawer .ask textarea").focus(), true)`); await K.send("Input.insertText", { text: "yes" });
    await until(`${KEPT} === ${before[1] + 1}`, 5000);
    H.chats.dismiss(c, H.chats.openQuestions(c)[0].id);
    await until(`!!document.querySelector("#ask-drawer .ask-move")`, 8000);
    await fill(0);
    // (no draft is taken any more, whatever could make way for so short a one)
    await ev(`(() => { const P = Storage.prototype, set = P.setItem; P.setItem = function (k, v) { if (/draft|early/.test(k)) throw new DOMException("full", "QuotaExceededError"); return set.call(this, k, v); }; return true; })()`);
    await ev(`(document.querySelector("#ask-drawer .ask-move").click(), true)`); await sleep(900);
    await die();
    const w = [before, await ev(PARTS), await ev(KEPT), raw, await ev(HAS)];
    ok(`HF-answer-${name}`, raw && w[4] && w[1] + w[2] === before[0] + before[1] + 1, `a short answer moved to the message box, ${js(was)} in it and stored, no room for more, then the browser dead: in the box beside that or kept with its question`, w);
    await room();
  }
  if (mine(k++)) {
    // (messages that belong in a box, by the record: two of the same words, beside a draft that has their letters)
    await room(); const c = await K.chat(H); await type("yesterday", 700);
    const row = await ev(`(() => { const x = JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]")[0]; return x?.id ?? null; })()`);
    await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(400);
    await ev(`(() => { const at = Date.now(), k = "sb-host-sent-v1", l = JSON.parse(localStorage.getItem(k) ?? "[]"); for (const id of ["mtwin1", "mtwin2"]) l.push({ of: "", host: ${js(row)}, chat: ${js(c)}, id, text: "yes", at, alone: true, taken: true }); localStorage.setItem(k, JSON.stringify(l)); return true; })()`);
    await K.go(`${K.origin}/agents/?ui=next&speed=${500 + ++n}&chat=${c}`); await until(ON, 30000); await sleep(1500);
    // (as the box has it once more loaded: a draft of an earlier page's stays beside what is put in the box till then)
    await K.go(`${K.origin}/agents/?ui=next&speed=${500 + ++n}&chat=${c}`); await until(ON, 30000);
    const w = async () => (await ev(`document.querySelector("#editor").innerText + "\\n" + (document.querySelector("#editor textarea")?.value ?? "")`)).split(/\n+/).map((x) => x.trim()).filter(Boolean).sort().join();
    for (let i = 0; i < 60 && (await w()) !== "yes,yes,yesterday"; i++) await sleep(100);
    ok("HF-twins", (await w()) === "yes,yes,yesterday", "two messages of the same words that belong in the box, and a draft with their letters: each is there", await w());
  }
  for (const [name, two] of [["lines", ["if ready:\n    prepare()\nstart()", "if ready:\n    prepare()\n    start()"]], ["spaces", ["yes ", "yes"]]]) for (const drafted of [false, true]) {
    if (!mine(k++)) continue;
    // (…and two that differ only in their spaces, the first of them in the draft already or not)
    const left = drafted ? two.slice(1) : two;
    await room(); const c = await K.chat(H); if (drafted) await type(two[0], 700);
    const row = await ev(`(() => { const x = JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]")[0]; return x?.id ?? null; })()`);
    await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(400);
    const stored = `((JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")[${js(c)}] ?? "").replace(/[\\u2060-\\u2064\\u200b-\\u200d\\ufeff]+$/, ""))`, was = await ev(stored);
    await ev(`(() => { const at = Date.now(), k = "sb-host-sent-v1", l = JSON.parse(localStorage.getItem(k) ?? "[]"); ${js(left)}.forEach((text, i) => l.push({ of: "", host: ${js(row)}, chat: ${js(c)}, id: "m${name}${+drafted}" + i, text, at: at + i, alone: true, taken: true })); localStorage.setItem(k, JSON.stringify(l)); return true; })()`);
    for (let i = 0; i < 2; i++) { await K.go(`${K.origin}/agents/?ui=next&speed=${500 + ++n}&chat=${c}`); await until(ON, 30000); await sleep(1500); }
    const whole = [two, [...two].reverse()].map((l) => l.join("\n\n"));
    for (let i = 0; i < 60 && !whole.includes(await ev(stored)); i++) await sleep(100);
    const has = await ev(stored);
    ok(`HF-${name}-${drafted ? "draft" : "both"}`, was === (drafted ? two[0] : "") && whole.includes(has), `two messages that differ only in ${name === "lines" ? "a line's indentation" : "a space at the end"}${drafted ? ", one in the draft already" : ""}: the box has both, letter for letter`, { was, has });
  }
  if (mine(k++)) {
    // (…and stored in the box later, once there's room, and sent from there: nothing says that it wasn't)
    const a = big("fq-answer"), c = await K.chat(H), KEPT = `(localStorage.getItem("sb-host-answers-v1") ?? "")`;
    await H.tools.call(c, "ask_person", { questions: [{ question: "Colour?" }] });
    await until(`!!document.querySelector("#host-ask button") || !!document.querySelector("#ask-drawer .ask")`, 8000);
    await ev(`(document.querySelector("#ask-drawer .ask") || document.querySelector("#host-ask button").click(), true)`);
    await until(`!!document.querySelector("#ask-drawer .ask textarea")`, 5000);
    await ev(`(document.querySelector("#ask-drawer .ask textarea").focus(), true)`); await K.send("Input.insertText", { text: a });
    await until(`${KEPT}.includes("fq-answer")`, 5000);
    H.chats.dismiss(c, H.chats.openQuestions(c)[0].id);
    await until(`!!document.querySelector("#ask-drawer .ask-move")`, 8000);
    await fill(0); await ev(`(document.querySelector("#ask-drawer .ask-move").click(), true)`); await sleep(3500);
    const shown = await ev(`!!document.querySelector("#ask-drawer:not([hidden]) .ask")`);
    await room(); for (let i = 0; i < 100 && (await ev(`${KEPT}.includes("fq-answer")`)); i++) await sleep(100);
    const kept = await ev(`${KEPT}.includes("fq-answer")`); await enter(); for (let i = 0; i < 100 && !said(a); i++) await sleep(50);
    await K.go(`${K.origin}/agents/?ui=next&speed=${500 + ++n}&chat=${c}`); await until(ON, 30000); await sleep(1500);
    const w = [shown, kept, said(a), await boxes(a), await ev(`/wasn't sent/.test(document.body.innerText)`)];
    ok("HF-answer-sent", js(w) === "[false,false,1,0,false]", "…stored there once there's room, and sent: its question's box is gone, and nothing says that it wasn't sent", w);
  }
  if (mine(k++)) {
    // (nothing dies: it's sent, and what the box and the record kept of it goes)
    const a = big("fg-goes"); await K.chat(H); await say(a, true);
    for (let i = 0; i < 60 && !said(a); i++) await sleep(100);
    for (let i = 0; i < 60 && (await boxes(a)); i++) await sleep(100);
    ok("HF-goes", said(a) === 1 && !(await boxes(a)) && (await ev(`document.querySelector("#editor").innerText.trim()`)) === "", "full, and the host answers: sent once, and the box's record is empty", [said(a), await boxes(a)]);
    await room(); const b = big("fh-goes"); await say(b); for (let i = 0; i < 60 && !said(b); i++) await sleep(100); await sleep(500);
    const rec = await ev(`localStorage.getItem("sb-host-sent-v1") ?? ""`);
    ok("HF-goes-record", said(b) === 1 && !rec.includes("fh-goes"), "…with room: the record of those on their way doesn't keep it", rec.slice(0, 300));
  }
  // At random: the room there is, how long the message is, a new chat or one that is there, refused before or not, what its
  // host makes of it, words typed after it, and when the page dies or is loaded again.
  for (let seed = SEED; seed < SEED + CHANCE; seed++) {
    if (!mine(k++)) continue;
    let x = Math.imul(seed, 2654435761) >>> 0;
    const rnd = () => { x = (x + 0x6d2b79f5) >>> 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, pick = (l) => l[Math.floor(rnd() * l.length)];
    const isNew = rnd() < 0.4, gap = pick([null, 0, 0, 60, 200, 500]), a = `hx${seed}a ${"x".repeat(pick([5, 1500, 9000]))}`, b = rnd() < 0.5 ? `hx${seed}b ${"y".repeat(pick([5, 1500]))}` : "", again = !isNew && rnd() < 0.3;
    const verb = isNew ? pick(["chat.create", "chat.send"]) : "chat.send", at = pick(["before", "after"]), how = at === "after" ? "" : pick(["", "lost on the way", "not now"]), late = Math.floor(rnd() * 700), dies = rnd() < 0.7, first = rnd() < 0.4;
    const what = js({ isNew, gap, long: a.length, next: b.length, again, verb, at, how, late, dies, first });
    if (isNew) await fresh(); else await K.chat(H);
    if (again) { hold("chat.send", "before"); await say(a); await came(); letIn("not now"); await until(IN(a)); await sleep(500); await ev(`(document.querySelector("#editor textarea") ?? document.querySelector("#editor .mb-block")).click()`); } else await type(a);
    if (gap !== null) await fill(gap);
    hold(verb, at); await enter(); await came();
    if (b) await type(b, 1500);
    const kept = b && (await boxes(b));
    // (its host's answer comes before the page goes, or never)
    if (first) letIn(how);
    await sleep(late);
    if (dies) await die(how); else { letIn(how); await K.go(`${K.origin}/favicon.ico`.replace("favicon.ico", `agents/?ui=next&home&speed=${500 + ++n}`)); await room(); await until(ON, 30000); }
    // (a new chat's first message, the page loaded again in the moment that its chat is made, with no room to note that it's on
    //  its way: it may be at its host, and its words in the new chat's box too. They're never in neither)
    await settled(`HX-${seed}`, a, what, b && kept ? async () => (await boxes(b)) === 1 : undefined, isNew && !dies && gap !== null);
  }
  if (mine(k++)) {
    // (the classic page: a note, with no room for the chats, and the page loaded again at once)
    const a = big("fr-classic"); await K.go(`${K.origin}/agents/?ui=classic&speed=${500 + ++n}`); await room(); await type(a); await fill(0);
    await ev(`(document.querySelector("#note").click(), true)`); await K.go(`${K.origin}/agents/?ui=classic&speed=${500 + ++n}`); await sleep(500);
    const w = [await ev(`document.querySelector("#log").innerText.includes("fr-classic ")`), await boxes(a)];
    ok("HF-classic", w[0] || w[1] === 1, "the classic page, a note posted with no room left, loaded again at once: in the chat or in the box", w); await room();
    const b = big("fs-classic"); await type(b); await ev(`(document.querySelector("#note").click(), true)`); await K.go(`${K.origin}/agents/?ui=classic&speed=${500 + ++n}`); await sleep(500);
    const v = [await ev(`document.querySelector("#log").innerText.includes("fs-classic ")`), await boxes(b)];
    ok("HF-classic-room", js(v) === "[true,0]", "…with room: in the chat alone", v);
  }
});
