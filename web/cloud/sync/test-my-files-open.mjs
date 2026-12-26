// ci: web-sync.10 order=53 chrome
// The pages of the BUILT site (web/dist) open a file that is listed in this browser without its contents: a notebook, a
// board, a code file, a LaTeX file with one it reads in. Each is opened by its address, as from Files; its contents come
// from this test's server (open-page-entry.ts). For each: what the page shows while it waits, what when it can't be had, that
// nothing is made of it then (the entry stays as it was, no empty document), and that it opens once it can.
//
//   CHROME=chromium node web/cloud/sync/test-my-files-open.mjs     (after bun web/build.ts)
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildEntry } from "./test-harness.mjs";
import { device, deviceOrigin, open } from "../../workspace/cloud-devices.mjs";

const dist = join(dirname(fileURLToPath(import.meta.url)), "../../dist"), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; if (!c) failures++; console.log((c ? "ok   " : "FAIL ") + msg + (c || detail === undefined ? "" : "  " + J(detail).slice(0, 1200))); };

const md = (s) => ({ cell_type: "markdown", metadata: {}, source: s }), code = (s) => ({ cell_type: "code", metadata: {}, execution_count: null, outputs: [], source: s });
const CLOUD = {
  "n.ipynb": J({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [md("Words of the notebook"), code("cloud_answer = 41 + 1")] }),
  "b.board.json": J({ format: "sagebrush-board", version: 1, title: "b", nodes: [{ id: "t1", type: "text", x: 40, y: 40, text: "Words of the board" }] }),
  "c.py": "cloud_code = 'words of the program'\n",
  "p.tex": "\\documentclass{article}\n\\begin{document}\nWords of the paper\n\\input{part}\n\\end{document}\n",
  "part.tex": "Words of the part\n",
};
// (the server: `how` is "answer", "wait" (until `go`) or "fail")
let how = "answer", waiting = [];
const asked = [];
const go = () => { how = "answer"; for (const f of waiting.splice(0)) f(); };
const server = createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (!p.startsWith("/in-cloud/")) return res.writeHead(404, { "content-type": "application/json" }).end("{}");
  asked.push(p.slice(10));
  if (how === "wait") await new Promise((f) => waiting.push(f));
  if (how === "fail") return res.writeHead(503).end();
  res.writeHead(200).end(CLOUD[p.slice(10)]);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const js = buildEntry("open-page-entry.ts");
const o = await deviceOrigin({ target: `http://127.0.0.1:${server.address().port}`, cookie: "", files: dist, pages: {
  "/sagebrush-cloud.js": { type: "text/javascript", body: js }, "/list.html": { type: "text/html", body: "<!doctype html><title>list</title><script>window.ready = true</script>" } } });
const B = await device();
try {
  const P = await B.tab();
  const W = `(window.__w ??= import("/sagebrush-cloud.js").then((m) => m.Workspace.open()))`;
  const list = async (paths) => {
    await open(P, o.origin + "/list.html");
    return P.ev(`(async () => { const ws = await ${W}, C = await ws.cloudFiles();
      await C.place(ws, "a".repeat(26), ${J(paths.map((p) => ({ path: "/" + p, now: null, mark: { at: p, v: "1".repeat(64), size: CLOUD[p].length } })))});
      return Promise.all(${J(paths)}.map((p) => ws.stat("/" + p))); })()`);
  };
  const stat = (p) => P.ev(`${W}.then((ws) => ws.stat(${J("/" + p)})).then((e) => e ? { remote: !!e.remote, sha: e.cloud?.sha ?? null, size: e.size } : null)`);
  const text = () => P.ev(`document.body.innerText + "\\n" + [...document.querySelectorAll("textarea, input")].map((x) => x.value).join("\\n")`);
  const shows = (s, ms = 20000) => P.until(`(document.body.innerText + [...document.querySelectorAll("textarea, input")].map((x) => x.value).join("\\n")).includes(${J(s)})`, ms).then(() => true, () => false);
  // (a page may take its address's question off again)
  const go2 = async (url) => { await P.ev("window.__before = true"); await P.send("Page.navigate", { url: o.origin + url }); await P.until(`!window.__before && document.readyState === "complete"`); };
  const card = `document.querySelector(".sb-bring")`;

  const all = Object.keys(CLOUD), entries = await list(all);
  ok(entries.every((e) => e?.remote), "five files are listed, none of them here", entries);
  const urls = { "n.ipynb": "/?nb=" + entries[0].ref, "b.board.json": "/board/?doc=local:" + entries[1].ref, "c.py": "/?code=" + entries[2].fid, "p.tex": "/?tex=" + entries[3].fid };
  const words = { "n.ipynb": "cloud_answer = 41 + 1", "b.board.json": "Words of the board", "c.py": "words of the program", "p.tex": "Words of the paper" };

  for (const p of Object.keys(urls)) {
    // can't be had
    how = "fail";
    await go2(urls[p]);
    ok(await shows("the server answered 503"), `${p}: it can't be fetched, and the page says why`, (await text()).slice(0, 600));
    await new Promise((r) => setTimeout(r, 1500));
    const s = await stat(p);
    ok(s?.remote && s.sha === null, `${p}: …it is listed as it was, and nothing is made of it`, s);
    ok(!(await text()).includes(words[p]), `${p}: …nothing else is shown for it`);
    // takes a while
    how = "wait";
    await go2(urls[p]);
    ok(await P.until(`${card}?.textContent.includes("Fetching ${p}")`, 15000).then(() => true, () => false), `${p}: fetching it takes a while, and a card says so`, (await text()).slice(0, 600));
    ok((await stat(p)).remote && !(await text()).includes(words[p]), `${p}: …until then nothing is shown as if it were it`);
    go();
    ok(await shows(words[p]), `${p}: then it opens by itself`, (await text()).slice(0, 900));
    const now = await stat(p);
    ok(now && !now.remote && now.sha, `${p}: …and is here`, now);
    ok(await P.until(`!${card}`, 5000).then(() => true, () => false), `${p}: …the card gone`);
    // again
    const n = asked.length;
    how = "fail";
    await go2(urls[p]);
    ok((await shows(words[p])) && !asked.slice(n).includes(p), `${p}: opened again, nothing is fetched`);
    how = "answer";
  }
  ok(await P.until(`${W}.then((ws) => ws.stat("/part.tex")).then((e) => !e.remote)`, 20000).then(() => true, () => false) || !asked.includes("part.tex"), "what the LaTeX file reads in is fetched if it is asked for", asked);
  ok(P.errors.length === 0, "no page exceptions", P.errors);
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 600));
} finally {
  go();
  await B.close().catch(() => {});
  await o.close();
  server.closeAllConnections?.();
  server.close();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
