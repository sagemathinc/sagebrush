// The names a document prints (\figurename, \contentsname, \refname, ...), as the document redefines them or in one of
// babel's languages ("Abbildung", "Table des matières"), and hyperref's for \autoref (\sectionautorefname): a lazy chunk
// (sagebrush-latex-docnames.js), fetched when a document uses one of these names, loads babel, or gives the caption
// package a name= (pipeline.mjs wantsNames), installed by the host (render.mjs installDocNames), and then the document is
// expanded and rendered again; the CLI installs it at once. Without it the names are the engine's own, in English.
//
// Each name is a command in the machine, whose own meaning (prim below) emits it for the renderer to print in the
// document's language. Where one is about to be printed (a caption, a heading, the contents, \autoref: first), a name
// whose meaning has changed since the last time is run once between two marks, {k: "nm", name} ... {k: "eot"}, and the
// renderer keeps what it printed. So a name can hold anything a text can.

// (what each is in English; the lists below are in this order: 13 names, then \autoref's)
const NAMES = Object.fromEntries(("contentsname:Contents|refname:References|bibname:Bibliography|figurename:Figure|tablename:Table|partname:Part|chaptername:Chapter|appendixname:Appendix|abstractname:Abstract|proofname:Proof|listfigurename:List of Figures|listtablename:List of Tables|indexname:Index|" +
  "partautorefname:Part|chapterautorefname:chapter|sectionautorefname:section|subsectionautorefname:subsection|subsubsectionautorefname:subsubsection|paragraphautorefname:paragraph|subparagraphautorefname:subparagraph|equationautorefname:Equation|figureautorefname:Figure|tableautorefname:Table|footnoteautorefname:footnote|itemautorefname:item|appendixautorefname:Appendix|theoremautorefname:Theorem|pageautorefname:page").split("|").map((x) => x.split(":")));
const KEYS = Object.keys(NAMES), CAPS = KEYS.slice(0, 13), AUTOS = KEYS.slice(13);
// Each string is what pdfLaTeX prints for the name (babel and hyperref of TeX Live 2025); "": as in English. The first
// is the locale whose long date is the language's \today.
const ROWS = {
  british: ["en-GB", "", ""],
  australian: ["en-AU", "", ""],
  ngerman: ["de", "Inhaltsverzeichnis|Literatur|Literaturverzeichnis|Abbildung|Tabelle|Teil|Kapitel|Anhang|Zusammenfassung|Beweis|Abbildungsverzeichnis|Tabellenverzeichnis|Index", "Teil|Kapitel|Abschnitt|Unterabschnitt|Unterunterabschnitt|Absatz|Unterabsatz|Gleichung|Abbildung|Tabelle|Fußnote|Punkt|Anhang|Theorem|Seite"],
  french: ["fr", "Table des matières|Références|Bibliographie|Figure|Table|partie|Chapitre|Annexe|Résumé|Démonstration|Table des figures|Liste des tableaux|Index", "partie|chapitre|section|sous-section|sous-sous-section|paragraphe|sous-paragraphe|équation|figure|tableau|note|item|annexe|théorème|page"],
  spanish: ["es", "Índice general|Referencias|Bibliografía|Figura|Cuadro|Parte|Capítulo|Apéndice|Resumen|Demostración|Índice de figuras|Índice de cuadros|Índice alfabético", "Parte|Capítulo|Sección|Subsección|Subsubsección|Párrafo|Subpárrafo|Ecuación|Figura|Tabla|Nota a pie de página|Elemento|Apéndice|Teorema|Página"],
  italian: ["it", "Indice|Riferimenti bibliografici|Bibliografia|Figura|Tabella|Parte|Capitolo|Appendice|Sommario|Dimostrazione|Elenco delle figure|Elenco delle tabelle|Indice analitico", "Parte|Capitolo|sezione|sottosezione|sottosottosezione|paragrafo|sottoparagrafo|Equazione|Figura|Tabella|nota|punto|Appendice|Teorema|Pag."],
  portuguese: ["pt", "Conteúdo|Referências|Bibliografia|Figura|Tabela|Parte|Capítulo|Apêndice|Resumo|Demonstração|Lista de Figuras|Lista de Tabelas|Índice", "Parte|Capítulo|Seção|Subseção|Subsubseção|parágrafo|subparágrafo|Equação|Figura|Tabela|Nota de rodapé|Item|Apêndice|Teorema|Página"],
  brazilian: ["pt", "Sumário|Referências|Referências Bibliográficas|Figura|Tabela|Parte|Capítulo|Apêndice|Resumo|Demonstração|Lista de Figuras|Lista de Tabelas|Índice Remissivo", "Parte|Capítulo|Seção|Subseção|Subsubseção|parágrafo|subparágrafo|Equação|Figura|Tabela|Nota de rodapé|Item|Apêndice|Teorema|Página"],
  dutch: ["nl", "Inhoudsopgave|Referenties|Bibliografie|Figuur|Tabel|Deel|Hoofdstuk|Bijlage|Samenvatting|Bewijs|Lijst van figuren|Lijst van tabellen|Index", "Deel|hoofdstuk|paragraaf|deelparagraaf|deel-deelparagraaf|alinea|deelalinea|Vergelijking|Figuur|Tabel|voetnoot|punt|Bijlage|Stelling|pagina"],
  polish: ["pl", "Spis treści|Literatura|Bibliografia|Rysunek|Tabela|Część|Rozdział|Dodatek|Streszczenie|Dowód|Spis rysunków|Spis tabel|Skorowidz", ""],
  swedish: ["sv", "Innehåll|Referenser|Litteraturförteckning|Figur|Tabell|Del|Kapitel|Bilaga|Sammanfattning|Bevis|Figurer|Tabeller|Sakregister", "Del|kapitel|avsnitt|underavsnitt|under-underavsnitt|paragraf|underparagraf|Ekvation|Figur|Tabell|fotnot|punkt|Bilaga|Teorem|sida"],
  danish: ["da", "Indhold|Litteratur|Litteratur|Figur|Tabel|Del|Kapitel|Bilag|Resumé|Bevis|Figurer|Tabeller|Indeks", "Del|kapitel|sektion|under-sektion|under-under-sektion|afsnit|underafsnit|Ligning|Figur|Tabel|fodnote|element|Bilag|Teorem|side"],
  norsk: ["nb", "Innhold|Referanser|Bibliografi|Figur|Tabell|Del|Kapittel|Tillegg|Sammendrag|Bevis|Figurer|Tabeller|Register", "Del|kapittel|seksjon|underseksjon|under-underseksjon|avsnitt|underavsnitt|Ligning|Figur|Tabell|fotnote|element|Tillegg|Teorem|side"],
  nynorsk: ["nn", "Innhald|Referansar|Litteratur|Figur|Tabell|Del|Kapittel|Tillegg|Samandrag|Bevis|Figurar|Tabellar|Register", ""],
  finnish: ["fi", "Sisällys|Viitteet|Kirjallisuutta|Kuva|Taulukko|Osa|Luku|Liite|Tiivistelmä|Todistus|Kuvat|Taulukot|Hakemisto", ""],
  czech: ["cs", "Obsah|Reference|Literatura|Obrázek|Tabulka|Část|Kapitola|Příloha|Abstrakt|Důkaz|Seznam obrázků|Seznam tabulek|Rejstřík", ""],
  slovak: ["sk", "Obsah|Literatúra|Literatúra|Obr.|Tabuľka|Časť|Kapitola|Dodatok|Abstrakt|Dôkaz|Zoznam obrázkov|Zoznam tabuliek|Register", ""],
  romanian: ["ro", "Cuprins|Bibliografie|Bibliografie|Figura|Tabela|Partea|Capitolul|Anexa|Rezumat|Demonstraţie|Listă de figuri|Listă de tabele|Index", ""],
  croatian: ["hr", "Sadržaj|Literatura|Bibliografija|Slika|Tablica|Dio|Poglavlje|Dodatak|Sažetak|Dokaz|Popis slika|Popis tablica|Kazalo", ""],
  slovene: ["sl", "Kazalo|Literatura|Literatura|Slika|Tabela|Del|Poglavje|Dodatek|Povzetek|Dokaz|Slike|Tabele|Stvarno kazalo", ""],
  catalan: ["ca", "Índex|Referències|Bibliografia|Figura|Taula|Part|Capítol|Apèndix|Resum|Demostració|Índex de figures|Índex de taules|Índex alfabètic", "Part|Capítol|Secció|Subsecció|Subsubsecció|Paràgraf|Subparàgraf|Equació|Figura|Taula|Nota al peu de pàgina|Element|Apèndix|Teorema|Pàgina"],
  galician: ["gl", "Índice xeral|Referencias|Bibliografía|Figura|Cadro|Parte|Capítulo|Apéndice|Resumo|Demostración|Índice de figuras|Índice de cadros|Índice alfabético", ""],
  turkish: ["tr", "İçindekiler|Kaynaklar|Kaynakça|Şekil|Tablo|Kısım|Bölüm|Ek|Özet|Kanıt|Şekil Listesi|Tablo Listesi|Dizin", ""],
  estonian: ["et", "Sisukord|Viited|Kirjandus|Joonis|Tabel|Osa|Peatükk|Lisa|Kokkuvõte|Tõestus|Joonised|Tabelid|Indeks", ""],
  russian: ["ru", "Оглавление|Список литературы|Литература|Рис.|Таблица|Часть|Глава|Приложение|Аннотация|Доказательство|Список иллюстраций|Список таблиц|Предметный указатель", "ч.|гл.|разд.|разд.|разд.|п.|п.|выр.|рис.|табл.|подстр. прим.|п.|прил.|теор.|с."],
  ukrainian: ["uk", "Зміст|Література|Бібліоґрафія|Рис.|Табл.|Частина|Розділ|Додаток|Анотація|Доведення|Перелік ілюстрацій|Перелік таблиць|Предметний покажчик", ""],
  greek: ["el", "Περιεχόμενα|Αναφορές|Βιβλιογραφία|Σχήμα|Πίνακας|Μέρος|Κεφάλαιο|Παράρτημα|Περίληψη|Απόδειξη|Κατάλογος Σχημάτων|Κατάλογος Πινάκων|Ευρετήριο", "Μέρος|κεφάλαιο|ενότητα|υποενότητα|υπο-υποενότητα|παράγραφος|υποπαράγραφος|Εξίσωση|Σχήμα|Πίνακα|υποσημείωση|αντικείμενο|Παράρτημα|Θεώρημα|σελίδα"],
};
const ALIAS = { german: "ngerman", austrian: "ngerman", naustrian: "ngerman", swissgerman: "ngerman", nswissgerman: "ngerman", acadian: "french", canadien: "french",
  francais: "french", portuges: "portuguese", brazil: "brazilian", UKenglish: "british", newzealand: "australian" };
// (a date a locale writes otherwise than babel: British 22nd December 2026, Catalan, Galician and Estonian)
const nth = (d) => d + (d > 3 && d < 21 ? "th" : ["th", "st", "nd", "rd"][d % 10] ?? "th");
const DATE = { british: (s) => s.replace(/^\d+/, (d) => nth(+d)), catalan: (s) => s.replace(" del ", " de "), galician: (s) => s.replace(/ de (?=\d)/, " do "), estonian: (s) => s + ". a." };
function languages(keys) {
  const out = {};
  for (const [l, [locale, caps, autos]] of Object.entries(ROWS)) {
    const n = {}; let k = 0;
    for (const list of [caps, autos]) { const v = list.split("|"); for (const x of keys.slice(k, k === 0 ? 13 : undefined)) { if (list) n[x] = v[k < 13 ? k : k - 13]; k++; } }
    // (French sets a caption's number and text apart with a dash)
    out[l] = { n, sep: l === "french" ? " \u2013" : ":", today: (d) => (DATE[l] ?? String)(d.toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric" })) };
  }
  for (const [a, l] of Object.entries(ALIAS)) out[a] = out[l];
  // (Spanish's es-tabla option)
  out.spanishtabla = { ...out.spanish, n: { ...out.spanish.n, tablename: "Tabla", listtablename: "Índice de tablas" } };
  return out;
}

export const LANGS = languages(KEYS);

/** The two halves, the machine's and the renderer's; `core` is what of core/machine.mjs and demo-machine.mjs they use. */
export function install({ meaning, mkChar, CAT, depthOf }) {
  const open = mkChar(CAT.BGROUP, 123), close = mkChar(CAT.EGROUP, 125), star = mkChar(CAT.OTHER, 42);
  const NUM = "\ue005";   // (stands for the number in \autoref's text)
  const USERS = new Set(["part", "chapter", "section", "caption", "autoref", "abstract", "proof", "thebibliography"]);
  const TOKENS = new Set(["tableofcontents", "today", "maketitle", "titlepage", "printbibliography"]);
  const LANG = new RegExp("^(english|american|USenglish|canadian|" + Object.keys(LANGS).join("|") + ")$");
  const prim = Object.fromEntries(KEYS.map((nm) => [nm, meaning("prim", { name: nm, fn: function () { langNow(this); this.emit(this.csTok(nm)); } })]));
  // (a name in the text itself is printed in the language there, though no caption or heading has said it yet)
  const langNow = (m) => {
    const s = m.getS("sb:nm") ?? "", l = m.getS("sb:lang") ?? "", was = /^lang:([^,]*),/.exec(s)?.[1] ?? "";
    if (l !== was) { m.mark({ k: "nm", name: "", lang: l }); m.setS("sb:nm", (l ? "lang:" + l + "," : "") + s.replace(/^lang:[^,]*,/, ""), true); }
  };
  // (what \captionsetup[figure]{name=...} gives a caption, \figurename aside)
  const CAPTION = ["sb@capfigurename", "sb@captablename"];
  // (a name that runs other commands, {\ifsupp Supplementary \fi Figure}: read again each time it is about to print)
  const live = (x) => !!x.body?.some((t) => t < 0);
  // (every name whose meaning isn't its own, with a hash of it, and the language: what the renderer must have)
  const sig = (m) => {
    const I = m.intern;
    if (I !== m.nameI) { m.nameI = I; m.nameAt = 0; m.nameMore = []; }
    for (; m.nameAt < I.names.length; m.nameAt++) { const s = I.names[m.nameAt]; if (s.endsWith("autorefname") && !Object.hasOwn(NAMES, s)) m.nameMore.push(s); }
    let s = m.getS("sb:lang") ? "lang:" + m.getS("sb:lang") + "," : "";
    for (const list of [KEYS, CAPTION, m.nameMore]) for (const nm of list) { const x = m.getS("m:" + nm); if (x !== undefined && x !== prim[nm]) s += nm + ":" + x.vh + (live(x) ? "*" : "") + ","; }
    return s;
  };
  const read = (s) => new Map(s.split(",").filter(Boolean).map((x) => x.split(":")));
  const own = (m, keys, over) => { for (const nm of keys) if (over || m.getS("m:" + nm) === undefined) m.setS("m:" + nm, prim[nm], false); };
  const useLang = (m, l) => {
    // (one babel wasn't given is loaded where it is selected)
    const ls = (m.getS("sb:langs") ?? "").split(",");
    //  (its names; French's dash in a caption is its own package file's)
    if (!LANG.test(l) || (LANGS[l]?.sep !== ":" && LANGS[l] && !ls.includes(l))) return;
    m.setS("sb:lang", l === "spanish" && ls.includes("es-tabla") ? "spanishtabla" : l, false);
    own(m, m.getS("sb:autolang") ? KEYS : CAPS, true);
    m.pushList(["captions", "extras"].filter((x) => m.getS("m:" + x + l) !== undefined).map((x) => m.csTok(x + l)));
  };
  const options = (s) => s.split(",").map((x) => x.trim());
  // (the caption package's name=, and figurename= and tablename=)
  const capNames = (m, s, type) => {
    let d = 0, at = 0;
    for (let i = 0; i <= s.length; i++) {
      if (s[i] === "{") d++; else if (s[i] === "}") d--;
      if (i < s.length && (s[i] !== "," || d > 0)) continue;
      const x = /^\s*(figure|table)?name\s*=\s*([^]*?)\s*$/.exec(s.slice(at, i)); at = i + 1;
      if (!x || !(x[1] || /^(figure|table)$/.test(type))) continue;
      const v = /^\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}$/.test(x[2]) ? x[2].slice(1, -1) : x[2];
      m.setS("m:" + (x[1] ? x[1] + "name" : "sb@cap" + type + "name"), meaning("macro", { pre: [], delims: [], body: m.tokenizeString(v), long: false, prot: false }), false);
    }
  };
  // (hyperref: its names for \autoref, which babel sets again for its language if it was loaded first; beamer has none)
  const hyperref = (m) => {
    if (m.getS("sb:auto") || !(m.getS("ld:pkg:hyperref") || m.getS("ldu:pkg:hyperref"))) return;
    m.setS("sb:auto", 1, true);
    if (m.getS("sb:cls") !== "beamer") own(m, AUTOS);
    if (m.getS("sb:langs")) m.setS("sb:autolang", 1, true);
  };
  const machine = {
    // (before the command or environment nm, its tokens ts, prints a name: the names that changed first, then ts again)
    first(m, nm, ...ts) {
      if (!USERS.has(nm) || (nm === "section" && !/^ams/.test(m.getS("sb:cls") ?? ""))) return false;
      // (said just now, for this very command)
      if (m.getS("sb:nmsaid")) { m.setS("sb:nmsaid", 0, true); return false; }
      const s = sig(m); if (s === (m.getS("sb:nm") ?? "") && !s.includes("*")) return false;
      m.pushList([m.csTok("sb@names"), ...ts]);
      return true;
    },
    env(m, nm, t) { return USERS.has(nm) && machine.first(m, nm, t, open, ...m.str2toks(nm), close); },
    // (\today in a group with the language's mark, so \date\today has one argument)
    token(m, t) { const n = m.intern.name(t); return TOKENS.has(n) && machine.first(m, "caption", ...(n === "today" ? [open, t, close] : [t])); },
    prims(m) {
      m.prim("sb@names", function () {
        const s = sig(this), old = read(this.getS("sb:nm") ?? ""), now = read(s), out = [];
        this.setS("sb:nm", s, true);
        if (old.get("lang") !== now.get("lang")) this.mark({ k: "nm", name: "", lang: now.get("lang") ?? "" });
        old.delete("lang"); now.delete("lang");
        for (const nm of old.keys()) if (!now.has(nm)) this.mark({ k: "nm", name: nm, lang: "" });
        for (const [nm, h] of now) if (old.get(nm) !== h || h.endsWith("*")) {
          out.push(this.csTok("sb@nm"), open, ...this.str2toks(nm), close, this.csTok(nm));
          // (as hyperref runs it, so \def\equationautorefname~#1\null{(#1)\null} takes the number)
          if (nm.endsWith("autorefname")) out.push(this.intern.tok("\u0001~"), mkChar(CAT.OTHER, NUM.charCodeAt(0)), this.csTok("null"));
          out.push(this.csTok("sb@eot"));
        }
        this.setS("sb:nmsaid", 1, true);
        this.pushList(out);
      });
      m.prim("sb@nm", function () { this.mark({ k: "nm", name: this.readArgString() }); });
      for (const nm of ["selectlanguage", "otherlanguage"]) m.prim("sb@" + nm, function () { useLang(this, this.readArgString()); });
      m.prim("sb@endotherlanguage", function () {});
      m.prim("sb@foreignlanguage", function () { this.readOptRaw(); this.readArgString(); });
      m.prim("captionsetup", function (t) {
        const s = this.skipSpacesRaw(); if (s !== star && s !== null) this.back(s);
        const o = this.readOptRaw(), a = this.readArgRaw(), env = this.groups.map((g) => /^(figure|table)\*?$/.exec(g.env ?? "")?.[1]).filter(Boolean).at(-1);
        capNames(this, this.toks2str(a), o ? this.toks2str(o).trim() : env);
        this.emit(t);
        this.pushList([...(s === star ? [s] : []), ...(o ? [mkChar(CAT.OTHER, 91), ...o, mkChar(CAT.OTHER, 93)] : []), open, ...a, close]);
      });
    },
    // (the names the class defines, and its options, which babel reads)
    cls(m, cls, opt) {
      const book = depthOf(cls) < 3;
      m.setS("sb:clsopt", opt, true);
      own(m, CAPS.filter((nm) => nm !== "proofname" && nm !== (book ? "refname" : "bibname") && (book || nm !== "chaptername")));
      hyperref(m);
    },
    // (babel: its languages, the last one or main= the document's own (a class option if the package has none))
    pkg(m, name, opt) {
      if (name === "babel") {
        const o = options(opt), main = /(?:^|,)\s*main\s*=\s*(\w+)/.exec(opt)?.[1];
        // (the last option that names a language, one without a list above too: its names stay English, not another's)
        const last = main ?? o.filter((x) => /^[A-Za-z]+$/.test(x) && !/^(active|safe|math|base|strings|noconfigs|showlanguages|silent|KeepShorthands\w+)/.test(x)).at(-1);
        let ls = o.filter((x) => LANG.test(x)); if (main) ls.push(main); if (!ls.length) ls = options(m.getS("sb:clsopt") ?? "").filter((x) => LANG.test(x));
        m.setS("sb:langs", ls.join() + (o.includes("es-tabla") ? ",es-tabla" : ""), true); m.setS("sb:main", last && !LANG.test(last) ? "" : ls.at(-1) ?? "", true);
        // (\date{\today} in the preamble is printed by \maketitle, in the document's language)
        m.mark({ k: "nm", name: "", lang: "=" + m.getS("sb:main") });
        for (const nm of ["selectlanguage", "foreignlanguage", "otherlanguage", "endotherlanguage", "addto"]) if (m.getS("m:" + nm) === undefined) m.setS("m:" + nm, m.getS(nm === "addto" ? "m:g@addto@macro" : "m:sb@" + nm), true);
      }
      // (its options after babel's names, if it is loaded after it)
      if (name === "caption") { capNames(m, opt); if (m.getS("sb:langs")) m.setS("sb:capopt", opt, true); }
      hyperref(m);
    },
    // (at \begin{document} babel sets its language's names, over a \renewcommand{\figurename} in the preamble, and then
    //  runs what \addto\captionsngerman added)
    start(m) { useLang(m, m.getS("sb:main")); if (m.getS("sb:capopt")) capNames(m, m.getS("sb:capopt")); },
  };
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  const text = (k, lang) => esc(LANGS[lang]?.n[k] ?? NAMES[k] ?? "");
  const renderer = {
    mark(r, n) { if (n.name) r.nm = { ...r.nm, [n.name]: n.lang === undefined ? r.inline(n.kids, { st: {} }) : undefined }; else if (n.lang[0] === "=") r.mainLang = n.lang.slice(1); else r.lang = n.lang; },
    // (a name as it prints, HTML: the document's own, else the language's)
    name: (r, k) => r.nm["sb@cap" + k] ?? r.nm[k] ?? text(k, r.lang),
    text: (r, k) => (Object.hasOwn(NAMES, k) ? text(k, r.lang) : null),
    // (French sets a caption's number and text apart with a dash)
    sep: (r) => LANGS[r.lang]?.sep,
    today: (r, d) => LANGS[r.inPreamble ? r.mainLang : r.lang]?.today(d),
    // (\autoref's text for a number (HTML): the name of the counter as it was at the \autoref, or none)
    auto(k, num, [nm, lang]) {
      const h = nm[k + "autorefname"], d = text(k + "autorefname", lang);
      return h !== undefined ? h.replace(NUM, () => num) : d ? d + " " + num : num;
    },
  };
  return { machine, renderer };
}
