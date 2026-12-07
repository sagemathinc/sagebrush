// BibTeX's plain style for the preview's .bbl (bib.ts parses the .bib files and chooses the entries; this writes
// them). A clean-room module: written from the public manuals (bench/latex/cleanroom/SPEC.md, which cites them) and
// TeX Live's output (bench/latex/cleanroom/expected/bibtex/), never from plain.bst or BibTeX's sources.

export type Entry = { type: string; key: string; fields: Map<string, string> };
export type Name = { first: string; von: string; last: string; jr: string };

/** The plain style's predefined string macros (the month and journal abbreviations), name (lower case) -> text, as
 * TeX Live's output shows them (bench/latex/cleanroom/expected/bibtex/months.bbl, journals.bbl). */
export const PLAIN_MACROS: [string, string][] = [];

/** A name's parts, as BibTeX splits "First von Last", "von Last, First" and "von Last, Jr, First". */
export function nameParts(name: string): Name {
  throw new Error("bib-plain.ts: nameParts is to be written (clean-room)");
}

/** A title in the plain style's case: as the corpus's .bbl files show it (braced groups and math kept as written). */
export function titleCase(s: string): string {
  throw new Error("bib-plain.ts: titleCase is to be written (clean-room)");
}

/**
 * The .bbl the plain style writes: `\begin{thebibliography}{...}` ... `\end{thebibliography}`, byte for byte as TeX
 * Live's (bench/latex/cleanroom/expected/bibtex/*.bbl).
 * @param chosen  the entries in the reference list, in the order BibTeX reads them (cited order; \nocite{*}'s order),
 *   cross-referenced parents already added where BibTeX adds them (bib.ts); each with its fields as in the .bib, its
 *   crossref field included
 * @param all  every entry of the .bib files, by lower-case key (a crossref's parent is looked up here)
 * @param keyOf  an entry's key as the document cited it (from its lower-case key), for \bibitem and crossref \cite
 */
export function plainBbl(chosen: Entry[], all: Map<string, Entry>, keyOf: (lowerKey: string) => string): string {
  throw new Error("bib-plain.ts: plainBbl is to be written (clean-room)");
}
