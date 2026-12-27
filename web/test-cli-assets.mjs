// ci: checks.3 order=10 -- build/cli/pyjs.cjs
// ci: inline (release.yml)
// The CLI bundle's notebook server (`sagebrush notebook`) serves every file
// the page loads: the scripts it references (found in the page itself, so a
// new one cannot be forgotten), KaTeX and the notices, at the top and under
// /nb/<notebook>/.  The app-only files the page names (APP_ONLY) are the
// other way round: the CLI must answer 404 for them, so it can't start
// serving one silently.  No browser needed.
//   node web/test-cli-assets.mjs [bundle]      (default build/cli/pyjs.cjs)
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort } from "./test-port.mjs";

const bundle = process.argv[2] ?? new URL("../build/cli/pyjs.cjs", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "sb-assets-"));
const port = await freePort(); // (test-port.mjs: several runs share a machine)
const server = spawn(process.execPath, [bundle, "notebook", dir, "--port", String(port), "--no-browser"], { stdio: ["ignore", "pipe", "inherit"] });
let printed = "";
server.stdout.on("data", (d) => (printed += d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 100 && !/token=/.test(printed); i++) await sleep(100);
let fail = 0;
// (named by the page but deliberately not served by the CLI: the app
// self-test's COI diagnosis, loaded by selftest() only under
// SAGEBRUSH_APP_SELFTEST, web/notebook/selftest-diagnose.js)
const APP_ONLY = ["sagebrush-selftest.js", "sagebrush-desktop.js"];
// (the LaTeX editor's modules, sagebrush-latex*.js, are the CLI's now: its sidecar beside the bundle carries them,
// scripts/cli-sidecar.mjs, #18145; William: "the latex editor and examples are always available", so each is checked
// as a page file, 200)
// (and the terminal on a host: the hosts' pages are the site's; the site and the app carry it, web/build.ts SITE_FILES and app/build-frontend.mjs)
// (and the notebook page's agent chunk, #919: fetched only by its Agent button, which the page never shows on the CLI's
// page (window.__SAGEBRUSH_LOCAL__): a page on this computer, which the agent's program doesn't accept)
// (and an agent's runs of code, chat plan PR 4a: fetched only by that chunk, at an agent's first run)
// (and the 3D view's hooks, fetched only on the hosts web/build.ts lists for them, never the CLI's 127.0.0.1)
// (and the Files panel's PDF preview, the chunk PDF.js is in: the CLI doesn't carry it yet (its size), so a PDF's
// preview there says it can't be shown)
const SITE_ONLY = ["sagebrush-pdf.js", "sagebrush-pdf-worker.js", "sagebrush-pdf-cmaps.bin", "sagebrush-pdf-openjpeg.wasm", "sagebrush-pdf-jbig2.wasm", "sagebrush-remote-terminal.js", "sagebrush-agent.js", "sagebrush-agent-run.js", "sagebrush-review.js", "sagebrush-space3d.js", "sagebrush-e2e.js", "sagebrush-cloud.js"];
// (and the math frame's KaTeX, #4884: the page names output-shell-math.js and .css (web/build.ts __SB_OUTPUT_MATH__), but
// the CLI keeps a remote kernel's math as its text (its bundle's size gate, #4862), so it doesn't carry them: each must
// be 404 here, and found in the page, so one the CLI starts serving, or a new one, can't go unnoticed)
const NOT_IN_CLI = ["output-shell-math.js", "output-shell-math.css"];
const absent = (name) => APP_ONLY.includes(name) || SITE_ONLY.includes(name) || NOT_IN_CLI.includes(name);
const verdict = (name, status) => (absent(name) ? status === 404 : status === 200);
// (the verdict's own control: an app-only file served, or a page file
// missing, must fail)
for (const [n, s, want] of [["sagebrush-selftest.js", 404, true], ["sagebrush-selftest.js", 200, false], ["sagebrush-history.js", 200, true], ["sagebrush-history.js", 404, false], ["sagebrush-latex.js", 200, true], ["sagebrush-latex.js", 404, false], ["sagebrush-pdf.js", 404, true], ["sagebrush-pdf.js", 200, false], ["sagebrush-agent.js", 404, true], ["sagebrush-agent.js", 200, false], ["output-shell-math.css", 404, true], ["output-shell-math.css", 200, false]]) {
  if (verdict(n, s) !== want) { fail++; console.log(`FAIL the verdict's control: ${n} ${s}`); }
}
try {
  const token = /token=(\w+)/.exec(printed)?.[1];
  if (!token) throw new Error("the server printed no URL with a token: " + printed);
  const base = `http://127.0.0.1:${port}`;
  const get = (p) => fetch(base + p, { headers: { Cookie: `sagebrush_token=${token}` }, redirect: "manual" });
  const html = await (await get("/nb/probe.ipynb/")).text();
  if (!/<html/i.test(html)) throw new Error("no notebook page: " + html.slice(0, 200));
  // (the page's script, its own file, sagebrush-app.js named by its hash (web/build.ts): served too, and what it names
  //  is what the page names)
  const tags = html.match(/<script src="\/sagebrush-app\.js[^>]*><\/script>/g) ?? [];
  const tag = /<script src="(\/sagebrush-app\.js\?h=[0-9a-f]{16})" integrity="sha384-([A-Za-z0-9+\/]{64})"><\/script>/.exec(html);
  const app = tags.length === 1 ? tag?.[1] : undefined;
  const appRes = app ? await get(app) : null;
  if (!appRes || appRes.status !== 200) fail++;
  console.log((appRes?.status === 200 ? "ok   " : "FAIL ") + `the page's script ${app ?? "(not named once)"} ${appRes?.status ?? ""}`);
  const appJs = appRes?.status === 200 ? Buffer.from(await appRes.arrayBuffer()) : null;
  // (its integrity is sha384 of exactly the bytes served: a wrong one and the browser runs nothing)
  const sri = appJs && createHash("sha384").update(appJs).digest("base64") === tag[2];
  if (!sri) fail++;
  console.log((sri ? "ok   " : "FAIL ") + "the page's script: its integrity is sha384 of the bytes served");
  const page = html + (appJs ? appJs.toString() : "");
  // every sagebrush-*.js and output-shell-*.js or .css the page names, KaTeX's stylesheet, the notices
  const names = [...new Set(page.match(/(?:sagebrush-[a-z0-9]+\.js|output-shell-[a-z0-9-]+\.(?:js|css))\b/g) ?? [])].filter((n) => !["sagebrush-worker.js", "sagebrush-notebook.js"].includes(n));
  // (and the files the page names only through its code, lazily: the export's chunk and its worker, whose hyphenated
  // name the pattern above can't catch (the test review's N-1 on E1); each must be served; and the terminal on your computer's
  // chunk, T-3, site-only below: named here so its 404 is checked; and the examples gallery's panel, the sidecar's since
  // #18145)
  for (const f of ["sagebrush-export.js", "sagebrush-export-worker.js", "sagebrush-remote-terminal.js", "sagebrush-examples-panel.js"]) if (!names.includes(f)) names.push(f);
  // (each app-only file must be one the page names: otherwise its 404 proves nothing)
  for (const n of [...APP_ONLY, ...NOT_IN_CLI]) {
    const named = names.includes(n);
    if (!named) fail++;
    console.log((named ? "ok   " : "FAIL ") + `the page names the ${APP_ONLY.includes(n) ? "app-only" : "CLI-absent"} ${n}`);
  }
  // (Sage's documentation index, which the bundle holds gzipped: served as the plain JSON the web build made)
  {
    const r = await get("/nb/probe.ipynb/docs-index.json"), body = Buffer.from(await r.arrayBuffer());
    const made = new URL("dist/docs-index.json", import.meta.url);
    let entries = 0;
    try { entries = JSON.parse(body.toString("utf8")).length; } catch {}
    const ok = r.status === 200 && /^application\/json/.test(r.headers.get("content-type")) && !r.headers.get("content-encoding") && entries > 1000 && (!existsSync(made) || body.equals(readFileSync(made)));
    if (!ok) fail++;
    console.log((ok ? "ok   " : "FAIL ") + `docs-index.json: ${r.status}, ${entries} entries, the web build's bytes`);
  }
  // (and the files it fetches: the documentation search index)
  for (const f of [...names, "katex/katex.min.css", "THIRD-PARTY-NOTICES.txt", ...new Set(page.match(/fetch\("([\w.-]+\.json)"\)/g)?.map((m) => /"(.+)"/.exec(m)[1]) ?? [])]) {
    for (const p of [`/${f}`, `/nb/probe.ipynb/${f}`]) {
      const r = await get(p);
      const ok = verdict(f, r.status);
      if (!ok) fail++;
      console.log((ok ? "ok   " : "FAIL ") + p + " " + r.status + (absent(f) ? " (not the CLI's: must be 404)" : ""));
    }
  }
  // a directory named like a notebook gets an answer (not a pending request)
  const { mkdirSync } = await import("node:fs");
  mkdirSync(join(dir, "folder.ipynb"));
  const r = await Promise.race([get("/api/file?path=folder.ipynb"), sleep(5000).then(() => null)]);
  const okDir = r !== null && r.status >= 400;
  if (!okDir) fail++;
  console.log((okDir ? "ok   " : "FAIL ") + "a directory named folder.ipynb " + (r ? r.status : "no response"));
} catch (e) {
  console.log("FAIL " + e.message);
  fail++;
} finally {
  server.kill();
}
// `sagebrush board open`'s page, from the bundle's own copy (src/board-open.ts): the frame's page, marked as
// this computer's, with the policy the site serves the frame with, and the file's text by the page's key
{
  const { writeFileSync } = await import("node:fs");
  const file = join(dir, "probe.board.json"), text = JSON.stringify({ format: "sagebrush-board", version: 1, title: "Probe", nodes: [{ id: "a", text: "hello" }] });
  writeFileSync(file, text);
  const bport = await freePort();
  const b = spawn(process.execPath, [bundle, "board", "open", file, "--port", String(bport), "--no-browser"], { stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  b.stdout.on("data", (d) => (out += d));
  for (let i = 0; i < 100 && !/token=/.test(out); i++) await sleep(100);
  const check = (cond, name) => { if (!cond) fail++; console.log((cond ? "ok   " : "FAIL ") + name); };
  try {
    const m = /http:\/\/127\.0\.0\.1:(\d+)\/\?token=(\w+)/.exec(out);
    check(!!m, "board open: prints its URL");
    const r = await fetch(`http://127.0.0.1:${m[1]}/`, { headers: { Cookie: `sagebrush_board_${m[1]}=${m[2]}` } });
    const page = await r.text(), csp = r.headers.get("content-security-policy") ?? "";
    check(r.status === 200 && page.includes('data-sb-from="local"') && page.includes('id="sb-local"'), "board open: its page, from the bundle");
    check(/\bsandbox allow-scripts\b/.test(csp) && /frame-ancestors 'none'/.test(csp), "board open: the frame's policy, sandboxed, not framed");
    check(page.includes('"engineSite":"https://sagebrush.space/"'), "board open: away from a checkout's built engine, the page's engine comes from sagebrush.space");
    const key = JSON.parse(/id="sb-local">(\{.*?\})<\/script>/.exec(page)[1]).key;
    check((await (await fetch(`http://127.0.0.1:${m[1]}/board?key=${key}`)).text()) === text, "board open: the file's text, by the page's key");
  } catch (e) {
    check(false, "board open: " + e.message);
  } finally {
    b.kill();
  }
}
console.log(fail ? `${fail} failures` : "every asset served");
process.exit(fail ? 1 : 0);
