// Addresses in chat as chips (the prototype's, page landing N6b): a `place:/path` (or `sb://place/path#L…`) in a
// message, whose place is one this page knows (a registered Files location's: This browser, Cloud, a machine), is shown
// as a chip: the file's name, its place and its folder, and for a machine whether it's live. Clicking it opens that
// file beside the chat (page/addresses.ts); copying it gives its canonical text. An unknown place stays plain text:
// never guessed. What a message says is untrusted: what's shown is the address as the tools read it (production's
// parser, web/workspace/address.ts, through address-text.ts), and a chip is made of DOM nodes and textContent, never
// of markup from the message.
import { BROWSER_PLACE, format, fromHome, type Address } from "../workspace/address";
import { CLOUD, findAddresses, parseKnown } from "../workspace/address-text";
import { fileIcon, icon } from "../workspace/icons";

export type ChipPlaces = {
  known(place: string): boolean;
  /** a machine's: live or offline; ambiguous: two locations claim it, so it can't be opened; null: always there (Cloud,
   *  this browser) */
  state(a: Address): "live" | "offline" | "ambiguous" | null;
  /** the path of a machine's home folder that `path` is under, to show it with ~ (null: under none known here) */
  home(place: string, path: string): string | null;
  /** the place as a person reads it: "Cloud", "This browser", a machine's name */
  label(place: string): string;
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
// (a message's inline code is code, unless its whole text is an address; a tool row's line, in its summary, may hold one)
const SKIP = "pre, :not(summary) > code, a, .sb-chip, .cut-address, textarea, script, style, .katex, .math, .copy-msg, button";
/** Whether a text may hold an address at all (a quick test before the walk). */
const MAYBE = /:\/|:~/;
/** A place without a live/offline badge: Cloud and this browser. */
const unbadged = (place: string) => place === CLOUD || place === BROWSER_PLACE;

/** A path's folder as shown: ~ for the home folder on a machine. */
export function folderText(a: Address, p: ChipPlaces): string {
  const dir = a.path.replace(/\/[^/]*$/, "") || "/";
  return unbadged(a.place) ? dir : fromHome(dir, p.home(a.place, a.path));
}
/** An address as shown and copied: as the tools write it (~/… under a machine's home, where it's known). */
export function shownAddress(a: Address, p: ChipPlaces): string {
  try { return format(unbadged(a.place) ? a : { ...a, path: fromHome(a.path, p.home(a.place, a.path)) }); } catch { return format(a); }
}
/** …with the file's own name after it, on a chip that has a link's words in the name's place. */
const placeText = (a: Address, p: ChipPlaces, words: boolean) => { const dir = folderText(a, p); return words ? `${dir.replace(/\/$/, "")}/${a.path.split("/").pop()}` : dir; };
/** `written`: the address as the message has it, where that isn't its canonical text: what Find looks in. `words`: a link's. */
export function chipFor(a: Address, p: ChipPlaces, written?: string, words?: string): HTMLElement {
  const c = el("span", "sb-chip");
  const text = shownAddress(a, p);
  c.dataset.addr = text;
  if (written && written !== text) c.dataset.written = written;
  c.setAttribute("role", "link");
  c.tabIndex = 0;
  const name = a.path.split("/").pop() || "/", own = !!words && words !== name;
  if (own) c.dataset.words = "";
  const ic = el("span", "chip-ic");
  ic.append(icon(a.place === CLOUD ? "mine" : fileIcon(name)));
  c.append(ic, el("b", "chip-name", own ? words : name));
  if (a.lines) c.append(el("span", "chip-lines", `:${a.lines[0]}${a.lines[1] !== a.lines[0] ? `-${a.lines[1]}` : ""}`));
  c.append(el("span", "chip-place", p.label(a.place)), el("span", "chip-dir", placeText(a, p, own)));
  if (!unbadged(a.place)) c.append(el("span", "chip-badge"));
  paintChip(c, p);
  return c;
}
function paintChip(c: HTMLElement, p: ChipPlaces) {
  const a = parseKnown(c.dataset.addr ?? "", () => true);
  if (!a) return;
  // (made before its place had said where its home folder is: as it's written now)
  const text = shownAddress(a, p), dir = c.querySelector(".chip-dir");
  if (text !== c.dataset.addr) { c.dataset.written ??= c.dataset.addr!; c.dataset.addr = text; if (dir) dir.textContent = placeText(a, p, c.dataset.words !== undefined); }
  const st = p.state(a), off = st === "offline" || st === "ambiguous";
  c.classList.toggle("offline", off);
  // (this browser's files are "My files" from when My files is on: a chip from before too)
  const place = a.place === BROWSER_PLACE ? c.querySelector(".chip-place") : null;
  if (place) place.textContent = p.label(a.place);
  const b = c.querySelector(".chip-badge");
  if (b) { b.className = `chip-badge ${st === "live" ? "live" : "off"}`; b.textContent = off ? st : ""; }
  c.title = `${c.dataset.addr}${st === "offline" ? ` (${p.label(a.place)} is offline)` : st === "ambiguous" ? " (two places here have this name: rename one)" : ""}: click to open`;
}
/** The path in a Markdown link to a file, read: `/home/me/x.md`, `~/x.md`, or either after a place (`lab:~/x.md`); null: it
 *  isn't one of these, as it is. What a message says is a stranger's: one with "..", a sign that doesn't show, a slash
 *  written as %2F or a backslash names no file. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
export function pathIn(href: string): string | null {
  let at: string;
  try { at = decodeURIComponent(href.trim()); } catch { return null; }
  if (/%(?:2f|5c)/i.test(href) || /[\\]/.test(at) || UNSEEN.test(at) || !/^(?:[a-z0-9-]{2,63}:)?(?:~\/|\/(?!\/))/.test(at)) return null;
  return at.slice(at.indexOf("/")).split("/").some((x) => x === "." || x === "..") ? null : at;
}
/** A link's words on its file's chip: none where they could be taken for another file's name or path. */
export const chipWords = (words: string, name: string): string | undefined => (words === name || /[/\\:~]|\.[\p{L}\p{N}]{1,8}\s*$/u.test(words) || UNSEEN.test(words) ? undefined : words.length > 60 ? `${words.slice(0, 59).trimEnd()}…` : words);
/** A Markdown link that isn't the web's, as the page's Markdown draws it: its words, with no address of the web's, till
 *  page/addresses.ts makes them a file's chip, or leaves them words. null: any other. `text`: escaped already. */
export function fileLinkHtml(href: string, text: string): string | null {
  const at = href.trim();
  if (!at || /^(?:[#?]|[/\\]{2})/.test(at) || (/^[a-z][\w+.-]*:/i.test(at) && !pathIn(at))) return null;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return `<span class="file-at" data-path="${esc(at)}">${text.trim() || esc(at)}</span>`;
}
/** Every chip under `root` repainted (a place came or went). */
export function paintChips(root: ParentNode, p: ChipPlaces) { for (const c of root.querySelectorAll<HTMLElement>(".sb-chip")) paintChip(c, p); }

/** A tool row's line is cut at one of these lengths: an address that ends there may be the beginning of a longer one. */
const CUTS = new Set([120, 160, 200, 300]);
/** Whether a tool row's line, or what came of it (after its arrow), may be cut at its end. */
const cutLine = (s: string) => CUTS.has(s.length) || [...s.matchAll(/ → /g)].some((m) => CUTS.has(s.length - m.index - 3));
/** Whether an address that ends at `end` of a tool row's line `s` may be cut short (its last dot isn't read as its own). */
const maybeCut = (s: string, end: number) => /(?:…|\.\.\.)$/.test(s.slice(0, end)) || /^[.,;:!?'"\]})>]*\s*(?:…|\.\.\.)/.test(s.slice(end)) || (/^[.,;:!?'"\]})>]*\s*$/.test(s.slice(end)) && cutLine(s));
/** A tool row's line as it was written, up to `to` (none: all of it): the chips made in it are no longer than their text. */
function rowText(row: Element, to?: Node): string {
  let s = "";
  for (const n of row.childNodes) { if (n === to) break; s += n instanceof HTMLElement && n.matches(".sb-chip") ? n.dataset.written ?? n.dataset.addr ?? "" : n.textContent; }
  return s;
}
/** What follows a text up to white space, where the page draws it apart: bold, a link, a formula. Not past the end of
 *  something with one word in it, as the address is all of that; but for emphasis that goes on in the same word
 *  (**a**b**.md** may be one name, a**b**.md, in bold). */
function goesOn(t: Text): string {
  let s = "", n: Node = t, left = "", again = false;
  const said = () => (left && !again ? "" : s);
  for (;;) {
    while (!n.nextSibling) {
      const e = n.parentElement;
      if (!e?.matches(INLINE)) return said();
      if (!left && /^\S*$/.test(e.textContent ?? "")) { if (!e.matches("em, strong, b, i, del, s")) return s; left = e.nodeName; }
      n = e;
    }
    n = n.nextSibling;
    if (n instanceof Element && !n.matches(INLINE)) return left ? said() : n.matches(".math, .katex, .sb-chip, img, code") ? `${s}x` : s;
    const all = n.textContent ?? "", [word] = /^\S*/.exec(all)!;
    if (left) {
      // (the next one of a list in bold)
      if (n instanceof Element && (n.querySelector(".sb-chip") || /^(?:sb:\/\/|[a-z0-9-]{2,63}:[/~])/i.test(word))) return said();
      again ||= n.nodeName === left || (n instanceof Text && (/^(?:DEL|S)$/.test(left) ? /~/ : /[*_]/).test(word));
    }
    s += word;
    // (what closes the address, or goes on with it, is soon there: a word in many parts isn't read to its end for each)
    if (word.length < all.length || s.length > 500) return said();
  }
}
const INLINE = "em, strong, b, i, u, s, del, ins, sub, sup, mark, a, span:not(.math, .katex, .sb-chip)";
/** The addresses in a text of the page. */
function addressesIn(t: Text, p: ChipPlaces) {
  const hits = findAddresses(t.nodeValue ?? "", p.known, goesOn(t)), code = hits.length && t.parentElement?.closest("summary") ? t.parentElement.closest("code") : null;
  if (!code) return hits;
  const line = rowText(code), at = rowText(code, t).length;
  // (one that is an address all through, and cut: never the part of it before a space)
  return parseKnown(line, p.known) ? [] : hits.filter((h) => !maybeCut(line, at + h.end));
}

/** The addresses in `root`'s text made chips: in its text, and an inline code whose whole text is one (not in a code
 *  block, a link, or a chip). Run again over the same nodes, it changes nothing more. */
export function chipify(root: ParentNode, p: ChipPlaces) {
  for (const code of [...root.querySelectorAll("code")]) {
    if (code.closest("pre, a, .sb-chip")) continue;
    const s = code.textContent ?? "", a = parseKnown(s, p.known);
    if (a && !(code.closest("summary") && (maybeCut(s, s.length) || /(?:…|\.\.\.) → /.test(s)))) code.replaceWith(chipFor(a, p, s));
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest(SKIP) || !MAYBE.test(n.nodeValue ?? "") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
  for (const t of texts) {
    const s = t.nodeValue ?? "", hits = addressesIn(t, p);
    if (!hits.length) continue;
    const frag = document.createDocumentFragment();
    let at = 0;
    for (const h of hits) { frag.append(s.slice(at, h.start), chipFor(h.addr, p, s.slice(h.start, h.end))); at = h.end; }
    frag.append(s.slice(at));
    t.replaceWith(frag);
  }
}
/** In a line across the chat (what woke its agent): an address in quotation marks made a chip, which stands for them too.
 *  One cut short ("…") isn't one. */
export function chipQuoted(line: Element, p: ChipPlaces) {
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (MAYBE.test(n.nodeValue ?? "")) texts.push(n as Text);
  for (const t of texts) {
    const s = t.nodeValue ?? "", frag = document.createDocumentFragment();
    let at = 0;
    for (const m of s.matchAll(/"(?:[^"\\]|\\.)*(?:"|$)/g)) {
      let text = "";
      try { text = JSON.parse(m[0]); } catch {}
      const a = text.endsWith("…") ? null : parseKnown(text, p.known);
      // A wake summary may end inside the quotation. Keep the whole fragment out of the plain-text scan too.
      if (!a && !m[0].includes("…")) continue;
      frag.append(s.slice(at, m.index), a ? chipFor(a, p, text) : el("span", "cut-address", m[0]));
      at = m.index + m[0].length;
    }
    if (!at) continue;
    frag.append(s.slice(at));
    t.replaceWith(frag);
  }
}
/** The page's Markdown renderer's HTML (already its own, sanitised) with its addresses as chips: the composer's blocks.
 *  Worked on in an inert template (nothing in it loads or runs), the chips made as DOM, then written out again. */
export function chipHtml(html: string, p: ChipPlaces): string {
  if (!MAYBE.test(html)) return html;
  const t = document.createElement("template");
  t.innerHTML = html;
  chipify(t.content, p);
  return t.innerHTML;
}
/** Whether a text of the highlighter's is an inline code's: between its two runs of backticks. */
function inlineCode(t: Text): boolean {
  const e = t.parentElement, a = e?.previousSibling?.textContent ?? "";
  return !!e?.matches(".hs") && /^`+$/.test(a) && e.nextSibling?.textContent === a;
}
/** An inline code's text as one address, the whole of it (its spaces at the ends aside), as chipify reads it. */
function wholeAddress(s: string, p: ChipPlaces): { start: number; end: number }[] {
  const start = s.length - s.trimStart().length;
  return parseKnown(s, p.known) ? [{ start, end: start + s.trim().length }] : [];
}
/** The composer's text being written (its highlighting: escaped HTML of the text): each whole address in a run of plain
 *  text marked, so it shows as one as it's typed. As DOM: the highlighter's HTML read in an inert template, its text
 *  nodes split around each address and the address put in a span by its textContent; written out again, every
 *  character of the text exactly as it was (the highlighted copy lies under the field, letter for letter). */
export function markAddresses(escaped: string, p: ChipPlaces): string {
  if (!MAYBE.test(escaped)) return escaped;
  const t = document.createElement("template");
  t.innerHTML = escaped;
  const walker = document.createTreeWalker(t.content, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (MAYBE.test(n.nodeValue ?? "")) texts.push(n as Text);
  let marked = false;
  for (const node of texts) {
    const s = node.nodeValue ?? "", hits = inlineCode(node) ? wholeAddress(s, p) : addressesIn(node, p);
    if (!hits.length) continue;
    marked = true;
    const frag = document.createDocumentFragment();
    let at = 0;
    for (const h of hits) { frag.append(s.slice(at, h.start), el("span", "addr-hl", s.slice(h.start, h.end))); at = h.end; }
    frag.append(s.slice(at));
    node.replaceWith(frag);
  }
  return marked ? t.innerHTML : escaped;
}
const MATH = ".math[data-tex]";
const elementAt = (n: Node) => (n instanceof Element ? n : n.parentElement);
/** A formula's TeX in its dollars; as \(...\) where dollars beside what is around it wouldn't be read as math. */
function texOf(m: HTMLElement): string {
  const tex = m.dataset.tex ?? "";
  if (m.classList.contains("display")) return `$$${tex}$$`;
  const beside = (n: Node | null, last: boolean) => (n instanceof Element && n.matches(MATH) ? "$" : (last ? n?.textContent?.slice(-1) : n?.textContent?.[0]) ?? "");
  return tex.includes("$") || /[\w$\\]/.test(beside(m.previousSibling, true)) || /[\w$]/.test(beside(m.nextSibling, false)) ? `\\(${tex}\\)` : `$${tex}$`;
}
/** The selection without a formula or an address at either end of it that nothing is selected of, and with the whole of
 *  one that something is; and its formulas. */
export function withFormulas(was: Range): { range: Range; math: HTMLElement[] } {
  const r = was.cloneRange(), WHOLE = `${MATH}, .sb-chip`, from = elementAt(r.startContainer)?.closest(WHOLE), to = elementAt(r.endContainer)?.closest(WHOLE);
  const some = (m: Element) => { const x = document.createRange(); x.selectNodeContents(m); if (m === from) x.setStart(was.startContainer, was.startOffset); if (m === to) x.setEnd(was.endContainer, was.endOffset); return x.toString() !== ""; };
  const start = !!from && some(from), end = !!to && some(to);
  if (from) if (start) r.setStartBefore(from); else r.setStartAfter(from);
  if (to && (to !== from || end)) if (end) r.setEndAfter(to); else r.setEndBefore(to);
  return { range: r, math: r.collapsed ? [] : [...(elementAt(r.commonAncestorContainer)?.querySelectorAll<HTMLElement>(MATH) ?? [])].filter((m) => r.intersectsNode(m)) };
}
/** Copying a selection with chips or formulas in it: each chip as its canonical text; each formula, whole if any of it is
 *  selected, as its TeX once (what's drawn has it twice, sign by sign). */
export function installChipCopy() {
  document.addEventListener("copy", (e) => {
    const s = getSelection();
    putBack?.(); // (copied again at once: the message as it is drawn, not what stood in for the last copy)
    if (e.defaultPrevented || !s || s.isCollapsed || !e.clipboardData) return;
    const r = s.getRangeAt(0);
    const whole = elementAt(r.commonAncestorContainer)?.closest<HTMLElement>(".sb-chip");
    if (whole) { e.preventDefault(); e.clipboardData.setData("text/plain", whole.dataset.addr ?? ""); return; }
    const { range, math } = withFormulas(r);
    if (math.length) return copyDrawn(s, range, math);
    const frag = range.cloneContents();
    const chips = frag.querySelectorAll<HTMLElement>(".sb-chip");
    if (!chips.length) return;
    for (const c of chips) c.replaceWith(c.dataset.addr ?? "");
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;left:-9999px;top:0;white-space:pre-wrap";
    box.append(frag);
    document.body.append(box);
    const text = box.innerText;
    box.remove();
    e.preventDefault();
    e.clipboardData.setData("text/plain", text);
  });
}
let putBack: (() => void) | null = null;
/** The browser's own copy, as text and as HTML, with the formulas and chips as their text for the moment it takes: the
 *  words, blanks, bold and lists around them are as in any other copy. */
function copyDrawn(s: Selection, range: Range, math: HTMLElement[]) {
  const { anchorNode, anchorOffset, focusNode, focusOffset } = s;
  const chips = [...(elementAt(range.commonAncestorContainer)?.querySelectorAll<HTMLElement>(".sb-chip") ?? [])].filter((c) => range.intersectsNode(c));
  const texts = [...math.map((m) => [m, texOf(m)] as const), ...chips.map((c) => [c, c.dataset.addr ?? ""] as const)];
  const drawn = texts.map(([e, text]) => {
    const as = el("span", "", text), was = [...e.childNodes], style = e.getAttribute("style");
    as.style.whiteSpace = "pre"; // (a line's end in TeX ends a comment there)
    e.replaceChildren(as);
    if (e.classList.contains("sb-chip")) e.style.display = "inline"; // (a box of its own is copied as a line)
    return { e, as, was, style };
  });
  s.removeAllRanges(); s.addRange(range);
  const at = s.getRangeAt(0).cloneRange();
  const back = putBack = () => {
    if (putBack !== back) return;
    putBack = null;
    const same = s.rangeCount > 0 && s.getRangeAt(0).compareBoundaryPoints(Range.START_TO_START, at) === 0 && s.getRangeAt(0).compareBoundaryPoints(Range.END_TO_END, at) === 0;
    // (another selection by now, an end of it in one of these: with the whole of it, or without what nothing is selected of)
    const now = !same && s.rangeCount && !s.isCollapsed ? s.getRangeAt(0) : null, forward = !!now && s.anchorNode === now.startContainer && s.anchorOffset === now.startOffset;
    const end = (n: Node, i: number, first: boolean): [Node, number] | null => {
      const e = drawn.find((d) => d.e.contains(n))?.e, all = n.nodeType === Node.TEXT_NODE ? n.textContent!.length : n.childNodes.length;
      return e?.parentNode ? [e.parentNode, [...e.parentNode.childNodes].indexOf(e) + (first === (first ? i < all : i > 0) ? 0 : 1)] : null;
    };
    const a = now && end(s.anchorNode!, s.anchorOffset, forward), f = now && end(s.focusNode!, s.focusOffset, !forward), to = [a ?? [s.anchorNode, s.anchorOffset], f ?? [s.focusNode, s.focusOffset]] as [Node, number][];
    for (const { e, as, was, style } of drawn) if (as.parentNode === e) { e.replaceChildren(...was); if (style === null) e.removeAttribute("style"); else e.setAttribute("style", style); }
    // (the selection as the person made it, unless it's another by now)
    if (same && anchorNode?.isConnected && focusNode?.isConnected) s.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
    else if (a || f) s.setBaseAndExtent(...to[0]!, ...to[1]!);
  };
  setTimeout(back);
}
