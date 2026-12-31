// natbib's citations: its options, \citep, \citet and \cite by number, by author and year, and raised ([super]), and an
// author-year label's parts, a lazy chunk (dist/sagebrush-latex-natbib.js): the main group reads the options and the
// citations' marks (demo-machine.mjs) and asks for this when a document loads natbib (render.mjs: needNatbib;
// pipeline.mjs declaresNatbib preloads it). Every rule is TeX Live's output (natbib is LPPL: its documentation and output
// only). The CLI and the tests install it at once.

// (the punctuation \bibliographystyle gives natbib, as pdflatex sets each of TeX Live's 336 styles, the first one named; the
//  others leave it "(Ann, 2000; Bob, 2001)". br: the brackets; sep: between citations; aysep: between author and year; dot:
//  the list's labels "1." instead of "[1]")
const SQ = { br: "[]", sep: ", " }, NUM = { ...SQ, aysep: " ", numbers: true }, AGU = { br: "[]" }, AGSM = { sep: ", ", aysep: " " };
const STYLES = { __proto__: null, plainnat: SQ, abbrvnat: SQ, unsrtnat: SQ, plain: NUM, abbrv: NUM, unsrt: NUM, alpha: NUM, agu: { ...AGU, yy: ", " }, named: AGU, aa: { aysep: " " }, agsm: AGSM, kluwer: AGSM,
  dcu: { aysep: "; " }, cospar: { numbers: true, br: "//", sep: ", ", aysep: " ", yy: "", dot: true }, esa: { numbers: true, br: ["(Ref. ", ")"], sep: ", ", aysep: " ", yy: "", dot: true }, nature: { numbers: true, sup: true, supSep: ",", aysep: " ", yy: ", ", dot: true } };
// (\citestyle's own, \bibliographystyle's too; and more that set natbib's usual punctuation)
const CITESTYLES = { __proto__: null, ...STYLES, egu: {}, egs: {}, anngeo: {}, copernicus: {}, chicago: {}, nlinproc: {} };
// (acmart's own two)
const ACM = { __proto__: null, acmauthoryear: { br: "[]", aysep: " " }, acmnumeric: { ...SQ, numbers: true } };
const BRACKETS = { __proto__: null, round: "()", square: "[]", curly: "{}", angle: "<>" };
// (a separator before a space, never two: "; ", " and ")
const spaced = (s) => (s + " ").replace(/\s+$/, " ");
const POWN = 0xF0000;
// (\setcitestyle's list, split at the commas outside braces, each item's own outer braces off)
const items = (s) => { const out = [""]; let d = 0; for (const m of s.matchAll(/\\[^]|[^]/g)) { const c = m[0]; if (c === "{") d++; else if (c === "}") d--; if (c === "," && d <= 0) out.push(""); else out[out.length - 1] += c; } return out.map((x) => /^\{([^{}]*)\}$/.exec(x)?.[1] ?? x); };
// (\citealt and \citealp: \citet and \citep without the brackets; REVTeX's \onlinecite too, on the line even where the
//  numbers are raised, and its \textcite is \citet)
const NAMED = new Set(["citealt", "citealp", "onlinecite"]), REV = new Set(["onlinecite", "textcite"]), TEXT = new Set(["citet", "citealt", "textcite"]);
// (\Citet and the rest: the author's first letter a capital, "De la Cruz et al. (2001)", only in author-year citations, as
//  pdflatex sets them)
const capital = (on, h) => (on ? h.replace(/^((?:&#?\w+;|[^\p{L}<&])*)(\p{Ll})/u, (_, a, c) => a + c.toUpperCase()) : h);
// (the title's fields: set where \maketitle prints them, in its order)
const FIELDS = ["title", "subtitle", "author", "institute", "date"], ELS = [...FIELDS, "address", "affiliation"];   // (elsarticle prints the addresses after the authors)

const NAT_STYLES = /^(?:(plain|abbrv|unsrt|alpha|cospar|esa|nature)|(?:plain|abbrv|unsrt)nat|agu|named|aa|agsm|kluwer|dcu|egu|egs|anngeo|copernicus|chicago|nlinproc)$/;   // ([1]: by number)
// (natbib's \setcitestyle, \bibpunct and \citestyle, each [its number, its group's depth, itself: name, 1 in the document,
//  arguments], all in order (sb:nst), and the numbers of those whose group is still open (sb:nsl): part of what they set
//  outlives the group (natbib.mjs natSet). One given again in the same group, or after its group ended with none still open
//  given since (which may have read what it left), counts where it is last, so the list doesn't grow with the source; an argument past 1,000 characters is cut)
/** Machine.prototype.natSetting: nm, how many arguments it has; demo-machine.mjs's natLab and ungroup */
export function setting(nm, n, natLab, ungroup) {
  const o = nm === "bibpunct" ? this.readOptRaw() : null, g = nm !== "setcitestyle", a = Array.from({ length: n }, () => { const t = this.readArgShortRaw(); return g ? t : ungroup(t); }), bp = nm === "bibpunct", s = a.map((t) => { const r = bp ? this.toks2str(t) : ""; return (bp && !r.includes("@") ? r : this.toks2str(this.expanded(t))).slice(0, 1000); }), x = bp ? this.toks2str(a[3]).slice(0, 1000) : s[0];   // (expanded; \bibpunct's where it is used, natNow, unless a name has an @)
  if (bp) s[3] = x;
  let v, d = 0;   // (the mode it sets, undefined for none; null for a \citestyle natbib doesn't know, which changes nothing)
  if (nm === "bibpunct") v = /^[ns]$/.test(x);
  else if (nm === "citestyle") { const s = NAT_STYLES.exec(x) ?? (this.getS("sb:acm") && /^acm(?:(numeric)|authoryear)$/.exec(x)); v = s ? !!s[1] : null; }
  else for (const o of x.replace(/\\[^]|[^]/g, (c) => { d += (c === "{") - (c === "}"); return c === "," && d > 0 ? ";" : c; }).split(",")) if (/^{?authoryear}?$/.test(o)) v = false; else if (/^{?(numbers|super)}?$/.test(o)) v = true;
  if (v !== null) { if (v !== undefined) { this.setS("sb:natset", "1", g); this.setS("sb:natnum", v ? "1" : "", g); } if (this.getS("sb:indoc")) natLab(this); }
  const op = JSON.stringify([nm, this.getS("sb:indoc") ? 1 : 0, o && this.toks2str(o).slice(0, 1000), ...s]), depth = this.groups.length;
  const all = JSON.parse(this.getS("sb:nst") || "[]"), here = JSON.parse(this.getS("sb:nsl") || "[]"), id = 1 + (all.at(-1)?.[0] ?? 0);
  const open = all.findLastIndex(([i]) => here.includes(i)), kept = all.filter(([i, d, x], k) => x !== op || (here.includes(i) ? d !== depth : k < open)).slice(-63);
  this.setS("sb:nst", JSON.stringify([...kept, [id, depth, op]]), true);
  this.setS("sb:nsl", JSON.stringify([...here.filter((i) => kept.some((k) => k[0] === i)), id]));
}

export function install(R, { esc, htmlPlain, TAG_MARK, revMode }) {
class Natbib {
  // (what natbib's citations need of the whole document, read once: its first \bibliographystyle; whether every
  //  \bibitem of every list has a natbib label (one without, and natbib numbers them all); and each key's first citation,
  //  in the order TeX sets them (a footnote's where it stands, one in math too, a title's where the first \maketitle prints
  //  it, or nowhere): longnamesfirst names every author there)
  natScan() {
    if (this.natDoc) return this.natDoc;
    const F = this.cls === "elsarticle" ? ELS : FIELDS, d = { style: null, ay: true, more: [], list: false }, seen = new Set(), title = new Map();
    // (a citation, its keys' first ones marked)
    const cite = (n) => { const first = n.key.split(",").map((k) => k.trim()).filter((k) => k && !seen.has(k)); for (const k of first) seen.add(k); if (first.length) n.first = first; };
    // (late: null where text is set; a title's field when it is given, false, read for its lists only; when it
    //  is printed, a list, of the \thanks notes met, set after the whole title)
    // (the title block: its fields' citations, then their notes')
    const block = () => {
      const fields = F.flatMap((f) => title.get(f) || []), notes = []; title.clear();
      for (const a of fields) walk(a, notes);
      for (const k of notes) walk(k, []);
    };
    // (a hook's code, \AddToHook{cmd/maketitle/after}{...}, isn't run here: not read)
    const walk = (nodes, late = null) => {
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i], cs = this.csName(n);
        if (cs === "AddToHook") i = this.arg(nodes, this.opt(nodes, this.arg(nodes, i)[1])[1])[1]; else if (cs === "bibliographystyle" && late !== false) d.style ??= this.str(this.arg(nodes, i)[0]).trim();
        else if (late === null && F.includes(cs)) {
          const [a, j] = this.arg(nodes, this.opt(nodes, i)[1]);
          walk(a, false);
          if (/^a[udf]/.test(cs) && title.has(cs)) title.get(cs).push(a); else title.set(cs, [a]);
          i = Math.max(i, j);
        } else if (late === null && (cs === "maketitle" || cs === "titlepage")) block(); else if (n.t === "R" && late !== false && /cite/.test(n.cmd)) cite(n);
        // (one after the list turns numbers into no authors and years: the list's letters are gone by then)
        if (n.t === "natbib" && n.more) d.more.push(d.list ? n.opt.replace(/\bauthoryear\b/g, "") : n.opt);
        if (n.t === "e" && n.env === "thebibliography") d.list = true, n.kids.forEach((k, m) => { if (d.ay && this.csName(k) === "bibitem") { const o = this.opt(n.kids, m)[0]; d.ay = !!o && !!this.ayLabel(o); } });
        if (n.kids) { if (n.cmd === "thanks" && late) late.push(n.kids); else walk(n.kids, late); }
        // (elsarticle prints the title block at the front matter's end; its abstract is typeset before it, where written)
        if (n.env === "frontmatter" && late === null && this.cls === "elsarticle") block();
      }
    };
    walk(this.nodes);
    return this.natDoc = d;
  }
  // (\usepackage[...]{natbib}'s options and the class's, which LaTeX passes on (aastex sets its own, longnamesfirst aside),
  //  in natbib's order of them, not the document's: authoryear over numbers and super, curly over angle over square over
  //  round, semicolon over comma. Without a bracket or separator option, or numbers, \bibliographystyle's punctuation,
  //  except under aastex and elsarticle)
  natOpts(opt, more) {
    // (loaded twice, or by the class first: the first time counts; and not after a list, where LaTeX stops at it)
    if (more || this.nat || this.bib.size) return;
    // (elsarticle's \biboptions, wherever it is: the class's options and the document's together)
    const doc = this.natScan(); if (doc.more.length) opt = [...new Set([opt, ...doc.more].join(",").split(","))].join(",").slice(0, 1000);
    // (these classes load it before the document does, with their own options)
    const last = String(this.clsOpt).split(",").filter((x) => /^\s*natbib\s*(=|$)/.test(x)).pop() ?? "";
    const set = /^revtex4(-[12])?$/.test(this.cls) || (this.cls === "acmart" && !/=\s*\{?\s*false/.test(last)), rev = /^revtex/.test(this.cls), co = (re) => rev && re.test("," + String(this.clsOpt).replace(/\s/g, "") + ",");
    // (revtex's: rmp's authors and years, its \cite \citep's; aip's raised numbers and revtex4's and 4-1's prb's, a note after "¹ (p. 2)")
    const v = this.cls?.slice(6), { soc, auth, j, ay } = rev ? revMode(this.cls, this.clsOpt) : {}, rmp = j === "rmp", aipAy = ay && !rmp, raised = rev && !ay && (!!soc || (/^pr(b|stper)$/.test(j) && v !== "4-2"));
    // (the style REVTeX names itself, as its .aux file shows: \bibstyle{aipnum4-2})
    const revStyle = () => (rmp ? "apsrmp" : auth ? "aipauth" : soc === "aapm" ? "aapmrev" : soc ? soc + "num" : "apsrev") + v.replace(/^4$/, "");
    // (the style it names itself writes a year whole, "in press", where the control entry the class writes for it says so: 4-1 under
    //  longbibliography, 4-2 under rmp without nolongbibliography; else its last four characters)
    const long = rev && String(this.clsOpt).split(",").map((x) => x.trim()).filter((x) => /^(no)?longbibliography$/.test(x)).pop(), whole = rev && !soc && (v === "4-1" ? long === "longbibliography" || j === "prstper" : v === "4-2" && rmp && long !== "nolongbibliography");
    if (set) opt = rmp ? "authoryear,sort" : aipAy ? "authoryear" : "numbers,sort&compress" + (raised ? ",super" : ""); else if (this.cls === "achemso") opt = "numbers,super,sort&compress";
    const aas = /^aastex/.test(this.cls || ""), names = (s) => String(s || "").split(",").map((x) => x.trim());
    const o = new Set([...names(opt), ...names(this.clsOpt).filter((x) => !(aas || set) || x === "longnamesfirst")]), has = (...xs) => xs.some((x) => o.has(x));
    const num = !has("authoryear") && has("numbers"), sup = !has("authoryear") && has("super");
    const br = has("curly") ? "{}" : has("angle") ? "<>" : has("square") ? "[]" : has("round") ? "()" : "", semi = has("colon", "semicolon"), comma = !semi && (has("comma") || num);
    const nat = this.nat = { numbers: num || sup, sup, sort: has("sort", "sort&compress"), compress: has("compress", "sort&compress"), lnf: has("longnamesfirst"),
      supBr: br, supSep: comma ? "," : ";", br: br || (num ? "[]" : "()"), sep: comma ? ", " : "; ", aysep: aas || (rev && set && !rmp && num) ? " " : ", ", yy: ",", note: ", ", dot: false, citep: rmp || (set && !rev), noted: rev, up: (rev && (!!soc || raised)) || co(/,superbib,/), and: /^revtex4-/.test(this.cls) && !aipAy };
    // (as the options leave it, for \setcitestyle in the preamble: natbib then leaves \bibliographystyle's punctuation out)
    this.natBare = { ...nat }; this.natSets = new Map(); this.natOwn = []; this.natKeys = new Map();
    if (!br && !semi && !comma && !sup && !aas && !set && this.cls !== "elsarticle") Object.assign(nat, STYLES[doc.style]);
    nat.ay = !nat.numbers && doc.ay; this.natBase = nat;
    // (for a .bbl made from a .bib, bib.ts: the style that ran, AASTeX's own where none did, and whether by number)
    this.natFor = { style: doc.style || (/^aastex(?:631|701)$/.test(this.cls) ? "aasjournal" : rev ? revStyle() : ""), numbers: num || sup, ...(whole && !doc.style ? { whole } : {}) };
  }
  // (natbib's \setcitestyle, \bibpunct and \citestyle, those in force at a place (demo-machine.mjs's ns), over the options'
  //  punctuation, as pdflatex sets them: each \setcitestyle item changes its own part, spelled exactly (" comma" after a
  //  space is none); \bibpunct's six and \citestyle's change all, a \citestyle natbib doesn't know nothing. on: its group is
  //  open; after it, LaTeX keeps what open=, close= and the separators' items, \bibpunct and \citestyle set, and
  //  forgets round, comma and the like, and numbers or authors: but \cite is still \citep's or \citet's as the last
  //  \bibpunct or \citestyle said (flip), and the next \setcitestyle, or \begin{document}, goes back to it. Once super,
  //  \citeyearpar has no brackets, whatever comes next (once; in the preamble only the last counts);
  //  a list labelled "1." stays so (dot))
  natSet(ns) {
    let n = this.natSets.get(ns); if (n) return n;
    const ops = JSON.parse(ns).map(([on, x]) => [on, ...JSON.parse(x)]), base = ops.some((o) => !o[2]) ? this.natBare : this.natBase, text = (s) => this.natText(s);
    n = { ...base };
    let [open, close] = (base.sup ? base.supBr : base.br) || ["", ""], sep = base.sup ? base.supSep : base.sep, { aysep, yy, note } = base, mode = base.sup ? "s" : base.numbers ? "n" : "a", last = mode, sup = base.sup;
    for (const [on, cmd, doc, o, a, ...more] of ops) {
      if (cmd === "bibpunct") { [open, close, sep] = [a, more[0], more[1]].map(text); last = /^[ns]$/.test(more[2]) ? more[2] : "a"; [aysep, yy] = more.slice(3).map(text); note = o === null ? ", " : text(o); }
      else if (cmd === "citestyle") {
        const S = CITESTYLES[a] ?? (this.cls === "acmart" ? ACM[a] : null); if (!S) continue;
        [open, close] = S.sup ? ["", ""] : S.br || "()"; sep = S.supSep || S.sep || ";"; aysep = S.aysep || ","; yy = S.yy ?? ","; note = ", "; last = S.sup ? "s" : S.numbers ? "n" : "a"; n.dot ||= S.dot;
      } else for (const x of items(a)) {
        const br = BRACKETS[x], v = /^(open|close|citesep|aysep|yysep|notesep)=([\s\S]*)$/.exec(x), t = v && text(v[2]);
        if (!on && !v) continue;
        if (br) [open, close] = br;
        else if (x === "authoryear") last = "a"; else if (x === "numbers") last = "n"; else if (x === "super") last = "s";
        else if (x === "comma") sep = ","; else if (x === "semicolon" || x === "colon") sep = ";";
        else if (v) { if (v[1] === "open") open = t; else if (v[1] === "close") close = t; else if (v[1] === "citesep") sep = t; else if (v[1] === "aysep") aysep = t; else if (v[1] === "yysep") yy = t; else note = t; }
      }
      if (on || !doc) { mode = last; sup = (!!doc && sup) || mode === "s"; }
    }
    Object.assign(n, { br: [open, close], supBr: open || close ? [open, close] : "", sep: spaced(sep), supSep: sep.trimEnd(), aysep: spaced(aysep), yy, note, sup: mode === "s", numbers: mode !== "a", flip: (mode === "a") !== (last === "a"), once: sup });
    n.ay = !n.numbers && this.natScan().ay;
    this.natSets.set(ns, n);
    return n;
  }
  // (one of those punctuations as text; what has math or a font of its own is typeset, a character of its own (POWN) in its
  //  place until it is printed, natPunct)
  natText(s) {
    s = s.replace(/\\([lr])brack(?![A-Za-z]) ?/g, (_, c) => (c === "l" ? "[" : "]")).replace(/\\[()]/g, "$");
    const p = this.labelHtml(s, true); if (!/\$|\\(?:textbf|textit|emph)/.test(s)) return p;
    // (one character for each different text, however often it is set; past the last of them, as plain text)
    let n = this.natKeys.get(s);
    if (n === undefined) { if ((n = this.natOwn.length) >= 0xFFFE) return p; this.natKeys.set(s, n); this.natOwn.push([p.trim(), this.labelHtml(s, false).trim(), TAG_MARK + s.trim() + TAG_MARK]); }
    const [, a, z] = /^(\s*)[^]*?(\s*)$/.exec(s.replace(/[{}]/g, "").replace(/~/g, "\u00a0")); return a + String.fromCodePoint(POWN + n) + z;
  }
  natPunct(s, plain) { return (plain ? s : esc(s)).replace(/[\u{F0000}-\u{FFFFD}]/gu, (c) => this.natOwn[c.codePointAt(0) - POWN]?.[plain === "tex" ? 2 : plain ? 0 : 1] ?? c); }
  // (the note after, its separator before it)
  postNote(r, plain) { return r.opt ? this.natPunct(this.nat.note, plain) + this.noteHtml(r.opt, plain) : ""; }
  // (a \bibitem's natbib label, its parts as HTML; null if it isn't natbib's. keys: the code items (\sage) of each part,
  //  shown only where a citation prints that part: one the reader never sees is never run)
  natLabel(o, ctx) {
    const L = this.ayLabel(o), h = (ns) => { const [t, ks] = this.captured(() => this.inline(ns, ctx), ""); keys.push(ks); return t; }, keys = [];
    // (none in author-year citations: a list the scan didn't find, in a command's argument that is drawn)
    if (!L) { const t = this.nat.ay ? h(o) : ""; return this.nat.ay ? { short: t, long: t, year: "", y: "", keys: { short: keys[0], long: keys[0], year: [] } } : null; }
    const short = h(L.short), long = L.long ? h(L.long) : short, year = h(L.year);
    return { short, long, year, y: L.y, keys: { short: keys[0], long: keys[L.long ? 1 : 0], year: keys.at(-1) } };
  }
  // (a citation's entries, in the order given, or the bibliography's with sort)
  natFound(r) {
    const found = r.key.split(",").map((k) => k.trim()).filter(Boolean).map((k, n) => ({ k, n, b: this.bib.get(k) }));
    if (this.nat.sort) found.sort((x, y) => (x.b ? x.b.num : Infinity) - (y.b ? y.b.num : Infinity) || 0);
    return found;
  }
  // (one author's citations in a row, by the author as typeset ({Smith} and Smith one author); under longnamesfirst a
  //  key's first citation in the document names every author (its first time in this one only: \citep{a,a}, "(Ann and Al,
  //  2000; Ann, 2000)"); an entry with no author, "(author?)"; one with no year, on its own)
  natGroups(r, found) {
    const first = new Set(this.nat.lnf ? r.first || [] : []), groups = [], dated = (b) => !this.nat.ay || !!b.ay.y;
    for (const { k, b } of found) {
      const long = !!b && (r.all || first.delete(k)), last = groups[groups.length - 1], au = b && ((long ? b.ay?.long : b.ay?.short) || (this.nat.ay ? "" : "(author?)"));
      for (const x of b?.ay?.keys[long ? "long" : "short"] ?? []) this.sageSeen(x);
      if (b && last && last.au === au && dated(b) && dated(last.items[0])) last.items.push(b); else groups.push({ k, au, items: b ? [b] : [] });
    }
    return groups;
  }
  // (numbers, a run of three or more as a range under compress, [1–3] (two stay [1, 2]); a missing key as "?")
  natNums(found, link, plain) {
    const out = [];
    for (let i = 0; i < found.length; i++) {
      const { k, b } = found[i]; let j = i;
      if (b && this.nat.compress) while (Number.isFinite(found[j].b.num) && found[j + 1]?.b?.num === found[j].b.num + 1) j++;
      out.run = j - i >= 2;
      if (out.run) { out.push(link(b) + "\u2013" + link(found[j].b)); i = j; } else out.push(b ? link(b) : this.citeMiss(k, plain));
    }
    return out;
  }
  // (citations joined; revtex4-1's and 4-2's own two commands with "and" before the last, as pdflatex's "1 and 2", "1, 2,
  //  and 6", but not before a range or one author's years together, "1, 3–5")
  natJoin(r, xs, sep, n, run) {
    if (!this.nat.and || !REV.has(r.cmd) || xs.length < 2 || run) return xs.join(sep);
    return xs.slice(0, -1).join(sep) + (n === 2 ? " and " : sep.trimEnd() + " and ") + xs.at(-1);
  }
  // (natbib's numbers, as TeX Live's natbib sets them: [3, 1] in the order given; \citet as each entry's author then its
  //  number, one author's together, "Ann [1, 2], Bob [3]"; a note last, inside the brackets; a prenote before every one of
  //  \citet's numbers. Also what natbib falls back to when an entry has no author and year, in its options' brackets: "(1; 2)")
  natCite(r, plain) {
    if (r.cmd === "cite" && this.nat.flip && r.opt == null && r.pre == null) r = { ...r, cmd: "citet" };
    if (this.nat.sup && r.cmd !== "onlinecite") return this.natSup(r, plain);
    const link = (b) => (plain ? htmlPlain(b.lab) : '<a href="#' + b.id + '">' + b.lab + "</a>"), found = this.natFound(r);
    const note = this.postNote(r, plain), sep = this.natPunct(this.nat.sep, plain), yy = spaced(this.natPunct(this.nat.yy, plain)), pre = this.preNote(r, plain), [bo, bc] = NAMED.has(r.cmd) ? ["", ""] : [...this.nat.br].map((c) => this.natPunct(c, plain));
    if (!TEXT.has(r.cmd)) { const ns = this.natNums(found, link, plain); return bo + pre + this.natJoin(r, ns, this.nat.sup && !this.nat.and ? this.natPunct(this.nat.supSep, plain) : sep, found.length, ns.run) + note + bc; }
    const groups = this.natGroups(r, found), run = groups.at(-1)?.items.length > 1;
    return this.natJoin(r, groups.map((g, n, gs) => (g.items.length ? (plain ? htmlPlain(g.au) : g.au) + " " + bo + g.items.map((b) => pre + link(b)).join(yy) : this.citeMiss(g.k, plain)) + (n === gs.length - 1 ? note : "") + (g.items.length ? bc : "")), sep, found.length, run);
  }
  // (raised, under super; in math ("tex") TeX's own)
  raised(h, plain) { return h === "" ? "" : plain === "tex" ? TAG_MARK + "$^{" + h.replace(/[{}]/g, "\\$&") + "}$" + TAG_MARK : plain ? h : "<sup>" + h + "</sup>"; }
  // (natbib's super, as pdflatex sets it: \citep's numbers raised, "See²;¹", its notes on the line, "see¹ p. 2"; \citet's
  //  authors with theirs, "Ann¹; Bob²", one author's in a row together, "Ann¹,⁴", the note before at each number and the
  //  note after last, "Ann see¹, p. 7"; "," between under comma or numbers; brackets only if asked for, raised too. In
  //  math ("tex") the raised part is TeX's own, between TAG_MARKs, as a \tag's)
  natSup(r, plain) {
    const yy = this.natPunct(this.nat.yy, !!plain), supSep = this.natPunct(this.nat.supSep, plain), supBr = NAMED.has(r.cmd) || (this.nat.noted && !TEXT.has(r.cmd)) ? "" : this.nat.supBr, found = this.natFound(r);
    const up = (h) => this.raised(h, plain);
    const link = (b) => (plain ? htmlPlain(b.lab) : '<a href="#' + b.id + '">' + b.lab + "</a>");
    const [bo, bc] = supBr ? [...supBr].map((c) => this.natPunct(c, !!plain)) : ["", ""], pre = this.preNote(r, plain);
    if (!TEXT.has(r.cmd)) { const n = up(bo + this.natNums(found, link, plain).join(this.natPunct(this.nat.supSep, !!plain)) + bc), t = r.opt ? this.noteHtml(r.opt, plain) : ""; return this.nat.noted ? n + (t && " (" + t + ")") : pre + n + (t && " " + t); }
    const groups = this.natGroups(r, found);
    return this.natJoin(r, groups.map((g, n, gs) => {
      const note = n === gs.length - 1 ? this.postNote(r, plain) : "";
      if (!g.items.length) return this.citeMiss(g.k, plain) + note;
      const who = plain ? htmlPlain(g.au) : g.au, end = g.items.length - 1;
      // (a bracket raised with the number beside it, or alone where a note comes between)
      return who + (pre ? " " + up(bo) : "") + g.items.map((b, i) => pre + up((i === 0 && !pre ? bo : "") + link(b) + (i === end && !note ? bc : ""))).join(pre ? spaced(yy) : yy.trimEnd()) + (note ? note + up(bc) : "");
    }), spaced(supSep), found.length, groups.at(-1)?.items.length > 1);
  }
  // (a part of a label as a link to its entry, without the label's own links, \href's: HTML has none inside another)
  natLink(b, h) { return h && '<a href="#' + b.id + '">' + h.replace(/<\/?a\b[^>]*>/g, "") + "</a>"; }
  // (natbib's other citations, as pdflatex sets them, their keys apart as \citep's are: \citealt and \citealp;
  //  \citeauthor, \citeyear and \citeyearpar from the labels under numbers too, "(author?)" and "(year?)" without them
  //  (by author and year, nothing); \citeyear*{a}, whose key is the "*", an entry without a year, and then "a".
  //  Under numbers \citeauthor's and \citeyear's notes are not printed, nor \citeyearpar's or its brackets under super; once
  //  super, by author and year, the note after is)
  natAlt(r, plain) {
    if (NAMED.has(r.cmd) || REV.has(r.cmd)) return this.nat.ay ? this.ayCite(r, plain) : this.natCite(r, plain);
    // (\citenum: the entries' numbers, or their own labels, alone, in author-year citations too, on the line under super; \citetext: a bracket,
    //  under super only if asked for)
    if (r.cmd === "citetext") { const c = [...(this.nat.sup ? this.nat.supBr : this.nat.br)][r.end] ?? ""; return this.natPunct(c, plain); }
    if (r.cmd === "citenum") return this.natNums(this.natFound(r), (b) => { const l = b.lab; return plain ? htmlPlain(l) : '<a href="#' + b.id + '">' + l + "</a>"; }, plain).join(this.natPunct(this.nat.sup ? this.nat.supSep : this.nat.sep, plain));
    // (\defcitealias's texts, "(alias?)" for a key without one: \citetalias's one as \citeauthor's, \citepalias's as
    //  \citep's, raised under super)
    if (r.as) {
      const { sup, ay, sep, supSep, noted } = this.nat, raise = sup && r.cmd === "citepalias", E = (s) => (raise && plain === "tex" ? this.natPunct(s, true).replace(/\\[a-z]+$/i, "$& ") : this.natPunct(s, raise ? !!plain : plain));
      // (a citation inside an alias, resolved in its place)
      const inner = (h) => h.replace(/\u0001R(\d+)\u0002/g, (_, k) => this.resolveRef(this.refs[k], false));
      const ts = this.natFound(r).map(({ k, n, b }) => { if (!b) return this.citeMiss(k, plain); const [t, ks] = r.html?.[n] ?? ["", []], h = inner(t); for (const x of ks) this.sageSeen(x); return plain ? htmlPlain(h) : /<a\b/.test(h) ? h : '<a href="#' + b.id + '">' + h + "</a>"; }).join(E(!sup ? sep : raise ? supSep : spaced(supSep)));
      if (r.cmd === "citetalias") return ts + (ay ? this.postNote(r, plain) : "");
      const [bo, bc] = [...(!sup ? this.nat.br : noted ? "" : this.nat.supBr)].map(E), t = (bo ?? "") + (sup ? "" : this.preNote(r, plain)) + ts + (sup ? "" : this.postNote(r, plain)) + (bc ?? "");
      if (!sup) return t;
      // (REVTeX's raised citation has no note before it, and the one after it in parentheses)
      const up = this.raised(t, plain), nt = r.opt ? this.noteHtml(r.opt, plain) : ""; return noted ? up + (nt && " (" + nt + ")") : this.preNote(r, plain) + up + (nt && " " + nt);
    }
    const { sup, ay, lnf, br } = this.nat, first = new Set(lnf ? r.first || [] : []), txt = (h) => (plain ? htmlPlain(h) : h);
    const parts = this.natFound(r).map(({ k, b }) => {
      const au = r.cmd === "citeauthor", part = !au ? "year" : r.all || first.delete(k) ? "long" : "short";
      if (!b && (au || k !== "*")) return this.citeMiss(k, plain);
      for (const x of b?.ay?.keys[part] ?? []) this.sageSeen(x);
      const h = capital(au && r.cap && ay, b?.ay?.[part] || (ay ? "" : au ? "(author?)" : "(year?)"));
      return plain || !b ? txt(h) : this.natLink(b, h);
    }).join(((s) => this.natPunct(s, plain))(sup ? spaced(this.nat.supSep) : this.nat.sep));
    const note = this.postNote(r, plain);
    if (r.cmd !== "citeyearpar") return parts + (ay ? note : "");
    if (sup || this.nat.once) return parts + (ay ? note : "");
    const [bo, bc] = [...br].map((c) => this.natPunct(c, plain));
    return bo + this.preNote(r, plain) + parts + note + bc;
  }
  // (a label with an author and a year, its parts: natbib's, \bibitem[Jones et~al.(1990)Jones, Baker, and Williams]{k}, the
  //  short form before its "(", the year inside (natbib's \natexlab{a} its letter, 1990a), the long form after (none, or
  //  {}: the short); apalike's, [Jones et~al., 1990], at its first comma with a space after; chicago's and others',
  //  [\protect\citeauthoryear{long}{short}{1990}] or {short}{1990}, a letter {a} after either's year, and
  //  \citename{Jones, }1990, at its comma. One that is a single group,
  //  [{Lone(2001)}], is read inside it. Null: no year in it, LaTeX's own label)
  ayLabel(o) {
    const solid = o.filter((n) => !this.isSp(n) && this.csName(n) !== "protect");
    if (solid.length === 1 && solid[0].t === "g") return this.ayLabel(solid[0].kids);
    const text = (ns) => this.str(ns).replace(/[{}~\s]/g, ""), cs = this.csName(solid[0]), args = [];
    // (\natexlab{a}, its argument in its place, the .bbl's \providecommand{\natexlab}[1]{#1})
    const unlab = (ns) => { const out = []; for (let k = 0; k < ns.length; k++) { const n = ns[k]; if (this.csName(n) === "natexlab") continue; out.push(n.t === "g" ? Object.assign({}, n, { kids: unlab(n.kids) }) : n); } return out; };
    const parts = (short, year, long = null) => { year = unlab(year); return { short, year, long: long && text(long) ? long : null, y: text(year) }; };
    while (args.length < 4 && solid[args.length + 1]?.t === "g") args.push(solid[args.length + 1].kids);
    if (cs === "citeauthoryear" && args.length > 2) return parts(args[1], args.slice(2).flat(), args[0]);
    if (cs === "citeauthoryear" || cs === "astroncite") return args.length > 1 ? parts(args[0], args.slice(1).flat()) : null;
    if (cs === "citename") { if (!args.length) return null; o = [...args[0], ...o.slice(o.indexOf(solid[1]) + 1)]; }
    const i = cs === "citename" ? -1 : o.findIndex((n) => this.isChar(n, 40));
    // (an empty short form, [(1999)], is natbib's too: "(, 1999)", as pdflatex's)
    if (i < 0) {
      const comma = (from) => o.findIndex((n, k) => k >= from && this.isChar(n, 44) && k + 1 < o.length && this.isSp(o[k + 1])), a = comma(0);
      if (a < 0) return null;
      const b = comma(a + 1), year = o.slice(a + 2, b < 0 ? o.length : b);
      return text(year) ? parts(o.slice(0, a), year) : null;
    }
    let d = 0, j = -1;
    for (let k = i + 1; k < o.length && j < 0; k++) { if (this.isChar(o[k], 40)) d++; else if (this.isChar(o[k], 41)) { if (d === 0) j = k; else d--; } }
    if (j < 0) return null;
    return parts(o.slice(0, i), o.slice(i + 1, j), o.slice(j + 1));
  }
  // (natbib's author-year citations, as pdflatex sets them (TeX Live's natbib, round): \citep "(Jones et al., 1990)",
  //  aastex's without the comma, "(Jones et al. 1990)"; several "; "-separated, one author's next ones by year alone,
  //  "(Jones et al., 1990, 1991)", and one year's letters together, "2020a,b"; \citet "Jones et al. (1990)", each
  //  author's own parentheses, the note before in each and the note after in the last; \cite \citet's, \citep's with a
  //  note; the starred forms the long author list; a missing key "?")
  ayCite(r, plain) {
    const cmd = r.cmd === "cite" ? (this.nat.citep || this.nat.flip || r.opt != null || r.pre != null ? "citep" : "citet") : r.cmd;
    const [aysep, cs, yy] = [this.nat.aysep, this.nat.sep, this.nat.yy].map((c) => this.natPunct(c, plain)), [bo, bc] = NAMED.has(cmd) ? ["", ""] : [...this.nat.br].map((c) => this.natPunct(c, plain)), pre = this.preNote(r, plain), note = this.postNote(r, plain);
    const txt = (h) => (plain ? htmlPlain(h) : h), link = (b, h) => (plain ? txt(h) : this.natLink(b, h)), found = this.natFound(r), nk = found.length, groups = this.natGroups(r, found);
    // (one year's letters together, "2020a,b", capitals too, and after the year alone, "2020,a"; one year twice, "2000, 2000",
    //  where natbib prints "2000,?" and warns that the entries can't be told apart)
    const LETTERED = /^(.*\d)([A-Za-z]*)$/;
    const years = (g) => g.items.map((b, n) => {
      const p = g.items[n - 1], m = LETTERED.exec(b.ay.y), mp = p && LETTERED.exec(p.ay.y);
      if (m && m[2] && mp && m[1] === mp[1]) return yy + link(b, m[2]);
      for (const x of b.ay.keys.year) this.sageSeen(x);
      return (n ? spaced(yy) : "") + link(b, b.ay.year);
    }).join("");
    // (the author linked as well as each year, as hyperref links them. An entry without a year, [Ann()]: its author alone,
    //  and no brackets: "(Ann)", "Ann")
    const dated = (g) => !!g.items[0].ay.y, who = (g) => link(g.items[0], capital(r.cap, g.au));
    // (\citet's note after in its last group, a missing key's too: "Ann (see 2000); ?, p. 2")
    const run = groups.at(-1)?.items.length > 1;
    if (TEXT.has(cmd)) return this.natJoin(r, groups.map((g, n) => { const nt = n === groups.length - 1 ? note : ""; return !g.items.length ? this.citeMiss(g.k, plain) + nt : dated(g) ? who(g) + " " + bo + pre + years(g) + nt + bc : who(g) + nt; }), cs, nk, run);
    return bo + pre + this.natJoin(r, groups.map((g) => (g.items.length ? who(g) + (dated(g) ? aysep + years(g) : "") : this.citeMiss(g.k, plain))), cs, nk, run) + note + bc;
  }
}
for (const k of Object.getOwnPropertyNames(Natbib.prototype)) if (k !== "constructor") R[k] = Natbib.prototype[k];
}
