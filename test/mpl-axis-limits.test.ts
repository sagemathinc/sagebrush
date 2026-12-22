import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes.axis and pyplot.axis (test/mpl_axis_limits_cases.py), against what Matplotlib 3.11.1 printed for the same
// program (CPython 3.14.10, NumPy 2.5.1): the limits (xmin, xmax, ymin, ymax) returned with no argument, a list of
// four, the keyword form, a bool, 'on'/'off' and the string options ('tight' keeping the margins, each option
// autoscaling again first), the limits after, and the errors for a list of another length, an unknown string or keyword, or more than one positional argument (Python's own arity
// error, with emit= and self= too) and arg= as a keyword (unexpected, as matplotlib's positional-only arg), the unbound method
// pickled; shared x limits left autoscaling by a query, 'on' after a pie or after 'off'; the lazy shared view after 'tight', 'image' or
// 'scaled' on one Axes (the values Matplotlib 3.11.1 printed in #4198 and its review), and the other Axes tightened
// after inverting, or tightened and autoscaling again; limits set on one Axes, then the other autoscaling again; one
// bound set, unshared and shared; ticks set on a pie drawn (#4176): major and
// minor, not after an 'off' before the pie, kept by pie(frame=True), cleared on a shared sibling by cla, one outside the
// view leaving the pie as it was, and the minor labels tight_layout counts; pies on shared subplots (sharex,
// sharey, both; 1x2 and 2x2; centered off the origin; one pie beside a plot; frame=True) keeping their limits,
// a pie's autoscale flags off, and frame=True leaving the axes on (its tick labels drawn).
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "no argument (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nlist (0.0, 1.0, 0.0, 1.0) (0.0, 1.0, 0.0, 1.0)\ntuple (-1.0, 3.0, 0.5, 2.5) (-1.0, 3.0, 0.5, 2.5)\nkeywords (-1.0, 2.1, -0.2, 10.0) (-1.0, 2.1, -0.2, 10.0)\nkeyword xmax only (-0.1, 5.0, -0.2, 4.2) (-0.1, 5.0, -0.2, 4.2)\noff (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\non (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nFalse (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nTrue (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nOFF uppercase (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\ntight (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nauto (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nauto after set_xlim (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\ntight after set_xlim (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nequal (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nscaled (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nsquare (-0.1, 4.3, -0.2, 4.2) (-0.1, 4.3, -0.2, 4.2)\nimage (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nlist of three 'TypeError: The first argument to axis() must be an iterable of the form [xmin, xmax, ymin, ymax]' (-0.1, 2.1, -0.2, 4.2)\nunknown string \"ValueError: Unrecognized string 'middle' to axis; try 'on' or 'off'\" (-0.1, 2.1, -0.2, 4.2)\nunknown keyword \"TypeError: axis() got an unexpected keyword argument 'zmin'\" (-0.1, 2.1, -0.2, 4.2)\nlist and keyword \"TypeError: axis() got an unexpected keyword argument 'xmin'\" (0.0, 1.0, 0.0, 1.0)\narg= a list \"TypeError: axis() got an unexpected keyword argument 'arg'\" (-0.1, 2.1, -0.2, 4.2)\narg= off \"TypeError: axis() got an unexpected keyword argument 'arg'\" (-0.1, 2.1, -0.2, 4.2)\ntwo positional 'TypeError: _AxesBase.axis() takes from 1 to 2 positional arguments but 3 were given' (-0.1, 2.1, -0.2, 4.2)\ntwo positional and emit 'TypeError: _AxesBase.axis() takes from 1 to 2 positional arguments but 3 positional arguments (and 1 keyword-only argument) were given' (-0.1, 2.1, -0.2, 4.2)\nthree positional 'TypeError: _AxesBase.axis() takes from 1 to 2 positional arguments but 4 were given' (-0.1, 2.1, -0.2, 4.2)\ntwo positional, emit and xmin 'TypeError: _AxesBase.axis() takes from 1 to 2 positional arguments but 3 positional arguments (and 1 keyword-only argument) were given' (-0.1, 2.1, -0.2, 4.2)\ntwo positional and self 'TypeError: _AxesBase.axis() takes from 1 to 2 positional arguments but 3 were given' (-0.1, 2.1, -0.2, 4.2)\narg keyword \"TypeError: axis() got an unexpected keyword argument 'arg'\" (-0.1, 2.1, -0.2, 4.2)\nlist and arg keyword \"TypeError: axis() got an unexpected keyword argument 'arg'\" (0.0, 1.0, 0.0, 1.0)\nsignature bind two 'TypeError: too many positional arguments' (-0.1, 2.1, -0.2, 4.2)\npickle unbound True (-0.1, 2.1, -0.2, 4.2)\ntight then more data (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nlist then more data (0.0, 1.0, 0.0, 1.0) (0.0, 1.0, 0.0, 1.0)\ntypes ('float64', 'float64', 'float64', 'float64') ('float64', 'float64', 'float64', 'float64')\noverridden getters (3.0, 4.0, 15.0, 18.0)\npyplot (0.9, 3.1, 1.8, 6.2) (0.0, 4.0, 0.0, 8.0) (0.9, 3.1, 1.8, 6.2)\nshared query after autoscale off ((-0.5, 10.5), (-0.5, 10.5))\nshared ymin after autoscale off ((-0.5, 10.5), (-0.5, 10.5))\nshared all None after autoscale off ((-0.5, 10.5), (-0.5, 10.5))\npie then on 0\npie then True 0\noff then on True 0\nshared scaled read first ((-0.25, 5.25), (-0.25, 5.25))\nshared scaled emit False read first ((-0.25, 5.25), (-0.25, 5.25))\nshared scaled drawn ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25)) ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25))\nshared tight drawn ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25)) ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25))\nshared image drawn ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25)) ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25))\nshared tight read first ((-0.25, 5.25), (-0.25, 5.25))\nshared image read first ((-0.25, 5.25), (-0.25, 5.25))\nshared tight other read first ((-0.5, 10.5), (-0.5, 10.5))\nshared image other read first ((-0.5, 10.5), (-0.5, 10.5))\nshared scaled other read first ((-0.5, 10.5), (-0.5, 10.5))\nlazy scalex False other read first ((-0.25, 5.25), (-0.25, 5.25))\nlazy scalex False read first ((-0.25, 5.25), (-0.25, 5.25))\nlazy both off ((-0.25, 5.25), (-0.25, 5.25), 'False False')\nlazy reader's margins ((0.0, 10.0), (0.0, 10.0))\nlazy reader's sticky edges ((0.0, 10.5), (0.0, 10.5))\nlazy other inverted read first ((5.2, 0.8), (5.2, 0.8))\nlazy other inverted other read first ((10.45, 0.55), (10.45, 0.55))\nlazy joining other ((0.8, 5.2), (0.8, 5.2), (0.8, 5.2))\nlazy inverted ((10.45, 0.55), (10.45, 0.55))\nlazy log ((0.891251, 11.220185), (0.891251, 11.220185))\nlazy joining ((0.55, 10.45), (0.55, 10.45), (0.55, 10.45))\nlazy other log ((0.922681, 5.418992), (0.922681, 5.418992))\nlazy both off inverted ((5.2, 0.8), (5.2, 0.8))\nlazy both off ticks ((0.8, 8.0), (0.8, 8.0))\nlazy both off log ((0.8, 5.2), (0.8, 5.2))\nlazy both off joining ((0.8, 5.2), (0.8, 5.2), (0.8, 5.2))\nlazy same scale ((0.8, 5.2), (0.8, 5.2))\nlazy joined with data ((-0.2, 26.2), (-0.2, 26.2), (-0.2, 26.2))\nlazy joined with data off ((-0.2, 26.2), (-0.2, 26.2), (-0.2, 26.2))\nlazy set_xlim auto ((0.05, 20.95), (0.05, 20.95))\nlazy other cleared ((0.8, 5.2), (0.8, 5.2))\nlazy tight other inverted drawn ((10.45, 0.55), (10.45, 0.55))\nlazy tight other inverted drawn y ((10.45, 0.55), (10.45, 0.55))\nlazy off other inverted drawn ((10.45, 0.55), (10.45, 0.55))\ntight after inverted - sharex ((10.45, 0.55), (10.45, 0.55))\ntight after inverted - sharey ((10.45, 0.55), (10.45, 0.55))\ntight after autoscaled - sharex ((0.05, 20.95), (0.05, 20.95))\ntight after autoscaled - sharey ((0.05, 20.95), (0.05, 20.95))\ntight after autoscaled sibling sharex ((0.05, 20.95), (0.05, 20.95))\ntight after autoscaled sibling sharey ((0.05, 20.95), (0.05, 20.95))\ntight after autoscaled ticks sharex ((0.05, 20.95), (0.05, 20.95))\ntight after autoscaled ticks sharey ((0.05, 20.95), (0.05, 20.95))\ntight after autoscaled log sharex ((0.860892, 23.231727), (0.860892, 23.231727))\ntight after autoscaled log sharey ((0.860892, 23.231727), (0.860892, 23.231727))\nautoscale after set drawn sharex ((0.0, 12.0), (0.0, 12.0)) (False, True)\nautoscale after set drawn sharey ((0.0, 12.0), (0.0, 12.0)) (False, True)\nautoscale after set a first sharex ((0.0, 12.0), (0.0, 12.0)) (False, True)\nautoscale after set a first sharey ((0.0, 12.0), (0.0, 12.0)) (False, True)\nautoscale after set b first sharex ((0.05, 20.95), (0.05, 20.95)) (False, True)\nautoscale after set b first sharey ((0.05, 20.95), (0.05, 20.95)) (False, True)\nautoscale after square drawn sharex ((0.8, 5.2), (0.8, 5.2)) (False, True)\nautoscale after square drawn sharey ((0.8, 5.2), (0.8, 5.2)) (False, True)\nautoscale after square a first sharex ((0.8, 5.2), (0.8, 5.2)) (False, True)\nautoscale after square a first sharey ((0.8, 5.2), (0.8, 5.2)) (False, True)\nautoscale after square b first sharex ((0.05, 20.95), (0.05, 20.95)) (False, True)\nautoscale after square b first sharey ((0.05, 20.95), (0.05, 20.95)) (False, True)\nautoscale after set emit False drawn ((0.0, 12.0), (0.8, 5.2)) (False, True)\nautoscale after set emit False a first ((0.0, 12.0), (0.8, 5.2)) (False, True)\nautoscale after set emit False b first ((0.05, 20.95), (0.05, 20.95)) (False, True)\none bound low unshared x (0.0, 10.45)\none bound low tight drawn sharex ((0.0, 20.95), (0.0, 20.95))\none bound low tight a first sharex ((0.0, 20.95), (0.0, 20.95))\none bound low tight b first sharex ((0.0, 20.95), (0.0, 20.95))\none bound low tight plot after sharex ((0.0, 5.2), (0.0, 5.2))\none bound low image drawn sharex ((0.0, 20.95), (0.0, 20.95))\none bound low image a first sharex ((0.0, 20.95), (0.0, 20.95))\none bound low image b first sharex ((0.0, 20.95), (0.0, 20.95))\none bound low image plot after sharex ((0.0, 5.2), (0.0, 5.2))\none bound low scaled drawn sharex ((0.0, 20.95), (0.0, 20.95))\none bound low scaled a first sharex ((0.0, 20.95), (0.0, 20.95))\none bound low scaled b first sharex ((0.0, 20.95), (0.0, 20.95))\none bound low scaled plot after sharex ((0.0, 5.2), (0.0, 5.2))\none bound low set drawn sharex ((0.0, 12.0), (0.0, 12.0))\none bound low set a first sharex ((0.0, 12.0), (0.0, 12.0))\none bound low set b first sharex ((0.0, 12.0), (0.0, 12.0))\none bound low set plot after sharex ((0.0, 12.0), (0.0, 12.0))\none bound high unshared x (0.55, 25.0)\none bound high tight drawn sharex ((0.05, 25.0), (0.05, 25.0))\none bound high tight a first sharex ((0.05, 25.0), (0.05, 25.0))\none bound high tight b first sharex ((0.05, 25.0), (0.05, 25.0))\none bound high tight plot after sharex ((0.8, 25.0), (0.8, 25.0))\none bound high image drawn sharex ((0.05, 25.0), (0.05, 25.0))\none bound high image a first sharex ((0.05, 25.0), (0.05, 25.0))\none bound high image b first sharex ((0.05, 25.0), (0.05, 25.0))\none bound high image plot after sharex ((0.8, 25.0), (0.8, 25.0))\none bound high scaled drawn sharex ((0.05, 25.0), (0.05, 25.0))\none bound high scaled a first sharex ((0.05, 25.0), (0.05, 25.0))\none bound high scaled b first sharex ((0.05, 25.0), (0.05, 25.0))\none bound high scaled plot after sharex ((0.8, 25.0), (0.8, 25.0))\none bound high set drawn sharex ((0.0, 25.0), (0.0, 25.0))\none bound high set a first sharex ((0.0, 25.0), (0.0, 25.0))\none bound high set b first sharex ((0.0, 25.0), (0.0, 25.0))\none bound high set plot after sharex ((0.0, 25.0), (0.0, 25.0))\none bound auto True tight sharex ((-0.45, 31.45), (-0.45, 31.45))\none bound auto None tight sharex ((0.0, 20.95), (0.0, 20.95))\none bound auto True set sharex ((-0.45, 31.45), (-0.45, 31.45))\none bound auto None set sharex ((0.0, 12.0), (0.0, 12.0))\none bound low unshared y (0.0, 10.45)\none bound low tight drawn sharey ((0.0, 20.95), (0.0, 20.95))\none bound low tight a first sharey ((0.0, 20.95), (0.0, 20.95))\none bound low tight b first sharey ((0.0, 20.95), (0.0, 20.95))\none bound low tight plot after sharey ((0.0, 5.2), (0.0, 5.2))\none bound low image drawn sharey ((0.0, 20.95), (0.0, 20.95))\none bound low image a first sharey ((0.0, 20.95), (0.0, 20.95))\none bound low image b first sharey ((0.0, 20.95), (0.0, 20.95))\none bound low image plot after sharey ((0.0, 5.2), (0.0, 5.2))\none bound low scaled drawn sharey ((0.0, 20.95), (0.0, 20.95))\none bound low scaled a first sharey ((0.0, 20.95), (0.0, 20.95))\none bound low scaled b first sharey ((0.0, 20.95), (0.0, 20.95))\none bound low scaled plot after sharey ((0.0, 5.2), (0.0, 5.2))\none bound low set drawn sharey ((0.0, 12.0), (0.0, 12.0))\none bound low set a first sharey ((0.0, 12.0), (0.0, 12.0))\none bound low set b first sharey ((0.0, 12.0), (0.0, 12.0))\none bound low set plot after sharey ((0.0, 12.0), (0.0, 12.0))\none bound high unshared y (0.55, 25.0)\none bound high tight drawn sharey ((0.05, 25.0), (0.05, 25.0))\none bound high tight a first sharey ((0.05, 25.0), (0.05, 25.0))\none bound high tight b first sharey ((0.05, 25.0), (0.05, 25.0))\none bound high tight plot after sharey ((0.8, 25.0), (0.8, 25.0))\none bound high image drawn sharey ((0.05, 25.0), (0.05, 25.0))\none bound high image a first sharey ((0.05, 25.0), (0.05, 25.0))\none bound high image b first sharey ((0.05, 25.0), (0.05, 25.0))\none bound high image plot after sharey ((0.8, 25.0), (0.8, 25.0))\none bound high scaled drawn sharey ((0.05, 25.0), (0.05, 25.0))\none bound high scaled a first sharey ((0.05, 25.0), (0.05, 25.0))\none bound high scaled b first sharey ((0.05, 25.0), (0.05, 25.0))\none bound high scaled plot after sharey ((0.8, 25.0), (0.8, 25.0))\none bound high set drawn sharey ((0.0, 25.0), (0.0, 25.0))\none bound high set a first sharey ((0.0, 25.0), (0.0, 25.0))\none bound high set b first sharey ((0.0, 25.0), (0.0, 25.0))\none bound high set plot after sharey ((0.0, 25.0), (0.0, 25.0))\none bound auto True tight sharey ((-0.45, 31.45), (-0.45, 31.45))\none bound auto None tight sharey ((0.0, 20.95), (0.0, 20.95))\none bound auto True set sharey ((-0.45, 31.45), (-0.45, 31.45))\none bound auto None set sharey ((0.0, 12.0), (0.0, 12.0))\npie set_xticks 1\npie off set_xticks on 1\npie set_xticks off on 1\noff pie set_xticks 0\noff pie set_xticks on 1\npie frame=True [0.0] [0.5] (-1.1, 1.1, -1.1, 1.1)\nshared pie cla lead [-1.0, -0.5, 0.0, 0.5, 1.0]\nshared pie cla follower [-1.0, -0.5, 0.0, 0.5, 1.0]\npie minor labels 2\npie tick outside the view True\ntight_layout minor pie 0.4742\ntight_layout minor plot 0.605\nshared pies sharex 1x2 (0, 0) (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-1.25, 1.25)\nshared pies sharex 1x2 (2, -1) (0.75, 3.25)(-2.25, 0.25) (0.75, 3.25)(-2.25, 0.25)\nshared pies sharex 1x2 (3, 0) (1.75, 4.25)(-1.25, 1.25) (1.75, 4.25)(-1.25, 1.25)\nshared pies sharex 2x2 (0, 0) (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-1.25, 1.25)\nshared pies sharex 2x2 (2, -1) (0.75, 3.25)(-2.25, 0.25) (0.75, 3.25)(-2.25, 0.25) (0.75, 3.25)(-2.25, 0.25) (0.75, 3.25)(-2.25, 0.25)\nshared pies sharex 2x2 (3, 0) (1.75, 4.25)(-1.25, 1.25) (1.75, 4.25)(-1.25, 1.25) (1.75, 4.25)(-1.25, 1.25) (1.75, 4.25)(-1.25, 1.25)\nshared pies sharey 1x2 (0, 0) (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-1.25, 1.25)\nshared pies sharey 1x2 (2, -1) (0.75, 3.25)(-2.25, 0.25) (0.75, 3.25)(-2.25, 0.25)\nshared pies sharey 1x2 (3, 0) (1.75, 4.25)(-1.25, 1.25) (1.75, 4.25)(-1.25, 1.25)\nshared pies sharey 2x2 (0, 0) (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-1.25, 1.25)\nshared pies sharey 2x2 (2, -1) (0.75, 3.25)(-2.25, 0.25) (0.75, 3.25)(-2.25, 0.25) (0.75, 3.25)(-2.25, 0.25) (0.75, 3.25)(-2.25, 0.25)\nshared pies sharey 2x2 (3, 0) (1.75, 4.25)(-1.25, 1.25) (1.75, 4.25)(-1.25, 1.25) (1.75, 4.25)(-1.25, 1.25) (1.75, 4.25)(-1.25, 1.25)\nshared pies sharex,sharey 1x2 (0, 0) (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-1.25, 1.25)\nshared pies sharex,sharey 1x2 (2, -1) (0.75, 3.25)(-2.25, 0.25) (0.75, 3.25)(-2.25, 0.25)\nshared pies sharex,sharey 1x2 (3, 0) (1.75, 4.25)(-1.25, 1.25) (1.75, 4.25)(-1.25, 1.25)\nshared pies sharex,sharey 2x2 (0, 0) (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-1.25, 1.25)\nshared pies sharex,sharey 2x2 (2, -1) (0.75, 3.25)(-2.25, 0.25) (0.75, 3.25)(-2.25, 0.25) (0.75, 3.25)(-2.25, 0.25) (0.75, 3.25)(-2.25, 0.25)\nshared pies sharex,sharey 2x2 (3, 0) (1.75, 4.25)(-1.25, 1.25) (1.75, 4.25)(-1.25, 1.25) (1.75, 4.25)(-1.25, 1.25) (1.75, 4.25)(-1.25, 1.25)\nshared one pie sharex pie first (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-0.15, 3.15)\nshared one pie sharex plot first (-1.25, 1.25)(-1.25, 1.25) (-1.25, 1.25)(-0.15, 3.15)\nshared pies frame=True sharex (-1.2, 3.2)(-1.1, 1.1) (-1.2, 3.2)(0.9, 3.1)\nshared one pie sharey pie first (-1.25, 1.25)(-1.25, 1.25) (-0.15, 3.15)(-1.25, 1.25)\nshared one pie sharey plot first (-1.25, 1.25)(-1.25, 1.25) (-0.15, 3.15)(-1.25, 1.25)\nshared pies frame=True sharey (-1.1, 1.1)(-1.2, 3.2) (0.9, 3.1)(-1.2, 3.2)\npie autoscale on frame=False False False\npie autoscale on frame=True True True\npie frame=True axes on True 1 0\n";

test("Axes.axis returns the limits as Matplotlib's: no argument, a list, keywords, the string options, errors", () => {
  assert.equal(run([TEST + "mpl_axis_limits_cases.py"]), expected);
});

test("tick_params(bottom=False, left=False) draws no tick marks, on a pie's frameless Axes or a plot's", () => {
  // (Matplotlib 3.11.1 draws no x tick mark after bottom=False, nor a y one after left=False, and both again after
  // reset=True; a pie with a tick drawn as nothing is the same pie, tight_layout's y0 with a minor tick turned off is
  // 0.05, and a pie's minor y label is drawn whole: black-box runs)
  const out = run([TEST + "mpl_tick_marks_cases.py"]);
  assert.equal(out, "pie x 0\npie x shown 1\nplot x 0\nplot y 0\nplot y minor 0\nplot x reset 1\nplot x minor reset 1\n" +
    "pie hidden tick True\ntight_layout minor off 0.05\npie minor y label on the canvas True\n");
});


// A string limit: Matplotlib converts it through the axis's units (a category's position: set_xlim("1", "10") gives
// (0.0, 1.0)), never parsing it as a number. Sagebrush has no category units on an axis, so it refuses the limit
// rather than read "10" as 10.0, and leaves the limits as they were (#4137).
test("a string limit to set_xlim, set_ylim or axis is refused, not parsed as a number", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
for label, f in [("axis", lambda ax: ax.axis(["1", "10", "2", "20"])),
                 ("set_xlim", lambda ax: ax.set_xlim("1", "10")),
                 ("set_xlim pair", lambda ax: ax.set_xlim(("1", 10))),
                 ("set_ylim top", lambda ax: ax.set_ylim(top="20")),
                 ("set_ylim bytes", lambda ax: ax.set_ylim(0, b"20")),
                 ("set_xlim numpy str", lambda ax: ax.set_xlim(0, np.str_("10"))),
                 ("pyplot xlim", lambda ax: plt.xlim(xmax="10"))]:
    fig, ax = plt.subplots()
    ax.plot([0, 2], [0, 4])
    try:
        out = f(ax)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out, tuple(round(float(v), 6) for v in ax.get_xlim() + ax.get_ylim()))
    plt.close(fig)
`], { encoding: "utf8" });
  const lims = "(-0.1, 2.1, -0.2, 4.2)";
  const refused = (a: string, t: string) =>
    `NotImplementedError: set_${a}lim: a limit of ${t} (matplotlib's unit conversion: categories) is not supported by Sagebrush's matplotlib ${lims}`;
  assert.equal(out, [
    "axis " + refused("x", "str"),
    "set_xlim " + refused("x", "str"),
    "set_xlim pair " + refused("x", "str"),
    "set_ylim top " + refused("y", "str"),
    "set_ylim bytes " + refused("y", "bytes"),
    "set_xlim numpy str " + refused("x", "str_"),
    "pyplot xlim " + refused("x", "str"),
    "",
  ].join("\n"));
});

// Numeric x limits with text y limits given to axis(): refused before either axis changes, so the x limits, both
// autoscale flags and an Axes sharing x stay as they were (review of #7077: x had been set before y was refused).
test("axis() with numeric x and text y limits changes neither axis", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
for label, f in [("list", lambda ax: ax.axis([1, 10, "2", "20"])),
                 ("keywords", lambda ax: ax.axis(xmin=1, xmax=10, ymax="20")),
                 ("pyplot", lambda ax: plt.axis([1, 10, 2, b"20"]))]:
    fig, (ax, other) = plt.subplots(2, sharex=True)
    ax.plot([0, 2], [0, 4])
    other.plot([0, 2], [0, 4])
    plt.sca(ax)
    try:
        out = f(ax)
    except Exception as e:
        out = type(e).__name__
    print(label, out, tuple(round(float(v), 6) for v in ax.get_xlim() + ax.get_ylim()),
          ax.get_autoscalex_on(), ax.get_autoscaley_on(), tuple(round(float(v), 6) for v in other.get_xlim()),
          other.get_autoscalex_on())
    plt.close(fig)
`], { encoding: "utf8" });
  const kept = "NotImplementedError (-0.1, 2.1, -0.2, 4.2) True True (-0.1, 2.1) True";
  assert.equal(out, ["list " + kept, "keywords " + kept, "pyplot " + kept, ""].join("\n"));
});

// axis() calls set_xlim and set_ylim themselves, so a subclass's own may convert text limits; a refusal after x was
// set (a text pair given as ymin, alone in a list or from a generator) puts both axes and an Axes sharing x back as
// they were (review round 2 of #7077).
test("axis() keeps a subclass's set_ylim and puts the limits back when set_ylim refuses", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
r = lambda v: tuple(round(float(x), 6) for x in v)


class Named(plt.Axes):
    def set_ylim(self, bottom=None, top=None, **kw):
        names = {"low": 2, "high": 20}
        return super().set_ylim(names.get(bottom, bottom), names.get(top, top), **kw)


fig, ax = plt.subplots()
ax.__class__ = Named
ax.plot([0, 2], [0, 4])
print("subclass", r(ax.axis([1, 10, "low", "high"])))
for label, f in [("ymin pair", lambda ax: ax.axis(xmin=1, xmax=10, ymin=("2", "20"))),
                 ("ymin generator", lambda ax: ax.axis(xmin=1, xmax=10, ymin=(v for v in ("2", "20")))),
                 ("nan x, text y", lambda ax: ax.axis([float("nan"), 10, "2", "20"]))]:
    fig, (ax, other) = plt.subplots(2, sharex=True)
    ax.plot([0, 2], [0, 4])
    other.plot([0, 2], [0, 4])
    try:
        out = f(ax)
    except Exception as e:
        out = type(e).__name__
    print(label, out, r(ax.get_xlim() + ax.get_ylim()), ax.get_autoscalex_on(), ax.get_autoscaley_on(),
          r(other.get_xlim()), other.get_autoscalex_on())
    plt.close(fig)
`], { encoding: "utf8" });
  const kept = "(-0.1, 2.1, -0.2, 4.2) True True (-0.1, 2.1) True";
  assert.equal(out, [
    "subclass (1.0, 10.0, 2.0, 20.0)",
    "ymin pair NotImplementedError " + kept,
    "ymin generator NotImplementedError " + kept,
    "nan x, text y ValueError " + kept,
    "",
  ].join("\n"));
});
