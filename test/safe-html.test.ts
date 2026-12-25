import test from "node:test";
import assert from "node:assert/strict";
import { decodeHTMLAttribute } from "entities/decode";
import { parseFragment } from "parse5";
import { markdownLink, safeHtml, safeLink } from "../web/safe-html";
import { render } from "../web/markdown";

// web/safe-html.ts against XSS payloads: its output, parsed as a browser
// parses HTML (parse5, the WHATWG algorithm, foreign content included), has
// only allowed elements, no event handler or other attribute outside the
// allowlist, and no link or image whose address could run script.

const ALLOWED = new Set(("b strong i em u s strike del ins sub sup small big mark code kbd samp var abbr cite q dfn tt br hr wbr p div span center blockquote pre address " +
  "h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table caption thead tbody tfoot tr th td colgroup col font img a details summary figure figcaption section article header footer nav aside main").split(" "));
const ATTRS = new Set("style title align dir lang start type reversed value border cellpadding cellspacing width height valign colspan rowspan scope span color size face src alt href open target rel".split(" "));

function problems(html: string): string[] {
  const out: string[] = [];
  const walk = (n: any) => {
    if (n.tagName) {
      if (n.namespaceURI !== "http://www.w3.org/1999/xhtml" || !ALLOWED.has(n.tagName)) out.push(`element <${n.tagName}> (${n.namespaceURI})`);
      for (const a of n.attrs ?? []) {
        if (!ATTRS.has(a.name)) out.push(`attribute ${a.name} on <${n.tagName}>`);
        if (a.name === "href" || a.name === "src") {
          const v = a.value.replace(/[\u0000- ]/g, "");
          let scheme = "";
          try { scheme = new URL(v, "https://sagebrush.space/x/").protocol; } catch { scheme = "bad:"; }
          if (!["https:", "http:", "mailto:", "data:"].includes(scheme) || (scheme === "data:" && !/^data:image\//i.test(v))) out.push(`${a.name}=${JSON.stringify(a.value)}`);
        }
        if (a.name === "style" && /url|expression|javascript|import|\\/i.test(a.value)) out.push(`style=${JSON.stringify(a.value)}`);
      }
    }
    for (const c of n.childNodes ?? []) walk(c);
    if (n.content) walk(n.content);
  };
  walk(parseFragment(html));
  return out;
}

const PAYLOADS = [
  "<script>alert(1)</script>",
  "<img src=x onerror=alert(1)>",
  "<img src=\"x\" onerror=\"alert(1)\">",
  "<IMG SRC=JaVaScRiPt:alert(1)>",
  "<a href=\"javascript:alert(1)\">x</a>",
  "<a href=\"  javascript:alert(1)\">x</a>",
  "<a href=\"java\tscript:alert(1)\">x</a>",
  "<a href=\"java&#x09;script:alert(1)\">x</a>",
  "<a href=\"&#106;avascript:alert(1)\">x</a>",
  "<a href=\"&#x6A;avascript&colon;alert(1)\">x</a>",
  "<a href=\"vbscript:msgbox(1)\">x</a>",
  "<a href=\"data:text/html,<script>alert(1)</script>\">x</a>",
  "<img src=\"data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==\">",
  "<svg onload=alert(1)>",
  "<svg><script>alert(1)</script></svg>",
  "<math><mtext><table><mglyph><style><img src=x onerror=alert(1)></style></mglyph></table></mtext></math>",
  "<noscript><p title=\"</noscript><img src=x onerror=alert(1)>\"></noscript>",
  "<iframe src=\"javascript:alert(1)\"></iframe>",
  "<iframe srcdoc=\"<script>alert(1)</script>\"></iframe>",
  "<object data=\"javascript:alert(1)\"></object>",
  "<embed src=\"javascript:alert(1)\">",
  "<form><button formaction=\"javascript:alert(1)\">x</button></form>",
  "<base href=\"javascript:alert(1)//\">",
  "<meta http-equiv=\"refresh\" content=\"0;url=javascript:alert(1)\">",
  "<link rel=\"stylesheet\" href=\"https://evil.example/x.css\">",
  "<style>@import 'https://evil.example/x.css'; body{background:url(javascript:alert(1))}</style>",
  "<div style=\"background:url(javascript:alert(1))\">x</div>",
  "<div style=\"width: expression(alert(1))\">x</div>",
  "<div style=\"background-image: url('https://evil.example/leak')\">x</div>",
  "<span style=\"color:red;background:u&#114;l(x)\">x</span>",
  "<div id=\"getElementById\" name=\"cookie\">x</div>",
  "<p class=\"sbnb\" onclick=\"alert(1)\">x</p>",
  "<<script>script>alert(1)<</script>/script>",
  "<scr<script>ipt>alert(1)</script>",
  "<img src=x onerror=alert(1)//",
  "<img/src=x/onerror=alert(1)>",
  "<img src=`x` onerror=`alert(1)`>",
  "<a href=x\nonclick=alert(1)>x</a>",
  "<!--<img src=x onerror=alert(1)>-->",
  "<!-- --!><img src=x onerror=alert(1)>-->",
  "<template><img src=x onerror=alert(1)></template>",
  "<textarea><img src=x onerror=alert(1)></textarea>",
  "<title><img src=x onerror=alert(1)></title>",
  "<xmp><img src=x onerror=alert(1)></xmp>",
  "<table><td><img src=x onerror=alert(1)></td></table>",
  "<details open ontoggle=alert(1)>x</details>",
  "<video><source onerror=alert(1)></video>",
  "<input autofocus onfocus=alert(1)>",
  "<select autofocus onfocus=alert(1)>",
  "<marquee onstart=alert(1)>",
  "<body onload=alert(1)>",
  "<a href=\"https://ok.example\" target=\"_self\">ok</a>",
  "<font color=\"red;background:url(x)\" face=\"x\" size=\"3\">t</font>",
  "<span style=\"color:green\">green</span>",
  "<img src=\"attachment:a.png\" width=\"600px\">",
  // (iframes: one with an https address becomes a link, the rest nothing)
  "<iframe src=\"https://www.youtube.com/embed/x\" onload=\"alert(1)\"></iframe>",
  "<iframe src=\"JaVaScRiPt:alert(1)\"></iframe>",
  "<iframe src=\"&#106;avascript:alert(1)\"></iframe>",
  "<iframe src=\"https://x.example/&quot; onmouseover=&quot;alert(1)\"></iframe>",
  "<iframe src=\"data:text/html,<script>alert(1)</script>\"></iframe>",
  "<iframe src=\"//evil.example/x\"></iframe>",
  "<svg><foreignObject><iframe src=\"https://evil.example/\"></iframe></foreignObject></svg>",
];

test("safe HTML: XSS payloads come out harmless, as a browser parses them", () => {
  const bad: string[] = [];
  for (const p of PAYLOADS) {
    for (const o of [{}, { remote: false }]) {
      const out = safeHtml(p, o);
      const ps = problems(out);
      if (ps.length) bad.push(`${JSON.stringify(p)} -> ${JSON.stringify(out)}: ${ps.join("; ")}`);
    }
    // (and through Markdown: inline and block HTML)
    for (const md of [p, `text ${p} text`, `* ${p}`, `| a |\n|---|\n| ${p} |`]) {
      const out = render(md);
      const ps = problems(out);
      if (ps.length) bad.push(`markdown ${JSON.stringify(md)} -> ${JSON.stringify(out)}: ${ps.join("; ")}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("safe HTML: list starts and other integers are read as a browser reads them (#5698)", () => {
  // (HTML's rules for parsing integers: leading whitespace, a sign, leading zeros, anything after the digits ignored)
  assert.equal(safeHtml('<ol start="+10000"><li>x</li></ol>'), '<ol start="10000"><li>x</li></ol>');
  assert.equal(safeHtml('<ol start="00000000001"><li>x</li></ol>'), '<ol start="1"><li>x</li></ol>');
  assert.equal(safeHtml('<ol start="-0005"><li value=" +07">x</li><li value="12abc">y</li></ol>'), '<ol start="-5"><li value="7">x</li><li value="12">y</li></ol>');
  assert.equal(safeHtml('<ol start="2147483647"></ol><ol start="-2147483648"></ol><ol start="-0"></ol>'), '<ol start="2147483647"></ol><ol start="-2147483648"></ol><ol start="0"></ol>');
  // (no integer, or one out of range: ignored by a browser, dropped here)
  for (const v of ["2147483648", "99999999999", "x1", "", "+", "- 3", "\u00a01"]) assert.equal(safeHtml(`<ol start="${v}"></ol>`), "<ol></ol>", v);
  // (colspan, rowspan, span and <font size> by the same rules; a large column or row span is written as the browser
  //  clamps it (1000, 65534); size is kept as written, its sign included: "+1" is relative (#5748))
  assert.equal(safeHtml('<table><tr><td colspan="+02" rowspan=" 0100000">a</td><td colspan="-3" rowspan="2147483648">b</td></tr></table>'),
    '<table><tr><td colspan="2" rowspan="65534">a</td><td colspan="-3" rowspan="65534">b</td></tr></table>');
  assert.equal(safeHtml('<font size="+1">a</font><font size="-02">b</font><font size="-0">c</font><font size="5px">d</font><font size="big">e</font>'),
    '<font size="+1">a</font><font size="-02">b</font><font size="-0">c</font><font size="5">d</font><font>e</font>');
});

test("safe HTML: what Jupyter notebooks use survives", () => {
  assert.equal(safeHtml('<span style="color:green">'), '<span style="color: green">');
  assert.equal(safeHtml("<b>bold</b> <u>under</u> <i>it</i>"), "<b>bold</b> <u>under</u> <i>it</i>");
  // (a 1 x 1 PNG: a picture is shown only if its header says its size, image-size.ts)
  const px = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const att = { "a.png": { "image/png": px }, "b.png": { "image/png": "iVBORw0KGgo=" } };
  assert.equal(safeHtml('<img src="attachment:a.png" width="600px">', { attachments: att }), `<img src="data:image/png;base64,${px}" width="600px">`);
  // (one whose size can't be read: not shown)
  assert.equal(safeHtml('<img src="attachment:b.png">', { attachments: att }), "");
  // (a bundle's picture wherever it is in it, PNG and then JPEG first, its base64 whole or in lines: #2891)
  const shown = (bundle: Record<string, string | string[]>) => safeHtml('<img src="attachment:x">', { attachments: { x: bundle } });
  const png = `<img src="data:image/png;base64,${px}">`, cut = [px.slice(0, 30), px.slice(30)], gif = "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  for (const bundle of [{ "image/png": cut }, { "image/png": cut.map((l) => l + "\n") }, { "image/png": cut.join("\r\n") }, { "text/plain": "hi", "image/png": px },
    { "image/svg+xml": "<svg/>", "image/png": px }, { "image/gif": gif, "image/jpeg": "AA==", "image/png": px }] as Record<string, string | string[]>[])
    assert.equal(shown(bundle), png, JSON.stringify(bundle).slice(0, 60));
  assert.equal(shown({ "text/plain": "hi", "image/gif": gif }), `<img src="data:image/gif;base64,${gif}">`);
  for (const bundle of [{}, { "text/plain": "hi" }, { "image/svg+xml": "<svg/>" }, { "text/html": [px] }, { "image/png": 5 }, { "image/png": [px, '" onerror="x'] }] as any[])
    assert.equal(shown(bundle), "", JSON.stringify(bundle).slice(0, 60));
  assert.equal(safeHtml('<a href="https://x.example/p">x</a>'), '<a href="https://x.example/p" target="_blank" rel="noopener noreferrer">x</a>');
  assert.match(safeHtml("<table border=1><tr><th colspan=2>h</th></tr><tr><td>1</td><td>2</td></tr></table>"), /^<table border="1"><tr><th colspan="2">h<\/th>/);
  // (remote images: kept for what a person wrote, not for what code made)
  assert.equal(safeHtml('<img src="https://x.example/i.png">'), '<img src="https://x.example/i.png">');
  assert.equal(safeHtml('<img src="https://x.example/i.png">', { remote: false }), "");
  assert.equal(render("![a](https://x.example/i.png)", { remote: false }), "<p>a</p>\n");
  // (the Lab notebooks' Markdown: colored text renders, not as source)
  assert.equal(render('<span style="color:green">**Answer**</span>'), '<p><span style="color: green"><strong>Answer</strong></span></p>\n');
});

// A number attribute is read as HTML reads an integer: an optional sign, then digits, leading zeros allowed; kept
// within a 32-bit long, written without leading zeros. A font's size keeps its sign ("+1" is relative). (#5748)
test("safe HTML: an <ol start>, <li value>, colspan or font size with a sign, leading zeros or over 4 digits is kept, as the browser reads it", () => {
  assert.equal(safeHtml('<ol start="+10000"><li>a</li></ol>'), '<ol start="10000"><li>a</li></ol>');
  assert.equal(safeHtml('<ol start="00000000001"><li>a</li></ol>'), '<ol start="1"><li>a</li></ol>');
  assert.equal(safeHtml('<ol start=" -42 "><li>a</li></ol>'), '<ol start="-42"><li>a</li></ol>');
  assert.equal(safeHtml('<ol start="-0"><li>a</li></ol>'), '<ol start="0"><li>a</li></ol>');
  assert.equal(safeHtml('<ol start="2147483647"><li>a</li></ol>'), '<ol start="2147483647"><li>a</li></ol>');
  assert.equal(safeHtml('<ol start="-2147483648"><li>a</li></ol>'), '<ol start="-2147483648"><li>a</li></ol>');
  assert.equal(safeHtml('<ol><li value="+5">a</li><li value="007">b</li></ol>'), '<ol><li value="5">a</li><li value="7">b</li></ol>');
  assert.equal(safeHtml('<table><tr><td colspan="+2" rowspan="03">x</td></tr></table>'), '<table><tr><td colspan="2" rowspan="3">x</td></tr></table>');
  assert.equal(safeHtml('<font size="+1">a</font><font size="-2">b</font><font size="5">c</font>'), '<font size="+1">a</font><font size="-2">b</font><font size="5">c</font>');
  // (not an integer, or outside a 32-bit long: dropped)
  for (const v of ["", "+", "-", "x1", ".5", "+-1", "2147483648", "-2147483649", "99999999999", "2147483648junk"])
    assert.equal(safeHtml(`<ol start="${v}"><li>a</li></ol>`), "<ol><li>a</li></ol>", JSON.stringify(v));
  assert.equal(render('<ol start="+10000"><li>a</li></ol>'), '<ol start="10000"><li>a</li></ol>');
  // (only ASCII whitespace around it, as the browser reads it: a no-break space, vertical tab or U+FEFF before it,
  //  however written, leaves the attribute meaningless, so the list starts at 1, as in the browser)
  for (const v of ["&nbsp;+10000", "\u00a0+10000", "\u000b+10000", "&#xb;+10000", "\ufeff+10000", "&#xfeff;+10000"])
    assert.equal(safeHtml(`<ol start="${v}"><li>a</li></ol>`), "<ol><li>a</li></ol>", JSON.stringify(v));
  assert.equal(safeHtml('<ol start="\t\n\f\r +10000 \t"><li>a</li></ol>'), '<ol start="10000"><li>a</li></ol>');
  // (its references decoded as the browser decodes an attribute: "&Tab" without ";" is text and "&#0;" is U+FFFD,
  //  so neither starts the list at 10000; "&Tab;", "&#49;" and "&#x2b;" are what they name)
  for (const v of ["&Tab+10000", "&tab;+10000", "&#0;+10000", "&#xd800;+5", "&#x110000;+5"])
    assert.equal(safeHtml(`<ol start="${v}"><li>a</li></ol>`), "<ol><li>a</li></ol>", JSON.stringify(v));
  assert.equal(safeHtml('<ol start="&Tab;+10000"><li>a</li><li value="&#49;0">b</li><li value="&#x2b;5">c</li></ol>'), '<ol start="10000"><li>a</li><li value="10">b</li><li value="5">c</li></ol>');
  assert.equal(safeHtml('<font size="&Tab+1">a</font><table><tr><td colspan="&#0;2">x</td></tr></table>'), "<font>a</font><table><tr><td>x</td></tr></table>");
  // (a span over the browser's limit is the limit, as the browser clamps it, not dropped: 1000 columns, 65534 rows;
  //  a font's size as written, however large, the browser clamping it to 1 to 7)
  assert.equal(safeHtml('<table><tr><td colspan="2147483648" rowspan="2147483648">x</td><td colspan="1001" rowspan="0065535">y</td></tr></table>'),
    '<table><tr><td colspan="1000" rowspan="65534">x</td><td colspan="1000" rowspan="65534">y</td></tr></table>');
  assert.equal(safeHtml(`<table><tr><td colspan="${"9".repeat(400)}">x</td></tr></table>`), '<table><tr><td colspan="1000">x</td></tr></table>');
  assert.equal(safeHtml('<table><colgroup span="+5000"><col span="1000"></colgroup></table>'), '<table><colgroup span="1000"><col span="1000"></colgroup></table>');
  assert.equal(safeHtml('<font size="2147483648">a</font><font size="+00002">b</font>'), '<font size="2147483648">a</font><font size="+00002">b</font>');
  // (whatever follows the digits is ignored, as the browser ignores it: "5&nbsp;" and "7junk" are 5 and 7)
  for (const [v, n] of [["5&nbsp;", "5"], ["5\u00a0", "5"], ["5&#0;", "5"], ["7junk", "7"], ["+10000\u00a0", "10000"], ["1.5", "1"], ["1e3", "1"], ["0x10", "0"], ["1 2", "1"]])
    assert.equal(safeHtml(`<ol start="${v}"><li>a</li></ol>`), `<ol start="${n}"><li>a</li></ol>`, JSON.stringify(v));
  assert.equal(render('<ol start="5&nbsp;"><li>a</li></ol>'), '<ol start="5"><li>a</li></ol>');
  assert.equal(safeHtml('<ol><li value="3&nbsp;">a</li></ol><table><tr><td colspan="2&#0;" rowspan="4px">x</td></tr></table><font size="+1&nbsp;">b</font>'),
    '<ol><li value="3">a</li></ol><table><tr><td colspan="2" rowspan="4">x</td></tr></table><font size="+1">b</font>');
  // (a long run of zeros, or of spaces, before junk is read in linear time)
  for (const v of ["0".repeat(200000) + "x", "5" + " ".repeat(200000) + "x", " ".repeat(200000) + "x"]) {
    const t = Date.now();
    safeHtml(`<table><tr><td colspan="${v}">x</td></tr></table><ol start="${v}"><li>a</li></ol><font size="${v}">b</font>`);
    assert.ok(Date.now() - t < 2000, `${Date.now() - t} ms`);
  }
  assert.equal(safeHtml(`<ol start="5${" ".repeat(32000)}x"><li>a</li></ol>`), '<ol start="5"><li>a</li></ol>');
});

// An <iframe> (IPython's IFrame, YouTubeVideo and VimeoVideo; one in a
// notebook's Markdown) is not embedded: one whose src is an https address,
// safe as a link (safeLink, as <a href>), becomes a link to it opening in a
// new tab, naming its site; nothing is fetched until it is clicked. Any
// other src, or none, is nothing, and an iframe's contents are dropped.
test("safe HTML: an https iframe becomes a link that opens it in a new tab", () => {
  const link = (href: string, host: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">Open ${host} in a new tab</a>`;
  // (IPython's YouTubeVideo("dQw4w9WgXcQ"), as its text/html)
  const yt = '\n        <iframe\n            width="400"\n            height="300"\n            src="https://www.youtube.com/embed/dQw4w9WgXcQ"\n            frameborder="0"\n            allowfullscreen\n            \n        ></iframe>\n        ';
  assert.equal(safeHtml(yt).trim(), link("https://www.youtube.com/embed/dQw4w9WgXcQ", "www.youtube.com"));
  assert.equal(safeHtml(yt, { remote: false }).trim(), link("https://www.youtube.com/embed/dQw4w9WgXcQ", "www.youtube.com"));
  assert.equal(safeHtml('<iframe src="https://example.org/a?b=1&amp;c=2" width="500"></iframe>'), link("https://example.org/a?b=1&amp;c=2", "example.org"));
  assert.equal(safeHtml("<IFRAME SRC=HTTPS://X.Example/p></IFRAME>"), link("HTTPS://X.Example/p", "x.example"));
  assert.equal(safeHtml('<iframe src="&#104;ttps://x.example/p"></iframe>'), link("https://x.example/p", "x.example"));
  assert.equal(safeHtml('<iframe src="https://x.example/p"/>after'), link("https://x.example/p", "x.example") + "after");
  for (const html of [
    '<iframe src="javascript:alert(1)"></iframe>',
    '<iframe src="JaVaScRiPt:alert(1)"></iframe>',
    '<iframe src="&#106;avascript:alert(1)"></iframe>',
    '<iframe src="java&#x09;script:alert(1)"></iframe>',
    '<iframe src="data:text/html,<b>x</b>"></iframe>',
    '<iframe src="//evil.example/x"></iframe>',
    '<iframe src="http://x.example/p"></iframe>',
    '<iframe src="page.html"></iframe>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    "<iframe></iframe>",
    '<svg><foreignObject><iframe src="https://evil.example/"></iframe></foreignObject></svg>',
    '<math><mtext><iframe src="https://evil.example/"></iframe></mtext></math>',
  ]) assert.equal(safeHtml(html), "", html);
  // (its contents dropped: an iframe inside one is nothing. A browser reads
  // an iframe's contents as text up to the first </iframe>, so that one
  // ends the outer iframe, and what follows is ordinary HTML, as here)
  assert.equal(safeHtml('<iframe src="https://a.example/"><iframe src="https://b.example/"></iframe><b>x</b></iframe>after'), link("https://a.example/", "a.example") + "<b>x</b>after");
  assert.equal(safeHtml('<iframe src="https://a.example/"><iframe src="https://b.example/"><b>x</b></iframe>after'), link("https://a.example/", "a.example") + "after");
  // (and in Markdown)
  assert.equal(render('<iframe src="https://x.example/v"></iframe>'), link("https://x.example/v", "x.example"));
});

test("safeHtml: a tag or entity named for a property every object has (constructor, __proto__, toString) is not a tag or entity of the table", () => {
  for (const name of ["constructor", "__proto__", "toString", "valueOf", "hasOwnProperty"]) {
    const html = safeHtml(`<${name} foo=bar>x</${name}><${name}>y</${name}>`);
    // (dropped, or shown as text when it isn't a tag's name at all: never an element, and its text kept)
    assert.ok(!/<[a-z_]/i.test(html) && html.includes("x") && html.includes("y"), `<${name}>: no element, its text kept: ${html}`);
    assert.deepEqual(problems(html), []);
  }
  // (an entity of no such name is left as it is written, which shows as itself; never a table entry's own property)
  const ent = safeHtml("a&constructor;b&toString;c");
  assert.equal(ent, "a&constructor;b&toString;c");
  assert.ok(!/function|native code/.test(ent));
});

// (against JupyterLab 4.6.7's rendering) two display equations on one line stay two; a character reference in a link's
// address is read as the browser reads it; a relative name with any character in it stays a link to that name
const texOf = (h: string) => [...h.matchAll(/data-tex="([^"]*)"/g)].map((m) => decodeHTMLAttribute(m[1]));
const textOf = (h: string) => { let s = ""; const walk = (n: any) => { if (n.nodeName === "#text") s += n.value; else if (!n.attrs?.some((a: any) => a.name === "data-tex")) (n.childNodes ?? []).forEach(walk); }; walk(parseFragment(h)); return s.trim(); };
test("markdown: two display equations on one line are two equations", () => {
  assert.deepEqual(texOf(render("$$x%$$ $$y$$")), ["x%", "y"]);
  assert.deepEqual(texOf(render("$$x$$ $$y$$")), ["x", "y"]);
  assert.deepEqual(texOf(render("$$x$$$$y$$")), ["x", "y"]);
  assert.deepEqual(texOf(render("\\\\[x\\\\] \\\\[y\\\\]")), ["x", "y"]);
  // (a block still takes one equation on its own line, and one spread over lines)
  assert.deepEqual(texOf(render("$$a$$\n\n$$\nb\n$$")), ["a", "b"]);
  assert.match(render("$$a$$"), /^<div class="math display" data-tex="a">/);
  assert.deepEqual(texOf(render("\\\\[a \\\\\\\\[2pt] b\\\\]")), ["a \\\\\\\\[2pt] b"]);
});
test("markdown: an escaped dollar in a display equation is part of it", () => {
  // (each: the equations, and the text left outside them)
  for (const [src, tex, text] of [
    ["$$\\$$$", ["\\$"], ""],
    ["$$\\$$$ $$y$$", ["\\$", "y"], ""],
    ["a $$\\$$$ b", ["\\$"], "a  b"],
    ["$$5\\$ + 3\\$$$ $$y$$", ["5\\$ + 3\\$", "y"], ""],
    ["$$\\$\\$$$", ["\\$\\$"], ""],
    // (a row break is no escape of the dollar after it)
    ["$$a\\\\$$ $$b$$", ["a\\\\", "b"], ""],
    // (no other closing: the "$$" after the backslash closes, the backslash not part of the TeX, in its own paragraph)
    ["$$a\\$$", ["a"], ""],
    ["$$a\\$$\n\ntext\n\n$$b$$", ["a", "b"], "text"],
    ["$$a\\$$\n\ntext\n\n$$\nb\n$$", ["a", "b"], "text"],
    ["$$\\$", [], "$$$"],
  ] as [string, string[], string][]) {
    const h = render(src);
    assert.deepEqual([texOf(h), textOf(h)], [tex, text], src);
  }
});
test("markdown: four dollars in a row are text, and don't take the next equation; an empty equation has a space in it", () => {
  for (const [src, tex, text] of [
    ["$$$$ $$y$$", ["y"], "$$$$"],
    ["$$$$", [], "$$$$"], ["price ($$$$)", [], "price ($$$$)"], ["$$$$$ or $$$$$$", [], "$$$$$ or $$$$$$"],
    ["a $$$$ b $$y$$", ["y"], "a $$$$ b"],
    ["$$$$ $$$$ $$z$$", ["z"], "$$$$ $$$$"],
    ["$$$$\n\ntext\n\n$$$$", [], "$$$$\ntext\n$$$$"],
    ["$$ $$ $$y$$", ["", "y"], ""],
  ] as [string, string[], string][]) {
    const h = render(src);
    assert.deepEqual([texOf(h), textOf(h)], [tex, text], src);
  }
});

const BASE = "https://sagebrush.example/dir/page";
const hrefOf = (h: string) => { let found: string | null = null; const walk = (n: any) => { if (n.tagName === "a") found = n.attrs.find((x: any) => x.name === "href")?.value ?? null; (n.childNodes ?? []).forEach(walk); }; walk(parseFragment(h)); return found; };
test("markdown: a link's address is read as a browser reads an attribute value", () => {
  assert.equal(hrefOf(render("[x](#a&amp;b)")), "#a&b");
  // (once: a reference to a reference is its text)
  assert.equal(hrefOf(render("[x](a&amp;amp;b)")), "a&amp;b");
  assert.equal(hrefOf(render("[x](a?b=1&copy=2)")), "a?b=1&copy=2");
  assert.equal(hrefOf(safeHtml('<a href="a?b=1&copy=2&eacute;">x</a>')), "a?b=1&copy=2%C3%A9");
  // (a reference spelling a scheme is read before the check, so it's refused)
  for (const u of ["&#106;avascript:alert(1)", "javascript&colon;alert(1)", "java&Tab;script:alert(1)", "java&NewLine;script:alert(1)", "java&#0;script:alert(1)", "&#1;javascript:alert(1)",
    "&nbsp;javascript:alert(1)", "java%73cript:alert(1)", "&#100;ata:text/html,x", "vbscript:x", "file:///etc/passwd", "a:b", "é:x", "https:javascript:alert(1)"]) {
    assert.equal(hrefOf(render(`[x](${u})`)), null, u);
    assert.equal(hrefOf(safeHtml(`<a href="${u}">x</a>`)), null, u);
  }
});
test("markdown: a relative link keeps its file's name, whatever is in it", () => {
  for (const [md, want] of [
    ["é", "%C3%A9"], ["données/é.ipynb", "donn%C3%A9es/%C3%A9.ipynb"], ["#é", "#%C3%A9"],
    ["notes&#32;2026.ipynb", "notes%202026.ipynb"], ["<notes 2026.ipynb>", "notes%202026.ipynb"], ["#a&#32;b", "#a%20b"],
    ["https://x.example/a&#32;b", "https://x.example/a%20b"],
    ["l'été.ipynb", "l'%C3%A9t%C3%A9.ipynb"], ["例(1).ipynb", "%E4%BE%8B(1).ipynb"], ["C++入門.ipynb", "C++%E5%85%A5%E9%96%80.ipynb"],
    ["R&amp;D.ipynb", "R&D.ipynb"], ["R&D.ipynb", "R&D.ipynb"], ["😀.ipynb", "%F0%9F%98%80.ipynb"], ["&#xD800;x", "%EF%BF%BDx"],
    ["100%.ipynb", "100%.ipynb"], ["a%20b.ipynb", "a%20b.ipynb"], ["%2F%2Fevil.example", "%2F%2Fevil.example"],
    // (a backslash in a path is the slash a browser reads it as; not in a query or a fragment)
    ["docs/a&#92;b.html", "docs/a/b.html"], ["docs\\a.html", "docs/a.html"], ["..&#92;a&#92;b?c&#92;d#e&#92;f", "../a/b?c\\d#e\\f"], ["a&#92;b:c", "a/b:c"],
    // (the spaces at the ends of a name in <...> are its own; around an address on another site they aren't)
    ["< a b >", "%20a%20b%20"], ["<a >", "a%20"], ["<  a>", "%20%20a"], ["&#32;a&#32;", "%20a%20"], ["< >", "%20"], ["< https://x.example/a >", "https://x.example/a"], ["< mailto:a@x.example>", "mailto:a@x.example"],
  ]) assert.equal(hrefOf(render(`[x](${md})`)), want, md);
  assert.equal(hrefOf(render("[x][r]\n\n[r]: notes&#32;2026.ipynb")), "notes%202026.ipynb");
  assert.equal(hrefOf(render("[x][r]\n\n[r]: < a b >")), "%20a%20b%20");
  for (const u of ["< javascript:alert(1)>", "< //evil.example>", "< &#92;&#92;evil.example >", "< a:b>"]) assert.equal(hrefOf(render(`[x](${u})`)), null, u);
  assert.equal(hrefOf(safeHtml('<a href="é">x</a>')), "%C3%A9");
  // (an attribute's: a backslash is a slash, and a browser drops the spaces at its ends)
  assert.equal(hrefOf(safeHtml('<a href="docs/a&#92;b.html">x</a>')), "docs/a/b.html");
  assert.equal(hrefOf(safeHtml('<a href=" a b ">x</a>')), "a%20b");
  assert.equal(hrefOf(safeHtml('<a href="notes 2026.ipynb">x</a>')), "notes%202026.ipynb");
});
test("safe links: an address starting with two slashes is refused however they're written", () => {
  const slash = ["/", "\\", "&#47;", "&#92;", "&sol;", "&bsol;"], gap = ["", "&#9;", "&#10;", "&Tab;"], lead = ["", "&#32;", "&#1;", "&#9;"];
  for (const l of lead) for (const a of slash) for (const g of gap) for (const b of slash) for (const rest of ["", "evil.example"]) {
    const u = l + a + g + b + rest;
    assert.equal(hrefOf(safeHtml(`<a href="${u}">x</a>`)), null, u);
    // (Markdown reads a backslash before punctuation as an escape: "\/" is "/")
    if (!/\\/.test(u)) assert.equal(hrefOf(render(`[x](${u})`)), null, u);
  }
  assert.equal(safeLink("/a"), "/a");
  assert.equal(safeLink("\\a"), null);
});
test("safe links: what is kept is what the browser reads, on this site or http(s) or mailto", () => {
  // (random addresses of pieces that matter to a URL parser. Kept: printable ASCII with no space, so nothing for the
  //  browser to drop; the same URL as the browser makes of the address as it came, its backslashes and the spaces at its
  //  ends included; and one with no scheme stays on this site. As a Markdown link, the spaces at the ends are kept)
  let seed = 9161;
  // (mulberry32: the last digits of a linear congruential one repeat the same few hundred addresses)
  const rnd = (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
  const parts = ["/", "\\", ":", "#", "?", "&", "%", "%2F", "%5C", "%3A", "@", ".", "..", " ", "\t", "\n", "\r", "\0", "\x01", "\x7f", "\x85", "\u00a0", "\ufeff", "\u2028", "\ud800", "😀", "é", "a", "x.example", "java", "script", "javascript:", "data:", "https:", "HTTP://", "mailto:", "(", "'", '"', "<", ">", "[", "]", "|", "\u017f", "\u212a", "&#58;", "&colon;"];
  const parse = (u: string) => { try { return new URL(u, BASE); } catch { return null; } };
  let kept = 0, slashed = 0, edged = 0;
  for (let i = 0; i < 40000; i++) {
    const u = Array.from({ length: 1 + rnd(6) }, () => parts[rnd(parts.length)]).join("");
    const href = safeLink(u), named = markdownLink(u);
    if (named !== null) {
      const whole = u.replace(/^ +| +$/g, (r) => "%20".repeat(r.length)), site = !/^(?:https?|mailto):/i.test(named);
      assert.match(named, /^[\x21-\x7e]+$/, JSON.stringify([u, named]));
      if (site) { edged += +(whole !== u); assert.equal(new URL(named, BASE).href, parse(whole)?.href, JSON.stringify([u, named])); assert.equal(new URL(named, BASE).origin, new URL(BASE).origin, JSON.stringify([u, named])); }
      else assert.equal(named, href, JSON.stringify(u));
    }
    if (href === null) continue;
    kept++;
    slashed += +(u.includes("\\") && !/[?#].*\\/s.test(u));
    const say = JSON.stringify([u, href]);
    assert.match(href, /^[\x21-\x7e]+$/, say);
    const got = parse(href), plain = /^(?:https?|mailto):/i.test(href);
    if (!plain) assert.ok(got && got.origin === new URL(BASE).origin, say);
    else if (got) assert.ok(["http:", "https:", "mailto:"].includes(got.protocol), say);
    assert.equal(got?.protocol === "mailto:" ? got.protocol : got?.href, got?.protocol === "mailto:" ? parse(u)?.protocol : parse(u)?.href, say);
    // (written out and read again by an HTML parser: the same address)
    assert.equal(hrefOf(safeHtml(`<a href="${u.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}">x</a>`)), href, say);
  }
  assert.ok(kept > 5000 && slashed > 300 && edged > 300, String([kept, slashed, edged]));
});
test("Markdown: text after inline code goes through the same path as other text", () => {
  for (const [src, html] of [
    ['<code><b "">x', '<p><code>&lt;b &quot;&quot;&gt;x</p>\n'],
    ['<kbd>a < b &lt; c &amp; d & e', '<p><kbd>a &lt; b &lt; c &amp; d &amp; e</p>\n'],
    ["<code>a **b** \"c\"</code> 'd'", "<p><code>a <strong>b</strong> &quot;c&quot;</code> &#39;d&#39;</p>\n"],
    ["a < b &lt; c & \"d\"", "<p>a &lt; b &lt; c &amp; &quot;d&quot;</p>\n"],
  ]) assert.equal(render(src!), html);
});

test("Markdown: a heading keeps the no-break spaces around its text, as CommonMark says (#22997)", () => {
  for (const [src, html] of [
    ["# \u00a0spaced\u00a0", "<h1>\u00a0spaced\u00a0</h1>\n"],
    ["#  \t a \t ", "<h1>a</h1>\n"],
    ["## \u00a0*a* ##", "<h2>\u00a0<em>a</em></h2>\n"],
    ["# \u2003", "<h1>\u2003</h1>\n"],
    ["#", "<h1></h1>\n"],
    ["# #", "<h1></h1>\n"],
    ["# a \\#", "<h1>a #</h1>\n"],
    ["# a \u00a0 ##  ", "<h1>a \u00a0</h1>\n"],
    ["# a\u00a0#", "<h1>a\u00a0#</h1>\n"],
    ["# \ufeff#", "<h1>\ufeff#</h1>\n"],
    ["# a\v#", "<h1>a\v#</h1>\n"],
    ["# a\f##", "<h1>a\f##</h1>\n"],
    ["# a \t# \v", "<h1>a</h1>\n"],
    ["\u00a0**T**\u00a0\n===", "<h1>\u00a0<strong>T</strong>\u00a0</h1>\n"],
    [" T \nu\u00a0\n---", "<h2>T\nu\u00a0</h2>\n"],
    ["> # \u00a0q", "<blockquote>\n<h1>\u00a0q</h1>\n</blockquote>\n"],
    ["# \u00a0[r]\n\n[r]: https://example.org/", '<h1>\u00a0<a href="https://example.org/" target="_blank" rel="noopener noreferrer">r</a></h1>\n'],
  ]) assert.equal(render(src!), html);
  // (for nbconvert's ids, its own rule for closing #s, which takes a no-break space for a space)
  for (const [src, text] of [
    ["# a\u00a0 ##", "a"], ["# a ##\u00a0", "a"], ["# a\u00a0#", "a"], ["# \u00a0a\v#", "\u00a0a"], ["# \u00a0 #", ""], ["# \u00a0a\u00a0", "\u00a0a\u00a0"], ["# a\ufeff#", "a\ufeff#"], ["# a#", "a#"],
  ]) assert.equal(render(src!, { headingIds: true }), `<h1>${text}</h1>\n`);
});

test("Markdown: headings at a list's end, underlined over several lines, or with U+2028 or a tab, as CommonMark says (#23311)", () => {
  for (const [src, html] of [
    // (the last line of a list: its no-break space is the heading's, or the text's)
    ["- # \u00a0title\u00a0", "<ul>\n<li><h1>\u00a0title\u00a0</h1>\n</li>\n</ul>\n"],
    ["- x\n- # t\u00a0 \nafter", "<ul>\n<li>x</li>\n<li><h1>t\u00a0</h1>\n</li>\n</ul>\n<p>after</p>\n"],
    ["1. - a\u00a0\n\nb", "<ol>\n<li><ul>\n<li>a\u00a0</li>\n</ul>\n</li>\n</ol>\n<p>b</p>\n"],
    ["- [x] a\u2003", '<ul>\n<li><input checked="" disabled="" type="checkbox"> a\u2003</li>\n</ul>\n'],
    ["- a\n  \u00a0", "<ul>\n<li>a\n\u00a0</li>\n</ul>\n"],
    ["- \u00a0\n- x", "<ul>\n<li>\u00a0</li>\n<li>x</li>\n</ul>\n"],
    ["- ```\n  x\u00a0", '<ul>\n<li><pre class="code"><code>x\u00a0</code></pre>\n</li>\n</ul>\n'],
    ["> - a\u00a0\n\nb", "<blockquote>\n<ul>\n<li>a\u00a0</li>\n</ul>\n</blockquote>\n<p>b</p>\n"],
    // (what an underlined heading's lines begin with; two spaces at the end of one are a line break)
    ["a\n  b\n\t c\n---", "<h2>a\nb\nc</h2>\n"],
    ["a  \n  b\n===", "<h1>a<br>b</h1>\n"],
    ["s \n  t\n---", "<h2>s\nt</h2>\n"],
    ["`a\n  b`\n===", "<h1><code>a   b</code></h1>\n"],
    ["a *b \n  c* [d\n e](#u)\n===", '<h1>a <em>b\nc</em> <a href="#u">d\ne</a></h1>\n'],
    ["T\n===\t", "<h1>T</h1>\n"],
    ["T\n--- \t \n\nb", "<h2>T</h2>\n<p>b</p>\n"],
    ["> T\n===\t", "<blockquote>\n<p>T\n===\t</p>\n</blockquote>\n"],
    ["T\n===\u00a0", "<p>T\n===\u00a0</p>\n"],
    ["# T\u2028", "<h1>T\u2028</h1>\n"],
    ["#\u2028T", "<p>#\u2028T</p>\n"],
    // (in a list item, read as before)
    ["- a\u2028b\n===", "<ul>\n<li>a\u2028b\n===</li>\n</ul>\n"],
    // (a table's rows are rows with a no-break space after them)
    ["| a |\u00a0\n|--|\n| b |\u00a0", "<table>\n<thead>\n<tr>\n<th>a</th>\n</tr>\n</thead>\n<tbody><tr>\n<td>b</td>\n</tr>\n</tbody></table>\n"],
    ["# a\u2029b\nc", "<h1>a\u2029b</h1>\n<p>c</p>\n"],
    ["a\u2028b\n===", "<h1>a\u2028b</h1>\n"],
    ["a\n\u00a0\n===", "<h1>a\n\u00a0</h1>\n"],
    ["a\n \t\n===", "<p>a</p>\n<p>===</p>\n"],
  ]) assert.equal(render(src!), html);
  // (in nbconvert's ids a line break is a line end, and what white space of Python's follows a line end goes)
  for (const [src, text] of [
    ["A  \nB\n===", "A\nB"], ["A\\\nB\n===", "A\nB"], ["c\n\u00a0\n===", "c\n"], ["x  \n\u00a0y\n===", "x\ny"], ["s \n  t\n===", "s\nt"], ["`a\n  b`\n===", "<code>a   b</code>"],
  ]) assert.equal(render(src!, { headingIds: true }), `<h1>${text}</h1>\n`);
  // (nested as deep as without the no-break space)
  assert.equal(render("- ".repeat(300) + "a\u00a0").split("<li>").length, 301);
});

test("Markdown: the mark after a line's last no-break space is never a character of the page's own", () => {
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String.fromCharCode(from + i)).join("");
  const privateUse = range(0xe000, 0xf8ff), list = "- a\u00a0\n", link = "[a](https://example.org/ 't data-z=1 u')\n\n";
  const shownLink = '<p><a href="https://example.org/" title="t data-z=1 u" target="_blank" rel="noopener noreferrer">a</a></p>\n';
  // (one left: that one; none: the text without marks, all of it shown)
  assert.equal(render(`${privateUse.slice(0, -1)}\n\n${link}${list}`), `<p>${privateUse.slice(0, -1)}</p>\n${shownLink}<ul>\n<li>a\u00a0</li>\n</ul>\n`);
  assert.equal(render(`${privateUse}\n\n${link}${list}`), `<p>${privateUse}</p>\n${shownLink}<ul>\n<li>a</li>\n</ul>\n<p>\u00a0</p>\n`);
  // (every character from there on, and round to those before the quotation mark, which the text doesn't have)
  const html = render(`${range(0xe000, 0xffff)}${range(0, 0x21)}\n\n${link}${list}`);
  assert.ok(html.includes(shownLink));
  assert.deepEqual(problems(html), []);
  // (every code unit there is)
  assert.ok(render(`${range(0, 0xffff)}\n\n${link}${list}`).includes("data-z=1"));
});
