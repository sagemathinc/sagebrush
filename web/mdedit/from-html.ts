// Formatted text pasted from another page, as Markdown. The HTML is read in an inert document: nothing in it runs or loads.
// `always`: also where nothing in it is formatted (else that gives ""), and a formula shown by itself stays one.
export function fromHtml(html, always = false) {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  let rich = false, cell = false, inLink = false;
  // (characters that no text has, for what is settled at the end: START, a "#" or "- " here would start a block at a line's
  // start; KEEP, a line's end in code, left as it is; and the two ends of bold, italic and struck out text)
  const START = "\ufdd0", KEEP = "\ufdd1", END = { b: "\ufdd2\ufdd3", i: "\ufdd4\ufdd5", s: "\ufdd6\ufdd7" }, on = new Set();
  const plain = (s) => s.replace(/[\ufdd0-\ufdef]/g, "");
  // (what is plain text there stays plain text: "<b>" and "&lt;" written out, also over two pieces of text)
  const esc = (s) => plain(s).replace(/[\\`*_\]]|~(?=~)|<(?=[A-Za-z\/!?]|$)|&(?=#?\w*(?:;|$))/g, "\\$&").replace(/\[/g, inLink ? "&#91;" : "[").replace(/(^|\s)(?=(?:#{1,6}|[-+]|[-=]{2,}|\d{1,9}[.)])(?:\s|$)|>)/g, "$1" + START); // ("\[a\]" is a formula; with no "]" there is no link)
  const inl = (n) => [...n.childNodes].map(one).join("");
  const wrap = (n, d) => {
    if (on.has(d)) return inl(n);
    on.add(d);
    const t = inl(n), c = t.trim(), i = t.indexOf(c);
    on.delete(d);
    if (!c || c.includes("\n\n")) return t;
    rich = true;
    return t.slice(0, i) + END[d][0] + c + END[d][1] + t.slice(i + c.length);
  };
  function one(n) {
    if (n.nodeType === 3) return esc(n.data.replace(/[ \t\r\n]+/g, " "));
    if (n.nodeType !== 1) return "";
    const t = n.tagName, st = n.getAttribute("style") ?? "";
    if (/^(SCRIPT|STYLE|META|LINK|TITLE|SVG|BUTTON|INPUT)$/i.test(t)) return "";
    if (t === "BR") return "\\\n";
    if (t === "STRONG" || (t === "B" && !/font-weight:\s*normal/.test(st)) || (t === "SPAN" && /font-weight:\s*(bold|[6-9]00)/.test(st))) return wrap(n, "b");
    if (t === "EM" || t === "I" || (t === "SPAN" && /font-style:\s*italic/.test(st))) return wrap(n, "i");
    if (t === "U") { const x = inl(n); if (!x.trim()) return x; rich = true; return `<u>${x}</u>`; }
    if (t === "DEL" || t === "S") return wrap(n, "s");
    if (t === "CODE" || t === "TT" || t === "KBD") { const c = plain(n.textContent).replace(/[\t\r\n]+/g, " "); if (!c.trim()) return c; rich = true; const f = "`".repeat(1 + Math.max(0, ...[...c.matchAll(/`+/g)].map((m) => m[0].length))); return f + (f.length > 1 ? " " : "") + c + (f.length > 1 ? " " : "") + f; }
    if (t === "A") { inLink = true; const x = inl(n); inLink = false; const u = (n.getAttribute("href") ?? "").trim().replace(/[<>\\\s\ufdd0-\ufdef]/g, encodeURIComponent); if (!/^(https?:|mailto:)/i.test(u) || !x.trim()) return x; rich = true; return n.textContent.trim() === u && /^[\w:/.%#?=&+-]+[\w/]$/.test(u) ? u : `[${x.trim()}](${/[()]/.test(u) ? `<${u}>` : u})`; }
    if (t === "IMG") { const u = (n.getAttribute("src") ?? "").trim().replace(/[\ufdd0-\ufdef]/g, "").replace(/[<>()\\\s]/g, (c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0")); if (!/^https?:/i.test(u)) return ""; rich = true; return `![${plain(n.alt ?? "").replace(/[\s\[\]\\`<]+/g, " ").trim()}](${u})`; }
    if (n.classList.contains("katex") || n.classList.contains("math")) { const x = n.querySelector("annotation")?.textContent ?? n.dataset.tex; if (x) { rich = true; // (on one line, without dollars that would end it: "\\$" is one that shows; a comment ends with its line)
      let r = plain(x).replace(/\\([\s\S])|%[^\n]*(\n\s*|$)|[\s$]+/g, (m, c) => (c === undefined ? (m[0] === "%" ? "" : " ") : /\s/.test(c) ? "\\ " : m));
      let end = 0; // (a space at its end goes, "\\ " too, however many, and a lone backslash: no "$" ends a formula after one)
      for (const m of r.matchAll(/\\[\s\S]|[^\\\s]+|\\|\s+/g)) if (!/^\\?\s*$/.test(m[0])) end = m.index + m[0].length;
      r = r.slice(0, end).trim();
      return r && (always && n.classList.contains("display") ? `$$${r}$$` : `$${r}$`); } }
    if (BLOCK.test(t)) return "\n\n" + block(n) + "\n\n";
    return inl(n);
  }
  const BLOCK = /^(P|DIV|H[1-6]|UL|OL|LI|PRE|BLOCKQUOTE|TABLE|HR|SECTION|ARTICLE|MAIN|HEADER|FOOTER|FIGURE|DL|DT|DD)$/;
  const pad = (t, s) => t.replace(/\n(?=[^\n])/g, "\n" + s);
  function block(n) {
    const t = n.tagName;
    if (/^H[1-6]$/.test(t)) { rich = true; return "#".repeat(+t[1]) + " " + inl(n).replace(/\s+/g, " ").trim(); }
    if (t === "HR") { rich = true; return "---"; }
    if (t === "PRE") { rich = true; const c = plain(n.textContent).replace(/\n$/, "").replace(/(?:^|[ \u00a0\\])$/gm, "$&" + KEEP), l = /language-([\w+-]+)/.exec(n.innerHTML)?.[1] ?? ""; const f = "`".repeat(Math.max(3, ...[...c.matchAll(/`{3,}/g)].map((m) => m[0].length + 1))); return f + l + "\n" + c + "\n" + f; }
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
    // (a formula shown by itself: a block, read whole)
    for (const c of n.childNodes) if (c.nodeType === 1 && c.matches("div.math")) { flush(); const f = one(c); if (f) o.push(f); } else if (c.nodeType === 1 && BLOCK.test(c.tagName)) { flush(); const b = block(c).trim(); if (b) o.push(b); } else run += one(c);
    flush();
    return o.join(tight && o.length === 2 && /^([-*]|\d+\.) /.test(o[1]) ? "\n" : "\n\n");
  }
  const md = settle(all(body)).split("\n").map((l) => { let e = l.length; while (e && (l[e - 1] === " " || l[e - 1] === "\u00a0")) e--; return l.slice(0, e); }).join("\n").replace(/\\\n(?=\n|$)/g, "\n").trim();
  return rich || always ? md.replaceAll(KEEP, "") : "";
}

// The ends of bold, italic and struck out text as "**", "*", "~~", or as tags where those wouldn't be read as such ("**(a)**b",
// one right after another); two of a kind that touch are one. And a backslash before what would start a block.
function settle(t) {
  for (let was = ""; was !== t;) { was = t; t = t.replace(/\ufdd3\ufdd2|\ufdd5\ufdd4|\ufdd7\ufdd6/g, ""); }
  const MD = ["**", "*", "~~"], TAG = ["strong", "em", "del"], out = t.split(""), open = [];
  const kind = (c) => { const k = (c ?? "").charCodeAt(0) - 0xfdd2; return k >= 0 && k < 6 ? k : -1; }; // (even: the start of one)
  const blank = (c) => c === undefined || /^\s/.test(c), mark = (c) => /[\p{P}\p{S}]/u.test(c ?? "");
  const past = (i, d, odd) => { // (the next letter, both halves of it)
    do i += d; while (t[i] === "\ufdd0" || kind(t[i]) >= 0 && kind(t[i]) % 2 === odd);
    return d < 0 && /[\ud800-\udbff][\udc00-\udfff]/.test(t.slice(Math.max(0, i - 1), i + 1)) ? t.slice(i - 1, i + 1) : t[i] && String.fromCodePoint(t.codePointAt(i));
  };
  for (let i = 0; i < t.length; i++) {
    const k = kind(t[i]);
    if (k < 0) continue;
    if (k % 2 === 0) { open.push(i); continue; }
    const s = open.pop(), a = past(s, -1, 0), b = past(s, 1, 0), c = past(i, -1, 1), e = past(i, 1, 1);
    const fine = kind(a) < 0 && kind(e) < 0 && !blank(b) && !blank(c) && b !== "~" && c !== "~" && (!mark(b) || blank(a) || mark(a)) && (!mark(c) || blank(e) || mark(e));
    out[s] = fine ? MD[k >> 1] : `<${TAG[k >> 1]}>`; out[i] = fine ? MD[k >> 1] : `</${TAG[k >> 1]}>`;
  }
  return out.join("").replace(/^((?:>|[-*] |\d{1,9}\. |\[[ x]\] | )*)\ufdd0(\d{1,9})?/gm, "$1$2\\").replaceAll("\ufdd0", "");
}
