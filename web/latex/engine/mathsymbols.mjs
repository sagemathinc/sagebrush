// A document's own math symbols from a symbol font (LaTeX's font selection: \DeclareSymbolFont and \DeclareMathSymbol,
// as in number theory papers' \Sha from the wncy Cyrillic font). The preamble's declarations are read here, as written;
// what one draws is the math fix-ups' (engine/mathfix.mjs, a lazy chunk: mathSymbol, with the slot's parsing and the
// fonts' tables), so a command whose slot it knows becomes a macro KaTeX draws. Any other is said (an unknown math
// command) and keeps no earlier definition of ours, so a built-in name redeclared (\Gamma) isn't drawn as the built-in
// in silence. Font-loading declarations with nothing to draw (\DeclareFontFamily, \DeclareFontShape) are read and
// dropped.
function args(R, nodes, i, n) { const a = []; let j = i; for (let k = 0; k < n; k++) { let x; [x, j] = R.arg(nodes, j); a.push(R.str(x).trim()); } return [a, j]; }
// (one declared symbol made a macro, or said: as LaTeX, a symbol follows its symbol font by name, so a font declared
//  again redefines the symbols already declared in it; before the math fix-ups are installed, the render asks for them)
function define(R, cs, fix) {
  const d = R.symOf[cs], f = R.symFonts?.[d.font];
  if (!fix) { R.needMath = true; return; }
  const m = f ? fix.mathSymbol?.(d.cls, f, d.slot) : null;
  if (typeof m === "string") { R.macros[cs] = m; (R.symMacros ??= new Set()).add(cs); return; }
  if (R.symMacros?.delete(cs)) delete R.macros[cs];
  R.prePush({ kind: "mathcommand", name: cs.slice(1), ...R.where() });
}
// (the handlers, merged into render.mjs's commands; getFix gives the installed math fix-ups or null)
export const symbolCommands = (getFix) => ({
  DeclareFontFamily: function (nodes, i) { return args(this, nodes, i, 3)[1]; },
  // (its font's file: the AMS's Cyrillic font is known by it when the family has the document's own name)
  DeclareFontShape: function (nodes, i) { const [a, j] = args(this, nodes, i, 6); if (/>\s*(?:[a-z]+\s*\*\s*)?wncyr\d+\s*$/.test(a[4])) (this.cyrillic ??= new Set()).add(a[1]); return j; },
  // \DeclareSymbolFont{name}{encoding}{family}{series}{shape}
  DeclareSymbolFont: function (nodes, i) {
    const [a, j] = args(this, nodes, i, 5);
    if (/^[^\s{}\\]+$/.test(a[0])) {
      (this.symFonts ??= Object.create(null))[a[0]] = { enc: a[1], family: this.cyrillic?.has(a[2]) ? "wncy" : a[2], series: a[3], shape: a[4] };
      for (const cs in this.symOf ?? {}) if (this.symOf[cs].font === a[0]) define(this, cs, getFix());
    }
    return j;
  },
  // \DeclareMathSymbol{\cs}{\class}{font}{slot}
  DeclareMathSymbol: function (nodes, i) {
    const [[cs, cls, font, slot], j] = args(this, nodes, i, 4);
    if (/^\\(?:[A-Za-z]+|[^A-Za-z\s])$/.test(cs)) { (this.symOf ??= Object.create(null))[cs] = { cls, font, slot }; define(this, cs, getFix()); }
    return j;
  },
});
