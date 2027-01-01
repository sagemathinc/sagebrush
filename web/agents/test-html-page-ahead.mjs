// ci: web-hosts.1 order=83 runner=bun chrome
// An .html file shown as a page (web/page-frame/index.html), its scripts off: a browser makes some connections before the page
// they stand in is made, from the bare text and by simpler rules. So here is a link in every place where those rules and the
// page's own could differ: each combination of what is around it, what it stands in, how that is ended and how it's written,
// each with addresses of its own (127.x.y.z). Given as it is, the link before it must arrive (so each address is watched);
// through the frame neither that one nor the hidden one may, and the file is shown.
//   CHROME=google-chrome bun web/agents/test-html-page-ahead.mjs     (FRAME=<another index.html>: that one in its place)
import "../own-home.mjs";
import { createServer } from "node:http"; import { createServer as tcp } from "node:net";
import { readFileSync } from "node:fs"; import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { devtoolsPort, launchChrome } from "../test-port.mjs";
import { pageFrameMeta, pageFramePolicy } from "../csp-policy.mts";

const { ok, done } = check("html-page-ahead"), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify;
const made = readFileSync(process.env.FRAME ?? join(import.meta.dirname, "..", "page-frame", "index.html"), "utf8").replace("<!--SB:policy-->", `<meta http-equiv="Content-Security-Policy" content="${pageFrameMeta()}">`);
// (all in one copy of the frame page, under its policy: its own drawn(), and each file in a frame as it makes them there)
const mark = "  let taken = false;", table = made.replace(mark, `  window.drawn = drawn; window.go = async (list) => { const said = {}, at = []; await Promise.all(list.map(([id, clean, html]) => new Promise((r) => {
    const text = clean ? drawn(html, false) : html; if (text === null) { said[id] = "cannot"; return r(); }
    const f = document.createElement("iframe"); f.setAttribute("sandbox", ""); f.onload = () => { said[id] = "shown"; r(); }; f.srcdoc = text; document.body.append(f); at.push(f); })));
    window.over = () => { for (const f of at) f.remove(); return true; }; return said; };\n${mark}`);
ok(made.split(mark).length === 2 && /const drawn = \(html, scripts\)/.test(made), "the frame page has the parts that this test asks");

// ---- the combinations: [what is around, what it stands in, what is written there, how it's ended]
const AROUND = { plain: ["", ""], svg: ["<svg>", "</svg>"], math: ["<math>", "</math>"], "a template": ["<template>", "</template>"], "svg's foreignObject": ["<svg><foreignObject>", "</foreignObject></svg>"], "math's mtext": ["<math><mtext>", "</mtext></math>"] };
const OUTER = ["", "title", "desc", "textarea", "style", "script", "xmp", "noembed", "noframes", "noscript", "plaintext"];
const INNER = { style: (x) => [`<style>`, x], script: (x) => [`<script type="text/plain">`, x], xmp: (x) => [`<xmp>`, x], noembed: (x) => [`<noembed>`, x], noframes: (x) => [`<noframes>`, x], noscript: (x) => [`<noscript>`, x], comment: (x) => [`<!--`, x], textarea: (x) => [`<textarea>`, x], attribute: (x) => [`<p title='`, x], "a style's string": (x) => [`<style>p::after{content:'`, x], cdata: (x) => [`<![CDATA[`, x], title: (x) => [`<title>`, x] };
const END = { style: "</style>", script: "</script>", xmp: "</xmp>", noembed: "</noembed>", noframes: "</noframes>", noscript: "</noscript>", comment: "-->", textarea: "</textarea>", attribute: "'></p>", "a style's string": "'}</style>", cdata: "]]>", title: "</title>" };
const link = (at) => `<link rel="preconnect" href="http://${at}">`, close = (t) => (t ? `</${t}>` : "");
const rows = [];
for (const a in AROUND) for (const o of OUTER) for (const i in INNER) {
  const [x, y] = AROUND[a], open = x + (o ? `<${o}>` : "") + INNER[i]("")[0];
  rows.push({ name: `${a}, ${o || "nothing"}, ${i}, the outer ended first`, f: (at) => `${open}${close(o)}${y}${link(at)}${END[i]}` });
  rows.push({ name: `${a}, ${o || "nothing"}, ${i}, both ended first`, f: (at) => `${open}${close(o)}${link(at)}${END[i]}${close(o)}${y}` });
  rows.push({ name: `${a}, ${o || "nothing"}, ${i}, ended after it`, f: (at) => `${open}${link(at)}${END[i]}${close(o)}${y}` });
}
// (written otherwise)
for (const [n, l] of Object.entries({ "in capitals": (at) => `<LINK REL=PRECONNECT HREF=http://${at}>`, "with a slash": (at) => `<link/rel=preconnect/href="http://${at}"/>`, "a name looked up and joined": (at) => `<link rel="dns-prefetch preconnect" href="//${at}">`, "a base before it": (at) => `<base href="http://${at}"><link rel=preconnect href="/">` })) for (const i in INNER)
  rows.push({ name: `svg, title, ${i}, ${n}`, f: (at) => `<svg><title>${INNER[i]("")[0]}</title></svg>${l(at)}${END[i]}` }, { name: `an attribute of the html, ${i}, ${n}`, f: (at) => `<html data-x='"><svg><title>${INNER[i]("")[0].replaceAll("'", "")}</title></svg>${l(at)}'>` });
rows.forEach((r, i) => { r.at = i + 1; });
/** kind 1: given as it is, the link before it; 2: the hidden one there; 3, 4: the same two through the frame */
const address = (r, kind) => `127.${kind}.${r.at >> 8}.${r.at & 255}`;

const came = new Set(), counter = tcp((c) => { came.add(c.localAddress.replace("::ffff:", "")); c.on("error", () => {}); c.destroy(); });
await new Promise((r) => counter.listen(0, "0.0.0.0", r)); const P = counter.address().port;
const text = (r, k) => `<!doctype html><head>${link(`${address(r, k)}:${P}`)}</head><body>${r.f(`${address(r, k + 1)}:${P}`)}<p>end`;

const site = createServer((q, a) => { a.setHeader("content-type", "text/html; charset=utf-8"); a.setHeader("content-security-policy", pageFramePolicy()); a.setHeader("x-dns-prefetch-control", "off"); a.end(table); });
await new Promise((r) => site.listen(0, "127.0.0.1", r)); const S = `http://127.0.0.1:${site.address().port}`;
const { chrome: child, profile, close: shut } = launchChrome("sb-html-ahead-", ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0", "about:blank"]);
try {
  const found = await devtoolsPort(profile, undefined, { child }), port = typeof found === "object" ? found.port : found;
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(S + "/")}`, { method: "PUT" })).json(), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let n = 0; const w = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); w.get(d.id)?.(d); w.delete(d.id); };
  const ev = async (expression) => { const d = await new Promise((r) => { const id = ++n; w.set(id, r); ws.send(J({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } })); }); if (d.result?.exceptionDetails) throw new Error(J(d.result.exceptionDetails).slice(0, 400)); return d.result?.result?.value; };
  for (let i = 0; i < 100 && (await ev("typeof go")) !== "function"; i++) await sleep(50);
  const said = {}, all = rows.flatMap((r) => [[`${r.at} as it is`, false, text(r, 1)], [`${r.at}`, true, text(r, 3)]]);
  const has = (r, k) => came.has(address(r, k));
  // (a hundred at a time, half of them as they are: these stay till the link before each has arrived, and then as long again, so
  //  the others beside them had at least that time. A minute at the most, for a link that never comes)
  let longest = 0;
  for (let i = 0; i < all.length; i += 100) {
    const t0 = Date.now(); Object.assign(said, await ev(`go(${J(all.slice(i, i + 100))})`));
    const asked = rows.slice(i / 2, i / 2 + 50); while (!asked.every((r) => has(r, 1)) && Date.now() - t0 < 60_000) await sleep(20);
    const took = Date.now() - t0; longest = Math.max(longest, took); await sleep(Math.min(took, 1000)); await ev("over()");
  }
  await sleep(Math.max(1000, longest));
  const dumb = rows.filter((r) => !has(r, 1)), out = rows.filter((r) => has(r, 3) || has(r, 4)), dark = rows.filter((r) => said[r.at] !== "shown"), hidden = rows.filter((r) => has(r, 2));
  ok(rows.length > 2000 && !dumb.length, `each of the ${rows.length} files is watched: given as it is, the link before it arrives`, dumb.slice(0, 5).map((r) => [r.name, said[`${r.at} as it is`]]));
  ok(hidden.length > 300, `…and in ${hidden.length} of them the hidden one too`, hidden.length);
  ok(!out.length, `through the frame nothing arrives (${out.length} do)`, out.slice(0, 12).map((r) => r.name));
  ok(!dark.length, `…and each is shown (${dark.length} aren't)`, dark.slice(0, 12).map((r) => [r.name, said[r.at]]));
  // ---- what is written otherwise says the same
  const same = await ev(`(() => { const d = new DOMParser().parseFromString(drawn('<style>p::after{content:"<link x"}</style><p>x</p><xmp class=a>\\n<base x>&amp;</xmp><svg><template><g></g></template><metadata>m</metadata></svg><!--<meta x>--><!--kept-->', false) ?? "", "text/html"), s = new CSSStyleSheet(), pre = d.querySelector("pre.a"); s.replaceSync(d.querySelector("style")?.textContent ?? ""); return [s.cssRules[0]?.style.content, pre?.textContent, !!d.querySelector("svg template g") && !!d.querySelector("svg metadata"), d.documentElement.outerHTML.includes("<!--kept-->"), d.documentElement.outerHTML.includes("meta x")]; })()`);
  ok(J(same) === J(['"<link x"', "\n<base x>&amp;", true, true, false]), "a style's words mean what they did, an xmp is a pre with its text, an svg's template and metadata stay", same);
} catch (e) { ok(false, `it ran to its end: ${String(e?.stack ?? e).slice(0, 900)}`); }
finally { await shut(); counter.close(); site.close(); site.closeAllConnections?.(); }
done();
