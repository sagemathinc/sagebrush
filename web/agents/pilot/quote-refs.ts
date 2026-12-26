// Quote references in agent messages (verified quotes, layer 1: quote-display-spec.md §1 and §4). A `quote:<id>`
// token names a person's message that the CoCalc hub can show, with how it was sent. This page has no hub session, so
// it never verifies one: it shows each token as "quote (open in CoCalc to verify)", and never as a verified quote.

/** The token: `quote:` and exactly 22 base64url characters, with no such character just before or after it. */
const QUOTE = /(?<![A-Za-z0-9_-])quote:([A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])/g;

/** Every quote token in `text`, in order (a repeated id once per occurrence). */
export function findQuoteRefs(text: string): { id: string; start: number; end: number }[] {
  return [...text.matchAll(QUOTE)].map((m) => ({ id: m[1], start: m.index!, end: m.index! + m[0].length }));
}

const chip = (id: string) => `<span class="quote-ref" data-quote="${id}" title="quote:${id}: open it in CoCalc to see whether it is verified">quote (open in CoCalc to verify)</span>`;

/**
 * HTML with its quote placeholders (`find`, each giving the token's index) turned back: a chip in text, the token as
 * written inside code (a <code> span or a <pre> block) and inside a tag (an attribute), where it is never a chip.
 */
function resolve(html: string, find: RegExp, toks: string[]): string {
  let code = 0;
  // (only a placeholder this call made turns back; anything else that looks like one is left as written)
  const back = (t: string, i: string, asChip: boolean) => {
    const k = Number(i), tok = Number.isSafeInteger(k) && k >= 0 && k < toks.length ? toks[k] : undefined;
    return tok === undefined ? t : asChip ? chip(tok.slice(6)) : tok;
  };
  return html.split(/(<[^>]*>)/).map((part) => {
    if (part.startsWith("<")) {
      const tag = /^<(\/?)(code|pre)\b/i.exec(part);
      if (tag) code = Math.max(0, code + (tag[1] ? -1 : 1));
      return part.replace(find, (t, i: string) => back(t, i, false));
    }
    return part.replace(find, (t, i: string) => back(t, i, code === 0));
  }).join("");
}

/** A placeholder prefix of letters that `text` doesn't contain, so text can never forge one. */
function freshNonce(text: string): string {
  let nonce = "";
  do nonce = Array.from({ length: 12 }, () => "abcdefghijklmnopqrstuvwxyz"[Math.floor(Math.random() * 26)]).join(""); while (text.includes(nonce));
  return nonce;
}

/**
 * Already-rendered, escaped HTML (a subject line, say) with each quote token in its text shown as an unverified chip;
 * never inside a tag or inside code.
 */
export function quoteChipsHtml(html: string): string {
  const toks: string[] = [], nonce = freshNonce(html);
  const marked = html.replace(QUOTE, (t) => `QREF${nonce}N${toks.push(t) - 1}E`);
  return resolve(marked, new RegExp(`QREF${nonce}N(\\d+)E`, "g"), toks);
}

/**
 * Whether the token at [start, end) of `text` is part of Markdown link syntax, where a placeholder would change what
 * the renderer does: right after `<` (an autolink or a tag), a link destination (`](` before it), or a whole
 * bracketed label (`[token]`, used as a reference label or definition). There it is left as written, so the
 * renderer treats it exactly as it would without chips.
 */
function inLinkSyntax(text: string, start: number, end: number): boolean {
  if (start > 0 && text[start - 1] === "<") return true;
  if (/\]\(\s*<?$/.test(text.slice(Math.max(0, start - 8), start))) return true;
  return start > 0 && text[start - 1] === "[" && text[end] === "]";
}

/**
 * A message rendered by `render` (Markdown), its quote tokens in plain text taken out first and put back after, so the
 * renderer can't change one (an id's `_` would otherwise become emphasis): each is a chip in text and as written
 * inside code. A token that is part of link syntax is left to the renderer as written (inLinkSyntax), and any token
 * that is still in the rendered text afterwards (an angle-bracket one the renderer shows as text, say) becomes a chip
 * too; never inside a tag or inside code.
 */
export function mdWithQuotes(render: (s: string) => string, text: string): string {
  const toks: string[] = [], nonce = freshNonce(text);
  // (a placeholder of letters and digits only: nothing a Markdown renderer reads as syntax)
  const src = text.replace(QUOTE, (t, _id, at: number) => (inLinkSyntax(text, at, at + t.length) ? t : `QREF${nonce}N${toks.push(t) - 1}E`));
  return quoteChipsHtml(resolve(render(src), new RegExp(`QREF${nonce}N(\\d+)E`, "g"), toks));
}
