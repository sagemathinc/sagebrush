// Text in Markdown as HTML, the same way wherever Markdown is rendered: the pages' own renderer (markdown.ts) and the
// ones that make the examples, docs and articles at build time.
import type { RendererObject, Tokens } from "marked";

/** Text for the page, its character references left as they are. */
export const escText = (s: string) => s.replace(/&(?!(?:#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The renderer's method for text. */
export const textRenderer: RendererObject = {
  text(t: Tokens.Text | Tokens.Escape | Tokens.Tag) {
    return "tokens" in t && t.tokens ? this.parser.parseInline(t.tokens) : escText(t.text);
  },
};
