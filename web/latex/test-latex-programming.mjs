// ci: web-browser/board-unit.2 order=137 runner=bun
// TeX programming in a document (engine/programming.mjs): \newcount, \loop, \uppercase, \MakeUppercase, ifthen's and
// etoolbox's commands. Each expected text is what pdflatex prints.
//   bun web/latex/test-latex-programming.mjs
import katex from "katex";
import { Engine, installProgramming, declaresProgramming, withChunks } from "./engine/pipeline.mjs";
import { setKatex, installTables, installLists } from "./engine/render.mjs";
import * as tablesCode from "./engine/tables.mjs";
import * as listsCode from "./engine/lists.mjs";
import * as programmingCode from "./engine/programming.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree); installTables(tablesCode);
const I = "\\usepackage{ifthen}", O = "\\usepackage{etoolbox}", B = I + O;
export const CASES = [
  ["", "\\newcount\\n \\n=3 \\advance\\n by 4 \\the\\n. \\multiply\\n by 2 \\number\\n", "7. 14"],
  ["\\newcount\\total", "\\total=5\\relax{\\total=9 \\the\\total}\\the\\total", "95"],
  ["", "\\newtoks\\a \\a={x \\textbf{y}}\\the\\a z", "x yz"],
  ["", "\\newcount\\i \\i=1 \\loop \\the\\i, \\advance\\i by 1 \\ifnum\\i<5 \\repeat end", "1, 2, 3, 4, end"],
  ["", "\\newcount\\i \\i=0 \\loop\\ifnum\\i<3 \\advance\\i 1 (\\the\\i)\\repeat", "(1)(2)(3)"],
  ["", "\\newcount\\i\\newcount\\j \\i=1 \\loop{\\j=1 \\loop[\\the\\i\\the\\j]\\advance\\j 1 \\ifnum\\j<3 \\repeat}\\advance\\i 1 \\ifnum\\i<3 \\repeat", "[11][12][21][22]"],
  ["", "\\uppercase{abc d1 \\textit{e}} \\lowercase{ABC \\textbf{E}}", "ABC D1 E abc e"],
  ["", "\\newcommand{\\x}{ab}\\uppercase{\\x c} \\uppercase\\expandafter{\\x c}", "abC ABC"],
  ["", "\\MakeUppercase{hello World, $x+y$ and caf\\'e stra\\ss e}", "HELLO WORLD, x+y AND CAFÉ STRASSE"],
  ["", "\\newcommand{\\x}{Ab}\\MakeUppercase{\\x c} \\MakeLowercase{\\x C \\AE\\O}", "ABC ab c æø"],
  ["", "\\section{One}\\label{s}\\MakeUppercase{see \\ref{s} \\textbf{bold}}", "1 One SEE 1 BOLD"],
  ["", "\\MakeUppercase{\\oe uvre na\\\"ive \\l\\'od\\'z}", "ŒUVRE NAÏVE ŁÓDŹ"],
  [I, "\\ifthenelse{1<2}{A}{B}\\ifthenelse{3 = 4}{A}{B}\\ifthenelse{5>4}{A}{B}", "ABA"],
  [I, "\\newcommand{\\x}{ab}\\ifthenelse{\\equal{\\x}{ab}}{same}{other} \\ifthenelse{\\equal{a}{b}}{same}{other}", "same other"],
  [I, "\\newcounter{c}\\setcounter{c}{7}\\ifthenelse{\\isodd{\\value{c}}}{odd}{even} \\ifthenelse{\\value{c}>9}{big}{small}", "odd small"],
  [I, "\\ifthenelse{\\not 1>2 \\and \\( 3=3 \\or 4=5 \\)}{T}{F}\\ifthenelse{1=1 \\and 1=2}{T}{F}\\ifthenelse{1=2 \\or 1=1}{T}{F}", "TFT"],
  [I + "\\newboolean{long}\\setboolean{long}{true}", "\\ifthenelse{\\boolean{long}}{L}{S}{\\setboolean{long}{false}\\ifthenelse{\\boolean{long}}{L}{S}}\\ifthenelse{\\boolean{long}}{L}{S}\\iflong y\\fi", "LSLy"],
  [I, "\\newcounter{k}\\whiledo{\\value{k}<3}{\\stepcounter{k}\\arabic{k};}", "1;2;3;"],
  [I, "\\ifthenelse{\\isundefined{\\nosuch}}{U}{D}\\ifthenelse{\\isundefined{\\textbf}}{U}{D}", "UD"],
  [I + "\\newcommand{\\pl}[2]{#1 \\ifthenelse{#1=1}{#2}{#2s}}", "\\pl{1}{cat}, \\pl{3}{dog}", "1 cat, 3 dogs"],
  [O + "\\newtoggle{ans}", "\\iftoggle{ans}{Y}{N}\\toggletrue{ans}\\iftoggle{ans}{Y}{N}{\\togglefalse{ans}\\iftoggle{ans}{Y}{N}}\\nottoggle{ans}{Y}{N}\\settoggle{ans}{false}\\iftoggle{ans}{Y}{N}", "NYNNN"],
  [O + "\\newbool{b}", "\\ifbool{b}{Y}{N}\\booltrue{b}\\ifbool{b}{Y}{N}\\setbool{b}{false}\\notbool{b}{Y}{N}\\boolfalse{b}\\ifb y\\else n\\fi", "NYYn"],
  [O, "\\newcommand{\\x}{ab}\\ifstrequal{ab}{ab}{Y}{N}\\ifstrequal{\\x}{ab}{Y}{N}\\ifstrempty{}{Y}{N}\\ifstrempty{ }{Y}{N}\\ifblank{ }{Y}{N}\\notblank{a}{Y}{N}", "YNYNYY"],
  [O + "\\newcommand{\\e}{}\\newcommand{\\f}{ab}", "\\ifdefempty{\\e}{Y}{N}\\ifdefempty{\\f}{Y}{N}\\ifdef{\\f}{Y}{N}\\ifundef{\\nosuch}{Y}{N}\\ifcsdef{f}{Y}{N}\\ifcsundef{nosuch}{Y}{N}\\ifdefvoid{\\e}{Y}{N}\\ifdefstring{\\f}{ab}{Y}{N}\\ifcsstring{f}{x}{Y}{N}", "YNYYYYYYN"],
  [O, "\\ifnumcomp{3}{>}{2}{Y}{N}\\ifnumequal{3}{4}{Y}{N}\\ifnumless{1}{2}{Y}{N}\\ifnumgreater{1}{2}{Y}{N}\\ifnumodd{3}{Y}{N}", "YNYNY"],
  [O + "\\newcommand{\\w}{a}", "\\appto\\w{b}\\preto\\w{c}\\w{\\appto\\w{d}\\w}{\\gappto\\w{e}}\\w", "cabcabdcabe"],
  [O, "\\csdef{x1}{one}\\csuse{x1}\\csuse{nosuch}. \\newrobustcmd{\\y}[1]{<#1>}\\y{z}\\renewrobustcmd{\\y}{w}\\y", "one. <z>w"],
  [O, "\\renewcommand*{\\do}[1]{(#1)}\\docsvlist{a, b,{c,d},,e} \\newcommand{\\h}[1]{[#1]}\\forcsvlist{\\h}{1,2}", "(a)(b)(c,d)(e) [1][2]"],
  [O, "\\ifdef{\\textbf}{Y}{N}\\ifcsdef{section}{Y}{N}\\ifundef{\\emph}{Y}{N}", "YYN"],
  ["", "\\newcount\\i \\i=0 \\loop\\advance\\i 1 \\ifnum\\i=2 two \\else x \\fi\\ifnum\\i<3 \\repeat", "x two x"],
  [I, "\\newcommand{\\gr}[1]{\\ifthenelse{\\equal{#1}{}}{none}{got #1}}\\gr{}, \\gr{a b}", "none, got a b"],
  ["", "\\begin{tabular}{l}\\MakeUppercase{a} \\\\ \\uppercase{b}\\end{tabular}", "A B"],
  // (a review's: names and numbers expanded, tests that expand, whose a name is, a test or a list that ends early)
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newcommand{\\isfoo}{\\equal{a}{a}}\\ifthenelse{\\isfoo}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newcommand{\\isfoo}{\\value{a}=0}\\ifthenelse{\\isfoo}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\ifthenelse{\\not{\\value{a}<0}}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\ifthenelse{\\not\\(\\value{a}<0\\)}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\ifthenelse{\\value{a}=1\\or\\value{a}=0}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\ifthenelse{1=1\\or1=1\\and1=2}{Y}{N}", "N"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "{\\global\\toggletrue{t}}\\iftoggle{t}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "{\\toggletrue{t}}\\iftoggle{t}{Y}{N}", "N"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "{\\setbool{sol}{true}}\\ifbool{sol}{Y}{N}", "N"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newboolean{b}{\\setboolean{b}{true}}\\ifthenelse{\\boolean{b}}{Y}{N}", "N"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\stepcounter{a}\\csdef{ans-1}{42}\\csuse{ans-\\arabic{a}}", "42"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newtoks\\rows\\rows={}\\rows=\\expandafter{\\the\\rows a}\\rows=\\expandafter{\\the\\rows b}\\the\\rows. \\newtoks\\tb\\tb=\\rows\\the\\tb.", "ab. ab."],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\makeatletter\\@tempcnta=0 \\loop\\ifnum\\@tempcnta<3 x\\advance\\@tempcnta by 1 \\repeat After", "xxxAfter"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\makeatletter\\count@=0 \\loop\\ifnum\\count@<3 x\\advance\\count@ by 1 \\repeat After", "xxxAfter"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\ifdef{\\chapter}{Y}{N}\\ifdef{\\href}{Y}{N}\\ifdef{\\textcolor}{Y}{N}\\ifdef{\\text}{Y}{N}\\ifdef{\\mathbb}{Y}{N}\\ifdef{\\R}{Y}{N}\\ifdef{\\section}{Y}{N}\\ifdef{\\parindent}{Y}{N}\\ifdef{\\item}{Y}{N}\\ifdef{\\LaTeX}{Y}{N}\\ifdef{\\alpha}{Y}{N}\\ifcsdef{itemize}{Y}{N}\\ifcsdef{equation}{Y}{N}\\ifcsdef{enditemize}{Y}{N}\\ifcsdef{align}{Y}{N}\\ifcsdef{proof}{Y}{N}", "NNNNNNYYYYYYYYNN"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\setcounter{k}{4}\\ifnumcomp{\\value{k}+1}{=}{5}{Y}{N}\\ifnumequal{2*3}{6}{Y}{N}\\ifnumgreater{10-3}{5}{Y}{N}\\ifnumodd{1+1}{Y}{N}", "YYYN"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\toggletrue{t}\\edef\\x{\\iftoggle{t}{A}{B}}\\togglefalse{t}\\x", "A"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\booltrue{sol}\\MakeUppercase{homework \\ifbool{sol}{solutions}{questions}} \\csdef{x}{zz}\\MakeUppercase{\\csuse{x}}", "HOMEWORK SOLUTIONS ZZ"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\ifthenelse{\\equal{\\iftoggle{t}{x}{y}}{y}}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newcommand{\\h}[1]{(#1)}\\forcsvlist{\\h}{{a,b},c, d ,}", "(a,b)(c)(d )"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\stepcounter{a}\\newtoggle{q1}\\toggletrue{q\\arabic{a}}\\iftoggle{q\\arabic{a}}{Y}{N}", "Y"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\csdef{l1}{x}\\stepcounter{a}\\csappto{l\\arabic{a}}{y}\\csuse{l1}", "xy"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\whiledo{\\value{a}<3}{\\arabic{a}\\stepcounter{a}}.", "012."],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\csuse{LaTeX}|\\csuse{nope}|\\csuse{S}|$\\csuse{alpha}$", "LaTeX||§|α"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newcommand{\\g}[1]{\\ifthenelse{#1=1\\or#1=2}{Y}{N}}\\g{2}\\g{1}\\g{3}", "YYN"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newcommand{\\h}[1]{[#1]}\\newcommand{\\kk}[1]{(\\forcsvlist{\\h}{#1})}\\forcsvlist{\\kk}{{a,b},c}", "([a][b])([c])"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newcommand{\\nm}{out}{\\global\\toggletrue{t}\\renewcommand{\\nm}{in}}\\nm\\iftoggle{t}{Y}{N}", "outY"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\newtoks\\rows\\newcount\\i\\i=1 \\loop\\rows=\\expandafter{\\the\\rows a & b \\\\}\\advance\\i 1 \\ifnum\\i<4 \\repeat\\begin{tabular}{ll}\\the\\rows\\end{tabular}", "a b a b a b"],
  [B + "\\newcounter{a}\\newcounter{k}\\newtoggle{t}\\newbool{sol}", "\\toggletrue{t}\\setcounter{section}{\\iftoggle{t}{4}{5}}\\thesection", "4"],
  ["\\newcounter{pc}\\setcounter{pc}{2}\\makeatletter\\def\\pp{\\count@=\\z@ \\loop x\\the\\count@ \\ifnum\\count@<\\value{pc}\\advance\\count@\\@ne \\repeat}\\makeatother", "\\pp.", "x0x1x2."],
  ["", "\\makeatletter\\newcount\\n \\n=\\tw@ \\advance\\n\\@ne \\multiply\\n\\thr@@ \\advance\\n\\m@ne \\the\\n,\\number\\sixt@@n,\\number\\@cclv,\\number\\@cclvi", "8,16,255,256"],
  ["", "\\newcount\\n\\newcount\\f \\n=0 \\f=0 \\loop\\advance\\n1 \\ifnum\\n=60 \\f=\\n\\fi\\ifnum\\f=0 \\repeat \\the\\f", "60"],
  [I + "\\newcounter{n}\\newboolean{found}", "\\whiledo{\\not\\boolean{found}}{\\stepcounter{n}\\ifthenelse{\\value{n}=40}{\\setboolean{found}{true}}{}}\\arabic{n}", "40"],
  // (a second review: each loop, register and test on its own, whose a name is, what ifthen and etoolbox expand)
  ["", "\\newcount\\n\\def\\run{{\\loop X\\advance\\n1 \\ifnum\\n<2 \\repeat}}\\run\\run\\run", "XXXXXX"],
  ["\\usepackage{ifthen}", "\\newcount\\n\\def\\run{{\\whiledo{\\n<1}{X\\advance\\n1 }}}\\run\\run\\run", "XXX"],
  ["", "\\newcount\\n\\loop X\\advance\\n1 \\ifnum\\n<9 \\repeat Z\\n=0 \\loop Y\\advance\\n1 \\ifnum\\n<9 \\repeat", "XXXXXXXXXZYYYYYYYYY"],
  ["", "\\makeatletter\\@tempcnta=3 \\advance\\@tempcnta\\@ne \\the\\@tempcnta", "4"],
  ["", "\\newcount\\n\\n=3 \\let\\a\\n\\newcount\\n\\the\\a,\\the\\n", "3,0"],
  ["", "\\newtoks\\r\\r={A}\\let\\a\\r\\newtoks\\r\\r={B}\\the\\a\\the\\r", "AB"],
  ["", "\\count255=5 \\newcount\\a\\newcount\\b\\a=1 \\b=2 \\let\\c\\a{\\newcount\\a\\a=7 }\\the\\a\\the\\c\\the\\b", "012"],
  ["\\usepackage{etoolbox}", "\\def\\expr{2+1}\\ifnumodd{\\expr}{Y}{N}\\ifnumequal{\\expr}{3}{Y}{N}", "YY"],
  ["\\usepackage{etoolbox}", "\\def\\rel{>}\\ifnumcomp{3}{\\rel}{2}{Y}{N}", "Y"],
  ["\\usepackage{etoolbox}", "\\ifnumcomp{3}{<}{2}{Y}{N}\\ifnumcomp{1+1}{=}{2}{Y}{N}\\newcount\\n\\n=4 \\ifnumgreater{\\n*2}{7}{Y}{N}\\ifnumless{\\n}{5}{Y}{N}\\ifnumodd{\\n+1}{Y}{N}", "NYYYY"],
  ["\\usepackage{etoolbox}", "\\def\\rel{>}\\def\\a{1}\\edef\\foo{\\ifnumcomp{\\a+2}{\\rel}{2}{Y}{N}}\\foo\\newcounter{k}\\setcounter{k}{4}\\ifnumequal{\\value{k}}{2*2}{Y}{N}\\ifnumodd{-3}{Y}{N}\\ifnumless{ 1 }{ 2 }{Y}{N}", "YYYY"],
  ["\\usepackage{etoolbox}", "\\def\\x{A}\\edef\\foo{\\ifstrequal{\\x}{A}{Y}{N}}\\foo", "Y"],
  ["\\usepackage{etoolbox}", "\\def\\x{A}\\edef\\foo{\\ifdefstring{\\x}{A}{Y}{N}}\\foo", "N"],
  ["\\usepackage{etoolbox}", "\\def\\x{abc}\\MakeUppercase{\\ifstrequal{\\x}{abc}{yes}{no}}", "YES"],
  ["\\usepackage{etoolbox}", "\\def\\x{A}\\def\\y{A}\\edef\\foo{\\ifdefempty{\\x}{Y}{N}\\ifblank{\\x}{Y}{N}\\ifstrempty{\\x}{Y}{N}\\ifdefstring{\\x}{\\y}{Y}{N}\\ifcsstring{x}{A}{Y}{N}\\ifdef{\\x}{Y}{N}\\ifundef{\\qqq}{Y}{N}\\notblank{ }{Y}{N}}\\foo", "NNNNYYYN"],
  ["\\usepackage{etoolbox}", "\\newrobustcmd{\\foo}{old}\\edef\\bar{\\foo}\\renewrobustcmd{\\foo}{new}\\bar", "new"],
  ["\\usepackage{etoolbox}", "\\newrobustcmd\\foo[2][z]{(#1#2)}\\edef\\b{\\foo{a}\\foo[q]{b}}\\b\\providerobustcmd\\foo{no}\\foo{c}\\providerobustcmd\\goo{go}\\goo\\newrobustcmd*{\\hoo}{ho}\\hoo", "(za)(qb)(zc)goho"],
  ["\\usepackage{etoolbox}", "\\def\\foo{ }\\ifdefvoid{\\foo}{Y}{N}\\ifcsvoid{foo}{Y}{N}", "NN"],
  ["\\usepackage{etoolbox}", "\\def\\foo#1{a}\\ifdefstring{\\foo}{a}{Y}{N}\\ifcsstring{foo}{a}{Y}{N}", "YY"],
  ["\\usepackage{etoolbox}", "\\def\\foo{}\\ifdefvoid{\\foo}{Y}{N}\\ifdefempty{\\foo}{Y}{N}\\def\\foo{ }\\ifdefempty{\\foo}{Y}{N}\\def\\foo#1{}\\ifdefvoid{\\foo}{Y}{N}\\ifdefempty{\\foo}{Y}{N}\\let\\foo\\relax\\ifdefvoid{\\foo}{Y}{N}\\ifdefempty{\\foo}{Y}{N}\\ifdefvoid{\\qqq}{Y}{N}\\ifdefempty{\\qqq}{Y}{N}", "YYNNNYNYN"],
  ["\\usepackage{etoolbox}", "\\newcommand\\foo[1]{a#1}\\ifdefstring{\\foo}{a}{Y}{N}\\ifdefstring{\\qqq}{}{Y}{N}\\def\\foo{a b}\\ifdefstring{\\foo}{a b}{Y}{N}\\newcommand\\fob[1]{a}\\ifdefstring{\\fob}{a}{Y}{N}", "NNYY"],
  ["\\usepackage{etoolbox}", "\\def\\a{q}\\def\\b{q}\\def\\s{q}\\ifdefstring{\\a}{\\s}{Y}{N}\\ifdefstring{\\a}{q }{Y}{N}\\ifcsstring{nope}{}{Y}{N}\\def\\c{\\s}\\ifdefstring{\\c}{\\s}{Y}{N}", "NNNY"],
  ["\\usepackage{etoolbox}", "\\ifdef{\\empty}{Y}{N}\\ifdef{\\substack}{Y}{N}\\ifdef{\\matrix}{Y}{N}\\ifdef{\\cases}{Y}{N}", "YNYY"],
  ["\\usepackage{etoolbox}", "\\ifdef{\\bmatrix}{Y}{N}\\ifdef{\\pmatrix}{Y}{N}\\ifdef{\\text}{Y}{N}\\ifdef{\\dfrac}{Y}{N}\\ifdef{\\mathbb}{Y}{N}\\ifdef{\\mathcal}{Y}{N}\\ifdef{\\bigl}{Y}{N}\\ifdef{\\phantom}{Y}{N}\\ifdef{\\overset}{Y}{N}\\ifdef{\\underset}{Y}{N}\\ifdef{\\boxed}{Y}{N}\\ifdef{\\sqrt}{Y}{N}\\ifdef{\\frac}{Y}{N}\\ifdef{\\choose}{Y}{N}\\ifdef{\\over}{Y}{N}\\ifdef{\\atop}{Y}{N}\\ifdef{\\binom}{Y}{N}\\ifdef{\\space}{Y}{N}\\ifdef{\\quad}{Y}{N}\\ifdef{\\qquad}{Y}{N}\\ifdef{\\thinspace}{Y}{N}\\ifdef{\\negthinspace}{Y}{N}\\ifdef{\\hfill}{Y}{N}\\ifdef{\\hfil}{Y}{N}\\ifdef{\\null}{Y}{N}\\ifdef{\\strut}{Y}{N}\\ifdef{\\smash}{Y}{N}\\ifdef{\\displaylines}{Y}{N}\\ifdef{\\eqalign}{Y}{N}\\ifdef{\\sp}{Y}{N}\\ifdef{\\sb}{Y}{N}\\ifdef{\\lq}{Y}{N}\\ifdef{\\rq}{Y}{N}\\ifdef{\\bgroup}{Y}{N}\\ifdef{\\empty}{Y}{N}\\ifdef{\\iff}{Y}{N}\\ifdef{\\implies}{Y}{N}\\ifdef{\\impliedby}{Y}{N}\\ifdef{\\lVert}{Y}{N}\\ifdef{\\dots}{Y}{N}\\ifdef{\\ldots}{Y}{N}\\ifdef{\\cdots}{Y}{N}\\ifdef{\\dotsc}{Y}{N}\\ifdef{\\varGamma}{Y}{N}\\ifdef{\\mathsf}{Y}{N}\\ifdef{\\operatorname}{Y}{N}\\ifdef{\\emptyset}{Y}{N}", "NYNNNYYYNNNYYYYYNYYYYYYYYYYYNYYYYYYYNNNYYYNNYNY"],
  ["\\usepackage{etoolbox}\\usepackage{amsmath}", "\\ifdef{\\bmatrix}{Y}{N}\\ifdef{\\pmatrix}{Y}{N}\\ifdef{\\text}{Y}{N}\\ifdef{\\dfrac}{Y}{N}\\ifdef{\\mathbb}{Y}{N}\\ifdef{\\substack}{Y}{N}\\ifdef{\\overset}{Y}{N}\\ifdef{\\underset}{Y}{N}\\ifdef{\\boxed}{Y}{N}\\ifdef{\\binom}{Y}{N}\\ifdef{\\iff}{Y}{N}\\ifdef{\\implies}{Y}{N}\\ifdef{\\impliedby}{Y}{N}\\ifdef{\\lVert}{Y}{N}\\ifdef{\\dotsc}{Y}{N}\\ifdef{\\varGamma}{Y}{N}\\ifdef{\\operatorname}{Y}{N}\\ifdef{\\middle}{Y}{N}\\ifdef{\\tfrac}{Y}{N}\\ifdef{\\genfrac}{Y}{N}\\ifdef{\\xrightarrow}{Y}{N}\\ifdef{\\underleftarrow}{Y}{N}\\ifdef{\\sideset}{Y}{N}\\ifdef{\\smash}{Y}{N}\\ifdef{\\Hat}{Y}{N}\\ifdef{\\hdotsfor}{Y}{N}", "YYYYNYYYYYYYYYYYYYYYYYYYYY"],
  ["\\usepackage{etoolbox}\\usepackage{amssymb}", "\\ifdef{\\mathbb}{Y}{N}\\ifdef{\\mathfrak}{Y}{N}\\ifdef{\\mathscr}{Y}{N}\\ifdef{\\Bbb}{Y}{N}\\ifdef{\\frak}{Y}{N}\\ifdef{\\bold}{Y}{N}\\ifdef{\\lesssim}{Y}{N}\\ifdef{\\gtrsim}{Y}{N}\\ifdef{\\twoheadrightarrow}{Y}{N}\\ifdef{\\square}{Y}{N}\\ifdef{\\Box}{Y}{N}\\ifdef{\\Diamond}{Y}{N}\\ifdef{\\leadsto}{Y}{N}\\ifdef{\\complement}{Y}{N}\\ifdef{\\therefore}{Y}{N}\\ifdef{\\because}{Y}{N}\\ifdef{\\checkmark}{Y}{N}\\ifdef{\\circledR}{Y}{N}\\ifdef{\\ulcorner}{Y}{N}", "YYNYYYYYYYYYYYYYYYY"],
  ["\\usepackage{etoolbox}\\usepackage{mathtools}", "\\ifdef{\\text}{Y}{N}\\ifdef{\\substack}{Y}{N}\\ifdef{\\coloneqq}{Y}{N}\\ifdef{\\lesssim}{Y}{N}\\ifdef{\\bmatrix}{Y}{N}", "YYYNY"],
  ["\\usepackage{etoolbox}\\usepackage{xcolor}", "\\ifdef{\\red}{Y}{N}\\ifdef{\\blue}{Y}{N}\\ifdef{\\gray}{Y}{N}\\ifdef{\\textcolor}{Y}{N}", "NNNY"],
  ["\\usepackage{ifthen}", "\\ifthenelse{\\isundefined{\\empty}}{Y}{N}\\ifthenelse{\\equal{\\empty}{}}{Y}{N}", "NY"],
  ["\\usepackage{ifthen}", "\\def\\e{}\\ifthenelse{\\equal{\\e}{}}{Y}{N}\\ifthenelse{\\isundefined{\\e}}{Y}{N}\\ifthenelse{\\isundefined{\\relax}}{Y}{N}\\ifthenelse{\\isundefined{\\qqq}}{Y}{N}", "YNNY"],
  ["\\usepackage{ifthen}\\newcommand\\e{}\\newcommand\\h{a}\\def\\ha#1{a}", "\\ifthenelse{\\equal{\\empty a}{a}}{Y}{N}", "Y"],
  ["\\usepackage{ifthen}\\newcommand\\e{}\\newcommand\\h{a}\\def\\ha#1{a}", "\\ifthenelse{\\isundefined{\\equal}}{Y}{N}", "N"],
  ["\\usepackage{ifthen}\\newcommand\\e{}\\newcommand\\h{a}\\def\\ha#1{a}", "\\ifthenelse{\\isundefined{\\substack}}{Y}{N}", "Y"],
  ["\\usepackage{ifthen}", "\\ifthenelse{\\isodd{+3}}{Y}{N}\\newcount\\n\\n=3 \\ifthenelse{\\isodd{\\n}}{Y}{N}", "NN"],
  ["\\usepackage{ifthen}", "\\def\\z{5}\\ifthenelse{\\isodd{\\z}}{Y}{N}\\setcounter{section}{3}\\ifthenelse{\\isodd{\\value{section}}}{Y}{N}\\ifthenelse{\\isodd{\\arabic{section}}}{Y}{N}\\ifthenelse{\\isodd{\\thesection}}{Y}{N}", "YYYY"],
  ["\\usepackage{ifthen}\\newtheorem{thm}{Theorem}", "\\begin{thm}a\\end{thm}\\ifthenelse{\\value{thm}=1}{Y}{N}", "Theorem 1 a Y"],
  ["\\usepackage{ifthen}\\newtheorem{thm}{Theorem}", "\\begin{thm}a\\end{thm}\\ifthenelse{\\equal{\\arabic{thm}}{1}}{Y}{N}\\ifthenelse{\\isodd{\\thethm}}{Y}{N}", "Theorem 1 a YY"],
  ["\\usepackage{ifthen}\\newtheorem{thm}{Theorem}", "\\begin{thm}a\\end{thm}\\ifthenelse{\\isodd{\\value{thm}}}{Y}{N}\\ifthenelse{\\equal{\\value{thm}}{1}}{Y}{N}\\begin{equation}x\\end{equation}\\ifthenelse{\\isodd{\\value{equation}}}{Y}{N}", "Theorem 1 a YY x (1) Y"],
  ["\\usepackage{ifthen}\\newtheorem{thm}{Theorem}\\newtheorem{lem}{Lemma}[section]", "\\section{A}\\begin{lem}q\\end{lem}\\ifthenelse{\\equal{\\thelem}{1.1}}{Y}{N}", "1 A Lemma 1.1 q Y"],
  ["\\usepackage{ifthen}\\newtheorem{thm}{Theorem}\\newtheorem{lem}{Lemma}[section]", "\\newcounter{k}\\setcounter{k}{2}\\ifthenelse{\\equal{\\roman{k}}{ii}}{Y}{N}\\ifthenelse{\\equal{\\thek}{2}}{Y}{N}", "NY"],
  ["\\usepackage{ifthen}\\newtheorem{thm}{Theorem}\\newtheorem{lem}{Lemma}[section]", "\\section{A}\\section{B}\\ifthenelse{\\equal{\\thesection}{2}}{Y}{N}\\ifthenelse{\\isodd{\\value{section}}}{Y}{N}", "1 A 2 B YN"],
  ["", "\\MakeUppercase[lang=en]{hello}", "HELLO"],
  ["", "\\MakeLowercase{STRA\\SS E}", "straße"],
  ["", "\\MakeUppercase{\\[x\\]}", "X"],
  ["", "\\MakeUppercase{a $x$ \\(y\\) b\\begin{equation}z\\end{equation}c}\\MakeLowercase{A \\AE\\ \\O}\\MakeUppercase{\\ss\\ae}", "AxyB Z (1) Ca æ øSSÆ"],
  ["", "\\MakeUppercase{\\begin{center}q\\end{center}}\\MakeLowercase[locale=en]{ABC}", "Q abc"],
  ["", "\\MakeUppercase{x \\[a\\] y $b$}\\MakeLowercase{\\[XY\\] $Q$}", "X A Y b xy Q"],
  ["\\usepackage{amsmath}", "\\MakeUppercase{a \\begin{align*}x&=y\\end{align*} b \\begin{equation*}z\\end{equation*}}", "A X=Y B Z"],
  ["\\usepackage{etoolbox}", "\\def\\do#1{[#1]\\listbreak}\\docsvlist{a,b,c}Z", "[a]Z"],
  ["\\usepackage{etoolbox}", "\\def\\do#1{[#1]\\ifstrequal{#1}{b}{\\listbreak}{}}\\docsvlist{a,b,c}Z\\def\\h#1{(#1)}\\forcsvlist{\\h}{a,b}W", "[a][b]Z(a)(b)W"],
  ["\\usepackage{ifthen}\\newcount\\n\\chardef\\ch=3 \\mathchardef\\mc=3 \\def\\z{3}\\def\\zz{\\n}\\newcounter{k}\\makeatletter\\def\\ck{\\c@k}\\makeatother", "\\n=3 \\setcounter{k}{3}\\count3=3 \\ifthenelse{\\isodd{\\n}}{Y}{N}\\ifthenelse{\\isodd{\\value{k}}}{Y}{N}\\ifthenelse{\\isodd{\\ck}}{Y}{N}\\ifthenelse{\\isodd{\\count3}}{Y}{N}\\ifthenelse{\\isodd{\\ch}}{Y}{N}\\ifthenelse{\\isodd{\\mc}}{Y}{N}\\ifthenelse{\\isodd{\\zz}}{Y}{N}\\ifthenelse{\\isodd{\\number\\n}}{Y}{N}\\ifthenelse{\\isodd{\\the\\n}}{Y}{N}\\ifthenelse{\\isodd{'3}}{Y}{N}\\ifthenelse{\\isodd{\"3}}{Y}{N}\\ifthenelse{\\isodd{`c}}{Y}{N}\\ifthenelse{\\isodd{+3}}{Y}{N}\\ifthenelse{\\isodd{-3}}{Y}{N}\\ifthenelse{\\isodd{ 3}}{Y}{N}\\ifthenelse{\\isodd{3 }}{Y}{N}\\ifthenelse{\\isodd{13}}{Y}{N}\\ifthenelse{\\isodd{4}}{Y}{N}\\ifthenelse{\\isodd{12}}{Y}{N}\\ifthenelse{\\isodd{03}}{Y}{N}\\ifthenelse{\\isodd{{3}}}{Y}{N}\\ifthenelse{\\isodd{3x}}{Y}{N}\\ifthenelse{\\isodd{x}}{Y}{N}\\ifthenelse{\\isodd{3 x}}{Y}{N}\\ifthenelse{\\isodd{34x}}{Y}{N}\\ifthenelse{\\isodd{\\arabic{k}}}{Y}{N}\\ifthenelse{\\isodd{\\z}}{Y}{N}\\ifthenelse{\\isodd{\\z\\z}}{Y}{N}\\ifthenelse{\\isodd{1\\z}}{Y}{N}\\ifthenelse{\\isodd{\\relax}}{Y}{N}\\ifthenelse{\\isodd{\\numexpr3\\relax}}{Y}{N}", "NYNNNNNYYNNNNYYYYNNYYYNYNYYYYNN"],
  // (a third review: counters the renderer writes, in every style; names of a package)
  ["\\usepackage{ifthen}", "\\begin{enumerate}\\item \\ifthenelse{\\isodd{\\arabic{enumi}}}{Odd}{Even}\\item \\ifthenelse{\\isodd{\\arabic{enumi}}}{Odd}{Even}\\end{enumerate}", "1. Odd 2. Even"],
  ["\\usepackage{ifthen}", "\\begin{enumerate}\\item \\ifthenelse{\\equal{\\theenumi}{1}}{First}{Other}\\item \\ifthenelse{\\equal{\\theenumi}{1}}{First}{Other}\\end{enumerate}", "1. First 2. Other"],
  ["\\usepackage{ifthen}", "\\begin{equation}x\\end{equation}\\ifthenelse{\\equal{\\arabic{equation}}{1}}{Y}{N}\\ifthenelse{\\equal{\\theequation}{1}}{Y}{N}\\ifthenelse{\\isodd{\\theequation}}{Y}{N}\\ifthenelse{\\equal{\\roman{equation}}{i}}{Y}{N}", "x (1) YYYN"],
  ["\\usepackage{ifthen}", "\\begin{enumerate}\\item a\\begin{enumerate}\\item \\ifthenelse{\\equal{\\theenumii}{a}}{Y}{N}\\ifthenelse{\\equal{\\alph{enumii}}{a}}{Y}{N}\\ifthenelse{\\equal{\\Alph{enumii}}{A}}{Y}{N}\\end{enumerate}\\end{enumerate}", "1. a (a) YYY"],
  ["\\usepackage{etoolbox}", "\\begin{enumerate}\\item \\ifnumodd{\\arabic{enumi}}{Y}{N}\\ifnumcomp{\\theenumi}{=}{1}{Y}{N}\\end{enumerate}\\ifdefstring{\\thesection}{0}{Y}{N}", "1. YY N"],
  ["\\usepackage{ifthen}\\newtheorem{thm}{T}[section]", "\\section{A}\\begin{thm}q\\end{thm}\\ifthenelse{\\equal{\\thethm}{1.1}}{Y}{N}\\ifthenelse{\\equal{\\arabic{thm}}{1}}{Y}{N}\\begin{figure}[h]\\caption{c}\\end{figure}\\ifthenelse{\\isodd{\\thefigure}}{Y}{N}", "1 A T 1.1 q YY Figure 1: c Y"],
  ["\\usepackage{ifthen}", "\\begin{enumerate}\\item \\whiledo{\\arabic{enumi}<4}{\\stepcounter{enumi}+}\\end{enumerate}", "1. +++"],
  ["\\usepackage{ifthen}\\newcounter{k}[enumi]", "\\begin{enumerate}\\item \\ifthenelse{\\arabic{enumi}=1}{Y}{N}\\ifthenelse{\\theenumi>0}{Y}{N}\\end{enumerate}", "1. YY"],
  ["\\usepackage{etoolbox,amsmath}", "\\ifdef{\\tag}{Y}{N}\\ifdef{\\notag}{Y}{N}\\ifdef{\\eqref}{Y}{N}\\ifdef{\\intertext}{Y}{N}\\ifdef{\\numberwithin}{Y}{N}\\ifdef{\\allowdisplaybreaks}{Y}{N}\\ifdef{\\displaybreak}{Y}{N}\\ifdef{\\DeclareMathOperator}{Y}{N}\\ifdef{\\mathtoolsset}{Y}{N}\\ifcsdef{align}{Y}{N}\\ifcsdef{alignedat}{Y}{N}\\ifcsdef{gathered}{Y}{N}\\ifcsdef{Vmatrix}{Y}{N}\\ifdef{\\raisetag}{Y}{N}\\ifdef{\\leftroot}{Y}{N}", "YYYYYYYYNYYYYYY"],
  ["\\usepackage{etoolbox}", "\\ifdef{\\tag}{Y}{N}\\ifdef{\\notag}{Y}{N}\\ifdef{\\nonumber}{Y}{N}\\ifdef{\\eqref}{Y}{N}", "NNYN"],
  ["\\usepackage{etoolbox,ifthen}", "\\ifdef{\\equal}{Y}{N}\\ifdef{\\isodd}{Y}{N}\\ifdef{\\endmatrix}{Y}{N}\\ifdef{\\endcases}{Y}{N}\\newcommand{\\foo}[1][d]{abc}\\ifdefstring{\\foo}{abc}{Y}{N}\\ifcsstring{foo}{abc}{Y}{N}\\ifthenelse{\\isodd{\\empty3}}{Y}{N}\\ifthenelse{\\isundefined{\\equal}}{Y}{N}", "NNNNNNYN"],
  ["\\usepackage{ifthen}", "\\setcounter{equation}{14}\\ifthenelse{\\equal{\\roman{equation}}{xiv}}{Y}{N}\\ifthenelse{\\equal{\\Roman{equation}}{XIV}}{Y}{N}\\ifthenelse{\\equal{\\Alph{equation}}{N}}{Y}{N}\\ifthenelse{\\equal{\\alph{equation}}{n}}{Y}{N}\\newcounter{k}\\setcounter{k}{14}\\ifthenelse{\\equal{\\roman{k}}{\\roman{equation}}}{Y}{N}\\ifthenelse{\\equal{\\alph{k}}{n}}{Y}{N}", "NYYYYY"],
  ["\\usepackage{ifthen}", "\\renewcommand\\theequation{\\thesection.\\Alph{equation}}\\section{Q}\\begin{equation}x\\end{equation}\\ifthenelse{\\equal{\\theequation}{1.A}}{Y}{N}", "1 Q x (1.A) Y"],
  ["\\usepackage{ifthen}", "\\ifthenelse{\\not 1=1 \\and 1=2}{Y}{N}\\ifthenelse{1=2 \\and 1=1}{Y}{N}\\ifthenelse{\\not 1=1 \\or 1=1}{Y}{N}", "NNY"],
  ["\\usepackage{ifthen}\\newcommand\\tst{1=2}", "\\ifthenelse{\\tst \\or 1=1}{Y}{N}\\ifthenelse{\\tst}{Y}{N}\\ifthenelse{\\not\\tst}{Y}{N}", "YNY"],
  ["\\usepackage{etoolbox}", "\\ifnumcomp{2}{<}{2}{Y}{N}\\ifnumcomp{2}{>}{2}{Y}{N}\\ifnumcomp{1}{<}{2}{Y}{N}", "NNY"],
  ["", "\\MakeUppercase{a\\i b\\j c}", "AIBJC"],
  ["\\usepackage{etoolbox}", "\\renewcommand*\\do[1]{[#1]}\\docsvlist{ a , {b,c}}", "[a ][b,c]"],
  ["\\usepackage{ifthen}", "\\begin{figure}[h]\\caption{c}\\end{figure}\\edef\\q{\\arabic{figure}}\\ifthenelse{\\equal{\\q}{1}}{Y}{N}\\edef\\q{\\Roman{figure}}\\ifthenelse{\\equal{\\q}{I}}{Y}{N}\\edef\\q{\\thefigure}\\ifthenelse{\\equal{\\q}{1}}{Y}{N}\\ifthenelse{\\isodd{\\q}}{Y}{N}\\stepcounter{figure}\\ifthenelse{\\equal{\\q}{\\thefigure}}{Y}{N}\\ifthenelse{\\equal{\\q}{\\alph{figure}}}{Y}{N}", "Figure 1: c YYYYNN"],
  ["\\usepackage{ifthen,etoolbox}", "\\setcounter{equation}{4}\\edef\\q{\\alph{equation}}\\ifthenelse{\\equal{\\q}{d}}{Y}{N}\\edef\\q{\\roman{equation}x}\\ifthenelse{\\equal{\\q}{ivx}}{Y}{N}\\edef\\q{\\arabic{equation}}\\ifnumcomp{\\q}{=}{4}{Y}{N}\\ifthenelse{\\q>3}{Y}{N}", "YNYY"],
  ["\\usepackage{ifthen}", "\\ifthenelse{\\equal{\\alph{enumii}}{}}{Y}{N}", "Y"],
  ["\\usepackage{etoolbox,ifthen}\\newcounter{k}", "\\setcounter{k}{26}\\ifthenelse{\\equal{\\alph{k}}{z}}{Y}{N}\\ifthenelse{\\equal{\\Alph{k}}{Z}}{Y}{N}", "YY"],
  ["\\usepackage{etoolbox,ifthen}\\newcounter{k}", "\\ifthenelse{\\equal{\\arabic{section}}{0}}{Y}{N}\\section{S}\\edef\\x{\\arabic{section}}\\section{T}\\x, \\arabic{section}, \\ifthenelse{\\equal{\\x}{1}}{Y}{N}", "Y 1 S 2 T 1, 2, Y"],
  ["\\usepackage{ifthen}", "\\ifthenelse{1=1}{}{}\\ifthenelse{\\equal{a}{a}}{}{}\\newcounter{k}\\setcounter{k}{28}a\\ifcase\\value{k}\\or\\else b\\fi \\roman{k}", "abxxviii"],
  // (the class's own flags, from its options, and the names it has: pdflatex's answers)
  [I, "\\ifthenelse{\\boolean{@twocolumn}}{Y}{N}\\ifthenelse{\\boolean{@twoside}}{Y}{N}\\ifthenelse{\\boolean{@titlepage}}{Y}{N}", "NNN"],
  [O, "\\ifcsdef{thechapter}{Y}{N}\\ifcsdef{c@chapter}{Y}{N}\\ifcsdef{thesection}{Y}{N}\\ifdef{\\thechapter}{Y}{N}", "NNYN"],
  [O, "\\let\\x\\empty\\ifdefempty{\\x}{Y}{N}\\ifcsempty{x}{Y}{N}\\ifdefvoid{\\x}{Y}{N}\\ifdef{\\x}{Y}{N}\\let\\x\\alpha\\ifdefempty{\\x}{Y}{N}", "YYYYN"],
  // (the document's own names stay its own; without the package they are unknown, as in LaTeX)
  ["\\newcommand{\\iftoggle}[1]{mine #1}", "\\iftoggle{x}", "mine x"],
];
const doc = (pre, body) => "\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}\n";
const text = (r) => r.chunks.join(" ").replace(/<annotation[^]*?<\/annotation>/g, "").replace(/<math[^]*?<\/math>/g, "").replace(/&lt;/g, "‹").replace(/&gt;/g, "›").replace(/<[^>]+>/g, "").replace(/‹/g, "<").replace(/›/g, ">").trim();
const bare = (s) => s.normalize("NFC").replace(/[\s\u200b]+/g, "");
const fails = [], LATER = []; let checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails.push(name + ": " + JSON.stringify(got)); };
// (before the chunk: asked for by a document that needs it, whatever it is called; not by another)
const need = (pre, body) => !!new Engine({}).update(doc(pre, body), {}).needProgramming;
check("asked for", need("", "\\uppercase{a}") && need("\\newcount\\n", "x") && need(I, "x") && need("\\def\\u{\\usepackage}\\u{etoolbox}", "x") && need("\\newcommand{\\m}{\\ifmmode a\\else b\\fi}", "\\m") && need("\\newcommand{\\m}{\\ensuremath{x}}", "\\m") && need("", "\\makeatletter\\@tempcnta=3 x") && need("", "\\makeatletter\\ifnum\\count@>2 a\\else b\\fi"), null);
check("not asked for", !need("\\usepackage{amsmath}\\newcounter{n}\\newif\\ifx\\newcommand{\\loop}{a}", "\\loop \\verb|\\newcount|"), null);
check("preloaded", declaresProgramming(doc(I, "")) && declaresProgramming("\\newcount\\n") && declaresProgramming("\\ifmmode a") && declaresProgramming("\\ensuremath{x}") && declaresProgramming("\\ifdefined\\newtoks") && declaresProgramming("\\advance\\@tempcnta\\@ne") && !declaresProgramming("\\newcounter{n}\\looping"), null);
// (read in a test only, in a file the document reads: asked for too)
const inputs = { files: new Map([["o.tex", "\\ifdefined\\newtoks Y\\else N\\fi"]]), version: 1, resolve: () => ({ key: "o.tex" }), jobname: "main" };
check("asked for by an \\input file", !!new Engine({}).update(doc("", "\\input{o}"), { inputs }).needProgramming, null);
const e = new Engine({}), D = doc("", "\\MakeUppercase{a}"), failed = await withChunks(e.update(D, {}), { programming: () => Promise.reject(new Error("offline")) }, () => e.update(D, {}));
check("a failed fetch is said", /TeX programming .* could not be loaded \(offline\)/.test(failed.chunks.join("")), failed.chunks);
const again = await withChunks(new Engine({}).update(D, {}), { programming: async () => installProgramming(programmingCode) }, () => e.update(D, {}));
check("then the same text with it", text(again) === "A" && !again.needProgramming, again.chunks);
for (const [cls, body, want] of [
  ["[twocolumn,twoside]{article}", "@twocolumn @twoside @titlepage", "110"], ["{book}", "@twocolumn @twoside @titlepage @openright", "0111"], ["[oneside,openany]{book}", "@twoside @openright", "00"],
  ["{report}", "@twoside @titlepage @openright", "010"], ["{amsart}", "@twocolumn @twoside", "01"], ["{IEEEtran}", "@twocolumn", "1"], ["[onecolumn]{IEEEtran}", "@twocolumn", "0"],
  ["[twocolumn,onecolumn]{article}", "@twocolumn", "1"], ["[twocolumn,onecolumn]{scrartcl}", "@twocolumn", "0"],
  // (LaTeX's classes run their options in the class's order, KOMA's and memoir in the document's, KOMA's with values)
  ["[titlepage,notitlepage]{article}", "@titlepage", "0"], ["[notitlepage,titlepage]{report}", "@titlepage", "0"], ["[openany,openright]{book}", "@openright", "0"], ["[oneside,twoside]{letter}", "@twoside", "0"],
  ["[notitlepage,titlepage]{scrartcl}", "@titlepage", "1"], ["[openany,openright]{memoir}", "@openright", "1"], ["[twoside=false,titlepage=false,open=any]{scrbook}", "@twoside @titlepage @openright", "000"],
  ["[twoside=semi,titlepage=firstiscover,open=left,twocolumn=on]{scrreprt}", "@twocolumn @twoside @titlepage @openright", "1111"], ["[twoside,twoside=no]{scrartcl}", "@twoside", "0"],
]) { const got = bare(text(new Engine({}).update(doc(O, body.split(" ").map((f) => "\\ifbool{" + f + "}{1}{0}").join("")).replace("{article}", cls), {}))); check("flags of " + cls, got === want, got); }
for (const [opt, body, want] of [
  ["twocolumn", "\\onecolumn\\ifbool{@twocolumn}{Y}{N}", "N"], ["", "\\twocolumn\\ifbool{@twocolumn}{Y}{N}", "Y"], ["twocolumn", "\\providebool{@twocolumn}\\ifbool{@twocolumn}{Y}{N}", "Y"],
  ["", "\\providebool{@twoside}\\ifbool{@twoside}{Y}{N}", "N"], ["", "\\newcounter{chapter}\\ifcsdef{thechapter}{Y}{N}\\ifcsdef{c@chapter}{Y}{N}", "YY"], ["", "\\let\\thechapter\\relax\\ifcsdef{thechapter}{Y}{N}\\ifdef{\\thechapter}{Y}{N}", "YY"],
]) { const got = bare(text(new Engine({}).update(doc(O, body).replace("{article}", "[" + opt + "]{article}"), {}))); check("[" + opt + "] " + body, got === want, got); }
{ const r = new Engine({}).update(doc(O, "\\ifbool{nosuch}{1}{0}"), {}); check("an unknown flag is said", r.problems.some((p) => p.name === "ifnosuch"), r.problems); }
// (a fresh worker has this chunk before the lists', which knows what the renderer counts: asked for, then the text is right)
for (const [pre, body, want] of [[I, "\\begin{enumerate}\\item \\ifthenelse{\\isodd{\\arabic{enumi}}}{Odd}{Even}\\end{enumerate}", "1. Odd"], [I, "\\setcounter{page}{3}\\ifthenelse{\\isodd{\\value{page}}}{Odd}{Even}", "Odd"], [I, "\\begin{figure}[h]\\caption{c}\\end{figure}\\ifthenelse{\\equal{\\thefigure}{1}}{Y}{N}", "Figure 1: c Y"], [O, "\\begin{equation}x\\end{equation}\\ifnumodd{\\value{equation}}{Y}{N}", "x (1) Y"]]) {
  const f = new Engine({}), D = doc(pre, body), first = f.update(D, {});
  check("the lists' code is asked for: " + body, first.needLists === true, first.needLists);
  LATER.push(() => { const r = f.update(D, {}), got = text(r); check("then the text with it: " + body, bare(got) === bare(want) && !r.needLists, got); });
}
{ const r = new Engine({}).update(doc(I, "\\ifthenelse{\\equal{a}{a}}{Y}{N}"), {}); check("a test without a counter doesn't ask for the lists' code", !r.needLists, r.needLists); }
installLists(listsCode); for (const f of LATER) f();
for (const [pre, body, want] of CASES) {
  const r = new Engine({}).update(doc(pre, body), {}), got = text(r);
  check(pre + " | " + body, bare(got) === bare(want) && !r.problems.some((p) => p.kind !== "quietpackage"), [want, got, r.problems.map((p) => p.name ?? p.kind)]);
}
check("an \\input file's test", text(new Engine({}).update(doc("", "\\input{o}"), { inputs })) === "Y", null);
// (whose a name is, where packages share some)
for (const [pkg, there, not] of [["hyperref", "phantomsection", "bibname"], ["natbib", "bibname", "phantomsection"], ["todonotes", "phantomsection", "autoref"], ["siunitx", "text square ul cancel", "bcancel xcancel so"], ["physics", "real lparen rparen bra ket", "Bra Ket Braket Set"], ["braket", "Bra Ket Braket Set", "real"]]) {
  const got = text(new Engine({}).update(doc(O + "\\usepackage{" + pkg + "}", (there + " " + not).split(" ").map((n) => "\\ifcsdef{" + n + "}{Y}{N}").join("")), {}));
  check("shared names of " + pkg, bare(got) === "Y".repeat(there.split(" ").length) + "N".repeat(not.split(" ").length), got);
}
// (a name a package has only from \begin{document} on, and a class's own)
for (const [cls, pkg, late, now] of [["article", "siunitx", "square ul cancel color", "num SI text"], ["article", "todonotes", "phantomsection", "todo"], ["article", "biblatex", "bibname nolinkurl", "refname textcite"], ["article", "mathtools", "coloneqq dblcolon", "tag dcases"], ["article", "caption", "captionof", "captionsetup"], ["article", "minted", "textcolor", "mint"], ["report", "biblatex", "refname", "bibname"], ["report", "natbib", "", "bibname refname"]]) {
  const t = (l) => l.split(" ").filter(Boolean).map((n) => "\\ifcsdef{" + n + "}{\\appto\\ans{Y}}{\\appto\\ans{N}}").join(""), all = t(late) + t(now), n = late.split(" ").filter(Boolean).length, m = now.split(" ").length;
  const got = bare(text(new Engine({}).update("\\documentclass{" + cls + "}" + O + "\\usepackage{" + pkg + "}\\def\\ans{}" + all + "\\begin{document}" + all + "\\ans\\end{document}", {})));
  check("when " + pkg + " has its names in " + cls, got === "N".repeat(n) + "Y".repeat(m + n + m), got);
}
// (whose name it is: there with its package, or with one that loads that, and not without)
for (const [pkg, names] of Object.entries({"amsmath": "tag eqref intertext allowdisplaybreaks theparentequation alignedat iint", "mathtools": "tag coloneqq drcases", "amssymb": "mathbb varnothing", "amsthm": "theoremstyle proofname qed", "hyperref": "autoref pdfbookmark sectionautorefname", "tikz": "includegraphics textcolor foreach tikzset", "todonotes": "todo textcolor", "siunitx": "num color percent", "algorithm": "floatname thealgorithm ifthenelse", "subcaption": "captionof captionsetup subcaption", "enumitem": "setlist setitemize", "booktabs": "toprule cmidrule", "listings": "lstset lstdefinestyle", "natbib": "citep citeauthor", "biblatex": "textcite printbibliography", "csquotes": "blockquote", "fancyhdr": "fancyhead headwidth", "titlesec": "titleformat", "rotating": "rotate", "minted": "mint Verbatim", "setspace": "spacing", "calc": "maxof real", "physics": "qty tr tag", "units": "unit nicefrac"})) {
  const body = names.split(" ").map((n) => "\\ifcsdef{" + n + "}{Y}{N}").join(""), on = (pre) => bare(text(new Engine({}).update(doc(O + pre, body), {})));
  check("names of " + pkg, /^Y+$/.test(on("\\usepackage{" + pkg + "}")) && /^N+$/.test(on("")), [names, on("\\usepackage{" + pkg + "}"), on("")]);
}
// (half typed, or a test this machine can't decide: what follows stays)
for (const body of ["\\ifthenelse{\\equal{a}}{yes}{no}", "\\whiledo{1=1", "\\whiledo{1=1}{X", "\\newcount\\n\\loop\\ifnum\\n>2 X", "\\ifstrequal{a", "\\ifnumcomp{1}{<", "\\newcount", "\\newrobustcmd", "\\newrobustcmd{\\a", "\\docsvlist{a,b", "\\listbreak", "\\MakeUppercase[lang", "\\ifthenelse{\\isodd}{yes}{no}", "\\ifthenelse{\\boolean}{yes}{no}", "\\ifthenelse{\\value{section}}{yes}{no}", "\\ifthenelse{1=2}{abc", "\\ifthenelse{1=1", "\\iftoggle{x}{a", "\\newcount\\n \\loop a \\advance\\n1 \\ifnum\\n<3", "\\loop\\ifnum\\nosuch<3 x\\repeat", "\\newlength{\\dd}\\loop\\ifdim\\dd<3pt x\\repeat", "\\whiledo{1=1}{a", "\\whiledo{\\lengthtest{1pt<2pt}}{a}"]) {
  const h = text(new Engine({}).update(doc(B, "First " + body + "\n\nLater text."), {}));
  check("what follows stays: " + body, h.includes("First") && h.includes("Later text.") && !h.includes("Expansion stopped"), h.slice(0, 300));
}
for (const [body, name] of [["Text\\label{a}. \\ifthenelse{\\pageref{a}>5}{far}{near}", "pageref"], ["\\ifthenelse{\\lengthtest{1pt<2pt}}{a}{b}", "lengthtest"], ["\\label{s}\\def\\p{\\pageref{s}}\\ifthenelse{\\equal{\\p}{1}}{Y}{N}", "pageref"], ["\\label{s}\\def\\p{\\pageref{s}}\\ifthenelse{\\isodd{\\p}}{Y}{N}", "pageref"], ["\\ifthenelse{\\isodd{\\value{page}}}{Y}{N}", "value"], ["\\ifthenelse{\\equal{\\value{page}}{1}}{Y}{N}", "value"], ["\\ifthenelse{\\isodd{\\thepage}}{Y}{N}", "arabic"], ["\\newcount\\n\\loop\\ifnum\\nosuch<3 x\\repeat", "loop"], ["\\newcount\\n\\loop x\\n=0 \\ifnum\\n<3 \\repeat", "loop"], ["\\newcounter{n}\\whiledo{\\value{n}<3}{x}", "whiledo"]]) { const r = new Engine({}).update(doc(B, body), {}); check("said: " + name, r.problems.some((p) => p.name === name), r.problems); }
{
  const r = new Engine({}).update(doc(I, "\\edef\\q{\\arabic{page}}\\ifthenelse{\\equal{\\q}{1}}{Y}{N}"), {});
  check("a page's number kept by \\edef is said in a test", r.problems.some((p) => p.name === "value"), r.problems);
}
{
  const r = new Engine({}).update(doc(I, "\\setcounter{page}{3}\\ifthenelse{\\isodd{\\value{page}}}{odd}{even} \\ifthenelse{\\value{page}>2}{y}{n}"), {}), t = text(r);
  check("the page the document has set decides a test, and is said (#19690)", t === "odd y" && r.problems.some((p) => p.name === "value"), [t, r.problems]);
}
// (a command without its argument inside a test: the test's own branches stay its own, and nothing after them is lost)
for (const b of ["\\ifnumodd{\\ifstrempty}", "\\ifnumodd{\\csuse}", "\\ifnumodd{\\ifthenelse{1=1}}", "\\ifnumcomp{\\ifstrequal{a}}{=}{1}"]) {
  const t = text(new Engine({}).update(doc(B, "F " + b + "{Y}{N} L"), {})); check("a branch and what follows: " + b, /^F [YN] L$/.test(t), t);
}
{
  const r = new Engine({}).update(doc("", "\\newcount\\i \\loop a\\ifnum\\i<5 \\repeat\n\nLater text."), {}), t = text(r);
  check("a loop that never ends is stopped, and the rest is there", t.includes("Later text.") && !t.includes("Expansion stopped") && r.problems.some((p) => p.name === "loop"), t.slice(0, 200));
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ").slice(0, 6000)}` : `ok: TeX programming in a document, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
