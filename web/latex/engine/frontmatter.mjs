// Journal classes' front matter, a chunk of its own (dist/sagebrush-latex-frontmatter.js, web/build.ts): the authors,
// affiliations, notes, abstract and keywords as revtex4-1/4-2 (APS, AIP), aastex (AAS) and elsarticle (Elsevier) print
// them, judged on TeX Live's output (these classes are LPPL: their documentation and output only, never their source).
// Fetched by the worker for a document of one of those classes (render.mjs FM_CLASS: the class says it, or
// pipeline.mjs declaresFrontmatter before the first render), installed by the host (render.mjs installFrontmatter),
// and then the document is rendered again; the CLI and the tests install it at once.
// Installing is for the worker's life, and the next document may be an article: every override here acts only when the
// render's own this.fm is set (render.mjs, at the class), and otherwise does exactly what the core did.
let esc = null, Flow = null;

// (the footnote marks as these classes use them, in order)
const MARKS = ["∗", "†", "‡", "§", "¶", "‖"];
const mark = (k) => MARKS[k % MARKS.length].repeat(1 + Math.floor(k / MARKS.length));
const alph = (n) => { let s = ""; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s; return s; };
// ("A", "A and B", "A, B, and C": revtex's and aastex's list of names)
const andList = (xs, oxford = true) => xs.length < 2 ? xs.join("") : xs.length === 2 ? xs[0] + " and " + xs[1] : xs.slice(0, -1).join(", ") + (oxford ? "," : "") + " and " + xs[xs.length - 1];
const sup = (s) => (s ? "<sup>" + s + "</sup>" : "");
// (elsarticle's key=value affiliation: the values in its documented order, joined by commas; else the text as written)
const ELS_KEYS = ["organization", "addressline", "city", "postcode", "state", "country"];

/** Called once by render.mjs installFrontmatter. */
export function install(proto, CMDS, deps) {
  ({ esc, Flow } = deps);
  const core = {};
  for (const k of ["author", "email", "address", "maketitle", "keywords"]) core[k] = CMDS[k];
  // (an override for the journal classes only: the core's command for any other document)
  const only = (name, fn) => { const base = core[name]; CMDS[name] = function (...a) { return (this.fm ? fn : base).apply(this, a); }; };
  const fa = (R) => (R.fa ??= { items: [], cur: null, notes: [], cortext: new Map() });

  only("author", function (nodes, i, ctx) {
    const F = fa(this), [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0);
    const au = { t: "a", keys: this.fm === "els" && o ? this.str(o).split(",").map((s) => s.trim()).filter(Boolean) : [], corr: [], notes: [] };
    F.cur = au; au.name = this.inline(a, ctx); F.items.push(au);
    this.meta.author = (this.meta.author || "") + au.name;
    return j;
  });
  const affil = function (nodes, i, ctx) {
    const F = fa(this), [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0);
    let h;
    if (this.fm === "els" && /^\s*\w+\s*=/.test(this.str(a))) {
      const kv = new Map(); for (const m of this.str(a).matchAll(/(\w+)\s*=\s*(?:\{([^{}]*)\}|([^,]*))/g)) kv.set(m[1].toLowerCase(), (m[2] ?? m[3] ?? "").trim());
      h = ELS_KEYS.filter((k) => kv.get(k)).map((k) => esc(kv.get(k))).join(", ");
    } else h = this.inline(a, ctx);
    F.items.push({ t: "f", key: o ? this.str(o).trim() : null, h });
    return j;
  };
  CMDS.affiliation = function (...a) { return this.fm ? affil.apply(this, a) : (this.unk("affiliation", a[3], a[2].st), a[1]); };
  only("address", affil);
  // (revtex's \altaffiliation: a footnote on the author, "Also at ...")
  CMDS.altaffiliation = function (nodes, i, ctx, flow) {
    if (!this.fm) { this.unk("altaffiliation", flow, ctx.st); return i; }
    const [, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0), F = fa(this);
    if (F.cur) F.cur.notes.push("Also at " + this.inline(a, ctx));
    return j;
  };
  // (an email: revtex's is a footnote on its author; aastex 7 and elsarticle print none in the title block)
  only("email", function (nodes, i, ctx) {
    const [, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0), F = fa(this);
    if (this.fm === "rev" && F.cur) F.cur.notes.push(this.inline(a, ctx));
    return j;
  });
  CMDS.ead = function (nodes, i, ctx, flow) { if (!this.fm) { this.unk("ead", flow, ctx.st); return i; } const [, j0] = this.opt(nodes, i); return this.arg(nodes, j0)[1]; };
  // (elsarticle: \corref{key} on an author, \cortext[key]{text} the note it marks; marks in \cortext's order)
  CMDS.corref = function (nodes, i, ctx, flow) { if (!this.fm) { this.unk("corref", flow, ctx.st); return i; } const [a, j] = this.arg(nodes, i), F = fa(this); if (F.cur) F.cur.corr.push(this.str(a).trim()); return j; };
  CMDS.cortext = function (nodes, i, ctx, flow) {
    if (!this.fm) { this.unk("cortext", flow, ctx.st); return i; }
    const [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0), F = fa(this);
    F.cortext.set(o ? this.str(o).trim() : "", this.inline(a, ctx));
    return j;
  };
  // (elsarticle's keyword separator: a comma, the spaces around it dropped (keyword below))
  CMDS.sep = function (nodes, i, ctx, flow) { if (!this.fm) { this.unk("sep", flow, ctx.st); return i; } flow.html("\u0003", ctx.st); return i; };
  // (aastex's \correspondingauthor{name}: a footnote, "Corresponding author: name")
  CMDS.correspondingauthor = function (nodes, i, ctx, flow) {
    if (!this.fm) { this.unk("correspondingauthor", flow, ctx.st); return i; }
    const [a, j] = this.arg(nodes, i); (fa(this).plain ??= []).push("Corresponding author: " + this.inline(a, ctx)); return j;
  };
  // (the title block printed where \maketitle is, from what was given before it; these classes print it once: a later
  //  \maketitle, aastex's after its abstract or a supplement's, prints nothing)
  only("maketitle", function (nodes, i, ctx, flow) { if (!this.titleSeen) { this.titleSeen = true; flow.block(this.fmBlock()); } return i; });
  // (aastex's and revtex's \keywords: with the abstract in aastex's block when given before it; else where written)
  only("keywords", function (nodes, i, ctx, flow) {
    const [a, j] = this.arg(nodes, i), h = this.inline(a, ctx);
    if (this.titleSeen) flow.block('<div class="keywords"><i>Keywords:</i> ' + h + "</div>"); else this.meta.keywords = h;
    return j;
  });

  Object.assign(proto, {
    // (the class's kind, for render.mjs's this.fm: revtex's, aastex's or elsarticle's)
    fmKind(cls) { return /^revtex/.test(cls) ? "rev" : /^aastex/.test(cls) ? "aas" : cls === "elsarticle" ? "els" : null; },
    // the environments these classes give a meaning (render.mjs env(), first): true when handled here
    fmEnv(env, n, ctx, flow) {
      const kind = this.fm;
      if (env === "abstract") {
        if (this.titleSeen) return false;
        const f = new Flow(false), head = kind === "aas" ? '<div class="abshead">ABSTRACT</div>' : kind === "els" ? '<div class="abshead" style="text-align:left">Abstract</div>' : "";
        const b = f.open("div", ' class="abstract"', head); this.walk(n.kids, ctx, f); f.close(b);
        const h = f.finish().join("");
        // (aastex: the title block is printed with its abstract; revtex and elsarticle: in the title block where
        //  \maketitle or the frontmatter's end prints it)
        (this.abstracts ??= []).push(h); flow.block("\u0001A" + (this.abstracts.length - 1) + "\u0002");
        if (kind === "aas") { this.titleSeen = true; flow.block(this.fmBlock()); }
        return true;
      }
      // (elsarticle: the front matter's end prints the title block, the abstract and keywords in it)
      if (env === "frontmatter" && kind === "els") { this.walk(n.kids, ctx, flow); if (!this.titleSeen) { this.titleSeen = true; flow.block(this.fmBlock()); } return true; }
      if (env === "keyword" && kind === "els") { this.meta.keywords = this.inline(n.kids, ctx).replace(/\s*\u0003\s*/g, ", ").trim(); return true; }
      // (revtex's and aastex's acknowledgments: a heading, ACKNOWLEDGMENTS, but none in Physical Review Letters' style)
      if (env === "acknowledgments" || env === "acknowledgements") {
        const prl = kind === "rev" && /(^|,)\s*prl\s*(,|$)/.test(this.clsOpt || "");
        const b = flow.open("div", ' class="ack"', prl ? "" : '<div class="abshead">ACKNOWLEDGMENTS</div>'); this.walk(n.kids, ctx, flow); flow.close(b);
        return true;
      }
      return false;
    },
    // (render.mjs titleHtml, first: a title placeholder left by the core, as the class prints it; null for any other class)
    fmTitle() { return this.fm ? this.fmBlock() : null; },
    // the title block as the class prints it, from what was given so far, with the abstracts written before it (theirs
    // where written become empty)
    fmBlock() {
      const m = this.meta, F = this.fa ?? { items: [], notes: [], cortext: new Map() };
      // (the authors in order, each with the affiliations that follow it: revtex and aastex give an \affiliation to
      //  every author since the last one; elsarticle's go by their keys)
      const authors = [], affs = [];
      let pending = [];
      for (const x of F.items) {
        if (x.t === "a") { if (pending.length && pending.every((p) => p.affs.length)) pending = []; pending.push(x); x.affs = []; authors.push(x); continue; }
        let k = affs.findIndex((y) => y.h === x.h && y.key === x.key); if (k < 0) { affs.push(x); k = affs.length - 1; }
        if (this.fm !== "els") for (const p of pending) p.affs.push(k);
      }
      if (this.fm === "els") {
        const byKey = new Map(affs.map((f, k) => [f.key, k]));
        for (const a of authors) a.affs = a.keys.map((k) => byKey.get(k)).filter((k) => k !== undefined);
      }
      const notes = [];
      const noteMark = (h) => { notes.push(h); return mark(notes.length - 1); };
      let block = "";
      if (this.fm === "els") {
        const labels = affs.length > 1 || affs.some((f) => f.key);
        const corr = [...F.cortext.keys()];
        const names = authors.map((a) => a.name + sup([...(labels ? a.affs.map((k) => alph(k)) : []), ...a.corr.map((c) => mark(Math.max(0, corr.indexOf(c))))].join(",")));
        block = '<div class="author">' + names.join(", ") + "</div>" + affs.map((f, k) => '<div class="institute">' + (labels ? sup(alph(k)) : "") + f.h + "</div>").join("");
        for (const t of F.cortext.values()) notes.push(t);
      } else if (this.fm === "aas" || /(^|,)\s*superscriptaddress\s*(,|$)/.test(this.clsOpt || "")) {
        // (numbered affiliations: aastex always, revtex with superscriptaddress; revtex puts a comma before the number)
        const rev = this.fm === "rev";
        // (an author's notes: one mark after the name's numbers)
        const names = authors.map((a, k) => a.name + (rev && a.affs.length && k < authors.length - 1 ? "," : "") + sup(a.affs.map((x) => x + 1).join(", ")) + sup(a.notes.length ? noteMark(a.notes.join("; ")) : ""));
        block = '<div class="author">' + (rev ? names.slice(0, -1).join(" ") + (names.length > 1 ? " and " : "") + names[names.length - 1] : andList(names, false)) + "</div>" +
          affs.map((f, k) => '<div class="institute">' + sup(String(k + 1)) + " " + f.h + "</div>").join("");
      } else {
        // (revtex: consecutive authors with the same affiliations together, "A and B", their affiliations below)
        const groups = [];
        for (const a of authors) { const g = groups[groups.length - 1]; if (g && g.key === a.affs.join(",")) g.as.push(a); else groups.push({ key: a.affs.join(","), as: [a], affs: a.affs }); }
        for (const g of groups) {
          block += '<div class="author">' + andList(g.as.map((a) => a.name + sup(a.notes.length ? noteMark(a.notes.join("; ")) : ""))) + "</div>" +
            (g.affs.length ? '<div class="institute">' + g.affs.map((k) => affs[k].h).join(" and ") + "</div>" : "");
        }
      }
      // (revtex's date, "(Dated: ...)", only when a \date is given and isn't empty (none without one, as TeX's output);
      //  aastex and elsarticle print none in the title block)
      const date = this.fm === "rev" && m.date ? m.date : "";
      const kw = m.keywords ? '<div class="keywords"><i>Keywords:</i> ' + m.keywords + "</div>" : "";
      // (\thanks, the core's (render.mjs keeps them in meta.thanks, its mark where written): notes too, after the authors')
      for (const t of [...F.notes, ...m.thanks]) noteMark(t);
      const all = notes.map((h, k) => mark(k) + " " + h).concat(F.plain ?? []);
      // (the abstracts written so far: here, and empty where written)
      const abs = (this.abstracts || []).join(""); if (this.abstracts) this.abstracts = this.abstracts.map(() => "");
      return '<div class="titleblock">' + (m.title ? '<div class="title">' + m.title + "</div>" : "") + block + (date ? '<div class="date">(Dated: ' + date + ")</div>" : "") +
        "</div>" + abs + kw + (all.length ? '<div class="thanks">' + all.map((t) => "<div>" + t + "</div>").join("") + "</div>" : "");
    },
  });
}
