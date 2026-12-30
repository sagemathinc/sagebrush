// ci: web-runner order=620 runner=bun chrome
// Each message on the Agents page (a reply, a person's message, a file, a host's file or notebook, a question) stays in
// its own place, in headless Chromium with the page's own styles: something larger than its message is cut at its edges;
// ordinary Markdown keeps its place and size, a floating picture is shown whole, and long code and wide tables scroll.
//   CHROME=google-chrome bun web/agents/test-agents-pieces.mjs
import { createServer } from "node:http";
import { render } from "../markdown.ts";
import { device } from "../workspace/cloud-devices.mjs";

let pass = 0, fail = 0;
const ok = (c, what, got) => { if (c) pass++; else { fail++; console.log("FAIL:", what, got === undefined ? "" : JSON.stringify(got).slice(0, 1500)); } };
const read = (f) => Bun.file(new URL(f, import.meta.url)).text();
const css = [...(await read("index.html")).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n") + "\n" + await read("../board/board.css");
ok(css.length > 50000, "the page's styles are read", css.length);
const RULE = ":where(.msg, .user .bubble, .doc,";
ok(css.split(RULE).length === 2, "...with the messages' own edges");
const pieces = {
  "a reply": (h) => `<div class="turn"><div class="msg board-text">${h}</div></div>`,
  "a person's message": (h) => `<div class="user"><div class="bubble board-text">${h}</div></div>`,
  "a chat's document": (h) => `<div class="sb-hostart" style="display:flow-root"><div class="hc-doc">${h}</div></div>`,
  "a file": (h) => `<div class="file-body"><div class="doc board-text">${h}</div></div>`,
  "a host's file": (h) => `<div class="host-file"><div class="host-md">${h}</div></div>`,
  "a host's notebook": (h) => `<div class="host-file"><div class="host-nb-md">${h}</div></div>`,
  "a question": (h) => `<div id="ask-drawer"><div class="ask-q"><div class="board-text">${h}</div></div></div>`,
};
const px = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const pic = (style) => `<img src="data:image/png;base64,${px}" width="120" height="90" style="${style}">`;
const PLAIN = ["# Title", "Some *text* and `code`.", `<div style="text-align:center;margin:12px auto">${pic("margin:6px 3px")}</div>`, "| a | b |\n|---|---|\n| 1 | 2 |", "- one\n- two", "> said", "```\ncode\n```", "last"].join("\n\n");

let html = "";
const srv = createServer((q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(html); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const D = await device(), T = await D.tab();
let n = 0;
const show = async (piece, h, styles = css) => {
  html = `<!doctype html><meta charset="utf-8"><style>${styles}\nhtml, body { overflow: auto !important; height: auto !important; display: block !important; }</style><body data-n="${++n}"><div style="height:300px"></div><div id="P">${pieces[piece](h)}</div><div style="height:300px"></div>`;
  await T.send("Page.navigate", { url: `http://127.0.0.1:${srv.address().port}/?${n}` });
  await T.until(`document.body?.dataset.n === "${n}" && document.readyState === "complete"`);
};
const M = ".msg, .bubble, .doc, .hc-doc, .host-md, .host-nb-md, .ask-q > .board-text";
const places = () => T.ev(`(() => { const P = document.querySelector("#P"), t = P.getBoundingClientRect().top; return JSON.stringify([P.getBoundingClientRect().height, ...[...P.querySelector(${JSON.stringify(M)}).querySelectorAll("*")].map((e) => { const r = e.getBoundingClientRect(); return [e.tagName, ...[r.left, r.top - t, r.width, r.height].map((x) => Math.round(x * 10) / 10)].join(" "); })]); })()`);
// (a box of fixed height whose picture is taller: what is seen just inside the message's end, and just past it)
const LARGE = `first\n\n<div style="height:40px">${pic("").replace('height="90"', 'height="400"')}</div>`;
const edge = () => T.ev(`(() => { const m = document.querySelector("#P").querySelector(${JSON.stringify(M)}), i = m.querySelector("img"), r = m.getBoundingClientRect(), x = i.getBoundingClientRect().left + 40, s = getComputedStyle(m); return { display: s.display, cut: s.overflowY, taller: i.getBoundingClientRect().bottom > r.bottom + 30, inside: document.elementFromPoint(x, r.bottom - 6) === i, past: document.elementFromPoint(x, r.bottom + 30) === i }; })()`);
const wide = `<table><tr>${"<td>a column</td>".repeat(60)}</tr></table>\n\n\`\`\`\n${"long ".repeat(400)}\n\`\`\``;
try {
  const without = css.replace(new RegExp(RULE.replace(/[.()]/g, "\\$&") + "[^)]*\\)"), ".none");
  ok(!without.includes(RULE), "the page's styles without the messages' edges");
  for (const piece of Object.keys(pieces)) {
    await show(piece, render(LARGE, { texParens: true }));
    const e = await edge();
    ok(e.display === "flow-root" && e.cut === "clip" && e.taller && e.inside && !e.past, `${piece}: something larger than it is cut at its edge`, e);
    await show(piece, render(PLAIN, { texParens: true }));
    const now = await places();
    await show(piece, render(PLAIN, { texParens: true }), without);
    const before = await places();
    ok(now === before && now.length > 300, `${piece}, ordinary Markdown: each part where it was, as large`, [before, now]);
    await show(piece, render("last " + pic("float:right;margin:.5em 0 0 1em"), { texParens: true }));
    ok(await T.ev(`(() => { const i = document.querySelector("#P img"), r = i.getBoundingClientRect(), p = i.closest(${JSON.stringify(M)}).getBoundingClientRect(); return r.height >= 90 && r.bottom <= p.bottom + 1; })()`), `${piece}: a floating picture is shown whole`);
  }
  await show("a reply", render(wide, { texParens: true }));
  ok(await T.ev(`[...document.querySelectorAll("#P :is(table, pre)")].filter((e) => { e.scrollLeft = 200; return e.scrollLeft === 200; }).length === 2`), "a wide table and long code in a reply scroll");
} finally { await D.close?.(); srv.close(); }
console.log(fail ? `${fail} of ${pass + fail} failed` : `agents-pieces: ${pass} checks passed`);
process.exit(fail ? 1 : 0);
