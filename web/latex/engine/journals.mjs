// The astronomy journal abbreviations, a lazy chunk (sagebrush-latex-journals.js): the text of \apj, \aap, \mnras and
// the rest, which the astronomy classes define and their .bib files and .bbl's use. Each class prints its own forms:
// mnras "Phys. Rev. D", AASTeX "PhRvD". Fetched when a document of one of those classes uses one (render.mjs: a name
// in symbols.mjs JOURNAL_NAMES, needJournals), installed by the host (render.mjs installJournals) and then rendered
// again; the CLI and the tests install it at once. Under any other class the names are undefined, as in LaTeX.
// (as pdfLaTeX prints them with mnras 3.2)
const MNRAS = {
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
  jcap: "J. Cosmology Astropart. Phys.", nar: "New Astron. Rev.", icarus: "Icarus", rmxaa: "Rev. Mex. Astron. Astrofis.", cjaa: "Chinese J. Astron. Astrophys.",
};
// (as pdfLaTeX prints them with AASTeX 6.3.1 and 7.0.1, the same)
const AASTEX = {
  aj: "AJ", actaa: "AcA", araa: "ARA&A", apj: "ApJ", apjl: "ApJL", apjs: "ApJS", ao: "ApOpt", apss: "Ap&SS",
  aap: "A&A", aapr: "A&A Rv", aaps: "A&AS", azh: "AZh", baas: "BAAS", caa: "ChA&A", jrasc: "JRASC", memras: "MmRAS",
  mnras: "MNRAS", na: "NewA", pra: "PhRvA", prb: "PhRvB", prc: "PhRvC", prd: "PhRvD", pre: "PhRvE", prl: "PhRvL",
  pasa: "PASA", pasp: "PASP", pasj: "PASJ", qjras: "QJRAS", skytel: "S&T", solphys: "SoPh", sovast: "Soviet Ast.",
  ssr: "SSRv", zap: "ZA", nat: "Nature", iaucirc: "IAUC", aplett: "Astrophys. Lett.", bain: "BAN", fcp: "FCPh",
  gca: "GeoCoA", grl: "Geophys. Res. Lett.", jcp: "JChPh", jgr: "J. Geophys. Res.", jqsrt: "JQSRT",
  memsai: "Mem. Soc. Astron. Italiana", nphysa: "NuPhA", physrep: "PhR", physscr: "PhyS",
  planss: "Planet. Space Sci.", procspie: "Proc. SPIE", jcap: "JCAP", nar: "NewAR", icarus: "Icarus", rmxaa: "RMxAA", cjaa: "ChJA&A",
};

/** Called once by render.mjs installJournals: the journals' text, by class family ("mnras", "aastex"). */
export function install() { return { mnras: MNRAS, aastex: AASTEX }; }
