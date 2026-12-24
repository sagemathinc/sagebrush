// What a board's items hold, kind by kind (doc.ts DocNode), for a file made of the board (export.ts): the texts they show
// as Markdown, their pictures, and whether any of them has code to run.  Each field is read as board.ts and mount.ts show
// it.  test-shown.mjs has every kind and field of the format in its list, so a new one is put there and, if it is shown or
// run, here.

import { ASK_LIMITS } from "./ask";
import { askOptions, decideLabel, pageCount, pageView, type BoardDoc, type DocAsk, type DocNode } from "./doc";

/** Whether a reader's own text is shown typeset under its field: it has math in it, and is no longer than one may be. */
export const typesetAnswer = (s: unknown): s is string => typeof s === "string" && s.length <= ASK_LIMITS.text && /\$[^$]+\$/.test(s);

/** Whether a text question is answered in a field of several lines. */
export const severalLines = (a: DocAsk) => (a.lines ?? 1) > 1;
/** A text question's answer as its field holds it: one of a single line has no line breaks. */
export const answerField = (a: DocAsk) => (typeof a.answer !== "string" ? "" : severalLines(a) ? a.answer : a.answer.replace(/[\r\n]/g, ""));

export interface Shown {
  /** the texts shown as Markdown, on every page, drawn yet or not (a hint as its question shows it) */
  texts: string[];
  /** the names of its notes' pictures (a page's background shows only a picture the board carries) */
  pictures: Set<string>;
  /** whether an item has code: a note's own, or a question's check (its computed hints run with it) */
  code: boolean;
}

export function shownIn(doc: BoardDoc): Shown {
  const out: Shown = { texts: [], pictures: new Set(), code: false };
  const md = (...texts: (string | undefined)[]) => { for (const s of texts) if (s) out.texts.push(s); };
  const item = (n: DocNode): void => {
    switch (n.kind) {
      case "group": md(n.text); (n.children ?? []).forEach(item); return;
      case "ink": case "sticker": return;
      case "ask":
        md(n.text, n.detail);
        if (n.input === "check" || n.input === "radio" || n.input === "choice") md(...askOptions(n).map((o) => o.label));
        for (const s of [n.input === "text" ? answerField(n) : undefined, n.note]) if (typesetAnswer(s)) md(s);
        md(...(n.decide ?? []).map(decideLabel));
        if (n.check === undefined) return;
        out.code = true;
        for (const h of (n.hints ?? []).slice(0, ASK_LIMITS.hints)) if (typeof h === "string") md(`**Hint 1.** ${h}`);
        return;
      default:
        // (a note; its outputs are shown as a cell's are, a stream's text as text)
        n satisfies { kind?: "note" };
        md(n.text, n.detail);
        if (n.image) out.pictures.add(n.image);
        if (n.code !== undefined) out.code = true;
    }
  };
  // (each page as it is shown: of a board with pages, the document's own items are on none)
  for (let i = 0; i < pageCount(doc); i++) {
    const p = pageView(doc, i);
    md(p.intro, ...(p.steps ?? []).map((s) => s.say));
    (p.nodes ?? []).forEach(item);
  }
  return out;
}
