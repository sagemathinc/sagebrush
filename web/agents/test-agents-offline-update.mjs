// ci: web-runner-sync.1 order=66 runner=bun chrome
// What the Agents page keeps for a time without a network, where it is easily missed (test-agents-offline has the rest),
// in headless Chromium on the built page: a whiteboard and the LaTeX editor opened before the service worker is there, a
// whiteboard as the very first page; and another build that comes as a whole or not at all: with the library's files that
// every Python cell needs, never with the last build's bytes from the browser's own cache or from a server that still has
// them, and nothing of it in the place of what the build before kept.
//   bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-offline-update.mjs
import { check } from "../../host/test/kit.mjs";
import { browser } from "./a14-cases.mjs";
import { BUILD, PYTHON, VERSION, build, driven, file, sha, site, sleep } from "./offline-kit.mjs";

const { ok, done } = check("agents-offline-update");
const CORE = PYTHON.find((f) => /core\.src\./.test(f)), ANALYZER = "sagebrush-analyze.js", PART = "agents/memory.js", ICON = "icons/icon-192.png";
const twice = (p) => Buffer.concat([file(p), Buffer.from("\n")]), named = (p, b) => p.replace(/[0-9a-f]{16}(?=\.json$)/, sha(b).slice(0, 16));
// (as long as this build's, and it does the same: its last byte, a line's end, is a space)
const sameLength = Buffer.from(file(ANALYZER)); sameLength[sameLength.length - 1] = 32;
const core = twice(CORE), NEWCORE = named(CORE, core);

/** A browser of its own on a site of its own. */
const scene = async (what, f) => {
  const S = site(), B = await browser({});
  try { const P = await B.tab(); await f({ S, P, ...driven(P, S) }); } catch (e) { ok(false, `${what}: ${e?.stack ?? e}`); } finally { try { S.stop(); } catch {} await B.close?.(); }
};
// (the page opened once, its notebook run, all of it kept; then a page that isn't kept, from where another build is asked for)
const kept1 = async (D) => {
  await D.go();
  const all = await D.keptBy("agents/", VERSION) && (await Promise.all(PYTHON.map((f) => D.keptBy(f, VERSION)))).every(Boolean);
  await D.go("", "/agents/connect/");
  return all;
};
const works = async (D, id) => {
  D.S.stop();
  const page = await D.go(), made = await D.made();
  const ran = await D.notebook() && await D.run("6 * 7", "42");
  return [page && made === `${id} ${id}` && ran, { made, ran, cells: await D.cells() }];
};

/** A whiteboard's document as it's drawn there (null while it isn't), and where to open it by itself. */
const doc = (w = "window") => `((w) => { const d = w?.sagebrush?.board?.snapshot?.().doc; return d ? JSON.stringify(d.objects ?? d) : null; })(${w})`;
const FRAME = `[...document.querySelectorAll("iframe")].find((f) => /\\/board\\//.test(f.src))`;
const boardOpen = async (D) => {
  await D.home("board");
  if (!(await D.seen(`!!${doc(`${FRAME}?.contentWindow`)}`))) return null;
  return D.P.ev(`(() => { const u = new URL(${FRAME}.src); return { at: "?doc=" + encodeURIComponent(u.searchParams.get("doc")), doc: ${doc(`${FRAME}.contentWindow`)} }; })()`);
};
/** That one again, by itself: its document is there, the same. */
const reopened = async (D, b) => { await D.go(b.at, "/board/"); const there = await D.seen(`!!${doc()}`), now = there ? await D.P.ev(doc()) : null; return [there && now === b.doc, { was: b.doc, now, page: await D.P.ev(`document.body.innerText.slice(0, 200)`) }]; };
const TEX = `!!document.querySelector(".tex-frame")?.contentDocument?.querySelector("textarea.tex-src")`;

// (two at a time: each has a browser of its own)
const scenes = [
  () => scene("opened before the worker", async (D) => {
    const { S, P } = D;
    let go;
    S.slow.set("offline-inventory.json", new Promise((r) => (go = r)));
    const b = await boardOpen(D);
    ok(b, "a whiteboard opened before the service worker is there");
    await D.shut();
    await D.home("latex");
    ok(await D.seen(TEX), "…and a LaTeX document");
    ok(await D.shut() && !(await P.ev(`!!navigator.serviceWorker.controller`)), "…each closed again at once, before the worker is there");
    await sleep(3000);
    go();
    ok(await D.keptBy("board/", VERSION) && await D.keptBy("sagebrush-latex.js", VERSION), "once it is, both are kept", [await D.kept("board/"), await D.kept("sagebrush-latex.js")]);
    ok(await D.keptBy("agents/", VERSION), "…beside the page itself");
    S.stop();
    await D.home("latex");
    ok(await D.seen(TEX), "without a server the editor opens");
    ok(...(([a, x]) => [a, "…and the whiteboard, with what is on it", x])(await reopened(D, b)));
  }),
  () => scene("the worker there first", async (D) => {
    const { S, P } = D;
    // (its script comes only once the worker is there, and it's closed as soon as it's drawn)
    const go = {};
    for (const p of ["board/board.js"]) S.slow.set(p, new Promise((r) => (go[p] = r)));
    S.slow.set("offline-inventory.json", new Promise((r) => (go.worker = r)));
    await D.go();
    const opening = boardOpen(D);
    ok(await D.seen(`!!${FRAME}`) && !(await P.ev(`!!navigator.serviceWorker.controller`)), "a whiteboard asked for before the service worker is there");
    go.worker();
    ok(await D.seen(`!!navigator.serviceWorker.controller`), "…which comes while its script does");
    await sleep(3000);
    go["board/board.js"]();
    const b = await opening;
    ok(b && await D.shut(), "…closed as soon as it's there");
    ok(await D.keptBy("board/", VERSION), "it's kept");
    S.stop();
    ok(...(([a, x]) => [a, "…and opens without a server, with what is on it", x])(await reopened(D, b)));
  }),
  () => scene("then the notebook", async (D) => {
    const { S, P } = D;
    let go;
    S.slow.set("offline-inventory.json", new Promise((r) => (go = r)));
    await D.go("?new=python", "/board/");
    ok(await D.seen(`!!${doc()}`) && !(await P.ev(`!!navigator.serviceWorker.controller`)), "a whiteboard by itself, before the service worker is there");
    const b = { at: await P.ev(`location.search`), doc: await P.ev(doc()) };
    await sleep(500);
    await D.go("", "/");
    go();
    ok(await D.keptBy("board/", VERSION), "the notebook page opened in its place has it kept", await P.ev(`localStorage.getItem("sb-keep-offline")`));
    ok(await D.seen(`localStorage.getItem("sb-keep-offline") === null`), "…and what was written down is gone");
    S.stop();
    ok(...(([a, x]) => [a, "…so it opens without a server", x])(await reopened(D, b)));
  }),
  () => scene("a whiteboard first", async (D) => {
    await D.go("?new=python", "/board/");
    ok(await D.seen(`!!${doc()}`) && await D.keptBy("board/", VERSION), "a whiteboard as the very first page is kept");
    const b = { at: await D.P.ev(`location.search`), doc: await D.P.ev(doc()) };
    D.S.stop();
    ok(...(([a, x]) => [a, "…and opens without a server", x])(await reopened(D, b)));
  }),
  () => scene("a new library", async (D) => {
    const { S } = D, NEXT = build("core", { [CORE]: [NEWCORE, core] });
    ok(await kept1(D), "(this build, kept whole)");
    S.other = NEXT.files; S.failing = new Set([NEWCORE]); S.asked = [];
    await D.update();
    ok((await D.kept("agents/")) === VERSION && S.asked.includes(NEWCORE), "another build whose Python file can't be had: the build before stays", [await D.kept("agents/"), S.asked]);
    S.failing = new Set(); S.asked = [];
    await D.update();
    ok(await D.keptBy("agents/", NEXT.id), "it can: the new one is kept");
    const all = PYTHON.map((f) => (f === CORE ? NEWCORE : f)), there = await Promise.all(all.map((f) => D.keptIn(f, NEXT.id)));
    ok(there.every(Boolean), "…with what every Python cell needs, at once", there);
    ok(!S.asked.some((f) => PYTHON.includes(f)), "…the files that are the same not asked for again", S.asked);
    S.stop();
    ok(await D.P.ev(`fetch("/${NEWCORE}").then((r) => r.status, (e) => e.message)`) === 200, "…and without a server the new one is given");
  }),
  () => scene("an old analyzer", async (D) => {
    const { S } = D, NEXT = build("analyzer", { [ANALYZER]: [ANALYZER, twice(ANALYZER)] });
    ok(await kept1(D), "(this build, kept whole)");
    S.other = new Map(NEXT.files); S.other.delete(ANALYZER);
    await D.update();
    ok((await D.kept("agents/")) === VERSION, "a server that still gives the last build's analyzer: the new build doesn't take over", await D.kept("agents/"));
    ok(...(([a, b]) => [a, "…and the build before works without a server", b])(await works(D, BUILD)));
    S.other = NEXT.files; S.start();
    await D.go("", "/agents/connect/");
    await D.update();
    ok(await D.keptBy("agents/", NEXT.id), "given the right one, it does");
    ok(...(([a, b]) => [a, "…and works without a server", b])(await works(D, NEXT.id)));
  }),
  () => scene("the same version again", async (D) => {
    const { S } = D, NEXT = build("again", { [ICON]: [ICON, twice(ICON)] });
    ok(await kept1(D), "(this build, kept whole)");
    S.other = new Map([["sw.js", Buffer.from(NEXT.files.get("sw.js").toString().replaceAll(NEXT.id, VERSION))]]); S.asked = [];
    await D.update();
    const asked = S.asked.includes(ICON);
    ok(...(([a, b]) => [asked && a, "a worker of this same version that can't be installed: what is kept stays, and works without a server", b])(await works(D, BUILD)));
  }),
  () => scene("the same worker, not whole", async (D) => {
    const { S } = D, INV = "offline-inventory.json";
    ok(await kept1(D), "(this build, kept whole)");
    // (a worker that differs in a comment alone; its analyzer by way of a redirect, and a file that can't be had)
    S.other = new Map([["sw.js", Buffer.concat([file("sw.js"), Buffer.from("\n// again\n")])], ["there.js", file(ANALYZER)]]);
    S.moved.set(ANALYZER, "there.js"); S.failing = new Set([INV]);
    await D.P.ev(`(async () => { for (const k of await caches.keys()) if (k.startsWith("sagebrush-")) await (await caches.open(k)).delete("/${INV}"); return true; })()`);
    S.asked = [];
    await D.update();
    ok(S.asked.includes(INV) && !S.asked.includes(ANALYZER), "this version's worker once more, a file of its missing: what is there and good isn't asked for", S.asked);
    ok(await D.P.ev(`caches.match("/${ANALYZER}").then((r) => !!r && !r.redirected)`), "…and stays as it was");
    // (one that isn't this build's in its place: asked for again)
    await D.P.ev(`(async () => { for (const k of await caches.keys()) if (k.startsWith("sagebrush-")) await (await caches.open(k)).put("/${ICON}", new Response("not it")); return true; })()`);
    S.failing = new Set(); S.moved.clear(); S.asked = []; S.other = new Map([["sw.js", Buffer.concat([file("sw.js"), Buffer.from("\n// a wrong one\n")])]]);
    await D.update();
    ok(S.asked.includes(ICON) && await D.P.ev(`caches.match("/${ICON}").then(async (r) => r && r.status === 200 && (await r.arrayBuffer()).byteLength)`) === file(ICON).length, "a file kept there that isn't this build's: asked for again, and right", S.asked);
    S.moved.set(ANALYZER, "there.js"); S.other.set("there.js", file(ANALYZER));
    // (that file to be had, by way of the redirect too: kept as a copy that can be used)
    await D.P.ev(`(async () => { for (const k of await caches.keys()) if (k.startsWith("sagebrush-")) await (await caches.open(k)).delete("/${ANALYZER}"); return true; })()`);
    S.failing = new Set(); S.other.set("sw.js", Buffer.concat([file("sw.js"), Buffer.from("\n// and again\n")]));
    await D.update();
    ok(await D.P.ev(`caches.match("/${ANALYZER}").then((r) => !!r && !r.redirected)`), "one that comes by way of a redirect is kept as one that can be used");
    ok(...(([a, b]) => [a, "…and without a server a notebook runs", b])(await works(D, BUILD)));
  }),
  () => scene("a rollout that fails", async (D) => {
    const { S } = D, NEXT = build("rollout", { [ANALYZER]: [ANALYZER, sameLength] });
    ok(await kept1(D), "(this build, kept whole)");
    S.other = NEXT.files; S.failing = new Set(["sw.js"]); S.asked = [];
    ok(await D.notebook() && await D.run("50 + 5", "55") && S.asked.includes(ANALYZER), "another build's page and analyzer, its worker not to be had: a notebook runs", S.asked);
    await sleep(1500);
    ok(...(([a, b]) => [a, "…and without a server the build before is whole, its analyzer too", b])(await works(D, BUILD)));
  }),
  () => scene("the browser's own cache", async (D) => {
    const { S } = D, NEXT = build("part", { [PART]: [PART, twice(PART)] });
    S.aged.add(PART);
    ok(await kept1(D), "(this build, kept whole)");
    await D.P.ev(`fetch("/${PART}").then((r) => r.text()).then(() => true)`);
    S.other = NEXT.files; S.asked = [];
    await D.update();
    ok(await D.keptBy("agents/", NEXT.id) && await D.keptIn(PART, NEXT.id), "a file the browser's own cache still has as it was: asked for past that cache", [await D.kept("agents/"), S.asked]);
  }),
];
await Promise.all([0, 1].map(async () => { for (let f; (f = scenes.shift()); ) await f(); }));
done();
