// Formatted text pasted from another page, as Markdown. The HTML is read in an inert document: nothing in it runs or loads.
export function fromHtml(html) {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  let rich = false, cell = false, inLink = false;
  // (what is plain text there stays plain text: "<b>" and "&lt;" written out, also over two pieces of text)
  const esc = (s) => s.replace(/[\\`*_\]]|~(?=~)|<(?=[A-Za-z\/!?]|$)|&(?=#?\w*(?:;|$))/g, "\\$&").replace(/\[/g, inLink ? "&#91;" : "["); // ("\[a\]" is a formula; with no "]" there is no link)
  const inl = (n) => [...n.childNodes].map(one).join("");
  const wrap = (n, d) => { const t = inl(n), c = t.trim(), i = t.indexOf(c); if (!c) return t; rich = true; return t.slice(0, i) + d + c + d + t.slice(i + c.length); };
  function one(n) {
    if (n.nodeType === 3) return esc(n.data.replace(/[ \t\r\n]+/g, " "));
    if (n.nodeType !== 1) return "";
    const t = n.tagName, st = n.getAttribute("style") ?? "";
    if (/^(SCRIPT|STYLE|META|LINK|TITLE|SVG|BUTTON|INPUT)$/i.test(t)) return "";
    if (t === "BR") return "\\\n";
    if (t === "STRONG" || (t === "B" && !/font-weight:\s*normal/.test(st)) || (t === "SPAN" && /font-weight:\s*(bold|[6-9]00)/.test(st))) return wrap(n, "**");
    if (t === "EM" || t === "I" || (t === "SPAN" && /font-style:\s*italic/.test(st))) return wrap(n, "*");
    if (t === "U") { const x = inl(n); if (!x.trim()) return x; rich = true; return `<u>${x}</u>`; }
    if (t === "DEL" || t === "S") return wrap(n, "~~");
    if (t === "CODE" || t === "TT" || t === "KBD") { const c = n.textContent.replace(/[\t\r\n]+/g, " "); if (!c.trim()) return c; rich = true; const f = "`".repeat(1 + Math.max(0, ...[...c.matchAll(/`+/g)].map((m) => m[0].length))); return f + (f.length > 1 ? " " : "") + c + (f.length > 1 ? " " : "") + f; }
    if (t === "A") { inLink = true; const x = inl(n); inLink = false; const u = (n.getAttribute("href") ?? "").trim().replace(/[<>\\\s]/g, encodeURIComponent); if (!/^(https?:|mailto:)/i.test(u) || !x.trim()) return x; rich = true; return n.textContent.trim() === u && /^[\w:/.%#?=&+-]+[\w/]$/.test(u) ? u : `[${x.trim()}](${/[()]/.test(u) ? `<${u}>` : u})`; }
    if (t === "IMG") { const u = (n.getAttribute("src") ?? "").trim().replace(/[<>()\\\s]/g, (c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0")); if (!/^https?:/i.test(u)) return ""; rich = true; return `![${(n.alt ?? "").replace(/[\s\[\]\\`<]+/g, " ").trim()}](${u})`; }
    if (n.classList.contains("katex") || n.classList.contains("math")) { const x = n.querySelector("annotation")?.textContent ?? n.dataset.tex; if (x) { rich = true; return `$${x.trim()}$`; } }
    if (BLOCK.test(t)) return "\n\n" + block(n) + "\n\n";
    return inl(n);
  }
  const BLOCK = /^(P|DIV|H[1-6]|UL|OL|LI|PRE|BLOCKQUOTE|TABLE|HR|SECTION|ARTICLE|MAIN|HEADER|FOOTER|FIGURE|DL|DT|DD)$/;
  const pad = (t, s) => t.replace(/\n(?=[^\n])/g, "\n" + s);
  function block(n) {
    const t = n.tagName;
    if (/^H[1-6]$/.test(t)) { rich = true; return "#".repeat(+t[1]) + " " + inl(n).replace(/\s+/g, " ").trim(); }
    if (t === "HR") { rich = true; return "---"; }
    if (t === "PRE") { rich = true; const c = n.textContent.replace(/\n$/, ""), l = /language-([\w+-]+)/.exec(n.innerHTML)?.[1] ?? ""; const f = "`".repeat(Math.max(3, ...[...c.matchAll(/`{3,}/g)].map((m) => m[0].length + 1))); return f + l + "\n" + c + "\n" + f; }
    if (t === "BLOCKQUOTE") { rich = true; return all(n).split("\n").map((l) => (l ? "> " + l : ">")).join("\n"); }
    if (t === "UL" || t === "OL") { rich = true; let i = +(n.getAttribute("start") ?? 1); return [...n.children].map((li) => { if (/^(UL|OL)$/.test(li.tagName)) return "  " + pad(block(li), "  "); const m = t === "OL" ? `${i++}. ` : "- ", ck = li.querySelector(":scope > input[type=checkbox], :scope > p > input[type=checkbox]"); return m + (ck ? (ck.hasAttribute("checked") ? "[x] " : "[ ] ") : "") + pad(all(li, true), " ".repeat(m.length)); }).join("\n"); }
    // (its own rows only; a table in a cell is that cell's text)
    if (t === "TABLE") { const inner = cell; cell = true; const rs = [...n.rows].map((r) => [...r.cells].map((c) => inl(c).replace(/(?<! ) *\\?\n[ \n]*/g, " ").trim())); cell = inner; if (inner) return rs.map((r) => r.join(" ")).join(" "); for (const r of rs) r.forEach((c, i) => { r[i] = c.replace(/\|/g, "\\|"); }); if (rs.length > 1 || rs[0]?.length > 1) { rich = true; const w = Math.max(...rs.map((r) => r.length)), row = (r) => "| " + Array.from({ length: w * rs.length < 1e5 || r === rs[0] ? w : r.length }, (_, i) => r[i] ?? "").join(" | ") + " |"; return [row(rs[0]), "|" + " --- |".repeat(w), ...rs.slice(1).map(row)].join("\n"); } }
    return all(n);
  }
  function all(n, tight?: boolean) {
    const o = [];
    let run = "";
    const flush = () => { const t = run.replace(/\n{3,}/g, "\n\n").trim(); if (t) o.push(t); run = ""; };
    for (const c of n.childNodes) if (c.nodeType === 1 && BLOCK.test(c.tagName)) { flush(); const b = block(c).trim(); if (b) o.push(b); } else run += one(c);
    flush();
    return o.join(tight && o.length === 2 && /^([-*]|\d+\.) /.test(o[1]) ? "\n" : "\n\n");
  }
  const md = all(body).split("\n").map((l) => { let e = l.length; while (e && (l[e - 1] === " " || l[e - 1] === "\u00a0")) e--; return l.slice(0, e); }).join("\n").replace(/\\\n(?=\n|$)/g, "\n").trim();
  return rich ? md : "";
}
