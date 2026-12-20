// The astronomy journal abbreviations, a lazy chunk (sagebrush-latex-journals.js): the text of \apj, \aap, \mnras and
// the rest, which the astronomy classes (aastex, mnras, aa) define and their .bib files and .bbl's use. Fetched when a
// document uses one (render.mjs: a name in symbols.mjs JOURNAL_NAMES, needJournals), installed by the host
// (render.mjs installJournals) and then rendered again; the CLI and the tests install it at once.
// (the journal abbreviations the astronomy classes (aastex, mnras, aa) define, which their .bbl files use, \apj for
//  "ApJ": as pdfLaTeX prints them with mnras)
const JOURNALS = {
  aj: "AJ", actaa: "Acta Astron.", araa: "ARA&A", apj: "ApJ", apjl: "ApJ", apjs: "ApJS", ao: "Appl. Opt.",
  apss: "Ap&SS", aap: "A&A", aapr: "A&ARv", aaps: "A&AS", azh: "Azh", baas: "BAAS",
  caa: "Chinese Astron. Astrophys.", jrasc: "J. R. Astron. Soc. Canada", memras: "Mem. RAS", mnras: "MNRAS",
  na: "New Astron.", pra: "Phys. Rev. A", prb: "Phys. Rev. B", prc: "Phys. Rev. C", prd: "Phys. Rev. D",
  pre: "Phys. Rev. E", prl: "Phys. Rev. Lett.", pasa: "Publ. Astron. Soc. Australia", pasp: "PASP", pasj: "PASJ",
  qjras: "QJRAS", skytel: "Sky & Telesc.", solphys: "Sol. Phys.", sovast: "Soviet Ast.", ssr: "Space Sci. Rev.",
  zap: "Z. Astrophys.", nat: "Nature", iaucirc: "IAU Circ.", aplett: "Astrophys. Lett.",
  bain: "Bull. Astron. Inst. Netherlands", fcp: "Fundamentals Cosmic Phys.", gca: "Geochimica Cosmochimica Acta",
  grl: "Geophys. Res. Lett.", jcp: "J. Chem. Phys.", jgr: "J. Geophys. Res.",
  jqsrt: "J. Quant. Spectrosc. Radiative Transfer", memsai: "Mem. Soc. Astron. Italiana", nphysa: "Nuclear Phys. A",
  physrep: "Phys. Rep.", physscr: "Phys. Scr.", planss: "Planet. Space Sci.", procspie: "Proc. SPIE",
};

/** Called once by render.mjs installJournals: the journals' text, by name. */
export function install() { return JOURNALS; }
