// The clean-room corpus's inputs: TikZ smooth plots, \foreach ranges with "...", and BibTeX plain-style entries.
// Their expected outputs are TeX Live's, made by running it (generate.mjs), never written by hand.

// ---- TikZ plots: each picture's body; its paths are compared after a 1pt reference square at the origin
const PTS = {
  three: "(0,0) (1,1) (2,0)",
  zig: "(0,0) (1,1) (2,0) (3,1)",
  wide: "(0,0) (0.5,2) (3,2.5) (4,0) (6,1)",
  uneven: "(0,0) (0.2,1) (3,1.2) (3.1,0)",
  repeat: "(0,0) (1,1) (1,1) (2,0)",
  two: "(0,0) (2,1)",
  one: "(1,1)",
  vertical: "(0,0) (0,1) (0,2) (1,2)",
};
export const PLOTS = [];
for (const [name, pts] of Object.entries(PTS)) {
  for (const t of [null, 0, 0.25, 0.55, 1, 1.5]) {
    const opt = t === null ? "smooth" : `smooth, tension=${t}`;
    PLOTS.push({ id: `coords-${name}-t${t === null ? "default" : t}`, body: `\\draw plot[${opt}] coordinates {${pts}};` });
  }
  PLOTS.push({ id: `coords-${name}-cycle`, body: `\\draw plot[smooth cycle] coordinates {${pts}};` });
  PLOTS.push({ id: `coords-${name}-cycle-t1`, body: `\\draw plot[smooth cycle, tension=1] coordinates {${pts}};` });
}
// (a path continued by a smooth plot, and a plot continued after it)
PLOTS.push({ id: "path-then-smooth", body: "\\draw (0,0) -- (1,0) plot[smooth] coordinates {(2,1) (3,0) (4,1)};" });
PLOTS.push({ id: "smooth-then-path", body: "\\draw plot[smooth] coordinates {(0,0) (1,1) (2,0)} -- (3,1);" });
// (after a closed smooth plot: where a relative or absolute continuation starts, and a two-point cycle's)
PLOTS.push({ id: "cycle-then-rel", body: "\\draw plot[smooth cycle] coordinates {(0pt,0pt) (10pt,10pt) (20pt,0pt)} -- ++(10pt,0pt);" });
PLOTS.push({ id: "cycle-then-abs", body: "\\draw plot[smooth cycle] coordinates {(0,0) (1,1) (2,0)} -- (3,1);" });
PLOTS.push({ id: "cycle2-then-line", body: "\\draw plot[smooth cycle] coordinates {(1,1) (2,2)} -- (3,3);" });
PLOTS.push({ id: "line-cycle2-line", body: "\\draw (0,0) -- (0,1) -- plot[smooth cycle] coordinates {(1,1) (2,2)} -- (3,3);" });
PLOTS.push({ id: "line-cycle-line", body: "\\draw (0,0) -- (0,1) -- plot[smooth cycle] coordinates {(1,1) (2,2) (3,1)} -- ++(1,0);" });
// (after a closed smooth plot whose last point is relative: where the continuation starts)
PLOTS.push({ id: "cycle-rel-last-then-rel", body: "\\draw plot[smooth cycle] coordinates {(0pt,0pt) (10pt,10pt) +(10pt,10pt)} -- ++(5pt,2pt);" });
PLOTS.push({ id: "cycle-rel-last-then-abs", body: "\\draw plot[smooth cycle] coordinates {(0pt,0pt) (10pt,10pt) +(10pt,10pt)} -- (30pt,5pt);" });
PLOTS.push({ id: "cycle-relrel-then-rel", body: "\\draw plot[smooth cycle] coordinates {(0pt,0pt) ++(10pt,10pt) ++(10pt,-5pt)} -- ++(5pt,2pt);" });
PLOTS.push({ id: "smooth-rel-last-then-rel", body: "\\draw plot[smooth] coordinates {(0pt,0pt) (10pt,10pt) +(10pt,10pt)} -- ++(5pt,2pt);" });
// (sampled functions: domain, samples, variable, samples at, and the defaults)
const FN = [
  ["x2-d02-s5", "plot[smooth, domain=0:2, samples=5] (\\x,{\\x*\\x})"],
  ["x2-d02-s3", "plot[smooth, domain=0:2, samples=3] (\\x,{\\x*\\x})"],
  ["x2-d02-s2", "plot[smooth, domain=0:2, samples=2] (\\x,{\\x*\\x})"],
  ["sin-default", "plot[smooth] (\\x,{sin(\\x r)})"],
  ["sin-dm33", "plot[smooth, domain=-3:3] (\\x,{sin(\\x r)})"],
  ["sin-dm33-s7", "plot[smooth, domain=-3:3, samples=7] (\\x,{sin(\\x r)})"],
  ["sin-d33-rev", "plot[smooth, domain=3:-3, samples=7] (\\x,{sin(\\x r)})"],
  ["t-variable", "plot[smooth, variable=\\t, domain=0:1, samples=4] ({\\t},{1-\\t*\\t})"],
  ["samples-at", "plot[smooth, samples at={0,0.5,2,3}] (\\x,{\\x/2})"],
  ["samples-at-range", "plot[smooth, samples at={0,0.5,...,2}] (\\x,{\\x*\\x/2})"],
  ["lines-d02-s5", "plot[domain=0:2, samples=5] (\\x,{\\x*\\x})"],
  ["lines-default", "plot (\\x,{\\x/5})"],
  ["tension1-fn", "plot[smooth, tension=1, domain=0:2, samples=5] (\\x,{\\x*\\x})"],
  ["scope-samples", "[domain=0:1, samples=3] plot[smooth] (\\x,{\\x})"],
  // (domains a sample count doesn't divide evenly in binary: how many points TeX Live draws, and where the last is)
  ["nd-01-s7", "plot[domain=0:1, samples=7] (\\x,{\\x*\\x/4})"],
  ["nd-01-s10", "plot[domain=0:1, samples=10] (\\x,{\\x*\\x/4})"],
  ["nd-01-s25", "plot[domain=0:1, samples=25] (\\x,{\\x*\\x/4})"],
  ["nd-010-s7", "plot[domain=0:10, samples=7] (\\x,{\\x*\\x/4})"],
  ["nd-010-s10", "plot[domain=0:10, samples=10] (\\x,{\\x*\\x/4})"],
  ["nd-0314-s4", "plot[domain=0:3.14, samples=4] (\\x,{\\x*\\x/4})"],
  ["nd-0314-s9", "plot[domain=0:3.14, samples=9] (\\x,{\\x*\\x/4})"],
  ["nd-0314-s13", "plot[domain=0:3.14, samples=13] (\\x,{\\x*\\x/4})"],
  ["nd-pm314-s7", "plot[domain=-3.14:3.14, samples=7] (\\x,{\\x*\\x/4})"],
  ["nd-pm314-s25", "plot[domain=-3.14:3.14, samples=25] (\\x,{\\x*\\x/4})"],
  ["nd-007-s3", "plot[domain=0:0.7, samples=3] (\\x,{\\x*\\x/4})"],
  ["nd-007-s25", "plot[domain=0:0.7, samples=25] (\\x,{\\x*\\x/4})"],
  ["nd-123-s7", "plot[domain=1:2.3, samples=7] (\\x,{\\x*\\x/4})"],
  ["nd-m103-s7", "plot[domain=-1:0.3, samples=7] (\\x,{\\x*\\x/4})"],
  ["nd-m103-s9", "plot[domain=-1:0.3, samples=9] (\\x,{\\x*\\x/4})"],
  ["nd-0471-s6", "plot[domain=0:4.71, samples=6] (\\x,{\\x*\\x/4})"],
  ["nd-0628-s4", "plot[domain=0:6.28, samples=4] (\\x,{\\x*\\x/4})"],
  ["nd-0628-s7", "plot[domain=0:6.28, samples=7] (\\x,{\\x*\\x/4})"],
  ["nd-10-s7", "plot[domain=1:0, samples=7] (\\x,{\\x*\\x/4})"],
  ["nd-cos-0628-s9", "plot[smooth, domain=0:6.28, samples=9] (\\x,{cos(\\x r)})"],
  ["nd-smooth-01-s7", "plot[smooth, domain=0:1, samples=7] (\\x,{\\x*\\x})"],
  // (a sample's value in an expression: as a value, so "\\x r" and "\\x^2" bind to all of it)
  ["at-sum-radians", "plot[samples at={1+1,1+2}] (\\x,{sin(\\x r)})"],
  ["at-sum-radians-sq", "plot[samples at={1+1,1+2}] (\\x,{\\x r^2/100})"],
  ["at-sum-square", "plot[samples at={1+1,0-2}] (\\x,{\\x^2/4})"],
  ["at-neg-square", "plot[samples at={-1,-2}] (\\x,{\\x^2/4})"],
  // (a unary minus right after an operator, in an expression under "r")
  ["at-radians-neg-div", "plot[samples at={1,2}] (\\x,{sin(\\x r/-\\x r)})"],
  ["at-radians-neg-mul", "plot[samples at={1,2}] (\\x,{sin(\\x r*-\\x r)/10})"],
  ["at-neg-div", "plot[samples at={1,2}] (\\x,{\\x/-\\x})"],
  ["at-neg-pow", "plot[samples at={1,2}] (\\x,{2^-\\x})"],
];
for (const [id, p] of FN) PLOTS.push({ id: "fn-" + id, body: id === "scope-samples" ? `\\draw${p};` : `\\draw ${p};` });

// ---- \foreach lists with "...": each case's values, in order, as \foreach gives them. (Not here: a step of zero,
// "1,1,...,5", on which TeX Live's \foreach never ends: there is no output to record; the preview should refuse it)
export const FOREACH = [
  ["int-up", "1,...,5"], ["int-step2", "1,3,...,11"], ["int-step3-overshoot", "1,4,...,12"], ["int-down", "5,...,1"],
  ["int-down-step2", "10,8,...,0"], ["neg", "-3,...,3"], ["neg-step", "-6,-4,...,4"], ["single", "3,...,3"],
  ["dec-step", "0,0.1,...,1"], ["dec-step-25", "0,0.25,...,1"], ["dec-down", "1,0.75,...,0"], ["dec-start", "0.5,...,3.5"],
  ["dec-step3", "0,0.3,...,1"], ["big-step", "0,100,...,1000"], ["prefix", "0,2,...,6,10"], ["suffix-items", "1,...,3,7,9"],
  ["both-sides", "a,1,...,4,b"], ["letters", "a,...,e"], ["letters-step", "a,c,...,i"], ["Letters", "A,...,F"],
  ["letters-down", "e,...,a"], ["plain-list", "1,2,4,8"], ["empty", ""], ["spaces", " 1 , 3 , ... , 9 "],
  ["unit-like", "0cm,1cm,...,3cm"], ["two-ranges", "1,...,3,10,...,12"], ["exp-step", "1,2,...,1"],
  ["frac-third", "0,0.333,...,1"], ["large-n", "1,...,40"],
  ["two-ranges-b", "1,...,3,5,...,8"], ["two-ranges-c", "2,4,...,8,9,...,11"],
  ["word-then-range", "intro,1,...,3"], ["word-then-range-2", "a1,2,...,5"],
];

// ---- BibTeX's plain style: groups, each a .bib and the keys cited, in order ("*": all)
const ALL_TYPES = String.raw`
@article{art, author = {Ann Author and Bob Bobson}, title = {An Article Title}, journal = {Journal of Things}, year = 1999, volume = 12, number = 3, pages = {100--110}, month = jan, note = {A note}}
@article{art-min, author = {Carl Cee}, title = {Minimal article}, journal = {J. Minimal}, year = 2001}
@book{book, author = {Dana Dee}, title = {The Book}, publisher = {Pub House}, year = 2005, address = {Somewhere}, edition = {Second}, volume = 2, series = {Big Series}, month = feb}
@book{book-ed, editor = {Ed Editor and Fay Ef}, title = {Edited Book}, publisher = {Pub House}, year = 2006}
@booklet{booklet, title = {A Booklet}, author = {Gus Gee}, howpublished = {Handed out}, address = {Town}, month = mar, year = 2007}
@inbook{inbook, author = {Hal Aitch}, title = {In a Book}, chapter = 4, pages = {50--60}, publisher = {Pub House}, year = 2008, editor = {Ida Eye}, volume = 3, series = {Ser}, type = {Section}, edition = {Third}}
@incollection{incoll, author = {Jo Jay}, title = {A Chapter}, booktitle = {The Collection}, editor = {Kim Kay}, publisher = {Coll Press}, year = 2009, pages = {1--20}, chapter = 2, address = {City}, number = 5, series = {CS}}
@inproceedings{inproc, author = {Lee El}, title = {A Paper}, booktitle = {Proc. of the Conf.}, year = 2010, editor = {Mo Em}, volume = 7, series = {LNCS}, pages = {11--22}, address = {Venue}, month = apr, organization = {The Org}, publisher = {Proc Pub}}
@conference{conf, author = {Ned En}, title = {Conference Paper}, booktitle = {Conf. Proc.}, year = 2011, pages = 5}
@manual{manual, title = {The Manual}, author = {Oz Oh}, organization = {Manual Org}, address = {Org Town}, edition = {First}, month = may, year = 2012}
@manual{manual-org, title = {Org Manual}, organization = {Only Org}, year = 2012}
@mastersthesis{msthesis, author = {Pat Pea}, title = {A Thesis}, school = {The School}, year = 2013, type = {Diploma thesis}, address = {Campus}, month = jun}
@misc{misc, author = {Quin Cue}, title = {Misc Thing}, howpublished = {Online}, month = jul, year = 2014, note = {Seen}}
@misc{misc-empty, note = {Only a note}}
@phdthesis{phd, author = {Rae Ar}, title = {Doctoral Work}, school = {Univ School}, year = 2015, address = {Uni Town}, month = aug}
@proceedings{proc, title = {The Proceedings}, year = 2016, editor = {Sue Es}, volume = 9, series = {Proc Series}, address = {Place}, month = sep, organization = {Proc Org}, publisher = {PP}}
@proceedings{proc-org, title = {Org Proceedings}, year = 2016, organization = {Just Org}}
@techreport{tr, author = {Tim Tee}, title = {A Report}, institution = {The Institute}, year = 2017, type = {Memo}, number = {TR-7}, address = {Lab}, month = oct}
@techreport{tr-min, author = {Uma You}, title = {Short Report}, institution = {Inst}, year = 2017}
@unpublished{unpub, author = {Val Vee}, title = {Not Yet}, note = {Draft}, month = nov, year = 2018}
`;
const CROSSREF = String.raw`
@inproceedings{c1, author = {Wes Dub}, title = {Child One}, crossref = {parent}, pages = {1--5}}
@inproceedings{c2, author = {Xan Ex}, title = {Child Two}, crossref = {parent}, pages = {6--9}}
@inproceedings{c3, author = {Yu Why}, title = {Child Three}, crossref = {parent2}, pages = {3}}
@incollection{c4, author = {Zed Zee}, title = {Coll Child}, crossref = {book-parent}, pages = {10--12}}
@inbook{c5, author = {Abe Ay}, title = {Inbook Child}, crossref = {book-parent}, chapter = 3}
@proceedings{parent, title = {Parent Proceedings}, booktitle = {Parent Proceedings}, editor = {Pa Rent}, year = 2019, publisher = {PubP}, key = {Parent}}
@proceedings{parent2, title = {Second Parent}, booktitle = {Second Parent}, year = 2020, volume = 4, series = {Ser2}, editor = {Pe Two}}
@book{book-parent, title = {Parent Book}, booktitle = {Parent Book}, editor = {Bo Ok}, publisher = {BP}, year = 2021, volume = 1, series = {Book Ser}}
`;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
  .map((m, i) => `@misc{m${String(i + 1).padStart(2, "0")}, author = {Month Test}, title = {Month ${m}}, month = ${m}, year = 2000}`).join("\n");
const JOURNALS = ["acmcs", "acta", "cacm", "ibmjrd", "ibmsj", "ieeese", "ieeetc", "ieeetcad", "ipl", "jacm", "jcss", "scp", "sicomp", "tocs", "tods", "tog", "toms", "toois", "toplas", "tcs"]
  .map((j) => `@article{j-${j}, author = {Journal Test}, title = {Journal ${j}}, journal = ${j}, year = 2000}`).join("\n");
const NAMES = String.raw`
@misc{n1, author = {von Neumann, John and Ludwig van Beethoven and Smith, Jr., John}, title = {Names}, year = 1}
@misc{n2, author = {{The Big Committee}}, title = {Corporate}, year = 2}
@misc{n3, author = {A. One and B. Two and C. Three and others}, title = {Others}, year = 3}
@misc{n4, author = {Jean-Paul Sartre and {\'E}mile Zola}, title = {Accents {\'e}}, year = 4}
@misc{n5, author = {One Author}, editor = {An Editor}, title = {Both}, year = 5}
@misc{n6, title = {The {TeX} Book and {LaTeX}: Case}, year = 6}
@misc{n7, author = {Two Authors and Second Person}, title = {Ends with a question?}, year = 7}
@misc{n8, author = {Sam Same}, title = {First}, year = 2000}
@misc{n9, author = {Sam Same}, title = {Second}, year = 2000}
@book{n10, author = {Vol Num}, title = {Vol and Num}, volume = 3, number = 4, series = {S}, publisher = {P}, year = 2000}
@article{n11, author = {Pages Single}, title = {Single page}, journal = {J}, year = 2000, pages = 7}
@article{n12, author = {Pages Plus}, title = {Pages plus}, journal = {J}, year = 2000, pages = {7+}}
@article{n13, author = {String Macro}, title = {With @string}, journal = myj, year = 2000}
`;
const G_SORT_ORGANIZATION = String.raw`
@manual{a, key = {A}, organization = {Z}, title = {Same Title}, year = 2000}
@manual{b, key = {B}, organization = {B}, title = {Same Title}, year = 2000}
@proceedings{p1, organization = {Zeta Org}, title = {Same Proc}, year = 2000}
@proceedings{p2, organization = {Alpha Org}, title = {Same Proc}, year = 2000}
@manual{t1, organization = {The Zebra Group}, title = {Manual}, year = 2000}
@manual{t2, organization = {The Aardvark Group}, title = {Manual}, year = 2000}
`;
const G_CROSSREF_EDITOR_AUTHOR = String.raw`
@inproceedings{c1, author = {Jane Doe}, title = {Child}, crossref = {p}}
@inproceedings{c2, author = {Jane Doe}, key = {Label}, title = {Child Two}, crossref = {p}}
@proceedings{p, editor = {Jane Doe}, booktitle = {Collected Work}, title = {Collected Work}, year = 2001}
`;
const G_CROSSREF_ETAL = String.raw`
@inproceedings{e1, author = {Ann Author}, title = {First}, crossref = {q}}
@inproceedings{e2, author = {Bob Author}, title = {Second}, crossref = {q}}
@proceedings{q, editor = {A. One and B. Two and C. Three}, title = {Many Editors}, booktitle = {Many Editors}, year = 2002}
@inbook{b1, author = {Cy Author}, chapter = {1}, crossref = {bk}}
@book{bk, author = {Book Writer}, title = {The Book}, publisher = {P}, year = 2020}
`;
const G_SORT_ACCENTS = String.raw`
@article{s1, author = {Aaron}, title = {T}, journal = {J}, year = 2000}
@article{s2, author = {{\AA}land}, title = {T}, journal = {J}, year = 2000}
@article{s3, author = {{\o}stergaard}, title = {T}, journal = {J}, year = 2000}
@article{s4, author = {Ostergaard}, title = {T}, journal = {J}, year = 2000}
@article{s5, author = {Stra{\ss}e}, title = {T}, journal = {J}, year = 2000}
@article{s6, author = {Strase}, title = {T}, journal = {J}, year = 2000}
@misc{m1, key = {z}, title = {X {\TeX \TeX ABC}}}
@misc{m2, key = {z}, title = {X ABC}}
`;
const G_NAME_FORMS = String.raw`
@misc{f1, author = {De-la Cruz, John}, title = {A}}
@misc{f2, author = {{C} Smith}, title = {B}}
@misc{f3, author = {John van-Dyke}, title = {C}}
@misc{f4, author = {Ann Doe~and~John Poe}, title = {D}}
@misc{f5, author = {Doe, Jr III IV, John}, title = {E}}
@misc{f6, author = {Jean-Baptiste Emmanuel Zorg}, title = {F}}
@misc{f7, author = {Al Be}, title = {G}}
`;
const G_PUNCTUATION_AND_WRAP = String.raw`
@misc{w1, author = {Long Word}, title = {Wrap}, note = {b xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx}}
@misc{w2, author = {Ask Me}, title = {Why?}, note = {Really?}, howpublished = {Online!}}
@book{w3, author = {Q. Mark}, title = {Is it?}, publisher = {P?}, year = 2000}
`;
const G_ORGANIZATION_PRECEDENCE = String.raw`
@proceedings{org, organization = {The Zebra}, key = {A}, title = {T}, year = 2000}
@proceedings{key, key = {B}, title = {T}, year = 2000}
@proceedings{editor, editor = {Jo Alpha}, organization = {The Zebra}, title = {T}, year = 2000}
@manual{author, author = {Jo Alpha}, organization = {The Zebra}, key = {B}, title = {T}, year = 2000}
@manual{empty, organization = {}, key = {C}, title = {T}, year = 2000}
@manual{lower, organization = {the Aardvark}, title = {T}, year = 2000}
@manual{an, organization = {An Armadillo}, title = {T}, year = 2000}
`;
const G_CROSSREF_LABEL_BOUNDARIES = String.raw`
@incollection{key, author = {Jane Doe}, title = {Child}, crossref = {coll}}
@conference{different, author = {Doe, Jane}, title = {Child}, crossref = {coll}}
@inbook{volume, author = {Jane Doe}, chapter = 3, volume = 12, crossref = {vol}}
@inproceedings{etc, author = {Jo Bell}, title = {Child}, crossref = {many}}
@proceedings{coll, editor = {Jane Doe}, key = {Parent label}, booktitle = {Collection}, title = {Collection}, year = 2000}
@book{vol, title = {Book}, author = {Jane Doe}, publisher = {Press}, year = 2000}
@proceedings{many, editor = {Ann van Lane and others}, title = {Proceedings}, booktitle = {Proceedings}, year = 2000}
`;
const G_SORT_SPECIAL_GROUPS = String.raw`
@misc{digits, key = {c123}, title = {T}}
@misc{accent, key = {{\v C 123}}, title = {T}}
@misc{ligature, key = {{\v C \ae A}}, title = {T}}
@misc{letters, key = {caea}, title = {T}}
@misc{nested, key = {{{\AA}}}, title = {T}}
@misc{one, key = {a}, title = {T}}
@misc{two, key = {aa}, title = {T}}
@misc{symbol, key = {{\v C-A}}, title = {T}}
@misc{no-space, key = {ca}, title = {T}}
`;
const G_NAME_AND_WRAP_BOUNDARIES = String.raw`
@misc{trailing, author = {Doe, Jr,}, title = {T}}
@misc{extra, author = {Doe, Jr, John-, Paul}, title = {T}}
@misc{upper, author = {John Van-Dyke}, title = {T}}
@misc{lower, author = {John Van-de-Berg}, title = {T}}
@misc{lower-tie, author = {John a-B}, title = {T}}
@misc{brace-tie, author = {{\v C} Smith and {C} Smith}, title = {T}}
@misc{empty-name, author = {Ann Doe and and John Poe}, title = {T}}
@misc{fits, author = {Long Word}, title = {Wrap}, note = {b ${"x".repeat(66)}}}
@misc{breaks, author = {Long Word}, title = {Wrap}, note = {b ${"x".repeat(67)}}}
@misc{long-word, author = {Long Word}, title = {Wrap}, note = {b ${"x".repeat(78)} tail}}
`;
const G_WRAP_FIRST_WORD = String.raw`
@misc{w0, key = {w0}, note = {b xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx}}
@misc{w1, key = {w1}, note = {ab xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx}}
@misc{w2, key = {w2}, note = {abc xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx}}
@misc{w3, key = {w3}, note = {abcd xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx}}
@misc{w4, key = {w4}, note = {b xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx}}
@misc{w5, key = {w5}, note = {a b xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx}}
@misc{w6, key = {w6}, note = {b ${"x".repeat(80)} tail}}
@misc{w7, key = {w7}, title = {Lead}, note = {a ${"x".repeat(67)}}}
@misc{w8, key = {w8}, note = {${"z".repeat(79)} a ${"x".repeat(74)}}}
@misc{w9, key = {w9}, note = {${"z".repeat(79)} a ${"x".repeat(75)}}}
@misc{wa, key = {wa}, note = {${"é"} ${"x".repeat(78)}}}
@misc{wb, key = {wb}, note = {${"漢"} ${"x".repeat(75)}}}
`;
// (#5733: an @string keeps the spaces at its ends, so they survive "#"; spaces from pieces side by side are one; a
//  field's own ends are trimmed. White space is space, tab, CR and LF only, after a title's ":" too; an @string's
//  own name in its definition is empty; a macro name folds A-Z only)
const G_STRING_SPACES = String.raw`
@string{label = "Prefix "}
@string{lead = "  Lead"}
@string{both = "  Mid   dle  "}
@string{sp = " "}
@string{chain = label # "Chained "}
@misc{x, title = label # "Suffix"}
@misc{y, title = "A" # lead}
@misc{z, title = "A" # both # "B"}
@misc{w, title = both}
@misc{v, title = "A" # sp # sp # "B"}
@misc{u, title = " Q " # " R "}
@misc{t, title = {  S  } # label}
@misc{s, title = label}
@misc{r, title = "X" # {   } # "Y"}
@misc{q, title = chain # "End"}
@misc{p, title = "Pre" # sp, note = sp # "Post"}
@string{self = " "}
@string{self = self # "Suffix"}
@string{self2 = "X"}
@string{self2 = "Q" # self2 # " Z"}
@misc{o, title = "A" # self, note = "B" # self2}
@string{nbsp = "${"\u00a0"}"}
@string{thin = "${"\u2009"}"}
@misc{n, title = "A" # nbsp # "B", note = "${"\u00a0"}C${"\u00a0\u00a0"}D${"\u00a0"}"}
@misc{m, title = "A" # thin # "B", note = "C" # thin # " " # thin # "D"}
@misc{l, title = "A${"\t\r\n"}B", note = "C${"\v\f"}D"}
@string{CAF${"\u00c9"} = "Alpha"}
@string{caf${"\u00e9"} = CAF${"\u00c9"} # "Beta"}
@string{Mx = "One"}
@string{mX = MX # "Two"}
@misc{k, title = caf${"\u00e9"}, note = caf${"\u00c9"} # mx}
@misc{j, title = "Title:" # nbsp # "Second Word", note = "Note:${"\u2009"}Third Word"}
@misc{i, title = "Title:${"\v"}Second Word", note = "Note:" # sp # "Third Word"}
`;
export const BIB = [
  { id: "all-types", bib: ALL_TYPES, cite: ["*"] },
  { id: "all-types-cited-order", bib: ALL_TYPES, cite: ["unpub", "art", "proc", "book", "misc"] },
  { id: "crossref-one-child", bib: CROSSREF, cite: ["c1"] },
  { id: "crossref-two-children", bib: CROSSREF, cite: ["c1", "c2"] },
  { id: "crossref-all", bib: CROSSREF, cite: ["*"] },
  { id: "crossref-books", bib: CROSSREF, cite: ["c4", "c5"] },
  { id: "months", bib: MONTHS, cite: ["*"] },
  { id: "journals", bib: JOURNALS, cite: ["*"] },
  { id: "names-and-fields", bib: "@string{myj = {My Journal}}\n" + NAMES, cite: ["*"] },  { id: "sort-organization", bib: G_SORT_ORGANIZATION, cite: ["a", "b", "p1", "p2", "t1", "t2"] },
  { id: "crossref-editor-author", bib: G_CROSSREF_EDITOR_AUTHOR, cite: ["c1", "c2", "p"] },
  { id: "crossref-etal", bib: G_CROSSREF_ETAL, cite: ["e1", "e2", "q", "b1", "bk"] },
  { id: "sort-accents", bib: G_SORT_ACCENTS, cite: ["*"] },
  { id: "name-forms", bib: G_NAME_FORMS, cite: ["*"] },
  { id: "punctuation-and-wrap", bib: G_PUNCTUATION_AND_WRAP, cite: ["*"] },
  { id: "organization-precedence", bib: G_ORGANIZATION_PRECEDENCE, cite: ["*"] },
  { id: "crossref-label-boundaries", bib: G_CROSSREF_LABEL_BOUNDARIES, cite: ["*"] },
  { id: "sort-special-groups", bib: G_SORT_SPECIAL_GROUPS, cite: ["*"] },
  { id: "name-and-wrap-boundaries", bib: G_NAME_AND_WRAP_BOUNDARIES, cite: ["*"] },
  { id: "wrap-first-word", bib: G_WRAP_FIRST_WORD, cite: ["*"] },
  { id: "string-spaces", bib: G_STRING_SPACES, cite: ["*"] },
];

// ---- \the of a dimension: TeX's own printing of a value in pt, for values given exactly in scaled points (sp, 2^-16 pt),
// across rounding edges, negatives, tiny and the largest values. The expected text is what TeX Live's \the writes.
const SP = [0, 1, 2, 3, 4, 5, 7, 8, 10, 11, 32767, 32768, 32769, 65535, 65536, 65537, 98304, 131072, 6553, 6554, 6555, 655, 656,
  13107, 13108, 19660, 19661, 26214, 26215, 39321, 39322, 45875, 45876, 52428, 52429, 58982, 58983, 65470, 65471, 65534,
  1073741823, 1073741822, 1073676288, 1073709055, 123456789, 99999999, 65536 * 100 + 1, 65536 * 1000 - 1, 65536 * 16383 + 65535];
export const DIMENS = [...SP, ...SP.filter((n) => n > 0).map((n) => -n)];
// (and the same values written as decimals in pt, as a document gives them: what TeX reads them as, then prints)
export const DIMEN_TEXT = ["0.1pt", "0.2pt", "0.3pt", "0.5pt", "0.33333pt", "0.99999pt", "1.00001pt", "0.000001pt", "0.000007pt", "0.000008pt",
  "0.0000153pt", "0.0000152pt", "2.5pt", "-2.5pt", "16383.99999pt", "16383.99998pt", "-16383.99999pt", "1.23456789pt", "100.000005pt",
  "0.123456pt", "7.77777pt", "1e0pt", "-0.0pt", "+3pt", ".5pt", "3.pt"].filter((t) => !/e/.test(t));
