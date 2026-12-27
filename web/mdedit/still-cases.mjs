// ci: none (shared by test-agents-file-views.mjs and test-md-editor.mjs)
// The same Markdown read and edited, in a file and a notebook cell.
export const samples = {
  table: "| Name | Price | Label |\n|:--|--:|:--:|\n| a | " + "Q".repeat(130) + " | word |\n| other | $x^2$ | a longer label with several words |",
  rtl: "مرحبا بالعالم هناك $x^2$ مثال כאן\n\nעברית כאן $a=4$ RTL.",
  tasks: "- [ ] first $x$\n\n  - [x] inner $a$\n  - [ ] inner two\n\n- [x] second",
  code: "1. some words\n\n   ```python\n   x = 123\n   print(x)\n   ```\n\n2. ending\n\n- before\n  ```js\n  let foo = 2;\n  ```\n- after",
  footnote: "A footnote[^one] and more.\n\n[^one]: here it is with $x^2$.",
  html: "before <b>bold</b> and <i>italic</i> and <kbd>Enter</kbd>.\n\n<div>Some text</div>",
  spaces: "two   spaces and tab\there\n\nA line  \nand a break.",
};

// Run in the page. Measure words, including those in code and those read right to left, and the boxes and formulas.
export function positions(el, parent) {
  if (typeof el === "string") { parent = sagebrush.notebook.cells()[1].el; el = parent.querySelector(el); }
  const base = parent.getBoundingClientRect(), out = Object.create(null), w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const add = (key, r) => {
    if (!r.width) return;
    (out[key] ??= []).push([r.left - base.left, r.top - base.top]);
  };
  const range = document.createRange();
  for (let t; (t = w.nextNode()); ) {
    if (t.parentElement.closest(".katex, .me-ch, button")) continue;
    for (const m of t.data.matchAll(/[\p{L}\d]+/gu)) {
      range.setStart(t, m.index); range.setEnd(t, m.index + 1);
      add(m[0], range.getBoundingClientRect());
    }
  }
  for (const q of ["li input", ".katex-html"]) for (const e of el.querySelectorAll(q)) add(q, e.getBoundingClientRect());
  return out;
}

export function shifts(before, after) {
  return Object.entries(before).flatMap(([key, points]) => points.flatMap(([x, y], i) => {
    const p = after[key]?.[i];
    return !p || Math.abs(x - p[0]) > .1 || Math.abs(y - p[1]) > .1 ? [[key, [x, y], p]] : [];
  }));
}
