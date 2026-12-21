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
// (mutual recursion passes the parser: KaTeX's maxExpand stops it, an error, never a hang)
const mut = macrosOfTexts(["$\\newcommand{\\aa}{\\bb}\\newcommand{\\bb}{\\aa}$"]);
ok(Object.keys(mut).length === 2 && /Too many expansions/.test(String(renders("\\aa", mut))), "mutual recursion is bounded by KaTeX's maxExpand", renders("\\aa", mut));
// (caps)
const many = ["$" + Array.from({ length: LIMITS.macros + 50 }, (_, i) => `\\newcommand{\\m${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26) % 26)}x}{${i}}`).join(" ") + "$"];
ok(Object.keys(macrosOfTexts(many)).length <= LIMITS.macros, "the count is capped");
ok(/over/.test(parseDefinitions(`\\newcommand{\\long}{${"x".repeat(LIMITS.body + 1)}}`).refused[0]?.why ?? ""), "a long body is refused");
ok(Object.keys(parseDefinitions(String.raw`\newcommand{\A}{a}\definecolor{x}{rgb}{1,0,0}\defaultfoo`).macros).join() === "\\A", "\\definecolor and \\defaultfoo are not \\def");

// ---- a paper's macros are never learned by reading it
{
  const cm = await import("./chat-macros.ts");
  ok(!("withTexMacros" in cm) && !("learnMacros" in cm) && !("preambleMacros" in cm), "chat-macros has no paper-reading hook");
}

console.log(fail ? `chat-macros: ${fail} FAILED, ${pass} passed` : `chat-macros: all ${pass} passed`);
process.exit(fail ? 1 : 0);
