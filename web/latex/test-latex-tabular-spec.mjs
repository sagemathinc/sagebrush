// ci: web-browser/board-unit.2 order=133 runner=bun
// A tabular's preamble and \multicolumn as LaTeX2e documents them (audit B1405, Dec 2026): @{text} between two columns
// in place of their padding; | rules counted (|| a double rule); *{n}{...} repeated whole; a p width with its sign;
// \multicolumn's count as a TeX number, its spec's rules and width, the text after it in the cell, a blank line before
// it; and a length assignment ended by \relax, what follows it text.
//   bun web/latex/test-latex-tabular-spec.mjs
import katex from "katex";
import { readFileSync } from "node:fs";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installTables, installLengths } from "./engine/render.mjs";
installTables(await import("./engine/tables.mjs"));
installLengths(await import("./engine/lengths.mjs"));

setKatex(katex.renderToString, katex.__renderToHTMLTree);
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail).slice(0, 600)); };
const doc = (body) => new Engine({}).update("\\documentclass{article}\n\\begin{document}\n" + body + "\n\\end{document}\n", {}).chunks.join("");
const table = (h) => (/<table[\s\S]*?<\/table>/.exec(h) ?? [h.slice(0, 400)])[0];

// ---- P1: a glue assignment ended by \relax: what follows is text (in a p cell and in a paragraph)
{
  const p = doc("\\parskip=2pt\\relax plus 1pt matters"), c = table(doc("\\begin{tabular}{p{110pt}}\\parskip=2pt\\relax plus 1pt matters\\end{tabular}"));
  check(/<div class="p">plus 1pt matters<\/div>/.test(p) && />plus 1pt matters<\/td>/.test(c), "\\parskip=2pt\\relax plus 1pt matters: 'plus 1pt matters' printed", [p.slice(0, 200), c]);
  check(/<div class="p">B<\/div>/.test(doc("\\textwidth=10pt\\relax B")), "\\textwidth=10pt\\relax B: B", null);
}
// ---- P1: @{.} between two columns, in place of their padding
{
  const t = table(doc("\\begin{tabular}{r@{.}l}12&34\\\\9&05\\end{tabular}"));
  check(/<td class="al-r" style="padding-right:0;">12<\/td><td class="tsep" style="padding:0;">\.<\/td><td class="al-l" style="padding-left:0;">34<\/td>/.test(t) && />9<\/td><td class="tsep" style="padding:0;">\.<\/td>/.test(t), "r@{.}l: the point a cell of its own between 12 and 34, no padding beside it (lined up down the table)", t);
  const e = table(doc("\\begin{tabular}{@{}c@{}c@{}}a&b\\end{tabular}"));
  check(/style="padding-left:0;padding-right:0;">a<\/td><td class="tsep" style="padding:0;"><\/td><td class="al-c" style="padding-left:0;padding-right:0;">b/.test(e), "@{}c@{}c@{}: no padding at all", e);
}
// ---- P1: \multicolumn: the text after it kept; a computed count
{
  const t = table(doc("\\begin{tabular}{c}\\multicolumn{1}{c}{A}B\\end{tabular}"));
  check(/<td class="al-c">AB<\/td>/.test(t), "\\multicolumn{1}{c}{A}B: A and B both in the cell", t);
  const bf = table(doc("\\begin{tabular}{l}\\multicolumn{1}{l}{\\bfseries A}B\\end{tabular}"));
  check(/<span class="b">A<\/span>B<\/td>/.test(bf), "\\multicolumn's text a group: its \\bfseries not the text after it", bf);
  for (const n of ["\\numexpr1+1\\relax", "'2", "\"2", "\\numexpr (3*2)/3\\relax"]) {
    const c = table(doc("\\begin{tabular}{ccr}\\multicolumn{" + n + "}{c}{A}&B\\\\X&Y&Z\\end{tabular}"));
    check(/<td colspan="2" class="al-c">A<\/td><td class="al-r">B<\/td>/.test(c), "\\multicolumn{" + n + "}: two columns, B in the third", c);
  }
}
// ---- P1: a \multicolumn's own @ material kept (Codex, #13122 round 4): r@{$\%$} spanning two columns is 100%
{
  const t = table(doc("\\begin{tabular}{lr@{.}l@{$\\%$}}Yes&62&5\\\\No&37&5\\\\Total&\\multicolumn{2}{r@{$\\%$}}{100}\\end{tabular}"));
  const tot = (/Total[\s\S]*$/.exec(t) ?? [""])[0];
  check(/<td colspan="3" class="al-r" style="padding-right:0;">100<span class="katex/.test(tot) && /%/.test(tot.replace(/<[^>]*>/g, "")), "\\multicolumn{2}{r@{$\\%$}}{100}: Total 100%", tot);
  const lead = table(doc("\\begin{tabular}{c}\\multicolumn{1}{@{[}c@{]}}{x}\\end{tabular}"));
  check(/<td class="al-c" style="padding-left:0;padding-right:0;">\[x\]<\/td>/.test(lead), "\\multicolumn{1}{@{[}c@{]}}{x}: [x], no padding", lead);
  const nest = table(doc("\\begin{tabular}{c}\\multicolumn{1}{c@{\\textbf{!}}}{x}\\end{tabular}"));
  check(/x<span class="b">!<\/span><\/td>/.test(nest), "\\multicolumn{1}{c@{\\textbf{!}}}: nested braces in its @ material", nest);
}
// ---- the row's leading @ material: blank under a \multicolumn in the first column (its own template replaces the
//      column's), the material itself in the rows without one
{
  const t = table(doc("\\begin{tabular}{@{[}c|c}\\multicolumn{1}{c|}{x}&B\\\\A&B\\end{tabular}"));
  check(/<tr><td class="tsep" style="padding:0;"><\/td><td class="al-c"[^>]*>x<\/td>/.test(t) && /<tr><td class="tsep" style="padding:0;">\[<\/td><td class="al-c"[^>]*>A<\/td>/.test(t), "{@{[}c|c}: a blank @ cell under \\multicolumn{1}{c|}{x}, [ before A", t);
}
// ---- P2/P3: a blank line before \multicolumn; *{n}{p{..}}; ||; a span's own rules; p{+60pt}
{
  check(/<td colspan="2" class="al-c">A<\/td>/.test(table(doc("\\begin{tabular}{cc}\n\n\\multicolumn{2}{c}{A}\\end{tabular}"))), "a blank line before \\multicolumn: still the span", null);
  const s = table(doc("\\begin{tabular}{*{2}{p{1cm}}}A&B\\end{tabular}"));
  check((s.match(/style="width:28\.45pt;"/g) ?? []).length === 2, "*{2}{p{1cm}}: both cells 1cm wide", s);
  const d = table(doc("\\begin{tabular}{||c||}A\\end{tabular}"));
  check(/border-left:3px double currentColor;border-right:3px double currentColor;/.test(d), "||c||: double rules each side", d);
  const m = table(doc("\\begin{tabular}{cc}\\multicolumn{2}{|c|}{A}\\\\B&C\\end{tabular}"));
  check(/<td colspan="2" class="al-c" style="border-left:1px solid currentColor;border-right:1px solid currentColor;">A/.test(m), "\\multicolumn{2}{|c|}: its own rules", m);
  const w = table(doc("\\begin{tabular}{p{+60pt}r}ONE TWO THREE FOUR&RIGHT\\end{tabular}"));
  check(/style="width:60\.00pt;">ONE/.test(w), "p{+60pt}: 60pt", w);
}

// ---- #13122 round 1 (Codex): \relax by another name; an inner \dimexpr's \relax; a star inside a group; many
// repetitions; TeX's rounding; counts in hex, octal, nested; @ material lined up, styled, kept, beside a rule;
// a span's own rules; spaces in the preamble
{
  const P = (b) => (/<div class="p">(.*?)<\/div>/.exec(doc(b)) ?? [])[1];
  check(P("\\let\\nothing\\relax A\\nothing B") === "AB" && P("\\let\\textbf\\relax A\\textbf{B}C") === "ABC", "\\relax by another name: nothing shown, nothing bold", [P("\\let\\nothing\\relax A\\nothing B"), P("\\let\\textbf\\relax A\\textbf{B}C")]);
  check(P("\\parindent=\\dimexpr 10pt+\\dimexpr 1pt\\relax+2pt\\relax B") === "B" && P("\\parskip=\\dimexpr 2pt\\relax plus 1pt B") === "B", "an expression's own \\relax: the assignment goes on after it", [P("\\parindent=\\dimexpr 10pt+\\dimexpr 1pt\\relax+2pt\\relax B"), P("\\parskip=\\dimexpr 2pt\\relax plus 1pt B")]);
  const rules = (h) => (h.match(/border-right:1px solid currentColor/g) ?? []).length;
  check(rules(table(doc("\\begin{tabular}{@{\\hspace*{1em}}*{2}{r|}}A&B\\end{tabular}"))) === 2, "a * inside @{...}: the *{2}{r|} after it still repeated", table(doc("\\begin{tabular}{@{\\hspace*{1em}}*{2}{r|}}A&B\\end{tabular}")));
  check(rules(table(doc("\\begin{tabular}{" + "*{1}{c}".repeat(8) + "*{2}{r|}}1&2&3&4&5&6&7&8&9&X\\end{tabular}"))) === 2, "nine *{..}{..}: every one repeated", null);
  check(rules(table(doc("\\begin{tabular}{*{8}{*{2}{r|}}}" + Array.from({ length: 16 }, (_, k) => k).join("&") + "\\end{tabular}"))) === 16, "*{8}{*{2}{r|}}: 16 rules", null);
  for (const n of ["\\numexpr4+(-3)/2\\relax", "\\numexpr\"1+1\\relax", "\\numexpr'1+1\\relax", "\\numexpr1+\\numexpr1\\relax\\relax"]) {
    const c = table(doc("\\begin{tabular}{llrl}\\multicolumn{" + n + "}{c}{A}&B\\\\W&X&Y&Z\\end{tabular}"));
    check(/<td colspan="2" class="al-c">A<\/td><td class="al-r">B<\/td>/.test(c), "\\multicolumn{" + n + "}: two columns, B over Y", c.slice(0, 200));
  }
  const at = table(doc("\\begin{tabular}{l@{:}l}A&B\\\\LONG&Z\\end{tabular}"));
  check((at.match(/<td class="tsep" style="padding:0;">:<\/td>/g) ?? []).length === 2, "l@{:}l: the colon a cell of its own in each row (lined up)", at);
  check(/<td class="tsep" style="padding:0;">&nbsp;<\/td>/.test(table(doc("\\begin{tabular}{l@{ }l}A&B\\end{tabular}"))), "@{ }: a space", null);
  check(/<td class="tsep" style="padding:0;"><span class="b">to<\/span><\/td>/.test(table(doc("\\begin{tabular}{l@{\\textbf{to}}l}A&B\\end{tabular}"))) && /<td class="tsep" style="padding:0;">to<\/td>/.test(table(doc("\\begin{tabular}{l@{{to}}l}A&B\\end{tabular}"))) && /<td class="tsep" style="padding:0;"><span class="katex"/.test(table(doc("\\begin{tabular}{r@{$+$}l}A&B\\end{tabular}"))), "@{\\textbf{to}}, @{{to}}, @{$+$}: shown", null);
  check(/>X<\/td><td class="tsep" style="padding:0;">Y<\/td>/.test(table(doc("\\begin{tabular}{l@{X}|@{Y}l}A&B\\end{tabular}"))) && /tsep" style="padding:0;border-right:1px solid currentColor;">X/.test(table(doc("\\begin{tabular}{l@{X}|@{Y}l}A&B\\end{tabular}"))), "l@{X}|@{Y}l: X, a rule, Y", null);
  const sr = table(doc("\\begin{tabular}{|c|c|}\\multicolumn{2}{c}{A}\\\\B&C\\end{tabular}")), sr2 = table(doc("\\begin{tabular}{cc}\\multicolumn{2}{@{}|c|@{}}{A}\\\\B&C\\end{tabular}"));
  check(/colspan="2" class="al-c" style="border-left:none;">A/.test(sr) && /colspan="2" class="al-c" style="border-left:1px solid currentColor;border-right:1px solid currentColor;padding-left:0;padding-right:0;">A/.test(sr2), "a span's own rules: none for {c}, both for {@{}|c|@{}} (and no padding: its @{})", [sr.slice(0, 160), sr2.slice(0, 160)]);
  check(/tsep" style="padding:0;">\.<\/td>/.test(table(doc("\\begin{tabular}{r@ {.}l}12&34\\end{tabular}"))) && rules(table(doc("\\begin{tabular}{*{2} {r|}}A&B\\end{tabular}"))) === 2 && /style="width:60\.00pt;">A<\/td><td class="al-r">B/.test(table(doc("\\begin{tabular}{p {+60pt}r}A&B\\end{tabular}"))), "spaces between the preamble's entries: read as LaTeX reads them", null);
}

// ---- #13122 final round: a \multicolumn replaces its column's @ material (no % after a count); and the backlog
// items it listed: spaces around @ text, a short row's separator, spaces in a repeated spec, +2, glue in expressions
{
  const pc = table(doc("\\begin{tabular}{lr@{$\\%$}}Yes&60\\\\Responses&\\multicolumn{1}{r}{250}\\end{tabular}"));
  check(/<td class="al-r">250<\/td><td class="tsep" style="padding:0;"><\/td><\/tr>/.test(pc) && (pc.match(/katex/g) ?? []).length >= 1, "a \\multicolumn over an r@{\\%} column: 250, not 250%", pc.slice(pc.lastIndexOf("<tr>")));
  const kg = table(doc("\\begin{tabular}{lr@{ kg}}Rice&5\\\\Salt&\\multicolumn{1}{r}{200 g}\\end{tabular}"));
  check(/>&nbsp;kg<\/td>/.test(kg) && /<td class="al-r">200 g<\/td><td class="tsep" style="padding:0;"><\/td>/.test(kg), "@{ kg}: ' kg' after 5, nothing after the span's 200 g", kg);
  check(/>&nbsp;to&nbsp;<\/td>/.test(table(doc("\\begin{tabular}{r@{ to }l}9&5\\end{tabular}"))), "@{ to }: 9 to 5, its spaces kept", null);
  check(/<td class="al-r" style="padding-right:0;">12<\/td><td class="tsep" style="padding:0;">\.<\/td><\/tr>/.test(table(doc("\\begin{tabular}{r@{.}l}12\\\\9&05\\end{tabular}"))), "a short row: its separator still after it (12.)", null);
  check((table(doc("\\begin{tabular}{*{2}{r@ {.}l}}12&34&56&78\\end{tabular}")).match(/tsep" style="padding:0;">\.</g) ?? []).length === 2, "*{2}{r@ {.}l}: both points", null);
  check(/<td colspan="2" class="al-c">A<\/td><td class="al-r">B<\/td>/.test(table(doc("\\begin{tabular}{llrl}\\multicolumn{+2}{c}{A}&B\\\\W&X&Y&Z\\end{tabular}"))), "\\multicolumn{+2}: two columns", null);
  const P = (b) => (/<div class="p">(.*?)<\/div>/.exec(doc(b)) ?? [])[1];
  check(P("\\parskip=\\glueexpr 6pt plus 2pt minus 1pt\\relax Hello") === "Hello" && P("\\parskip=.5\\glueexpr 4pt\\relax plus 1pt minus 1pt Hello") === "Hello", "glue in a \\glueexpr, and a scaled one's plus and minus: read, not printed", [P("\\parskip=\\glueexpr 6pt plus 2pt minus 1pt\\relax Hello"), P("\\parskip=.5\\glueexpr 4pt\\relax plus 1pt minus 1pt Hello")]);
}


// ---- #15088: array's insertion and declarations. The original fixture was compiled with pdfLaTeX:
// A : B / C : D; BOLD PLAIN / NEXT OTHER (first column bold); AFTER! / LAST!;
// BAXDC (repeated > and < declarations run in reverse order); X! Y / Z W; x squared.
// Width witness, 10pt article: ll=38.5834pt, l!{:}l=41.36119pt, l@{:}l=29.36119pt.
// The ! material adds its width while retaining the normal intercolumn padding.
{
  const source = readFileSync(new URL("./test-fixtures/array-material.tex", import.meta.url), "utf8");
  const r = new Engine({}).update(source, {}), h = r.chunks.join("");
  const ts = h.match(/<table[\s\S]*?<\/table>/g) || [];
  check(ts.length === 6 && r.problems.length === 0, "the six pdfLaTeX witnesses render without diagnostics", [ts.length, r.problems]);
  check((ts[0]?.match(/<td class="tsep" style="padding:0;">:<\/td>/g) || []).length === 2 && !/padding-(?:left|right):0/.test(ts[0]), "!{:}: colon in every row, normal column padding retained", ts[0]);
  check(/<span class="b">BOLD<\/span><\/td><td class="al-l">PLAIN/.test(ts[1]) && /<span class="b">NEXT<\/span><\/td><td class="al-l">OTHER/.test(ts[1]), ">{\\bfseries}: bold on every row, scoped to its column", ts[1]);
  check(/>AFTER!<\/td>/.test(ts[2]) && />LAST!<\/td>/.test(ts[2]), "<{!}: text after every cell", ts[2]);
  check(/>BAXDC<\/td>/.test(ts[3]), "repeated > and < declarations follow pdfLaTeX's reverse order", ts[3]);
  check(/<span class="b">X!<\/span>/.test(ts[4]) && />Z<\/td>/.test(ts[4]) && !/>Z!/.test(ts[4]), "multicolumn replaces the outer column declarations", ts[4]);
  check(/class="katex"/.test(ts[5]) && /<msup>/.test(ts[5]), ">{$}l<{$}: paired math shifts wrap the cell", ts[5]);
  const star = table(doc("\\begin{tabular}{*{2}{>{[}l<{]}}}A&B\\end{tabular}"));
  check(/>\[A\]<\/td><td class="al-l">\[B\]<\/td>/.test(star), "repeated columns retain their node-backed declarations", star);
  const p = table(doc("\\begin{tabular}{>{\\bfseries}p{60pt}<{!}l}A&B\\end{tabular}"));
  check(/style="width:60\.00pt;"><span class="b">A!<\/span><\/td><td class="al-l">B/.test(p), "p column declarations keep width and cell scope", p);
  const mc = table(doc("\\begin{tabular}{ll}\\multicolumn{2}{!{[}>{\\bfseries}l<{!}!{]}}{A}\\end{tabular}"));
  check(/>\[<span style="padding-left:\.5em;padding-right:\.5em;"><span class="b">A!<\/span><\/span>\]<\/td>/.test(mc) && /padding-left:0;padding-right:0;/.test(mc), "multicolumn's own !, > and < retain padding and scope", mc);
  const safe = table(doc("\\begin{tabular}{>{<tag>}l<{\\textbf{!}}!{<sep>}}A\\end{tabular}"));
  check(/&lt;tag&gt;A<span class="b">!<\/span>/.test(safe) && /&lt;sep&gt;/.test(safe) && !/<tag>|<sep>/.test(safe), "inserted text uses the ordinary escaped renderer", safe);
  const spaces = table(doc("\\begin{tabular}{l!{ to }l!{ }}A&B\\end{tabular}"));
  check(/white-space:pre"> to <\/span>/.test(spaces) && /white-space:pre"> <\/span>/.test(spaces), "! material keeps its boundary spaces", spaces);
  const at = table(doc("\\begin{tabular}{l@{\\textbf{>}}l}A&B\\end{tabular}"));
  check(/<span class="b">&gt;<\/span>/.test(at), "@ material retains its nested command and escaped text", at);
}


// Common declarations must not become text when their templates start executing. The second original
// pdfLaTeX fixture also checks the order of alignment declarations and the pandoc column-width spelling.
{
  const source = readFileSync(new URL("./test-fixtures/array-material-declarations.tex", import.meta.url), "utf8");
  const r = new Engine({}).update(source, {}), ts = r.chunks.join("").match(/<table[\s\S]*?<\/table>/g) || [];
  check(ts.length === 7 && !r.problems.some((p) => p.kind === "command"), "common column declarations produce no unsupported command text", [ts.length, r.problems]);
  check(/class="al-c"[^>]*>CENTER<\/td><td class="al-l">PLAIN/.test(ts[0]) && /class="al-c"[^>]*>NEXT/.test(ts[0]), "centering/arraybackslash p columns: centered on both rows, no stray text", ts[0]);
  check(/class="al-c"[^>]*>MID/.test(ts[1]) && /class="al-l">RIGHT/.test(ts[1]) && /class="al-l"[^>]*>LEFT/.test(ts[1]), "paragraph columns take declarations; a fixed l column keeps left alignment", ts[1]);
  check(/class="al-r"[^>]*>LASTRIGHT/.test(ts[2]), "the last alignment declaration wins", ts[2]);
  check(/colspan="2" class="al-r"[^>]*>SPAN/.test(ts[3]), "multicolumn uses its own alignment declaration", ts[3]);
  check((ts[4]?.match(/background:#f00;/g) || []).length === 2 && (ts[4]?.match(/background:rgb\(230,230,230\);/g) || []).length === 2 && !/columncolor|gray\]|0\.9/.test(ts[4]), "columncolor consumes its model and arguments, setting each cell's background", ts[4]);
  check(!/vrule|width 1pt/.test(ts[5]) && />A<\/td>/.test(ts[5]) && />B<\/td>/.test(ts[5]) && />C<\/td>/.test(ts[5]), "inserted vertical rules remain omitted without printing TeX syntax", ts[5]);
  check(/class="al-l"[^>]*>PANDOC<\/td>/.test(ts[6]) && !/arraybackslash|real|columnwidth/.test(ts[6]), "pandoc's raggedright/arraybackslash calc-width p column has no stray text", ts[6]);
  const overhang = table(doc("\\begin{tabular}{>{\\columncolor[gray]{0.5}[2pt][3pt]}l}A\\end{tabular}"));
  check(/background:rgb\(128,128,128\);/.test(overhang) && !/2pt|3pt|gray\]/.test(overhang), "columncolor optional overhangs consumed rather than printed", overhang);
}


// Empty math templates are two inline shifts, never an unclosed display; declarations not implemented here
// should not turn into visible command names on each row.
{
  const source = "\\documentclass{article}\\usepackage{array}\\begin{document}\\begin{tabular}{>{$}c<{$}>{$}c<{$}}&x\\\\y&\\end{tabular}\\end{document}";
  const r = new Engine({}).update(source, {}), h = r.chunks.join("");
  check(!r.problems.length && (h.match(/<td class="al-c"><\/td>/g) || []).length === 2 && !/not closed|katex-error/.test(h), "empty math-template cells stay blank without an unclosed display", [h, r.problems]);
  for (const [name, al] of [["RaggedRight", "l"], ["RaggedLeft", "r"], ["Centering", "c"]]) {
    const t = table(doc("\\begin{tabular}{>{\\" + name + "\\arraybackslash}p{3cm}}A\\\\B\\end{tabular}"));
    check((t.match(new RegExp('class="al-' + al + '"', 'g')) || []).length === 2 && !t.includes(name), name + " uses the cell's alignment on each row", t);
  }
  const v = table(doc("\\begin{tabular}{l!{\\vline}l}A&B\\\\C&D\\end{tabular}"));
  check(!/vline|unk/.test(v), "vline insertion remains omitted without printing a command name", v);
  const c = new Engine({}).update("\\begin{document}\\begin{tabular}{>{\\collectcell\\textbf}l<{\\endcollectcell}}A\\\\B\\end{tabular}\\end{document}", {});
  check(c.problems.filter((p) => p.kind === "not-rendered" && p.name.startsWith("collectcell")).length === 1 && !/collectcell|unk/.test(c.chunks.join("")) && />A<\/td>/.test(c.chunks.join("")) && />B<\/td>/.test(c.chunks.join("")), "unsupported cell collection is diagnosed once per table and keeps plain cell text", c.problems);
}


// pdfLaTeX regression witnesses: whitespace is stripped at cell boundaries, fixed l/c/r alignment stays fixed,
// multicolumn's template surrounds only its argument, and inserted material keeps explicit spacing.
{
  const source = readFileSync(new URL("./test-fixtures/array-material-regressions.tex", import.meta.url), "utf8");
  const run = (body) => new Engine({}).update("\\documentclass{article}\\usepackage{array}\\begin{document}" + body + "\\end{document}", {});
  const witness = new Engine({}).update(source, {});
  const ts = witness.chunks.join("").match(/<table[\s\S]*?<\/table>/g) || [];
  check(ts.length === 17 && !witness.problems.some((p) => p.kind === "command" || p.kind === "math"), "ordinary regression witnesses contain no command or math errors", [ts.length, witness.problems]);
  check(/class="al-l">X<\/td>/.test(ts[1]) && /class="al-l">WIDE<\/td>/.test(ts[1]), "raggedleft does not change a fixed l column's alignment", ts[1]);
  check(/class="al-l"[^>]*>X<\/td>/.test(ts[2]), "a cell's own raggedright overrides its paragraph column's centering", ts[2]);
  check(/>X<\/td>/.test(ts[3]) && !/bgroup|egroup|unk/.test(ts[3]), "bgroup/egroup in a template provide grouping without printed command names", ts[3]);
  check(!/vrule|width 1pt|unk/.test(ts[4]), "grouped rules remain omitted without printing their dimension syntax", ts[4]);
  check(/>\(X\)<\/td><td class="al-l">Y<\/td>/.test(ts[5]), "template parentheses do not preserve source cell boundary spaces", ts[5]);
  check(/>Hello!<\/td><td class="al-l">Everyone<\/td>/.test(ts[6]), "space before alignment does not precede a suffix declaration", ts[6]);
  check(/<span class="b">A!<\/span>B<\/td>/.test(ts[7]), "multicolumn's font and suffix do not capture following text", ts[7]);
  check(/padding-left:0;padding-right:0;/.test(ts[8]) && /\[<span style="padding-left:\.5em;padding-right:\.5em;">A<\/span>\]/.test(ts[8]), "multicolumn ! padding lies inside the inserted brackets", ts[8]);
  check(/>:</.test(ts[9]) && !/vrule|width 1pt/.test(ts[9]), "omitting a rule preserves its neighbouring colon", ts[9]);
  check(ts[10] === ts[11] && /§/.test(ts[10]), "control-word terminator spaces do not add insertion padding", [ts[10], ts[11]]);
  check(/ /.test(ts[12]) && /  /.test(ts[13]) && ts[12] !== ts[13], "quad and qquad preserve one and two em spaces", [ts[12], ts[13]]);
  check(witness.problems.filter((p) => p.kind === "not-rendered" && p.name.includes("counter-dependent")).length === 1 && />A<\/td>/.test(ts[14]) && />B<\/td>/.test(ts[14]) && !/>[12]/.test(ts[14]), "counter-dependent declarations are dropped and diagnosed once while the table cells stay visible", [witness.problems, ts[14]]);
  check(/<span class="b">A!<\/span>B<\/td>/.test(ts[15]), "a multicolumn argument's font reaches its suffix but not following ordinary text", ts[15]);
  check(/class="al-l"[^>]*>X<\/td>/.test(ts[16]), "multicolumn's own paragraph content overrides its template alignment", ts[16]);
  const explicit = run("\\newcounter{r}\\begin{tabular}{l}\\stepcounter{r}\\arabic{r}. A\\\\\\stepcounter{r}\\arabic{r}. B\\end{tabular}");
  check(/1\. A/.test(explicit.chunks.join("")) && /2\. B/.test(explicit.chunks.join("")) && !explicit.problems.length, "explicit row counter commands keep their existing behavior", explicit.problems);
}


{
  const e = new Engine({});
  const stateful = "\\newcounter{r}\\begin{document}\\begin{tabular}{>{\\stepcounter{r}\\arabic{r}}l}A\\\\B\\end{tabular}\\end{document}";
  e.update(stateful, {});
  const markers = () => e.prev.units.flatMap((u) => u.ev || []).filter((x) => x.k === "colcounter");
  check(markers().length === 1, "one expansion marker for a counter-dependent template group", markers());
  // (a counter only read there marks it too: the machine's one regGet does this and the date registers)
  e.update(stateful.replace("\\stepcounter{r}\\arabic{r}", "\\arabic{r}"), {});
  check(markers().length === 1, "one expansion marker for a template group that only reads a counter", markers());
  const plain = "\\newcounter{r}\\begin{document}{\\stepcounter{r}\\arabic{r}}\\begin{tabular}{>{\\bfseries}l}A\\\\B\\end{tabular}\\end{document}";
  const r = e.update(plain, {});
  check(!markers().length && !r.problems.length && !/not rendered/.test(r.chunks.join("")), "ordinary counter calls emit no table markers; an edited template clears the decline", [markers(), r.problems]);
}

// Final-review witnesses were checked against pdfLaTeX and the unmodified merge base. Unsupported
// templates keep the base's plain cells, paired declarations disappear together, and check reports the omission.
{
  const source = readFileSync(new URL("./test-fixtures/array-material-final-regressions.tex", import.meta.url), "utf8");
  const r = new Engine({}).update(source, {}), html = r.chunks.join("");
  const ts = html.match(/<table[\s\S]*?<\/table>/g) || [];
  check(ts.length === 14, "all final-review and capability-parity tables survive", ts.length);
  check(/>A B<\/td>/.test(ts[0]), "a space after a multicolumn argument survives", ts[0]);
  check(!/not closed|katex-error/.test(ts[1]) && !r.problems.some((p) => p.kind === "math"), "font declarations around empty math do not join shifts into display math", [ts[1], r.problems]);
  check(/<sup>[\s\S]*?0[\s\S]*?<\/sup>/.test(ts[2]) && !/<\/sup>[\s\S]*?0/.test(ts[2]), "counter metadata cannot consume a command's unbraced argument", ts[2]);
  check(/>x<\/td>/.test(ts[3]) && />y<\/td>/.test(ts[3]) && !/katex|not closed/.test(ts[3]), "a counter-dependent prefix drops its paired math suffix and keeps both cells", ts[3]);
  // (an expression is a dimension: the rule is left out and the colon after it kept, which pdflatex prints)
  check(!/width|dimexpr|relax/.test(ts[4]) && />:</.test(ts[4]) && />A<\/td>/.test(ts[4]) && />B<\/td>/.test(ts[4]), "a rule as wide as an expression leaves the colon after it", ts[4]);
  {
    const u = new Engine({}).update(String.raw`\documentclass{article}\usepackage{array}\begin{document}\begin{tabular}{l!{\vrule width 1furlong :}l}A&B\\C&D\end{tabular}\end{document}`, {}), t = u.chunks.join("");
    check(!/width|furlong|>:</.test(t.replace(/<span class="ph[\s\S]*$/, "")) && />A<\/td>/.test(t) && />D<\/td>/.test(t) && u.problems.filter((p) => p.name.includes("rule dimension")).length === 1, "an unsupported rule dimension drops the entire insertion, said once", [t, u.problems]);
  }
  check(/plus 2pt/.test(ts[5]) && !/vrule|width/.test(ts[5]), "rule dimensions do not swallow following text as glue", ts[5]);
  check(/>\(X\) and Y<\/td>/.test(ts[6]), "multicolumn trims its argument boundaries and preserves following space", ts[6]);
  check((ts[8].match(/class="al-c"/g) || []).length === 2, "alignment inside a bgroup stays local to that group", ts[8]);
  check(/>:</.test(ts[9]) && !/bgroup|egroup|vrule|width|unk/.test(ts[9]), "grouped rules leave no grouping or dimension syntax", ts[9]);
  check(r.problems.filter((p) => p.name.includes("counter-dependent")).length === 1 && !r.problems.some((p) => p.name.includes("rule dimension")), "each unsupported table feature is reported once", r.problems);
  check(/ A/.test(ts[10]), "active nonbreaking space remains supported in a prefix", ts[10]);
  check(/katex/.test(ts[11]) && !/unk|not closed/.test(ts[11]), "control-sequence math delimiters remain supported in templates", ts[11]);
  check(/>A<\/td>/.test(ts[12]), "paragraph declarations remain supported", ts[12]);
  check(!/unk/.test(ts[13]) && !r.problems.some((p) => p.name.includes("unsupported array column")), "thin-space suffix remains supported without declining its template", [ts[13], r.problems]);
  const run = (body) => new Engine({}).update(String.raw`\documentclass{article}\usepackage{array}\begin{document}` + body + String.raw`\end{document}`, {});
  const unknown = run(String.raw`\begin{tabular}{>{\unknownarraything$}l<{$!}}A\\B\end{tabular}`);
  check(/>A<\/td>/.test(unknown.chunks.join("")) && />B<\/td>/.test(unknown.chunks.join("")) && unknown.problems.length === 1, "unknown declarations are omitted whole with their paired half and one diagnostic", unknown.problems);
  const collect = run(String.raw`\begin{tabular}{>{\collectcell\textbf$}l<{$\endcollectcell!}}A\\B\end{tabular}`);
  check(/>A<\/td>/.test(collect.chunks.join("")) && />B<\/td>/.test(collect.chunks.join("")) && collect.problems.length === 1, "unsupported cell collection also omits the complete paired template", collect.problems);
  const upper = run(String.raw`\begin{tabular}{l!{\vrule WIDTH 1pt :}l}A&B\end{tabular}`);
  check(!/WIDTH|1pt|vrule/.test(upper.chunks.join("")) && />:</.test(upper.chunks.join("")), "rule dimension keywords are case insensitive", upper.problems);
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: a tabular's preamble and \\multicolumn, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
