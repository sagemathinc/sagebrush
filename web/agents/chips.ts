// Addresses in chat as chips (the prototype's, page landing N6b): a `place:/path` (or `sb://place/path#L…`) in a
// message, whose place is one this page knows (a registered Files location's: This browser, Cloud, a machine), is shown
// as a chip: the file's name, its place and its folder, and for a machine whether it's live. Clicking it opens that
// file beside the chat (page/addresses.ts); copying it gives its canonical text. An unknown place stays plain text:
// never guessed. What a message says is untrusted: what's shown is the address as the tools read it (production's
// parser, web/workspace/address.ts, through address-text.ts), and a chip is made of DOM nodes and textContent, never
// of markup from the message.
import { BROWSER_PLACE, format, type Address } from "../workspace/address";
import { CLOUD, findAddresses, parseKnown } from "../workspace/address-text";

export type ChipPlaces = {
  known(place: string): boolean;
  /** a machine's: live or offline; ambiguous: two locations claim it, so it can't be opened; null: always there (Cloud,
   *  this browser) */
  state(a: Address): "live" | "offline" | "ambiguous" | null;
  /** a machine's home folder, to show its paths with ~ (null: not known here) */
  home(place: string): string | null;
  /** the place as a person reads it: "Cloud", "This browser", a machine's name */
  label(place: string): string;
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
// (a message's inline code is code, unless its whole text is an address; a tool row's line, in its summary, may hold one)
const SKIP = "pre, :not(summary) > code, a, .sb-chip, textarea, script, style, .katex, .math, .copy-msg, button";
/** Whether a text may hold an address at all (a quick test before the walk). */
const MAYBE = /:\/|:~/;
/** A place without a live/offline badge: Cloud and this browser. */
const unbadged = (place: string) => place === CLOUD || place === BROWSER_PLACE;

/** A path's folder as shown: ~ for the home folder on a machine. */
export function folderText(a: Address, p: ChipPlaces): string {
  const dir = a.path.replace(/\/[^/]*$/, "") || "/", home = unbadged(a.place) ? null : p.home(a.place);
  return home && (dir === home || dir.startsWith(home + "/")) ? "~" + dir.slice(home.length) : dir;
}
/** An address as shown and copied: as the tools write it (~/… under a machine's home, where it's known). */
export function shownAddress(a: Address, p: ChipPlaces): string {
  try { return format(a, unbadged(a.place) ? null : p.home(a.place)); } catch { return format(a); }
}
/** `written`: the address as the message has it, where that isn't its canonical text: what Find looks in. */
export function chipFor(a: Address, p: ChipPlaces, written?: string): HTMLElement {
  const c = el("span", "sb-chip");
  const text = shownAddress(a, p);
  c.dataset.addr = text;
  if (written && written !== text) c.dataset.written = written;
  c.setAttribute("role", "link");
  c.tabIndex = 0;
  const name = a.path.split("/").pop() || "/";
  c.append(el("span", "chip-ic", a.place === CLOUD ? "☁" : /\.ipynb$/i.test(name) ? "📓" : "📄"), el("b", "chip-name", name));
  if (a.lines) c.append(el("span", "chip-lines", `:${a.lines[0]}${a.lines[1] !== a.lines[0] ? `-${a.lines[1]}` : ""}`));
  c.append(el("span", "chip-place", p.label(a.place)), el("span", "chip-dir", folderText(a, p)));
  if (!unbadged(a.place)) c.append(el("span", "chip-badge"));
  paintChip(c, p);
  return c;
}
function paintChip(c: HTMLElement, p: ChipPlaces) {
  const a = parseKnown(c.dataset.addr ?? "", () => true);
  if (!a) return;
  const st = p.state(a), off = st === "offline" || st === "ambiguous";
  c.classList.toggle("offline", off);
  const b = c.querySelector(".chip-badge");
  if (b) { b.className = `chip-badge ${st === "live" ? "live" : "off"}`; b.textContent = off ? st : ""; }
  c.title = `${c.dataset.addr}${st === "offline" ? ` (${p.label(a.place)} is offline)` : st === "ambiguous" ? " (two places here have this name: rename one)" : ""}: click to open`;
}
/** Every chip under `root` repainted (a place came or went). */
export function paintChips(root: ParentNode, p: ChipPlaces) { for (const c of root.querySelectorAll<HTMLElement>(".sb-chip")) paintChip(c, p); }

/** The addresses in `root`'s text made chips: in its text, and an inline code whose whole text is one (not in a code
 *  block, a link, or a chip). Run again over the same nodes, it changes nothing more. */
export function chipify(root: ParentNode, p: ChipPlaces) {
  for (const code of [...root.querySelectorAll("code")]) {
    if (code.closest("pre, a, .sb-chip")) continue;
    const s = code.textContent ?? "", a = parseKnown(s, p.known);
    if (a) code.replaceWith(chipFor(a, p, s));
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest(SKIP) || !MAYBE.test(n.nodeValue ?? "") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
  for (const t of texts) {
    const s = t.nodeValue ?? "", hits = findAddresses(s, p.known);
    if (!hits.length) continue;
    const frag = document.createDocumentFragment();
    let at = 0;
    for (const h of hits) { frag.append(s.slice(at, h.start), chipFor(h.addr, p, s.slice(h.start, h.end))); at = h.end; }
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
    const s = node.nodeValue ?? "", hits = inlineCode(node) ? wholeAddress(s, p) : findAddresses(s, p.known);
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
/** Copying a selection with chips or formulas in it: each chip as its canonical text, and each formula, whole if any of
 *  it is selected, as its TeX once ($...$; what's drawn has it twice, sign by sign). */
export function installChipCopy() {
  document.addEventListener("copy", (e) => {
    const s = getSelection();
    if (e.defaultPrevented || !s || s.isCollapsed || !e.clipboardData) return;
    const r = s.getRangeAt(0).cloneRange();
    const elAt = (n: Node) => (n instanceof Element ? n : n.parentElement);
    const whole = elAt(r.commonAncestorContainer)?.closest<HTMLElement>(".sb-chip");
    if (whole) { e.preventDefault(); e.clipboardData.setData("text/plain", whole.dataset.addr ?? ""); return; }
    const MATH = ".math[data-tex]", from = elAt(r.startContainer)?.closest(MATH), to = elAt(r.endContainer)?.closest(MATH);
    if (from) r.setStartBefore(from);
    if (to) r.setEndAfter(to);
    const frag = r.cloneContents();
    const chips = frag.querySelectorAll<HTMLElement>(".sb-chip"), math = frag.querySelectorAll<HTMLElement>(MATH);
    if (!chips.length && !math.length) return;
    for (const c of chips) c.replaceWith(c.dataset.addr ?? "");
    for (const m of math) { const d = m.classList.contains("display") ? "$$" : "$"; m.textContent = d + m.dataset.tex + d; }
    const box = document.createElement("div");
    // (the line ends of the source are blanks here if they are where it's shown)
    box.style.cssText = `position:fixed;left:-9999px;top:0;white-space:${math.length ? getComputedStyle(elAt(r.commonAncestorContainer)!).whiteSpace : "pre-wrap"}`;
    box.append(frag);
    // (as HTML too, for programs that take bold and lists: the formulas as their TeX there)
    if (math.length && !chips.length) e.clipboardData.setData("text/html", box.innerHTML);
    document.body.append(box);
    const text = box.innerText;
    box.remove();
    e.preventDefault();
    e.clipboardData.setData("text/plain", text);
  });
}
