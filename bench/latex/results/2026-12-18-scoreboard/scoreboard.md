# LaTeX preview scoreboard (2026-12-18)

109 documents; TeX Live typeset 108 (the others are left out of the rates: 0 timed out, 0 not run (none)); 7 of the typeset ones with a nonzero TeX exit. Commit b1b874101f (#18025's head, landed as 3d9eb68f), pdfTeX 3.141592653-2.6-1.40.25 (TeX Live 2023/Debian).
A document passes when the preview renders, text Dice >= 0.85, structure >= 0.9 and visual >= 0.8. Medians below; math is the formulas drawn of those in the preview (a red KaTeX error is one not drawn; reported, not part of the pass), and red is their total count. Text leaves out KaTeX's MathML copy and a red formula's source.

| group | docs | pass | renders | text | struct | visual | math | red |
|---|---|---|---|---|---|---|---|---|
| **all** | 108 | 42.6% | 100.0% | 0.91 | 1.00 | 1.00 | 1.00 | 2524 |
| astro-ph | 8 | 12.5% | 100.0% | 0.81 | 1.00 | 1.00 | 1.00 | 100 |
| cond-mat | 8 | 50.0% | 100.0% | 0.84 | 1.00 | 1.00 | 1.00 | 57 |
| cs | 20 | 60.0% | 100.0% | 0.93 | 1.00 | 1.00 | 1.00 | 72 |
| econ | 4 | 50.0% | 100.0% | 0.93 | 1.00 | 0.50 | 1.00 | 106 |
| eess | 6 | 50.0% | 100.0% | 0.92 | 1.00 | 0.95 | 1.00 | 44 |
| hep-th | 8 | 12.5% | 100.0% | 0.90 | 1.00 | 0.23 | 0.98 | 730 |
| math | 24 | 58.3% | 100.0% | 0.90 | 1.00 | 1.00 | 1.00 | 892 |
| q-bio | 6 | 50.0% | 100.0% | 0.92 | 1.00 | 0.97 | 1.00 | 12 |
| quant-ph | 8 | 0.0% | 100.0% | 0.87 | 1.00 | 0.50 | 0.98 | 248 |
| stat | 8 | 62.5% | 100.0% | 0.93 | 1.00 | 1.00 | 1.00 | 262 |
| talks | 8 | 12.5% | 100.0% | 0.87 | 1.00 | 0.25 | 1.00 | 1 |
| tag: beamer | 8 | 12.5% | 100.0% | 0.87 | 1.00 | 0.25 | 1.00 | 1 |
| tag: tikz | 29 | 3.4% | 100.0% | 0.91 | 1.00 | 0.46 | 1.00 | 1145 |
| tag: pgfplots | 7 | 14.3% | 100.0% | 0.91 | 1.00 | 0.00 | 1.00 | 70 |
| tag: xelatex | 6 | 33.3% | 100.0% | 0.90 | 1.00 | 0.89 | 1.00 | 0 |

## Every document

| id | arXiv | field | class | pass | renders | text | struct | visual | math | problems |
|---|---|---|---|---|---|---|---|---|---|---|
| A001 | 2610.07952 | math | article | yes | yes | 0.85 | 1.00 | 1.00 | 1.00 | 195 |
| A002 | 2610.07442 | math | amsart | no | yes | 0.93 | 1.00 | 0.33 | 0.99 | 62 |
| A003 | 2607.23107 | math | amsart | no | yes | 0.94 | 1.00 | 0.50 | 1.00 | 32 |
| A004 | 2407.20215 | math | article | no | yes | 0.87 | 1.00 | 0.00 | 0.99 | 97 |
| A005 | 2605.09952 | math | article | no | yes | 0.91 | 1.00 | 0.50 | 0.97 | 107 |
| A006 | 2610.11596 | math | article | no | yes | 0.96 | 1.00 | 0.00 | 1.00 | 5 |
| A007 | 2610.03272 | math | sn-jnl | no | yes | 0.97 | 1.00 | 0.00 | 1.00 | 21 |
| A008 | 2610.04189 | math | elsarticle | yes | yes | 0.92 | 1.00 | 1.00 | 1.00 | 19 |
| A009 | 2610.11455 | math | article | yes | yes | 0.95 | 1.00 | 1.00 | 0.97 | 33 |
| A010 | 2610.06872 | math | amsart | yes | yes | 0.88 | 1.00 | 1.00 | 1.00 | 0 |
| A011 | 2507.06150 | math | amsart | no | yes | 0.82 | 1.00 | 1.00 | 1.00 | 2 |
| A012 | 2607.11834 | math | article | yes | yes | 0.89 | 0.97 | 1.00 | 1.00 | 0 |
| A013 | 2610.02289 | math | article | yes | yes | 0.93 | 1.00 | 1.00 | 1.00 | 0 |
| A014 | 2608.04162 | math | article | yes | yes | 0.89 | 1.00 | 1.00 | 1.00 | 33 |
| A015 | 2610.06321 | math | article | yes | yes | 0.89 | 1.00 | 1.00 | 1.00 | 42 |
| A016 | 2610.05188 | math | elsarticle | yes | yes | 0.94 | 1.00 | 1.00 | 1.00 | 6 |
| A017 | 2610.03354 | math | amsart | yes | yes | 0.89 | 0.97 | 1.00 | 0.49 | 683 |
| A018 | 2410.04394 | math | amsart | yes | yes | 0.91 | 1.00 | 1.00 | 0.99 | 23 |
| A019 | 2610.02721 | math | elsarticle | no | yes | 0.84 | 1.00 | 1.00 | 1.00 | 14 |
| A020 | 2610.10840 | math | article | no | yes | 0.78 | 1.00 | 1.00 | 1.00 | 135 |
| A021 | 2610.04835 | math | amsart | yes | yes | 0.91 | 1.00 | 1.00 | 1.00 | 2 |
| A022 | 2610.10107 | math | article | yes | yes | 0.90 | 1.00 | 1.00 | 1.00 | 8 |
| A023 | 2609.28677 | math | amsart | no | yes | 0.84 | 1.00 | 1.00 | 0.99 | 6 |
| A024 | 2610.08753 | math | amsart | yes | yes | 0.93 | 1.00 | 1.00 | 1.00 | 2 |
| A025 | 2610.05577 | cs | article | no | yes | 0.95 | 1.00 | 0.00 | 1.00 | 53 |
| A026 | 2610.10795 | cs | article | no | yes | 0.91 | 1.00 | 0.50 | 1.00 | 25 |
| A027 | 2610.02749 | cs | article | no | yes | 0.94 | 0.98 | 0.50 | 1.00 | 24 |
| A028 | 2610.05794 | cs | article | no | yes | 0.77 | 1.00 | 0.26 | 1.00 | 129 |
| A029 | 2610.08929 | cs | revtex4-1 | no | yes | 0.88 | 0.72 | 0.94 | 1.00 | 461 |
| A030 | 2610.09818 | cs | acmart | yes | yes | 0.97 | 1.00 | 1.00 | 1.00 | 22 |
| A031 | 2608.15469 | cs | llncs | yes | yes | 0.95 | 0.93 | 1.00 | 0.92 | 229 |
| A032 | 2610.10544 | cs | IEEEtran | yes | yes | 0.93 | 1.00 | 1.00 | 1.00 | 11 |
| A033 | 2609.01552 | cs | article | yes | yes | 0.90 | 1.00 | 1.00 | 1.00 | 277 |
| A034 | 2606.19894 | cs | article | yes | yes | 0.87 | 1.00 | 1.00 | 1.00 | 2 |
| A035 | 2610.02971 | cs | IEEEtran | yes | yes | 0.97 | 1.00 | 1.00 | 1.00 | 5 |
| A036 | 2603.04359 | cs | article | no | yes | 0.84 | 0.98 | 1.00 | 0.99 | 42 |
| A037 | 2610.08864 | cs | IEEEtran | yes | yes | 0.96 | 1.00 | 1.00 | 1.00 | 15 |
| A038 | 2610.06039 | cs | article | yes | yes | 0.93 | 1.00 | 1.00 | 1.00 | 27 |
| A039 | 2610.07306 | cs | article | yes | yes | 0.97 | 1.00 | 1.00 | 1.00 | 12 |
| A040 | 2610.11444 | cs | article | yes | yes | 0.94 | 1.00 | 1.00 | 1.00 | 28 |
| A041 | 2601.19548 | cs | acmart | yes | yes | 0.92 | 1.00 | 1.00 | - | 34 |
| A042 | 2610.12207 | cs | article | no | yes | 0.79 | 0.69 | 1.00 | 1.00 | 58 |
| A043 | 2610.02468 | cs | acmart | no | yes | 0.93 | 0.92 | 0.78 | 1.00 | 74 |
| A044 | 2412.13074 | cs | sn-jnl | yes | yes | 0.95 | 1.00 | 1.00 | 0.97 | 49 |
| A045 | 2608.29213 | hep-th | article | no | yes | 0.88 | 1.00 | 0.00 | 0.98 | 49 |
| A046 | 2610.07439 | hep-th | article | no | yes | 0.92 | 1.00 | 0.50 | 1.00 | 10 |
| A047 | 2610.07353 | hep-th | revtex4-2 | no | yes | 0.89 | 1.00 | 0.46 | 1.00 | 11 |
| A048 | 2610.10745 | hep-th | article | no | yes | 0.84 | 0.67 | 0.00 | 0.84 | 749 |
| A049 | 2506.12431 | hep-th | article | no | yes | 0.90 | 1.00 | 0.00 | 1.00 | 7 |
| A050 | 2102.03205 | hep-th | article | no | yes | 0.91 | 1.00 | 0.00 | 0.89 | 753 |
| A051 | 2609.26831 | hep-th | revtex4-2 | no | yes | 0.93 | 0.51 | 1.00 | 0.97 | 30 |
| A052 | 2512.20754 | hep-th | revtex4-2 | yes | yes | 0.95 | 1.00 | 1.00 | 0.98 | 30 |
| A053 | 2601.14496 | cond-mat | revtex4-2 | no | yes | 0.80 | 1.00 | 0.50 | 0.99 | 536 |
| A054 | 2602.12141 | cond-mat | revtex4-2 | no | yes | 0.83 | 1.00 | 1.00 | 1.00 | 96 |
| A055 | 2610.06172 | cond-mat | revtex4-2 | yes | yes | 0.91 | 1.00 | 1.00 | 1.00 | 5 |
| A056 | 2602.21455 | cond-mat | revtex4-1 | yes | yes | 0.90 | 1.00 | 1.00 | 1.00 | 26 |
| A057 | 2610.10171 | cond-mat | revtex4-2 | no | yes | 0.79 | 0.83 | 0.50 | 1.00 | 148 |
| A058 | 2603.11539 | cond-mat | revtex4-2 | no | yes | 0.72 | 1.00 | 1.00 | 0.87 | 602 |
| A059 | 2610.05881 | cond-mat | revtex4-2 | yes | yes | 0.85 | 1.00 | 1.00 | 1.00 | 61 |
| A060 | 2610.11903 | cond-mat | elsarticle | yes | yes | 0.93 | 0.99 | 1.00 | 0.96 | 31 |
| A061 | 2610.10779 | astro-ph | aastex701 | no | yes | 0.81 | 0.92 | 1.00 | 0.96 | 124 |
| A062 | 2610.05435 | astro-ph | aastex631 | yes | yes | 0.96 | 0.97 | 1.00 | 0.97 | 168 |
| A063 | 2610.12043 | astro-ph | aastex631 | no | yes | 0.81 | 1.00 | 1.00 | 1.00 | 56 |
| A064 | 2610.03431 | astro-ph | aa | no | yes | 0.84 | 1.00 | 1.00 | 0.92 | 71 |
| A065 | 2610.05226 | astro-ph | aastex7 | no | yes | 0.74 | 1.00 | 1.00 | 1.00 | 91 |
| A066 | 2610.11127 | astro-ph | mnras | no | yes | 0.77 | 1.00 | 1.00 | 1.00 | 109 |
| A067 | 2607.13913 | astro-ph | cas-sc | no | yes | 0.80 | 0.94 | 0.80 | 1.00 | 19 |
| A068 | 2610.08666 | astro-ph | aastex701 | no | yes | 0.81 | 1.00 | 1.00 | 1.00 | 13 |
| A069 | 2610.03161 | quant-ph | article | no | yes | 0.99 | 1.00 | 0.00 | 1.00 | 39 |
| A070 | 2606.19180 | quant-ph | revtex4-2 | no | yes | 0.90 | 1.00 | 0.50 | 0.98 | 16 |
| A071 | 2405.19252 | quant-ph | revtex4-2 | no | yes | 0.86 | 0.98 | 0.00 | 1.00 | 191 |
| A072 | 2610.03279 | quant-ph | stylesheet | no | yes | 0.90 | 1.00 | 0.50 | 0.77 | 358 |
| A073 | 2602.02698 | quant-ph | revtex4-2 | no | yes | 0.84 | 1.00 | 0.50 | 0.97 | 143 |
| A074 | 2610.04648 | quant-ph | revtex4-2 | no | yes | 0.88 | 1.00 | 0.00 | 1.00 | 159 |
| A075 | 2509.03375 | quant-ph | revtex4-2 | no | yes | 0.75 | 1.00 | 1.00 | 0.94 | 132 |
| A076 | 2610.11225 | quant-ph | revtex4-1 | no | yes | 0.83 | 1.00 | 1.00 | 0.96 | 125 |
| A077 | 2209.13918 | stat | article | no | yes | 0.94 | 1.00 | 0.50 | 0.88 | 56 |
| A078 | 2605.23537 | stat | IEEEtran | no | yes | 0.94 | 0.68 | 0.50 | 0.56 | 219 |
| A079 | 2601.04913 | stat | article | yes | yes | 0.92 | 1.00 | 1.00 | 0.96 | 99 |
| A080 | 2610.08317 | stat | elsarticle | yes | yes | 0.94 | 1.00 | 1.00 | 1.00 | 59 |
| A081 | 2510.23500 | stat | article | no | yes | 0.86 | 0.90 | 1.00 | 1.00 | 93 |
| A082 | 2610.12074 | stat | article | yes | yes | 0.97 | 1.00 | 1.00 | 1.00 | 31 |
| A083 | 2610.07268 | stat | article | yes | yes | 0.93 | 1.00 | 1.00 | 1.00 | 0 |
| A084 | 2610.10870 | stat | article | yes | yes | 0.91 | 1.00 | 1.00 | 1.00 | 48 |
| A085 | 2610.04697 | q-bio | article | no | yes | 0.90 | 0.86 | 0.40 | 1.00 | 8 |
| A086 | 2610.02231 | q-bio | sn-jnl | yes | yes | 0.92 | 1.00 | 1.00 | 1.00 | 71 |
| A087 | 2606.14737 | q-bio | article | no | yes | 0.92 | 1.00 | 0.50 | 1.00 | 56 |
| A088 | 2610.02221 | q-bio | nature | no | yes | 0.83 | 1.00 | 1.00 | 1.00 | 25 |
| A089 | 2605.21324 | q-bio | article | yes | yes | 0.92 | 0.98 | 0.95 | 1.00 | 4 |
| A090 | 2610.10825 | q-bio | article | yes | yes | 0.94 | 1.00 | 1.00 | 0.91 | 13 |
| A091 | 2512.08509 | eess | IEEEtran | no | yes | 0.87 | 1.00 | 0.50 | 0.91 | 480 |
| A092 | 2610.08764 | eess | arxiv | no | yes | 0.91 | 1.00 | 0.50 | 1.00 | 46 |
| A093 | 2610.09010 | eess | IEEEtran | yes | yes | 0.93 | 1.00 | 1.00 | 1.00 | 14 |
| A094 | 2610.08730 | eess | article | yes | yes | 0.97 | 1.00 | 1.00 | 1.00 | 3 |
| A095 | 2610.02947 | eess | IEEEtran | yes | yes | 0.92 | 0.98 | 0.90 | 1.00 | 60 |
| A096 | 2403.09067 | eess | ieeeconf | no | yes | 0.85 | 1.00 | 1.00 | 1.00 | 34 |
| A097 | 2609.31752 | econ | article | no | yes | 0.96 | 1.00 | 0.00 | 1.00 | 18 |
| A098 | 2610.11898 | econ | article | no | yes | 0.86 | 0.97 | 0.00 | 0.93 | 705 |
| A099 | 2610.06007 | econ | article | yes | yes | 0.95 | 1.00 | 1.00 | 1.00 | 500 |
| A100 | 2610.03157 | econ | article | yes | yes | 0.91 | 1.00 | 1.00 | 1.00 | 0 |
| B001 | anishathalye/auriga | talks | beamer | no | yes | 0.72 | 1.00 | 0.50 | 1.00 | 1 |
| B002 | pcafrica/focus-beamertheme | talks | beamer | no | yes | 0.87 | 1.00 | 0.50 | 1.00 | 1 |
| B003 | piazzai/arguelles | talks | beamer | no | yes | 0.92 | 1.00 | 0.00 | 0.67 | 18 |
| B004 | pm25/SimplePlus-BeamerTheme | talks | beamer | yes | yes | 0.93 | 1.00 | 1.00 | 1.00 | 2 |
| B005 | hamaluik/Beamer-Theme-Execushares | talks | beamer | no | yes | 0.00 | 1.00 | 1.00 | - | 6 |
| B006 | edasubert/beamerMaterialDesign | talks | beamer | no | yes | 0.96 | 1.00 | 0.00 | 1.00 | 29 |
| B007 | nschloe/ua-beamer | talks | beamer | no | (TeX failed) | - | - | - | - | 4 |
| B008 | kailashbuki/beamerthemesaarland | talks | beamer | no | yes | 0.88 | 1.00 | 0.00 | 1.00 | 0 |
| B009 | malramsay64/usyd-beamer-theme | talks | beamer | no | yes | 0.75 | 1.00 | 0.00 | 1.00 | 0 |
