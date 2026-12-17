# Failure clusters by helper slice (2026-12-17 scoreboard)

88 of 108 typeset documents fail. Each line: failing documents with the cluster, the cluster, and their ids (scoreboard.json has each one's numbers; docs/*.check.json, kept off the repository, has check's problems). A document is in several clusters. Slices: A latex-figures, B latex-classes, C latex-math; "lead" is the scoreboard owner's (text plumbing, structure, and what isn't sorted yet).

## A latex-figures

| docs | cluster | ids |
|---|---|---|
| 32 | visual: tikz | A002 A003 A004 A005 A006 A007 A008 A025 A026 A027 A028 A045 A046 A047 A048 A049 A050 A053 A069 A070 A071 A072 A073 A074 A077 A078 A087 A091 A092 A097 A098 B001 |
| 13 | not-rendered: tikzpicture (\par isn't drawn by the preview yet) | A002 A003 A005 A006 A025 A027 A028 A046 A049 A072 A074 A078 A091 |
| 12 | command: resizebox | A001 A026 A028 A036 A037 A038 A061 A073 A078 A091 A092 A098 |
| 11 | environment: subfigure | A001 A002 A005 A026 A028 A029 A034 A045 A073 A091 A096 |
| 11 | visual: graphics | A028 A037 A043 A055 A057 A085 B002 B003 B006 B008 B009 |
| 5 | mathcommand: node | A004 A028 A045 A053 A073 |
| 5 | not-rendered: tikzpicture (the axis environment inside a picture isn't drawn by the preview ye | A026 A045 A069 A091 B001 |
| 3 | not-rendered: tikzpicture (the groupplot environment inside a picture isn't drawn by the previ | A026 A069 A097 |
| 2 | not-rendered: tikzpicture (an option the preview doesn't draw: baseline) | A002 A028 |

## B latex-classes

| docs | cluster | ids |
|---|---|---|
| 24 | command: affiliation | A019 A029 A043 A047 A051 A053 A054 A055 A057 A058 A059 A060 A061 A063 A065 A067 A068 A070 A071 A073 A074 A075 A076 A088 |
| 9 | command: multirow | A001 A027 A028 A036 A038 A042 A061 A076 A079 |
| 8 | environment: algorithm | A001 A003 A005 A020 A029 A078 A079 A084 |
| 8 | command: addlinespace | A025 A026 A028 A038 A043 A079 A084 A087 |
| 7 | command: multicolumn | A025 A043 A061 A065 A067 A079 A088 |
| 7 | environment: acknowledgments | A047 A061 A063 A065 A068 A074 A076 |
| 6 | environment: algorithmic | A001 A005 A020 A029 A079 A084 |
| 5 | command: affil | A006 A007 A026 A072 A086 |
| 5 | environment: frontmatter | A008 A016 A019 A060 A088 |
| 5 | command: ead | A008 A016 A019 A067 A088 |
| 5 | command: shortstack | A008 A025 A028 A038 A043 |
| 4 | command: State | A001 A005 A029 A079 |
| 4 | command: corref | A008 A016 A019 A088 |
| 4 | command: cortext | A008 A016 A019 A088 |
| 4 | environment: keyword | A008 A019 A060 A088 |
| 4 | command: sep | A008 A019 A060 A088 |
| 3 | command: If | A003 A005 A079 |
| 3 | command: country | A007 A043 A086 |
| 3 | command: For | A029 A078 A079 |
| 3 | command: endfirsthead | A061 A067 A088 |
| 3 | command: endhead | A061 A067 A088 |
| 2 | environment: subtable | A005 A087 |
| 2 | command: orgaddress | A007 A086 |
| 2 | command: bmhead | A007 A086 |
| 2 | command: STATE | A020 A084 |
| 2 | command: FOR | A020 A084 |
| 2 | environment: restatable | A026 A027 |
| 2 | command: orcidlink | A029 A098 |
| 2 | environment: IEEEkeywords | A037 A091 |
| 2 | command: lhead | A038 A087 |
| 2 | command: acknowledgments | A046 A073 |
| 2 | command: correspondingauthor | A063 A065 |
| 2 | environment: IEEEbiographynophoto | A078 A091 |
| 2 | environment: threeparttable | A079 A081 |

## C latex-math

| docs | cluster | ids |
|---|---|---|
| 12 | math: (KaTeX) | A002 A017 A020 A023 A024 A026 A048 A050 A066 A073 A091 A098 |
| 7 | mathcommand: mbox | A005 A009 A015 A020 A061 A077 A079 |
| 7 | environment: subequations | A045 A047 A049 A074 A091 A092 A096 |
| 6 | mathcommand: ensuremath | A049 A053 A064 A066 A072 A078 |
| 5 | mathcommand: mathds | A015 A026 A051 A072 A079 |
| 4 | mathcommand: draw | A004 A045 A073 A091 |
| 4 | mathcommand: Tilde | A072 A075 A091 A098 |
| 2 | mathcommand: xspace | A004 A076 |
| 2 | mathcommand: foreach | A004 A073 |
| 2 | mathcommand: x | A004 A073 |
| 2 | mathcommand: D | A005 A062 |
| 2 | mathcommand: normalfont | A015 A078 |
| 2 | mathcommand: mathbbm | A018 A091 |
| 2 | mathcommand: comm | A048 A075 |
| 2 | mathcommand: dd | A062 A075 |
| 2 | mathcommand: k | A062 A073 |

## lead (unassigned)

| docs | cluster | ids |
|---|---|---|
| 79 | text: below 0.85 | A001 A002 A004 A005 A006 A007 A008 A009 A010 A011 A012 A013 A014 A015 A016 A017 A018 A019 A020 A021 A022 A023 A024 A026 A028 A029 A034 A036 A037 A038 A042 A045 A046 A047 A048 A049 A050 A051 A053 A054 A057 A058 A059 A060 A061 A062 A063 A064 A065 A066 A067 A068 A070 A071 A072 A073 A074 A075 A076 A077 A078 A079 A084 A085 A086 A088 A089 A091 A092 A096 A097 A098 A100 B001 B002 B003 B005 B008 B009 |
| 12 | command: space | A003 A009 A029 A053 A054 A057 A058 A059 A071 A074 A075 A076 |
| 10 | command: spacefactor | A029 A053 A054 A057 A058 A059 A071 A074 A075 A076 |
| 9 | struct: captions | A037 A042 A043 A048 A055 A057 A067 A085 B009 |
| 7 | struct: displays | A012 A037 A051 A055 A061 A062 B009 |
| 6 | struct: items | A029 A037 A042 A048 A081 B009 |
| 5 | command: qed | A022 A048 A084 A092 A097 |
| 5 | command: apj | A061 A063 A064 A065 A066 |
| 5 | command: aap | A061 A063 A064 A065 A066 |
| 5 | command: apjl | A061 A063 A064 A065 A066 |
| 4 | command: text | A017 A050 A079 A089 |
| 4 | struct: headings | A037 A055 B006 B009 |
| 4 | environment: widetext | A047 A057 A070 A071 |
| 4 | command: mnras | A061 A064 A065 A066 |
| 4 | command: nat | A061 A063 A065 A066 |
| 3 | command: city | A007 A043 A086 |
| 3 | command: abstract | A007 A064 A086 |
| 3 | command: pacs | A007 A054 A076 |
| 3 | command: footnotetext | A009 A028 A046 |
| 3 | command: num | A014 A058 A087 |
| 3 | command: frac | A017 A050 A062 |
| 3 | command: onecolumngrid | A029 A054 A075 |
| 3 | command: urlprefix | A029 A053 A058 |
| 3 | command: @@endlink | A029 A053 A058 |
| 3 | command: bibinfo | A029 A053 A058 |
| 3 | command: BibitemShut | A029 A053 A058 |
| 3 | command: citenamefont | A029 A053 A058 |
| 3 | command: BibitemOpen | A029 A053 A058 |
| 3 | command: bibfield | A029 A053 A058 |
| 3 | command: bibfnamefont | A029 A053 A058 |
| 3 | command: bibnamefont | A029 A053 A058 |
| 3 | command: rotatebox | A042 A069 A098 |
| 3 | command: ifmmode | A053 A057 A073 |
| 3 | command: aj | A061 A064 A065 |
| 3 | command: endfoot | A061 A067 A088 |
| 3 | command: endlastfoot | A061 A067 A088 |
| 3 | command: araa | A064 A065 A066 |
| 3 | command: apjs | A064 A065 A066 |
| 3 | environment: theorem | A092 B003 B006 |
| 3 | struct: frames | B003 B005 B009 |
| 2 | command: xspace | A004 A073 |
| 2 | command: EndIf | A005 A079 |
| 2 | command: fnm | A007 A086 |
| 2 | command: sur | A007 A086 |
| 2 | command: orgdiv | A007 A086 |
| 2 | command: orgname | A007 A086 |
| 2 | command: postcode | A007 A086 |
| 2 | environment: appendices | A007 A092 |
| 2 | command: be | A017 A050 |
| 2 | environment: cases | A017 A050 |
| 2 | command: pi | A017 A050 |
| 2 | command: ee | A017 A050 |
| 2 | command: gamma | A017 A062 |
| 2 | command: omega | A017 A062 |
| 2 | command: wedge | A017 A050 |
| 2 | command: colon | A017 A050 |
| 2 | command: Lambda | A017 A050 |
| 2 | command: sum | A017 A050 |
| 2 | command: leq | A017 A050 |
| 2 | command: Big | A017 A050 |
| 2 | command: prod | A017 A050 |
| 2 | command: subseteq | A017 A050 |
| 2 | command: subset | A017 A050 |
| 2 | command: textcite | A020 A081 |
| 2 | command: REQUIRE | A020 A084 |
| 2 | command: ENDFOR | A020 A084 |
| 2 | command: RETURN | A020 A084 |
| 2 | environment: samepage | A021 A097 |
| 2 | command: addtocontents | A028 A089 |
| 2 | command: Require | A029 A079 |
| 2 | command: EndFor | A029 A079 |
| 2 | command: Eprint | A029 A053 |
| 2 | command: natexlab | A029 A053 |
| 2 | environment: adjustbox | A048 A081 |
| 2 | command: Gamma | A050 A062 |
| 2 | command: sqrt | A050 A062 |
| 2 | command: check | A057 A073 |
| 2 | command: preprint | A058 A076 |
| 2 | command: si | A058 A096 |
| 2 | command: captionof | A060 A092 |
| 2 | command: prd | A061 A066 |
| 2 | command: citealp | A063 A084 |
| 2 | command: nar | A065 A066 |
| 2 | command: apss | A065 A066 |
| 2 | toolarge: this block is too large (2206 KiB, over 2048 KiB) | A067 A089 |
| 2 | environment: definition | A072 A092 |
| 2 | command: makecell | A081 A087 |

