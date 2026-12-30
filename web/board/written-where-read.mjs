// For the suites with a touch screen: whether what is written stands where it is read, in the block editor (blocks.ts).
// Every block is tapped in turn. The words of all blocks stay as high as they were read, and as far to the left where no
// Markdown sign stands before them on their line; the field's own letters, asked of the browser (which letter is at this
// point?), are where the highlighted ones are seen; and the field's letters are 16 pixels or more, for an iPhone.
export const TEXT = "# Big title\n\nPlain and **bold ones**\n\n### Third one\n\n- first item\n- second item\n\n> a quote here\n\nthen playing\n\n```\nlet code = 1\nnext line\n```\n\nThe last words\n";
/** Each word of a text as it's shown: how high its letters' line is, how far left, by its place among the same words. */
const WORDS = `(root) => { const at = {}, w = document.createTreeWalker(root, 4); for (let t; (t = w.nextNode()); ) { if (t.parentElement.closest("textarea, button")) continue; for (const m of t.data.matchAll(/[A-Za-z]+/g)) { const g = document.createRange(); g.setStart(t, m.index); g.setEnd(t, m.index + 1); const r = g.getBoundingClientRect(); if (!r.width) continue; let n = 0; while (m[0] + n in at) n++; at[m[0] + n] = [r.top + r.height / 2, r.left]; } } return at; }`;
export const words = (ev, root) => ev(`(${WORDS})(${root})`);
/** What isn't as it should be ([] when all is), with `n` words looked at. `root`: the text's element, an expression. */
export async function writtenWhereRead({ ev, tap, sleep, root, read, by = 0.5 }) {
  const off = [], seen = new Set();
  let looked = 0;
  for (const word of ["Big", "Plain", "Third", "first", "quote", "code", "last"]) {
    const p = await ev(`(() => { const a = (${WORDS})(${root})["${word}0"]; return a && { x: a[1] + 2, y: a[0] }; })()`);
    if (!p) { off.push([word, "not there"]); continue; }
    await tap(p.x, p.y); await sleep(350);
    const f = await ev(`(() => { const box = (${root}).querySelector(".mb-edit"), ta = box?.querySelector("textarea"), pre = box?.querySelector("pre"); if (!ta) return null;
      const letters = [], w = document.createTreeWalker(pre, 4); let k = 0;
      for (let t; (t = w.nextNode()); k += t.data.length) for (let i = 0; i < t.data.length; i++) { if (!/\\S/.test(t.data[i])) continue; const g = document.createRange(); g.setStart(t, i); g.setEnd(t, i + 1); const r = g.getBoundingClientRect(), h = document.caretPositionFromPoint(r.left + r.width * .25, r.top + r.height / 2); if (h?.offsetNode !== ta || h.offset !== k + i) letters.push([t.data[i], k + i, h?.offsetNode === ta ? h.offset : "elsewhere"]); }
      const b = box.getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(pre); const r = g.getBoundingClientRect();
      return { value: ta.value, size: parseFloat(getComputedStyle(ta).fontSize), letters: letters.slice(0, 3), cut: r.bottom > b.bottom + 3, focus: document.activeElement === ta }; })()`);
    if (!f || !f.value.includes(word)) { off.push([word, "isn't what is written", f?.value]); continue; }
    if (!f.focus) off.push([word, "no caret"]);
    if (f.size < 16) off.push([word, "small letters", f.size]);
    if (f.cut) off.push([word, "cut off"]);
    if (f.letters.length) off.push([word, "the caret isn't at its letters", f.letters]);
    const now = await words(ev, root), line = f.value.split("\n");
    for (const [k, a] of Object.entries(read)) {
      const b = now[k], name = k.replace(/\d+$/, "");
      looked++;
      // (the words after a sign, "# " or "**", make room for it)
      const signed = line.some((l) => new RegExp(`(^\\s*(#|-|>)|\\*\\*).*\\b${name}\\b`).test(l));
      if (!b || Math.abs(a[0] - b[0]) > by || (!signed && Math.abs(a[1] - b[1]) > by)) if (!seen.has(word + k)) { seen.add(word + k); off.push([`writing ${word}`, k, a, b]); }
    }
  }
  // (the code being written, a tap on the lowest part of the line above it and on the highest of the one below: those lines')
  for (const [word, side] of [["playing", "bottom"], ["last", "top"]]) {
    const c = await ev(`(() => { const a = (${WORDS})(${root}).code0; return { x: a[1] + 2, y: a[0] }; })()`);
    await tap(c.x, c.y); await sleep(350);
    const p = await ev(`(() => { const w = document.createTreeWalker(${root}, 4); for (let t; (t = w.nextNode()); ) { const i = t.data.indexOf("${word}"); if (i < 0 || t.parentElement.closest("textarea")) continue; const g = document.createRange(); g.setStart(t, i); g.setEnd(t, i + 1); const r = g.getBoundingClientRect(); return { x: r.left + 2, y: ${side === "top" ? "r.top + 1.5" : "r.bottom - 1.5"} }; } })()`);
    const was = await ev(`(${root}).querySelector(".mb-edit textarea")?.value`);
    await tap(p.x, p.y); await sleep(350);
    const now = await ev(`(${root}).querySelector(".mb-edit textarea")?.value`);
    if (!was?.includes("code") || !now?.includes(word)) off.push([`a tap on the ${side} of "${word}", beside the code being written`, now]);
  }
  return { off, looked };
}
