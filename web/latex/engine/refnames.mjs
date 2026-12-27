// The texts of cleveref's \cref and \Cref and hyperref's \nameref, its \hyperref[label]{text} and \autoref, and a footnote's mark in the document's own format
// (\thefootnote), a lazy chunk (dist/sagebrush-latex-refnames.js): the main group reads the labels, marks the references
// and keeps the formats, and asks for this when a document uses one of them (render.mjs
// needRefNames; pipeline.mjs declaresRefNames preloads it). The CLI and the tests install it at once.
// (a \nameref's title as text: at most NAME_MAX characters each, NAME_TOTAL for all the \nameref's of a document
//  together, and titles naming titles at most NAME_DEPTH deep (the correctness review, REF682-EXPAND-1))
export const NAME_MAX = 4096, NAME_TOTAL = 1 << 20, NAME_DEPTH = 64;
const CREF = { section: ["section", "sections"], subsection: ["section", "sections"], subsubsection: ["section", "sections"], chapter: ["chapter", "chapters"],
  equation: ["eq.", "eqs."], figure: ["fig.", "figs."], table: ["table", "tables"], item: ["item", "items"], footnote: ["footnote", "footnotes"] };
const CREF_CAP = { "eq.": "Equation", "eqs.": "Equations", "fig.": "Figure", "figs.": "Figures" };

const NOTE_SYM = { dagger: "\u2020", dag: "\u2020", ddagger: "\u2021", ddag: "\u2021", ast: "\u2217", star: "\u22c6", S: "\u00a7", P: "\u00b6" };

// (hyperref's names for \autoref, by counter; a theorem's only where its counter is named "theorem" (#18813))
const AUTO = { part: "Part", chapter: "chapter", section: "section", subsection: "subsection", subsubsection: "subsubsection", paragraph: "paragraph", subparagraph: "subparagraph", equation: "Equation", figure: "Figure", table: "Table", item: "item", footnote: "footnote", appendix: "Appendix", theorem: "Theorem" };

export function install(R, { esc, unesc, names }) {
Object.assign(R, {
  // (a note's mark, render.mjs noteMark's three, in the document's own format f of the counter c: the formats of counters,
  //  symbols, text and $..$; colours dropped. A format this can't read, or a number LaTeX's format has no letter or symbol
  //  for: said, and the number)
  noteFmt(c, v, own, f) {
    let t = this.fillFmt("the" + c, { [c]: v }, true);
    if (t !== null) {
      t = t.replace(/\\(?:(?:protect|relax|empty|@empty)(?![A-Za-z])|color *\{[^{}]*\}) */g, "").replace(/\\textcolor *\{[^{}]*\} *(?=\{)/g, "").replace(/\\(?:textsuperscript|mbox|hbox) *(?=\{)/g, "").replace(/\\ensuremath *\{([^{}]*)\}/g, "$$$1$$");
      // (symbols in math, $\dagger$, $^{*}$: their characters)
      t = t.replace(/\$([^$]*)\$/g, (m, x) => {
        x = x.trim().replace(/^\^\s*(?:\{([^{}]*)\}|(.*))$/, (_, a, b) => a ?? b).replace(/\\(dagger|dag|ddagger|ddag|ast|star|S|P|Vert|\|)(?![A-Za-z]) */g, (_, s) => NOTE_SYM[s] ?? "\u2016").replace(/\*/g, "\u2217").trim();
        return /[\\{}^_A-Za-z]/.test(x) ? "$" + x + "$" : x;
      });
      if (!/\\[A-Za-z@]/.test(this.labelHtml(t.replace(/\$[^$]*\$/g, ""), true))) return [this.labelHtml(t, false).trim(), this.labelHtml(t, true).trim(),
        t.split(/(\$[^$]*\$)/).map((x, i) => i % 2 ? x : this.labelHtml(x, true).replace(/[#%&_${}]/g, "\\$&").replace(/\^/g, "\\textasciicircum{}")).join("").trim()];
    }
    if (this.nfSaid !== f) this.problem("footnote", "\\the" + c + ": a format the preview can't read, or no mark for this number; the number is shown");
    this.nfSaid = f; return [own, own, own];
  },
  // (\nameref: the title the label was under, a section's or a caption's; one that names itself, "??", as hyperref ends)
  nameRef(r, plain, L) {
    const nm = this.nameText(r.key, plain);
    if (nm === null) return plain ? "??" : '<span class="missing" title="' + esc(r.key) + '">??</span>';
    // (all of a document's \nameref's together: at most NAME_TOTAL characters of titles, counted before each is shown)
    if ((this.nameOut = (this.nameOut ?? 0) + nm.length) > NAME_TOTAL) { this.nameSaid("past " + NAME_TOTAL + " characters of titles in all: the rest left out"); return "\u2026"; }
    return plain ? nm : L.id ? '<a class="ref" href="#' + L.id + '">' + nm + "</a>" : nm;
  },
  // (a label's \nameref text: its title with the references in it resolved, as text (no link inside the link): the final
  //  pass replaces each placeholder once, so one \nameref brings in is resolved here (the hardening review, #682); null if the title
  //  names itself, directly or through others (TeX: "??"))
  nameText(key, plain, seen = new Set()) {
    const L = this.labels.get(key);
    // (only a \nameref inside a title can name a missing label here, and it asks for text)
    if (!L) return "??";
    if (seen.has(key)) return null;
    if (seen.size >= NAME_DEPTH) { this.nameSaid("titles naming titles past " + NAME_DEPTH + " deep: the rest left out"); this.nameTaint = (this.nameTaint ?? 0) + 1; return "??"; }
    // (each label's title as text, worked out once (a label reached through many titles isn't worked out again: whether it
    //  reaches a cycle doesn't depend on where it's reached from), at most NAME_MAX characters, checked before each piece
    //  is added (titles naming others twice each doubled per level: the correctness review, REF682-EXPAND-1); past it, cut and said once.
    //  A title whose working out met the depth cut depends on how deep it was reached: kept only for that depth left
    //  (nameMemoAt), so the same label named directly, or less deep, is worked out again and gets its whole title
    //  (the hardening review, #682 r3); at most NAME_DEPTH of those per label, so the work stays bounded)
    const memo = (this.nameMemo ??= new Map()), memoAt = (this.nameMemoAt ??= new Map()), left = NAME_DEPTH - seen.size;
    let m = memo.get(key);
    if (m === undefined) {
      m = memoAt.get(key)?.get(left);
      // (a result cut by depth, reused: whoever uses it is cut by depth too)
      if (m !== undefined) this.nameTaint = (this.nameTaint ?? 0) + 1;
    }
    if (m === undefined) {
      const t0 = this.nameTaint ?? 0;
      seen.add(key);
      // (a formula in it: what is shown, not its MathML too)
      let text = "", cycle = false, cut = false;
      for (const part of L.name.replace(/<math\b[^]*?<\/math>|<[^>]*>/g, "").split(/(\u0001R\d+\u0002)/)) {
        const k = /^\u0001R(\d+)\u0002$/.exec(part), q = k && this.refs[+k[1]];
        const t = !q ? unesc(part) : q.cmd === "nameref" ? this.nameText(q.key, true, seen) : this.resolveRef(q, true);
        if (t === null) { cycle = true; break; }
        if (text.length + t.length > NAME_MAX) { text += t.slice(0, NAME_MAX - text.length) + "\u2026"; cut = true; break; }
        text += t;
      }
      seen.delete(key);
      if (cut) this.nameSaid("a title past " + NAME_MAX + " characters, cut");
      m = cycle ? null : text;
      if ((this.nameTaint ?? 0) === t0) memo.set(key, m);
      else { let at = memoAt.get(key); if (!at) memoAt.set(key, (at = new Map())); at.set(left, m); }
    }
    // (in HTML: the title as made, its markup and formulas kept, the references in it as the title shows them (a \nameref
    //  as text), its own links dropped, as the whole copy is one; worked out once)
    //  (and a title cut at NAME_MAX, references in it or not, as the text it was cut to: what is shown is what was said,
    //  the correctness review's #682 r3 note)
    if (m === null || plain) return m;
    if (m.length > NAME_MAX) return esc(m);
    const html = (this.nameHtml ??= new Map()), bare = (h) => h.replace(/<a\b[^>]*>|<\/a>/g, "");
    if (!html.has(key)) html.set(key, bare(L.name).replace(/\u0001R(\d+)\u0002/g, (_, i) => {
      const q = this.refs[+i]; return !q ? "" : q.cmd === "nameref" ? esc(this.nameText(q.key, true, new Set([key])) ?? "??") : bare(this.resolveRef(q, false));
    }));
    return html.get(key);
  },
  // (a \nameref in math, typeset where it stands: a title not made yet, or with references in it, is taken from the run
  //  before, with that run's own list of references and its own titles worked out: render.mjs mathRef. The run before may be
  //  the one before an edit: what this run itself gives is compared at its end)
  mathName(n) {
    const title = this.labels.get(n.key)?.name;
    if (title !== undefined && !title.includes("\u0001R")) return this.resolveRef(n, "tex");
    if (!this.prior) { (this.mathAhead ??= []).push(n); return "??"; }
    const now = [this.labels, this.bib, this.refs, this.nameMemo, this.nameMemoAt], P = this.prior; let s;
    [this.labels, this.bib, this.refs, this.nameMemo, this.nameMemoAt] = [P.labels, P.bib, P.refs, P.memo ??= new Map(), P.memoAt ??= new Map()];
    try { s = this.resolveRef(n, "tex"); } finally { [this.labels, this.bib, this.refs, this.nameMemo, this.nameMemoAt] = now; }
    this.fromPrior?.push([n, this.nat, s]); return s;
  },
  // (\autoref's text for a label's number, HTML; docnames.mjs's where a document renames them)
  autoText(L, num, r) {
    const k = L.auto ?? this.thms[L.kind]?.shared ?? L.kind, d = AUTO[k];
    if (this.cls === "beamer") return num;
    const docNames = names(); return docNames ? docNames.auto(this, k, num, r.names ?? this.nm, r.key) : d ? d + " " + num : num;
  },
  // (\hyperref[key]{text}: both ends wait until the label is known, linkEnd, and the text stays between them, so that a
  //  title with it can still be copied by \nameref. The references in it keep their text alone, as \ref* does)
  linkTo(key, h) {
    h = h.replace(/<a\b[^>]*>|<\/a>/g, "").replace(/\u0001R(\d+)\u0002/g, (_, k) => this.refPh({ ...this.refs[+k], star: true }));
    return this.refPh({ cmd: "hyperref", key }) + h + this.refPh({ cmd: "hyperref", key, end: true });
  },
  linkEnd(r, plain, L) { return plain || !L?.id ? "" : r.end ? "</a>" : '<a class="ref" href="#' + L.id + '">'; },
  // (each kind of cut said once, as a problem)
  nameSaid(why) { (this.nameWhy ??= new Set()).has(why) || (this.nameWhy.add(why), this.problem("expansion", "\\nameref: " + why)); },
  // cleveref's \cref and \Cref, with its defaults (TeX Live's; the correctness review's digest, gap 2): each kind named ("section 1",
  // "eq. (1)", "fig. 1"), the keys of one kind together, the kinds in the order they first come, each kind's sorted,
  // runs of three or more as "a to c"; "and" between two, commas and a last "and" between more (between kinds, ", and");
  // \Cref names the first kind capitalized; keys with no label, "??" each
  cref(r, plain) {
    const groups = new Map();
    for (const key of r.key.split(",").map((k) => k.trim()).filter(Boolean)) {
      const L = this.labels.get(key), kind = L ? L.ckind ?? L.kind : "\u0000";
      if (!groups.has(kind)) groups.set(kind, []);
      groups.get(kind).push(L ?? { missing: key });
    }
    const num = (L) => String(L.text).split(".").map(Number);
    const cmp = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1); return 0; };
    const next = (a, b) => { const x = num(a), y = num(b); return x.length === y.length && x.slice(0, -1).join() === y.slice(0, -1).join() && y.at(-1) === x.at(-1) + 1; };
    const and = (xs, oxford) => xs.length < 3 ? xs.join(" and ") : xs.slice(0, -1).join(", ") + (oxford ? ", and " : " and ") + xs.at(-1);
    const parts = [...groups].map(([kind, Ls], g) => {
      // (keys with no label: "??" each, together, as cleveref prints them: "????" for two)
      if (kind === "\u0000") return Ls.map((x) => plain ? "??" : '<span class="missing" title="' + esc(x.missing) + '">??</span>').join("");
      Ls.sort(cmp);
      const show = (L) => {
        // (an equation's \tag: typeset, as \ref does)
        if (L.tex !== undefined) { const r = this.tagRef(L, plain), h = kind === "equation" ? "(" + r + ")" : r; return plain ? h : L.id ? '<a class="ref" href="#' + L.id + '">' + h + "</a>" : h; }
        const t = kind === "equation" ? "(" + L.text + ")" : L.text; return plain ? t : L.id ? '<a class="ref" href="#' + L.id + '">' + esc(t) + "</a>" : esc(t);
      };
      const items = [];
      for (let i = 0; i < Ls.length; ) { let j = i; while (j + 1 < Ls.length && next(Ls[j], Ls[j + 1])) j++; if (j - i >= 2) items.push(show(Ls[i]) + " to " + show(Ls[j])); else for (let k = i; k <= j; k++) items.push(show(Ls[k])); i = j + 1; }
      const th = this.thms[kind]?.title.toLowerCase(), nm = CREF[kind] ?? (th ? [th, th + "s"] : null);
      let name = nm ? nm[Ls.length > 1 ? 1 : 0] : "";
      if (name && r.cmd === "Cref" && g === 0) name = CREF_CAP[name] ?? name[0].toUpperCase() + name.slice(1);
      // (a theorem's name is the document's own text: escaped in HTML (the correctness review, REF682-HTML-1))
      return (name ? (plain ? name : esc(name)) + " " : "") + and(items, false);
    });
    return and(parts, true);
  },
});
}
