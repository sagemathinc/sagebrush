import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// legend(fontsize=...) and legend(prop={'size': ...}), as matplotlib's: the expected lines of the first test are
// what CPython 3.14.10's Matplotlib 3.11.1 prints for the same program.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("legend(fontsize=...) sizes the entries as matplotlib's: points or a named size (of the default 10), a numeric string, at least 1, prop's size over fontsize, rcParams['legend.fontsize'] by default, an unknown name refused, the title at its own size", () => {
  const out = run("import warnings; warnings.simplefilter('ignore')\nimport matplotlib.pyplot as plt\ndef t(**k):\n    plt.plot([1, 2], label='a'); plt.plot([2, 1], label='b')\n    try:\n        L = plt.legend(**k)\n        print(sorted(k.items()), [x.get_fontsize() for x in L.get_texts()], L.get_title().get_fontsize(), [x.get_text() for x in L.get_texts()])\n    except Exception as e: print(sorted(k.items()), type(e).__name__, str(e))\n    plt.close('all')\nfor fs in (8, 'small', 'large', 'xx-small', 'xx-large', 'larger', 'smaller', 'medium', '8', 12.5, 0, -3, None, 'huge'):\n    t(fontsize=fs)\nt(prop={'size': 12}); t(prop={'size': 'large'}); t(prop={}); t(fontsize=8, prop={'size': 14}); t(fontsize=8, prop={})\nt(fontsize=8, title='T'); t(prop={'size': 'bad'})\nplt.rcParams['legend.fontsize'] = 'x-small'\nt(); t(prop={}); t(fontsize=9)\nplt.rcParams['legend.fontsize'] = 'medium'\nplt.plot([1, 2], label='a'); L = plt.gca().legend(fontsize=7); print('ax', [x.get_fontsize() for x in L.get_texts()]); plt.close('all')");
  assert.equal(out,
    "[('fontsize', 8)] [8.0, 8.0] 10.0 ['a', 'b']\n" +
    "[('fontsize', 'small')] [8.33, 8.33] 10.0 ['a', 'b']\n" +
    "[('fontsize', 'large')] [12.0, 12.0] 10.0 ['a', 'b']\n" +
    "[('fontsize', 'xx-small')] [5.789999999999999, 5.789999999999999] 10.0 ['a', 'b']\n" +
    "[('fontsize', 'xx-large')] [17.28, 17.28] 10.0 ['a', 'b']\n" +
    "[('fontsize', 'larger')] [12.0, 12.0] 10.0 ['a', 'b']\n" +
    "[('fontsize', 'smaller')] [8.33, 8.33] 10.0 ['a', 'b']\n" +
    "[('fontsize', 'medium')] [10.0, 10.0] 10.0 ['a', 'b']\n" +
    "[('fontsize', '8')] [8.0, 8.0] 10.0 ['a', 'b']\n" +
    "[('fontsize', 12.5)] [12.5, 12.5] 10.0 ['a', 'b']\n" +
    "[('fontsize', 0)] [1.0, 1.0] 10.0 ['a', 'b']\n" +
    "[('fontsize', -3)] [1.0, 1.0] 10.0 ['a', 'b']\n" +
    "[('fontsize', None)] [10.0, 10.0] 10.0 ['a', 'b']\n" +
    "[('fontsize', 'huge')] ValueError Size is invalid. Valid font size are xx-small, x-small, small, medium, large, x-large, xx-large, larger, smaller, None\n" +
    "[('prop', {'size': 12})] [12.0, 12.0] 10.0 ['a', 'b']\n" +
    "[('prop', {'size': 'large'})] [12.0, 12.0] 10.0 ['a', 'b']\n" +
    "[('prop', {})] [10.0, 10.0] 10.0 ['a', 'b']\n" +
    "[('fontsize', 8), ('prop', {'size': 14})] [14.0, 14.0] 10.0 ['a', 'b']\n" +
    "[('fontsize', 8), ('prop', {})] [10.0, 10.0] 10.0 ['a', 'b']\n" +
    "[('fontsize', 8), ('title', 'T')] [8.0, 8.0] 10.0 ['a', 'b']\n" +
    "[('prop', {'size': 'bad'})] ValueError Size is invalid. Valid font size are xx-small, x-small, small, medium, large, x-large, xx-large, larger, smaller, None\n" +
    "[] [6.9399999999999995, 6.9399999999999995] 10.0 ['a', 'b']\n" +
    "[('prop', {})] [6.9399999999999995, 6.9399999999999995] 10.0 ['a', 'b']\n" +
    "[('fontsize', 9)] [9.0, 9.0] 10.0 ['a', 'b']\n" +
    "ax [7.0]\n");
});

test("legend(fontsize=...) scales the drawn entries: their text, swatches and rows grow with the size; the default legend is drawn as before (11 at 10 points)", () => {
  const out = run("import matplotlib.pyplot as plt, io, re\nfor k in ({}, {'fontsize': 8}, {'fontsize': 'xx-large'}, {'prop': {'size': 20}}):\n    plt.plot([1, 2], label='alpha'); plt.plot([2, 1], label='b')\n    plt.legend(**k); buf = io.StringIO(); plt.savefig(buf, format='svg'); plt.close('all')\n    g = re.search(r'<g class=\"sb-legend\">(.*?)</g>', buf.getvalue()).group(1)\n    print(sorted(k.items()), re.findall(r'font-size=\"([0-9.]+)\"', g), re.findall(r'<path d=\"M[0-9.]+ [0-9.]+h([0-9.]+)\"', g))");
  const rows = out.trim().split("\n");
  assert.equal(rows.length, 4);
  // (the default: font-size 11, swatches 22 wide, as before this change)
  assert.match(rows[0], /^\[\] \['11', '11'\] \['22', '22'\]$/);
  assert.match(rows[1], /\['8\.8', '8\.8'\] \['17\.6', '17\.6'\]$/);
  assert.match(rows[2], /\['19\.01', '19\.01'\] \['38\.02', '38\.02'\]$/);
  assert.match(rows[3], /\['22', '22'\] \['44', '44'\]$/);
});

test("rcParams['legend.fontsize'] as matplotlib's validator keeps it (any case, a bad name refused at assignment), drawn by style.use without a warning; the inset grows with the size; a size that isn't finite draws no legend", () => {
  // (the first four lines are CPython 3.14.10's Matplotlib 3.11.1 for the same program)
  const out = run("import warnings, io, re\nimport matplotlib.pyplot as plt\nplt.plot([1, 2], label='a')\nplt.rcParams['legend.fontsize'] = 'LARGE'\nprint(repr(plt.rcParams['legend.fontsize']), [x.get_fontsize() for x in plt.legend().get_texts()])\ntry:\n    plt.rcParams['legend.fontsize'] = 'bad'\nexcept Exception as e:\n    print(type(e).__name__, e)\nprint(repr(plt.rcParams['legend.fontsize']))\nfor v in [b'8', b' 9.5 ', b'large', b'\\xff', bytearray(b'7'), memoryview(b'6')]:\n    try:\n        plt.rcParams['legend.fontsize'] = v; print(repr(v) if not isinstance(v, memoryview) else 'memoryview', repr(plt.rcParams['legend.fontsize']))\n    except Exception as e: print(repr(v), type(e).__name__, e)\nplt.rcParams['legend.fontsize'] = 'medium'\nwith warnings.catch_warnings():\n    warnings.simplefilter('error')\n    plt.style.use({'legend.fontsize': 20})\n    print([x.get_fontsize() for x in plt.legend().get_texts()])\nplt.close('all')\nplt.rcParams['legend.fontsize'] = 'medium'\ndef svg(**k):\n    plt.plot([1, 2], label='a'); plt.legend(**k); buf = io.StringIO(); plt.savefig(buf, format='svg'); plt.close('all')\n    return buf.getvalue()\ndef inset(**k):\n    g = re.search(r'<g class=\"sb-legend\"><rect x=\"([0-9.]+)\" y=\"[0-9.]+\" width=\"([0-9.]+)\"', svg(**k))\n    return round(622 - float(g.group(1)) - float(g.group(2)), 2)\nprint(inset(loc='upper right', borderaxespad=1, fontsize=10), inset(loc='upper right', borderaxespad=1, fontsize=20), inset(loc='upper right', prop={'size': 20}, bbox_to_anchor=(1, 1)))\nfor fs in ('nan', 'inf', '1e308'):\n    s = svg(loc='upper right', fontsize=fs)\n    print(fs, 'sb-legend' in s)");
  assert.equal(out,
    "'large' [12.0]\n" +
    "ValueError Key legend.fontsize: bad is not a valid font size. Valid font sizes are xx-small, x-small, small, medium, large, x-large, xx-large, smaller, larger.\n" +
    "'large'\n" +
    "b'8' 8.0\n" +
    "b' 9.5 ' 9.5\n" +
    "b'large' ValueError Key legend.fontsize: b'large' is not a valid font size. Valid font sizes are xx-small, x-small, small, medium, large, x-large, xx-large, smaller, larger.\n" +
    "b'\\xff' ValueError Key legend.fontsize: b'\\xff' is not a valid font size. Valid font sizes are xx-small, x-small, small, medium, large, x-large, xx-large, smaller, larger.\n" +
    "bytearray(b'7') 7.0\n" +
    "memoryview 6.0\n" +
    "[20.0]\n" +
    // (borderaxespad in font sizes: matplotlib's 13.89 and 27.78 pixels at 100 dpi, and 13.89 anchored at 20 points)
    "13.89 27.78 13.89\n" +
    "nan False\ninf False\n1e308 False\n");
});

test("a bytes subclass with its own __float__ is read through it, as CPython's float() reads it; a very large finite size still draws its legend", () => {
  // (the first two lines are Matplotlib 3.11.1's for the same program)
  const out = run("import io\nimport matplotlib.pyplot as plt\nclass B(bytes):\n    def __float__(self): return 10.0\nclass BA(bytearray):\n    def __float__(self): return 10.0\nfor v in [B(b'8'), BA(b'8')]:\n    plt.rcParams['legend.fontsize'] = v; plt.plot([1, 2], label='a'); print(type(v).__name__, repr(float(plt.rcParams['legend.fontsize'])), [t.get_fontsize() for t in plt.legend().get_texts()]); plt.close('all')\nplt.rcParams['legend.fontsize'] = 'medium'\nplt.plot([1, 2], label='a'); plt.legend(fontsize=10_000_000, loc='upper left', borderaxespad=0); buf = io.StringIO(); plt.savefig(buf, format='svg'); plt.close('all')\ns = buf.getvalue()\nprint('sb-legend' in s, 'nan' in s.replace('dominant', ''), 'inf' in s)");
  assert.equal(out, "B 10.0 [10.0]\nBA 10.0 [10.0]\nTrue False False\n");
});

test("a legend title's size, as matplotlib's (#3965): set_title(prop={'size': ...}), get_title().set_fontsize(), legend(title_fontsize=..., title_fontproperties=...), rcParams['legend.title_fontsize'], drawn at it", () => {
  const out = run("import io, re\nimport matplotlib.pyplot as plt\nfig, ax = plt.subplots()\nax.plot([0, 1], label='a')\nleg = ax.legend(title='T')\nprint(leg.get_title().get_fontsize())\nleg.set_title('New', prop={'size': 15})\nprint(leg.get_title().get_text(), leg.get_title().get_fontsize())\nleg.set_title('N2'); print(leg.get_title().get_fontsize())\nleg.set_title('N3', prop={}); print(leg.get_title().get_fontsize())\nleg.get_title().set_fontsize('large'); print(leg.get_title().get_fontsize())\nb = io.StringIO(); fig.savefig(b, format='svg')\nprint(re.findall(r'font-size=\"([0-9.]+)\"', re.search(r'<g class=\"sb-legend\">.*?</g>', b.getvalue()).group(0)))\nfor k in ({}, {'title_fontsize': 14}, {'title_fontsize': 'small'}, {'title_fontproperties': {'size': 20}}, {'title_fontproperties': {}}):\n    print(sorted(k.items()), ax.legend(title='T', **k).get_title().get_fontsize())\nfor k in ({'title_fontsize': 14, 'title_fontproperties': {'size': 3}}, {'title_fontproperties': {'weight': 'bold'}}):\n    try: ax.legend(title='T', **k)\n    except Exception as e: print(type(e).__name__, e)\ntry: leg.set_title('x', prop={'weight': 'bold'})\nexcept Exception as e: print(type(e).__name__, e)\nprint(leg.get_title().get_text())\nplt.rcParams['legend.title_fontsize'] = 16\nprint(ax.legend(title='T').get_title().get_fontsize(), ax.legend(title='T', title_fontproperties={'size': 7}).get_title().get_fontsize())");
  assert.equal(out,
    "10.0\nNew 15.0\n15.0\n10.0\n12.0\n" +
    // (the title drawn at its 12 points, 13.2 as 10 draws at 11; the entry as before)
    "['13.2', '11']\n" +
    "[] 10.0\n[('title_fontsize', 14)] 14.0\n[('title_fontsize', 'small')] 8.33\n" +
    "[('title_fontproperties', {'size': 20})] 20.0\n[('title_fontproperties', {})] 10.0\n" +
    "ValueError title_fontsize and title_fontproperties can't be specified at the same time. Only use one of them. \n" +
    // (font properties other than the size refused; set_title's text set first, as matplotlib's)
    "NotImplementedError a legend title's font properties weight are not in Sagebrush yet\n" +
    "NotImplementedError a legend title's font properties weight are not in Sagebrush yet\n" +
    "x\n16.0 7.0\n");
});

test("rcParams['legend.title_fontsize'] as matplotlib's validator keeps it (a name in any case, 'None', a bad value refused at assignment), set by a style without a warning; a title size that can't be drawn keeps the legend; a refused set_title prop leaves the new title (#6940 review)", () => {
  const out = run("import io, warnings\nimport matplotlib.pyplot as plt\nfig, ax = plt.subplots(); ax.plot([0, 1], label='a')\nfor v in ('LARGE', 'None', None, 14):\n    plt.rcParams['legend.title_fontsize'] = v\n    print(repr(plt.rcParams['legend.title_fontsize']), ax.legend(title='T').get_title().get_fontsize())\ntry: plt.rcParams['legend.title_fontsize'] = 'bad'\nexcept Exception as e: print(type(e).__name__, e)\nprint(repr(plt.rcParams['legend.title_fontsize']))\nfor v in (float('inf'), float('nan'), 1e304):\n    plt.rcParams['legend.title_fontsize'] = v\n    for t in (None, 'T'):\n        ax.legend(title=t); b = io.StringIO(); fig.savefig(b, format='svg'); s = b.getvalue()\n        print(v, t, 'sb-legend' in s, '>a</text>' in s)\nplt.rcParams['legend.title_fontsize'] = None\nwith warnings.catch_warnings():\n    warnings.simplefilter('error'); plt.style.use({'legend.title_fontsize': 20})\nprint(ax.legend(title='T').get_title().get_fontsize())\nleg = ax.legend(title='Before'); leg.set_title('Before', prop={'size': 13})\ntry: leg.set_title('After', prop={'size': 'bad'})\nexcept ValueError: print('ValueError')\nprint(leg.get_title().get_text(), leg.get_title().get_fontsize())");
  assert.equal(out,
    "'large' 12.0\nNone 10.0\nNone 10.0\n14.0 14.0\n" +
    "ValueError Key legend.title_fontsize: bad is not a valid font size. Valid font sizes are xx-small, x-small, small, medium, large, x-large, xx-large, smaller, larger.\n" +
    "14.0\n" +
    "inf None True True\ninf T True True\nnan None True True\nnan T True True\n1e+304 None True True\n1e+304 T True True\n" +
    "20.0\nValueError\nAfter 13.0\n");
});

test("legend(prop=FontProperties(size=...)) and title_fontproperties=, set_title(prop=...) with a FontProperties (#5087, #7045): its size as it was when the legend was made, FontProperties() at rcParams['font.size'] as it was made, never legend.fontsize; FontProperties' size as matplotlib's", () => {
  // (the expected lines are what CPython 3.14.10's Matplotlib 3.11.1 prints for the same program)
  const out = run("import matplotlib.pyplot as plt\nfrom matplotlib.font_manager import FontProperties as FP\ndef t(name, **k):\n    plt.plot([1,2], label='a')\n    try:\n        L = plt.legend(**k)\n        print(name, [x.get_fontsize() for x in L.get_texts()], L.get_title().get_fontsize())\n    except Exception as e: print(name, type(e).__name__, e)\n    plt.close('all')\nt('fp14', prop=FP(size=14))\nt('fplarge', prop=FP(size='large'))\nt('fpnone', prop=FP())\nt('fp+fontsize', prop=FP(size=14), fontsize=8)\nt('fpnone+fontsize', prop=FP(), fontsize=8)\nt('title fp', title='T', title_fontproperties=FP(size=20))\nt('title fpnone', title='T', title_fontproperties=FP())\nt('title_fontsize and fp', title='T', title_fontsize=3, title_fontproperties=FP(size=20))\nplt.rcParams['legend.fontsize'] = 'x-small'; plt.rcParams['legend.title_fontsize'] = 16\nt('rc fpnone', prop=FP(), title='T', title_fontproperties=FP())\nt('rc dict', prop={}, title='T', title_fontproperties={})\nplt.rcParams['legend.fontsize'] = 'medium'; plt.rcParams['legend.title_fontsize'] = None\nf = FP(size=14)\nprint(f.get_size(), f.get_size_in_points(), repr(FP(size='large').get_size()))\nfor s in (0, -3, 'huge', None, '8', 12.5, float('nan')):\n    try: print(repr(s), FP(size=s).get_size())\n    except Exception as e: print(repr(s), type(e).__name__, e)\nplt.rcParams['font.size'] = 20; f = FP(size='large'); plt.rcParams['font.size']=10; print('frozen', f.get_size(), FP().get_size())\ng = f.copy(); g.set_size(5); print(f.get_size(), g.get_size(), f == FP(size=12), f==f.copy(), hash(f)==hash(f.copy()))\nfig, ax = plt.subplots(); ax.plot([1],label='a'); L = ax.legend(title='x'); L.set_title('y', prop=FP(size=9)); print('set_title', L.get_title().get_fontsize())\nL.set_title('z', prop=FP()); print('set_title none', L.get_title().get_fontsize())\np = FP(size=7); L = ax.legend(prop=p); p.set_size(30); print('after mutate', L.get_texts()[0].get_fontsize())\nprint('fig', fig.legend(prop=FP(size=11)).get_texts()[0].get_fontsize(), plt.figlegend(prop=FP(size='small')).get_texts()[0].get_fontsize())\nplt.close('all')");
  assert.equal(out,
    "fp14 [14.0] 10.0\n" +
    "fplarge [12.0] 10.0\n" +
    "fpnone [10.0] 10.0\n" +
    "fp+fontsize [14.0] 10.0\n" +
    "fpnone+fontsize [10.0] 10.0\n" +
    "title fp [10.0] 20.0\n" +
    "title fpnone [10.0] 10.0\n" +
    "title_fontsize and fp ValueError title_fontsize and title_fontproperties can't be specified at the same time. Only use one of them. \n" +
    "rc fpnone [10.0] 10.0\n" +
    "rc dict [6.9399999999999995] 16.0\n" +
    "14.0 14.0 12.0\n" +
    "0 1.0\n" +
    "-3 1.0\n" +
    "'huge' ValueError Size is invalid. Valid font size are xx-small, x-small, small, medium, large, x-large, xx-large, larger, smaller, None\n" +
    "None 10.0\n" +
    "'8' 8.0\n" +
    "12.5 12.5\n" +
    "nan nan\n" +
    "frozen 24.0 10.0\n" +
    "24.0 5.0 False True True\n" +
    "set_title 9.0\n" +
    "set_title none 10.0\n" +
    "after mutate 7.0\n" +
    "fig 11.0 8.33\n");
});

test("FontProperties' other properties are refused rather than drawn without them (#5087), as a legend's prop given as a font pattern string is", () => {
  const out = run("import matplotlib.pyplot as plt\nfrom matplotlib.font_manager import FontProperties as FP\nfor f in (lambda: FP(weight='bold'), lambda: FP('serif'), lambda: FP(size=3).set_weight('bold')):\n    try: f()\n    except Exception as e: print(type(e).__name__, e)\nplt.plot([1, 2], label='a')\nfor k in ({'prop': 'serif'}, {'title': 'T', 'title_fontproperties': 'serif'}):\n    try: plt.legend(**k)\n    except Exception as e: print(type(e).__name__, e)\nprint([t.get_text() for t in plt.legend(prop=FP(size=9)).get_texts()])");
  assert.equal(out,
    "NotImplementedError FontProperties(weight=...) is not supported by sagebrush's matplotlib: only size=\n" +
    "NotImplementedError FontProperties(family=...) is not supported by sagebrush's matplotlib: only size=\n" +
    "NotImplementedError FontProperties.set_weight is not supported by sagebrush's matplotlib: only the size\n" +
    "NotImplementedError legend(): prop not supported by sagebrush's matplotlib\n" +
    "NotImplementedError a legend title's font properties other than a dict or FontProperties are not in Sagebrush yet\n" +
    "['a']\n");
});

test("FontProperties as matplotlib's (#8549 review): a legend reads FontProperties' own size, not a subclass's get_size; == takes the other's hash (an unhashable other a TypeError), a NaN size equal to itself and its copies only; a bytes-like size read as its ASCII text, in legend(fontsize=), title_fontsize= and set_fontsize too", () => {
  // (the expected lines are what CPython 3.14.10's Matplotlib 3.11.1 prints for the same program)
  const out = run("import matplotlib.pyplot as plt\nfrom matplotlib.font_manager import FontProperties as FP\nclass S(FP):\n    def get_size(self): return 18.0\n    def get_size_in_points(self): return 19.0\nfig, ax = plt.subplots(); ax.plot([1], label='a')\nL = ax.legend(prop=S(size=15), title='T', title_fontproperties=S(size=16))\nprint('subclass', L.get_texts()[0].get_fontsize(), L.get_title().get_fontsize())\nL.set_title('U', prop=S(size=17)); print('set_title', L.get_title().get_fontsize())\nprint('fig', fig.legend(prop=S(size=15)).get_texts()[0].get_fontsize())\nplt.close('all')\np = FP(size=float('nan'))\nprint('nan eq', p == p, p == p.copy(), p == FP(size=float('nan')), p != p, p != p.copy())\nfor o in ({}, [], 5, 'x', None, 10.0, FP(size=10)):\n    try: print('eq', repr(o)[:20], FP(size=10) == o, FP(size=10) != o)\n    except Exception as e: print('eq', repr(o)[:20], type(e).__name__, e)\nfor v in (b'9.25', bytearray(b'9.25'), memoryview(b'9.25'), b'large', b'x'):\n    try: print('ctor', type(v).__name__, FP(size=v).get_size())\n    except Exception as e: print('ctor', type(v).__name__, type(e).__name__, e)\n    q = FP(size=3)\n    try: q.set_size(v); print('set', type(v).__name__, q.get_size())\n    except Exception as e: print('set', type(v).__name__, type(e).__name__, e, q.get_size())\nq = p.copy(); q.set_size(float('nan')); print('nan reset', p == q, q == q.copy(), FP(size=10) == FP(size=10.0), FP(size=10) == FP(size=11))\nfor v in (bytearray(b'x'), memoryview(b'large'), b' 7 ', b'\\xff'):\n    try: print('ctor', repr(v)[:24], FP(size=v).get_size())\n    except Exception as e: print('ctor', type(v).__name__, type(e).__name__, e)\nplt.plot([1], label='a')\nfor v in (b'9.25', bytearray(b'11'), memoryview(b'12')):\n    L = plt.legend(fontsize=v, title='T', title_fontsize=v); print('legend', L.get_texts()[0].get_fontsize(), L.get_title().get_fontsize())\n    L.get_title().set_fontsize(v); print('text', L.get_title().get_fontsize())\np = FP(size=float('nan')); q = p.copy(); print(p == q, hash(p) == hash(q))");
  assert.equal(out,
    "subclass 15.0 16.0\n" +
    "set_title 17.0\n" +
    "fig 15.0\n" +
    "nan eq True True False False False\n" +
    "eq {} TypeError unhashable type: 'dict'\n" +
    "eq [] TypeError unhashable type: 'list'\n" +
    "eq 5 False True\n" +
    "eq 'x' False True\n" +
    "eq None False True\n" +
    "eq 10.0 False True\n" +
    "eq <matplotlib.font_man True False\n" +
    "ctor bytes 9.25\n" +
    "set bytes 9.25\n" +
    "ctor bytearray 9.25\n" +
    "set bytearray 9.25\n" +
    "ctor memoryview 9.25\n" +
    "set memoryview 9.25\n" +
    "ctor bytes ValueError Size is invalid. Valid font size are xx-small, x-small, small, medium, large, x-large, xx-large, larger, smaller, None\n" +
    "set bytes ValueError Size is invalid. Valid font size are xx-small, x-small, small, medium, large, x-large, xx-large, larger, smaller, None 3.0\n" +
    "ctor bytes ValueError Size is invalid. Valid font size are xx-small, x-small, small, medium, large, x-large, xx-large, larger, smaller, None\n" +
    "set bytes ValueError Size is invalid. Valid font size are xx-small, x-small, small, medium, large, x-large, xx-large, larger, smaller, None 3.0\n" +
    "nan reset False True True False\n" +
    "ctor bytearray TypeError cannot use 'bytearray' as a dict key (unhashable type: 'bytearray')\n" +
    "ctor memoryview ValueError Size is invalid. Valid font size are xx-small, x-small, small, medium, large, x-large, xx-large, larger, smaller, None\n" +
    "ctor b' 7 ' 7.0\n" +
    "ctor bytes ValueError Size is invalid. Valid font size are xx-small, x-small, small, medium, large, x-large, xx-large, larger, smaller, None\n" +
    "legend 9.25 9.25\n" +
    "text 9.25\n" +
    "legend 11.0 11.0\n" +
    "text 11.0\n" +
    "legend 12.0 12.0\n" +
    "text 12.0\n" +
    "True True\n");
});
