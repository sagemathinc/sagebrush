// Selected rendered Markdown, copied and quoted as Markdown (William, Nov 30: "I use this feature dozens of times a
// day"): select text in an agent's message, a turn, a question or an artifact, and a small bar offers Reply, Quote
// and Copy. Copy (and the browser's own copy) puts the selection's Markdown on the clipboard as text, with its HTML for
// apps that take formatting; Quote puts it into the agent's composer as a "> " quote; Reply does that and leaves the
// cursor under it. Pasting formatted text (from here or any page) into a composer gives Markdown (editor.ts).
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** HTML (a fragment of rendered Markdown, or anything pasted) back to Markdown */
export function htmlToMarkdown(root: Node): string {
  // (whitespace between blocks leaves blank-looking lines: they go before the blank lines are collapsed)
  const out = walk(root, { list: [] }).replace(/^[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  return out;
}
// (a node's children as a fragment of copies: walked again without touching the page or parsing any HTML)
const fragmentOf = (el: Element) => { const f = document.createDocumentFragment(); for (const k of Array.from(el.childNodes)) f.append(k.cloneNode(true)); return f; };
type Ctx = { list: ("ul" | "ol")[]; n?: number[] };
function walk(node: Node, c: Ctx): string {
  if (node.nodeType === 3) return (node.textContent ?? "").replace(/\s+/g, " ");
  if (node.nodeType !== 1 && node.nodeType !== 11) return "";
  const el = node as Element, tag = node.nodeType === 11 ? "" : el.tagName.toLowerCase();
  const kids = () => Array.from(node.childNodes).map((k) => walk(k, c)).join("");
  if (el.nodeType === 1 && (el.getAttribute?.("aria-hidden") === "true" || (el as HTMLElement).hidden)) return "";
  switch (tag) {
    case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": return `\n\n${"#".repeat(Number(tag[1]))} ${kids().trim()}\n\n`;
    case "p": case "div": case "section": { const k = kids(); return k.trim() ? `\n\n${k.trim()}\n\n` : ""; }
    case "br": return "  \n";
    case "hr": return "\n\n---\n\n";
    case "strong": case "b": { const k = kids().trim(); return k ? `**${k}**` : ""; }
    case "em": case "i": { const k = kids().trim(); return k ? `*${k}*` : ""; }
    case "del": case "s": { const k = kids().trim(); return k ? `~~${k}~~` : ""; }
    case "code": return el.closest("pre") ? (el.textContent ?? "") : `\`${el.textContent ?? ""}\``;
    case "pre": { const code = el.querySelector("code"), lang = code?.getAttribute("data-lang") ?? (code?.className.match(/language-(\S+)/)?.[1] ?? ""); return `\n\n\`\`\`${lang}\n${(el.textContent ?? "").replace(/\n$/, "")}\n\`\`\`\n\n`; }
    case "a": { const k = kids().trim(), h = el.getAttribute("href") ?? ""; return h && !h.startsWith("#") && k ? `[${k}](${h})` : k; }
    case "img": { const src = el.getAttribute("src") ?? ""; return src ? `![${el.getAttribute("alt") ?? ""}](${src})` : ""; }
    case "blockquote": return `\n\n${htmlToMarkdown(fragmentOf(el)).split("\n").map((l) => `> ${l}`).join("\n")}\n\n`;
    case "ul": case "ol": {
      const inner: Ctx = { list: [...c.list, tag], n: [...(c.n ?? []), Number(el.getAttribute("start") ?? 1) - 1] };
      return `\n\n${Array.from(el.children).filter((x) => x.tagName === "LI").map((li) => walk(li, inner)).join("")}\n\n`;
    }
    case "li": {
      const depth = c.list.length - 1, kind = c.list[depth], n = c.n!;
      if (kind === "ol") n[depth]++;
      const box = el.querySelector(":scope > input[type=checkbox]") as HTMLInputElement | null;
      const mark = kind === "ol" ? `${n[depth]}. ` : "- ";
      const body = Array.from(el.childNodes).map((k) => walk(k, c)).join("").trim().replace(/\n{2,}/g, "\n");
      return `${"  ".repeat(depth)}${mark}${box ? (box.checked ? "[x] " : "[ ] ") : ""}${body.replace(/\n/g, `\n${"  ".repeat(depth + 1)}`)}\n`;
    }
    case "input": return "";
    case "table": {
      const rows = Array.from(el.querySelectorAll("tr")).map((tr) => Array.from(tr.children).map((td) => htmlToMarkdown(td).replace(/\|/g, "\\|").replace(/\n+/g, " ")));
      if (!rows.length) return "";
      const w = Math.max(...rows.map((r) => r.length)), line = (r: string[]) => `| ${[...r, ...Array(w - r.length).fill("")].join(" | ")} |`;
      return `\n\n${line(rows[0])}\n|${" --- |".repeat(w)}\n${rows.slice(1).map(line).join("\n")}\n\n`;
    }
    case "script": case "style": case "button": case "svg": return "";
    default: return kids();
  }
}

// (where rendered Markdown is: an agent's or the person's message, a turn's text, a question, an artifact)
const ZONES = ".turn, .user, .bubble, .pc-msg, .rd-start, .rd-detail, .qtext, .art-doc, .artv-body, .board-text";
function zoneOf(sel: Selection | null) {
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0), n = r.commonAncestorContainer, el = (n.nodeType === 1 ? n : n.parentElement) as Element | null;
  const z = el?.closest(ZONES);
  if (!z || z.closest("textarea, input, .mb-edit, .pe")) return null;
  return { range: r, zone: z };
}
function selectionMarkdown(r: Range) {
  const frag = r.cloneContents(), holder = document.createElement("div");
  // (a selection inside one list item or table cell keeps its structure: the item's list, the cell's row)
  const anc = (r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement) as Element;
  const wrap = anc.closest("li, pre, h1, h2, h3, h4, h5, h6, blockquote");
  if (wrap && wrap.tagName === "PRE") return "```\n" + (frag.textContent ?? "") + "\n```";
  holder.append(frag);
  const html = holder.innerHTML, md = htmlToMarkdown(holder);
  return { md, html };
}
async function copy(md: string, html: string) {
  try { await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([md], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]); }
  catch { await navigator.clipboard?.writeText(md); }
}
export const quoteOf = (md: string) => md.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");

/** Once, on the page: the bar, the copy handler; `quote(agent?, text, reply)` puts a quote into the right composer */
export function initSelectionTools(o: { agentOf: (zone: Element) => string | undefined; quote: (agent: string | undefined, md: string, reply: boolean) => void }) {
  const bar = document.createElement("div");
  bar.className = "selbar"; bar.hidden = true;
  bar.innerHTML = `<button type="button" data-sel="reply">Reply</button><button type="button" data-sel="quote">Quote</button><button type="button" data-sel="copy">Copy</button>`;
  document.body.append(bar);
  let cur: { md: string; html: string; agent?: string } | null = null;
  let zone: Element | null = null;
  const place = () => {
    const sel = document.getSelection(), z = zoneOf(sel);
    if (!z) { bar.hidden = true; cur = null; zone = null; return; }
    zone = z.zone;
    const m = selectionMarkdown(z.range);
    cur = typeof m === "string" ? { md: m, html: `<pre>${esc(m)}</pre>`, agent: o.agentOf(z.zone) } : { ...m, agent: o.agentOf(z.zone) };
    const rect = z.range.getBoundingClientRect(), host = z.zone.closest("dialog") ?? document.body;
    if (bar.parentElement !== host) host.append(bar);
    bar.hidden = false;
    const top = rect.bottom + 6 + bar.offsetHeight > innerHeight ? rect.top - bar.offsetHeight - 6 : rect.bottom + 6;
    bar.style.top = `${Math.max(4, top)}px`; bar.style.left = `${Math.max(4, Math.min(innerWidth - bar.offsetWidth - 4, rect.left))}px`;
  };
  document.addEventListener("mouseup", (ev) => { if (!(ev.target as Element).closest?.(".selbar")) setTimeout(place, 0); });
  document.addEventListener("keyup", (ev) => { if (ev.shiftKey || ev.key.startsWith("Arrow")) place(); });
  document.addEventListener("selectionchange", () => { if (!bar.hidden && !zoneOf(document.getSelection())) bar.hidden = true; });
  // (a scroll that moves the selection hides the bar: the page's, or an element holding the selection, around its zone
  //  or inside it (a wide code block scrolled sideways); another pane scrolling, such as a chat log growing behind the
  //  viewer, leaves it where it is)
  document.addEventListener("scroll", (ev) => {
    const t = ev.target, sel = document.getSelection();
    const within = sel?.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null;
    if (t === document || t === document.documentElement || !zone || (t instanceof Node && (t.contains(zone) || (!!within && t.contains(within))))) bar.hidden = true;
  }, true);
  bar.addEventListener("mousedown", (ev) => ev.preventDefault()); // (the selection stays while a button is pressed)
  bar.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-sel]"); if (!b || !cur) return;
    const what = b.dataset.sel;
    if (what === "copy") { void copy(cur.md, cur.html); b.textContent = "Copied"; setTimeout(() => (b.textContent = "Copy"), 1000); return; }
    o.quote(cur.agent, quoteOf(cur.md), what === "reply");
    bar.hidden = true; document.getSelection()?.removeAllRanges();
  });
  // (the browser's own copy of rendered Markdown: Markdown as text, the HTML as HTML)
  document.addEventListener("copy", (ev) => {
    const z = zoneOf(document.getSelection()); if (!z || !ev.clipboardData) return;
    const m = selectionMarkdown(z.range), md = typeof m === "string" ? m : m.md, html = typeof m === "string" ? `<pre>${esc(m)}</pre>` : m.html;
    ev.clipboardData.setData("text/plain", md); ev.clipboardData.setData("text/html", html); ev.preventDefault();
  });
}

export const SELECTION_CSS = `
.selbar { position: fixed; z-index: 100; display: flex; background: #fff; border: 1px solid var(--line, #e2dfd6); border-radius: 8px; box-shadow: 0 4px 14px rgba(0,0,0,.12); overflow: hidden; }
.selbar[hidden] { display: none; }
.selbar button { border: 0; border-radius: 0; background: none; padding: 4px 12px; font-size: 13px; cursor: pointer; }
.selbar button:hover { background: #f0eee8; }
`;
