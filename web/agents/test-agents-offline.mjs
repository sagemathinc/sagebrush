// ci: web-runner-sync.1 order=65 runner=bun chrome
// The Agents page without a network, in headless Chromium on the built page: opened once, then the server gone, a reload
// shows it, its chats, its files, and a notebook that runs; a whiteboard and the LaTeX editor once each was opened, and
// before that a page that says so. All it is made of is of one build: another build's page, script or worker, all or some
// of them there, never leaves a mix behind, and a newer build whose files can't all be had takes nothing away.
//   bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-offline.mjs
import { check } from "../../host/test/kit.mjs";
import { browser } from "./a14-cases.mjs";
import { BUILD, KEY, PAGE, PAGE_HEADERS, PYTHON, SCRIPT, VERSION, build, driven, file, part, site, sleep } from "./offline-kit.mjs";

const { ok, done } = check("agents-offline");
const NEXT = build(2), THIRD = build(3, { "board/examples/sagebrush.board.json": ["board/examples/sagebrush.board.json", file("board/examples/sagebrush.board.json") + "\n"] }), S = site(), { start, stop } = S;

const B = await browser({});
try {
  const P = await B.tab();
  const { seen, go, run, notebook, kept, keptBy, made, cells, update } = driven(P, S);
  const errors = () => P.errors.splice(0);

  // ---- opened once
  ok(await go(), "the page opens");
  ok(await keptBy(PAGE, VERSION), "that one visit is enough: it is kept", await kept(PAGE));
  ok(await notebook() && await run("6 * 7", "42"), "a notebook opens and runs");
  await sleep(1500);
  await go("?ui=next&new");
  await P.ev(`document.querySelector("#editor .mb-block")?.click()`);
  await seen(`!!document.querySelector("#editor textarea")`);
  await P.ev(`(document.querySelector("#editor textarea").focus(), true)`);
  await P.send("Input.insertText", { text: "words of mine" });
  await sleep(1500);
  const all = part("PAGES")[KEY];
  ok(all.includes(SCRIPT) && all.includes("agents/bookmarks.js") && (await Promise.all(all.map((f) => kept(f)))).every((v) => v === VERSION), "all of it: its script, its parts and the notebook with it", all);
  ok(PYTHON.length === 5 && (await Promise.all(PYTHON.map((f) => keptBy(f, VERSION)))).every(Boolean), "…and what every Python cell needs", PYTHON);

  // ---- the server gone
  stop();
  errors();
  ok(await go() && (await made()) === `${BUILD} ${BUILD}`, "no server, a reload: the page", await P.ev(`document.title + document.body.innerText.slice(0, 200)`));
  ok(await seen(`[...document.querySelectorAll("#threads .thread")].length > 0`) && await seen(`[...document.querySelectorAll("*")].some((e) => !e.children.length && /^Untitled.*ipynb$/.test(e.textContent) && e.getClientRects().length)`), "its chats and files");
  ok(await seen(`JSON.stringify(localStorage).includes("words of mine")`), "the words not sent yet are kept");
  const h = await P.ev(`fetch("/${PAGE}").then((r) => ({ csp: r.headers.get("content-security-policy"), frame: r.headers.get("x-frame-options"), coep: r.headers.get("cross-origin-embedder-policy") }))`);
  ok(h.csp === PAGE_HEADERS["/" + PAGE]["Content-Security-Policy"] && /frame-ancestors 'none'/.test(h.csp) && h.frame === "DENY" && h.coep === "require-corp", "with the headers the site gives it", h);
  for (const q of ["?ui=next&home", "?ui=next&new", "index.html?ui=next"]) ok(await go(q), `…at ${q}`);
  await go("?ui=next&new");
  const at = await P.ev(`(() => { const r = document.querySelector("#editor .mb-block, #editor .mb").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  ok(await seen(`!!document.querySelector("#editor .me-c")`), "…writing a message, with the Markdown editor", await P.ev(`document.querySelector("#editor")?.innerHTML.slice(0, 300)`));
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  ok(await go(), "…on a phone's screen");
  await P.send("Emulation.clearDeviceMetricsOverride");
  ok(await notebook() && await run("6 * 7000", "42000"), "a new notebook opens, and runs", await cells());
  // (its first run is pressed before the page can know that the sandbox isn't to be had: that one press is enough, and it runs once)
  ok(await go() && await notebook() && await run(`n = globals().get("n", 0) + 1; print("time", n)`, "time 1") && !(await sleep(4000), await P.ev(`/wasn't run|time 2/.test([...document.querySelectorAll(".cell")].map((c) => c.innerText).join())`)), "…Run pressed at once, one time: it waits, and runs once", await cells());
  ok(!errors().length, "nothing of the page went wrong", P.errors);

  // ---- a page not opened yet says so; once opened, it's there too
  await go("", "/board/");
  ok(/isn't on this device yet/.test(await P.ev(`document.body.innerText`)), "a whiteboard never opened: it says so", await P.ev(`document.body?.innerText.slice(0, 200)`));
  // (the page is another build's, of the same length, as while a deploy goes round: it isn't kept as this one's)
  S.other = new Map([["board/index.html", Buffer.from(file("board/index.html").toString().replace(/doctype/i, (w) => (w === "doctype" ? "DOCTYPE" : "doctype")))]]);
  // (and the board /board/ shows can't be had, here and at the next visit)
  const EXAMPLE = "board/examples/sagebrush.board.json";
  S.failing = new Set([EXAMPLE]);
  start();
  await go("", "/board/");
  ok(await keptBy("board/board.js", VERSION), "a whiteboard of another build, online: its script is the same, and kept");
  await sleep(1500);
  ok((await kept("board/")) === "", "…its page isn't this build's, and isn't kept", await kept("board/"));
  S.other = new Map();
  // (the page is kept without it, and so a person's own boards open)
  await go("?new=python", "/board/");
  ok(await seen(`/^\\?doc=local:/.test(location.search) && !!window.sagebrush?.board`) && await keptBy("board/", VERSION), "this build's, opened once at a new board, while the default whiteboard fails: the page is kept…");
  ok((await kept(EXAMPLE)) === "", "…without the default whiteboard");
  const mine = await P.ev(`location.search`);
  stop();
  ok(await go(mine, "/board/") && await seen(`!!window.sagebrush?.board?.snapshot()`), "…and without a server the person's own board opens", await P.ev(`document.body.innerText.slice(0, 300)`));
  S.failing = new Set();
  start();
  await go("", "/board/");
  ok(await keptBy(EXAMPLE, VERSION), "the default whiteboard there again: kept at the page's next visit");
  await go("", "/");
  await P.ev(`import("/sagebrush-latex.js").then(() => true)`);
  ok(await keptBy("sagebrush-latex.js", VERSION) && (await kept("sagebrush-latex-worker.js")) === VERSION, "the LaTeX editor too, with all its parts");
  stop();
  await go("", "/board/");
  ok(await seen(`!!document.querySelector("canvas, svg, .board, #board") && !/isn't on this device/.test(document.body.innerText)`), "…it opens without a server");
  const example = JSON.parse(file(EXAMPLE)), shown = `window.sagebrush?.board?.snapshot().items.some((item) => item.id === ${JSON.stringify(example.nodes[0].id)})`;
  ok(await seen(shown), "…with the default whiteboard's contents", await P.ev(`document.body.innerText.slice(0, 300)`));
  await go("", "/board");
  ok(await seen(`location.pathname === "/board/" && ${shown}`), "…and at /board, without the last slash", await P.ev(`location.pathname + " " + document.body.innerText.slice(0, 300)`));
  // (the editor in earnest: a new document from Home, typeset)
  await go("?ui=next&home");
  await P.ev(`(document.querySelector('#home [data-home="latex"]').click(), true)`);
  const tex = `document.querySelector(".tex-frame")?.contentDocument`;
  ok(await seen(`!!${tex}?.querySelector("textarea.tex-src")`), "…a new LaTeX document too");
  await P.ev(`(() => { const t = ${tex}.querySelector("textarea.tex-src"); t.focus(); t.value = "\\\\documentclass{article}\\n\\\\begin{document}\\nTypeset here: $x^2 + 1$\\n\\\\end{document}\\n"; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  ok(await seen(`[...${tex}.querySelectorAll(".katex")].some((e) => e.getClientRects().length && /Typeset here/.test(e.parentElement.closest("p, div").textContent))`), "…and it is typeset", await P.ev(`${tex}.body.innerText.slice(0, 600)`));

  // ---- another build
  // (its page is there and its worker isn't yet: what is kept stays whole)
  S.other = NEXT.files; S.failing = new Set(["sw.js"]);
  start();
  ok(await go() && (await made()) === `${NEXT.id} ${NEXT.id}`, "a newer build: its page at once", await made());
  // (a page kept or still open asks for its own script, which the site has no more)
  S.failing.add(SCRIPT);
  ok(await P.ev(`fetch("/${SCRIPT}").then((r) => r.status)`) === 200, "…and the build before still has its script, though the site hasn't");
  await sleep(2500);
  stop();
  ok(await go() && (await made()) === `${BUILD} ${BUILD}`, "its worker not had: without a server, the build before, whole", await made());
  // (its worker is there and its script fails: it doesn't take over)
  S.failing = new Set([NEXT.script]);
  start();
  await go("", "/agents/connect/");
  await update();
  stop();
  ok(await go() && (await made()) === `${BUILD} ${BUILD}`, "its script not had: the build before, whole", await made());
  // (all of it)
  S.failing = new Set();
  start();
  ok(await go() && (await made()) === `${NEXT.id} ${NEXT.id}`, "all of it there: the newer page");
  await update();
  ok(await keptBy(PAGE, NEXT.id) && !(await kept(SCRIPT)), "…and it is what's kept, the other gone", [await kept(PAGE), await kept(SCRIPT)]);
  stop();
  ok(await go() && (await made()) === `${NEXT.id} ${NEXT.id}`, "without a server: the newer one, whole", await made());
  // (an open page says a newer one is there)
  S.other = THIRD.files;
  start();
  await P.ev(`window.__sbCheckPageBuild()`);
  ok(await seen(`document.body.classList.contains("page-stale") && !document.querySelector("#page-reload").hidden`), "an open page is told of the next one as before");
  // (a newer build whose default whiteboard can't be had takes over all the same, the board page with it)
  S.failing = new Set([EXAMPLE]);
  await update();
  ok(await keptBy("board/", THIRD.id) && (await kept(EXAMPLE)) === "", "a newer build, its default whiteboard not had: it takes over, and the board page is kept", [await kept("board/"), await kept(EXAMPLE)]);
} finally { try { stop(); } catch {} await B.close?.(); }
done();
