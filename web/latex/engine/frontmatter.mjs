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
// IEEEtran's title block is the article's, so its this.fm stays null: only its own authors' commands and the title's notes
// differ (this.ieee, the end of install).
let esc = null, Flow = null, FNSYM = null, roman = null, cssDim = null;
// (the commands each class defines, as pdfLaTeX's \ifdefined has them: a document's \providecommand of one is nothing)
const SHARED = ["affiliation", "address"], AASREV = ["affiliation", "altaffiliation", "email", "keywords", "collaboration"];
// (and revtex's journals, as it prints them)
const JOURNALS = { apj: "Astrophys. J.", ao: "Appl. Opt.", pra: "Phys. Rev. A", prb: "Phys. Rev. B", prc: "Phys. Rev. C", prd: "Phys. Rev. D", pre: "Phys. Rev. E",
  prl: "Phys. Rev. Lett.", nat: "Nature (London)", jcp: "J. Chem. Phys." };
export const CLASS_COMMANDS = [
  [/^revtex4-[12]$/, [...AASREV, "address", "homepage", "noaffiliation", "pacs", "preprint", ...Object.keys(JOURNALS)]],
  [/^aastex\d*$/, [...AASREV, "correspondingauthor"]],
  [/^IEEEtran$/, ["IEEEauthorblockN", "IEEEauthorblockA", "IEEEauthorrefmark", "IEEEmembership", "IEEEoverridecommandlockouts"]],
  [/^elsarticle$/, [...SHARED, "ead", "corref", "cortext", "sep", "tnoteref", "tnotetext", "fnref", "fntext"]],
];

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
  ({ esc, Flow, FNSYM, roman, cssDim } = deps);
  const core = {};
  for (const k of ["author", "email", "address", "maketitle", "keywords"]) core[k] = CMDS[k];
  // (an override for the journal classes only: the core's command for any other document)
  const only = (name, fn) => { const base = core[name]; CMDS[name] = function (...a) { return (this.fm ? fn : base).apply(this, a); }; };
  // (a command the core doesn't know: these classes' meaning, else the core's unknown command, as before)
  const own = (name, fn) => { CMDS[name] = function (nodes, i, ctx, flow) { if (!this.fm) { this.unk(name, flow, ctx.st); return i; } return fn.call(this, nodes, i, ctx, flow); }; };
  const fa = (R) => (R.fa ??= { items: [], cortext: new Map(), plain: [], titleNotes: [], kwKeys: [] });
  // (an argument rendered with its SageTeX items' keys, shown only if the block printing it is)
  // (and its citations with them, fmSink's: written when the block is, in the order it prints them)
  const cap = (R, a, ctx) => R.captured(() => R.citing([R.fmSink], () => R.inline(a, ctx)));
  const show1 = (R, k) => { if (k.cite) { const q = R.cites.seq; if (!q.has(k.cite[0])) q.set(...k.cite); } else R.sageShown.add(k); };
  // (a note's [prefix], typeset, its trailing space kept (\email[Contact: ]{...}), with its SageTeX items' keys)
  const prefix = (R, o, ctx) => { if (!o) return [null, []]; const [h, keys] = cap(R, o, ctx); return [h + (/\s$/.test(R.str(o)) ? " " : ""), keys]; };
  // (a note on the last author or affiliation given, as TeX marks it: a \thanks before any author is the title's)
  const note = (R, n) => { const F = fa(R), at = F.items[F.items.length - 1]; (at ? (at.notes ??= []) : F.titleNotes).push(n); };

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
      const v = p.slice(k + 1), [h, ks] = cap(R, v, ctx);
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
  // (another class's journals, mnras's or AASTeX's: the renderer's)
  for (const [nm, h] of Object.entries(JOURNALS)) CMDS[nm] = function (nodes, i, ctx, flow) { if (this.fm === "rev") flow.text(h, ctx.st); else if (!this.journal(nm, flow, ctx.st)) this.unk(nm, flow, ctx.st); return i; };
  only("address", affil);
  // (revtex's \altaffiliation[prefix]{place}: a note, the place with its prefix if one is given (none by default))
  own("altaffiliation", function (nodes, i, ctx) {
    const [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0), [h, keys] = cap(this, a, ctx), [p, pk] = prefix(this, o, ctx);
    note(this, { h, keys: [...pk, ...keys], prefix: p ?? "" });
    return j;
  });
  // (an email: revtex's a note, with its [prefix] if given (AIP's style: "Electronic mail: " by default); aastex 6's an
  //  unmarked note; aastex 7's isn't printed in the title block)
  only("email", function (nodes, i, ctx) {
    const [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0), [h, keys] = cap(this, a, ctx), [p, pk] = prefix(this, o, ctx);
    if (this.fm === "rev") note(this, { h, keys: [...pk, ...keys], prefix: p ?? (hasOpt(this.clsOpt, "aip") ? "Electronic mail: " : "") });
    else if (this.fm === "aas" && !/^aastex7/.test(this.cls || "")) fa(this).plain.push({ h: (p ?? "") + h, keys: [...pk, ...keys] });
    return j;
  });
  // (elsarticle's \ead[url]{address}: "Email address: address (author)", several joined in one note, "Email addresses:
  //  a (A), b (B)"; a [url] one is "URL:")
  own("ead", function (nodes, i, ctx) {
    const F = fa(this), [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0), [h, keys] = cap(this, a, ctx);
    const au = [...F.items].reverse().find((x) => x.t === "a");
    (F.ead ??= []).push({ url: !!(o && /url/i.test(this.str(o))), h: h + (au ? " (" + plain(au.name) + ")" : ""), keys });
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
  // (\keywords: in the block (aastex's and AIP's always, APS's with showkeys only); after the block, where written)
  only("keywords", function (nodes, i, ctx, flow) {
    const [a, j] = this.arg(nodes, i), [h, keys] = cap(this, a, ctx);
    // (revtex prints keywords with showkeys, never with noshowkeys, else by its style: AIP's yes, APS's no)
    if (this.fm === "rev" && (hasOpt(this.clsOpt, "noshowkeys") || (!hasOpt(this.clsOpt, "aip") && !hasOpt(this.clsOpt, "showkeys")))) return j;
    if (this.titleSeen) { flow.block('<div class="keywords"><i>Keywords:</i> ' + h + "</div>"); for (const k of keys) show1(this, k); }
    else { this.meta.keywords = h; fa(this).kwKeys = keys; }
    return j;
  });

  installIeee(proto, CMDS);

  Object.assign(proto, {
    // (the class's kind, for render.mjs's this.fm: revtex's, aastex's or elsarticle's; IEEEtran's none, but this.ieee)
    fmKind(cls) {
      this.ieee = cls === "IEEEtran"; if (!this.ieee) this.fmSink = { has: () => false, set: (...cite) => { this.sageField?.push({ cite }); } };
      return /^revtex/.test(cls) ? "rev" : /^aastex/.test(cls) ? "aas" : cls === "elsarticle" ? "els" : null;
    },
    // (render.mjs sec(), first: a \thanks is a note on the author or affiliation before it, not the article's title
    //  note; aastex prints its title block before its first section, as TeX does; false: the core goes on)
    fmSec(n, ctx, flow) {
      if (n.cmd === "thanks") { const [h, keys] = cap(this, n.kids, ctx); note(this, { h, keys, prefix: "" }); return true; }
      if (this.fm === "aas" && !this.titleSeen && n.cmd !== "footnote" && n.cmd !== "caption") { this.titleSeen = true; flow.block(this.fmBlock()); }
      return false;
    },
    // the environments these classes give a meaning (render.mjs env(), first): true when handled here
    fmEnv(env, n, ctx, flow) {
      const kind = this.fm;
      if (env === "abstract") {
        if (this.titleSeen) return false;
        const head = kind === "aas" ? '<div class="abshead">ABSTRACT</div>' : kind === "els" ? '<div class="abshead" style="text-align:left">Abstract</div>' : "";
        // (its SageTeX items are shown only with the block that prints it)
        const walkAbs = () => { const f = new Flow(false), b = f.open("div", ' class="abstract"', head); this.walk(n.kids, ctx, f); f.close(b); return f.finish().join(""); };
        // (printed only with the title block: aastex's at the first section or \maketitle, revtex's and elsarticle's at
        //  \maketitle or the frontmatter's end)
        const [h, keys] = this.captured(walkAbs), F = fa(this); (F.abs ??= []).push(h); (F.absKeys ??= []).push(...keys);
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
      const aip = this.fm === "rev" && hasOpt(this.clsOpt, "aip");
      // (the authors in order, each with its affiliations: revtex, aastex and an unkeyed elsarticle give an affiliation to
      //  every author since the last one; a keyed elsarticle's go by their keys)
      const authors = [], affs = [];
      let pending = [];
      const affIndex = (x) => { let k = affs.findIndex((y) => y.h === x.h && y.key === x.key); if (k < 0) { affs.push({ h: x.h, key: x.key, notes: [], keys: [] }); k = affs.length - 1; } return k; };
      for (const x of F.items) {
        if (x.t === "a") { if (pending.length && pending.every((p) => p.affs.length)) pending = []; x.affs = []; pending.push(x); authors.push(x); continue; }
        // (an affiliation given again: its first notes only, as TeX prints them)
        const fresh = !affs.some((y) => y.h === x.h && y.key === x.key), k = affIndex(x);
        if (fresh) affs[k].notes.push(...(x.notes || []));
        affs[k].keys.push(...(x.keys || []));
        for (const p of pending) { if (!p.affs.includes(k)) p.affs.push(k); p.run ??= F.items.indexOf(x); }
      }
      const keyed = this.fm === "els" && (authors.some((a) => a.labels.length) || affs.some((f) => f.key));
      if (keyed) { const byKey = new Map(affs.map((f, k) => [f.key, k])); for (const a of authors) a.affs = a.labels.map((l) => byKey.get(l)).filter((k) => k !== undefined); }
      // (notes: an author's or affiliation's notes are one note, joined by "; ", as TeX's; one mark for one text, in the
      //  order the block prints them: ∗ † ‡ ..., AIP's a) b) ...)
      const notes = [], markOf = (k) => (aip ? alph(k) + ")" : mark(k));
      const noteMark = (ns) => {
        const uniq = []; for (const n of ns || []) if (!uniq.some((u) => u.h === n.h && u.prefix === n.prefix)) uniq.push(n);
        if (!uniq.length) return "";
        const h = uniq.map((n) => (n.prefix || "") + n.h).join("; "), keys = uniq.flatMap((n) => n.keys || []);
        let k = notes.findIndex((x) => x.h === h); if (k < 0) { notes.push({ h, keys }); k = notes.length - 1; }
        return markOf(k);
      };
      // (elsarticle writes its corresponding authors' notes before the title)
      if (this.fm === "els") for (const c of F.cortext.values()) show(c.keys);
      if (m.title) show(this.metaSage.title);
      const title = m.title ? m.title + sup(noteMark(F.titleNotes)) : "";
      const authorNames = (a) => { show(a.keys); return a.name; };
      const affText = (k) => { show(affs[k].keys); return affs[k].h; };
      const corr = [...F.cortext.keys()], corrMarks = (a) => a.corr.filter((c) => corr.includes(c)).map((c) => "∗".repeat(corr.indexOf(c) + 1));
      let block = "";
      const numbered = this.fm === "aas" || (this.fm === "rev" && (hasOpt(this.clsOpt, "superscriptaddress") || (aip && !hasOpt(this.clsOpt, "groupedaddress") && affs.length > 1)));
      if (keyed) {
        const names = authors.map((a) => authorNames(a) + sup([...a.affs.map((k) => alph(k)), ...corrMarks(a)].join(",")));
        block = (names.length ? '<div class="author">' + names.join(", ") + "</div>" : "") + affs.map((f, k) => '<div class="institute">' + sup(alph(k)) + affText(k) + "</div>").join("");
      } else if (this.fm === "els") {
        // (elsarticle without keys: the authors before an address together, "A, B", then that address; in the order
        //  written, an address given again printed again)
        const runs = [];
        // (together: the authors one address follows, not those whose own addresses read the same)
        for (const a of authors) { const r = runs[runs.length - 1]; if (r && a.run !== undefined && r.run === a.run) r.as.push(a); else runs.push({ run: a.run, as: [a], affs: a.affs }); }
        for (const r of runs) block += '<div class="author">' + r.as.map((a) => authorNames(a) + sup(corrMarks(a).join(","))).join(", ") + "</div>" + r.affs.map((k) => '<div class="institute">' + affText(k) + "</div>").join("");
      } else if (numbered) {
        // (numbered affiliations: aastex always, revtex with superscriptaddress or AIP's style (more than one); APS's revtex
        //  puts a comma before the number of every author but the last; AIP's numbers its affiliations "1)", its note marks
        //  after the numbers)
        const rev = this.fm === "rev" && !aip;
        const names = authors.map((a, k) => { const nm = noteMark(a.notes), nums = a.affs.map((x) => x + 1).join(", "); return authorNames(a) + (aip ? sup(nums + (nm && nums ? ", " : "") + nm) : sup(nm) + (rev && a.affs.length && k < authors.length - 1 ? "," : "") + sup(nums)); });
        if (names.length) block = '<div class="author">' + (rev ? names.slice(0, -1).join(" ") + (names.length > 1 ? " and " : "") + names[names.length - 1] : andList(names, aip)) + "</div>";
        block += affs.map((f, k) => '<div class="institute">' + sup(k + 1 + (aip ? ")" : "")) + " " + affText(k) + sup(noteMark(f.notes)) + "</div>").join("");
      } else {
        // (revtex: authors with the same affiliations together, "A and B", wherever they are in the list, the groups in the
        //  order of their first author; their affiliations below, joined by "and")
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
      const kw = m.keywords ? '<div class="keywords"><i>Keywords:</i> ' + m.keywords + "</div>" : "";
      const corrNotes = [...F.cortext.values()].map((c, k) => "∗".repeat(k + 1) + " " + c.h);
      // (Physical Review Letters' notes, and revtex4-1's Physical Review B's, are set in the bibliography: cited last)
      const late = this.fm === "rev" && (hasOpt(this.clsOpt, "prl") || (this.cls === "revtex4-1" && hasOpt(this.clsOpt, "prb"))) ? this.cites.last : null;
      for (const n of notes) for (const k of n.keys) if (late && k.cite) late.set(...k.cite); else shown.push(k);
      for (const p of F.plain) show(p.keys);
      // (elsarticle's emails: one note, "Email address:" or, for several, "Email addresses:", then any URL)
      const eads = (F.ead || []).filter((e) => !e.url), urls = (F.ead || []).filter((e) => e.url);
      for (const e of F.ead || []) show(e.keys);
      if (date) show(this.metaSage.date);
      if (kw) show(F.kwKeys);
      const eadNotes = [...(eads.length ? [(eads.length > 1 ? "Email addresses: " : "Email address: ") + eads.map((e) => e.h).join(", ")] : []), ...(urls.length ? ["URL: " + urls.map((e) => e.h).join(", ")] : [])];
      const all = [...corrNotes, ...notes.map((n, k) => markOf(k) + " " + n.h), ...eadNotes, ...F.plain.map((p) => p.h)];
      // (the abstracts written so far, and their items)
      const abs = (F.abs || []).join(""); F.abs = [];
      show(F.absKeys); F.absKeys = [];
      for (const k of shown) show1(this, k);
      return '<div class="titleblock">' + (title ? '<div class="title">' + title + "</div>" : "") + block + (date ? '<div class="date">(Dated: ' + date + ")</div>" : "") +
        "</div>" + abs + kw + (all.length ? '<div class="thanks">' + all.map((t) => "<div>" + t + "</div>").join("") + "</div>" : "");
    },
  });
}

// ---- IEEEtran: the authors' commands, their rows, and the title's notes, each as pdflatex prints it
function installIeee(proto, CMDS) {
  // (is this one of the class's options?)
  const opt = (R, o) => hasOpt(R.clsOpt, o), conf = (R) => opt(R, "conference") && !opt(R, "peerreview") && !opt(R, "peerreviewca") && !opt(R, "technote");
  // (a conference: no memberships, no title's notes, unless \IEEEoverridecommandlockouts before \maketitle)
  const locked = (R) => !R.ieeeOpen && conf(R);
  const own = (name, fn) => { CMDS[name] = function (nodes, i, ctx, flow) { if (!this.ieee) { this.unk(name, flow, ctx.st); return i; } return fn.call(this, nodes, i, ctx, flow); }; };
  // (the author blocks: a line of their own each, the names' then the smaller affiliation's, but only in the modes that set
  //  the authors as a table; in the others, a journal's, the class prints them in the line, "AliceNorth")
  const block = (css) => function (nodes, i, ctx, flow) {
    if (!conf(this) && !opt(this, "peerreviewca") && !opt(this, "transmag")) return i;
    const [a, j] = this.arg(nodes, i); flow.html('<span style="display:block' + css + '">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j;
  };
  own("IEEEauthorblockN", block("")); own("IEEEauthorblockA", block(";font-size:.9em"));
  // (\IEEEauthorrefmark{n}: \fnsymbol's marks, roman numerals after the ninth; transmag's are what is written)
  own("IEEEauthorrefmark", function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i), n = opt(this, "transmag") ? NaN : parseInt(this.str(a), 10); if (!(n <= 0)) flow.html("<sup>" + (n > 0 ? FNSYM[n - 1] ?? roman(n) : this.inline(a, this.innerCtx(ctx))) + "</sup>", ctx.st); return j; });
  // (in a conference's author field marked, and taken out where the title block is made: the override may still come)
  own("IEEEmembership", function (nodes, i, ctx, flow) {
    const [a, j] = this.arg(nodes, i), mark = this.inTF && conf(this) && !this.ieeeMem, st = Object.assign({}, ctx.st, { i: true });
    if (!mark && locked(this)) return j;
    const c = Object.assign({}, ctx, { st }); if (!mark) { this.walk(a, c, flow); return j; }
    flow.html("\u0001MB", ctx.st); this.ieeeMem = true; try { this.citing(locked(this) ? [new Map()] : this.citeTo, () => this.walk(a, c, flow)); } finally { this.ieeeMem = false; } flow.html("\u0001ME", ctx.st); return j;
  });
  own("IEEEoverridecommandlockouts", function (nodes, i) { if (!this.titleSeen) this.ieeeOpen = true; return i; });
  const author = CMDS.author;
  CMDS.author = function (nodes, i, ctx, flow) {
    if (!this.ieee) return author.call(this, nodes, i, ctx, flow);
    const [a, j] = this.arg(nodes, i), parts = [[]], rows = new Map();
    // (IEEEtran's \linebreakand, as its users write it, ends the author table and begins another below: an unended
    //  @IEEEauthorhalign holding the rest, after an \hfill, an empty \mbox, a \par or \\[..], a \vspace, an \hspace: the
    //  row's own space, kept. Centered by an \hfill after the break, as the first is; else at the left margin)
    const rowGap = (p) => {
      const v = [], h = []; let fill = false, broke = false; const cs = (k = 1) => this.csName(p[p.length - k]) ?? "", dim = (ns) => cssDim(this.str(ns).trim());
      for (let x; (x = p[p.length - 1]); ) {
        if (x.t === "g") {
          const k = this.isChar(p[p.length - 2], 42) ? 3 : 2, m = /^([hv])space$/.exec(cs(k));
          if (m) { const d = dim(x.kids); if (d) (m[1] === "v" ? v : h).push(d); p.length -= k; }
          else if (!x.kids.length) p.pop(); else break;
        } else if (this.isChar(x, 93)) {
          let k = p.length - 2; while (k > 0 && !this.isChar(p[k], 91)) k--;
          if (this.csName(p[k - 1]) !== "\\") break;
          const d = dim(p.slice(k + 1, -1)); if (d) v.push(d); p.length = k;
        } else if (this.isSp(x) || /^(hfill|mbox|par|\\)$/.test(cs())) { if (/^(par|\\)$/.test(cs())) broke = true; else if (cs() === "hfill" && !broke) fill = true; p.pop(); }
        else break;
      }
      const sum = (l) => (l.length > 1 ? "calc(" + l.join(" + ") + ")" : l[0]);
      return "display:block" + (v.length ? ";margin-top:" + sum(v) : "") + (fill || !broke ? "" : ";text-align:left") + '">' + (h.length ? '<span class="hsp" style="width:' + sum(h) + '"></span>' : "");
    };
    const split = (ns) => { for (const x of ns) {
      if (this.csName(x) === "and") parts.push([]);
      else if (x.t === "e" && x.env === "@IEEEauthorhalign") {
        const p = parts[parts.length - 1], gap = rowGap(p);
        if (p.length) parts.push([]); if (parts.length > 1) rows.set(parts.length - 1, gap); split(x.kids);
      } else parts[parts.length - 1].push(x);
    } };
    split(a);
    this.fieldThanks("author", () => {
      const [hs, keys] = this.captured(() => parts.map((p, k) => (rows.has(k) ? (k > rows.keys().next().value ? "</span>" : "") + '<span style="' + rows.get(k) : "") + '<span class="auth">' + this.inline(p, { ...ctx, ieeeBox: false }) + "</span>" + (rows.size && k === parts.length - 1 ? "</span>" : "")));
      this.meta.author = hs.join(""); this.meta.authors = hs; this.metaSage.author = keys;
    });
    this.meta.authN = 1; return j;
  };
  const { sec, titleHtml, titleNotes, titleMark, hasTitle, innerCtx, field, fieldThanks } = proto;
  // (the columns at the title: \onecolumn's or \twocolumn's, given before it, else the class's; a link's text is where the
  //  link is; \parbox's and \underline's is walked in the line's own context, but is a box's)
  for (const [k, nm] of [[1, "onecolumn"], [2, "twocolumn"]]) { const f = CMDS[nm]; CMDS[nm] = function (...a) { this.ieeeCols = k; return f.apply(this, a); }; }
  for (const nm of ["href", "hyperref", "hyperlink", "hypertarget"]) { const f = CMDS[nm]; CMDS[nm] = function (...a) { this.ieeeLink = true; try { return f.apply(this, a); } finally { this.ieeeLink = false; } }; }
  for (const nm of ["parbox", "underline"]) { const f = CMDS[nm]; CMDS[nm] = function (nodes, i, ctx, flow) { return f.call(this, nodes, i, this.ieee ? { ...ctx, ieeeBox: true } : ctx, flow); }; }
  // (an \IEEEmembership in a conference's title, author or note: its text, or nothing where the class leaves it out)
  const member = (R, s) => (s ? s.replace(/\u0001MB([^]*?)\u0001ME/g, locked(R) ? "" : "$1") : s);
  Object.assign(proto, {
    noNotes() { return this.ieee && locked(this); },
    // (a box or minipage around the \title isn't one in it)
    field(f, a, ctx) { return field.call(this, f, a, this.ieee ? { ...ctx, ieeeBox: false } : ctx); },
    fieldThanks(...a) { this.ieeeMini = this.inMini ?? 0; return fieldThanks.apply(this, a); },
    // (in a title's field neither a \thanks nor a \footnote has a mark; a \footnote's text is kept behind \u0001F, for titleNotes; one inside
    //  another note is lost, one in a box (\mbox, a tabular, \parbox: \u0001X) too, unless \maketitle is in a minipage; a minipage's own is kept (\u0001M); \u0001G before either's: one of a conference's membership)
    sec(n, ctx, flow) {
      if (!this.ieee || !this.inTF || (n.cmd !== "thanks" && n.cmd !== "footnote")) return sec.call(this, n, ctx, flow);
      const within = this.ieeeNote; this.ieeeNote = true; let r; try { r = this.captured(() => this.citing(n.cmd === "thanks" ? [this.inTF[1]] : this.citeTo, () => this.inline(n.kids, ctx))); } finally { this.ieeeNote = within; }
      const h = n.cmd === "thanks" ? r[0] : within ? "" : (this.inMini > this.ieeeMini ? "\u0001M" : ctx.ieeeBox ? "\u0001X" : "\u0001F") + r[0], k = this.meta.thanks.push((h && this.ieeeMem ? "\u0001G" : "") + h) - 1; this.metaSage.thanks[k] = r[1];
    },
    innerCtx(ctx, clear) { const c = innerCtx.call(this, ctx, clear); if (this.ieee) { c.ieeeBox = this.ieeeLink ? ctx.ieeeBox : true; this.ieeeLink = false; } return c; },
    titleMark(...a) { titleMark.apply(this, a); Object.assign(this.titles[this.titles.length - 1], { cols: this.ieeeCols, mini: this.inMini }); },
    // (a title that is only a note is one)
    hasTitle(m) { return hasTitle.call(this, m) || (this.ieee && m.title != null); },
    titleHtml(m) { return titleHtml.call(this, this.ieee ? { ...m, title: member(this, m.title), author: member(this, m.author) } : m); },
    titleNotes(m) {
      if (!this.ieee) return titleNotes.call(this, m);
      // (a \footnote is lost in a two-column title's box, and in the table some modes set the authors in; else its text comes
      //  before the \thanks', with the class's commands locked too; the date and its notes aren't printed)
      const one = ["technote", "peerreview", "peerreviewca"].some((o) => opt(this, o)) || (m.cols ? m.cols === 1 : opt(this, "onecolumn") && !opt(this, "twocolumn")), au = new Set(m.tf.author);
      const table = conf(this) || opt(this, "peerreviewca") || (opt(this, "transmag") && !opt(this, "technote"));
      const fs = [], ts = []; for (const [k] of this.thanksOrder(m)) {
        let h = member(this, m.thanks[k]); if (m.tf.date?.includes(k)) continue; if (h.startsWith("\u0001G")) { if (locked(this)) continue; h = h.slice(2); } const c = /^\u0001([FMX])/.exec(h)?.[1]; if (c) { if (c === "M" || (one && !(table && au.has(k)) && (c === "F" || m.mini))) fs.push(h.slice(2)); } else if (h && !locked(this)) ts.push(h);
      }
      const hs = [...fs, ...ts];
      return hs.length ? '<div class="thanks"><div>' + hs.join("</div><div>") + "</div></div>" : "";
    },
  });
}
