// The names a document prints (\figurename, \contentsname, \refname, ...), as the document redefines them or in one of
// babel's languages ("Abbildung", "Table des matières"), and hyperref's for \autoref (\sectionautorefname): a lazy chunk
// (sagebrush-latex-docnames.js), fetched when a document uses one of these names, loads babel, or gives the caption
// package a name= (pipeline.mjs wantsNames), installed by the host (render.mjs installDocNames), and then the document is
// expanded and rendered again; the CLI installs it at once. Without it the names are the engine's own, in English.
//
// Each name is a macro in the machine, its text the language's, as in LaTeX: \let, \edef and groups act on it as there.
// Where one is about to be printed (a caption, a heading, the contents: first), that name alone is said, if it isn't the
// English one, between two marks, {k: "nm", name} ... {k: "eot"}, run if it holds commands, and the renderer prints it with
// the node after them (render.mjs buildTree's nms). \autoref's are said before it, whichever its label may need.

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
  francais: "french", portuges: "portuguese", brazil: "brazilian", UKenglish: "british", newzealand: "australian", norwegian: "norsk", slovenian: "slovene", germanb: "ngerman", ngermanb: "ngerman" };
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
export function install({ meaning, mkChar, CAT, catOf, depthOf }) {
  const open = mkChar(CAT.BGROUP, 123), close = mkChar(CAT.EGROUP, 125), star = mkChar(CAT.OTHER, 42), OPT = mkChar(CAT.OTHER, 91), END = mkChar(CAT.OTHER, 93);
  const NUM = "\ue005";   // (stands for the number in \autoref's text)
  const LANG = new RegExp("^(english|american|USenglish|canadian|" + Object.keys(LANGS).join("|") + ")$");
  // (the languages whose hyperref names are the English ones again; one without names of its own keeps the last ones)
  const ENGLISH = /^(english|american|USenglish|british|UKenglish)$/;
  const macro = (body) => meaning("macro", { pre: [], delims: [], body, long: false, prot: false });
  const set = (m, nm, s) => m.setS("m:" + nm, macro(m.tokenizeString(s)), false);
  const own = (m, keys) => { for (const nm of keys) if (m.getS("m:" + nm) === undefined) set(m, nm, NAMES[nm]); };
  const bare = (x) => (x?.type === "macro" && !x.delims.length && !x.pre.length) || (x?.type === "lmacro" && x.n === 0);
  // (a name of letters, digits, signs and spaces only: said as it is, not run)
  const plain = (x) => bare(x) && x.body.every((t) => t >= 0 && [CAT.LETTER, CAT.OTHER, CAT.SPACE].includes(catOf(t)));
  // (whether ts, or what the macros in it stand for, has a command whose name passes f)
  const uses = (m, ts, f, seen = new Set()) => ts.some((t) => {
    if (t >= 0 || seen.has(t)) return false;
    seen.add(t);
    const n = m.intern.name(t), x = m.getS("m:" + n);
    return f(n) || (/^l?macro$/.test(x?.type) && uses(m, x.body, f, seen));
  });
  // (a title's or a date's names as they are where \maketitle prints it: the title again before it, if they have changed)
  const namesIn = (m, ts) => CAPS.filter((nm) => uses(m, ts, (n) => n === nm)).map((nm) => nm + ":" + m.getS("m:" + nm)?.vh).join();
  const TITLES = ["title", "date"];
  const again = (m, t) => {
    const out = TITLES.flatMap((n) => { const x = m.getS("sb:said" + n)?.data; return x && x.at !== namesIn(m, x.a) ? [m.csTok("sb@put@" + n), ...titleArgs(m, n, x)] : []; });
    if (!out.length) return false;
    m.setS("sb:retitle", 1, true); m.pushList([...out, m.csTok("sb@retitled"), m.csTok("sb@now@" + m.intern.name(t))]);
    return true;
  };
  const titleArgs = (m, n, { o, a }, main) => [...(o ? [OPT, ...o, END] : []), open, ...(main ? [m.csTok("sb@mainlang")] : []), m.csTok("sb@saidtitle"), open, ...m.str2toks(n), close, ...a, close];
  const say = (m, nm, cap, ts) => { m.mark({ k: "nm", name: nm, cap }); for (const t of ts) m.emit(t); m.mark({ k: "eot" }); };
  // (a name with commands in it: run here, once for each time it is printed, between its marks, in a group; no name is said
  //  inside one)
  const run = (m, nm, cap, more = []) => [m.csTok("sb@nm"), open, ...m.str2toks((cap ? "+" : "-") + nm), close, open, m.csTok(nm), ...more, close, m.csTok("sb@eon")];
  // (the kind of float a \caption is in, "" in a subfigure, whose caption prints no name)
  const float = (m) => { const e = m.groups.map((g) => /^(sub|wrap|sideways|SC)?(figure|table)\*?$/.exec(g.env ?? "")).filter(Boolean).at(-1); return !e ? "figure" : e[1] === "sub" ? "" : e[2]; };
  const book = (m) => depthOf(m.getS("sb:cls") ?? "") < 3;
  // (the name the command or environment nm prints, null for none)
  const LISTING = /^(?:tableofcontents|listof(?:figure|table)s)$/, PRINTS = {
    part: () => "partname",
    chapter: (m) => (m.getS("sb:apx") ? "appendixname" : "chaptername"),
    section: (m) => (m.getS("sb:apx") && /^ams(art|proc)$/.test(m.getS("sb:cls") ?? "") ? "appendixname" : null),
    caption: (m) => { const f = float(m); return f && f + "name"; },
    abstract: () => "abstractname", proof: () => "proofname", tableofcontents: () => "contentsname", listoffigures: () => "listfigurename", listoftables: () => "listtablename",
    thebibliography: (m) => (book(m) ? "bibname" : "refname"),
  };
  // (the kind of each label an \autoref names whose kind's name holds commands, by its key: the last render's, as LaTeX
  //  has it from the last run's .aux; the pipeline renders again when they change)
  let kinds = null;
  // (\autoref's names, every one that isn't as in English, the document's own among them (\lemmaautorefname, and \lemmaname,
  //  hyperref's next choice): said when they change; of those with commands only the one this \autoref prints is run, its
  //  label's kind's: what is left to run)
  const autos = (m) => {
    const I = m.intern, now = {}, runs = new Set();
    if (I !== m.nameI) { m.nameI = I; m.nameAt = 0; m.nameMore = []; }
    for (; m.nameAt < I.names.length; m.nameAt++) { const s = I.names[m.nameAt]; if (/^[A-Za-z@]+name$/.test(s) && !Object.hasOwn(NAMES, s)) m.nameMore.push(s); }
    const old = m.getS("sb:autos")?.data ?? {}, num = [m.intern.tok("\u0001~"), mkChar(CAT.OTHER, NUM.charCodeAt(0))];
    for (const nm of AUTOS.concat(m.nameMore)) {
      const x = m.getS("m:" + nm), auto = nm.endsWith("autorefname"), p = plain(x);
      // (hyperref's next choice, \lemmaname, only where it has no \lemmaautorefname)
      const k = nm.slice(0, -4), next = !auto && bare(x) && !Object.hasOwn(NAMES, k + "autorefname") && m.getS("m:" + k + "autorefname") === undefined;
      if (!/^l?macro$/.test(x?.type) || !(auto || next) || (p && Object.hasOwn(NAMES, nm) && m.toks2str(x.body) === NAMES[nm])) continue;
      // (one that tests its number, \ifnum#1=1, can't be run without it)
      const no = !p && !bare(x) && x.body.some((t) => t < 0 && /^if(?!f$)/.test(I.name(t)));
      if (!p && !no) runs.add(nm);
      now[nm] = x.vh;
      if (old[nm] === x.vh) continue;
      if (p) say(m, nm, false, [...x.body, ...num]);
      else m.mark({ k: "nm", name: nm, lang: no ? "!" : "?" });
    }
    for (const nm of Object.keys(old)) if (!(nm in now)) m.mark({ k: "nm", name: nm, lang: "" });
    m.setS("sb:autos", meaning("data", { data: now }), true);
    if (!runs.size || !kinds) return [];
    // (its label, read and put back)
    const s = m.skipSpacesRaw(); if (s !== star && s !== null) m.back(s);
    if (next(m) !== open) { if (s === star) m.back(s); return []; }
    const a = m.readArgRaw(), arg = [open, ...a, close]; m.pushList(arg);
    const k = kinds.get(m.readArgString()), nm = [k + "autorefname", k + "name"].find((x) => runs.has(x));
    m.pushList([...(s === star ? [s] : []), ...arg]);
    // (as hyperref runs it, so \def\equationautorefname~#1\null{(#1)\null} takes the number)
    return nm ? run(m, nm, false, [...num, m.csTok("null")]) : [];
  };
  const useLang = (m, l) => {
    // (one babel wasn't given is loaded where it is selected; French's dash in a caption is its own package file's)
    const ls = (m.getS("sb:langs") ?? "").split(",");
    if (!LANG.test(l) || (LANGS[l]?.sep !== ":" && LANGS[l] && !ls.includes(l))) return;
    const k = l === "spanish" && ls.includes("es-tabla") ? "spanishtabla" : l, L = LANGS[k]?.n ?? {};
    m.setS("sb:lang", k, false); m.setS("m:today", m.getS("m:sb@today"), false);   // (its date over the document's own)
    for (const nm of CAPS) set(m, nm, L[nm] ?? NAMES[nm]);
    if (m.getS("sb:autolang")) for (const nm of AUTOS) if (L[nm] || ENGLISH.test(l)) set(m, nm, L[nm] ?? NAMES[nm]);
    m.pushList(["captions", "extras"].filter((x) => m.getS("m:" + x + l) !== undefined).map((x) => m.csTok(x + l)));
  };
  const options = (s) => s.split(",").map((x) => x.trim());
  // (the caption package's: [figure]{name=}, the name \begin{figure} sets; name= inside a figure, set there; figurename=
  //  and tablename= in the preamble, which babel's names for the document's language keep, if it is loaded)
  const capNames = (m, s, type) => {
    let d = 0, at = 0;
    for (let i = 0; i <= s.length; i++) {
      if (s[i] === "{") d++; else if (s[i] === "}") d--;
      if (i < s.length && (s[i] !== "," || d > 0)) continue;
      const x = /^\s*(figure|table)?name\s*=\s*([^]*?)\s*$/.exec(s.slice(at, i)); at = i + 1;
      if (!x || (x[1] && m.getS("sb:indoc"))) continue;
      const v = /^\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}$/.test(x[2]) ? x[2].slice(1, -1) : x[2], body = m.tokenizeString(v);
      if (!x[1]) { const e = m.groups.some((g) => /^(figure|table)\*?$/.test(g.env ?? "")) && float(m), k = type === undefined ? e && e + "name" : /^(figure|table)$/.test(type) && "sb@cap" + type + "name"; if (k) m.setS("m:" + k, macro(body), false); continue; }
      m.setS("m:" + x[1] + "name", macro(body), false);
      if (m.getS("sb:langs")) { const k = "m:captions" + m.getS("sb:main"); m.setS(k, macro([...(m.getS(k)?.body ?? []), m.csTok("def"), m.csTok(x[1] + "name"), open, ...body, close]), true); }
    }
  };
  // (hyperref: its names for \autoref, which babel sets again for its language if it was loaded first; beamer has none)
  const hyperref = (m) => {
    if (m.getS("sb:auto") || !(m.getS("ld:pkg:hyperref") || m.getS("ldu:pkg:hyperref"))) return;
    m.setS("sb:auto", 1, true);
    if (m.getS("sb:cls") !== "beamer") own(m, AUTOS);
    if (m.getS("sb:langs")) m.setS("sb:autolang", 1, true);
  };
  const next = (m) => { const s = m.skipSpacesRaw(); if (s !== null) m.back(s); return s; };
  const machine = {
    // (before the command or environment nm prints a name: that name, or \autoref's; true: some to run first, then ts, its
    //  own tokens, again)
    first(m, nm, ...ts) {
      if (nm !== "autoref" && !Object.hasOwn(PRINTS, nm)) return false;
      // (said just now, for this very command)
      if (m.getS("sb:nmsaid")) { m.setS("sb:nmsaid", 0, true); return false; }
      if (m.getS("sb:inname")) return false;
      let out;
      if (nm === "autoref") out = autos(m);
      else {
        const k = PRINTS[nm](m), x = k && m.getS("m:" + k);
        // (a starred heading prints none, nor a proof with a heading of its own)
        if (!x || (!LISTING.test(nm) && next(m) === (nm === "proof" ? OPT : star) && nm !== "thebibliography")) return false;
        if (plain(x)) { if (m.toks2str(x.body) !== NAMES[k]) say(m, k, true, x.body); return false; }
        out = run(m, k, true);
      }
      if (!out.length) return false;
      m.pushList([...out, m.csTok("sb@nmsaid"), ...ts]);
      return true;
    },
    env(m, nm, t) { return machine.first(m, nm, t, open, ...m.str2toks(nm), close); },
    token(m, t) {
      const n = m.intern.name(t);
      if (LISTING.test(n)) return machine.first(m, n, t);
      if ((n === "maketitle" || n === "titlepage") && again(m, t)) return true;
      if (n === "appendix") m.setS("sb:apx", 1, true);
      // (a title given in the preamble is printed by \maketitle, in the document's language)
      if (/^(title|author|date)$/.test(n)) {
        if (m.getS("sb:retitle")) return false;
        if (m.getS("sb:intitle")) { m.setS("sb:intitle", 0, true); return false; }
        const main = m.getS("sb:main") && !m.getS("sb:indoc"), at = next(m);
        if (!main && at !== OPT && at !== open) return false;
        const o = m.readOptRaw(), a = m.readArgRaw(), kept = n !== "author" && namesIn(m, a) !== "";
        if (n !== "author") m.setS("sb:said" + n, meaning("data", { data: kept ? { o, a, at: "" } : null }), true);
        m.setS("sb:intitle", 1, true);
        m.pushList([n === "author" ? t : m.csTok("sb@put@" + n), ...(kept ? titleArgs(m, n, { o, a }, main) : [...(o ? [OPT, ...o, END] : []), open, ...(main ? [m.csTok("sb@mainlang")] : []), ...a, close])]);
        return true;
      }
      return false;
    },
    prims(m) {
      m.A = m.A.set("m:sb@today", m.A.get("m:today"));
      m.prim("sb@nm", function () { const s = this.readArgString(); this.setS("sb:inname", 1, true); this.mark({ k: "nm", name: s.slice(1), cap: s[0] === "+" }); });
      m.prim("sb@eon", function () { this.setS("sb:inname", 0, true); this.mark({ k: "eot" }); });
      m.prim("sb@nmsaid", function () { this.setS("sb:nmsaid", 1, true); });
      m.prim("sb@saidtitle", function () { const k = "sb:said" + this.readArgString(), x = this.getS(k)?.data; if (x) this.setS(k, meaning("data", { data: { ...x, at: namesIn(this, x.a) } }), true); });
      m.prim("sb@retitled", function () { this.setS("sb:retitle", 0, true); });
      m.prim("sb@mainlang", function () { useLang(this, this.getS("sb:main")); });
      for (const nm of ["selectlanguage", "otherlanguage"]) m.prim("sb@" + nm, function () { useLang(this, this.readArgString()); });
      m.prim("sb@endotherlanguage", function () {});
      m.prim("sb@foreignlanguage", function () { this.readOptRaw(); this.readArgString(); });
      m.prim("sb@captionsetup", function () {
        const s = this.skipSpacesRaw(); if (s !== star && s !== null) this.back(s);
        const o = this.readOptRaw(), a = this.readArgRaw();
        capNames(this, this.toks2str(a), o ? this.toks2str(o).trim() : undefined);
        this.emit(this.csTok("captionsetup"));
        this.pushList([...(s === star ? [s] : []), ...(o ? [OPT, ...o, END] : []), open, ...a, close]);
      });
    },
    // (a day as \today prints it in the language in force; undefined: as in English)
    today: (m, d) => LANGS[m.getS("sb:lang")]?.today(d),
    // (the names the class defines, and its options, which babel reads)
    cls(m, cls, opt) {
      const b = depthOf(cls) < 3;
      m.setS("sb:clsopt", opt, true);
      own(m, CAPS.filter((nm) => (nm !== "proofname" || /^(ams|beamer$)/.test(cls)) && nm !== (b ? "refname" : "bibname") && (b || nm !== "chaptername") && (nm !== "abstractname" || cls !== "book")));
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
        // (what follows a caption's number is the document's language's, whatever the text's)
        m.mark({ k: "nm", name: "", lang: "=" + m.getS("sb:main") });
        for (const nm of ["selectlanguage", "foreignlanguage", "otherlanguage", "endotherlanguage", "addto"]) if (m.getS("m:" + nm) === undefined) m.setS("m:" + nm, m.getS(nm === "addto" ? "m:g@addto@macro" : "m:sb@" + nm), true);
      }
      if (/^(sub)?caption$/.test(name)) { if (m.getS("m:captionsetup") === undefined) m.setS("m:captionsetup", m.getS("m:sb@captionsetup"), false); capNames(m, opt); }
      if (name === "amsthm") own(m, ["proofname"]);
      hyperref(m);
    },
    // (begun: the environment env, its group open. At \begin{document} babel sets its language's names, over a
    //  \renewcommand{\figurename} in the preamble, and then runs what \addto\captionsngerman added)
    begun(m, env) {
      if (env === "document") return useLang(m, m.getS("sb:main"));
      const f = /^(?:wrap|sideways|SC)?(figure|table)\*?$/.exec(env)?.[1], x = f && m.getS("m:sb@cap" + f + "name");
      if (x) m.setS("m:" + f + "name", x, false);
    },
  };
  const renderer = {
    setKinds(k) { kinds = k; },
    mark(r, n) { if (n.lang === "?") (r.autoRun ??= new Set()).add(n.name); if (n.name) r.nm = { ...r.nm, [n.name]: n.lang === undefined ? r.inline(n.kids, { st: {} }) : n.lang || undefined }; else r.mainLang = n.lang.slice(1); },
    // (French sets a caption's number and text apart with a dash)
    sep: (r) => LANGS[r.mainLang]?.sep,
    // (\autoref's text for a number (HTML): the name of the counter as it was at the \autoref, or none. A reference inside
    //  a name, its text)
    auto(r, k, num, nm, key) {
      const d = NAMES[k + "autorefname"], next = !d && nm[k + "autorefname"] === undefined; let h = nm[k + (next ? "name" : "autorefname")];
      // (one with commands: its label's kind, for the machine to run it by (kinds))
      if (r.autoRun?.has(k + (next ? "name" : "autorefname"))) (r.autoKinds ??= new Map()).set(key, k);
      if (h === "?" || h === "!") { r.problem("command", k + "autorefname"); h = undefined; }
      if (h === undefined) return d ? d + " " + num : num;
      r.inAuto = (r.inAuto || 0) + 1;
      try { return h.replaceAll(NUM, () => num).replace(/\u0001R(\d+)\u0002/g, (_, j) => (r.inAuto > 8 ? "" : r.resolveRef(r.refs[+j], false).replace(/<a\b[^>]*>|<\/a>/g, ""))); } finally { r.inAuto--; }
    },
  };
  return { machine, renderer };
}
