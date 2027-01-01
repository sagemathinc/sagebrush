// Text selected in an agent's answer, quoted in the message box (the pilot's selection bar, pilot/selection.ts, with its
// one button): a small Quote beside the selection; pressed, the selected text goes as a Markdown quote, "> " before every
// line, to the end of what's being written, and the caret after it. Bold, code, lists, tables, links and formulas stay
// Markdown (mdedit/from-html.ts reads the page's own HTML back), an address is its text. Nothing is sent, and nothing is
// fetched. Chat and Turns alike: an answer is a .msg in both.
import { fromHtml } from "../mdedit/from-html";
import { withFormulas } from "./chips";

const ANSWER = ".turn .msg";
/** how far below the selection: on a touch screen its handles are there */
const GAP = 2, TOUCH_GAP = 30;
const elementAt = (n: Node) => (n instanceof Element ? n : n.parentElement);

/** Markdown as a quote: each line of it, a blank one too. */
export const quoted = (md: string) => md.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");

// (the copy is made in a document of its own that loads nothing: a picture copied in the page's is fetched again)
const inert = () => document.implementation.createHTMLDocument("");
/** A copy in `doc` of what a range holds, as cloneContents has it. */
function copied(part: Range, doc: Document): DocumentFragment {
  const { startContainer: a, startOffset, endContainer: b, endOffset, commonAncestorContainer: root } = part, out = doc.createDocumentFragment();
  const copy = (n: Node, into: Node) => {
    if (!part.intersectsNode(n)) return;
    if (n.nodeType === Node.TEXT_NODE) { const t = n.nodeValue!; into.appendChild(doc.createTextNode(t.slice(n === a ? startOffset : 0, n === b ? endOffset : t.length))); return; }
    if (!(n instanceof Element)) return;
    const c = doc.importNode(n, false);
    for (const x of n.childNodes) copy(x, c);
    into.appendChild(c);
  };
  if (root instanceof Element) for (const x of root.childNodes) copy(x, out); else copy(root, out);
  return out;
}

/** What a part of an answer is in, put around a copy of it: the bold or the code it's cut out of, the list or the table
 *  that its items or rows are of. */
function inWhatItWas(part: Range, answer: Element, doc: Document): DocumentFragment {
  let f = copied(part, doc), whole = true;
  for (let e = elementAt(part.commonAncestorContainer); e && e !== answer; e = e.parentElement) {
    const list = /^(UL|OL|TABLE|THEAD|TBODY|TR|BLOCKQUOTE)$/.test(e.tagName);
    if (!list) whole = false;
    if (!/^(STRONG|B|EM|I|DEL|S|CODE|A|PRE)$/.test(e.tagName) && !(list && whole)) continue;
    const c = doc.importNode(e, false);
    if (e.tagName === "OL") {
      const first = [...e.children].findIndex((li) => part.intersectsNode(li));
      c.setAttribute("start", String(Number(e.getAttribute("start") ?? 1) + Math.max(0, first)));
    }
    c.append(f);
    f = doc.createDocumentFragment();
    f.append(c);
  }
  return f;
}

/** The Markdown of what's selected of the agent's answers; "": nothing is. It begins in one of them, or nothing is quoted. */
export function markdownOf(sel: Selection | null): string {
  if (!sel?.rangeCount || sel.isCollapsed) return "";
  const r = sel.getRangeAt(0), root = elementAt(r.commonAncestorContainer), one = root?.closest(ANSWER);
  if (!root || root.closest("dialog, #editor") || !elementAt(r.startContainer)?.closest(ANSWER)) return "";
  const parts = (one ? [one] : [...root.querySelectorAll(ANSWER)].filter((m) => r.intersectsNode(m))).map((m) => {
    const its = document.createRange();
    its.selectNodeContents(m);
    if (its.compareBoundaryPoints(Range.START_TO_START, r) < 0) its.setStart(r.startContainer, r.startOffset);
    if (its.compareBoundaryPoints(Range.END_TO_END, r) > 0) its.setEnd(r.endContainer, r.endOffset);
    const doc = inert(), box = doc.createElement("div");
    box.append(inWhatItWas(withFormulas(its).range, m, doc));
    for (const c of box.querySelectorAll<HTMLElement>(".sb-chip")) c.replaceWith(Object.assign(doc.createElement("code"), { textContent: c.dataset.addr ?? "" }));
    for (const c of box.querySelectorAll<HTMLElement>("code[data-lang]")) c.className = `language-${c.dataset.lang}`;
    return fromHtml(box.innerHTML, true);
  });
  return parts.filter(Boolean).join("\n\n");
}

/** Once, on the page. `put`: the quote to the end of the draft, the caret after it. */
export function mountQuote(put: (md: string) => void) {
  const b = Object.assign(document.createElement("button"), { type: "button", id: "quote-sel", textContent: "Quote", hidden: true });
  document.body.append(b);
  let down = false, pressing = false, md = "", timer: ReturnType<typeof setTimeout> | undefined;
  const hide = () => { clearTimeout(timer); b.hidden = true; md = ""; };
  /** Under the selection, at the left edge of its last line: or above where there's no room (on a touch screen the system's menu is there:
   *  then over its last line). Not where the selection has been scrolled out of sight. */
  const place = () => {
    const sel = getSelection(), rects = sel?.rangeCount ? [...sel.getRangeAt(0).getClientRects()].filter((x) => x.width && x.height) : [];
    const log = elementAt(sel?.anchorNode ?? document.body)?.closest("#log")?.getBoundingClientRect();
    const low = Math.min(innerHeight, log?.bottom ?? innerHeight), high = Math.max(0, log?.top ?? 0);
    const seen = rects.filter((x) => x.bottom > high && x.top < low), last = seen.at(-1);
    if (!last) { b.hidden = true; return; }
    b.hidden = false;
    const touch = matchMedia("(pointer: coarse)").matches, h = b.offsetHeight, below = last.bottom + (touch ? TOUCH_GAP : GAP);
    const top = below + h <= low - 4 ? below : touch ? low - h - 4 : Math.min(...seen.map((x) => x.top)) - h - GAP;
    b.style.top = `${Math.round(Math.max(high + 4, Math.min(top, low - h - 4)))}px`;
    b.style.left = `${Math.round(Math.max(4, Math.min(innerWidth - b.offsetWidth - 4, Math.min(...seen.filter((x) => x.bottom > last.top && x.top < last.bottom).map((x) => x.left)))))}px`;
  };
  const look = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (down || pressing) return;
      md = markdownOf(getSelection());
      if (md) place(); else hide();
    }, 150);
  };
  document.addEventListener("selectionchange", () => {
    if (pressing) return;
    if (getSelection()?.isCollapsed !== false) hide(); else look();
  });
  // (while the mouse is down the selection still changes; a press elsewhere takes the button away)
  document.addEventListener("pointerdown", (e) => { if (e.target === b) return; down = e.pointerType === "mouse"; hide(); }, true);
  for (const t of ["pointerup", "pointercancel"]) document.addEventListener(t, (e) => { if (e.target === b) return; down = false; look(); }, true);
  // (the selection may go as the button is pressed, on a phone: what it had is kept till the press is done)
  b.addEventListener("pointerdown", () => { pressing = true; setTimeout(() => { pressing = false; }, 1000); });
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", () => {
    const text = md;
    pressing = false;
    hide();
    getSelection()?.removeAllRanges();
    if (text) put(quoted(text));
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || b.hidden) return;
    e.preventDefault(); e.stopPropagation();
    hide();
  }, true);
  for (const t of ["scroll", "resize"]) addEventListener(t, () => { if (md) place(); }, { capture: true, passive: true });
}
