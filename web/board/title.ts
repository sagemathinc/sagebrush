// A board title's math ($...$, \(...\), as in Markdown), for the page (board.ts), its SVG (svg.ts) and plain text.
export const TITLE_MATH = /\$(?!\s)((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)|\\\(([\s\S]+?)\\\)/g;

/** A title as plain text (drawn on a canvas, as an SVG label, a page's name): its math as its TeX. */
export function plainTitle(title: string): string {
  return title.replace(TITLE_MATH, (_, a, b) => (a ?? b).trim());
}
