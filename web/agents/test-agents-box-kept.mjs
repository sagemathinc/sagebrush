// ci: web-hosts.1 order=59 runner=bun chrome
// Words the page puts in the message box while a person is writing there (web/board/blocks.ts putBeside, page/host-agents.ts),
// in headless Chromium: everything typed stays, where it was typed. The field keeps its focus, its caret or selection, its
// undo and what an input method is composing, however many messages come back between two keys. First the editor by itself,
// also at random; then the page with an assembled host that holds its answers and refuses ten messages one by one; and a tab
// loaded again, whose words come below another tab's draft.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-box-kept.mjs [rounds] [first seed]
import { spawn } from "node:child_process";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { browser } from "./a14-cases.mjs";
import { withHostLine } from "./host-line.mjs";
import { startServe } from "../test-port.mjs";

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

/** (in the page) `steps` steps of a person's and the page's on window.ed: null, or what went wrong */
async function random(seed, steps) {
  let x = seed * 2654435761 >>> 0;
  const log = [], rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; }, pick = (l) => l[rnd(l.length)];
  // (few letters, so that messages and typed words are often alike; spaces, line breaks, indents, code)
  const WORDS = ["a", "b", "ab", "a b", "ba", "go", "  a", "a\nb", "- a", "a\n\nb", "# a", "a\n  b", "```\na\n\nb\n```", "```\na"];
  /** where the block written in begins in the text; null: the empty one, which is none of it */
  const place = () => {
    const e = ed.empty && !ed.empty.own.src && ed.blocks.includes(ed.empty.own) ? ed.empty : null;
    if (e?.own === ed.blocks[ed.active]) return null;
    let k = e?.own === ed.blocks[0] ? e.sep.length : 0;
    ed.blocks.slice(0, ed.active).forEach((b, i) => { if (b !== e?.own) k += b.src.length + (e && ed.blocks[i + 1] === e.own ? e.sep : b.sep).length; });
    return k;
  };
  ed.focusAt(0);
  for (let n = 0; n < steps; n++) {
    const v = ed.value, k = rnd(14), F = ed.field, was = F?.value, s = F?.selectionStart, e = F?.selectionEnd, at = F ? place() : null;
    const bad = (why, more) => ({ seed, n, why, v, now: ed.value, more, was, s, e, at, log: log.slice(-8) });
    if (k < 4 && F) {
      const t = pick(["a", "b", " ", "a", "  ", "\n", "go"]);
      log.push(["type", t, s, e]);
      document.execCommand(t === "\n" ? "insertLineBreak" : "insertText", false, t);
      if (at !== null) { const want = v.slice(0, at + s) + t + v.slice(at + e); if (ed.value !== want) return bad("typed", want); }
      else if (F.value !== t || ed.value.length < v.length + t.length || ed.value.length > v.length + t.length + 4) return bad("typed in the empty one");
    } else if (k === 4 && F) {
      const a = rnd(was.length + 1), b = rnd(2) ? a : rnd(was.length + 1);
      log.push(["select", a, b]);
      F.setSelectionRange(Math.min(a, b), Math.max(a, b), rnd(2) ? "backward" : "forward");
    } else if (k === 5 && F && e > 0) {
      const a = s === e ? s - 1 : s;
      log.push(["delete", a, e]);
      document.execCommand("delete");
      if (e - a < was.length && ed.value !== v.slice(0, at + a) + v.slice(at + e)) return bad("deleted");
    } else if (k === 6 && F && s === was.length && s === e) {
      log.push(["enter"]);
      F.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      if (!ed.value.startsWith(at === null ? "" : v.slice(0, at).trimEnd())) return bad("enter");
    } else if (k === 7) {
      const i = rnd(ed.views.length);
      log.push(["to", i]);
      if (i !== ed.active) ed.activate(i, rnd(2) ? 0 : 1e9);
    } else if (k === 8) {
      const kept = ed.kept;
      log.push(["leave", kept]);
      F?.blur();
      if (kept && ed.value !== v) return bad("left");
      if (rnd(3)) ed.focus(rnd(2) ? "end" : "start");
    } else {
      // (where paragraphs meet: a message comes there, or the paragraph that begins there goes)
      const all = `\n\n${v}\n\n`, starts = [];
      for (let i = all.indexOf("\n\n"); i >= 0 && i <= v.length; i = all.indexOf("\n\n", i + 1)) starts.push(i);
      let a = pick(starts), gone = 0, w = "";
      if (k < 12 || v.length < 3) {
        w = pick(WORDS);
        if (v && (a === v.length || (rnd(2) && a >= 2))) { if (a !== v.length) a -= 2; w = `\n\n${w}`; } else if (v) w += "\n\n";
      } else {
        let z = v.indexOf("\n\n", a);
        if (z < 0) z = v.length;
        if (z === a) continue;
        if (v.startsWith("\n\n", z)) z += 2; else if (a >= 2) a -= 2;
        gone = z - a;
      }
      log.push(["put", a, gone, w]);
      const inside = !gone && at !== null && a > at && a < at + was.length, hit = gone && at !== null && a < at + was.length && a + gone > at;
      ed.putBeside(a, gone, w);
      const want = inside ? `${v.slice(0, at)}${w.replace(/^\n+|\n+$/g, "")}\n\n${v.slice(at)}` : v.slice(0, a) + w + v.slice(a + gone);
      if (ed.value !== want) return bad("put", want);
      if (F && (ed.field !== F || document.activeElement !== F)) return bad("the field");
      if (F && !hit && (F.value !== was || F.selectionStart !== s || F.selectionEnd !== e)) return bad("the selection", [F.value, F.selectionStart, F.selectionEnd]);
      if (ed.el.children.length !== ed.blocks.length || [...ed.el.children].some((c, i) => c !== ed.views[i]) || (F && ed.views[ed.active] !== F.parentNode)) return bad("what's shown");
      if (rnd(4) === 0) { F?.blur(); if (ed.value !== want) return bad("left after it"); if (rnd(3)) ed.focus(rnd(2) ? "end" : "start"); }
    }
    if (n % 40 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  return null;
}

// ---- the editor by itself
const out = await Bun.build({ entrypoints: [new URL("../board/blocks.ts", import.meta.url).pathname], format: "esm", target: "browser" });
if (!out.success) { console.log("FAIL the editor builds", out.logs.join("\n")); process.exit(1); }
const code = await out.outputs[0].text();
const B = await browser();
try {
  const P = await B.tab(), H = hands(P);
  await P.ev(`(document.body.innerHTML = '<div id="editor"></div>', window.__mb = URL.createObjectURL(new Blob([${J(code)}], { type: "text/javascript" })), true)`);
  const start = (v, at) => P.ev(`import(__mb).then(({ BlockEditor }) => { const plain = (s) => { const d = document.createElement("div"); d.textContent = s; d.style.whiteSpace = "pre-wrap"; return d.innerHTML; }; window.told = []; window.ed = new BlockEditor(${J(v)}, { render: plain, highlight: plain, keepEmpty: true, onChange: (x) => told.push(x) }); document.querySelector("#editor").replaceChildren(ed.el); ed.focusAt(${at}); return true; })`);
  const put = (at, gone, words = "") => P.ev(`(ed.putBeside(${at}, ${gone}, ${J(words)}), true)`);
  const value = () => P.ev(`ed.value`), blur = () => P.ev(`(document.activeElement.blur(), ed.value)`);
  const select = (a, b, way = "forward") => P.ev(`(${FIELD}.setSelectionRange(${a}, ${b}, ${J(way)}), true)`);
  /** `v` with the caret at `at`; the page takes out and puts in; typed "X" then: the text, and the same once it's left */
  const once = async (v, at, ...what) => { await start(v, at); await mark(P); for (const w of what) await put(...w); const kept = await same(P); await H.type("X"); const got = await value(), left = await blur(); return `${kept} ${got}${left === got ? "" : ` LEFT ${left}`}`; };
  for (const [what, args, want] of [
    ["words before one's own", ["my words", 3, [0, 0, "one.\n\n"]], "one.\n\nmy Xwords"],
    ["…that begin and end as one's own do", ["one more", 8, [0, 0, "one\n\none more\n\n"]], "one\n\none more\n\none moreX"],
    ["words after one's own", ["my words", 8, [8, 0, "\n\noh my words"]], "my wordsX\n\noh my words"],
    ["…the caret in the first of two messages, the second comes: it's in the first still", ["go", 2, [2, 0, "\n\nhello"]], "goX\n\nhello"],
    ["words in an empty box: what's typed next is below them", ["", 0, [0, 0, "one.\n\ntwo."]], "one.\n\ntwo.\n\nX"],
    ["…and more of them", ["", 0, [0, 0, "one."], [4, 0, "\n\ntwo."], [0, 0, "zero.\n\n"]], "zero.\n\none.\n\ntwo.\n\nX"],
    ["words taken out above", ["one.\n\ntwo.\n\nmine", 16, [0, 6]], "two.\n\nmineX"],
    ["…of two that are the same", ["one.\n\none.\n\nmine", 12, [0, 6]], "one.\n\nXmine"],
    ["words taken out below, that end as one's own do: the caret stays", ["go\n\nlet’s go", 1, [2, 10]], "gXo"],
    ["the words the caret is in taken out: not in others' words", ["one.\n\ntwo.", 10, [4, 6]], "one.\n\nX"],
    ["…between two", ["one.\n\ntwo.\n\nthree.", 8, [6, 6]], "one.\n\nX\n\nthree."],
    ["…the first", ["one.\n\ntwo.", 2, [0, 6]], "X\n\ntwo."],
    ["all taken out", ["one.", 4, [0, 4]], "X"],
    ["…and back again", ["one.", 4, [0, 4], [0, 0, "one."]], "one.\n\nX"],
    ["some of the caret's own block taken out", ["one two three", 13, [4, 4]], "one threeX"],
    ["words that would be inside it are above it", ["one two", 3, [4, 0, "\n\nmsg\n\n"]], "msg\n\noneX two"],
    ["a message of several blocks, one of them code with blank lines", ["mine", 2, [0, 0, "- a\n- b\n\n```\nx\n\n\ny\n```\n\n"]], "- a\n- b\n\n```\nx\n\n\ny\n```\n\nmiXne"],
    ["code being written, blank lines in it", ["```\nx\n\ny\n```", 7, [0, 0, "x\n\n"], [0, 3]], "```\nx\n\nXy\n```"],
    ["a picture being written about", ["![a](b.png)", 3, [0, 0, "![a](b.png)\n\n"]], "![a](b.png)\n\n![aX](b.png)"],
  ]) { const got = await once(...args); ok(got === `true ${want}`, what, { got, want: `true ${want}` }); }
  // (blanks and line breaks typed)
  await start("mine", 4); await H.key("Enter"); await H.type("  "); await put(0, 0, "msg\n\n"); await H.type("X");
  ok((await value()) === "msg\n\nmine\n\n  X" && (await blur()) === "msg\n\nmine\n\n  X", "a new paragraph's own spaces are there once", await value());
  await start("mine", 4); await H.key("Enter"); await H.key("Enter"); await put(0, 0, "first\n\n"); await put(5, 0, "\n\nsecond"); await H.type("X");
  ok((await value()) === "first\n\nsecond\n\nmine\n\n\n\nX" && (await blur()) === (await value()), "empty paragraphs made with Enter stay", await value());
  await start("", 0); await H.type("\nnew"); await put(0, 0, "returned\n\n");
  ok((await value()) === "returned\n\n\nnew" && (await blur()) === "returned\n\n\nnew", "line breaks typed at a block's start stay, also once it's left", await value());
  await start("", 0); await H.type("\n"); await put(0, 0, "one.\n\n"); await H.type("X");
  ok((await value()) === "one.\n\n\nX", "…and in one with only a line break", await value());
  // (told to nobody but by what's typed)
  await start("mine", 4); await put(0, 0, "one.\n\n");
  ok((await P.ev(`told.length`)) === 0, "the editor tells nobody of what the page put there");
  // (the empty one there to write in: no part of the text, written in or left)
  await start("", 0); await put(0, 0, "one."); const open = await value(), shut = await blur();
  ok(open === "one." && shut === "one." && (await P.ev(`told.length`)) === 0, "the empty paragraph below them is none of the text, till something is typed in it", { open, shut });
  await start("one\n\ntwo\n\nthree", 6); await put(5, 5); const mid = await value();
  ok(mid === "one\n\nthree" && (await blur()) === mid, "…nor the one where a message was that had arrived", [mid, await value()]);
  await start("", 0); await put(0, 0, "one."); await H.type("  "); await H.type("X"); const typed0 = await value(); for (let i = 0; i < 3; i++) await H.key("Backspace");
  ok(typed0 === "one.\n\n  X" && (await value()) === "one.", "…and again once all that was typed in it is gone", [typed0, await value()]);
  // (undo: the person's typing, not the page's words)
  await start("", 0); await H.type("abc"); await sleep(20); await put(0, 0, "one.\n\n"); await H.key("z", 2, ["undo"]);
  ok((await value()).trim() === "one.", "undo takes back what was typed, and leaves the page's words", await value());
  await start("my words", 8); await H.type(" X"); await put(0, 0, "one.\n\n"); await put(4, 0, "\n\ntwo."); await put(0, 6); await H.key("z", 2, ["undo"]); const un = await value(); await H.key("z", 10, ["redo"]);
  ok(un === "two.\n\nmy words" && (await value()) === "two.\n\nmy words X", "…and redo has it again, after more of them", [un, await value()]);
  // (a selection)
  await start("my own words", 0); await select(3, 6, "backward"); await put(0, 0, "one.\n\n");
  const sel = await P.ev(`[${FIELD}.selectionStart, ${FIELD}.selectionEnd, ${FIELD}.selectionDirection].join()`); await H.type("X");
  ok(sel === "3,6,backward" && (await value()) === "one.\n\nmy X words", "a selection stays, and typing replaces that alone", { sel, v: await value() });
  await start("", 0); await put(0, 0, "go"); await P.ev(`(ed.focusAt(0), true)`); await select(0, 2); await put(2, 0, "\n\nhello"); await H.type("X");
  ok((await value()) === "X\n\nhello", "a message selected as the next one comes: typing replaces the one, not both", await value());
  // (an input method at work, in the middle of a word)
  await start("ab", 1); await mark(P); await H.compose("に");
  await put(0, 0, "one.\n\n"); await H.compose("にほ");
  await put(0, 0, "two.\n\n"); await put(6, 6); await H.compose("にほん");
  const ends = await P.ev(`__ends.length`); await H.type("日本");
  ok(ends === 0 && await same(P) && (await value()) === "two.\n\na日本b", "what an input method is composing goes on, and lands where it was", { ends, v: await value() });

  // (a mouse: pressed, held, let go, a message coming meanwhile; the block pressed is the one written in)
  const spot = (i, dy = 0) => P.ev(`(() => { const r = document.querySelectorAll("#editor .mb > *")[${i}].getBoundingClientRect(); return [r.left + 12, r.top + r.height / 2 + ${dy}]; })()`);
  const mouse = async ([x, y], between) => { const o = { x, y, button: "left", clickCount: 1 }; await P.send("Input.dispatchMouseEvent", { ...o, type: "mousePressed" }); await sleep(30); await between?.(); await P.send("Input.dispatchMouseEvent", { ...o, type: "mouseReleased" }); await sleep(10); };
  const where = () => P.ev(`(() => { const f = ${FIELD}; return f && document.activeElement === f ? f.value : null; })()`);
  await start("", 0); await put(0, 0, "one.");
  await mouse(await spot(1)); await H.type("X");
  ok((await value()) === "one.\n\nX", "a click in the empty paragraph below a message: written there", await value());
  await start("", 0); await put(0, 0, "one."); await put(4, 0, "\n\ntwo.");
  await mouse(await spot(0)); const at0 = await where(), v0 = await value(); await H.key("End"); await H.type("X"); await mouse(await spot(2)); await H.type("Y");
  ok(at0 === "one." && v0 === "one.\n\ntwo." && (await value()) === "one.X\n\ntwo.\n\nY", "…in a message above it: written there; and then below them again", [at0, v0, await value()]);
  await start("", 0); await put(0, 0, "one."); await put(4, 0, "\n\ntwo.");
  await mouse(await P.ev(`(() => { const [a, b] = [...document.querySelectorAll("#editor .mb > *")].map((x) => x.getBoundingClientRect()); return [a.left + 12, (a.bottom + b.top) / 2]; })()`)); 
  ok((await where()) !== null, "…between two: one of them is written in", await where());
  await start("", 0); await put(0, 0, "one.");
  await mouse(await spot(0), () => put(4, 0, "\n\ntwo.")); const at1 = await where(); await H.key("End"); await H.type("X");
  ok(at1 === "one." && (await value()) === "one.X\n\ntwo.", "a message comes while a block is pressed: that one is written in", [at1, await value()]);
  await P.ev(`(document.body.insertAdjacentHTML("beforeend", '<p id="off">elsewhere</p>'), true)`);
  await start("", 0); await put(0, 0, "one.");
  await mouse(await P.ev(`(() => { const r = document.querySelector("#off").getBoundingClientRect(); return [r.left + 12, r.top + 5]; })()`), () => put(4, 0, "\n\ntwo."));
  const tall = await P.ev(`document.querySelectorAll("#editor .mb > *").length`); await mouse(await spot(2)); await H.type("X");
  ok(tall === 3 && (await value()) === "one.\n\ntwo.\n\nX", "a click elsewhere, a message meanwhile, and back: the empty paragraph is still below them", [tall, await value()]);

  // ---- at random: any block written in, typed, selected, deleted, clicked, left; between them messages put in and taken out
  //      wherever paragraphs meet. The text is always what the page and the person made of it, told by their places alone.
  await P.ev(`(window.__random = ${random}, true)`);
  let bad = null;
  for (let r = 0; r < ROUNDS && !bad; r++) { await start(["", "", "go\n\nhello", "mine"][r % 4], 0); bad = await P.ev(`__random(${SEED + r}, 60)`); }
  ok(!bad, `${ROUNDS} times at random: all that's typed and all that came is there, each where it was put, and the selection as it was`, bad);
  // (…with a real mouse, a message coming between its button's going down and up)
  let off = null;
  for (let r = 0; r < Math.min(40, ROUNDS) && !off; r++) {
    let x = (SEED + r) * 2654435761 >>> 0; const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
    await start("", 0);
    let want = "";
    for (let i = 0; i < 6 && !off; i++) {
      const w = "abcdef"[i].repeat(1 + rnd(3)), top = rnd(2) || !want, come = async () => { await put(top ? 0 : want.length, 0, want ? (top ? `${w}\n\n` : `\n\n${w}`) : w); want = top ? (want ? `${w}\n\n${want}` : w) : `${want}\n\n${w}`; };
      if (!i) { await come(); continue; }
      const n = await P.ev(`ed.views.length`), k = rnd(n), was = await P.ev(`ed.blocks[${k}].src`);
      await mouse(await spot(k), rnd(2) ? come : undefined);
      const at = await where(), v = await value();
      if (at !== was || v !== want) { off = { seed: SEED + r, i, k, at, was, v, want }; break; }
      const t = "XYZ"[rnd(3)]; await H.key("End"); await H.type(t);
      const now = await value(), into = await where();
      if (into !== was + t || now.replace(/[XYZ\n]/g, "") !== want.replace(/[XYZ\n]/g, "") || now.length !== want.length + (was ? 1 : 3)) { off = { seed: SEED + r, i, typed: t, into, now, want }; break; }
      want = now;
    }
  }
  ok(!off, "…and with a mouse, a message coming while its button is down: the block pressed is written in", off);
  // (…with an input method at work in any of them, its caret anywhere: messages come and go between its steps)
  let cut = null;
  for (let r = 0; r < Math.min(40, ROUNDS) && !cut; r++) {
    let x = (SEED + r) * 2654435761 >>> 0; const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
    const all = [["ab"], ["go", "ab"], ["go", "ab", "```\na\n\nb\n```"], ["![a](b.png)", "- a", "go"], ["one", "", "ab"]][rnd(5)].map((t) => ({ t })), own = all[rnd(all.length)];
    if (!own.t) continue;
    const c = rnd(own.t.length + 1), text = () => all.map((b) => b.t).join("\n\n"), was = text(), log = [];
    let from = 0; for (const b of all) { if (b === own) break; from += b.t.length + 2; }
    await start(was, from + c); await P.ev(`(${FIELD}.setSelectionRange(${c}, ${c}), true)`); await mark(P);
    const word = "にほんごで", steps = 2 + rnd(3);
    for (let i = 1; i <= steps; i++) {
      await H.compose(word.slice(0, i));
      for (let n = rnd(3); n > 0; n--) {
        // (the text now has what is composed)
        const at = (k) => all.slice(0, k).reduce((m, b) => m + (b === own ? b.t.length + i : b.t.length) + 2, 0);
        const k = rnd(all.length + 1), others = all.filter((b) => b !== own && b.t);
        if (rnd(3) || !others.length) {
          const t = ["go", "ab", "a\nb", "にほ", "# a"][rnd(5)];
          log.push([i, "put", k, t]);
          if (k < all.length) await put(at(k), 0, `${t}\n\n`); else await put(at(k) - 2, 0, `\n\n${t}`);
          all.splice(k, 0, { t });
        } else {
          const b = others[rnd(others.length)], j = all.indexOf(b);
          log.push([i, "gone", j]);
          await put(j ? at(j) - 2 : 0, b.t.length + 2);
          all.splice(j, 1);
        }
      }
    }
    const ends = await P.ev(`__ends.length`), kept = await same(P);
    await H.type("日本"); own.t = own.t.slice(0, c) + "日本" + own.t.slice(c);
    const now = await value(), left = await blur();
    if (ends || !kept || now !== text() || left !== now) cut = { seed: SEED + r, was, c, log, ends, kept, now, left, want: text() };
  }
  ok(!cut, "…and with an input method at work: what it has is never cut short, and lands where it was", cut);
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
  const hold = () => { T.at["chat.send"] = (raw) => new Promise((r) => held.push(Object.assign(r, { text: raw.text }))); };
  hold();
  /** the next `n` refused: they're in the box */
  const refuse = async (n) => {
    const l = held.splice(0, n);
    for (const r of l) r({ error: { code: -32000, message: "not now" } });
    for (const t = Date.now(); Date.now() - t < 10_000; await sleep(10)) { const b = `\n\n${await box()}\n\n`; if (l.every((r) => b.includes(`\n\n${r.text}\n\n`))) break; }
    await P.ev(`new Promise((r) => setTimeout(r, 30))`);
  };
  /** the box written in, at its end */
  const write = () => P.ev(`(${FIELD} || [...document.querySelectorAll("#editor .mb-block")].at(-1).click(), ${FIELD}.focus(), ${FIELD}.setSelectionRange(1e6, 1e6), true)`);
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

  // (what is sent then, exactly: refused as well, so it's back, and emptied)
  const sentAs = async () => {
    let heard = null;
    T.at["chat.send"] = (raw) => { heard = raw.text; return { error: { code: -32000, message: "not now" } }; };
    await H.key("Enter", 8);
    for (const t = Date.now(); heard === null && Date.now() - t < 10_000; ) await sleep(20);
    await T.seen(`document.querySelector("#editor").innerText.trim() !== ""`, 5000);
    hold(); await empty();
    return heard;
  };
  /** these sent, all on their way */
  const away = async (...l) => { for (const [i, t] of l.entries()) { await write(); await H.type(t); await H.key("Enter", 8); for (const t0 = Date.now(); held.length <= i && Date.now() - t0 < 10_000; ) await sleep(10); } };
  await away("go", "hello"); await refuse(1);
  {
    const at = await P.ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return { x: r.left + 8, y: r.top + r.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) { await P.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 }); await sleep(30); }
  }
  const pressed = await P.ev(`${FIELD}?.value`);
  await P.ev(`(${FIELD}?.setSelectionRange(0, 2), true)`); await mark(P); await refuse(1); const stays = await same(P); await H.type("X");
  const x1 = await box(), h1 = await sentAs();
  ok(pressed === "go" && stays && x1.trim() === "X\n\nhello" && h1 === "X\n\nhello", "a message that came back pressed and selected as the next comes: typing replaces that one, and both are sent as they are", [pressed, stays, x1, h1]);
  // (a real press in the box once a message is back: the empty line below it, the message, the box's middle, its lower edge)
  const lost = [];
  for (const [what, place, want] of [
    ["the empty line", `at(document.querySelector("#editor .mb").lastElementChild, 0.5)`, "msg\n\nX"],
    ["the message", `at([...document.querySelectorAll("#editor .mb-block")].find((b) => b.innerText.trim() === "msg"), 0.5)`, "msgX"],
    ["the middle", `at(document.querySelector("#editor .mb"), 0.5)`, null],
    ["below the text", `at(document.querySelector("#editor"), 0.98)`, null],
  ]) for (const wrote of [false, true]) {
    await away("msg"); if (wrote) { await H.type("m"); await H.key("Backspace"); } else await P.ev(`(document.activeElement.blur(), true)`);
    await refuse(1);
    const at = await P.ev(`(() => { const at = (e, k) => { const r = e.getBoundingClientRect(); return { x: r.left + 8, y: r.top + r.height * k }; }; return ${place}; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) { await P.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 }); await sleep(60); }
    const field = await P.ev(`document.activeElement === ${FIELD}`); await H.key("End"); await H.type("X");
    const now = (await box()).trim();
    if (!field || !(want && wrote ? [want] : ["msg\n\nX", "msgX"]).includes(now)) lost.push([what, wrote, field, now]);
    await empty();
  }
  ok(!lost.length, "a press anywhere in the box once a message is back: it's written in there", lost);
  await away("msg"); await H.type("mine"); await H.key("Enter"); await H.type("  "); await refuse(1); await H.type("X");
  const h2 = await sentAs();
  ok(h2 === "msg\n\nmine\n\n  X", "a paragraph's own spaces are sent once", h2);
  await away("first", "second"); await H.type("mine"); await H.key("Enter"); await H.key("Enter"); await refuse(1); await refuse(1); await H.type("X");
  const h3 = await sentAs();
  ok(h3 === "first\n\nsecond\n\nmine\n\n\n\nX", "…and the empty paragraphs made with Enter are sent", h3);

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
  await P.ev(`([...document.querySelectorAll("#editor .mb-block")].find((b) => b.innerText.trim() === "gone.")?.click(), true)`);
  await write(); const in1 = await P.ev(`${FIELD}.value`); await H.key("Enter"); // (a paragraph below it)
  await H.type("mi"); await mark(P);
  late(); told();
  const left = await T.seen(`!/gone\\./.test(document.querySelector("#editor").innerText)`, 10_000);
  await H.type("ne");
  got = await box();
  ok(there && in1 === "gone." && left && got.trimEnd() === "mine" && await same(P), "a message taken back that had arrived leaves the box between two keys: what's typed stays", { there, in1, left, got });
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

// ---- a tab loaded again, the draft another's: its own words come below that one while its box has the keyboard already
{
  let server;
  const port = await startServe(() => (server = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port, D = await browser();
  try {
    const at = `http://127.0.0.1:${port}/agents/?ui=next&chat`;
    const tab = async () => { const T = await D.tab(); await T.navigate(at); await T.until(`!!document.querySelector("#editor")`); return T; };
    const key = async (T, k, modifiers) => { for (const type of ["keyDown", "keyUp"]) await T.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: 13, modifiers }); };
    const text = (T) => T.ev(`[...document.querySelectorAll("#editor .mb-block, #editor textarea")].map((e) => e.value ?? e.innerText).join(" ").replace(/\\s+/g, " ").trim()`);
    const front = (P) => P.send("Page.bringToFront");
    const newChat = (P) => P.ev(`(document.querySelector('#new').click(), true)`);
    const S = await tab();
    await front(S); await newChat(S); await S.draft("shared chat"); await key(S, "Enter", 2);
    await S.until(`/shared chat/.test(document.querySelector("#log").innerText)`); await sleep(1000);
    const chat = await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`), T = await tab(), shown = `document.querySelector('#threads .thread[data-thread="${chat}"]')`;
    await front(T); await T.until(`!!${shown}`); await T.ev(`(${shown}.click(), true)`); await T.until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${chat}"`); await sleep(300);
    await front(S); await S.draft("a careful draft"); await sleep(600);
    await front(T); await T.draft("typed in the other"); await sleep(600);
    // (when the box hasn't the keyboard, from the first box on; and a letter as soon as the words are joined)
    await T.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      const L = (window.__out = []); let on = false, put = false;
      const look = () => {
        const e = document.querySelector("#editor"), has = !!e?.contains(document.activeElement);
        if (!on) { on = has && document.activeElement.id === "first-box"; if (on) window.__first = true; return; }
        if (!has) L.push([Math.round(performance.now()), String(document.activeElement?.tagName)]);
        const words = [...e.querySelectorAll(".mb-block, textarea")].map((x) => x.value ?? x.innerText).join(" ");
        if (!put && /careful/.test(words) && /typed in the other/.test(words)) { put = true; document.execCommand("insertText", false, "Z"); }
      };
      new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true }); setInterval(look, 1);
    })()` });
    await T.send("Page.reload"); await sleep(300);
    await T.until(`document.readyState === "complete" && /careful[^]*typed in the other/.test([...document.querySelectorAll("#editor .mb-block, #editor textarea")].map((e) => e.value ?? e.innerText).join(" "))`).catch(() => {});
    await sleep(500);
    const first = await T.ev(`!!window.__first`), out = await T.ev(`window.__out`), now = await text(T);
    ok(first && !out.length && now === "a careful draftZ typed in the other", "a tab's own words joined to the draft after a reload: the box has the keyboard all the while, and a letter typed right then is where the caret was", { first, out: out.slice(0, 5), now });
  } finally { await D.close(); server.kill(); }
}

done();
