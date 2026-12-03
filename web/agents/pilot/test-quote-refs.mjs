// ci: web-runner order=532 runner=bun
// Quote references on the agents page (quote-display-spec.md §1 and §4): the token form and its boundaries, every
// occurrence in order, and the rendered chip, which never claims a quote is verified and never touches a tag.
//   bun web/agents/pilot/test-quote-refs.mjs
import { findQuoteRefs, quoteChipsHtml } from "./quote-refs.ts";

let checks = 0; const fails = [];
const check = (ok, what, d) => { checks++; if (!ok) fails.push(what + (d === undefined ? "" : " " + JSON.stringify(d).slice(0, 300))); };
const A = "AbCdEfGhIjKlMnOpQrSt_-", B = "0123456789abcdefghijkl";

// --- the token form ---
check(findQuoteRefs(`see quote:${A} please`).map((r) => r.id).join() === A, "one token found");
const many = findQuoteRefs(`quote:${A} and quote:${B}, again quote:${A}.`);
check(many.length === 3 && many.map((r) => r.id).join() === [A, B, A].join() && new Set(many.map((r) => r.id)).size === 2, "three occurrences in order, two ids", many);
check(findQuoteRefs(`quote:${A}`)[0].start === 0 && findQuoteRefs(`quote:${A}`)[0].end === 28, "start and end");
check(findQuoteRefs(`quote:${A.slice(1)}`).length === 0, "21 characters: not a token");
check(findQuoteRefs(`quote:${A}x`).length === 0, "23 characters: not a token");
check(findQuoteRefs(`xquote:${A}`).length === 0, "a word character before: not a token");
check(findQuoteRefs(`quote:${A}=`).length === 1 && findQuoteRefs(`(quote:${A})`).length === 1, "punctuation around it is fine");
check(findQuoteRefs(`\`quote:${A}\``).length === 1, "inside a code span: found");
check(findQuoteRefs("William said merge everything").length === 0, "a paraphrase alone: nothing");

// --- the chip ---
const html = `<p>William said: quote:${A} <a href="https://x/quote:${A}">link</a></p>`;
const out = quoteChipsHtml(html);
check(out.includes(`<span class="quote-ref" data-quote="${A}"`) && out.includes(">quote (open in CoCalc to verify)</span>"), "the token becomes the unverified chip", out);
check(out.includes(`href="https://x/quote:${A}"`), "never inside a tag (the href is untouched)", out);
check(!/verified quote|William \(signed in/i.test(out.replace("open in CoCalc to verify", "")), "never claims verification", out);
check(quoteChipsHtml("<p>no token here</p>") === "<p>no token here</p>", "a message with no token is unchanged");
check(quoteChipsHtml(`<p>quote:${A} quote:${B}</p>`).match(/class="quote-ref"/g).length === 2, "each token its own chip");
// (code is shown as written: a token inside a code span or a pre block is never a chip; one after it is)
const inCode = `<p>run <code>quote:${A}</code> then quote:${B}</p><pre><code>x = "quote:${A}"\n</code></pre><p>quote:${A}</p>`;
const codeOut = quoteChipsHtml(inCode);
check(codeOut.includes(`<code>quote:${A}</code>`) && codeOut.includes(`<pre><code>x = "quote:${A}"`), "inside code and pre: left as written", codeOut);
check(codeOut.match(/class="quote-ref"/g)?.length === 2, "outside code: chipped (one after a code span, one after a pre block)", codeOut);

console.log(fails.length ? `FAIL ${fails.length} of ${checks}\n` + fails.join("\n") : `quote refs: all ${checks} checks pass`);
process.exit(fails.length ? 1 : 0);
