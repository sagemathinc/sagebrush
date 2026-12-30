// ci: web-hosts.1 order=61 runner=bun chrome
// Where the deployed sites' "Add a host" has a computer get the host program: the setting the release build gives
// (web/cloud/deploy/build-release.sh, SAGEBRUSH_HOST_RELEASE), built into the page as web/build.ts does, then the page
// opened over https by each site's own name, in headless Chrome. DEV shows the line of the dev channel and
// production that of the stable one; another name of ours and somebody's own site show no line.
//   CHROME=google-chrome bun web/cloud/site/test-install-address.mjs
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { hostReleasesFrom } from "../../workspace/hostlink/install-line.ts";
import { browser } from "../../agents/a14-cases.mjs";

const { ok, done } = check("install-address");
const here = import.meta.dirname;
const LINES = { "dev.sagebrush.space": "dev", "sagebrush.space": "stable" }, NONE = ["www.sagebrush.space", "sage.example.edu"];

const sh = readFileSync(join(here, "../deploy/build-release.sh"), "utf8");
const set = [...sh.matchAll(/^export SAGEBRUSH_HOST_RELEASE="([^"$`]*)"$/gm)], build = sh.search(/^bun web\/build\.ts$/m);
ok(set.length === 1 && sh.match(/SAGEBRUSH_HOST_RELEASE=/g).length === 1 && set[0].index < build, "the release build sets it once, before the site is built");
const list = hostReleasesFrom(set[0]?.[1]);
ok(JSON.stringify(list) === JSON.stringify(Object.entries(LINES).map(([host, channel]) => `${host}=https://get.sagebrush.space/host/${channel}`)), "it names DEV with the dev channel and production with the stable one, and no other site; no entry is for every site", list);

const b = await Bun.build({ entrypoints: [join(here, "../../workspace/hostlink/test-hostlink-page-entry.ts")], target: "browser", format: "esm", minify: true, define: { __SB_RELAYS__: "[]", __SB_HOST_RELEASE__: JSON.stringify(list) } });
if (!b.success) throw new Error("the test entry didn't build: " + b.logs.join("\n"));
const js = await b.outputs[0].text();
ok(list.every((e) => js.includes(`"${e}"`)), "the built page has each entry as the release build looks for it");

const dir = mkdtempSync(join(tmpdir(), "sb-install-address-"));
let server, B;
try {
  const ssl = Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-days", "1", "-subj", "/CN=test", "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem")]);
  if (ssl.exitCode !== 0) throw new Error("openssl: " + ssl.stderr);
  const page = `<!doctype html><html><body><div class="top"><span class="top-actions"></span><span id="acct"></span></div><div id="side-files"><div class="sec-hrow"></div></div><div id="home"><div class="start"></div></div><div id="toast" hidden></div><script type="module" src="/entry.js"></script></body></html>`;
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", tls: { cert: readFileSync(join(dir, "c.pem"), "utf8"), key: readFileSync(join(dir, "k.pem"), "utf8") }, fetch: (r) => {
    const p = new URL(r.url).pathname;
    return p === "/entry.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : p === "/agents/" ? new Response(page, { headers: { "content-type": "text/html" } }) : Response.json({ error: "no" }, { status: 404 });
  } });
  B = await browser({ args: [`--host-resolver-rules=MAP * 127.0.0.1:${server.port}`, "--ignore-certificate-errors"] });
  for (const name of [...Object.keys(LINES), ...NONE]) {
    const P = await B.tab();
    await P.send("Page.navigate", { url: `https://${name}/agents/?ui=classic` });
    await P.until(`window.ready === true`, 10_000);
    await P.ev(`(localStorage.setItem("sb-hosts-preview", "1"), window.hooksRun(), document.getElementById("sb-hosts-btn").click(), true)`);
    await P.until(`!!document.querySelector("dialog.sb-hosts-dlg[open] .sb-hosts-add")?.textContent`, 10_000);
    const got = await P.ev(`({ host: location.host, line: document.querySelector("dialog.sb-hosts-dlg[open] .sb-hosts-cmd code")?.textContent ?? null, says: document.querySelector("dialog.sb-hosts-dlg[open] .sb-hosts-add").textContent })`);
    const from = `https://get.sagebrush.space/host/${LINES[name]}`;
    if (LINES[name]) ok(got.host === name && got.line?.startsWith(`curl -fsSL ${from}/install.sh | sh -s ${from} `) && got.line.includes(`--site https://${name} `), `${name}: the line, from its channel`, got);
    else ok(got.host === name && got.line === null && /^Computers can't be added from this site yet/.test(got.says) && !got.says.includes("get.sagebrush.space"), `${name}: no line, and it says so`, got);
    ok(P.errors.length === 0, `${name}: no exceptions on the page`, P.errors);
  }
} finally { await B?.close(); server?.stop(true); rmSync(dir, { recursive: true, force: true }); }
done();
