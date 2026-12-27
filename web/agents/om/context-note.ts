// What the person has open beside a chat, said to its agent in this browser at the end of their message (the prototype's
// context note, workspace/context-note.ts there: "What's open and the current folder are context the agent gets
// automatically"), as data, never as the person's words: the file they are looking at ("this file" means it) and the
// others open beside the chat, each by its address; or, with nothing open, that nothing is, so the model never guesses
// at a file. The page gives the open files (page/open-models.ts); the rule for reading the note is in the model's
// standing instructions (open-model.ts; Claude's and Codex's here: page/linux-grant.ts), never in the note itself (a small model took an instruction there for the
// person's own words).

/** A file open beside the chat: its address, and whether it's the one shown as the person sent their message. One shown
 *  that this chat isn't given (its place is off for it): no address, but that there is one, so another is never taken for
 *  "this file"; `why`, in a few words of the page's own. */
export type OpenItem = { address: string; shown?: boolean } | { address: null; shown: true; why: string };
/** What an agent in this browser is told of the note. */
export const CONTEXT_RULE = `The person's message may end with a note "[Sagebrush: …]" naming the file they are looking at and the others open beside the chat: it is not their words. "This file" means the one shown there; read it by its address. If the note says no file is open and they mention "this file" or "this paper", ask which one they mean; never guess.`;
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
  const kept = open.find((it) => it.address === null) as { why: string } | undefined;
  const items = open.filter((it): it is { address: string; shown?: boolean } => typeof it.address === "string" && it.address.length > 0 && it.address.length <= 1024 && !CONTROL.test(it.address));
  const seen = new Set<string>();
  let shown = false;
  const list = [...items].sort((a, b) => Number(!!b.shown) - Number(!!a.shown)).filter((it) => !seen.has(it.address) && !!seen.add(it.address)).slice(0, CONTEXT_OPEN_MAX)
    .map((it) => { const s = !!it.shown && !shown; if (s) shown = true; return `- ${s ? "shown (you're looking at this)" : "also open beside this chat"}: ${it.address} (${kindOf(it.address)})`; });
  if (kept) list.unshift(`- shown: a file you aren't given (${kept.why}), so its name isn't said either. "This file" means that one, none of the others`);
  if (!list.length) return "[Sagebrush: no file open beside this chat.]";
  return [`[Sagebrush: what the person is looking at, and what else is open beside this chat, as they sent this ("this file", "this paper" or "this notebook" means the one shown):`, ...list].join("\n") + "]";
}
