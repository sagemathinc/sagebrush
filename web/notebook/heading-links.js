// A link to a heading in a notebook's Markdown, [Go](#Some-title), as Jupyter's: the first heading, in the notebook's
// order, whose text with its spaces written as "-" is the link's fragment (nbconvert's _convert_header_id, which
// percent-encodes it). The headings get no id: one named as an element of the page is would be taken for it.

/** A shown heading's text: its math as its TeX, not as it is typeset. */
export function headingText(el) {
  if (!el.querySelector(".math[data-tex]")) return el.textContent;
  const copy = el.cloneNode(true);
  for (const m of copy.querySelectorAll(".math[data-tex]")) m.replaceWith(m.classList.contains("display") ? `$$${m.dataset.tex}$$` : `$${m.dataset.tex}$`);
  return copy.textContent;
}

/** Whether a link's address, "#...", is to a heading of this text. */
export function linksTo(href, text) {
  const id = text.replace(/ /g, "-"), to = href.slice(1);
  if (!to || !id) return false;
  if (to === id) return true;
  try { return decodeURIComponent(to) === id; } catch { return false; }
}

/** The heading a click on a link in shown Markdown goes to, {cell, heading}; null for any other click (one with a
 * modifier key or another button, which the browser answers), and for a link to no heading here. */
export function headingOf(e, cells) {
  if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return null;
  const href = e.target?.closest?.(".mdout a[href]")?.getAttribute("href");
  if (!href?.startsWith("#")) return null;
  for (const cell of cells) {
    if (cell.type !== "markdown") continue;
    for (const heading of cell.md.querySelectorAll("h1, h2, h3, h4, h5, h6")) if (linksTo(href, headingText(heading))) return { cell, heading };
  }
  return null;
}
