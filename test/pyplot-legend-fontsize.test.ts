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

test("a memoryview that isn't C-contiguous (strided, reversed, an empty strided slice) is refused with float()'s TypeError at assignment and the setting kept; a contiguous one, a strided slice of one item and a 'c' cast are read as their text (#5369)", () => {
  // (matplotlib's validate_fontsize is float(s) catching only ValueError; CPython 3.14.10's float() of each value:
  // TypeError for the first three, 125.0, 1.0 and 12.0 for the others)
  const out = run("import matplotlib.pyplot as plt\nfor key in ('legend.fontsize', 'legend.title_fontsize'):\n    plt.rcParams[key] = 12\n    for v in [memoryview(b'1x2x5x')[::2], memoryview(b'521')[::-1], memoryview(b'')[::2], memoryview(b'x125')[1:], memoryview(b'1x')[::2], memoryview(b'12').cast('c')]:\n        try:\n            plt.rcParams[key] = v; print(repr(plt.rcParams[key]))\n        except Exception as e: print(type(e).__name__, e, repr(plt.rcParams[key]))");
  const refused = "TypeError float() argument must be a string or a real number, not 'memoryview' 12.0\n";
  assert.equal(out, (refused.repeat(3) + "125.0\n1.0\n12.0\n").repeat(2));
});

test("a value whose __class__ says memoryview is read through its own __float__ whatever its view's strides; an empty view's composed slice stride wraps as CPython's 64-bit one, so the stride-1 one is contiguous and refused with the font-size ValueError (Codex on #8465)", () => {
  // (the expected lines are what CPython 3.14.10 prints for the same program, the validator's lines Matplotlib 3.11.1's)
  const out = run("import array\nimport matplotlib.pyplot as plt\nclass P:\n    def __init__(self, view): self.view = view\n    @property\n    def __class__(self): return type(self.view)\n    def __getattr__(self, name): return getattr(self.view, name)\n    def __float__(self): return float(self.view.tobytes().decode('ascii'))\nfor key in ('legend.fontsize', 'legend.title_fontsize'):\n    for v in [P(memoryview(b'1x2x')[::2]), memoryview(b'')[::4294967297][::-4294967295], memoryview(b'')[::4294967297]]:\n        plt.rcParams[key] = 10\n        try:\n            plt.rcParams[key] = v; print(repr(plt.rcParams[key]))\n        except Exception as e: print(type(e).__name__, str(e).startswith('Key ' + key + ': <memory at'), repr(plt.rcParams[key]))\nfor w in [memoryview(b'')[::4294967297][::-4294967295], memoryview(array.array('h'))[::4294967297][::-4294967295], memoryview(b'')[::-4294967295][::4294967297], memoryview(b'')[::3][::-5]]:\n    print(w.strides, w.c_contiguous)");
  const key = "12.0\nValueError True 10.0\nTypeError False 10.0\n";
  assert.equal(out, key + key + "(1,) True\n(2,) True\n(1,) True\n(-15,) False\n");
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
