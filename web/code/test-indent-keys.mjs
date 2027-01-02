// ci: web-runner order=493 runner=bun chrome
// The indentation keys where a file's text is edited, beside a chat and on its own page, and Tab over a selection
// in a notebook's cell, in headless Chrome on the built
// pages: Tab, Shift+Tab, Enter and Backspace, typed and undone as a person does, each time what the file has at the end.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/code/test-indent-keys.mjs
import { check } from "../../host/test/kit.mjs";
import { sleep, J, B, FIELD, EDIT, TEXT, PANE, W, A, write, open, end } from "../page/typed-back-kit.mjs";
import { indentOf } from "./indent-keys.ts";

const { ok, done } = check("indent-keys");
const VK = { Tab: 9, Enter: 13, Backspace: 8, Escape: 27, z: 90 };
let n = 0;

for (const [t, name, want] of [["", "a.py", "    "], ["if x:\n  y\n", "a.py", "  "], ["a\n\tb\n", "a.c", "\t"], ["", "Makefile", "\t"], ["", "sub/main.go", "\t"], ["{\n    1\n}", "a.json", "    "], ["", "a.txt", "    "]])
  ok(indentOf(t, name) === want, `one level in ${name} of ${J(t)}`, indentOf(t, name));

/** [what, the text, the caret or selection, the keys (a string: typed), the text after, not in a notebook's cell (whose step is four)] */
const CASES = [
  ["Enter after a colon goes one level in, and stays there; Backspace goes back out", "", [0, 0], ["def f(x):", "Enter", "y = x", "Enter", "return y", "Enter", "Backspace", "f(1)"], "def f(x):\n    y = x\n    return y\nf(1)"],
  ["Tab with nothing selected indents at the caret", "ab", [1, 1], ["Tab"], "a    b"],
  ["Tab with several lines selected indents them, none is lost", "a\nb\n\nc\n", [0, 6], ["Tab"], "    a\n    b\n\n    c\n"],
  ["Tab twice with a whole line selected: it's there, twice as far in", "result = 4\nmore\n", [0, 11], ["Tab", "Tab"], "        result = 4\nmore\n"],
  ["…the last line, with no line end", "a\nresult = 4", [2, 12], ["Tab", "Tab"], "a\n        result = 4"],
  ["Tab with a word selected: the line goes in, the word stays, and is what's typed over", "a = one", [4, 7], ["Tab", "two"], "    a = two"],
  ["Shift+Tab and then Tab on a selected line: as it was", "    a\nb\n", [0, 5], ["Shift+Tab", "Tab"], "    a\nb\n"],
  ["lines selected from an empty first one", "\nabc\ndef\n", [0, 5], ["Tab"], "\n    abc\ndef\n"],
  ["…and Shift+Tab takes that back", "a\nb\nc\n", [0, 4], ["Tab", "Shift+Tab"], "a\nb\nc\n"],
  ["…and so does Undo, in one step", "a\nb\nc\n", [0, 4], ["Tab", "Ctrl+z"], "a\nb\nc\n"],
  ["Shift+Tab, the caret in a line: that line only", "    a\n    b\n", [11, 11], ["Shift+Tab"], "    a\nb\n"],
  ["in a file indented by two, two", "if x:\n  y\nz:", [12, 12], ["Enter", "q"], "if x:\n  y\nz:\n  q"],
  ["…and Tab, then Shift+Tab, of its one indented line: as it was", "if x:\n  go()\nnext()\n", [6, 12], ["Tab", "Shift+Tab"], "if x:\n  go()\nnext()\n"],
  ["…at the caret as well", "if x:\n  go()\nnext()\n", [8, 8], ["Tab", "Shift+Tab"], "if x:\n  go()\nnext()\n"],
  ["…and Shift+Tab, then Tab", "if x:\n  go()\nnext()\n", [6, 12], ["Shift+Tab", "Tab"], "if x:\n  go()\nnext()\n", true],
  ["Tab and Shift+Tab leave a line of spaces between others as it is", "a\n  \nb\n", [0, 6], ["Tab", "Shift+Tab"], "a\n  \nb\n", true],
  ["Escape and then Tab leaves the text as it is", "ab", [1, 1], ["Escape", "Tab"], "ab"],
];
try {
  for (const page of [false, true, "cell"]) {
    const nb = page === "cell", P = await B.tab(), at = nb ? "in a notebook's cell" : page ? "on its own page" : "beside a chat";
    const field = nb ? `(${PANE})?.querySelector(".nb-root .cell textarea")` : FIELD(page);
    const press = async (k) => {
      const [key, mod = ""] = k.split("+").reverse(), p = { key, code: key === "z" ? "KeyZ" : key, windowsVirtualKeyCode: VK[key], modifiers: mod === "Shift" ? 8 : mod === "Ctrl" ? 2 : 0, ...(key === "Enter" ? { text: "\r" } : {}) };
      await P.send("Input.dispatchKeyEvent", { type: p.text ? "keyDown" : "rawKeyDown", ...p, ...(mod === "Ctrl" ? { commands: ["undo"] } : {}) }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", ...p });
    };
    for (const [what, text, [a, b], keys, want, files] of CASES) {
      if (nb && (a === b || files)) continue; // (the rest of a cell's keys: web/test-notebook.mjs)
      const f = `/i${++n}${nb ? ".ipynb" : ".py"}`;
      if (nb) await A.ev(`${W}.create(${J(f)}, { content: { name: "n", mode: "python", cells: [{ id: "c1", code: ${J(text)} }] } }).then(() => 1)`); else await write(f, text);
      await open(P, f, page === true); await P.send("Page.bringToFront");
      if (!nb) { await P.until(`!!(${EDIT(page)}) || !!(${field})`, 15_000); if (!(await P.ev(`!!(${field})`))) await P.ev(`(${EDIT(page)}.click(), 1)`); }
      await P.until(`!!(${field}) && ${field}.value === ${J(text)}`, 20_000);
      // (a notebook just opened may draw its cells once more)
      if (nb) for (let i = 0, on = 0; i < 40 && on < 6; i++) { on = await P.ev(`(() => { const e = ${field}; if (!e) return false; const was = document.activeElement === e; e.focus(); return was; })()`) ? on + 1 : 0; await sleep(100); }
      await P.ev(`(() => { const e = ${field}; e.focus(); e.setSelectionRange(${a}, ${b}); return 1; })()`);
      for (const k of keys) if (/^(Shift\+|Ctrl\+)?(Tab|Enter|Backspace|Escape|z)$/.test(k)) await press(k); else await P.send("Input.insertText", { text: k });
      const shown = await P.ev(`(${field})?.value ?? ${TEXT(page === true)}`);
      let its; for (let i = 0; i < 60 && its !== want; i++) { await sleep(50); its = await A.ev(`${W}.read(${J(f)}).then((r) => (${nb} ? r.content.cells[0].code : new TextDecoder().decode(r.content)))`); }
      ok(shown.trimEnd() === want.trimEnd() && its === want, `${at}: ${what}`, { shown, its, want });
    }
    // (on its own page Escape goes to View)
    if (page === true) {
      const f = `/i${++n}.py`;
      await write(f, "ab"); await open(P, f, true); await P.send("Page.bringToFront");
      const begin = async () => { await P.until(`!!(${EDIT(true)}) || !!(${field})`, 15_000); if (!(await P.ev(`!!(${field})`))) await P.ev(`(${EDIT(true)}.click(), 1)`); await P.until(`document.activeElement === (${field})`, 15_000); };
      await begin(); await press("Escape"); await P.until(`!(${field})`, 15_000); await begin();
      await P.ev(`(${field}.setSelectionRange(1, 1), 1)`); await press("Tab");
      const shown = await P.ev(`(${field})?.value`);
      ok(shown === "a    b", "on its own page: Escape, Edit again, and Tab indents", shown);
    }
    await P.send("Page.close").catch(() => {});
  }
} finally { await end(); }
done();
