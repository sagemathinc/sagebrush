// Quote references in agent messages (verified quotes, layer 1: quote-display-spec.md §1 and §4). A `quote:<id>`
// token names a person's message that the CoCalc hub can show, with how it was sent. This page has no hub session, so
// it never verifies one: it shows each token as "quote (open in CoCalc to verify)", and never as a verified quote.

/** The token: `quote:` and exactly 22 base64url characters, with no such character just before or after it. */
const QUOTE = /(?<![A-Za-z0-9_-])quote:([A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])/g;

/** Every quote token in `text`, in order (a repeated id once per occurrence). */
export function findQuoteRefs(text: string): { id: string; start: number; end: number }[] {
  return [...text.matchAll(QUOTE)].map((m) => ({ id: m[1], start: m.index!, end: m.index! + m[0].length }));
}

/**
 * Rendered message HTML with each quote token in its text shown as an unverified chip: never inside a tag, and never
 * inside code (a <code> span or a <pre> block, where the token is shown as written). The token characters are base64url
 * and ':' only, so the HTML around them is untouched.
 */
export function quoteChipsHtml(html: string): string {
  let code = 0;
  return html.split(/(<[^>]*>)/).map((part) => {
    const tag = /^<(\/?)(code|pre)\b/i.exec(part);
    if (tag) { code = Math.max(0, code + (tag[1] ? -1 : 1)); return part; }
    if (part.startsWith("<") || code > 0) return part;
    return part.replace(QUOTE, (_t, id: string) => `<span class="quote-ref" data-quote="${id}" title="quote:${id}: open it in CoCalc to see whether it is verified">quote (open in CoCalc to verify)</span>`);
  }).join("");
}
