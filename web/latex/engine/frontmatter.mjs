// Journal classes' front matter, a chunk of its own (dist/sagebrush-latex-frontmatter.js, web/build.ts): the authors,
// affiliations, notes, abstract and keywords as revtex4-1/4-2 (APS, AIP), aastex (AAS) and elsarticle (Elsevier) print
// them, judged on TeX Live's output (these classes are LPPL: their documentation and output only, never their source).
// Fetched by the worker for a document of one of those classes (render.mjs FM_CLASS: the class says it, or
// pipeline.mjs declaresFrontmatter before the first render), installed by the host (render.mjs installFrontmatter),
// and then the document is rendered again; the CLI and the tests install it at once.
// Installing is for the worker's life, and the next document may be an article: every override here acts only when the
// render's own this.fm is set (render.mjs, at the class), and otherwise does exactly what the core did.
// SageTeX: a field's items are shown (so run) only when the block that prints them is printed, as the core's title
// fields are (render.mjs captured/sageShown): each field here is captured, and its items marked shown by fmBlock.
let esc = null, Flow = null;

// (the footnote marks, in order: revtex's and aastex's ∗ † ‡ ...; elsarticle's corresponding marks ∗, ∗∗, ...)
const MARKS = ["∗", "†", "‡", "§", "¶", "‖"];
const mark = (k) => MARKS[k % MARKS.length].repeat(1 + Math.floor(k / MARKS.length));
const alph = (n) => { let s = ""; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s; return s; };
// ("A", "A and B", "A, B, and C": revtex's and aastex's list of names)
const andList = (xs, oxford = true) => xs.length < 2 ? xs.join("") : xs.length === 2 ? xs[0] + " and " + xs[1] : xs.slice(0, -1).join(", ") + (oxford ? "," : "") + " and " + xs[xs.length - 1];
const sup = (s) => (s ? "<sup>" + s + "</sup>" : "");
const hasOpt = (opts, o) => new RegExp("(^|,)\\s*" + o + "\\s*(,|$)").test(opts || "");
const plain = (h) => h.replace(/<[^>]*>/g, "").trim();

/** Called once by render.mjs installFrontmatter. */
export function install(proto, CMDS, deps) {
  ({ esc, Flow } = deps);
  const core = {};
  for (const k of ["author", "email", "address", "maketitle", "keywords"]) core[k] = CMDS[k];
  // (an override for the journal classes only: the core's command for any other document)
  const only = (name, fn) => { const base = core[name]; CMDS[name] = function (...a) { return (this.fm ? fn : base).apply(this, a); }; };
  // (a command the core doesn't know: these classes' meaning, else the core's unknown command, as before)
  const own = (name, fn) => { CMDS[name] = function (nodes, i, ctx, flow) { if (!this.fm) { this.unk(name, flow, ctx.st); return i; } return fn.call(this, nodes, i, ctx, flow); }; };
  const fa = (R) => (R.fa ??= { items: [], cortext: new Map(), plain: [], titleNotes: [], kwKeys: [] });
  // (an argument rendered with its SageTeX items' keys, shown only if the block printing it is)
  const cap = (R, a, ctx) => R.captured(() => R.inline(a, ctx));
  // (a note on the last author or affiliation given, as TeX marks it)
  // (a note's [prefix], typeset, its trailing space kept: \email[Contact: ]{...})
  const prefix = (R, o, ctx) => (o ? R.inline(o, ctx) + (/\s$/.test(R.str(o)) ? " " : "") : "");
  const note = (R, h, keys) => { const F = fa(R), at = F.items[F.items.length - 1]; (at ? (at.notes ??= []) : F.titleNotes).push({ h, keys }); };

  only("author", function (nodes, i, ctx) {
    const F = fa(this), [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0);
    const au = { t: "a", labels: this.fm === "els" && o ? this.str(o).split(",").map((s) => s.trim()).filter(Boolean) : [], corr: [] };
    F.items.push(au); [au.name, au.keys] = cap(this, a, ctx);
    this.meta.author = (this.meta.author || "") + au.name;
    return j;
  });
  // (elsarticle's key=value affiliation: its values in the order written, joined by commas, each typeset as TeX would)
  const kvValues = (R, a, ctx) => {
    const parts = [[]];
    for (const x of a) { if (x.t !== "g" && R.str([x]) === ",") parts.push([]); else parts[parts.length - 1].push(x); }
    const vals = [], keys = [];
    for (const p of parts) {
      const k = p.findIndex((x) => x.t !== "g" && R.str([x]) === "=");
      if (k < 0) continue;
      const v = p.slice(k + 1), [h, ks] = R.captured(() => R.inline(v, ctx));
      if (plain(h)) { vals.push(h.trim()); keys.push(...ks); }
    }
    return [vals.join(", "), keys];
  };
  const affil = function (nodes, i, ctx) {
    const F = fa(this), [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0);
    const [h, keys] = this.fm === "els" && /^\s*\w+\s*=/.test(this.str(a)) ? kvValues(this, a, ctx) : cap(this, a, ctx);
    F.items.push({ t: "f", key: o ? this.str(o).trim() : null, h, keys });
    return j;
  };
  own("affiliation", affil);
  only("address", affil);
  // (revtex's \altaffiliation[prefix]{place}: a note, the place with its prefix if one is given (none by default))
  own("altaffiliation", function (nodes, i, ctx) {
    const [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0), [h, keys] = cap(this, a, ctx);
    note(this, prefix(this, o, ctx) + h, keys);
    return j;
  });
  // (an email: revtex's and aastex 6's a note, with its [prefix] if given; aastex 7's isn't printed in the title block)
  only("email", function (nodes, i, ctx) {
    const [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0), [h, keys] = cap(this, a, ctx);
    if (this.fm === "rev" || (this.fm === "aas" && !/^aastex7/.test(this.cls || ""))) note(this, prefix(this, o, ctx) + h, keys);
    return j;
  });
  // (elsarticle's \ead[url]{address}: the note "Email address: address (author)")
  own("ead", function (nodes, i, ctx) {
    const F = fa(this), [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0), [h, keys] = cap(this, a, ctx);
    const au = [...F.items].reverse().find((x) => x.t === "a");
    F.plain.push({ h: (o && /url/i.test(this.str(o)) ? "URL: " : "Email address: ") + h + (au ? " (" + plain(au.name) + ")" : ""), keys });
    return j;
  });
  // (elsarticle: \corref{key} on an author, \cortext[key]{text} the note it marks: ∗, ∗∗, ... in \cortext's order)
  own("corref", function (nodes, i) { const [a, j] = this.arg(nodes, i), F = fa(this), au = [...F.items].reverse().find((x) => x.t === "a"); if (au) au.corr.push(this.str(a).trim()); return j; });
  own("cortext", function (nodes, i, ctx) {
    const [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0), [h, keys] = cap(this, a, ctx);
    fa(this).cortext.set(o ? this.str(o).trim() : "", { h, keys });
    return j;
  });
  // (elsarticle's keyword separator: a comma, the spaces around it dropped (keyword below))
  own("sep", function (nodes, i, ctx, flow) { flow.html("\u0003", ctx.st); return i; });
  // (aastex's \correspondingauthor{name}: a note, "Corresponding author: name")
  own("correspondingauthor", function (nodes, i, ctx) {
    const [a, j] = this.arg(nodes, i), [h, keys] = cap(this, a, ctx);
    fa(this).plain.push({ h: "Corresponding author: " + h, keys }); return j;
  });
  // (the title block printed where the first \maketitle is, from what was given before it; these classes print it once)
  only("maketitle", function (nodes, i, ctx, flow) { if (!this.titleSeen) { this.titleSeen = true; flow.block(this.fmBlock()); } return i; });
  // (\keywords: in the block (aastex's always, revtex's with showkeys only); after the block, where written)
  only("keywords", function (nodes, i, ctx, flow) {
    const [a, j] = this.arg(nodes, i), [h, keys] = cap(this, a, ctx);
    if (this.fm === "rev" && !hasOpt(this.clsOpt, "showkeys")) return j;
    if (this.titleSeen) { flow.block('<div class="keywords"><i>Keywords:</i> ' + h + "</div>"); for (const k of keys) this.sageShown.add(k); }
    else { this.meta.keywords = h; fa(this).kwKeys = keys; }
    return j;
  });

  Object.assign(proto, {
    // (the class's kind, for render.mjs's this.fm: revtex's, aastex's or elsarticle's)
    fmKind(cls) { return /^revtex/.test(cls) ? "rev" : /^aastex/.test(cls) ? "aas" : cls === "elsarticle" ? "els" : null; },
    // (render.mjs sec(), first: a \thanks is a note on the author or affiliation before it, not the article's title
    //  note; aastex prints its title block before its first section, as TeX does; false: the core goes on)
    fmSec(n, ctx, flow) {
      if (n.cmd === "thanks") { const [h, keys] = this.captured(() => this.inline(n.kids, ctx)); note(this, h, keys); return true; }
      if (this.fm === "aas" && !this.titleSeen && n.cmd !== "footnote" && n.cmd !== "caption") { this.titleSeen = true; flow.block(this.fmBlock()); }
      return false;
    },
    // the environments these classes give a meaning (render.mjs env(), first): true when handled here
    fmEnv(env, n, ctx, flow) {
      const kind = this.fm;
      if (env === "abstract") {
        if (this.titleSeen) return false;
        const f = new Flow(false), head = kind === "aas" ? '<div class="abshead">ABSTRACT</div>' : kind === "els" ? '<div class="abshead" style="text-align:left">Abstract</div>' : "";
        const b = f.open("div", ' class="abstract"', head); this.walk(n.kids, ctx, f); f.close(b);
        const h = f.finish().join("");
        // (aastex: printed only with its title block, at the first section or \maketitle; revtex and elsarticle: in the
        //  block where \maketitle or the frontmatter's end prints it, else where written)
        if (kind === "aas") { (fa(this).abs ??= []).push(h); return true; }
        (this.abstracts ??= []).push(h); flow.block("\u0001A" + (this.abstracts.length - 1) + "\u0002");
        return true;
      }
      // (elsarticle: the front matter's end prints the title block, the abstract and keywords in it)
      if (env === "frontmatter" && kind === "els") { this.walk(n.kids, ctx, flow); if (!this.titleSeen) { this.titleSeen = true; flow.block(this.fmBlock()); } return true; }
      if (env === "keyword" && kind === "els") {
        const [h, keys] = this.captured(() => this.inline(n.kids, ctx));
        this.meta.keywords = h.replace(/\s*\u0003\s*/g, ", ").trim(); fa(this).kwKeys = keys;
        return true;
      }
      // (revtex's and aastex's acknowledgments: a heading, ACKNOWLEDGMENTS, but none in Physical Review Letters' style)
      if (env === "acknowledgments" || env === "acknowledgements") {
        const prl = kind === "rev" && hasOpt(this.clsOpt, "prl");
        const b = flow.open("div", ' class="ack"', prl ? "" : '<div class="abshead">ACKNOWLEDGMENTS</div>'); this.walk(n.kids, ctx, flow); flow.close(b);
        return true;
      }
      return false;
    },
    // (render.mjs titleHtml, first: a title placeholder left by the core, as the class prints it; null for any other class)
    fmTitle() { return this.fm ? this.fmBlock() : null; },
    // the title block as the class prints it, from what was given so far, with the abstracts written before it (theirs
    // where written become empty); the SageTeX items of what it prints are marked shown
    fmBlock() {
      const m = this.meta, F = fa(this), shown = [];
      const show = (keys) => { if (keys) shown.push(...keys); };
      // (the authors in order, each with its affiliations: revtex, aastex and an unkeyed elsarticle give an affiliation to
      //  every author since the last one; a keyed elsarticle's go by their keys)
      const authors = [], affs = [];
      let pending = [];
      const affIndex = (x) => { let k = affs.findIndex((y) => y.h === x.h && y.key === x.key); if (k < 0) { affs.push({ h: x.h, key: x.key, notes: [] }); k = affs.length - 1; } return k; };
      for (const x of F.items) {
        if (x.t === "a") { if (pending.length && pending.every((p) => p.affs.length)) pending = []; x.affs = []; pending.push(x); authors.push(x); continue; }
        const k = affIndex(x); affs[k].notes.push(...(x.notes || []));
        for (const p of pending) if (!p.affs.includes(k)) p.affs.push(k);
      }
      const keyed = this.fm === "els" && (authors.some((a) => a.labels.length) || affs.some((f) => f.key));
      if (keyed) { const byKey = new Map(affs.map((f, k) => [f.key, k])); for (const a of authors) a.affs = a.labels.map((l) => byKey.get(l)).filter((k) => k !== undefined); }
      // (notes: one mark for one text, marks in the order the block prints them)
      const notes = [], noteMark = (ns) => (ns || []).map((n) => { let k = notes.findIndex((x) => x.h === n.h); if (k < 0) { notes.push(n); k = notes.length - 1; } return mark(k); }).join("");
      const authorNames = (a) => { show(a.keys); return a.name; };
      for (const f of affs) f.keys = F.items.filter((x) => x.t === "f" && x.h === f.h && x.key === f.key).flatMap((x) => x.keys || []);
      const affText = (k) => { show(affs[k].keys); return affs[k].h; };
      let block = "";
      const numbered = this.fm === "aas" || (this.fm === "rev" && (hasOpt(this.clsOpt, "superscriptaddress") || (hasOpt(this.clsOpt, "aip") && !hasOpt(this.clsOpt, "groupedaddress"))));
      if (keyed) {
        const corr = [...F.cortext.keys()];
        const names = authors.map((a) => authorNames(a) + sup([...a.affs.map((k) => alph(k)), ...a.corr.filter((c) => corr.includes(c)).map((c) => "∗".repeat(corr.indexOf(c) + 1))].join(",")));
        block = (names.length ? '<div class="author">' + names.join(", ") + "</div>" : "") + affs.map((f, k) => '<div class="institute">' + sup(alph(k)) + affText(k) + "</div>").join("");
      } else if (numbered) {
        // (numbered affiliations: aastex always, revtex with superscriptaddress or AIP's style; APS's revtex puts a comma
        //  before the number of every author but the last; AIP's numbers its affiliations "1)")
        const aip = this.fm === "rev" && hasOpt(this.clsOpt, "aip"), rev = this.fm === "rev" && !aip;
        const names = authors.map((a, k) => authorNames(a) + sup(noteMark(a.notes)) + (rev && a.affs.length && k < authors.length - 1 ? "," : "") + sup(a.affs.map((x) => x + 1).join(", ")));
        if (names.length) block = '<div class="author">' + (rev ? names.slice(0, -1).join(" ") + (names.length > 1 ? " and " : "") + names[names.length - 1] : andList(names, aip)) + "</div>";
        block += affs.map((f, k) => '<div class="institute">' + sup(k + 1 + (aip ? ")" : "")) + " " + affText(k) + sup(noteMark(f.notes)) + "</div>").join("");
      } else {
        // (revtex, and an unkeyed elsarticle: authors with the same affiliations together, "A and B", wherever they are in
        //  the list, the groups in the order of their first author; their affiliations below, joined by "and")
        const groups = [];
        for (const a of authors) { const key = a.affs.join(","), g = groups.find((x) => x.key === key); if (g) g.as.push(a); else groups.push({ key, as: [a], affs: a.affs }); }
        for (const g of groups) {
          block += '<div class="author">' + andList(g.as.map((a) => authorNames(a) + sup(noteMark(a.notes)))) + "</div>" +
            (g.affs.length ? '<div class="institute">' + g.affs.map((k) => affText(k) + sup(noteMark(affs[k].notes))).join(" and ") + "</div>" : "");
        }
      }
      // (revtex's date, "(Dated: ...)", only when a \date is given and isn't empty (none without one, as TeX's output);
      //  aastex and elsarticle print none in the title block)
      const date = this.fm === "rev" && m.date != null && m.date !== "" ? m.date : "";
      if (date) show(this.metaSage.date);
      if (m.title) show(this.metaSage.title);
      const kw = m.keywords ? '<div class="keywords"><i>Keywords:</i> ' + m.keywords + "</div>" : "";
      if (kw) show(F.kwKeys);
      noteMark(F.titleNotes);
      const corrNotes = [...F.cortext.values()].map((c, k) => { show(c.keys); return "∗".repeat(k + 1) + " " + c.h; });
      for (const n of notes) show(n.keys);
      for (const p of F.plain) show(p.keys);
      const all = [...corrNotes, ...notes.map((n, k) => mark(k) + " " + n.h), ...F.plain.map((p) => p.h)];
      // (the abstracts written so far: here, and empty where written; aastex's, kept for its block)
      const abs = [...(this.abstracts || []), ...(F.abs || [])].join(""); if (this.abstracts) this.abstracts = this.abstracts.map(() => ""); F.abs = [];
      for (const k of shown) this.sageShown.add(k);
      return '<div class="titleblock">' + (m.title ? '<div class="title">' + m.title + "</div>" : "") + block + (date ? '<div class="date">(Dated: ' + date + ")</div>" : "") +
        "</div>" + abs + kw + (all.length ? '<div class="thanks">' + all.map((t) => "<div>" + t + "</div>").join("") + "</div>" : "");
    },
  });
}
