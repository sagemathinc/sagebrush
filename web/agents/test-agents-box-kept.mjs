// ci: web-hosts.1 order=59 runner=bun chrome
// Words the page puts in the message box while a person is writing there (web/board/blocks.ts putBeside, page/host-agents.ts),
// in headless Chromium: everything typed stays, where it was typed. The field keeps its focus, its caret or selection, its
// undo and what an input method is composing, however many messages come back between two keys. First the editor by itself,
// also at random, and the Markdown editor that may take its place (md-editor.ts); then the page with an assembled host that holds its answers and refuses ten messages one by one.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-box-kept.mjs [rounds] [first seed]
import { check } from "../../host/test/kit.mjs";
import { browser } from "./a14-cases.mjs";
import { withHostLine } from "./host-line.mjs";

const { ok, done } = check("agents-box-kept");
const ROUNDS = +(process.argv[2] ?? 60), SEED = +(process.argv[3] ?? 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify, FIELD = `document.querySelector("#editor textarea")`;
/** a person's keys in a tab */
const hands = (P) => {
  const CODES = { Enter: 13, ArrowLeft: 37, ArrowRight: 39, End: 35, Backspace: 8 };
  return {
    key: async (k, modifiers = 0, commands) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: CODES[k] ?? k.toUpperCase().charCodeAt(0), modifiers, ...(commands && type === "keyDown" ? { commands } : {}) }); },
    type: (text) => P.send("Input.insertText", { text }),
    compose: (text) => P.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length }),
  };
};
/** the field being written in: marked as the one it is now; then whether it's that one still, with the focus */
const mark = (P) => P.ev(`(window.__field = ${FIELD}, window.__blurs = 0, __field.addEventListener("blur", () => __blurs++), window.__ends = [], __field.addEventListener("compositionend", (e) => __ends.push(e.data)), true)`);
const same = (P) => P.ev(`!!window.__field && __field === ${FIELD} && document.activeElement === __field && __blurs === 0`);

// ---- the editor by itself
const out = await Bun.build({ entrypoints: [new URL("../board/blocks.ts", import.meta.url).pathname], format: "esm", target: "browser" });
if (!out.success) { console.log("FAIL the editor builds", out.logs.join("\n")); process.exit(1); }
const code = await out.outputs[0].text();
const B = await browser();
try {
  const P = await B.tab(), H = hands(P);
  await P.ev(`(document.body.innerHTML = '<div id="editor"></div>', window.__mb = URL.createObjectURL(new Blob([${J(code)}], { type: "text/javascript" })), true)`);
  const start = (v, at) => P.ev(`import(__mb).then(({ BlockEditor }) => { const plain = (s) => { const d = document.createElement("div"); d.textContent = s; return d.innerHTML; }; window.told = []; window.ed = new BlockEditor(${J(v)}, { render: plain, highlight: plain, keepEmpty: true, onChange: (x) => told.push(x) }); document.querySelector("#editor").replaceChildren(ed.el); ed.focusAt(${at}); return true; })`);
  const put = (v, at) => P.ev(`(ed.putBeside(${J(v)}, ${J(at)}), true)`);
  const value = () => P.ev(`ed.value`);
  /** `v` with the caret at `at`; the page makes it `now`; typed "X" then: the text */
  const once = async (v, at, now, side) => { await start(v, at); await mark(P); await put(now, side); const kept = await same(P); await H.type("X"); return `${kept} ${await value()}`; };
  for (const [what, args, want] of [
    ["words before one's own", ["my words", 3, "one.\n\nmy words", "before"], "one.\n\nmy Xwords"],
    ["…that begin and end as one's own do", ["one more", 8, "one\n\none more\n\none more", "before"], "one\n\none more\n\none moreX"],
    ["words after one's own", ["my words", 8, "my words\n\noh my words", "after"], "my wordsX\n\noh my words"],
    ["words in an empty box: what's typed next is below them", ["", 0, "one.\n\ntwo.", "before"], "one.\n\ntwo.\n\nX"],
    ["…asked for after, too", ["", 0, "one.", "after"], "one.\n\nX"],
    ["words taken out above", ["one.\n\ntwo.\n\nmine", 16, "two.\n\nmine", "before"], "two.\n\nmineX"],
    ["…of two that are the same", ["one.\n\none.\n\nmine", 12, "one.\n\nmine", "before"], "one.\n\nXmine"],
    ["the words the caret is in taken out: not in others' words", ["one.\n\ntwo.", 10, "one.", "before"], "one.\n\nX"],
    ["…the last of them alike", ["one.\n\ntwo.", 5, "one.", "before"], "one.\n\nX"],
    ["…between two", ["one.\n\ntwo.\n\nthree.", 8, "one.\n\nthree.", "before"], "one.\n\nX\n\nthree."],
    ["all taken out", ["one.", 4, "", "before"], "X"],
    ["the caret's own block changed around it", ["one two three", 7, "one two four three", "after"], "one twoX four three"],
    ["…before it in the same block, too", ["one two three", 13, "one two four three", "after"], "one two four threeX"],
  ]) { const got = await once(...args); ok(got === `true ${want}`, what, { got, want: `true ${want}` }); }
  await start("", 0); await H.type("\n"); await put("one.", "before"); await H.type("X");
  ok((await value()) === "one.\n\n\nX", "…and in one with only a line break", await value());
  // (told to nobody but by what's typed)
  await start("mine", 4); await put("one.\n\nmine", "before");
  ok((await P.ev(`told.length`)) === 0, "the editor tells nobody of what the page put there");
  // (…nor of the empty one that's below them, which goes when it's left as it was)
  await start("", 0); await put("one.", "before"); const open = await value(); await P.ev(`(${FIELD}.blur(), true)`);
  const shut = await P.ev(`[ed.value, ed.el.children.length, told.length].join()`);
  ok(open === "one." && shut === "one.,1,0", "…nor is the empty paragraph below them any of the text, till something is typed in it", { open, shut });
  // (undo: the person's typing, not the page's words)
  await start("", 0); await H.type("abc"); await sleep(20); await put("one.\n\nabc", "before"); await H.key("z", 2, ["undo"]);
  ok((await value()).trim() === "one.", "undo takes back what was typed, and leaves the page's words", await value());
  // (a selection)
  await start("my own words", 0); await P.ev(`(${FIELD}.setSelectionRange(3, 6, "backward"), true)`); await put("one.\n\nmy own words", "before");
  const sel = await P.ev(`[${FIELD}.selectionStart, ${FIELD}.selectionEnd, ${FIELD}.selectionDirection].join()`); await H.type("X");
  ok(sel === "3,6,backward" && (await value()) === "one.\n\nmy X words", "a selection stays, and typing replaces that alone", { sel, v: await value() });
  // (an input method at work, in the middle of a word)
  await start("ab", 1); await mark(P); await H.compose("に");
  await put("one.\n\na" + "に" + "b", "before"); await H.compose("にほ");
  await put("two.\n\none.\n\na" + "にほ" + "b", "before"); await H.compose("にほん");
  const ends = await P.ev(`__ends.length`); await H.type("日本");
  ok(ends === 0 && await same(P) && (await value()) === "two.\n\none.\n\na日本b", "what an input method is composing goes on, and lands where it was", { ends, v: await value() });

  // ---- at random: letters at the caret, the caret moved, an input method; between them messages put in and taken out
  let bad = null;
  for (let r = 0; r < ROUNDS && !bad; r++) {
    let x = (SEED + r) * 2654435761 >>> 0;
    const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
    // (few letters, so that messages and typed words are often alike)
    const word = () => Array.from({ length: 1 + rnd(3) }, () => "ab \n"[rnd(9) ? rnd(3) : 3]).join("").trim() || "a", log = [];
    let mine = "", caret = 0, there = [];
    await start("", 0); await mark(P);
    for (let i = 0; i < 25 && !bad; i++) {
      const k = rnd(10);
      if (k < 4) { const t = "ab"[rnd(2)]; log.push(`type ${t}`); await H.type(t); mine = mine.slice(0, caret) + t + mine.slice(caret); caret++; }
      else if (k === 4 && caret) { log.push("left"); await H.key("ArrowLeft"); caret--; }
      else if (k === 5) { const t = "ab"[rnd(2)]; log.push(`compose ${t}`); await H.compose(t); const back = word(); there = [back, ...there]; await put([...there, mine.slice(0, caret) + t + mine.slice(caret)].join("\n\n"), "before"); await H.type(t + t); mine = mine.slice(0, caret) + t + t + mine.slice(caret); caret += 2; }
      else {
        if (k === 6 && there.length) there = there.filter((_, j) => j !== rnd(there.length)); else there = [...there, word()];
        log.push(`there ${J(there)}`);
        await put([...there, ...(mine ? [mine] : [])].join("\n\n"), "before");
      }
      const v = await value(), want = [...there, ...(mine ? [mine] : [])].join("\n\n"), at = await P.ev(`${FIELD}.selectionStart`);
      if (v !== want || at !== caret || !(await same(P))) bad = { seed: SEED + r, i, v, want, at, caret, same: await same(P), log: log.slice(-6) };
    }
  }
  ok(!bad, `${ROUNDS} times at random: what's typed is all there, in one piece, and the caret in it`, bad);

  // ---- the Markdown editor in its place (web/agents/md-editor.ts), as the page has it
  const md = await Bun.build({ entrypoints: [new URL("./md-editor.ts", import.meta.url).pathname], format: "esm", target: "browser" });
  if (!md.success) throw new Error(md.logs.join("\n"));
  await P.ev(`(window.__md = URL.createObjectURL(new Blob([${J(await md.outputs[0].text())}], { type: "text/javascript" })), true)`);
  for (const [what, v, from, to, now, side, want] of [
    ["words before one's own", "my words", 3, 3, "one.\n\nmy words", "before", "one.\n\nmy Xwords"],
    ["…the caret at its start", "my words", 0, 0, "one.\n\nmy words", "before", "one.\n\nXmy words"],
    ["…a selection", "my own words", 3, 6, "one.\n\nmy own words", "before", "one.\n\nmy X words"],
    ["words after one's own", "my words", 8, 8, "my words\n\none.", "after", "my wordsX\n\none."],
    ["words taken out above", "one.\n\nmine", 8, 8, "mine", "before", "miXne"],
  ]) {
    await P.ev(`import(__md).then(({ open }) => { document.querySelector("#editor").replaceChildren(); window.told = []; window.ed = open(document.querySelector("#editor"), { value: ${J(v)}, caret: { a: ${from}, f: ${to} }, placeholder: "", typed: (v) => told.push(v), key: () => false, chat: () => "c", nowId: (c) => c, addFile: async () => null, batch: () => null, asFile: () => false, picture: () => null, typeset() {}, address: () => false, source: false, onSource() {} }); return true; })`);
    await P.ev(`(ed.putBeside(${J(now)}, ${J(side)}), true)`);
    const quiet = await P.ev(`told.length`); await H.type("X");
    const got = await value();
    ok(quiet === 0 && got === want, `the Markdown editor: ${what}`, { quiet, got, want });
  }
} finally { await B.close(); }

// ---- the page: ten messages on their way, and the host refuses each while the person writes the next one
await withHostLine(async (T) => {
  const P = T.P, H = hands(P), box = () => P.ev(`(document.querySelector("#editor .mb") ? [...document.querySelectorAll("#editor .mb > *")].map((v) => v.querySelector("textarea")?.value ?? v.innerText.trim()).join("\\n\\n") : "")`);
  await T.pair();
  const c = T.H.chats.create("claude", "kept").id;
  T.H.chats.send(c, { id: "m-first", text: "hello" });
  await T.load();
  const row = `document.querySelector('#threads .thread[data-thread="${c}"]')`;
  await P.until(`!!${row}`); await P.ev(`(${row}.click(), true)`);
  await P.until(`/stub reply to: hello/.test(document.querySelector("#log")?.innerText ?? "") && !!document.querySelector("#editor .mb-block, #editor textarea")`);
  const held = [];
  const hold = () => { T.at["chat.send"] = () => new Promise((r) => held.push(r)); };
  hold();
  const refuse = async (n) => { for (const r of held.splice(0, n)) r({ error: { code: -32000, message: "not now" } }); await P.ev(`new Promise((r) => setTimeout(r, 30))`); };
  /** the box written in, at its end */
  const write = async () => { if (!(await P.ev(`!!${FIELD}`))) await P.ev(`([...document.querySelectorAll("#editor .mb-block")].at(-1).click(), true)`); await P.ev(`(${FIELD}.focus(), ${FIELD}.setSelectionRange(1e6, 1e6), true)`); };
  /** ten sent, all on their way, the box empty and written in */
  const ten = async (word) => {
    for (let i = 1; i <= 10; i++) {
      await write();
      await H.type(`${word} ${i}.`); await H.key("Enter", 8);
      for (const t = Date.now(); held.length < i && Date.now() - t < 10_000; ) await sleep(10);
    }
    await mark(P);
    return held.length === 10 && (await box()).trim() === "";
  };
  const all = (word) => Array.from({ length: 10 }, (_, i) => `${word} ${i + 1}.`).join("\n\n");
  const empty = async () => { await P.ev(`(document.querySelector("#editor textarea")?.focus(), true)`); for (let i = 0; i < 40 && (await box()).trim(); i++) { await H.key("a", 2, ["selectAll"]); await H.key("Backspace"); await H.key("Backspace"); } };

  // (a key, a message back, a key, …; the caret in the middle of a word)
  let sent = await ten("fast");
  await H.type("fast own word"); await H.key("ArrowLeft"); await H.key("ArrowLeft");
  let typed = "";
  for (let i = 0; i < 10; i++) { await refuse(1); const t = String.fromCharCode(97 + i); await H.type(t); typed += t; }
  let want = `${all("fast")}\n\nfast own wo${typed}rd`, got = await box();
  ok(sent && got === want && await same(P), "ten messages come back between a person's keys: each in its order, above, and every key where it was typed", { sent, got, same: await same(P) });
  await T.run(1000);
  ok(await T.seen(`Object.values(localStorage).some((v) => v.includes("fast 10.") && v.includes(${J(`wo${typed}rd`)}))`, 5000), "…and it's all in the chat's draft, for after a reload");
  await empty();

  // (all at once, in the middle of a composition)
  sent = await ten("slow");
  // (words that begin as those do)
  await H.type("sab"); await H.key("ArrowLeft"); await H.compose("に");
  await refuse(5); await H.compose("にほ"); await refuse(5);
  const ends = await P.ev(`__ends.length`);
  await H.type("日本");
  want = `${all("slow")}\n\nsa日本b`; got = await box();
  ok(sent && ends === 0 && got === want && await same(P), "…also while an input method is at work: nothing it has is lost", { sent, ends, got });
  await empty();

  // (nothing typed yet: what is, is below them)
  sent = await ten("then");
  await refuse(10);
  const keys = await P.ev(`document.querySelector(".composer").classList.contains("has-text")`);
  await H.type("next");
  got = await box();
  ok(sent && keys && got === `${all("then")}\n\nnext` && await same(P), "…and before the first key: what's typed then is a paragraph of its own below them", { sent, keys, got });
  await empty();

  // (one taken back, which had arrived after all: it leaves the box from above what's being typed)
  let late = null;
  T.at["chat.send"] = (_, real) => new Promise((r) => { late = () => r(real()); });
  let told = null;
  T.at["chat.cancel"] = (_, real) => new Promise((r) => { told = () => r(real()); });
  await H.type("gone."); await H.key("Enter", 8);
  for (const t = Date.now(); !late && Date.now() - t < 10_000; ) await sleep(20);
  const back = `[...document.querySelectorAll("#log button")].find((b) => b.textContent === "Take back")`;
  await T.run(60_000, `!!${back}`);
  await P.ev(`(${back}?.click(), true)`);
  const there = await T.seen(`/gone\\./.test(document.querySelector("#editor").innerText)`, 5000);
  await write(); await H.key("Enter"); // (a paragraph below it)
  await H.type("mi"); await mark(P);
  late(); told();
  const left = await T.seen(`!/gone\\./.test(document.querySelector("#editor").innerText)`, 10_000);
  await H.type("ne");
  got = await box();
  ok(there && left && got === "mine" && await same(P), "a message taken back that had arrived leaves the box between two keys: what's typed stays", { there, left, got });
  await empty();
  delete T.at["chat.cancel"];
  hold();
  sent = await ten("then");
  await refuse(10);
  await H.type("next");

  // (sent as one: the host has every word)
  let heard = null;
  T.at["chat.send"] = (raw, real) => { heard = raw.text; return real(); };
  await H.key("Enter", 8);
  for (const t = Date.now(); !heard && Date.now() - t < 10_000; ) await sleep(20);
  ok(heard === `${all("then")}\n\nnext`, "…and it's all sent, as it stands", heard);
  ok(!P.errors.length, "no errors on the page", P.errors);
}).catch((e) => ok(false, "stopped", String(e?.stack ?? e).slice(0, 600)));
done();
