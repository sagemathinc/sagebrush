// The source's own diagnostics (William, Dec 7 2026: "show the error about no package in the code part of the doc; not
// the rendered version ... in a different color and with something in the gutter, where you hover for more info"):
// a package TeX Live doesn't have, one the preview doesn't support, and an undefined control sequence are marked in
// the source, the name coloured in the highlighter's lines and a marker in the gutter beside its line, the message
// on hovering the marker. The preview stays as it was. The marks are of the check of the text in the editor now:
// an edit clears them until the next reply.
export type Diag = { kind: string; name: string; at: number };
export type Placed = Diag & { from: number; to: number; line: number; message: string; severity: "error" | "warning" };

// (the kinds shown in the source, their messages (check.ts's too) and which are errors: a package TeX Live doesn't
//  have is LaTeX's own error; one it has that the preview neither draws nor ignores is said once, at its \usepackage;
//  "package" is either, when the names couldn't be fetched; a misspelt command is LaTeX's "Undefined control sequence")
export const SOURCE_MESSAGES: Record<string, (name: string) => string> = {
  nopkg: (n) => `LaTeX Error: File \`${n}.sty' not found.`,
  unsupported: (n) => `package ${n} is not supported in the preview yet`,
  package: (n) => `package ${n} is not supported in the preview yet`,
  undefined: (n) => `Undefined control sequence \\${n}`,
};
export const SOURCE_ERRORS = new Set(["nopkg", "undefined"]);
const KINDS = new Set(Object.keys(SOURCE_MESSAGES));

/** The diagnostics of `problems` (the worker's check problems) placed in `text`: the package's name in
 * its \usepackage braces, or the misspelt \command, found from the problem's offset (the start of its line or
 * paragraph) within the next 4 KiB; not found, not shown. */
export function place(text: string, diags: Diag[]): Placed[] {
  const out: Placed[] = [];
  // (a match inside a comment or a \verb on its line is text, not the command: \verb|\sectoin| before \sectoin{...})
  const literal = (at: number) => {
    const pre = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
    if (/(^|[^\\])(\\\\)*%/.test(pre)) return true;
    const v = /\\verb\*?([^A-Za-z\s*])/g;
    for (let m; (m = v.exec(pre));) if (pre.indexOf(m[1], m.index + m[0].length) < 0) return true; else v.lastIndex = pre.indexOf(m[1], m.index + m[0].length) + 1;
    return false;
  };
  for (const d of diags) {
    // (a problem of an \input file is that file's: not marked in this one)
    if (!KINDS.has(d.kind) || !(d.at >= 0) || (d as any).file) continue;
    // (from two lines before the problem's offset: \usepackage and its {name} may be on lines of their own)
    const start = Math.max(0, text.lastIndexOf("\n", text.lastIndexOf("\n", d.at - 1) - 1) + 1), win = text.slice(start, d.at + 4096);
    let i = -1, len = 0;
    if (d.kind === "undefined") {
      const re = new RegExp("\\\\" + d.name + "(?![A-Za-z@])", "g");
      for (let m; (m = re.exec(win));) if (!literal(start + m.index)) { i = m.index; len = m[0].length; break; }
    } else {
      const re = /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g;
      for (let m; (m = re.exec(win)) && i < 0;) {
        if (literal(start + m.index)) continue;
        const names = m[1], k = names.split(",").findIndex((x) => x.trim() === d.name);
        if (k < 0) continue;
        let o = m.index + m[0].length - 1 - names.length;
        for (const part of names.split(",").slice(0, k)) o += part.length + 1;
        const part = names.split(",")[k];
        i = o + part.indexOf(d.name); len = d.name.length;
      }
    }
    if (i < 0) continue;
    const from = start + i, line = text.slice(0, from).split("\n").length - 1;
    out.push({ ...d, from, to: from + len, line, message: SOURCE_MESSAGES[d.kind](d.name), severity: SOURCE_ERRORS.has(d.kind) ? "error" : "warning" });
  }
  return out;
}

// (the marks' styles: here, out of the page's PAGE_CSS (style.ts), added once to the editor's document or shadow root
//  when its first marks are drawn)
const CSS = ".tex-page .tex-hl .diag-err { color: #b3261e; text-decoration: underline wavy #b3261e; text-decoration-skip-ink: none; }\n.tex-page .tex-hl .diag-warn { color: #8a5a00; text-decoration: underline wavy #c78a00; text-decoration-skip-ink: none; }\n.tex-page .tex-gut { position: absolute; left: 0; top: 0; width: 12px; height: 0; z-index: 2; pointer-events: none; }\n.tex-page .tex-gut .diag-mark { position: absolute; left: 1px; width: 10px; text-align: center; font: 9px/1.9 system-ui, sans-serif; pointer-events: auto; cursor: help; }\n.tex-page .tex-gut .diag-err { color: #b3261e; }\n.tex-page .tex-gut .diag-warn { color: #c78a00; }\n";
function addStyle(at: Node) {
  const doc = at.ownerDocument!, root = at.getRootNode(), host = root instanceof ShadowRoot ? root : doc.head;
  if (host.querySelector("style[data-sb-diag]")) return;
  const s = doc.createElement("style"); s.dataset.sbDiag = ""; s.textContent = CSS; host.appendChild(s);
}

type Hl = { els: HTMLElement[]; decorate: ((line: number, el: HTMLElement) => void) | null };
/** An editor's source marks (editor.ts keeps only the hooks: its gutter, the check's problems, an edit, a resize):
 * `set` draws the marks placed in `text` (none: cleared), `fit` places the gutter's markers again. */
export function sourceMarks(hl: Hl, gutter: HTMLElement) {
  addStyle(gutter);
  let placed: Placed[] = [], starts: number[] = [];
  const draw = (ln: number, e: HTMLElement) => decorate(e, starts[ln] ?? 0, placed.filter((p) => p.line === ln));
  hl.decorate = (ln, e) => { if (placed.length) draw(ln, e); };
  return {
    set(text: string, next: Placed[]) {
      if (!placed.length && !next.length) return;
      for (const p of placed) { const e = hl.els[p.line]; if (e) undecorate(e); }
      placed = next;
      starts = [0]; for (let k = text.indexOf("\n"); k >= 0; k = text.indexOf("\n", k + 1)) starts.push(k + 1);
      for (const ln of new Set(placed.map((p) => p.line))) { const e = hl.els[ln]; if (e) draw(ln, e); }
      markers(hl.els, gutter, placed);
    },
    fit() { if (placed.length) markers(hl.els, gutter, placed); },
  };
}

/** A line element without its marks (the highlighter's spans as they were). */
export function undecorate(el: HTMLElement) {
  for (const s of [...el.querySelectorAll("span.diag-err, span.diag-warn")]) s.replaceWith(...s.childNodes);
  el.normalize();
}

/** A line element's marks (the highlighter calls it again whenever it draws the line). */
export function decorate(el: HTMLElement, lineStart: number, placed: Placed[]) {
  for (const p of placed) if (p.from >= lineStart && p.to <= lineStart + el.textContent!.length) wrap(el, p.from - lineStart, p.to - lineStart, p.severity === "error" ? "diag-err" : "diag-warn");
}

/** The gutter's markers: one for each line with a mark (several on a line: one marker, their messages together), at
 * the line element's top, the message its tooltip. */
export function markers(lines: HTMLElement[], gutter: HTMLElement, placed: Placed[]) {
  gutter.textContent = "";
  const byLine = new Map<number, Placed[]>();
  for (const p of placed) { const a = byLine.get(p.line) ?? []; a.push(p); byLine.set(p.line, a); }
  for (const [ln, ps] of byLine) {
    const el = lines[ln]; if (!el) continue;
    const m = document.createElement("span");
    const err = ps.some((p) => p.severity === "error");
    m.className = "diag-mark " + (err ? "diag-err" : "diag-warn");
    m.textContent = err ? "●" : "▲";
    m.title = ps.map((p) => p.message).join("\n");
    m.setAttribute("aria-label", m.title);
    m.style.top = el.offsetTop + "px";
    gutter.appendChild(m);
  }
}

// (the characters [from, to) of a line element wrapped in a span of `cls`, across the highlighter's token spans)
function wrap(el: HTMLElement, from: number, to: number, cls: string) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let at = 0;
  const parts: [Text, number, number][] = [];
  for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
    const len = n.data.length, a = Math.max(from, at), b = Math.min(to, at + len);
    if (a < b) parts.push([n, a - at, b - at]);
    at += len;
  }
  for (const [n, a, b] of parts) {
    const mid = a > 0 ? n.splitText(a) : n;
    if (b - a < mid.data.length) mid.splitText(b - a);
    const s = document.createElement("span"); s.className = cls;
    mid.replaceWith(s); s.appendChild(mid);
  }
}
