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
// (the notebook page's script as web/_headers has it: named by its bytes, ?h=, it is asked of the server once)
S.aged.add("sagebrush-app.js");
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
      ["/?open=/nothing-here.ipynb", "true"], ["/?share=1", "true"], ["/?tex-doc=/articles/none.tex", "true", true]]) {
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
    ok(await keptBy("notebook", VERSION), "the notebook page, once opened, is kept");
    const sent = S.asked.filter((p) => p === "sagebrush-app.js").length;
    ok(sent === 1, "…its script sent once, to the page and for keeping", sent);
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

  // ---- a pairing address stays on the first page (old-address.js, workspace/pair-handoff.ts)
  await visitor(async (P, { seen }) => {
    const HREF = `location.pathname + location.search + location.hash`;
    for (const path of [`/agents/?${LINK}`, `/?${LINK}`, `/?${LINK}&reactive=0`]) {
      const at = await lands(P, path, UP), said = await seen(`/servers can log/.test(document.body.innerText)`, 10_000), href = await P.ev(HREF);
      ok(at.path === "/" && said && !/pair=|key=|host=/.test(href), `${path.split("?")[0]}?pair=…&host=…${/reactive/.test(path) ? "&reactive=0" : ""}: stays at /, and is answered there`, { said, path: at.path, left: /pair=|key=|host=/.test(href) });
    }
    const AGENT = "pair=123-456&port=4711", says = [], FORM = `document.querySelector(".sbag-box")`;
    for (const path of [`/?${AGENT}`, `/agents/?${AGENT}`, `/board/?${AGENT}`]) {
      await P.send("Page.navigate", { url: "about:blank" });
      await lands(P, path, `location.pathname === "/" && !!${FORM}?.querySelector("input")?.value`);
      says.push(await P.ev(`({ path: location.pathname, box: ${FORM}?.innerText ?? "", link: ${FORM}?.querySelector("input")?.value ?? "", left: /pair=|port=/.test(${HREF}) || sessionStorage.getItem("sb-pair-handoff-v1") !== null, chat: !document.body.classList.contains("file-main") })`));
      const x = says.at(-1);
      ok(x.path === "/" && /Connect an agent/.test(x.box) && /123-456/.test(x.link) && x.chat && !x.left && x.link === says[0].link, `an agent's link, ${path.split("?")[0]}?pair=…&port=…: Connect at /, filled in, beside a chat`, x);
    }
  });

  // ---- every address the site's first page had when it was the notebook page: what opens there now, walked online, without a
  //      network, with the service worker from before still in charge, and in a browser that had the site as it was
  const z = Buffer.from(J(["6 * 7"])).toString("base64url"), CODE = `[...document.querySelectorAll(".cell textarea")].some((t) => t.value === "6 * 7")`;
  const KINDS = ["first.py", "calc.sage", "notes.md", "words.txt", "settings.ini", "README", "table.csv", "run.m", ...(LATEX ? ["paper.tex"] : [])];
  // (what the pane shows, the LaTeX editor's frame included; what is said)
  const SHOWN = `(() => { const out = [...document.querySelectorAll("#artifacts")].map((e) => e.innerText); for (const e of document.querySelectorAll("#artifacts *")) if (e.getClientRects().length && (e.value || e.tagName === "IFRAME")) out.push(e.value || e.contentDocument?.querySelector(".tex-src")?.value || ""); return out.join(); })()`;
  const SAID = `document.querySelector("#toast").textContent`, NONE = `document.body.classList.contains("home-empty") && !/text of /.test(${SHOWN})`, HERE = `document.body.innerText`;
  const file = (n) => [`that file (${n})`, (ids) => `/?${/\.tex$/.test(n) ? "tex" : "code"}=${ids[n]}`, `${UP} && ${SHOWN}.includes("text of ${n}") && ![...${SHOWN}.matchAll(/text of ([\\w.]+)/g)].some((m) => m[1] !== "${n}") && !/code=|tex=/.test(location.search)`];
  const none = (what, k, id, why) => [`none, and why (${what})`, (ids) => `/?${k}=${id(ids)}`, `${UP} && ${why}.test(${SAID}) && ${NONE}`];
  const GONE = "/isn't among the files here/", kept = (k, v) => `localStorage.getItem("sagebrush-${k}") === "${v}"`;
  // [what must open, the address, how that is seen, whether at /notebook, not also without a network]
  const TABLE = [
    ["Home", "/", UP], ["Home", "/index.html", UP], ["Home", "/?home", UP], ["a new chat", "/?new", `${UP} && /chat=/.test(location.search)`],
    // (a file's: one after the other, so the one before is what Home had open)
    file(KINDS[0]), none("in Trash", "code", (ids) => ids["binned.txt"], "/is in Trash/"), ...KINDS.slice(1).map(file), none("deleted", "code", (ids) => ids["gone.txt"], GONE),
    file(KINDS[1]), none("no file's", "tex", () => "0000000000000000", GONE), file(KINDS[0]), none("a folder's", "code", (ids) => ids.folder || "folder", GONE), file(KINDS[2]), none("empty", "code", () => "", GONE),
    // (Share's Open my copy, even after a move and another notebook put at the old name)
    ...["/", "/index.html"].map((page) => ["the moved notebook in Home", (ids) => page + "?nb=" + ids.nb,
      `${UP} && ${SHOWN}.includes("# in mine.ipynb") && !${SHOWN}.includes("# replacement") && !new URLSearchParams(location.search).has("nb") && new URLSearchParams(location.search).get("file") === "/moved.ipynb"`]),
    none("notebook in Trash", "nb", (ids) => ids.trashed, "/is in Trash/"),
    none("missing notebook", "nb", () => "none", "/isn't in this browser/"),
    // (the notebook page's own)
    ...[["the notebook in it", `/#c=${z}`, CODE], ["the notebook in it", `/#m=sage&c=${z}`, CODE], ["the notebook in it", `/index.html#c=${z}`, CODE],
      ["what is wrong with it", "/#c=abc", `/it is damaged or cut short/.test(${HERE})`],
      ["that it isn't there", "/?openas=/none.md&fid=x", `/none\\.md as a notebook: it isn't there any more/.test(${HERE})`],
      ["what is wrong with it", "/?open=/nothing-here.ipynb", `/The notebook this link names couldn't be opened/.test(${HERE})`], ["the notebook page", "/?share=1", "true"], ["what is wrong with it", "/?resume=none&at=1", `/can't be resumed/.test(${HERE})`],
      ["the notebook page", "/?remote=1", "true"], ["the notebook page", "/?host=" + "b".repeat(25) + "a", "true"], ["the notebook page", "/?rnames=0", "true"],
      ["its choice kept", "/?reactive=0", kept("reactive", 0)], ["its choice kept", "/?phone=1", kept("phone", 1)], ["both choices kept", "/?reactive=1&phone=0", `${kept("reactive", 1)} && ${kept("phone", 0)}`],
      ["its choice kept", "/?fallback-runtimes=0", kept("fallback-runtimes", 0)], ["the notebook tips", "/?home#tips", `document.documentElement.classList.contains("landing") && !!document.getElementById("tips")?.getClientRects().length`],
    ].map(([what, path, until]) => [what, path, `${NOTEBOOK} && ${until}`, true]),
    ["the LaTeX document's own page", "/?tex-doc=/articles/none.tex", `location.pathname === "/notebook"`, true, true],
  ];
  /** Files of each kind and a notebook, made on the page that is open, and one in Trash and one deleted: their ids by their names. */
  const made = async (P) => {
    await P.until(`!!window.__pageFiles?.w`);
    return P.ev(`(async () => { const w = window.__pageFiles.w, enc = (s) => new TextEncoder().encode(s), out = {};
      for (const n of ${J([...KINDS, "gone.txt", "binned.txt"])}) { await w.create("/" + n, { content: enc("text of " + n + "\\n") }); out[n] = (await w.stat("/" + n)).fid; }
      await w.remove("/binned.txt"); const g = await w.remove("/gone.txt"); await w.emptyTrash([g.path]);
      await w.mkdir("/folder"); out.folder = (await w.stat("/folder")).fid ?? "";
      await w.create("/mine.ipynb", { content: { cells: [{ id: "c1", type: "code", code: "# in mine.ipynb", outputs: [] }] } }); out.nb = (await w.stat("/mine.ipynb")).ref;
      await w.rename("/mine.ipynb", "/moved.ipynb");
      await w.create("/mine.ipynb", { content: { cells: [{ id: "other", type: "code", code: "# replacement", outputs: [] }] } });
      await w.create("/trashed.ipynb", { content: { cells: [] } }); out.trashed = (await w.stat("/trashed.ipynb")).ref; await w.remove("/trashed.ipynb");
      return out; })()`);
  };
  const walk = async (P, ids, how, off = false) => {
    for (const [what, path, until, nb, online] of TABLE) {
      if (off && online) continue;
      const at = typeof path === "string" ? path : path(ids), t0 = Date.now(), got = await lands(P, at, `location.pathname === "${nb ? "/notebook" : "/"}" && ${until}`, 20_000);
      const there = await P.ev(`location.pathname === "${nb ? "/notebook" : "/"}" && !!(${until})`);
      ok(there && !P.errors.length, `${how}: ${at.replace(z, "…").replace(/=[0-9a-f-]{16,}/, "=…")}: ${what}`, { got, ms: Date.now() - t0, errors: P.errors.splice(0), said: await P.ev(`document.querySelector("#toast, #status")?.textContent`), shown: (await P.ev(SHOWN)).slice(0, 200) });
    }
  };
  await visitor(async (P, { keptBy }) => {
    await lands(P, "/", UP);
    const ids = await made(P);
    await walk(P, ids, "online");
    // (a link that leads nowhere, and Home on the next visit: the file it had open)
    const [, was, shows] = file(KINDS[0]);
    await lands(P, was(ids), shows); await lands(P, "/?code=0000000000000000", `${GONE}.test(${SAID})`); await lands(P, "/", `${UP} && ${shows}`);
    ok(await P.ev(shows), "a link that leads nowhere, then / again: the file that was open before", (await P.ev(SHOWN)).slice(0, 200));
    ok(await keptBy(PAGE, VERSION) && await keptBy("notebook", VERSION), "(both pages kept)");
    S.stop();
    await walk(P, ids, "no network", true);
    S.start();
  });

  // A second tab moves the notebook after Home has looked up the link, before the editor reads the path.
  await visitor(async (P, { seen }) => {
    const Q = await P.B.tab();
    await lands(Q, "/", UP);
    const ids = await made(Q);
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      const replace = history.replaceState.bind(history);
      history.replaceState = (...args) => {
        const link = new URLSearchParams(location.search).has("nb");
        replace(...args);
        if (!link || new URLSearchParams(location.search).has("nb")) return;
        const w = window.__pageFiles.w, stat = w.stat.bind(w);
        const wait = new Promise(done => { window.resumeOpen = done; });
        w.stat = async (path, ...opts) => {
          if (path === "/moved.ipynb") await wait;
          return stat(path, ...opts);
        };
      };
    })()` });
    await lands(P, `/?nb=${ids.nb}`, "!!window.resumeOpen");
    await Q.ev(`(async () => {
      const w = window.__pageFiles.w;
      await w.rename("/moved.ipynb", "/elsewhere.ipynb");
      await w.create("/moved.ipynb", { content: { cells: [{ id: "new", type: "code", code: "# swapped", outputs: [] }] } });
    })()`);
    await P.ev("window.resumeOpen()");
    const refused = `/notebook this link names has moved/.test(${SHOWN})`, swapped = `${SHOWN}.includes("# swapped")`;
    await seen(`${refused} || ${swapped}`);
    ok(await P.ev(`${refused} && !${swapped}`), "a notebook link checked before a move refuses the replacement at its old path", (await P.ev(SHOWN)).slice(0, 300));
  });

  // ---- a first visit by a link to a notebook
  await visitor(async (P, { keptBy }) => {
    ok((await lands(P, `/#c=${z}`, `${NOTEBOOK} && ${CODE}`)).path === "/notebook" && (await keptBy("notebook", VERSION)), "a first visit by a link that carries a notebook: the notebook page is kept");
    ok((await P.ev(`["homelink", "aboutlink", "tipslink"].map((id) => { const u = new URL(document.getElementById(id).href); return u.pathname + u.search + u.hash; }).join()`)) === "/notebook?home,/notebook?home,/notebook?home#tips", "that page's About and tips lead to its own");
    S.stop();
    ok((await lands(P, `/#c=${z}`, `${NOTEBOOK} && ${CODE}`)).path === "/notebook" && (await P.ev(CODE)), "…and that link again without a network, the first page never opened: that notebook");
    ok((await lands(P, "/", NOTEBOOK)).path === "/notebook", "…/ too: the page that is here");
    for (const path of ["/?chat=one", "/?home&file=%2Fa.md", "/?code=0000000000000000", "/?pair=123-456&port=4711"]) {
      await lands(P, path, `/You're offline/.test(document.body.innerText)`, 10_000);
      ok(await P.ev(`location.pathname === "/" && /You're offline/.test(document.body.innerText)`), `…but not ${path}, the first page's own: said that it isn't on this device`);
    }
    S.start();
  });

  // ---- a connection that saves data: the first page is kept all the same
  await visitor(async (P, { keptBy, go }) => {
    await P.send("Network.setCacheDisabled", { cacheDisabled: false }).catch(() => {});
    S.other.set("sw.js", Buffer.from(readFileSync(join(SITE, "sw.js"), "utf8").replaceAll("navigator.connection?.saveData", "true")));
    await lands(P, "/", UP);
    ok(await keptBy(PAGE, VERSION), "saving data: the first page is kept");
    S.stop();
    ok(await go("") && (await P.ev(`location.pathname`)) === "/", "…and there without a network");
    S.start(); S.other.delete("sw.js");
  });

  // ---- the installed app opened with files: at / by the manifest it was installed with, at /notebook by today's
  for (const [path, page] of [["/", UP], ["/notebook", NOTEBOOK]]) await visitor(async (P) => {
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const files = ${J([["example.py", "print('launched')\n"], ["mine.ipynb", J({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ id: "a", cell_type: "code", source: "print('in it')", metadata: {}, outputs: [], execution_count: null }] })]])}.map(([n, t]) => ({ kind: "file", name: n, getFile: async () => new File([t], n) }));
      Object.defineProperty(window, "launchQueue", { value: { setConsumer(f) { window.__launched = Promise.resolve(f({ files })); } }, configurable: true }); })()` });
    const has = (t) => `[...document.querySelectorAll(".cell textarea, #artifacts textarea")].some((e) => e.value.includes(${J(t)}))`;
    const at = await lands(P, path, `${page} && ${has("print('in it')")}`);
    ok(at.path === path && (await P.ev(has("print('in it')"))), `the installed app opened with files at ${path}: the last is shown`, { at, said: await P.ev(`document.querySelector("#toast, #status")?.textContent`) });
    if (path === "/") ok(await P.ev(`window.__pageFiles.w.list("/").then((l) => ["/example.py", "/mine.ipynb"].every((n) => l.some((e) => e.path === n)))`), "…and each is among the files");
  });

  // ---- the notebook page opened while a newer worker is on its way, which the one in charge knows nothing of
  await visitor(async (P, { seen, keptBy }) => {
    S.dir = BEFORE;
    await lands(P, "/", `!!window.sagebrush && !!document.querySelector(".cell textarea")`);
    await keptBy("sagebrush-worker.js", WAS);
    await lands(P, "/agents/", UP);
    await keptBy("agents/", WAS);
    S.dir = SITE;
    S.slow.set(`agents/agents-${BUILD}.js`, sleep(3500)); S.slow.set("sagebrush-console.js", sleep(3500));
    ok((await lands(P, "/?share=1", NOTEBOOK)).path === "/notebook" && (await keptBy("notebook", VERSION)), "the notebook page opened during the worker's update: kept by the new one");
    S.stop();
    ok((await lands(P, "/?share=1", NOTEBOOK)).path === "/notebook", "…and there without a network");
    S.start(); S.slow.clear();
    S.dir = SITE;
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
    const ids = await made(P);
    await walk(P, ids, "the worker from before");
    await lands(P, "/", UP);
    // (without a network, that worker has only the page before: it's shown, not an error)
    S.stop();
    const was = await lands(P, "/", `!!window.sagebrush && !!document.querySelector(".cell")`);
    ok(was.path === "/" && (await P.ev(`!!document.querySelector(".cell")`)), "no server, still that worker: the page it has", was);
    S.start(); S.failing = new Set();
    await lands(P, "/", UP);
    await update();
    // (what the one before kept is taken over or let go by the new one once it's in charge, a file at a time)
    ok(await keptBy(PAGE, VERSION) && await keptBy("agents/", ""), "the new worker: the first page is kept before it takes over, and /agents/ no more", [await kept(PAGE), await kept("agents/")]);
    S.stop();
    ok(await go("") && (await P.ev(`location.pathname`)) === "/", "no server: the new page");
    const off = await lands(P, `/agents/?home`, UP);
    ok(off.path === "/", "…also asked for at /agents/", off);
    ok(await P.ev(`document.body.innerText.length > 0 && !/isn't on this device/.test(document.body.innerText)`), "…whole");
    S.start();
    await lands(P, "/notebook", NOTEBOOK);
    ok(await keptBy("notebook", VERSION), "/notebook, once opened, is kept");
    S.stop();
    await walk(P, ids, "after the update, no network", true);
    S.start();
    // (the board's way to the first page: no transition between two pages of which only one asks for it)
    await go("", "/board/");
    P.errors.splice(0);
    await P.ev(`(location.assign("/"), true)`);
    ok(await seen(`location.pathname === "/" && ${UP}`) && !P.errors.length, "from a whiteboard to /: nothing goes wrong", P.errors);
  });
} finally { try { S.stop(); } catch {} }
done();
