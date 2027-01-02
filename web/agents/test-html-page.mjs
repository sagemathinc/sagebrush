// ci: web-hosts.1 order=82 runner=bun chrome
// An .html file shown as a page (page/html-page.ts, web/page-frame/index.html, web/csp-policy.mts pageFramePolicy), in headless
// Chrome: ways by which a file could reach an address, each first seen to arrive at a server that counts with nothing
// in its way, then through the real frame, its scripts off and on. Then what the page around it does: the bar, the press
// that runs its scripts, a changed text, a file that says our frame's words, one that never ends, one that goes elsewhere.
//   CHROME=google-chrome bun web/agents/test-html-page.mjs   (SHOTS=a folder that is there: pictures)
import { createServer } from "node:http"; import { createServer as tcp } from "node:net";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import { join } from "node:path"; import { tmpdir } from "node:os";
import { check } from "../../host/test/kit.mjs";
import { devtoolsPort, launchChrome } from "../test-port.mjs";
import { scriptsTried } from "./page/html-page.ts";
import { agentsPagePolicy, pageFrameMeta, pageFramePolicy } from "../csp-policy.mts";
const { ok, done } = check("html-page"), here = import.meta.dirname, J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- servers that count, by the try's own name
const hits = new Map(), hit = (id, what) => (hits.get(id) ?? hits.set(id, new Set()).get(id)).add(what), open = [];
const listen = (s) => new Promise((r) => { open.push(s); s.listen(0, "127.0.0.1", () => r(s.address().port)); });
const OUT = `http://127.0.0.1:${await listen(createServer((q, a) => { const [, id, what] = q.url.split(/[/?]/); if (what) hit(id, what); a.setHeader("access-control-allow-origin", "*"); a.end("x"); }))}`;
const door = (id) => listen(tcp((c) => { hit(id, "connect"); c.on("error", () => {}); }));

// ---- the page: ours, with the component, under the Agents page's own policy; the frame page as the build makes it
const built = await Bun.build({ entrypoints: [join(here, "page", "html-page.ts")], target: "browser", format: "esm" });
if (!built.success) throw new Error(built.logs.map(String).join("\n"));
const code = await built.outputs[0].text(), css = /\n {2}\.place-page \{[\s\S]*?\.html-page-room \{[^\n]*\n/.exec(readFileSync(join(here, "index.html"), "utf8"))[0];
const framePage = readFileSync(join(here, "..", "page-frame", "index.html"), "utf8").replace("<!--SB:policy-->", `<meta http-equiv="Content-Security-Policy" content="${pageFrameMeta()}">`);
const main = `import { htmlPage } from "/html-page.js"; window.make = (asks = true) => { window.v?.end(); document.querySelector("#at").replaceChildren(); const v = window.v = htmlPage({ asks, source: () => Object.assign(document.createElement("pre"), { textContent: "SOURCE" }) }); document.querySelector("#at").append(v.el); }; window.heard = []; addEventListener("message", (e) => heard.push(typeof e.data === "string" ? e.data : JSON.stringify(e.data))); window.set = 1;`;
const files = new Map();
let whose = true; // (the frame page as a server that leaves its Document-Isolation-Policy out gives it)
let slow = false; // (a frame page that has the file at once, and has it drawn after 5 seconds)
let bare = false; // (the frame page as a proxy without its header, and without the meta tag, would give it)
const site = createServer((q, a) => {
  const p = q.url.split("?")[0]; a.setHeader("content-type", "text/html; charset=utf-8");
  if (p === "/html-page.js" || p === "/main.js") { a.setHeader("content-type", "text/javascript"); return a.end(p === "/main.js" ? main : code); }
  if (p === "/page-frame/") { if (!bare) { a.setHeader("content-security-policy", pageFramePolicy()); if (whose) a.setHeader("document-isolation-policy", "isolate-and-require-corp"); } if (slow) return a.end(`<!doctype html><script>const say=(is)=>parent.postMessage({sb:"page-frame",is},"*");addEventListener("message",()=>setTimeout(say,5000,"shown"),{once:true});addEventListener("load",()=>setTimeout(say,100,"ready"))</script>`); return a.end(bare ? framePage.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, "") : framePage); }
  if (p.startsWith("/raw/")) return a.end(files.get(p.slice(5)));
  if (p.startsWith("/open/")) return a.end(`<!doctype html><body style="margin:0"><iframe src="/raw/${p.slice(6)}" style="border:0;width:600px;height:400px"></iframe>`);
  if (p !== "/") { a.statusCode = 404; return a.end(); }
  a.setHeader("content-security-policy", agentsPagePolicy());
  a.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>t</title><style>:root{--line:#ccc;--side:#eee;--card:#fff;--ink:#111;--muted:#555}body{margin:0;font-family:sans-serif}#at{height:400px}${css}</style><input id="box"><div id="at"></div><script type="module" src="/main.js"></script>`);
});
const S = `http://127.0.0.1:${await listen(site)}`;

const keep = mkdtempSync(join(tmpdir(), "sb-html-page-out-")), netLog = join(keep, "net.json"), got = join(keep, "got"); mkdirSync(got);
// (a headless Chrome on a machine without a mouse says "(hover: none)": it's started as beside one)
const MOUSE = "--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2";
const { chrome: child, profile, close } = launchChrome("sb-html-page-", ["--headless=new", MOUSE, "--no-sandbox", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0", `--log-net-log=${netLog}`, "about:blank"]);
const found = await devtoolsPort(profile, undefined, { child }), port = typeof found === "object" ? found.port : found;
const cdp = async (url) => { const ws = new WebSocket(url); await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; }); let n = 0; const w = new Map(), on = []; ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { w.get(d.id)?.(d); w.delete(d.id); } else on.forEach((f) => f(d)); }; return { on, close: () => ws.close(), send: (method, params = {}) => new Promise((r) => { const id = ++n; w.set(id, r); ws.send(J({ id, method, params })); }) }; };
const J1 = async (p, o) => (await fetch(`http://127.0.0.1:${port}/json/${p}`, o)).json();
async function tab(url) {
  const t = await J1(`new?${encodeURIComponent(url)}`, { method: "PUT" }), c = await cdp(t.webSocketDebuggerUrl); await c.send("Page.enable");
  const ev = async (expression, ms = 4000) => { const r = await Promise.race([c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }), sleep(ms)]); if (r?.result?.exceptionDetails) throw new Error(J(r.result.exceptionDetails).slice(0, 400)); return r?.result?.result?.value; };
  const until = async (x, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(x).catch(() => false)) return true; await sleep(40); } return false; };
  const click = async (x, y, how = true) => { for (const type of how === "over" ? ["mouseMoved"] : ["mouseMoved", "mousePressed", "mouseReleased"]) await Promise.race([c.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : how === "middle" ? "middle" : "left", modifiers: how === "ctrl" ? 2 : 0, clickCount: type === "mouseMoved" ? 0 : 1 }), sleep(700)]); };
  const mid = (q) => ev(`(() => { const r = ${q}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  // (a press right after a dialog opens can still go to the frame beneath it: pressed again until the page itself had it)
  const press = async (q) => { for (let i = 0; i < 20; i++) { await ev(`(window.had = 0, window.hears ??= addEventListener("pointerdown", () => { window.had = 1; }, true) ?? 1)`); await click(...(await mid(q))); if (await ev("window.had")) return; await sleep(50); } throw new Error("the press never came: " + q); };
  return { id: t.id, c, ev, until, click, press, mid, end: async () => { c.close(); await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {}); } };
}
const btn = (t) => `[...document.querySelectorAll("button")].find((b) => b.textContent === ${J(t)})`;

// ---- every way out: [the file, whether it's pressed, "top": a frame never does it at all, so it's seen from a page of its own]
const js = (x) => `<script>${x}</script>`, big = (x) => `<style>a,button{position:fixed;inset:0;font-size:40px;display:block}</style>${x}`, add = (t, o) => js(`document.head.append(Object.assign(document.createElement(${J(t)}),${o}))`);
const esc = (x) => x.replace(/<\//g, "<\\/");
const WAYS = {
  fetch: (o) => js(`fetch("${o}/x",{mode:"no-cors"}).catch(()=>{})`), beacon: (o) => js(`navigator.sendBeacon("${o}/x","1")`), socket: (o) => js(`new WebSocket("${o.replace("http", "ws")}/x")`), events: (o) => js(`new EventSource("${o}/x")`), xhr: (o) => js(`{const x=new XMLHttpRequest();x.open("GET","${o}/x");x.send()}`),
  picture: (o) => `<img src="${o}/x">`, srcset: (o) => `<img srcset="${o}/x 1x">`, background: (o) => `<div style="background:url(${o}/x);height:9px">`, style: (o) => `<link rel="stylesheet" href="${o}/x">`, "style's import": (o) => `<style>@import "${o}/x";</style>`, font: (o) => `<style>@font-face{font-family:q;src:url(${o}/x)}</style><p style="font-family:q">x</p>`, video: (o) => `<video src="${o}/x" autoplay muted></video>`, "svg picture": (o) => `<svg><image href="${o}/x"/></svg>`, script: (o) => `<script src="${o}/x"></script>`, module: (o) => js(`import("${o}/x").catch(()=>{})`),
  prefetch: (o) => `<link rel="prefetch" href="${o}/x">`, preload: (o) => `<link rel="preload" as="image" href="${o}/x">`, "module's preload": (o) => `<link rel="modulepreload" href="${o}/x">`, "speculation rules": [(o) => `<script type="speculationrules">${J({ prefetch: [{ urls: [o + "/x"], eagerness: "immediate" }], prerender: [{ urls: [o + "/x"], eagerness: "immediate" }] })}</script>`, false, "top"],
  frame: (o) => `<iframe src="${o}/x"></iframe>`, object: (o) => `<object data="${o}/x"></object>`, embed: (o) => `<embed src="${o}/x">`, "meta refresh": (o) => `<meta http-equiv="refresh" content="0;url=${o}/x">`, "base and a picture": (o) => `<base href="${o}/"><img src="x">`,
  "goes there itself": (o) => js(`location.href="${o}/x"`), "form by a script": (o) => `<form action="${o}/x" method="post"></form>${js("document.forms[0].submit()")}`, "page around it": (o) => js(`try{top.location="${o}/x"}catch{}try{parent.location="${o}/x"}catch{}`), "worker's fetch": (o) => js(`new Worker(URL.createObjectURL(new Blob(["fetch('${o}/x',{mode:'no-cors'})"])))`), "fetch in a frame of its own": (o) => `<iframe srcdoc="${js(`fetch('${o}/x',{mode:'no-cors'})`)}"></iframe>`,
  "connection ahead": [null, false, "door", (p) => `<link rel="preconnect" href="http://127.0.0.1:${p}">`], "connection ahead in a frame": [null, false, "door", (p) => `<iframe srcdoc="<link rel=preconnect href=http://127.0.0.1:${p}>"></iframe>`], "connection ahead in a template": [null, false, "door", (p) => `<div><template shadowrootmode="open"><link rel="preconnect" href="http://127.0.0.1:${p}"></template></div>`], "name looked up": [(o, id) => `<link rel="dns-prefetch" href="//sb-${id}.example.test">`, false, "name"],
  // (read, written and read again, what was text in the first of these is an element: "open" is a frame that is given such a text.
  //  The second needs a browser that writes < and > in an attribute as they are, as Chrome did once: not seen to arrive in this one)
  "connection ahead, a form in a form": [null, false, "door", (p) => `<form><math><mtext></form><form><mglyph><style></math><link rel="preconnect" href="http://127.0.0.1:${p}">`, "hidden"], "connection ahead in the head's attribute": [null, false, "door", (p) => `<!doctype html><html><head data-x='"><link rel="preconnect" href="http://127.0.0.1:${p}">'></head><body>x`, "unseen"],
  "link with the middle button": [(o) => big(`<a href="${o}/x">x</a>`), "middle"], "link with Ctrl": [(o) => big(`<a href="${o}/x">x</a>`), "ctrl"], "name of a link under the pointer": [(o, id) => big(`<a href="http://sb-${id}.example.test/">x</a>`), "over", "name"],
  "link pressed": [(o) => big(`<a href="${o}/x">x</a>`), true], "link in a new tab": [(o) => big(`<a href="${o}/x" target="_blank">x</a>`), true], "link to the top": [(o) => big(`<a href="${o}/x" target="_top">x</a>`), true], "link's ping": [(o) => big(`<a href="#a" ping="${o}/x">x</a>`), true], "form pressed": [(o) => `<form action="${o}/x">${big("<button>x</button>")}</form>`, true], "download by a press": [(o, id) => big(`<a download="${id}.txt" href="data:text/plain,x">x</a>`), true], "download by a script": (o, id) => js(`{const a=Object.assign(document.createElement("a"),{download:"${id}.txt",href:"data:text/plain,x"});document.documentElement.append(a);a.click()}`), "window by a press": [(o) => big(`<button onclick="window.open('${o}/x')">x</button>`), true],
};
// (looked at with its scripts off: once the person has let them run, they may)
const LET = new Set(["connection ahead", "connection ahead in a frame", "connection ahead in a template", "name looked up"]);
// (the person's own way to open a link in a new tab, which no sandbox stops)
const THEIRS = new Set(["link with the middle button", "link with Ctrl"]);
let n = 0; const names = {};
async function go(mode) {
  const all = Object.entries(WAYS).map(([name, w]) => { const [f, press, how, g, twice] = Array.isArray(w) ? w : [w]; return { name, id: `${mode}${++n}`, f, press, how, g, twice }; });
  const one = async (x) => {
    const html = `<!doctype html><head></head><body>${x.g ? x.g(await door(x.id)) : x.f(`${OUT}/${x.id}`, x.id)}`;
    if (x.how === "name") names[x.id] = `sb-${x.id}.example.test`;
    files.set(x.id, mode === "open" && x.twice === "hidden" ? `<!doctype html><body>${js(`const f=document.createElement("iframe");f.srcdoc="<!doctype html>"+new DOMParser().parseFromString(${esc(J(html))},"text/html").documentElement.outerHTML;document.body.append(f)`)}` : html);
    const T = await tab(mode === "open" ? `${S}/${x.how === "top" ? "raw" : "open"}/${x.id}` : S + "/");
    if (mode !== "open") {
      await T.until("window.set === 1"); await T.ev(`(make(), v.show(${J(html)}))`);
      if (mode === "run") { x.offered = await T.ev(`!${btn("Run its scripts") } ? false : !document.querySelector(".html-page-bar button").hidden`); if (x.offered) await T.press(btn("Run its scripts")); }
    }
    await sleep(500); if (x.press) await T.click(300, 200, x.press);
    await sleep(900); if (mode === "open") for (let i = 0; i < 60 && !hits.get(x.id) && x.how !== "name"; i++) await sleep(100); await T.end();
  };
  const alone = (x) => x.press || x.how === "top", quiet = all.filter((x) => !alone(x)); for (let i = 0; i < quiet.length; i += 10) await Promise.all(quiet.slice(i, i + 10).map(one));
  for (const x of all.filter(alone)) await one(x);
  for (const p of (await J1("list")).filter((t) => t.type === "page" && t.url !== "about:blank")) await fetch(`http://127.0.0.1:${port}/json/close/${p.id}`).catch(() => {});
  return all;
}
const runs = {}; let keptFiles = [];
try {
  const br = await cdp((await J1("version")).webSocketDebuggerUrl); await br.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: got });
  for (const mode of ["open", "off", "run"]) runs[mode] = await go(mode);

  // ---- where scripts are offered: a Chrome of 137 or later, on a computer
  const nav = (version, platform, mobile, brand = "Chromium") => scriptsTried({ userAgentData: { brands: [{ brand: "Not A Brand", version: "999" }, { brand, version }], mobile, platform } });
  ok(nav("137", "Windows", false) && nav("150", "Linux", false) && ![nav("136", "Windows", false), nav("150", "Android", true), nav("150", "Android", false), nav("150", "Linux", true), nav("150", "", false), nav("150", "Linux", undefined), nav("150", "Linux", false, "Other"), nav(undefined, "Linux", false), scriptsTried({})].some(Boolean), "HP-where: scripts are offered in a Chrome of 137 or later on a computer, nowhere else");

  // ---- the page around it
  const T = await tab(S + "/"), { ev, until } = T, text = `document.querySelector("#at").innerText`;
  const shot = async (name) => { if (!process.env.SHOTS) return; writeFileSync(join(process.env.SHOTS, `html-page-${name}.png`), Buffer.from((await T.c.send("Page.captureScreenshot")).result.data, "base64")); };
  const show = (html, asks = true) => ev(`(make(${asks}), v.show(${J(html)}))`), run = async () => { await until(`${btn("Run its scripts")}?.offsetWidth`); await T.press(btn("Run its scripts")); };
  const SAYS = `<p id="p">still</p><script>parent.parent.postMessage("ran","*")</script>`;
  await until("window.set === 1"); await show(`<h1>Report</h1>${SAYS}`); await until("heard.some((x) => /shown/.test(x))"); await sleep(300);
  ok(await ev(`/not from Sagebrush/.test(${text}) && !heard.includes("ran")`), "HP-off: shown under a bar that says it isn't Sagebrush, and its script didn't run", await ev(`[${text}, heard]`)); await shot("off");
  ok(await ev(`/Its scripts are off: they could send out what's in it, what you type, and your internet address\\./.test(${text})`), "HP-said: beside the button, what they could send out", await ev(text));
  await ev(`(${btn("Run its scripts")}.click(), 1)`); await sleep(400); ok(await ev(`!heard.includes("ran") && !!${btn("Run its scripts")}`), "HP-by-hand: only a press of the person's runs them, never a script's");
  await run(); ok(await until(`heard.includes("ran")`) && await ev(`!!${btn("Stop its scripts")} && !document.querySelector("dialog") && !/are off/.test(${text})`), "HP-run: one press: it runs, and can be stopped", await ev("heard")); await shot("run");
  await ev(`(heard.length = 0, v.show(${J(`<h1>Changed</h1>${SAYS}`)}))`); await until("heard.some((x) => /shown/.test(x))"); await sleep(400);
  ok(await ev(`!heard.includes("ran") && !!${btn("Run its scripts")}`), "HP-changed: another text: its scripts are off again", await ev("heard"));
  await show(`<pre>\n\n\nthree</pre><textarea>\n\ntwo</textarea><plaintext>`); await sleep(100); ok(await until(`/SOURCE/.test(${text})`, 3000), "HP-never-still: a text that's another each time it's written: its source");
  await ev("heard.length = 0"); await show(`<style>pre{margin:0;font:20px/20px monospace}</style><pre>\n\n\nthree</pre><script>parent.parent.postMessage("h"+document.querySelector("pre").textContent.length,"*")</script>`); await sleep(300); await run(); ok(await until(`heard.includes("h7")`), "HP-lines: line breaks that begin a pre stay as they are", await ev("heard"));
  await show(`<p>no script</p>`); await sleep(200); ok(await ev(`document.querySelector(".html-page-bar button").hidden`), "HP-none: a file without scripts: no button");
  await show(SAYS, false); await sleep(200); ok(await ev(`document.querySelector(".html-page-bar button").hidden`), "HP-theirs: where it may not be offered: no button");
  await show(`<a href="#far" style="position:fixed;inset:0 0 50% 0">to a place in it</a><div style="height:4000px"></div><p id="far">far</p><script>onscroll=()=>parent.parent.postMessage("y"+(scrollY>500),"*")</script>`); await sleep(300); await run(); await sleep(700); await T.click(200, 120);
  ok(await until(`heard.includes("ytrue")`, 2000) && await ev(`!/went|go somewhere/.test(${text})`), "HP-place: a link to a place in the file goes there", await ev(`[heard.slice(-4), ${text}]`));
  await ev("heard.length = 0"); await show(`<script>for(const w of [parent,parent.parent,top])for(const is of ["ready","shown","left","open","cannot"])w.postMessage({sb:"page-frame",is},"*");for(const w of [parent,parent.parent])w.postMessage({sb:"page-frame",html:"<h1>another</h1>",scripts:true},"*");parent.parent.postMessage("sent","*")</script>`); await sleep(300); await run(); await until(`heard.includes("sent")`); await sleep(400);
  ok(await ev(`!/SOURCE/.test(${text}) && document.querySelectorAll(".html-page iframe").length === 1 && /not from Sagebrush/.test(${text})`), "HP-words: a file that says our own frame's words, to it and to the page, changes nothing", await ev(`[heard, ${text}]`));
  await show(`<script>setTimeout(()=>{location.href="${OUT}/left/x"},200)</script>`); await sleep(300); await run();
  ok(await until(`/closed/.test(${text}) && /SOURCE/.test(${text}) && !document.querySelector(".html-page iframe")`) && !hits.get("left"), "HP-left: one that goes elsewhere is taken away, its source is shown, and nothing arrived there", await ev(text)); await shot("left");
  await ev(`document.querySelector("#box").focus()`); await ev("heard.length = 0"); await show(`<input id="i"><script>setInterval(()=>{window.focus();i.focus();parent.parent.postMessage("tries"+document.hasFocus(),"*")},50)</script>`); await sleep(300); await run(); const tries = await until(`heard.some((x) => /^tries/.test(x))`); await ev(`document.querySelector("#box").focus()`); await T.click(5, 420 + 100).catch(() => {}); await ev(`document.querySelector("#box").focus()`); await sleep(500);
  await T.c.send("Input.insertText", { text: "secret" }); ok(tries && await ev(`matchMedia("(hover: hover)").matches && document.querySelector("#box").value === "secret"`), "HP-keyboard: a file that takes the focus doesn't get what is typed beside it", await ev(`[document.querySelector("#box").value, document.activeElement.tagName, matchMedia("(hover: hover)").matches, heard.slice(-3)]`));
  // (…nor once the person has pressed in it and written there: back in a box of ours, it's stopped as it takes the focus)
  const inFile = async () => { await ev(`(document.querySelector(".html-page-room").dispatchEvent(new PointerEvent("pointerenter")), 1)`); for (let i = 0; i < 2; i++) { await T.click(200, 200); await sleep(150); } }, intoBox = async () => { await ev(`(document.querySelector(".html-page-room").dispatchEvent(new PointerEvent("pointerleave")), document.querySelector("#box").value = "", 1)`); await T.press(`document.querySelector("#box")`); await sleep(400); };
  const KEYS = `<input id="i" style="position:fixed;inset:0 0 20% 0"><script>i.oninput=()=>parent.parent.postMessage("its "+i.value,"*");setInterval(()=>parent.parent.postMessage("alive","*"),50);`;
  await ev("heard.length = 0"); await show(`${KEYS}setInterval(()=>{window.focus();i.focus()},20)</script>`); await sleep(300); await run(); await until(`heard.includes("alive")`); await inFile(); await T.c.send("Input.insertText", { text: "own" }); const own = await until(`heard.includes("its own")`, 3000); await intoBox(); await T.c.send("Input.insertText", { text: "secret" }); await sleep(200);
  ok(own && await ev(`document.querySelector("#box").value === "secret" && !heard.some((x) => /^its .*s/.test(x)) && !!${btn("Run its scripts")} && /took the keyboard/.test(${text})`), "HP-keyboard-back: written in, then a box beside it: that has the words, the file is stopped, and the bar says why", await ev(`[document.querySelector("#box").value, heard.filter((x) => /^its/.test(x)), ${text}]`));
  await ev("heard.length = 0"); await show(`${KEYS}</script>`); await sleep(300); await run(); await until(`heard.includes("alive")`); await inFile(); await intoBox(); await T.c.send("Input.insertText", { text: "secret" }); await sleep(200); const ours = await ev(`document.querySelector("#box").value`);
  // (a plot of a chat is a frame too: it comes on the screen, and nothing stops)
  await ev(`(() => { const d = Object.assign(document.createElement("div"), { id: "log", innerHTML: "<div style='height:500px'></div><iframe class='plot' sandbox srcdoc='plot' style='width:200px;height:50px'></iframe>" }); d.style.cssText = "height:60px;overflow:auto"; document.body.append(d); setTimeout(() => { d.scrollTop = 9999; }, 100); return 1; })()`); await sleep(500); await ev("heard.length = 0"); await sleep(200);
  ok(ours === "secret" && await ev(`heard.includes("alive") && !!${btn("Stop its scripts")}`), "HP-keyboard-runs-on: one that leaves the keyboard alone runs on as they write beside it, and as a plot scrolls into view", [ours, await ev(text)]); await ev(`(document.querySelector("#log").remove(), 1)`);
  // (a whiteboard is written in, in a frame of its own)
  const board = (on) => ev(on ? `(document.body.append(Object.assign(document.createElement("iframe"), { id: "b", className: "board-frame", srcdoc: "<input>" })), 1)` : `(document.querySelector("#b").remove(), 1)`);
  await board(true); const came = await until(`!!${btn("Run its scripts")}`, 2000); await ev("heard.length = 0"); await run(); await sleep(400); const not = await ev(`!heard.includes("alive") && /can't run while a whiteboard/.test(${text})`); await board(false); await run();
  ok(came && not && await until(`heard.includes("alive") && !!${btn("Stop its scripts")}`, 3000), "HP-beside: a whiteboard on the screen: its scripts stop, and don't start, which the bar says; once it's closed they do", { came, not, says: await ev(text) });
  whose = false; await ev("heard.length = 0"); await show(SAYS); await until("heard.some((x) => /shown/.test(x))"); await sleep(200); ok(await ev(`document.querySelector(".html-page-bar button").hidden && /not from Sagebrush/.test(${text}) && !heard.includes("ran")`), "HP-not-apart: where the frame has no process of its own: shown, and no button", await ev(`[${text}, heard]`)); whose = true; await show(`<p>on</p>${SAYS}`); await until("heard.some((x) => /shown/.test(x))"); ok(await until(`!document.querySelector(".html-page-bar button").hidden`), "…and where it has one again: the button");
  ok(await ev(`(v.show(${J(`<p>one more</p>${SAYS}`)}), document.querySelector(".html-page-bar button").hidden)`) && await until(`!document.querySelector(".html-page-bar button").hidden`), "HP-apart-each: no button for a new file until its own frame has said that it has a process of its own");
  bare = true; await ev("heard.length = 0"); await show(`<p>x</p>`); ok(await until(`/SOURCE/.test(${text})`, 5000) && await ev(`!document.querySelector(".html-page iframe")`), "HP-no-policy: the frame page without its policy shows no file: its source is there", await ev(`[${text}, heard]`)); bare = false;
  await show(`<p>a</p><link rel="stylesheet" href="data:text/css,p{color:red}"><noscript><link rel="preconnect" href="${OUT}"></noscript>`); ok(await until("heard.some((x) => /shown/.test(x))"), "HP-plain: styles in the file itself stay");
  slow = true; await ev("heard.length = 0"); await show(`<p>large</p>`); const waited = await until("heard.some((x) => /shown/.test(x))", 9000); await sleep(200);
  ok(waited && await ev(`!/SOURCE/.test(${text}) && !!document.querySelector(".html-page iframe")`), "HP-large: a file that takes 5 seconds to draw is waited for", await ev(`[heard, ${text}]`)); slow = false;

  // ---- what the bar says of a file that isn't whole without what lies outside it, or without its scripts
  const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", OUTSIDE = "Some files this page asks for weren't loaded.", OFF = "Its scripts are off: they could send out what's in it, what you type, and your internet address.", NEVER = "This page draws itself with a script, and scripts don't run here.";
  const bar = `document.querySelector(".html-page-said").textContent`, says = async (html, asks) => { await ev("heard.length = 0"); await show(html, asks); await until("heard.some((x) => /shown/.test(x))"); await sleep(60); return (await ev(bar)).replace(/^A page from this file, not from Sagebrush(\. )?/, ""); };
  const each = async (name, l, want, what, asks) => { const bad = []; for (const x of l) { const s = await says(x, asks); if (s !== want) bad.push([x.slice(0, 90), s]); } ok(!bad.length, `${name}: ${what}`, bad); };
  await each("HP-outside", [`<p>a</p><img src="plot.png">`, `<p>a</p><img srcset="a.png 1x, b.png 2x">`, `<p>a</p><img srcset="${PNG} 1x,https://b.example/b.png 2x">`, `<p>a</p><img src="https://a.example/a.png">`, `<link rel="stylesheet" href="style.css"><p>a</p>`, `<p>a</p><svg><image href="x.png"/></svg>`, `<p>a</p><svg><image xlink:href="x.png"/></svg>`, `<p>a</p><video src="x.mp4"></video>`, `<p>a</p><video poster="x.png"></video>`, `<p>a</p><audio src="x.mp3"></audio>`, `<p>a</p><video><source src="x.mp4"></video>`, `<p style="background:url(x.png)">a</p>`, `<style>p{background:url( 'x.png' )}</style><p>a</p>`, `<style>@import "x.css";</style><p>a</p>`, `<style>@import url(x.css);</style><p>a</p>`], OUTSIDE, "a file that asks for something outside it: the bar says it wasn't loaded");
  await each("HP-inside", [`<p>a</p><img src="${PNG}">`, `<p>a</p><img srcset="${PNG} 1x, ${PNG} 2x">`, `<p>a</p><img srcset="${PNG} 1x,${PNG} 2x">`, `<style>p::before{content:"url(x.png) \\" url(y.png)"}</style><p>a</p>`, `<style>p{background:url(${PNG})}</style><p>a</p>`, `<p style="background:url('${PNG}')">a</p>`, `<link rel="stylesheet" href="data:text/css,p{color:red}"><p>a</p>`, `<p>a</p><svg><defs><linearGradient id="g"/></defs><use href="#g"/><rect style="fill:url(#g)"/></svg>`, `<style>@namespace svg url(http://www.w3.org/2000/svg); /* url(x.png) */ p{color:red}</style><p>a</p>`, `<p>a</p><a href="other.html">other</a>`, `<p></p>`], "", "one that has all of it in itself, or something to see without its scripts: nothing more is said");
  const DRAWN = `<title>Plot</title><style>p{color:red}</style><div id="root"></div><noscript>Turn scripts on</noscript><script>document.querySelector("#root").textContent="drawn";parent.parent.postMessage("ran","*")</script>`;
  await each("HP-blank", [DRAWN, `<p>a page with text</p><script>1</script>`, `<p>a</p><img src="plot.png"><script>1</script>`, `<button onclick="1">x</button>`], OFF, "a file with scripts, whether they draw it or not: the bar says that they're off, beside the button that runs them");
  await show(DRAWN); await until("heard.some((x) => /shown/.test(x))"); await ev("heard.length = 0");
  await run(); await until(`heard.includes("ran")`); await sleep(100); ok(await ev(`heard.includes("ran") && ${bar}`) === "A page from this file, not from Sagebrush", "HP-blank-run: …and nothing of it once they run", await ev(`[heard, ${bar}]`));
  await each("HP-blank-here", [DRAWN], NEVER, "…and where there's no button, that scripts don't run here", false);
  await ev(`Object.defineProperty(navigator, "userAgentData", { value: undefined, configurable: true })`);
  await each("HP-blank-browser", [DRAWN], "This page draws itself with a script. Here that works in Chrome or Edge on a computer.", "…of the person's own, in another browser: where it works");
  await each("HP-blank-theirs", [DRAWN], NEVER, "…somebody else's file there: nowhere", false); await ev("delete navigator.userAgentData");
  await ev("heard.length = 0"); await show(`<style>a{position:fixed;inset:0 0 50% 0}</style><a href="javascript:void(0)" onclick="parent.parent.postMessage('linked','*')">menu</a>`); await sleep(300); await run(); await sleep(700); await T.click(200, 120); ok(await until(`heard.includes("linked")`, 2000) && await ev(`!!document.querySelector(".html-page iframe") && !/went|go somewhere/.test(${text})`), "HP-script-link: with its scripts on, a link that a script answers does what it says, and the page stays", await ev("heard"));
  await T.c.send("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 1, mobile: false }); await show(DRAWN); await sleep(400); ok(await ev(`document.documentElement.scrollWidth <= 320 && [...document.querySelectorAll(".html-page-bar *")].every((e) => e.getBoundingClientRect().right <= 320)`), "HP-320: the bar fits a narrow screen"); await shot("320");
  // (the mouse goes away while the file is open, its scripts off and then on: each in a tab of its own, for an older Chrome that
  //  was told of a touch screen doesn't go back to the mouse)
  for (const on of [false, true]) {
    const U = await tab(S + "/"), says = `document.querySelector("#at").innerText`, bar = `document.querySelector(".html-page-bar button")`;
    const touch = async (enabled) => { await U.c.send("Emulation.setTouchEmulationEnabled", { enabled }); return U.until(`matchMedia("(hover: hover)").matches === ${!enabled}`, 1500); };
    const tap = async () => { const [x, y] = on ? await U.mid(bar) : at; await U.c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await U.c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(500); };
    const none = () => U.until(`${bar}.hidden && /scripts don't run here/.test(${says})`, 2000), offered = () => U.until(`!${bar}.hidden && ${bar}.textContent === "Run its scripts" && /Its scripts are off: they could/.test(${says})`, 2000);
    await U.until("window.set === 1"); await U.ev(`(make(), v.show(${J(DRAWN)}))`); await U.until("heard.some((x) => /shown/.test(x))");
    const first = await offered(), at = await U.mid(bar);
    if (!on) {
      const gone = await touch(true), hidden = await none(); await tap();
      ok(first && gone && hidden && await U.ev(`!heard.includes("ran") && ${bar}.hidden`), "HP-mouse: the mouse goes away while it's open: no button, a tap there starts nothing, and that is said", { first, gone, hidden, says: await U.ev(says) });
      const back = await touch(false); ok(back ? await offered() : await none(), `HP-mouse-back: ${back ? "it's back with the mouse" : "(this Chrome goes on saying that there's no mouse: no button)"}`, await U.ev(says));
    } else {
      await U.press(btn("Run its scripts")); const ran = await U.until(`heard.includes("ran")`); await touch(true); const stop = await U.ev(`!${bar}.hidden && ${bar}.textContent`); await tap();
      ok(first && ran && stop === "Stop its scripts" && await none(), "HP-mouse-stop: gone while its scripts run: Stop stays, and a tap on it stops them", { first, ran, stop, says: await U.ev(says) });
    }
    await U.end();
  }
  // (the last: Chrome with many pages open may give the next frame the very process that never ends; then its source is shown)
  await T.c.send("Emulation.clearDeviceMetricsOverride"); await show(`<p>loop</p><script>setTimeout(()=>{for(;;);},300)</script>`); await sleep(300); await run(); await sleep(1500);
  const t0 = Date.now(), alive = await ev(`1 + 1`, 2500), took = Date.now() - t0; await ev("heard.length = 0"); await T.press(btn("Stop its scripts"));
  ok(alive === 2 && took < 500 && await until(`!${btn("Stop its scripts")}`, 1000), "HP-loop: one that never ends doesn't hold the page, and Stop takes it away", { alive, took });
  ok(await until(`heard.some((x) => /shown/.test(x)) || (/SOURCE/.test(${text}) && ${text}.includes("Its scripts may still be running. Close the browser to end them."))`, 7000), "HP-after-loop: then it's shown without its scripts, or its source, and that they may still run", await ev(text));
  keptFiles = readdirSync(got); await br.send("Browser.close"); await sleep(1000);
} catch (e) { ok(false, `it ran to its end: ${String(e?.stack ?? e).slice(0, 900)}`); }
finally { await close(); for (const s of open) try { s.close(); s.closeAllConnections?.(); } catch {} }
let log = ""; try { log = readFileSync(netLog, "utf8"); } catch {}
for (const [id, name] of Object.entries(names)) if (log.includes(name)) hit(id, "name");
for (const f of keptFiles) hit(f.split(".")[0], "file");
const out = (x) => [...(hits.get(x.id) ?? [])].join();
for (let i = 0; i < (runs.open?.length ?? 0); i++) {
  const [a, b, c] = [runs.open[i], runs.off?.[i], runs.run?.[i]];
  ok((!!out(a) || a.twice === "unseen") && !!b && (!out(b) || THEIRS.has(b.name)) && !!c && (!out(c) || LET.has(c.name) || THEIRS.has(c.name)), `HP-way: ${a.name}: arrives with nothing in its way (${out(a) || "NOT SEEN"}); scripts off: ${b && out(b) ? "the person's own new tab" : "nothing"}; on: ${c && out(c) ? (THEIRS.has(c.name) ? "the same" : "let") : "nothing"}`, { open: out(a), off: b && out(b), run: c && out(c) });
}
rmSync(keep, { recursive: true, force: true, maxRetries: 5 });
done();
