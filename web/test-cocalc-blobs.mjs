// ci: checks.3 order=156 runner=bun
// A CoCalc notebook's pasted pictures (plan v3.24 §7, sagebrush#4192): `/blobs/<name>?uuid=<uuid>` in a Markdown cell,
// as Markdown or as HTML. On the per-project entry inside cocalc.ai (cocalcBlobs: CoCalc's origin), shown from
// CoCalc's site with no credentials (crossorigin="anonymous") and no referrer, at once (not a "load picture" button:
// it's the course's own picture); on any other page, a placeholder naming CoCalc, nothing fetched. Only that exact
// form is one: another path, a malformed uuid or more parameters are ordinary addresses, which a relative picture
// never is (not shown). And the notebook passes its host's cocalcBlobs to both of a Markdown cell's renders.
//   bun web/test-cocalc-blobs.mjs
import { readFileSync } from "node:fs";
import { cocalcBlobUrl, safeHtml } from "./safe-html.ts";
import { render } from "./markdown.ts";

let n = 0;
const fails = [];
const ok = (c, what) => { n++; if (!c) { fails.push(what); console.log("FAIL " + what); } else console.log("ok   " + what); };
const U = "0f8a2c3e-1b2d-4e5f-8a9b-0c1d2e3f4a5b";
const CC = "https://cocalc.ai";
const entry = { cocalcBlobs: CC, remote: "click" };
const imgs = (html) => [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);

// on the entry
{
  const h = render(`![the plot](/blobs/paste-0.5.png?uuid=${U})`, entry);
  ok(imgs(h).length === 1 && imgs(h)[0].includes(`src="${CC}/blobs/paste-0.5.png?uuid=${U}"`), "Markdown: shown from CoCalc's site");
  ok(/crossorigin="anonymous"/.test(h) && /referrerpolicy="no-referrer"/.test(h) && /alt="the plot"/.test(h), "…without credentials or a referrer, its alt text kept");
  ok(!/remote-picture/.test(h), "…at once, not behind a load-picture button (remote: click)");
}
{
  const h = safeHtml(`<img src="/blobs/a.png?uuid=${U}" width="300" alt='a "q"' onerror="alert(1)">`, entry);
  ok(imgs(h).length === 1 && imgs(h)[0].includes(`src="${CC}/blobs/a.png?uuid=${U}"`) && /width="300"/.test(h), "HTML <img>: shown from CoCalc's site, its width kept");
  ok(!/onerror/i.test(h) && /alt="a &quot;q&quot;"/.test(h) && (h.match(/ alt=/g) ?? []).length === 1, "…no handler, the alt text escaped, once");
}
for (const [what, h] of [["HTML &#47;", safeHtml(`<img src="&#47;blobs&#47;a.png?uuid=${U}" alt="plot">`, entry)], ["HTML &sol;", safeHtml(`<img src="&sol;blobs&sol;a.png?uuid=${U}" alt="plot">`, entry)], ["Markdown &#47;", render(`![plot](&#47;blobs&#47;a.png?uuid=${U})`, entry)], ["Markdown &sol;", render(`![plot](&sol;blobs&sol;a.png?uuid=${U})`, entry)]])
  ok(imgs(h).length === 1 && imgs(h)[0].includes(`src="${CC}/blobs/a.png?uuid=${U}"`), `an entity-written address (${what}) is seen as what it is: the picture`);
for (const [what, h] of [["HTML &sol;", safeHtml(`<img src="&sol;blobs&sol;a.png?uuid=${U}" alt="plot">`, {})], ["Markdown &#47;", render(`![plot](&#47;blobs&#47;a.png?uuid=${U})`, {})]])
  ok(imgs(h).length === 0 && /class="cocalc-blob"/.test(h), `…and off the entry (${what}): the placeholder`);
ok(cocalcBlobUrl(`/blobs/a.png?uuid=${U}`, CC) === `${CC}/blobs/a.png?uuid=${U}`, "the uuid as written (lower case)");
ok(render(`![t](/blobs/a.png?uuid=${U} "a title")`, entry).includes('title="a title"'), "a Markdown title kept");

// elsewhere: a placeholder, nothing fetched
for (const [what, o] of [["no cocalcBlobs", { remote: "click" }], ["cocalcBlobs null", { cocalcBlobs: null }], ["an http: origin", { cocalcBlobs: "http://cocalc.ai" }], ["a javascript: origin", { cocalcBlobs: "javascript:alert(1)//" }], ["an origin with a path", { cocalcBlobs: "https://cocalc.ai/x" }]]) {
  const h = render(`![p](/blobs/a.png?uuid=${U})`, o) + safeHtml(`<img src="/blobs/a.png?uuid=${U}" alt="p">`, o);
  ok(imgs(h).length === 0 && (h.match(/class="cocalc-blob"/g) ?? []).length === 2 && !/blobs\//.test(h.replace(/title="[^"]*"/g, "")), `${what}: a placeholder, no picture, no address`);
}

// the placeholder's alt text is the notebook's (remote) text: escaped, never markup (TESTS review at e415c7b6)
for (const [what, h] of [["HTML", safeHtml(`<img src="/blobs/a.png?uuid=${U}" alt="&lt;img src=x onerror=alert(1)&gt;">`, {})], ["Markdown", render(`![<img src=x onerror=alert(1)>](/blobs/a.png?uuid=${U})`, {})]])
  ok(!/<img/i.test(h) && !/onerror/i.test(h.replace(/&lt;[^]*?&gt;/g, "")) && h.includes("[picture in CoCalc: &lt;img src=x onerror=alert(1)&gt;]"), `${what}: markup in the alt text is the placeholder's text, escaped, not markup: ${h}`);

// not one of CoCalc's pictures: ordinary handling (a relative picture is never shown)
for (const src of [`/BLOBS/a.png?uuid=${U}`, `/blobs/a.png?UUID=${U}`, `/blobs/a.png?uuid=${U.toUpperCase()}`, `/blobs/..?uuid=${U}`, `/blobs/.?uuid=${U}`, `/blobs/...?uuid=${U}`, `/blobs/../x.png?uuid=${U}`, `/blobs/a/b.png?uuid=${U}`, "/blobs/a.png?uuid=not-a-uuid", `/blobs/a.png?uuid=${U}&x=1`, `/blobs/a.png?x=1&uuid=${U}`, `/blobs/a.png#uuid=${U}`, `//evil.example/blobs/a.png?uuid=${U}`, `https://evil.example/blobs/a.png?uuid=${U}`]) {
  const h = render(`![q](${src})`, entry) + safeHtml(`<img src="${src}" alt="q">`, entry);
  ok(!h.includes(CC) && !/class="cocalc-blob"/.test(h), `not CoCalc's form, nothing from CoCalc: ${src}`);
}

// #5398 item 4: a URL-encoded name (`My%20plot.png`) is one, its escapes read once and written again as
// encodeURIComponent writes them; an escape that makes a name only dots, or puts a `/`, `\` or control character in
// it, or isn't UTF-8, or is malformed, is not one (ordinary handling, as master)
for (const [name, want] of [["My%20plot.png", "My%20plot.png"], ["my%20plot%2epng", "my%20plot.png"], ["%E4%b8%ad.png", "%E4%B8%AD.png"], ["a%25b.png", "a%25b.png"], ["a%3Fb%23c.png", "a%3Fb%23c.png"], ["%2E.png", "..png"], ["%20".repeat(200), "%20".repeat(200)]]) {
  for (const [what, h] of [["Markdown", render(`![plot](/blobs/${name}?uuid=${U})`, entry)], ["HTML", safeHtml(`<img src="/blobs/${name}?uuid=${U}" alt="plot">`, entry)]])
    ok(imgs(h).length === 1 && imgs(h)[0].includes(`src="${CC}/blobs/${want}?uuid=${U}"`), `${what} /blobs/${name.slice(0, 40)}: the picture ${want.slice(0, 40)} from CoCalc's site`);
  ok(/class="cocalc-blob"/.test(render(`![plot](/blobs/${name}?uuid=${U})`, {})), `…and off the entry: the placeholder (${name.slice(0, 40)})`);
}
for (const name of ["%2E%2E", ".%2e", "%2E", "%2e%2E%2e", "a%2Fb.png", "%2F", "a%5Cb.png", "a%00.png", "a%0A.png", "a%7F.png", "a%2.png", "a%zz.png", "a%.png", "%ED%A0%80.png", "%FF.png", "%C3.png", "%20".repeat(201)]) {
  const h = render(`![q](/blobs/${name}?uuid=${U})`, entry) + safeHtml(`<img src="/blobs/${name}?uuid=${U}" alt="q">`, entry);
  ok(!h.includes(CC) && !/class="cocalc-blob"/.test(h), `not CoCalc's form, nothing from CoCalc: /blobs/${name.slice(0, 40)}`);
}
// (Codex review round 1) a name as encodeURIComponent writes it keeps its unescaped `!~*'()`: one, the same address;
// and a C1 control (U+0080–U+009F, Unicode's Cc like C0 and DEL) decoded into the name makes it not one
for (const name of ["my~plot%20v2.png", "plot(1)%20v2.png", "it's!*.png", "a%7Eb.png"]) {
  const want = encodeURIComponent(decodeURIComponent(name));
  for (const [what, h] of [["Markdown", render(`![plot](/blobs/${name}?uuid=${U})`, entry)], ["HTML", safeHtml(`<img src="/blobs/${name}?uuid=${U}" alt="plot">`, entry)]])
    ok(imgs(h).length === 1 && imgs(h)[0].includes(`src="${CC}/blobs/${want}?uuid=${U}"`), `${what} /blobs/${name}: the picture ${want} from CoCalc's site`);
  ok(/class="cocalc-blob"/.test(render(`![plot](/blobs/${name}?uuid=${U})`, {})) && /class="cocalc-blob"/.test(safeHtml(`<img src="/blobs/${name}?uuid=${U}" alt="plot">`, {})), `…and off the entry: the placeholder (${name})`);
}
for (const name of ["a%C2%80.png", "a%C2%85.png", "a%C2%9F.png"]) {
  const h = render(`![q](/blobs/${name}?uuid=${U})`, entry) + safeHtml(`<img src="/blobs/${name}?uuid=${U}" alt="q">`, entry);
  ok(!h.includes(CC) && !/class="cocalc-blob"/.test(h), `a C1 control in the name, not CoCalc's form, nothing from CoCalc: /blobs/${name}`);
}
ok(cocalcBlobUrl(`/blobs/a%C2%A0.png?uuid=${U}`, CC) === `${CC}/blobs/a%C2%A0.png?uuid=${U}`, "…a no-break space (U+00A0, just past C1) is one");
ok(cocalcBlobUrl(`/blobs/a%2E%2E?uuid=${U}`, CC) === `${CC}/blobs/a..?uuid=${U}` && cocalcBlobUrl(`/blobs/%2E%2E?uuid=${U}`, CC) === null, "a name with dots and more is one; only dots, however written, is not");

// read as the browser reads an attribute value (the HTML spec's decoding), and nothing more: the final review's rows
{
  const h = safeHtml('<a href="/report?year=2026&period=monthly">report</a>', entry);
  ok(h.includes('href="/report?year=2026&amp;period=monthly"'), `a link's &period without a semicolon, before =: left as written (as master): ${h}`);
  ok(render('[r](/report?year=2026&period=monthly)', entry).includes("year=2026&amp;period=monthly"), "…and in a Markdown link");
}
for (const [what, h] of [["Markdown", render(`![plot](/blobs&sol1.png?uuid=${U})`, entry)], ["HTML", safeHtml(`<img src="/blobs&sol1.png?uuid=${U}" alt="plot">`, entry)]])
  ok(imgs(h).length === 0 && !h.includes(CC) && !/class="cocalc-blob"/.test(h), `${what} /blobs&sol1.png (no semicolon, before a digit): not decoded, not CoCalc's form, no picture (as master)`);
for (const [what, h] of [["Markdown", render(`![plot](/blobs/my&UnderBar;plot.png?uuid=${U})`, entry)], ["HTML", safeHtml(`<img src="/blobs/my&UnderBar;plot.png?uuid=${U}" alt="plot">`, entry)]])
  ok(imgs(h).length === 1 && imgs(h)[0].includes(`src="${CC}/blobs/my_plot.png?uuid=${U}"`), `${what} &UnderBar; in the name: read as the browser does, the picture my_plot.png`);
for (const [what, h] of [["Markdown", render(`![plot](/blobs/my&UnderBar;plot.png?uuid=${U})`, {})], ["HTML", safeHtml(`<img src="/blobs/my&UnderBar;plot.png?uuid=${U}" alt="plot">`, {})]])
  ok(imgs(h).length === 0 && /class="cocalc-blob"/.test(h), `…and off the entry (${what}): the placeholder`);
// (the decoder the check uses is the spec's, from the entities package; the sanitizer's own decoding is master's, its
//  names in safe-markup.ts, the rules safe-html.ts shares with the LaTeX preview's last pass)
{
  const src = readFileSync(new URL("./safe-html.ts", import.meta.url), "utf8"), markup = readFileSync(new URL("./safe-markup.ts", import.meta.url), "utf8");
  ok(/import \{ decodeHTMLAttribute \} from "entities\/decode";/.test(src) && /decodeEntities[^\n]*from "\.\/safe-markup"/.test(src) && /colon: ":" \};/.test(markup), "web/safe-html.ts reads sources with entities' decodeHTMLAttribute; its own decoder's names as before (in safe-markup.ts)");
}
// #5398 item 2: CoCalc's site given as the page's own origin is never fetched from (crossorigin="anonymous" sends a
// same-origin request's cookies): a placeholder, as off the entry
{
  const had = Object.getOwnPropertyDescriptor(globalThis, "location"), hadOrigin = Object.getOwnPropertyDescriptor(globalThis, "origin");
  const at = (origin) => Object.defineProperty(globalThis, "location", { configurable: true, value: { origin } });
  const realm = (origin) => Object.defineProperty(globalThis, "origin", { configurable: true, value: origin });
  const pic = `/blobs/a.png?uuid=${U}`;
  at(CC);
  const own = cocalcBlobUrl(pic, CC), ownSpelled = cocalcBlobUrl(pic, "https://COCALC.ai:443");
  const h = render(`![p](${pic})`, entry);
  at("https://p-k1.sagebrushusercontent.com");
  const other = cocalcBlobUrl(pic, CC);
  at("null");
  const opaque = cocalcBlobUrl(pic, CC);
  // (Codex at 9db08993) the document's own origin decides, not its URL's: an about:blank or srcdoc frame of a page on
  // CoCalc's origin has that origin (self.origin) under an about: URL; a document sandboxed by its own CSP is opaque
  // ("null") under an https: URL
  at("null"); realm(CC);
  const inherited = cocalcBlobUrl(pic, CC);
  at(CC); realm("null");
  const sandboxed = cocalcBlobUrl(pic, CC);
  if (hadOrigin) Object.defineProperty(globalThis, "origin", hadOrigin); else delete globalThis.origin;
  if (had) Object.defineProperty(globalThis, "location", had); else delete globalThis.location;
  ok(inherited === null, "a frame that inherited CoCalc's origin (self.origin, under an about: URL): not fetched");
  ok(sandboxed === `${CC}/blobs/a.png?uuid=${U}`, "a document sandboxed to an opaque origin (self.origin \"null\") under CoCalc's URL: shown, as before this change");
  ok(cocalcBlobUrl(pic, "https://cocalc.ai:99999") === null, "a CoCalc site whose port is out of range: not used, never a throw");
  ok(own === null && ownSpelled === null, "cocalcBlobs equal to the page's own origin (also spelled with case or :443): not fetched");
  ok(imgs(h).length === 0 && /class="cocalc-blob"/.test(h), "…the Markdown picture is CoCalc's placeholder there");
  ok(other === `${CC}/blobs/a.png?uuid=${U}` && opaque === `${CC}/blobs/a.png?uuid=${U}`, "…and from another origin (the entry's page, or an opaque one) it is shown as before");
}
// #5398 item 3: the Markdown renderer's options take cocalcBlobs (typed callers: no TS2353)
{
  const src = readFileSync(new URL("./markdown.ts", import.meta.url), "utf8");
  const options = /export interface Options \{([\s\S]*?)\n\}/.exec(src)?.[1] ?? "";
  ok(/\n  cocalcBlobs\?: string \| null;/.test(options), "web/markdown.ts Options declares cocalcBlobs?: string | null");
}
// the notebook passes its host's cocalcBlobs to a Markdown cell's renders
{
  const src = readFileSync(new URL("./notebook/notebook.js", import.meta.url), "utf8");
  ok(/const cocalcBlobs = typeof opts\.cocalcBlobs === "string" \? opts\.cocalcBlobs : null;/.test(src), "web/notebook/notebook.js takes cocalcBlobs from its host's options, a string or nothing");
  ok((src.match(/remote: remotePictures\(\), cocalcBlobs, myst:/g) ?? []).length === 2, "…and both of a Markdown cell's renders pass it");
}
console.log(fails.length ? `${fails.length} of ${n} failed` : `${n}/${n} passed`);
process.exit(fails.length ? 1 : 0);
