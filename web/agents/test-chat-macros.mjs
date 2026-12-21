// ci: web-runner order=609 runner=bun
// Chat math macros (chat-macros.ts). William, Dec 20: "I think macros in chat should be unrelated to macros in papers.
// But chat should be able to define macros so they work there. N is fine for norm."
// - the built-in ones render, and none is a KaTeX built-in;
// - a definition in a chat message's math ($\newcommand…$, \renewcommand, \providecommand, \DeclareMathOperator, \def,
//   \gdef), the person's or the agent's, applies to that chat's math, an earlier use in the same reply too; not to
//   another chat; kept as long as the messages are (a reload too: they're read from the messages);
// - what defines, reads or recurses is refused, and KaTeX's maxExpand bounds what remains; caps;
// - a span that only defines renders as nothing; nothing here reads a paper's macros.
//   bun web/agents/test-chat-macros.mjs
import katex from "katex";

const { BUILTIN_MACROS, chatMacros, macrosOfTexts, mathSpans, parseDefinitions, withoutDefinitions, LIMITS } = await import("./chat-macros.ts");

let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) pass++; else { fail++; console.log("FAIL:", what, extra ?? ""); } };
// (as the page renders a chat's formula: its definitions out, the chat's macros in)
const renders = (tex, macros) => { try { katex.renderToString(withoutDefinitions(tex), { throwOnError: true, macros: { ...macros }, maxExpand: 1000, strict: "ignore" }); return true; } catch (e) { return e.message; } };

// ---- the built-in macros
for (const name of Object.keys(BUILTIN_MACROS)) {
  ok(renders(name, {}) !== true, `${name} is not a KaTeX built-in (a built-in would be overridden)`);
  ok(renders(name, BUILTIN_MACROS) === true, `${name} renders`, renders(name, BUILTIN_MACROS));
}
ok(BUILTIN_MACROS["\\Norm"] === "\\operatorname{N}", "\\Norm is N");
// (William's screenshot, Dec 20: the macros the model used; \LL wasn't a built-in)
const shot = ["\\Sha(E/\\QQ)[p] = 0", "\\ord_p(f_E^*(0))", "\\ord_{s=1} L = \\rank_{\\ZZ} E(\\QQ)", "c_{\\rank}", "\\Sha(E/\\QQ)(p)"];
for (const t of shot) ok(renders(t, chatMacros(null)) === true, `screenshot math renders with the built-ins: ${t}`, renders(t, chatMacros(null)));
ok(renders("\\LL_p", chatMacros(null)) !== true, "\\LL isn't built in: it must be defined in the chat");

// ---- the math of a message
const sample = "a $x$ b $$y$$ \\(z\\) \\[w\\] `$code$` ```\n$fence$\n``` costs \\$5 and \\$6";
ok(JSON.stringify(mathSpans(sample)) === JSON.stringify(["x", "y", "z", "w"]), "math spans: $, $$, \\( \\), \\[ \\]; not code, not escaped dollars", mathSpans(sample));

// ---- definitions in a chat's messages
const chat1 = [
  "Let me set up notation: $\\newcommand{\\LL}{\\mathcal{L}}$ and $\\DeclareMathOperator{\\Reg}{Reg}$.",
  "Then $\\ord_p(\\LL_p^*(E,0))$ and $\\Reg(E)$.",
  "Also $$\\def\\pair#1#2{\\langle #1, #2 \\rangle} \\pair{P}{Q}$$ and $\\gdef\\hh{\\hat h}$ and $\\renewcommand{\\phi}{\\varphi}$",
  "Here is `$\\newcommand{\\incode}{x}$` in code, and ```\n$\\newcommand{\\infence}{x}$\n```",
];
const M = chatMacros(chat1);
ok(M["\\LL"] === "\\mathcal{L}" && M["\\Reg"] === "\\operatorname{Reg}" && M["\\pair"] === "\\langle #1, #2 \\rangle" && M["\\hh"] === "\\hat h" && M["\\phi"] === "\\varphi", "the chat's \\newcommand, \\DeclareMathOperator, \\def, \\gdef and \\renewcommand", M);
ok(!("\\incode" in M) && !("\\infence" in M), "a definition in code isn't one");
for (const t of ["\\ord_p(\\LL_p^*(E,0))", "\\Reg(E)", "\\pair{P}{Q}", "\\hh(P)", ...shot]) ok(renders(t, M) === true, `renders in that chat: ${t}`, renders(t, M));
ok(renders("\\LL_p", chatMacros(["something else"])) !== true, "another chat doesn't get them");
// (an earlier use, in the same reply, before its definition: the chat's macros come from all its messages)
const sameReply = ["We bound $\\LL_p$ below. Notation: $\\newcommand{\\LL}{\\mathcal{L}}$"];
ok(renders(mathSpans(sameReply[0])[0], chatMacros(sameReply)) === true, "an earlier use in the same reply renders too");
// (a reload: the chat's messages are kept, so its macros are the same)
ok(JSON.stringify(chatMacros(JSON.parse(JSON.stringify(chat1)))) === JSON.stringify(M), "after a reload (the same messages): the same macros");
// (a later definition wins; a chat's own wins over a built-in)
ok(chatMacros(["$\\newcommand{\\x}{1}$", "$\\renewcommand{\\x}{2}$"])["\\x"] === "2", "a later definition wins");
ok(chatMacros(["$\\renewcommand{\\Sha}{\\text{Sha}}$"])["\\Sha"] === "\\text{Sha}", "the chat's own definition wins over a built-in");

// ---- a definition renders as nothing; KaTeX never sees a redefinition
ok(withoutDefinitions("\\newcommand{\\LL}{\\mathcal{L}}").trim() === "", "a span that only defines renders as nothing");
ok(withoutDefinitions("\\def\\pair#1#2{\\langle #1, #2 \\rangle} \\pair{P}{Q}").trim() === "\\pair{P}{Q}", "a span that defines and uses: the use renders");
ok(renders("\\newcommand{\\LL}{\\mathcal{L}} \\LL_p", M) === true, "the defining span itself renders (no \"redefine\" error)", renders("\\newcommand{\\LL}{\\mathcal{L}} \\LL_p", M));

// ---- refusals
const bad = parseDefinitions(String.raw`\newcommand{\opt}[1][x]{#1} \def\loop{\loop} \newcommand{\evil}{\def\x{1}} \newcommand{\sneaky}{\input{/etc/passwd}} \def\delim#1.{#1} \newcommand{\big}{\csname relax\endcsname} \newcommand{\far}[1]{#2}`);
const why = Object.fromEntries(bad.refused.map((r) => [r.name.replace(/^\\/, ""), r.why]));
ok(!Object.keys(bad.macros).length, "none of them kept", bad.macros);
ok(/optional/.test(why.opt ?? ""), "an optional argument is refused", why);
ok(/itself/.test(why.loop ?? ""), "a macro using itself is refused", why);
ok(/defines/.test(why.evil ?? "") && /defines/.test(why.sneaky ?? "") && /defines/.test(why.big ?? ""), "\\def, \\input and \\csname inside a body are refused", why);
ok(/delimited/.test(why.delim ?? ""), "a delimited \\def is refused", why);
ok(/beyond/.test(why.far ?? ""), "a #n beyond its arguments is refused", why);
// (mutual recursion passes the parser, but a chat's macros are expanded once with one-symbol arguments before they're
//  kept: one that never ends is left out; and KaTeX's maxExpand would stop it anyway, an error, never a hang)
const mut = macrosOfTexts(["$\\newcommand{\\aa}{\\bb}\\newcommand{\\bb}{\\aa}$"]);
ok(!("\\aa" in mut && "\\bb" in mut), "mutual recursion: the cycle is broken, one of them left out", mut);
ok(/Too many expansions/.test(String(renders("\\aa", { "\\aa": "\\bb", "\\bb": "\\aa" }))), "and KaTeX's maxExpand still stops it");
// (caps)
const many = ["$" + Array.from({ length: LIMITS.macros + 50 }, (_, i) => `\\newcommand{\\m${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26) % 26)}x}{${i}}`).join(" ") + "$"];
ok(Object.keys(macrosOfTexts(many)).length <= LIMITS.macros, "the count is capped");
ok(/over/.test(parseDefinitions(`\\newcommand{\\long}{${"x".repeat(LIMITS.body + 1)}}`).refused[0]?.why ?? ""), "a long body is refused");
ok(Object.keys(parseDefinitions(String.raw`\newcommand{\A}{a}\definecolor{x}{rgb}{1,0,0}\defaultfoo`).macros).join() === "\\A", "\\definecolor and \\defaultfoo are not \\def");

// ---- what one message can't do to a whole chat (a review, Dec 21)
{
  const { chatTex, expandedSize } = await import("./chat-macros.ts");
  const { defines } = await import("../math.ts");
  const ms = (f) => { const a = performance.now(); const r = f(); return [r, performance.now() - a]; };
  // (the expansion bomb: an argument written 290 times, nested twice: millions of symbols from one short message, set off
  //  by any later formula; now the macro is refused, and the chat's \alpha is still KaTeX's)
  const bomb = `$\\def\\d#1{${"#1".repeat(290)}} \\renewcommand{\\alpha}{\\d{\\d{xxxxx}}}$`;
  const bm = chatMacros([bomb], defines);
  ok(!("\\d" in bm) && !("\\alpha" in bm), "a body writing an argument 290 times is refused; \\alpha isn't redefined", Object.keys(bm).filter((k) => !(k in BUILTIN_MACROS)));
  ok(/more than 3 times/.test(parseDefinitions(`\\def\\d#1{${"#1".repeat(4)}}`).refused[0]?.why ?? ""), "four uses of one argument: refused, saying why");
  ok("\\tri" in macrosOfTexts(["$\\newcommand{\\tri}[1]{#1 #1 #1}$"]), "three uses: kept");
  // (a chain, each step tripling: each macro alone looks small; the chat's macros are expanded once before they're kept)
  const chain = ["$\\newcommand{\\ca}[1]{#1#1#1}" + Array.from({ length: 14 }, (_, k) => `\\newcommand{\\c${String.fromCharCode(98 + k)}}[1]{\\c${String.fromCharCode(97 + k)}{\\c${String.fromCharCode(97 + k)}{#1}}}`).join("") + "$"];
  const [cm2, cmT] = ms(() => macrosOfTexts(chain));
  const allChain = { ...BUILTIN_MACROS, ...cm2 };
  const keptSmall = Object.keys(cm2).every((k) => expandedSize(`${k}{x}`, allChain) !== Infinity);
  ok(Object.keys(cm2).length < 15 && "\\ca" in cm2 && keptSmall && cmT < 1000, `a chain past the limit: what would explode is left out, every kept macro expands within it, quickly (${cmT.toFixed(0)} ms)`, Object.keys(cm2));
  // (a formula written with deep nesting: shown as a note, not typeset)
  const deep = "\\ca{".repeat(20) + "x" + "}".repeat(20);
  const [dt, dT] = ms(() => chatTex(deep, chatMacros(["$\\newcommand{\\ca}[1]{#1#1#1}$"])));
  ok(/too large to show/.test(dt) && dT < 1000, `a formula expanding past the limit is a note (${dT.toFixed(0)} ms)`, dt);
  ok(chatTex("\\ca{x}", chatMacros(["$\\newcommand{\\ca}[1]{#1#1#1}$"])) === "\\ca{x}", "a small one is typeset as written");
  ok(expandedSize("\\frac{a}{b}", BUILTIN_MACROS) < 20, "KaTeX's own commands aren't expanded, just counted");
  // (KaTeX's own commands can't be redefined by a chat: the math the person sees means what it says)
  const flip = chatMacros(["$\\renewcommand{\\le}{\\ge}$ and $\\def\\frac#1#2{#2/#1}$ and $\\newcommand{\\LL}{\\mathcal L}$"], defines);
  ok(!("\\le" in flip) && !("\\frac" in flip) && flip["\\LL"] === "\\mathcal L", "\\le and \\frac aren't redefined; a new name is", Object.keys(flip).filter((k) => !(k in BUILTIN_MACROS)));
  ok(/≤/.test(katex.renderToString("a \\le b", { macros: { ...flip }, output: "mathml" })), "\\le still renders as ≤");
  ok(defines("\\le") && defines("\\frac") && !defines("\\QQ") && !defines("\\LL"), "defines(): KaTeX's commands, not ours or a new one");
  // (reading a chat's definitions is linear: a message of thousands of unfinished definitions doesn't slow every redraw)
  const junk = ["$$" + "\\newcommand{".repeat(12000) + "$$", "$$" + "\\def\\a{".repeat(30000) + "$$"];
  const [, jT] = ms(() => macrosOfTexts(junk));
  ok(jT < 1500, `12,000 unfinished \\newcommand{ and 30,000 \\def\\a{: read in ${jT.toFixed(0)} ms`);
  const [, jT2] = ms(() => macrosOfTexts(junk));
  ok(jT2 < 50, `and read once: the next time is ${jT2.toFixed(1)} ms`);
  const [, bT] = ms(() => mathSpans("\\[".repeat(64000) + " x"));
  ok(bT < 500, `64,000 unclosed \\[: the math found in ${bT.toFixed(0)} ms`);
  // (the math found is the renderer's: a price isn't math, ~~~ and indented code aren't, a line break isn't \def)
  ok(JSON.stringify(mathSpans("costs $5 and $6 today")) === "[]", "$5 and $6: prices, not math", mathSpans("costs $5 and $6 today"));
  ok(JSON.stringify(mathSpans("a\n~~~\n$\\def\\x{1}$\n~~~\nb $y$")) === JSON.stringify(["y"]), "a ~~~ fence isn't math", mathSpans("a\n~~~\n$\\def\\x{1}$\n~~~\nb $y$"));
  ok(JSON.stringify(mathSpans("text\n\n    $\\def\\x{1}$\n\nb $y$")) === JSON.stringify(["y"]), "an indented code block isn't math", mathSpans("text\n\n    $\\def\\x{1}$\n\nb $y$"));
  ok(Object.keys(parseDefinitions(String.raw`a \\def\x{1}`).macros).length === 0, "\\\\def (a line break, then def) isn't a definition");
}

// ---- a chat's macros mean what KaTeX's own definitions mean (Codex's review, Dec 21: an unused declared argument, a
//      comment, a \providecommand of a name already defined)
{
  const { chatTex } = await import("./chat-macros.ts");
  const { defines } = await import("../math.ts");
  // (what a formula says: KaTeX's MathML, its annotation (the source) left out)
  // (a throw said as its message: with #1 and #3 but no #2, KaTeX given the body alone fails with a TypeError)
  const said = (tex, macros) => { try { return render(tex, macros); } catch (e) { return `threw: ${e.message}`; } };
  const render = (tex, macros) => katex.renderToString(tex, { macros: { ...macros }, output: "mathml", throwOnError: false, strict: "ignore" }).replace(/<annotation[\s\S]*?<\/annotation>/g, "").replace(/<[^>]+>/g, "");
  // (as the page renders `tex` in a chat whose messages are `msgs`; as KaTeX renders `src`, its definitions its own)
  const page = (tex, msgs) => { const m = chatMacros(msgs, defines); return said(chatTex(tex, m), m); };
  const asKatex = (src) => said(src, {});
  const first = String.raw`\newcommand{\firstarg}[2]{#1}\firstarg{2}{3}+1`;
  ok(page(first, [`$$${first}$$`]) === "2+1" && asKatex(first) === "2+1", "\\newcommand{\\firstarg}[2]{#1}: its second argument read and dropped (2+1, as KaTeX)", [page(first, [`$$${first}$$`]), asKatex(first)]);
  const second = String.raw`\def\second#1#2{#2}\second{2}{3}+1`, gap = String.raw`\newcommand{\outer}[3]{#1#3}\outer{a}{b}{c}`;
  ok(page(second, [`$$${second}$$`]) === asKatex(second) && page(gap, [`$$${gap}$$`]) === asKatex(gap), "\\def with #2 alone, and [3] with #1 and #3: as KaTeX", [page(second, [`$$${second}$$`]), asKatex(second), page(gap, [`$$${gap}$$`]), asKatex(gap)]);
  ok(page(String.raw`\firstarg{x}{y}`, [`$$${first}$$`]) === "x", "used in another formula of the chat: the same");
  const comment = "\\def\\foo{1}%\\def\\foo{2}\n\\foo";
  ok(page(comment, [`$$${comment}$$`]) === "1" && asKatex(comment) === "1", "a definition in a comment isn't one (1, as KaTeX)", page(comment, [`$$${comment}$$`]));
  ok(page("\\pct{5}", ["$$\\newcommand{\\pct}[1]{#1\\%}% \\renewcommand{\\pct}[1]{0}\n$$"]) === "5%", "an escaped \\% is no comment; what follows the real one is");
  const msgs = ["$\\newcommand{\\myval}{1}$", "$\\providecommand{\\myval}{2}\\myval$"];
  ok(page("\\providecommand{\\myval}{2}\\myval", msgs) === "1" && asKatex("\\newcommand{\\myval}{1}\\providecommand{\\myval}{2}\\myval") === "1", "\\providecommand of a name the chat defined: kept as it was (1, as KaTeX)", page("\\providecommand{\\myval}{2}\\myval", msgs));
  ok(page("\\myval", ["$\\providecommand{\\myval}{2}$"]) === "2" && page("\\QQ", ["$\\providecommand{\\QQ}{Q}$"]) === said("\\mathbb{Q}", {}), "\\providecommand of a new name defines it; of one of ours, keeps ours");
  ok(page("\\myval", ["$\\providecommand{\\myval}{1}$", "$\\renewcommand{\\myval}{3}$"]) === "3", "a \\renewcommand after it still wins");
}

// ---- a paper's macros are never learned by reading it
{
  const cm = await import("./chat-macros.ts");
  ok(!("withTexMacros" in cm) && !("learnMacros" in cm) && !("preambleMacros" in cm), "chat-macros has no paper-reading hook");
}

console.log(fail ? `chat-macros: ${fail} FAILED, ${pass} passed` : `chat-macros: all ${pass} passed`);
process.exit(fail ? 1 : 0);
