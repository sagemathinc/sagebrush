import test from "node:test";
import assert from "node:assert/strict";
import { parseFragment } from "parse5";
import { safeHtml } from "../web/safe-html";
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

// Codex audit B1841's P1s (against JupyterLab's rendering): two display equations on one line stay two; a character
// reference in a link's address is read as the browser reads it; a relative name outside ASCII stays a link
test("markdown: two display equations on one line are two equations", () => {
  const tex = (h: string) => [...h.matchAll(/data-tex="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(tex(render("$$x%$$ $$y$$")), ["x%", "y"]);
  assert.deepEqual(tex(render("$$x$$ $$y$$")), ["x", "y"]);
  // (a block still takes one equation on its own line, and one spread over lines)
  assert.deepEqual(tex(render("$$a$$\n\n$$\nb\n$$")), ["a", "b"]);
  assert.match(render("$$a$$"), /^<div class="math display" data-tex="a">/);
});
test("markdown: a link's address is read as a browser reads an attribute value", () => {
  const href = (h: string) => { const a = (parseFragment(h) as any).childNodes[0]?.childNodes?.find((n: any) => n.tagName === "a"); return a?.attrs.find((x: any) => x.name === "href")?.value ?? null; };
  assert.equal(href(render("[x](#a&amp;b)")), "#a&b");
  // (a reference spelling a scheme is read before the check, so it's refused)
  assert.equal(href(render("[x](&#106;avascript:alert(1))")), null);
  assert.equal(href(render("[x](javascript&colon;alert(1))")), null);
});
test("markdown: a relative name outside ASCII stays a link, percent-encoded", () => {
  const href = (h: string) => /href="([^"]*)"/.exec(h)?.[1] ?? null;
  assert.equal(href(render("[x](é)")), "%C3%A9");
  assert.equal(href(render("[x](données/é.ipynb)")), "donn%C3%A9es/%C3%A9.ipynb");
  assert.equal(href(render("[x](#é)")), "#%C3%A9");
  // (a percent-encoding is never a scheme: refused if it hides one, a relative name otherwise)
  assert.equal(href(render("[x](java%73cript:alert(1))")), null);
  assert.equal(href(render("[x](%2F%2Fevil.example)")), "%2F%2Fevil.example");
});
