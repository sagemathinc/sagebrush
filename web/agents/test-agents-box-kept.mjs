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
import { plainBox } from "./plain-box.mjs";
import { startServe } from "../test-port.mjs";
import { movedRange } from "../workspace/agent-chat/kept-range.ts";

const { ok, done } = check("agents-box-kept"), okay = ok;
const ROUNDS = +(process.argv[2] ?? 60), SEED = +(process.argv[3] ?? 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify, FIELD = `document.querySelector("#editor textarea")`;
// ---- a selection kept while the text around it changes
for (const [what, r, was, now, at, gone, want] of [
  ["words come before it", { a: 4, f: 9 }, "new draft", "old\n\nnew draft", 0, 0, { a: 9, f: 14 }],
  ["…selected backwards", { a: 9, f: 4 }, "new draft", "old\n\nnew draft", 0, 0, { a: 14, f: 9 }],
  ["words come after it", { a: 0, f: 3 }, "new draft", "new draft\n\nold", 9, 0, { a: 0, f: 3 }],
  ["…right where it ends", { a: 4, f: 9 }, "new draft", "new draft\n\nold", 9, 0, { a: 4, f: 9 }],
  ["…and where it begins", { a: 4, f: 9 }, "new draft", "new X draft", 4, 0, { a: 6, f: 11 }],
  ["words go before it", { a: 9, f: 14 }, "old\n\nnew draft", "new draft", 0, 5, { a: 4, f: 9 }],
  ["a part of it goes", { a: 0, f: 6 }, "old\n\nnew draft", "new draft", 0, 5, { a: 0, f: 0 }],
  ["words come into it", { a: 0, f: 9 }, "new draft", "new X draft", 4, 0, { a: 6, f: 6 }],
  ["a caret at the end, words after it", { a: 9, f: 9 }, "new draft", "new draft\n\nold", 9, 0, { a: 9, f: 9 }],
  ["a caret at the start, words before it", { a: 0, f: 0 }, "new draft", "old\n\nnew draft", 0, 0, { a: 5, f: 5 }],
  ["another text than that", { a: 4, f: 9 }, "new draft", "something else", 0, 0, null],
]) { const got = movedRange(r, was, now, at, gone); okay(J(got) === J(want), `a selection kept: ${what}`, got); }

/** a person's keys in a tab */
const hands = (P) => {
  const CODES = { Enter: 13, Home: 36, ArrowLeft: 37, ArrowRight: 39, End: 35, Backspace: 8 };
  return {
    key: async (k, modifiers = 0, commands) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: CODES[k] ?? k.toUpperCase().charCodeAt(0), modifiers, ...(commands && type === "keyDown" ? { commands } : {}) }); },
    type: (text) => P.send("Input.insertText", { text }),
    compose: (text) => P.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length }),
  };
};
/** the field being written in: marked as the one it is now; then whether it's that one still, with the focus */
const marked = (FIELD) => `(window.__field = ${FIELD}, window.__blurs = 0, __field.addEventListener("blur", () => __blurs++), window.__ends = [], __field.addEventListener("compositionend", (e) => __ends.push(e.data)), true)`;
const kept = (FIELD) => `!!window.__field && __field === ${FIELD} && document.activeElement === __field && __blurs === 0`;
const mark = (P) => P.ev(marked(FIELD)), same = (P) => P.ev(kept(FIELD));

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
  /** two blocks that show as two are two in the text: null, or the first pair that isn't (after code that isn't closed: a line break) */
  const joined = (t) => {
    let k = 0, up = null;
    for (const { src } of ed.blocks) {
      const w = src.replace(/^(?:[ \t]*\n)+/, "").trimEnd();
      if (!w.trim()) continue;
      const at = t.indexOf(w, k), gap = t.slice(k, at);
      if (at < 0 || gap.trim()) return ["not there", src];
      if (up !== null && !(gap.includes("\n") && (cuts(up + gap + w) === cuts(up) + cuts(w) || cuts(`${up}\n\nq`) === cuts(up)))) return [up, gap, w];
      k = at + w.length; up = w;
    }
    return null;
  };
  /** `got` is `want`; or, where nothing in that would keep the block written in (`lo` to `hi`) and the next one two, that with a blank line there */
  const apart = (got, want, lo, hi) => {
    if (got === want) return true;
    // (every place among the blanks at either end)
    const at = [lo, hi].map((i) => {
      const up = /\s*$/.exec(want.slice(0, i))[0].length, down = /^\s*/.exec(want.slice(i))[0].length;
      return i <= up || i + down === want.length || /\n[ \t]*\n/.test(want.slice(i - up, i + down)) ? [[i, ""]] : Array.from({ length: up + down + 1 }, (_, k) => i - up + k).flatMap((k) => [[k, ""], [k, "\n"], [k, "\n\n"]]);
    });
    return at[0].some(([i, x]) => at[1].some(([j, y]) => i <= j && got === want.slice(0, i) + x + want.slice(i, j) + y + want.slice(j)));
  };
  ed.focusAt(0);
  for (let n = 0; n < steps; n++) {
    const v = ed.value, k = rnd(14), F = ed.field, was = F?.value, s = F?.selectionStart, e = F?.selectionEnd, at = F ? place() : null;
    const bad = (why, more) => ({ seed, n, why, v, now: ed.value, more, was, s, e, at, log: log.slice(-8) });
    if (k < 4 && F) {
      const t = pick(["a", "b", " ", "a", "  ", "\n", "go"]);
      log.push(["type", t, s, e]);
      document.execCommand(t === "\n" ? "insertLineBreak" : "insertText", false, t);
      if (at !== null) { const want = v.slice(0, at + s) + t + v.slice(at + e); if (!apart(ed.value, want, at, at + was.length + t.length - (e - s))) return bad("typed", want); }
      else if (F.value !== t || ed.value.length < v.length + t.length || ed.value.length > v.length + t.length + 4) return bad("typed in the empty one");
    } else if (k === 4 && F) {
      const a = rnd(was.length + 1), b = rnd(2) ? a : rnd(was.length + 1);
      log.push(["select", a, b]);
      F.setSelectionRange(Math.min(a, b), Math.max(a, b), rnd(2) ? "backward" : "forward");
    } else if (k === 5 && F && e > 0) {
      const a = s === e ? s - 1 : s;
      log.push(["delete", a, e]);
      document.execCommand("delete");
      if (e - a < was.length && !apart(ed.value, v.slice(0, at + a) + v.slice(at + e), at, at + was.length - (e - a))) return bad("deleted");
    } else if (k === 6 && F && s === was.length && s === e) {
      const item = /^[ \t]*([-*+]|\d+[.)])(?=[ \t\n]|$)/.exec(was)?.[1], bare = item && was.trim() === item;
      log.push(["enter"]);
      // (in code that isn't closed it's the browser's, a line break, which a made event doesn't do)
      if (F.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))) { if (ed.value !== v) return bad("enter in code"); continue; }
      // (the whole text: a paragraph more there, or an item, apart from what's below it, blanks at the ends aside)
      const want = at === null ? v : bare ? v.slice(0, at) + v.slice(at + was.length) : `${v.slice(0, at)}${item ? was.replace(/(?:\n[ \t]*)+$/, "") : was}${item && ed.field.value ? `\n${ed.field.value}` : "\n\n"}${item ? v.slice(at + was.length).replace(/^\n(?!\n)/, "\n\n") : v.slice(at + was.length)}`;
      const parts = (t) => t.split(/\n(?:[ \t]*\n)+|\n(?=[ \t]*(?:[-*+]|\d+[.)])(?:\s|$))/).map((l) => l.trim()).filter(Boolean).join("\n\n");
      if (parts(ed.value) !== parts(want)) return bad("enter", want);
    } else if (k === 6 && F && !s && !e && ed.active) {
      log.push(["backspace", was]);
      F.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
      const words = (t) => t.replace(/[\s#-]+/g, "");
      if (words(ed.value) !== words(v)) return bad("backspace");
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
    } else if (k === 9 && F && ed.o.selectsAll) {
      // (all of it selected; or something typed and taken back: a blank line that came below with it may stay)
      const lines = (t) => t.split("\n").filter((l) => l.trim()).join("\n");
      const some = rnd(2) && !(ed.empty && !ed.empty.own.src), one = ed.whole; // (its paragraphs again, after that)
      log.push([some ? "all" : "undone"]);
      if (some) ed.selectAll(); else { ed.open = false; document.execCommand("insertText", false, "zz"); ed.history(false); }
      if (ed.field !== F || document.activeElement !== F || (some ? ed.value !== v : (!one && F.value !== was) || lines(ed.value) !== lines(v))) return bad("all or undone");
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
      if (ed.whole && !gone && a > 0 && a < v.length) {
        // (between those selected: there, or above the one still written in if that is where it would be; and nothing of it selected)
        ed.putBeside(a, 0, w);
        const o = ed.fieldOffset, b = w.replace(/^\n+|\n+$/g, ""), p = v.length - ed.value.length + o, there = v.slice(0, a) + w + v.slice(a);
        if (!apart(ed.value, there, 0, there.length) && !(p >= 0 && p < a && a < p + F.value.length && apart(ed.value, `${v.slice(0, p)}${b}\n\n${v.slice(p)}`, p, there.length))) return bad("put in the middle", there);
        if (ed.field !== F || document.activeElement !== F || !v.includes(F.value.slice(F.selectionStart, F.selectionEnd))) return bad("the field, a message put in the middle");
        continue;
      }
      const inside = !gone && at !== null && a > at && a < at + was.length, hit = gone && at !== null && a < at + was.length && a + gone > at;
      ed.putBeside(a, gone, w);
      const want = inside ? `${v.slice(0, at)}${w.replace(/^\n+|\n+$/g, "")}\n\n${v.slice(at)}` : v.slice(0, a) + w + v.slice(a + gone);
      if (inside ? !apart(ed.value, want, at, v.length) : ed.value !== want) return bad("put", want);
      if (F && (ed.field !== F || document.activeElement !== F)) return bad("the field");
      if (F && !hit && (F.value !== was || F.selectionStart !== s || F.selectionEnd !== e)) return bad("the selection", [F.value, F.selectionStart, F.selectionEnd]);
      if (ed.el.children.length !== ed.blocks.length || [...ed.el.children].some((c, i) => c !== ed.views[i]) || (F && ed.views[ed.active] !== F.parentNode)) return bad("what's shown");
      if (rnd(4) === 0) { const now = ed.value; F?.blur(); if (ed.value !== now) return bad("left after it"); if (rnd(3)) ed.focus(rnd(2) ? "end" : "start"); }
    }
    const one = joined(ed.value);
    if (one) return bad("two blocks, one in the text", one);
    if (n % 40 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  return null;
}

/** (in the page) messages and files' lines come while all is selected, then a letter is typed: null, or what went wrong */
async function randomOver(seed) {
  let x = seed * 2654435761 >>> 0, n = 0;
  const rnd = (k) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % k; }, log = [], F = ed.field;
  const type = (t) => { log.push(["type", t]); document.execCommand("insertText", false, t); }, enter = () => { log.push(["enter"]); F.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); };
  const lines = () => ed.value.split("\n").map((l) => l.trim()).filter(Boolean), bad = (why, more) => ({ seed, why, now: ed.value, more, log });
  // (a message before or after any that's there; or a file's line at the end, as the page adds it)
  const come = () => {
    const v = ed.value, w = `m${++n}z`, starts = [...v.matchAll(/^(?:[-#] )?[mp]\d+z/gm)].map((m) => m.index), k = rnd(3);
    if (!k || !v.trim()) { log.push(["add", w]); ed.add(v + (v ? (v.endsWith("\n\n") ? "" : v.endsWith("\n") ? "\n" : "\n\n") : "") + w, true); return w; }
    const a = k === 1 ? 0 : starts[rnd(starts.length)] ?? 0;
    log.push(["put", a, w]); ed.putBeside(a, 0, `${w}\n\n`);
    return w;
  };
  for (let i = rnd(4); i--; ) { type(["", "  ", "- ", "# "][rnd(8)] ?? ""); type(`p${++n}z`); if (rnd(3)) enter(); }
  if (rnd(3) === 0) type("  ");
  for (let i = rnd(3); i--; ) come();
  log.push(["all"]); ed.selectAll();
  const came = [];
  for (let i = 1 + rnd(3); i--; ) {
    const was = lines(), w = come(), now = lines();
    came.push(w);
    if (now.filter((l) => l !== w).join() !== was.join() || now.filter((l) => l === w).length !== 1) return bad("what came", was);
  }
  const before = lines(), sel = F.value.slice(F.selectionStart, F.selectionEnd), its = came.filter((w) => sel.includes(w));
  if (its.length) return bad("selected, though it came after", its);
  type("X");
  const after = lines(), there = (l) => l.filter((t) => came.includes(t)).join();
  if (there(after) !== there(before) || ed.value.split(/\n[ \t]*\n/).filter((t) => came.includes(t.trim())).length !== came.length) return bad("typed over what came", before);
  if (after.filter((l) => l.includes("X")).length !== 1 || after.filter((l) => !l.includes("X")).some((l) => !before.includes(l))) return bad("what's typed", before);
  // (what was selected is gone, and nothing else)
  const gone = before.filter((l) => !after.includes(l));
  if (gone.some((l) => !sel.includes(l) && !after.some((t) => t.includes("X") && t.replace("X", "").trim() === l))) return bad("gone, though not selected", [before, sel]);
  ed.history(false);
  if (lines().join("\n") !== before.join("\n")) return bad("undone", before);
  ed.history(true);
  if (lines().join("\n") !== after.join("\n")) return bad("redone", after);
  return null;
}

/** The same for the new Markdown editor: the text, and the caret or selection, are where the places alone say; and
 *  undoing all of it leaves what the page put there. `raw`: its source view. */
async function random2(seed, steps, raw) {
  let x = seed * 2654435761 >>> 0;
  const log = [], rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; }, pick = (l) => l[rnd(l.length)];
  const WORDS = ["a", "b", "ab", "a b", "go", "a\nb", "- a", "a\n\nb", "# a", "```\na\nb\n```", "**a** b"];
  if (raw) { ed.setRaw(true); ed.focus(); }
  const m = ed.m;
  for (let n = 0; n < steps; n++) {
    const v = ed.value, T = m.T, room = v !== T ? ed.room.g : null, k = rnd(12), { a, f } = m;
    const bad = (why, more) => ({ seed, n, raw, why, v, T, a, f, now: ed.value, T1: m.T, a1: m.a, f1: m.f, more, log: log.slice(-1) });
    if (k < 4) {
      const t = pick(["a", "b", " x", "a", "go"]);
      log.push(["type", t, a, f]);
      ed.edit("type", (m) => (raw ? (m.T = m.T.slice(0, m.lo) + t + m.T.slice(m.hi), m.a = m.f = m.lo + t.length) : m.insert(t)));
      const letters = (s) => s.replace(/[^a-z]/g, ""), rest = letters(T.slice(0, Math.min(a, f)) + t + T.slice(Math.max(a, f)));
      if (letters(ed.value) !== rest) return bad("typed", rest);
    } else if (k === 4) {
      const p = rnd(T.length + 1), q = rnd(2) ? p : rnd(T.length + 1);
      log.push(["select", p, q]);
      if (raw) ed.ta.setSelectionRange(Math.min(p, q), Math.max(p, q)), ed.readRaw(); else { m.set(p, q); ed.draw(); }
    } else if (k === 5 && a === f && !raw) {
      log.push(["enter"]);
      ed.edit("enter", (m) => m.enter());
    } else {
      const all = `\n\n${v}\n\n`, starts = [];
      for (let i = all.indexOf("\n\n"); i >= 0 && i <= v.length; i = all.indexOf("\n\n", i + 1)) if (!i || i === v.length || v[i - 1] !== "\n" || v[i] !== "\n") starts.push(i);
      let at = pick(starts), gone = 0, w = "";
      if (k < 10 || v.length < 3) {
        w = pick(WORDS);
        if (v && (at === v.length || (rnd(2) && at >= 2))) { if (at !== v.length) at -= 2; w = `\n\n${w}`; } else if (v) w += "\n\n";
      } else {
        let z = v.indexOf("\n\n", at);
        if (z < 0) z = v.length;
        if (z === at || v[at] === "\n") continue;
        if (v.startsWith("\n\n", z)) z += 2; else if (at >= 2) at -= 2;
        gone = z - at;
      }
      log.push(["put", at, gone, w]);
      const real = (p) => (room === null || (room && p <= room) ? p : Math.max(room, p - 2)), lo = real(Math.min(a, f)), hi = real(Math.max(a, f)), within = !gone && lo < at && at < hi, x0 = v.slice(at, at + gone), s0 = at && at + gone - x0.replace(/^\n+/, "").length, e0 = at + gone < v.length ? at + x0.replace(/\n+$/, "").length : v.length, hit = gone && ((lo <= e0 && hi >= s0) || (lo < at + gone && hi > at));
      const inRoom = room !== null && a === f && (room ? a > room && a <= room + 2 : !a), sel = v.slice(lo, hi);
      ed.beside(at, gone, w);
      const want = v.slice(0, at) + w + v.slice(at + gone), now = ed.value;
      if (within) { if (now.length !== v.length + w.replace(/^\n+|\n+$/g, "").length + 2) return bad("put above", want); } else if (now !== want) return bad("put", want);
      const free = m.T !== now, g = free ? ed.room.g : null, back = (p) => (g === null || (g && p <= g) ? p : Math.max(g, p - 2)), lo1 = back(m.lo), hi1 = back(m.hi);
      if (inRoom && now && !(free && m.a === m.f && (g ? m.a > g && m.a <= g + 2 : !m.a))) return bad("not in the empty one");
      if (hit && lo >= s0 && hi <= e0 && now && !(free && m.a === m.f && (g ? m.a > g && m.a <= g + 2 : !m.a))) return bad("not in an empty one");
      if (!inRoom && !hit && v) {
        // (a code block typed into so that it doesn't end takes in what's below it, and lets it go again)
        const open = (t) => (t.match(/^`{3,}/gm) ?? []).length % 2;
        // (what isn't raw has no place in a marker or a blank line: the ends are beside it)
        const said = (t) => (raw ? t : t.replace(/[^a-z]/g, ""));
        if ((raw || (!open(v) && !open(now))) && said(now.slice(lo1, hi1)) !== said(sel)) return bad("the selection", [sel, now.slice(lo1, hi1)]);
        // (what is around it in its paragraph too)
        const near = (t, p, q) => [t.slice(0, p).split("\n\n").at(-1).replace(/^\n+/, ""), t.slice(q).split("\n\n")[0].replace(/\n+$/, "")].join("|");
        if (lo === hi && !(v[lo - 1] === "\n" && v[lo] === "\n") && !open(v) && !open(now) && near(now, lo1, hi1) !== near(v, lo, hi)) return bad("the caret", [near(v, lo, hi), near(now, lo1, hi1)]);
      }
      if (ed.ta && ed.ta.value !== m.T) return bad("what's shown");
    }
    if (n % 40 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  // (all of it undone and done again)
  const T = m.T, v = ed.value;
  for (let i = 0; ed.undos.length && i < 1000; i++) ed.undo();
  const T0 = m.T;
  for (let i = 0; ed.redos.length && i < 1000; i++) ed.redo();
  return m.T === T && ed.value === v ? null : { seed, why: "undone and done again", T0, T, T1: m.T, log: log.slice(-8) };
}

// ---- the editor by itself
const out = await Bun.build({ entrypoints: [new URL("../board/blocks.ts", import.meta.url).pathname], format: "esm", target: "browser" });
if (!out.success) { console.log("FAIL the editor builds", out.logs.join("\n")); process.exit(1); }
const code = await out.outputs[0].text();
const out2 = await Bun.build({ entrypoints: [new URL("../mdedit/editor.ts", import.meta.url).pathname], format: "esm", target: "browser" });
if (!out2.success) { console.log("FAIL the new editor builds", out2.logs.join("\n")); process.exit(1); }
const code2 = await out2.outputs[0].text();
const B = await browser();
try {
  const P = await B.tab(), H = hands(P);
  await P.ev(`(document.body.innerHTML = '<div id="editor"></div>', window.__mb = URL.createObjectURL(new Blob([${J(code)}], { type: "text/javascript" })), true)`);
  let whole = true; // (as the page has it: Ctrl+A selects all of it, and Undo is the whole text's; a board's block has neither)
  const start = (v, at) => P.ev(`import(__mb).then(({ BlockEditor, splitBlocks }) => { window.cuts = (t) => splitBlocks(t).length; const plain = (s) => { const d = document.createElement("div"); d.textContent = s; d.style.whiteSpace = "pre-wrap"; return d.innerHTML; }; window.told = []; window.ed = new BlockEditor(${J(v)}, { render: plain, highlight: plain, keepEmpty: true, selectsAll: ${whole}, onChange: (x) => told.push(x) }); document.querySelector("#editor").replaceChildren(ed.el); ed.focusAt(${at}); return true; })`);
  const put = (at, gone, words = "") => P.ev(`(ed.putBeside(${at}, ${gone}, ${J(words)}), true)`);
  const value = () => P.ev(`ed.value`), blur = () => P.ev(`(document.activeElement.blur(), ed.value)`);
  const select = (a, b, way = "forward") => P.ev(`(${FIELD}.setSelectionRange(${a}, ${b}, ${J(way)}), true)`);
  /** `v` with the caret at `at`; the page takes out and puts in; typed "X" then: the text, and the same once it's left */
  const once = async (v, at, ...what) => { await start(v, at); await mark(P); for (const w of what) await put(...w); const kept = await same(P); await H.type("X"); const got = await value(), left = await blur(); return `${kept} ${got}${left === got ? "" : ` LEFT ${left}`}`; };
  const ALIKE = [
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
  ];
  for (whole of [false, true]) for (const [what, args, want] of ALIKE) { const got = await once(...args); ok(got === `true ${want}`, what, { got, want: `true ${want}` }); }
  // (blanks and line breaks typed)
  await start("mine", 4); await H.key("Enter"); await H.type("  "); await put(0, 0, "msg\n\n"); await H.type("X");
  ok((await value()) === "msg\n\nmine\n\n  X" && (await blur()) === "msg\n\nmine\n\n  X", "a new paragraph's own spaces are there once", await value());
  await start("mine", 4); await H.key("Enter"); await H.key("Enter"); await put(0, 0, "first\n\n"); await put(5, 0, "\n\nsecond"); await H.type("X");
  ok((await value()) === "first\n\nsecond\n\nmine\n\n\n\nX" && (await blur()) === (await value()), "empty paragraphs made with Enter stay", await value());
  for (const [what, v, at, w] of [["before them", "mine", 4, "one.\n\n"], ["below them", "", 0, "one."]]) {
    await start(v, at); await put(0, 0, w); if (!v) await H.type("mine"); await H.key("Enter"); await H.type("X");
    ok((await value()) === "one.\n\nmine\n\nX" && (await blur()) === "one.\n\nmine\n\nX", `Enter as words had come, in a paragraph begun ${what}: a new one`, await value());
  }
  await start("- a", 3); await H.key("Enter"); await H.key("Enter"); await H.type("b");
  ok((await value()) === "- a\n\nb" && (await blur()) === "- a\n\nb", "a list ended with Enter in an empty item: what's typed then is a paragraph of its own", await value());
  await start("- a", 3); await H.key("Enter"); await H.key("Backspace"); await H.key("Backspace"); await H.type("b");
  ok((await value()) === "- a\n\nb" && (await blur()) === "- a\n\nb", "…or with Backspace", await value());
  await start("- a", 3); await H.key("Enter"); await H.type("b"); await H.key("Enter"); await H.type("c");
  ok((await value()) === "- a\n- b\n- c", "…and a list's items stay right under each other", await value());
  await start("-\nab", 4); await H.key("Enter"); await H.type("X");
  ok((await value()) === "-\nab\n- X", "…and one whose words begin on its second line has a next one too", await value());
  await start("> q\na", 5); const looked = await blur();
  await start("> q\na", 5); await H.type("X");
  ok(looked === "> q\na" && (await value()) === "> q\n\naX" && (await blur()) === "> q\n\naX", "a block only looked at changes nothing; typed in, it's apart from the one above it, as it shows", [looked, await value()]);
  for (const [first, want] of [["gone.", "X\n\nmine"], ["mine", "gone.\n\nX"]]) {
    await start("", 0); await put(0, 0, "mine"); await put(0, 0, "gone.\n\n"); await P.ev(`(ed.activate(ed.blocks.findIndex((b) => b.src === ${J(first)}), 1e9), true)`);
    await put(first === "gone." ? 0 : 5, first === "gone." ? 7 : 6, ""); await H.type("X");
    ok((await value()) === want && (await blur()) === want, `two messages back, "${first}" pressed and then gone: what's typed is a paragraph of its own`, await value());
  }
  await start("- apples", 8); await put(0, 0, "msg\n\n"); await H.key("Enter"); await H.type("oranges");
  ok((await value()) === "msg\n\n- apples\n- oranges" && (await blur()) === "msg\n\n- apples\n- oranges", "Enter in a list as words had come: the next item, on a line of its own", await value());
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
  // (all of it selected, over two paragraphs, as one comes: that one isn't part of what's typed over; and Undo has both again)
  await start("a b\n\nc d", 3); await H.key("a", 2, ["selectAll"]); await put(0, 0, "one.\n\n"); await H.type("X"); const over = await value();
  await H.key("z", 2, ["undo"]);
  ok(over === "one.\n\nX" && (await value()) === "one.\n\na b\n\nc d", "all of it selected as a message comes: typing replaces what was selected, and Undo brings it back", [over, await value()]);
  // (…and one that belongs between two of those selected comes there: in its order, and not selected)
  await start("mine", 4); await put(0, 0, "first\n\n"); await H.key("a", 2, ["selectAll"]); await put(7, 0, "second\n\n"); const order = await value(); await H.type("X");
  ok(order === "first\n\nsecond\n\nmine" && (await value()) === "first\n\nsecond\n\nX", "all of it selected as a message comes that belongs in the middle: it's there, and typing replaces none that wasn't selected", [order, await value()]);
  // (the empty one kept to write in stays that, no part of the text, also as what replaced all of it is undone)
  const room = [];
  for (const between of [false, true]) {
    if (between) { await start("a\n\nmine\n\nb", 5); await put(3, 6); } else { await start("", 0); await put(0, 0, "first"); }
    room.push(await value()); await H.key("a", 2, ["selectAll"]); await H.type("X"); room.push(await value()); await H.key("z", 2, ["undo"]); room.push(await value(), await blur());
  }
  ok(JSON.stringify(room) === JSON.stringify(["first", "X", "first", "first", "a\n\nb", "X", "a\n\nb", "a\n\nb"]), "an empty paragraph kept to write in, all selected, typed over, and undone: the text is as it was", room);
  // (a line break alone, as when it is dictated)
  const breaks = [];
  for (const v of ["hello\n", "hello\n\n"]) { await start("hello", 5); await P.ev(`(ed.add(${J(v)}), true)`); breaks.push(await value()); await P.ev(`(ed.add(${J(v + "you")}), true)`); breaks.push(await value()); }
  ok(JSON.stringify(breaks) === JSON.stringify(["hello\n", "hello\nyou", "hello\n\n", "hello\n\nyou"]), "a line break added alone is there, and words after it", breaks);
  // (a line break typed after an item, a message come right below it, and Enter: the new item is apart from that one in the
  //  text too, before a letter is typed)
  await start("- a\n\nb", 3); await P.ev(`document.execCommand("insertLineBreak")`); await put(5, 0, "one.\n\n"); await H.key("Enter"); const item = await value();
  ok((await P.ev(`cuts(ed.value)`)) === 4 && /\n- \n\none\./.test(item), "a new list item above a message is apart from it at once", item);
  // (words in a new paragraph taken back, what was below it gone meanwhile: the caret is in that one again)
  await start("go\n\nmsg", 2); await H.key("Enter"); await put(2, 7); await H.type("X"); const x = await value(); await H.key("z", 2, ["undo"]); await H.type("Y");
  ok(x === "go\n\nX" && (await value()) === "go\n\nY", "words in a new paragraph, undone: what's typed next is in that one", [x, await value()]);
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
  for (let r = 0; r < ROUNDS && !bad; r++) { whole = r % 8 > 3; await start(["", "", "go\n\nhello", "mine"][r % 4], 0); bad = await P.ev(`__random(${SEED + r}, 60)`); }
  ok(!bad, `${ROUNDS} times at random: all that's typed and all that came is there, each where it was put, and the selection as it was`, bad);
  whole = true;
  await P.ev(`(window.__over = ${randomOver}, true)`);
  let typedOver = null;
  for (let r = 0; r < ROUNDS * 5 && !typedOver; r++) { await start("", 0); typedOver = await P.ev(`__over(${SEED + r})`); }
  ok(!typedOver, `${ROUNDS * 5} times at random, all of it selected as messages and files' lines come, then a letter typed: what came is whole, in its order, and Undo has the rest back`, typedOver);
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
  const composing = async (name, start, put, FIELD) => {
  const mark = () => P.ev(marked(FIELD)), same = () => P.ev(kept(FIELD));
  let cut = null;
  for (let r = 0; r < Math.min(40, ROUNDS) && !cut; r++) {
    let x = (SEED + r) * 2654435761 >>> 0; const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
    const all = [["ab"], ["go", "ab"], ["go", "ab", "```\na\n\nb\n```"], ["![a](b.png)", "- a", "go"], ["one", "", "ab"]][rnd(5)].map((t) => ({ t })), own = all[rnd(all.length)];
    // (in the new editor itself a caret has no place in a picture, a list's marker or a code block's first line)
    if (!own.t || (name === "the new editor: " && /^[!`-]/.test(own.t))) continue;
    const c = rnd(own.t.length + 1), text = () => all.map((b) => b.t).join("\n\n"), was = text(), log = [];
    let from = 0; for (const b of all) { if (b === own) break; from += b.t.length + 2; }
    await start(was, from + c); await mark();
    const word = "にほんごで", steps = 2 + rnd(3);
    for (let i = 1; i <= steps; i++) {
      await H.compose(word.slice(0, i));
      for (let n = rnd(3); n > 0; n--) {
        // (the plain box's text has what is composed already)
        const at = (k) => all.slice(0, k).reduce((m, b) => m + (b === own && !name ? b.t.length + i : b.t.length) + 2, 0);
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
    const ends = await P.ev(`__ends.length`), kept = await same();
    await H.type("日本"); own.t = own.t.slice(0, c) + "日本" + own.t.slice(c);
    const now = await value(), left = await blur();
    if (ends || !kept || now !== text() || left !== now) cut = { seed: SEED + r, was, c, log, ends, kept, now, left, want: text() };
  }
  ok(!cut, `${name}…and with an input method at work: what it has is never cut short, and lands where it was`, cut);
  };
  await composing("", start, put, FIELD);

  // ---- the new Markdown editor by itself: the same places, the same text
  const FIELD2 = `document.querySelector("#editor .me-c")`;
  const start2 = (v, a, f = a) => P.ev(`import(__me).then(({ Editor }) => { window.ed?.destroy?.(); document.querySelector("#editor").replaceChildren(); window.told = []; window.ed = new Editor(document.querySelector("#editor"), { value: ${J(v)}, breaks: true, onChange: (x) => told.push(x) }); ed.focus(); ed.m.set(${a}, ${f}); ed.focus(); return true; })`);
  const put2 = (at, gone, words = "") => P.ev(`(ed.beside(${at}, ${gone}, ${J(words)}), true)`);
  await P.ev(`(window.__me = URL.createObjectURL(new Blob([${J(code2)}], { type: "text/javascript" })), true)`);
  // (but in a picture, which is one thing there)
  for (const [what, [v, at, ...puts], want] of ALIKE.filter((c) => !c[0].includes("picture"))) {
    await start2(v, at); await P.ev(marked(FIELD2)); for (const w of puts) await put2(...w);
    const stays = await P.ev(kept(FIELD2)), told = await P.ev(`told.length`); await H.type("X"); const got = await value();
    ok(stays && !told && got === want, `the new editor: ${what}`, { stays, told, got, want });
  }
  // (undo, an input method, a press: as in the plain one)
  const raw = async (v, at) => { await start2(v, at); await P.ev(`(ed.setRaw(true), ed.ta.setSelectionRange(${at}, ${at}), true)`); }, RAW = `document.querySelector("#editor .me textarea")`;
  await start2("", 0); await H.type("abc"); await sleep(20); await put2(0, 0, "one.\n\n"); await H.key("z", 2); const un1 = await value(); await H.key("z", 10);
  ok(un1.trim() === "one." && (await value()) === "one.\n\nabc", "the new editor: undo takes back what was typed, and leaves the page's words; redo has it again below them", [un1, await value()]);
  await start2("my words", 8); await H.type(" X"); await put2(0, 0, "one.\n\n"); await put2(4, 0, "\n\ntwo."); await put2(0, 6); await H.key("z", 2); const un2 = await value(); await H.key("z", 10);
  ok(un2 === "two.\n\nmy words" && (await value()) === "two.\n\nmy words X", "the new editor: …also after more of them", [un2, await value()]);
  await start2("one\n\ntwo\n\nthree", 6); await put2(5, 5); const gap2 = await value(); await H.type("a"); await H.key("Backspace");
  ok(gap2 === "one\n\nthree" && (await value()) === gap2 && (await blur()) === gap2, "the new editor: the empty paragraph where a message was is none of the text, also once what was typed in it is gone", [gap2, await value()]);
  for (const [what, v, at, w] of [["before them", "mine", 4, "one.\n\n"], ["below them", "", 0, "one."]]) {
    await start2(v, at); await put2(0, 0, w); if (!v) await H.type("mine"); await H.key("Enter"); await H.type("X");
    ok((await value()) === "one.\n\nmine\n\nX", `the new editor, Enter as words had come, in a paragraph begun ${what}: a new one`, await value());
  }
  await composing("the new editor: ", start2, put2, FIELD2);
  await composing("the new editor's source: ", raw, put2, RAW);
  await start2("", 0); await put2(0, 0, "one."); await put2(4, 0, "\n\ntwo.");
  const spot2 = (i) => P.ev(`(() => { const r = ${FIELD2}.children[${i}].getBoundingClientRect(); return [r.left + 60, r.top + r.height / 2]; })()`);
  await mouse(await spot2(0), () => put2(0, 0, "zero.\n\n")); await H.type("X"); await mouse(await spot2(3)); await H.type("Y");
  ok((await value()).replace("X", "") === "zero.\n\none.\n\ntwo.\n\nY" && /X/.test(await value()), "the new editor: pressed as a message comes, and in the empty paragraph below them: written in", await value());
  await P.ev(`(window.__random2 = ${random2}, true)`);
  let bad2 = null;
  for (let r = 0; r < ROUNDS && !bad2; r++) { await start2(["", "", "go\n\nhello", "mine"][r % 4], 0); bad2 = await P.ev(`__random2(${SEED + r}, 60, ${r % 3 === 2})`); }
  ok(!bad2, `the new editor, ${ROUNDS} times at random: the same, and undo has only what the person did`, bad2);
} finally { await B.close(); }

// ---- the page: ten messages on their way, and the host refuses each while the person writes the next one; in the plain box
//      and in the new Markdown editor
for (const md of [false, true]) await withHostLine(async (T) => {
  const FIELD = `document.querySelector("#editor ${md ? ".me-c" : "textarea"}")`, ok = (c, what, d) => okay(c, md ? `the new editor: ${what}` : what, d);
  const mark = (P) => P.ev(marked(FIELD)), same = (P) => P.ev(kept(FIELD));
  const P = T.P, H = hands(P), box = () => P.ev(md ? `[...(${FIELD}?.children ?? [])].map((v) => v.innerText.replace(/[\\u200b\\ufeff]/g, "").replace(/\\n$/, "")).join("\\n\\n")` : `(document.querySelector("#editor .mb") ? [...document.querySelectorAll("#editor .mb > *")].map((v) => v.querySelector("textarea")?.value ?? v.innerText.trim()).join("\\n\\n") : "")`);
  await P.ev(`(localStorage.setItem("sagebrush-md-editor", "${md ? 1 : 0}"), true)`);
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
  const BLOCK = `[...document.querySelectorAll("#editor ${md ? ".me-c > *" : ".mb-block"}")]`;
  /** the box written in, at its end */
  const write = async () => {
    // (the new editor takes the box over once its file is there, at the first key or press)
    if (md && !(await P.ev(`!!${FIELD}`))) { await P.ev(`([...document.querySelectorAll("#editor .mb-block")].at(-1)?.click(), true)`); await H.key("ArrowLeft"); await P.until(`!!${FIELD}`); }
    if (md) { await P.ev(`(${FIELD}.focus(), true)`); await H.key("End", 2); }
    else await P.ev(`(${FIELD} || ${BLOCK}.at(-1).click(), ${FIELD}.focus(), ${FIELD}.setSelectionRange(1e6, 1e6), true)`);
  };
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
  const empty = async () => { await P.ev(`(${FIELD}?.focus(), true)`); for (let i = 0; i < 40 && (await box()).trim(); i++) { await H.key("a", 2, ["selectAll"]); await H.key("Backspace"); await H.key("Backspace"); } };

  // (a message back in the plain box, before the first key: the new editor takes over the empty paragraph below it too)
  if (md) {
    await P.ev(`([...document.querySelectorAll("#editor .mb-block")].at(-1)?.click(), true)`); await H.type("msg"); await P.ev(`(document.querySelector("#send").click(), true)`);
    for (const t = Date.now(); !held.length && Date.now() - t < 10_000; ) await sleep(10);
    for (const r of held.splice(0)) r({ error: { code: -32000, message: "not now" } });
    const back = await T.seen(`/msg/.test(document.querySelector("#editor .mb")?.innerText ?? "")`, 5000), plain = await P.ev(`document.querySelector("#editor textarea")?.value ?? null`);
    await H.key("Shift", 8); await P.until(`!!${FIELD}`); await H.type("X");
    const now = await box();
    ok(back && plain === "" && now === "msg\n\nX", "taking over a box a message is back in: what's typed next is below it", [back, plain, now]);
    await empty();
  }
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
    for (const t = Date.now(); !(await box()).trim() && Date.now() - t < 5000; ) await sleep(20);
    hold(); await empty();
    return heard;
  };
  /** the paragraph written in */
  const into = () => P.ev(md ? `(() => { let n = getSelection().focusNode; while (n && n.parentElement !== ${FIELD}) n = n.parentElement; return n?.innerText.trim(); })()` : `${FIELD}?.value`);
  /** these sent, all on their way */
  const away = async (...l) => { for (const [i, t] of l.entries()) { await write(); await H.type(t); await H.key("Enter", 8); for (const t0 = Date.now(); held.length <= i && Date.now() - t0 < 10_000; ) await sleep(10); } };
  await away("go", "hello"); await refuse(1);
  {
    const at = await P.ev(`(() => { const r = ${BLOCK}[0].getBoundingClientRect(); return { x: r.left + 8, y: r.top + r.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) { await P.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 }); await sleep(30); }
  }
  const pressed = await into();
  if (md) { await H.key("Home"); await H.key("End", 8); } else await P.ev(`(${FIELD}?.setSelectionRange(0, 2), true)`);
  await mark(P); await refuse(1); const stays = await same(P); await H.type("X");
  const x1 = await box(), h1 = await sentAs();
  ok(pressed === "go" && stays && x1.trim() === "X\n\nhello" && h1 === "X\n\nhello", "a message that came back pressed and selected as the next comes: typing replaces that one, and both are sent as they are", [pressed, stays, x1, h1]);
  // (Find has the keyboard as a message comes back above the draft: closed, the same words are selected)
  await away("old words"); await write(); await H.type("new draft");
  await H.key("ArrowLeft", 10); await H.key("f", 2);
  const finding = await P.ev(`document.activeElement.matches(".sb-find input")`);
  await refuse(1);
  const stayed = await P.ev(`document.activeElement.matches(".sb-find input")`);
  for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await H.type("X");
  const afterFind = await box();
  ok(finding && stayed && afterFind === "old words\n\nnew X", "a message back while Find is open: closed, what was selected in the draft still is", { finding, stayed, afterFind });
  await empty();
  // (…and as a file's line comes below a draft that begins with an empty line, which the plain box then leaves out)
  await write();
  for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  // (the draft as it's kept: what the box shows of a block nobody writes in isn't its Markdown)
  const raw = async () => { await sleep(450); await T.run(1000); return P.ev(`(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")[${J(c)}] ?? null)`); };
  await H.type("new draft"); const typedIn = await raw();
  if (md) { await H.key("Home"); for (let i = 0; i < 3; i++) await H.key("ArrowRight", 8); }
  else await P.ev(`(${FIELD}.setSelectionRange(${FIELD}.value.indexOf("new"), ${FIELD}.value.indexOf("new") + 3), true)`);
  await H.key("f", 2);
  await P.ev(`(() => { const d = new DataTransfer(); d.items.add(new File(["a"], "small.csv", { type: "text/csv" })); const to = document.querySelector("#log"); for (const t of ["dragenter", "dragover", "drop"]) to.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: d })); return true; })()`);
  let withFile = ""; for (const t = Date.now(); !/small.*\.csv/.test(withFile) && Date.now() - t < 10_000; await sleep(50)) withFile = await raw() ?? "";
  const inFind = await P.ev(`document.activeElement.matches(".sb-find input")`);
  for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await H.type("X"); const withX = await raw();
  await H.key("z", 2, ["undo"]); const undone = await raw();
  // (what was selected replaced, or nothing)
  const right = [withFile.replace("new draft", "X draft"), ...Array.from({ length: withFile.length + 1 }, (_, i) => withFile.slice(0, i) + "X" + withFile.slice(i))].includes(withX);
  ok((md || /^\n/.test(typedIn)) && inFind && /new draft/.test(withFile) && /\.csv/.test(withFile) && right && undone === withFile, "a file's line comes while Find is open: what's typed then replaces only what was selected, and Ctrl+Z takes it back", { inFind, typedIn, withFile, withX, undone });
  await empty();
  // (a real press in the box once a message is back: the empty line below it, the message, the box's middle, its lower edge)
  const lost = [];
  for (const [what, place, want] of [
    ["the empty line", `at(document.querySelector("#editor ${md ? ".me-c" : ".mb"}").lastElementChild, 0.5)`, "msg\n\nX"],
    ["the message", `at(${BLOCK}.find((b) => b.innerText.trim() === "msg"), 0.5)`, "msgX"],
    ["the middle", `at(document.querySelector("#editor ${md ? ".me-c" : ".mb"}"), 0.5)`, null],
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
  // (the new editor puts no spaces at a paragraph's start)
  ok(h2 === `msg\n\nmine\n\n${md ? "" : "  "}X`, "a paragraph's own spaces are sent once", h2);
  await away("first", "second"); await H.type("mine"); await H.key("Enter"); await H.key("Enter"); await refuse(1); await refuse(1); await H.type("X");
  const h3 = await sentAs();
  ok(h3 === "first\n\nsecond\n\nmine\n\n\n\nX", "…and the empty paragraphs made with Enter are sent", h3);

  // (what shows as two is two: in the draft kept, and in what is sent)
  /** (once `last`, typed last, is in it) */
  const stored = async (last) => { const at = `(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")[${J(c)}] ?? "")`; await T.run(1000); await T.seen(`${at}.includes(${J(last)})`, 5000); return P.ev(at); };
  for (const [mine, next, want] of [["mine", "next", "msg\n\nmine\n\nnext"], ["- apples", "oranges", "msg\n\n- apples\n- oranges"]]) {
    await away("msg"); await H.type(mine); await refuse(1); await H.key("Enter"); await H.type(next);
    const d = await stored(next), h = await sentAs();
    ok(d === want && h === want, `Enter once a message is back, after "${mine}": what's typed then is apart from it, kept and sent`, [d, h]);
  }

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
  if (md) { await P.ev(`(${FIELD}.focus(), true)`); await H.key("Home", 2); await H.key("End"); }
  else { await P.ev(`([...document.querySelectorAll("#editor .mb-block")].find((b) => b.innerText.trim() === "gone.")?.click(), true)`); await write(); }
  const in1 = await into(); await H.key("Enter"); // (a paragraph below it)
  await H.type("mi"); await mark(P);
  late(); told();
  const left = await T.seen(`!/gone\\./.test(document.querySelector("#editor").innerText)`, 10_000);
  await H.type("ne");
  got = await box();
  ok(there && in1 === "gone." && left && got.trimEnd() === "mine" && await same(P), "a message taken back that had arrived leaves the box between two keys: what's typed stays", { there, in1, left, got });
  await empty();
  // (two sent: the second refused, the first taken back and pressed, and then it had arrived after all)
  const lates = [], tolds = [];
  T.at["chat.send"] = (raw, real) => new Promise((r) => lates.push({ text: raw.text, real: () => r(real()), refuse: () => r({ error: { code: -32000, message: "not now" } }) }));
  T.at["chat.cancel"] = (_, real) => new Promise((r) => tolds.push(() => r(real())));
  for (const [i, t] of ["gone.", "mine"].entries()) { await write(); await H.type(t); await H.key("Enter", 8); for (const t0 = Date.now(); lates.length <= i && Date.now() - t0 < 10_000; ) await sleep(10); }
  lates[1].refuse(); await T.seen(`/mine/.test(document.querySelector("#editor").innerText)`, 5000);
  await T.run(60_000, `!!${back}`); await P.ev(`(${back}?.click(), true)`);
  const there2 = await T.seen(`/gone\\./.test(document.querySelector("#editor").innerText)`, 5000);
  const on = await P.ev(`(() => { const r = [...(${md ? `${FIELD}.children` : `document.querySelectorAll("#editor .mb-block")`})].find((b) => b.innerText.trim() === "gone.").getBoundingClientRect(); return { x: r.left + 8, y: r.top + r.height / 2 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) { await P.send("Input.dispatchMouseEvent", { type, ...on, button: "left", clickCount: 1 }); await sleep(30); }
  lates[0].real(); for (const t = Date.now(); !tolds.length && Date.now() - t < 5000; ) await sleep(20);
  tolds.forEach((f) => f());
  const left2 = await T.seen(`!/gone\\./.test(document.querySelector("#editor").innerText)`, 10_000);
  await H.type("X");
  const d2 = await stored("X"), shows2 = (await box()).split(/\n{2,}/).filter((t) => t.trim()).join("\n\n"), h2b = await sentAs();
  ok(there2 && left2 && ["X\n\nmine", "mine\n\nX"].includes(shows2) && d2.trim() === shows2 && h2b === shows2, "one taken back, pressed, and then there after all: what's typed is apart from the message beside it, as it shows, kept and sent", { there2, left2, shows2, d2, h2b });
  // (at random: typed, Enter, Backspace, pressed, while messages come back, are taken back, and arrive after all. What the
  //  box shows as so many paragraphs and list items are those in the draft kept and in what is sent, in that order)
  {
    const lines = (t) => t.split("\n").map((l) => l.replace(/^[\s\u2022-]+/, "").trim()).filter(Boolean);
    const parts = (t) => t.split(/\n(?:[ \t]*\n)+|\n(?=[ \t]*-(?: |$))/).map((l) => l.replace(/^[\s-]+/, "").trim()).filter(Boolean);
    const shown = async () => lines(await box()), flat = (l) => l.join("");
    const without = (l, x) => { const i = l.indexOf(x); return [...l.slice(0, i), ...l.slice(i + 1)]; };
    let x = (SEED * 2654435761 + 99) >>> 0, wrong = null, n = 0, steps = 0;
    const rnd = (k) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % k; };
    for (let round = 0; round < Math.max(6, Math.min(40, ROUNDS / 10)) && !wrong; round++) {
      const log = [], bad = (why, more) => { wrong ??= { round, why, log: log.slice(-12), ...more }; };
      const press = async () => { const i = rnd(8); await P.ev(md ? `(() => { const l = [...${FIELD}.children], e = l[${i} % l.length], r = document.createRange(); ${FIELD}.focus(); r.selectNodeContents(e); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); })()`
        : `(() => { const l = [...document.querySelectorAll("#editor .mb > *")], e = l[${i} % l.length]; if (!e.querySelector("textarea")) e.click(); const f = ${FIELD}; f.focus(); f.setSelectionRange(1e6, 1e6); })()`); };
      /** something the person does, and what the box shows then */
      const hand = async () => {
        const k = rnd(9), was = await shown();
        if (!await P.ev(`!!${FIELD} && document.activeElement === ${FIELD}`)) { await write(); log.push("write"); }
        if (k < 3) {
          const w = `${rnd(5) ? "" : "- "}w${++n}z`;
          log.push(w);
          await H.type(w);
          const now = await shown(), t = lines(w)[0], at = now.findIndex((l) => l.includes(t)), rest = now[at]?.replace(w, "").replace(t, "").trim();
          if (at < 0 || (now.length === was.length ? was.some((l, i) => l !== (i === at ? rest : now[i])) : flat(without(now, now[at])) !== flat(was))) bad("typed", { was, now });
        } else if (k < 6) { log.push("Enter"); await H.key("End"); await H.key("Enter"); const now = await shown(); if (now.join("|") !== was.join("|")) bad("Enter", { was, now }); }
        else if (k < 7) { log.push("Backspace"); await H.key("Backspace"); const now = await shown(); if (flat(was).replace(/\s/g, "").length - flat(now).replace(/\s/g, "").length > 1) bad("Backspace", { was, now }); }
        else { log.push("press"); await press(); const now = await shown(); if (now.join("|") !== was.join("|")) bad("a press", { was, now }); }
        steps++;
      };
      const texts = Array.from({ length: 4 }, () => `${rnd(4) ? "" : "- "}m${++n}z`);
      lates.length = tolds.length = 0;
      T.at["chat.send"] = (raw, real) => new Promise((r) => lates.push({ text: raw.text, real: () => r(real()), refuse: () => r({ error: { code: -32000, message: "not now" } }) }));
      for (const [i, t] of texts.entries()) { await write(); await H.type(t); await H.key("Enter", 8); for (const t0 = Date.now(); lates.length <= i && Date.now() - t0 < 10_000; ) await sleep(10); }
      const waiting = [...lates], coming = async (l, was) => {
        const t = lines(l.text)[0];
        for (const t0 = Date.now(); !(await shown()).includes(t) && Date.now() - t0 < 5000; ) await sleep(20);
        const now = await shown();
        if (without(now, t).join("|") !== was.join("|")) bad("come back", { t, was, now });
      };
      for (let i = 0; i < 2; i++) { for (let j = rnd(4); j--; ) await hand(); const [l] = waiting.splice(rnd(waiting.length), 1), was = await shown(); log.push(`refused ${l.text}`); l.refuse(); await coming(l, was); }
      const doubts = (k) => `[...document.querySelectorAll("#log button")].filter((b) => b.textContent === "Take back").length === ${k}`;
      await T.run(60_000, doubts(2));
      for (const [k, l] of waiting.entries()) {
        for (let j = rnd(4); j--; ) await hand();
        const was = await shown(), told = tolds.length;
        log.push(`taken back ${l.text}`);
        await T.seen(doubts(2 - k), 5000); // (the one before is gone from the chat)
        await P.ev(`(${back}?.click(), true)`); await coming(l, was);
        for (let j = rnd(4); j--; ) await hand();
        const t = lines(l.text)[0], mid = await shown(), arrives = rnd(3) > 0 && mid.includes(t) && !l.text.startsWith("-"); // (an item written on below is the person's by then)
        if (arrives) { log.push(`arrived ${l.text}`); l.real(); }
        for (const t0 = Date.now(); tolds.length <= told && Date.now() - t0 < 5000; ) await sleep(20);
        tolds.slice(told).forEach((f) => f());
        // (one that reaches the host only once it knows it was taken back: nothing comes of it)
        if (!arrives) { l.real(); await sleep(50); const now = await shown(); if (now.join("|") !== mid.join("|")) bad("late, and taken back", { t, was: mid, now }); }
        if (arrives) { for (const t0 = Date.now(); (await shown()).includes(t) && Date.now() - t0 < 5000; ) await sleep(20); const now = await shown(); if (without(mid, t).join("|") !== now.join("|")) bad("arrived after all", { t, was: mid, now }); }
      }
      for (let j = rnd(5); j--; ) await hand();
      await write(); const end = `e${++n}z`; await H.type(end);
      const now = await shown(), kept = parts(await stored(end)), went = parts(await sentAs() ?? "");
      if (kept.join("|") !== now.join("|") || went.join("|") !== now.join("|")) bad("not what the box shows", { now, kept, went });
      await empty();
    }
    ok(!wrong, "at random, messages refused, taken back, there after all, between a person's keys: what shows as so many paragraphs and items is so in the draft and in what is sent", wrong);
    if (!wrong) console.log(`     (${steps} things done by the person)`);
  }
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
}).catch((e) => ok(false, md ? "the new editor: stopped" : "stopped", String(e?.stack ?? e).slice(0, 600)));

// ---- a tab loaded again, the draft another's: its own words come below that one while its box has the keyboard already
{
  let server;
  const port = await startServe(() => (server = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port, D = await browser();
  try {
    const at = `http://127.0.0.1:${port}/agents/?ui=next&chat`;
    const tab = async () => { const T = await D.tab(); await plainBox((...m) => T.send(...m)); await T.navigate(at); await T.until(`!!document.querySelector("#editor")`); return T; };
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
