// ci: web-runner-sync.1 order=67 runner=bun chrome
// The Agents page as the site's first page (web/build.ts SITE_MOVED), in headless Chromium on the site's own folder: /agents/
// is sent on to it with its query and what's after the #, so a host's pairing link asks as before; an address that only the
// notebook page knows goes on to it, at /notebook, whole; and a browser that has the site as it was before (its first page the
// notebook page, web/dist, with that build's service worker), its files in it, has the new page at its next visit, with those
// files, online and off, and never goes round in circles.
//   bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-first-page.mjs      (BEFORE=<another build's web/dist>)
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { browser } from "./a14-cases.mjs";
import { BUILD, KEY, PAGE, VERSION, driven, part, site, sleep } from "./offline-kit.mjs";

const { ok, done } = check("agents-first-page"), J = JSON.stringify;
if (KEY !== "./") { console.log("(no site in this checkout: its first page isn't checked)"); done(); process.exit(0); }
const BEFORE = process.env.BEFORE ?? join(import.meta.dirname, "..", "dist"), WAS = part("VERSION", readFileSync(join(BEFORE, "sw.js"), "utf8"));
const LATEX = existsSync(join(BEFORE, "sagebrush-latex.js"));
const S = site(), SITE = S.dir;
// (a pairing link's shape, web/workspace/hostlink/pair-url.ts; nothing answers at its port)
const LINK = `pair=${"A".repeat(26)}&host=${"b".repeat(26)}&key=${"k".repeat(43)}&port=4711`;

/** A tab in a browser of its own. */
async function visitor(f) {
  const B = await browser({});
  try { const P = await B.tab(); await f(P, driven(P, S)); } finally { await B.close?.(); }
}
const nav = `performance.getEntriesByType("navigation")[0]`;
/** `path` opened: where the browser ends up, once `until` holds there. */
async function lands(P, path, until, ms = 30_000) {
  await P.ev(`(window.__left = true)`);
  await P.send("Page.navigate", { url: S.origin + path });
  await P.until(`!window.__left && document.readyState === "complete" && (${until})`, ms).catch(() => {});
  return P.ev(`({ path: location.pathname, search: location.search, hash: location.hash, came: ${nav}.name.replace(location.origin, "") })`);
}
const ASKS = `!!document.querySelector("dialog[open] .sb-yes")`, UP = `!!document.querySelector("#editor .mb") && !document.body.classList.contains("first")`;
const NOTEBOOK = `location.pathname === "/notebook" && !!window.sagebrush && !!document.querySelector(".cell")`;

try {
  // ---- nothing of this site in the browser yet
  await visitor(async (P, { go, seen, keptBy, notebook, run, cells }) => {
    const first = await lands(P, "/", UP);
    ok(first.path === "/" && (await P.ev(`document.querySelector('script[type="module"][src]').getAttribute("src")`)) === `/agents/agents-${BUILD}.js`, "/ is the Agents page", first);
    ok(await P.ev(`fetch("/").then((r) => /frame-ancestors 'none'/.test(r.headers.get("content-security-policy")) && r.headers.get("x-frame-options") === "DENY")`), "…which no page may have in a frame");
    const pair = await lands(P, `/agents/#${LINK}`, ASKS);
    ok(pair.path === "/" && (await P.ev(ASKS)) && !/pair=|key=/.test(pair.hash), "a host's pairing link (/agents/#pair=…): the question at /, and the link off the address", { path: pair.path, hash: pair.hash.length });
    const chat = await lands(P, "/agents/?home&file=%2Fa%2Fb.md", UP);
    ok(chat.path === "/" && /[?&]home/.test(chat.came) && /file=%2Fa%2Fb\.md/.test(chat.came), "/agents/'s own addresses: the same at /", chat);

    // ---- the notebook page's addresses
    const z = Buffer.from(J(["6 * 7"])).toString("base64url");
    for (const [path, says] of [[`/#c=${z}`, `[...document.querySelectorAll(".cell textarea")].some((t) => t.value === "6 * 7")`], [`/#m=sage&c=${z}`, `[...document.querySelectorAll(".cell textarea")].some((t) => t.value === "6 * 7")`],
      ["/?open=/nothing-here.ipynb", "true"], ["/?nb=none", "true"], ["/?share=1", "true"], ["/?tex-doc=/articles/none.tex", "true", true]]) {
      const at = await lands(P, path, path.includes("tex-doc") ? `location.pathname === "/notebook"` : `${NOTEBOOK} && ${says}`);
      const q = path.slice(1).split("#")[0];
      ok(at.path === "/notebook" && at.came.split("#")[0] === "/notebook" + q && (await P.ev(says)), `${path.replace(z, "…")}: the notebook page, at /notebook, the address whole`, at);
    }
    // ---- a LaTeX document's address, and a code file's: opened here, in Home
    await lands(P, "/", UP);
    const ids = await P.ev(`(async () => { const w = window.__pageFiles.w, enc = (s) => new TextEncoder().encode(s);
      await w.create("/paper.tex", { content: enc("\\\\documentclass{article}\\n\\\\begin{document}\\nWords here.\\n\\\\end{document}\\n") }); await w.create("/sum.py", { content: enc("print(1 + 1)\\n") });
      return [(await w.stat("/paper.tex")).fid, (await w.stat("/sum.py")).fid]; })()`);
    const FRAME = `document.querySelector("#artifacts iframe.tex-frame")?.contentDocument?.querySelector(".tex-src")?.value`;
    for (const [q, shown, what] of [...(LATEX ? [["tex=" + ids[0], `/Words here/.test(${FRAME} ?? "")`, "a LaTeX document's"]] : []), ["code=" + ids[1], `/print\\(1 \\+ 1\\)/.test([...document.querySelectorAll("#artifacts textarea")].map((t) => t.value).join() + document.querySelector("#artifacts").innerText)`, "a code file's"]]) {
      const at = await lands(P, "/?" + q, `${UP} && ${shown}`, 40_000);
      ok(at.path === "/" && (await P.ev(shown)) && !/tex=|code=/.test(at.search) && /home/.test(at.search), `${what} own address: open in Home, and the address is Home's`, at);
    }
    await lands(P, "/?tex=0000000000000000", `/isn't in this browser's files/.test(document.querySelector("#toast").textContent)`);
    ok(await P.ev(`location.pathname === "/" && !/tex=/.test(location.search) && /isn't in this browser's files/.test(document.querySelector("#toast").textContent)`), "one of no file here: said, in Home");
    ok(await keptBy("notebook", VERSION), "the notebook page, once opened, is kept");
    ok(await keptBy(PAGE, VERSION), "…and so is the first page");

    // ---- without a network
    S.stop();
    ok(await go("") && await notebook() && await run("6 * 7", "42"), "no server: / is there, and runs a notebook", await cells());
    const off = await lands(P, `/agents/#${LINK}`, ASKS);
    ok(off.path === "/" && (await P.ev(ASKS)), "…a pairing link too, at /", off.path);
    // (once the address says where the page is: a link that differs from it only after the # loads nothing)
    await seen(`/[?&](home|chat)/.test(location.search)`);
    const nb = await lands(P, `/#c=${z}`, `${NOTEBOOK}`);
    ok(nb.path === "/notebook" && (await seen(`[...document.querySelectorAll(".cell textarea")].some((t) => t.value === "6 * 7")`)), "…and a notebook in its link, at /notebook", nb);
    S.start();
  });

  // ---- a browser that has the site as it was
  await visitor(async (P, { go, seen, keptBy, kept, update }) => {
    S.dir = BEFORE;
    await lands(P, "/", `!!window.sagebrush && !!document.querySelector(".cell textarea")`);
    await P.ev(`(() => { const t = document.querySelector(".cell textarea"); t.focus(); t.value = "11 * 11 # mine"; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    ok(await keptBy("sagebrush-worker.js", WAS), "before: the notebook page at /, its worker in charge", await kept(""));
    await sleep(2500);
    ok(await go("?ui=next", "/agents/") && await keptBy("agents/", WAS), "…the Agents page at /agents/, kept");
    // (the site is the new one; the worker still the one before: its script isn't asked for again yet)
    S.dir = SITE; S.asked.length = 0;
    S.failing = new Set(["sw.js"]);
    const pair = await lands(P, `/agents/#${LINK}`, ASKS);
    ok(pair.path === "/" && (await P.ev(ASKS)) && !/pair=|key=/.test(pair.hash), "the site as it is now, still with that worker: a pairing link asks, at /", pair.path);
    ok(S.asked.filter((p) => p === "index.html").length === 1, "…with the page asked for once", S.asked.filter((p) => /index\.html/.test(p)));
    await lands(P, "/", UP);
    ok(await P.ev(`${UP} && location.pathname === "/"`), "…and / is the new page at once");
    ok(await seen(`[...document.querySelectorAll("#side-files-body .ft-name")].length > 0`, 20_000), "…with the files made on the page before");
    const mine = await P.ev(`(async () => { const w = window.__pageFiles.w, l = (await w.list("/", { recursive: true })).filter((e) => e.kind === "notebook"); return (await Promise.all(l.map((e) => w.read(e.path)))).some((r) => r.content.cells.some((c) => c.code === "11 * 11 # mine")); })()`);
    ok(mine, "…what was typed there among them");
    // (without a network, that worker has only the page before: it's shown, not an error)
    S.stop();
    const was = await lands(P, "/", `!!window.sagebrush && !!document.querySelector(".cell")`);
    ok(was.path === "/" && (await P.ev(`!!document.querySelector(".cell")`)), "no server, still that worker: the page it has", was);
    S.start(); S.failing = new Set();
    await lands(P, "/", UP);
    await update();
    // (what the one before kept is taken over or let go by the new one once it's in charge, a file at a time)
    const first = await kept(PAGE);
    ok(first === VERSION && await keptBy("agents/", ""), "the new worker: the first page is kept before it takes over, and /agents/ no more", [first, await kept("agents/")]);
    S.stop();
    ok(await go("") && (await P.ev(`location.pathname`)) === "/", "no server: the new page");
    const off = await lands(P, `/agents/?home`, UP);
    ok(off.path === "/", "…also asked for at /agents/", off);
    ok(await P.ev(`document.body.innerText.length > 0 && !/isn't on this device/.test(document.body.innerText)`), "…whole");
    S.start();
    // (the board's way to the first page: no transition between two pages of which only one asks for it)
    await go("", "/board/");
    P.errors.splice(0);
    await P.ev(`(location.assign("/"), true)`);
    ok(await seen(`location.pathname === "/" && ${UP}`) && !P.errors.length, "from a whiteboard to /: nothing goes wrong", P.errors);
  });
} finally { try { S.stop(); } catch {} }
done();
