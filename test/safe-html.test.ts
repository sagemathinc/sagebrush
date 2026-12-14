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
  // (colspan, rowspan, span and <font size> by the same rules, a browser clamping them; size keeps its sign: "+1" is relative)
  assert.equal(safeHtml('<table><tr><td colspan="+02" rowspan=" 0100000">a</td><td colspan="-3" rowspan="2147483648">b</td></tr></table>'),
    '<table><tr><td colspan="2" rowspan="100000">a</td><td colspan="-3">b</td></tr></table>');
  assert.equal(safeHtml('<font size="+1">a</font><font size="-02">b</font><font size="-0">c</font><font size="5px">d</font><font size="big">e</font>'),
    '<font size="+1">a</font><font size="-2">b</font><font size="-0">c</font><font size="5">d</font><font>e</font>');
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
  // (list numbers: any signed 32-bit integer, as JupyterLab keeps them)
  assert.equal(safeHtml('<ol start="2147483647"><li>x</li><li value="-2147483648">y</li></ol>'), '<ol start="2147483647"><li>x</li><li value="-2147483648">y</li></ol>');
  assert.equal(safeHtml('<ol start="10000"><li>x</li></ol>'), '<ol start="10000"><li>x</li></ol>');
  assert.equal(safeHtml('<ol start="2147483648"><li>x</li><li value="-2147483649">y</li></ol>'), "<ol><li>x</li><li>y</li></ol>");
  // (remote images: kept for what a person wrote, not for what code made)
  assert.equal(safeHtml('<img src="https://x.example/i.png">'), '<img src="https://x.example/i.png">');
  assert.equal(safeHtml('<img src="https://x.example/i.png">', { remote: false }), "");
  assert.equal(render("![a](https://x.example/i.png)", { remote: false }), "<p>a</p>\n");
  // (the Lab notebooks' Markdown: colored text renders, not as source)
  assert.equal(render('<span style="color:green">**Answer**</span>'), '<p><span style="color: green"><strong>Answer</strong></span></p>\n');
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
