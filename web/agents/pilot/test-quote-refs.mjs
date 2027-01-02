// ci: web-runner order=532 runner=bun
// Quote references on the agents page (quote-display-spec.md §1 and §4): the token form and its boundaries, every
// occurrence in order, and the rendered chip, which never claims a quote is verified and never touches a tag.
//   bun web/agents/pilot/test-quote-refs.mjs
import { findQuoteRefs, mdWithQuotes, quoteChipsHtml } from "./quote-refs.ts";
import { md } from "./editor.ts";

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

// --- Markdown link syntax around a token renders as it would without chips (Codex round at 28100ae8)
{
  const r = mdWithQuotes(md, `see <quote:${A}> here`);
  check((r.match(/class="quote-ref"/g) ?? []).length === 1 && r.includes("see "), "an angle-bracket token is one chip, not lost", r);
  const d = mdWithQuotes(md, `[details](quote:${A})`);
  check(d.includes("details") && !/<a [^>]*href="quote:/.test(d) && !d.includes("QREF"), "a quote: destination never becomes a link, and no placeholder shows", d);
  check(d === md(`[details](quote:${A})`), "a quote: destination renders exactly as the renderer does alone", { d, base: md(`[details](quote:${A})`) });
  const ref = mdWithQuotes(md, `[read][quote:${A}]\n\n[quote:${A}]: /readme`);
  check(/<a [^>]*href="\/readme"[^>]*>read<\/a>/.test(ref) && !ref.includes("QREF"), "a reference link with a token label keeps its target", ref);
}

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

// --- through the page's own Markdown (mdWithQuotes): the renderer never sees a token, so it can't change one ---
const U = "_abcdefghijklmnopqr_-A";
const viaMd = mdWithQuotes(md, `see quote:${U} now`);
check((viaMd.match(/class="quote-ref"/g) ?? []).length === 1 && viaMd.includes(`data-quote="${U}"`) && !viaMd.includes("<em>"), "an id with underscores survives Markdown as one chip", viaMd);
const mdCode = mdWithQuotes(md, `inline \`quote:${A}\` and\n\n\`\`\`\nquote:${B}\n\`\`\`\n\nafter quote:${A}`);
check(mdCode.includes(`<code>quote:${A}</code>`) && mdCode.includes(`quote:${B}`) && (mdCode.match(/class="quote-ref"/g) ?? []).length === 1, "Markdown code (inline and fenced): as written; text after: one chip", mdCode);
check(!/QREF/.test(mdWithQuotes(md, `**quote:${A}** [x](https://h/quote:${B})`)), "no placeholder ever left in the output");
check(mdWithQuotes(md, "plain *text*") === md("plain *text*"), "a message with no token renders exactly as before");
check(quoteChipsHtml(`quote:${U}`).includes(`data-quote="${U}"`), "escaped subject text (no Markdown): the chip");

// --- forged placeholders (owner review at 8388053d): text that looks like one is never turned back, and never throws ---
const safe = (f) => { try { return f(); } catch (e) { return `THREW ${e}`; } };
check(safe(() => quoteChipsHtml("a \u00010\u0002 b")) === "a \u00010\u0002 b", "an old-style marker in the text: unchanged, no throw");
const forged = safe(() => quoteChipsHtml(`quote:${A} and QREFabcdefghijklN1E`));
check(!forged.startsWith("THREW") && (forged.match(/class="quote-ref"/g) ?? []).length === 1 && forged.includes("QREFabcdefghijklN1E"), "one real token plus a forged placeholder: one chip, the forgery as written", forged);
const forgedMd = safe(() => mdWithQuotes(md, `quote:${A} QREFzzzzzzzzzzzzN9E`));
check(!forgedMd.startsWith("THREW") && (forgedMd.match(/class="quote-ref"/g) ?? []).length === 1 && forgedMd.includes("QREFzzzzzzzzzzzzN9E"), "mdWithQuotes: a placeholder it didn't make stays as written", forgedMd);

// (the nonce is redrawn while the text contains it: with the first draw forced to collide, a forged placeholder that
//  matches it still stays as written, and the real token is the only chip)
{
  const real = Math.random;
  let calls = 0;
  Math.random = () => (calls++ < 12 ? 0 : 0.5); // first nonce "aaaaaaaaaaaa", then "nnnnnnnnnnnn"
  try {
    for (const [what, f] of [["quoteChipsHtml", (x) => quoteChipsHtml(x)], ["mdWithQuotes", (x) => mdWithQuotes(md, x)]]) {
      calls = 0;
      const out = safe(() => f(`QREFaaaaaaaaaaaaN0E then quote:${A}`));
      check(!out.startsWith("THREW") && (out.match(/class="quote-ref"/g) ?? []).length === 1 && out.includes("QREFaaaaaaaaaaaaN0E"), `${what}: a first nonce that collides with the text is redrawn`, out);
    }
  } finally { Math.random = real; }
}

console.log(fails.length ? `FAIL ${fails.length} of ${checks}\n` + fails.join("\n") : `quote refs: all ${checks} checks pass`);
process.exit(fails.length ? 1 : 0);
