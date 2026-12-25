// What the person has open beside a chat, said to its open model at the end of their message (the prototype's
// context note, workspace/context-note.ts there: "What's open and the current folder are context the agent gets
// automatically"), as data, never as the person's words: the file they are looking at ("this file" means it) and the
// others open beside the chat, each by its address; or, with nothing open, that nothing is, so the model never guesses
// at a file. The page gives the open files (page/open-models.ts); the rule for reading the note is in the model's
// standing instructions (open-model.ts), never in the note itself (a small model took an instruction there for the
// person's own words).

/** A file open beside the chat: its address, and whether it's the one shown as the person sent their message. */
export type OpenItem = { address: string; shown?: boolean };
/** At most this many open files are named (the shown one first). */
export const CONTEXT_OPEN_MAX = 8;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** A file's kind, in words, from its name. */
export function kindOf(name: string): string {
  const ext = (/\.([A-Za-z0-9]+)$/.exec(name)?.[1] ?? "").toLowerCase();
  if (/\.board\.json$/i.test(name)) return "whiteboard";
  return ({ tex: "LaTeX document", ipynb: "notebook", md: "Markdown", markdown: "Markdown", pdf: "PDF", png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "SVG image",
    py: "Python", sage: "Sage", m: "MATLAB", mag: "Magma", r: "R", txt: "text", json: "JSON", csv: "CSV", bib: "BibTeX", js: "JavaScript", ts: "TypeScript", sh: "shell script" } as Record<string, string>)[ext] ?? "file";
}

/** The note: "[Sagebrush: …]", the shown file first; with nothing open, says so. Addresses that aren't one plain line
 *  (a control character, over 1,024 characters) are left out. */
export function contextNote(open: OpenItem[]): string {
  const items = open.filter((it) => typeof it.address === "string" && it.address.length > 0 && it.address.length <= 1024 && !CONTROL.test(it.address));
  const seen = new Set<string>();
  let shown = false;
  const list = [...items].sort((a, b) => Number(!!b.shown) - Number(!!a.shown)).filter((it) => !seen.has(it.address) && !!seen.add(it.address)).slice(0, CONTEXT_OPEN_MAX)
    .map((it) => { const s = !!it.shown && !shown; if (s) shown = true; return `- ${s ? "shown (you're looking at this)" : "also open beside this chat"}: ${it.address} (${kindOf(it.address)})`; });
  if (!list.length) return "[Sagebrush: no file open beside this chat.]";
  return [`[Sagebrush: what the person is looking at, and what else is open beside this chat, as they sent this ("this file", "this paper" or "this notebook" means the one shown):`, ...list].join("\n") + "]";
}
