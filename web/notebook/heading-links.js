// A link to a heading in a notebook's Markdown, [Go](#Some-title), as Jupyter's: the first heading, in the notebook's
// order, whose id nbconvert would make from its text is the link's fragment.  The headings get no id here: one named as
// an element of the page is would be taken for it.

export const HEADINGS = "h1, h2, h3, h4, h5, h6";

// (nbconvert's _convert_header_id: Python's quote() with safe="?/:@!$&'()*+,;=")
const quote = (s) => encodeURIComponent(s.replace(/\p{Cs}/gu, "\ufffd")).replace(/%(?:3F|2F|3A|40|24|26|2B|2C|3B|3D)/g, decodeURIComponent);
const decoded = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Which of these headings' texts a link's address, "#...", goes to: its index, or -1.  As a browser finds an id: the
 * fragment as the address has it, before the fragment decoded.  Then the text itself, for an address written without
 * the escapes (#50%-off). */
export function linkedHeading(href, texts) {
  const to = new URL(href, "http://localhost/").hash.slice(1), plain = decoded(to);
  if (!to) return -1;
  const names = texts.map((t) => t.replaceAll(" ", "-")), ids = names.map(quote);
  for (const [list, id] of [[ids, to], [ids, plain], [names, plain]]) {
    const i = list.indexOf(id);
    if (i >= 0) return i;
  }
  return -1;
}

/** The heading a click on a link in shown Markdown goes to: {cell, n}, the n-th of the cell's; null for any other click
 * (one with a modifier key or another button, which the browser answers), and for a link to no heading here.
 * `render`: a Markdown cell's present text as safe HTML, with markdown.ts's headingIds. */
export function headingOf(e, cells, render) {
  if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return null;
  const href = e.target?.closest?.(".mdout a[href]")?.getAttribute("href");
  if (!href?.startsWith("#")) return null;
  const at = [], texts = [];
  for (const cell of cells) {
    if (cell.type !== "markdown") continue;
    // (a template's: read, never shown, so nothing in it loads)
    const t = document.createElement("template");
    t.innerHTML = render(cell);
    for (const b of t.content.querySelectorAll(".cocalc-blob")) b.remove();
    t.content.querySelectorAll(HEADINGS).forEach((heading, n) => { at.push({ cell, n }); texts.push(heading.textContent); });
  }
  return at[linkedHeading(href, texts)] ?? null;
}
