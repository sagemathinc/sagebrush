// A document's own math symbols from a symbol font (LaTeX's font selection: \DeclareSymbolFont and \DeclareMathSymbol,
// as in number theory papers' \Sha from the wncy Cyrillic font). The preamble's declarations are read here; what a slot
// of a font draws is the math fix-ups' (engine/mathfix.mjs, a lazy chunk: symbolSlot), so a command whose slot it
// knows becomes a macro KaTeX draws, and any other stays unknown (drawn in red and said, as before).
// Font-loading declarations with nothing to draw (\DeclareFontFamily, \DeclareFontShape) are read and dropped.
const CLASS = { mathord: "mathord", mathalpha: "mathord", mathop: "mathop", mathbin: "mathbin", mathrel: "mathrel", mathopen: "mathopen", mathclose: "mathclose", mathpunct: "mathpunct" };
// (a slot as LaTeX writes it: "58 hexadecimal, '130 octal, `X a character code, or decimal; null past 255 or unread)
export function slotOf(s) {
  const t = s.trim(), m = /^(?:"([0-9A-Fa-f]{1,2})|'([0-7]{1,3})|`\\?(.)|([0-9]{1,3}))$/.exec(t);
  if (!m) return null;
  const v = m[1] ? parseInt(m[1], 16) : m[2] ? parseInt(m[2], 8) : m[3] ? m[3].codePointAt(0) : parseInt(m[4], 10);
  return v <= 255 ? v : null;
}
// (the handlers, merged into render.mjs's commands; getFix gives the installed math fix-ups or null)
export const symbolCommands = (getFix) => ({
  DeclareFontFamily: function (nodes, i) { let j = i; for (let k = 0; k < 3; k++) [, j] = this.arg(nodes, j); return j; },
  DeclareFontShape: function (nodes, i) { let j = i; for (let k = 0; k < 6; k++) [, j] = this.arg(nodes, j); return j; },
  // \DeclareSymbolFont{name}{encoding}{family}{series}{shape}: the name's encoding and family
  DeclareSymbolFont: function (nodes, i) {
    const a = []; let j = i;
    for (let k = 0; k < 5; k++) { let x; [x, j] = this.arg(nodes, j); a.push(this.str(x).trim()); }
    if (/^[A-Za-z]+$/.test(a[0])) (this.symFonts ??= Object.create(null))[a[0]] = { enc: a[1], family: a[2] };
    return j;
  },
  // \DeclareMathSymbol{\cs}{\class}{font}{slot}: \cs a macro when the fix-ups know the font's slot
  DeclareMathSymbol: function (nodes, i) {
    const a = []; let j = i;
    for (let k = 0; k < 4; k++) { let x; [x, j] = this.arg(nodes, j); a.push(this.str(x).trim()); }
    const [cs, cls, font, slot] = a, fix = getFix(), f = this.symFonts?.[font], c = CLASS[cls.replace(/^\\/, "")], n = slotOf(slot);
    const body = fix?.symbolSlot && f && n !== null ? fix.symbolSlot(f.enc, f.family, n) : null;
    if (/^\\[A-Za-z]+$/.test(cs) && c && typeof body === "string") this.macros[cs] = "\\" + c + "{" + body + "}";
    return j;
  },
});
