// Formatted text pasted from another page, as Markdown. The HTML is read in an inert document: nothing in it runs or loads.
export function fromHtml(html) {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  let rich = false;
  const esc = (s) => s.replace(/([\\`*_\[\]])/g, "\\$1");
  const inl = (n) => [...n.childNodes].map(one).join("");
  const wrap = (n, d) => { const t = inl(n), m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t); if (!m[2]) return t; rich = true; return m[1] + d + m[2] + d + m[3]; };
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
    if (t === "CODE" || t === "TT" || t === "KBD") { const c = n.textContent; if (!c.trim()) return c; rich = true; const f = "`".repeat(1 + Math.max(0, ...[...c.matchAll(/`+/g)].map((m) => m[0].length))); return f + (f.length > 1 ? " " : "") + c + (f.length > 1 ? " " : "") + f; }
    if (t === "A") { const x = inl(n), u = n.getAttribute("href") ?? ""; if (!/^(https?:|mailto:)/i.test(u) || !x.trim()) return x; rich = true; return x.trim() === esc(u) ? u : `[${x.trim()}](${/[()\s]/.test(u) ? `<${u}>` : u})`; }
    if (t === "IMG") { const u = n.getAttribute("src") ?? ""; if (!/^https?:/i.test(u)) return ""; rich = true; return `![${esc(n.alt ?? "")}](${u})`; }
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
    if (t === "TABLE") { const rs = [...n.querySelectorAll("tr")].map((r) => [...r.children].map((c) => inl(c).replace(/\s*\\?\n\s*/g, " ").replace(/\|/g, "\\|").trim())); if (rs.length > 1 || rs[0]?.length > 1) { rich = true; const w = Math.max(...rs.map((r) => r.length)), row = (r) => "| " + Array.from({ length: w }, (_, i) => r[i] ?? "").join(" | ") + " |"; return [row(rs[0]), "|" + " --- |".repeat(w), ...rs.slice(1).map(row)].join("\n"); } }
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
  const md = all(body).replace(/[ \u00a0]+$/gm, "").replace(/\\\n(?=\n|$)/g, "\n").trim();
  return rich ? md : "";
}
