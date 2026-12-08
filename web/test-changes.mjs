// ci: checks.3 order=52 runner=bun
// "What changed" (web/deploys.ts, web/changes.ts, web/version.ts linkDeploy): /deploys.json's checks, the stamp's
// "deployed 4:08 AM" and its link, and the page /changes the site's Worker renders from the file.
//   bun web/test-changes.mjs
import { createHash } from "node:crypto";
import { deployFor, deployedText, lastDeploy, onSite, parseDeploys } from "./deploys.ts";
import { changesPage, handleChanges } from "./changes.ts";
import { linkDeploy } from "./version.ts";

let checks = 0;
const fails = [];
const ok = (cond, what) => {
  checks++;
  if (!cond) {
    fails.push(what);
    console.log("FAIL " + what);
  }
};

const A = "1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d", B = "ffeeddccbbaa99887766554433221100ffeeddcc";
const pr = (n, title, at = "2026-12-08T11:00:00.000Z") => ({ number: n, title, url: `https://github.com/sagemathinc/sagebrush/pull/${n}`, merged_at: at });
const deploy = (at, core, n, prs, extra = {}) => ({ at, env: "prod", core, previous_core: null, n, run: "https://github.com/sagemathinc/sagebrush/actions/runs/123", prs, ...extra });
const file = (deploys) => ({ format: "sagebrush-deploys-1", deploys });

// ---- the file's checks
const good = file([deploy("2026-12-08T12:08:31.000Z", A, 18, [pr(6339, "Files panel: preview a PDF")], { previous_core: B }), deploy("2026-12-07T20:00:00.000Z", B, 17, [])]);
const d = parseDeploys(good);
ok(d?.length === 2 && d[0].n === 18 && d[0].prs[0].title === "Files panel: preview a PDF", "a good file: its deploys, newest first");
ok(parseDeploys({ ...good, format: "other" }) === null && parseDeploys(null) === null && parseDeploys([]) === null && parseDeploys({ format: "sagebrush-deploys-1" }) === null, "another format, or none, is no list");
ok(parseDeploys({ ...good, extra: 1, deploys: [{ ...good.deploys[0], unknown: "x" }] })?.length === 1, "keys it doesn't know are ignored");
const bad = parseDeploys(file([deploy("yesterday", A, 1, []), deploy("2026-12-08T12:00:00.000Z", "abc", 1, []), deploy("2026-12-08T12:00:00.000Z", A, 0, []),
  { ...deploy("2026-12-08T12:00:00.000Z", A, 2, []), env: "staging" }, deploy("2026-12-08T12:00:00.000Z", A, 3, [])]));
ok(bad?.length === 1 && bad[0].n === 3, "an entry that isn't right is left out, the rest kept: " + JSON.stringify(bad?.map((x) => x.n)));
const odd = parseDeploys(file([deploy("2026-12-08T12:00:00.000Z", A, 4, [{ ...pr(7, "t"), url: "javascript:alert(1)" }, { number: "8", title: "x", merged_at: "2026-12-08T11:00:00.000Z" }], { run: "https://evil.example/x" })]));
ok(odd?.[0].prs.length === 1 && odd[0].prs[0].url === "https://github.com/sagemathinc/sagebrush/pull/7" && odd[0].run === null, "a pull request links to this repository's, whatever the file says; another run link is dropped");
const hourly = Array.from({ length: 150 }, (_, i) => deploy(new Date(Date.UTC(2026, 0, 1) + i * 3600e3).toISOString(), A, i + 1, []));
const capped = parseDeploys(file(hourly));
ok(capped?.length === 100 && capped[0].n === 150 && capped[99].n === 51, "the newest 100, whatever the file's order (oldest first here): " + JSON.stringify([capped?.[0]?.n, capped?.[99]?.n]));
const many = parseDeploys(file(Array.from({ length: 1001 }, (_, i) => deploy(new Date(Date.UTC(2026, 0, 1) + i * 3600e3).toISOString(), A, i + 1, []))));
ok(many?.length === 100 && many[0].n === 1001 && many[99].n === 902, "1,001 deploys, oldest first: the newest 100 (no entry dropped before the sort): " + JSON.stringify([many?.[0]?.n, many?.[99]?.n]));
const junkFirst = parseDeploys(file([...Array.from({ length: 100 }, () => ({ at: "x" })), deploy("2026-12-08T12:00:00.000Z", A, 101, [])]));
ok(junkFirst?.length === 1 && junkFirst[0].n === 101, "entries left out don't count toward the 100");
ok(parseDeploys(file([deploy("2026-02-30T10:00:00.000Z", A, 1, []), deploy("2026-02-28T10:00:00Z", A, 2, [])]))?.map((x) => x.n).join() === "2", "an impossible date (Feb 30) is left out; a real one without milliseconds kept");
for (const run of ["https://github.com/sagemathinc/sagebrush/actions/runs/../../issues", "https://github.com/sagemathinc/sagebrush/actions/runs/12/../../x", "https://github.com/sagemathinc/sagebrush/actions/runs/12?x=1"]) {
  ok(parseDeploys(file([deploy("2026-12-08T12:00:00.000Z", A, 1, [], { run })]))?.[0].run === null, "a run link that isn't a run of this repository's is dropped: " + run);
}
ok(parseDeploys(file([deploy("2026-12-08T12:00:00.000Z", A, 1, [], { run: "https://github.com/sagemathinc/sagebrush/actions/runs/123/attempts/2" })]))?.[0].run?.endsWith("/attempts/2"), "a run's attempt link kept");
const unsorted = parseDeploys(file([deploy("2026-12-01T00:00:00.000Z", B, 1, []), deploy("2026-12-05T00:00:00.000Z", A, 2, [])]));
ok(unsorted?.[0].n === 2, "newest first, whatever the file's order");

// ---- the build's deploy
ok(deployFor(d, { core: A, n: 18 })?.at === "2026-12-08T12:08:31.000Z" && deployFor(d, { core: A, n: 17 }) === null && deployFor(d, { core: B, n: 18 }) === null, "the stamp's deploy: same core and release n");

// ---- "deployed 4:08 AM", in the reader's time zone
const LA = "America/Los_Angeles", now = new Date("2026-12-08T17:00:00.000Z");
ok(deployedText("2026-12-08T12:08:31.000Z", now, LA) === "deployed 4:08 AM", "today: its time alone: " + deployedText("2026-12-08T12:08:31.000Z", now, LA));
ok(deployedText("2026-12-07T20:00:00.000Z", now, LA) === "deployed Dec 7, 12:00 PM", "another day: with its date: " + deployedText("2026-12-07T20:00:00.000Z", now, LA));
ok(deployedText("2025-12-07T20:00:00.000Z", now, LA) === "deployed Dec 7, 2025, 12:00 PM", "another year: with the year: " + deployedText("2025-12-07T20:00:00.000Z", now, LA));
ok(deployedText("2026-12-08T07:30:00.000Z", now, LA) === "deployed Dec 7, 11:30 PM", "the day is the reader's, not UTC's: " + deployedText("2026-12-08T07:30:00.000Z", now, LA));
const ny = deployedText("2026-01-01T01:00:00.000Z", new Date("2026-01-01T09:00:00.000Z"), LA);
ok(ny === "deployed Dec 31, 2025, 5:00 PM", "and so is the year: " + ny);

// ---- the page
const page = changesPage(parseDeploys(file([deploy("2026-12-08T12:08:31.000Z", A, 18, [pr(9, "<script>alert(1)</script> & co")], { previous_core: B }), deploy("2026-12-07T20:00:00.000Z", B, 17, [], { previous_core: A })])));
ok(page.includes('<a href="https://github.com/sagemathinc/sagebrush/pull/9">&lt;script&gt;alert(1)&lt;/script&gt; &amp; co</a> <span class=num>#9</span>'), "a pull request: its title, escaped, linked to it, its number");
ok(!/<script>alert/.test(page), "no title is markup");
ok(page.includes('<time datetime="2026-12-08T12:08:31.000Z">2026-12-08 12:08 UTC</time>') && page.includes("<span class=chip>n18</span>") && page.includes("<span class=chip>prod</span>"), "each deploy: its time (UTC until the script shows it locally), where it went, its release n");
ok(page.includes("No pull requests merged since the deploy before."), "a deploy with none says so");
ok(page.includes('<meta name=viewport content="width=device-width, initial-scale=1">'), "laid out for a phone");
ok(page.indexOf("n18") < page.indexOf("n17"), "newest first");
ok(changesPage(null).includes("isn't available right now") && changesPage([]).includes("No deploys recorded yet."), "no file, or no deploys, said");

// ---- GET /changes from the Worker
const req = (path, method = "GET") => new Request("https://sagebrush.space" + path, { method });
const load = (body, status = 200) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const r = await handleChanges(req("/changes"), load(good));
const html = await r.text();
ok(r.status === 200 && r.headers.get("content-type") === "text/html; charset=utf-8" && r.headers.get("cache-control") === "no-store" && html.includes("Files panel: preview a PDF"), "GET /changes: the page, never cached");
const sha = (s) => createHash("sha256").update(s).digest("base64");
const style = html.match(/<style>([\s\S]*?)<\/style>/)[1], script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const csp = r.headers.get("content-security-policy");
ok(csp.includes(`style-src 'sha256-${sha(style)}'`) && csp.includes(`script-src 'sha256-${sha(script)}'`) && csp.startsWith("default-src 'none'"), "its policy allows exactly its own style and script: " + csp);
ok((await handleChanges(req("/changes/"), load(good))) !== null && (await handleChanges(req("/changesx"), load(good))) === null && (await handleChanges(req("/changes", "POST"), load(good))) === null, "only GET or HEAD of /changes or /changes/");
ok((await (await handleChanges(req("/changes", "HEAD"), load(good))).text()) === "", "HEAD: no body");
for (const [why, l] of [["a 404", load("nope", 404)], ["not JSON", load("{")], ["another format", load({ format: "x" })], ["a failing fetch", async () => { throw new Error("down"); }], ["no file", async () => null]]) {
  const p = await handleChanges(req("/changes"), l);
  ok(p.status === 200 && (await p.text()).includes("isn't available right now"), `${why}: the page says the list isn't available`);
}

// ---- the stamp: deployed when, and a link to the page
const V = { core: A, n: 18, built: "2026-12-08T12:05:00.000Z" };
const SITE = "dev.sagebrush.space";
ok(onSite("sagebrush.space") && onSite("dev.sagebrush.space") && !onSite("127.0.0.1") && !onSite("localhost") && !onSite("notsagebrush.space") && !onSite("sagebrush.space.evil.example") && !onSite(""), "only the site's hosts ask for /deploys.json");
let e;
const fakeEl = () => {
  const e = { children: [], ownerDocument: { createElement: (t) => ({ tagName: t, href: "", textContent: "", title: "" }) }, replaceChildren(...c) { this.children = c; } };
  return e;
};
const files = (body, status = 200) => async (url, init) => {
  if (url !== "/deploys.json" || init?.cache !== "no-store") throw new Error("unexpected request " + url);
  return new Response(JSON.stringify(body), { status });
};
e = fakeEl();
ok((await linkDeploy(e, V, files(good), now, SITE)) === true && e.children[0].href === "/changes" && /^core 1a2b3c4d · cloud n18 · deployed \d{1,2}:08 [AP]M$/.test(e.children[0].textContent), "the stamp: when its build was deployed, linked to the page: " + e.children[0]?.textContent);
e = fakeEl();
ok((await linkDeploy(e, { ...V, n: 99 }, files(good), now, SITE)) === false && e.children.length === 0, "a build the file doesn't name: the stamp stays as it is, not linked");
for (const [why, f] of [["a 404", files({}, 404)], ["another format", files({ format: "x" })], ["a failing fetch", async () => { throw new Error("down"); }]]) {
  e = fakeEl();
  ok((await linkDeploy(e, V, f, now, SITE)) === false && e.children.length === 0, `${why}: the stamp stays as it is`);
}

// ---- the board's version line: this site's newest deploy (web/board/mount.ts showVersion)
ok((await lastDeploy(files(good), SITE))?.n === 18, "lastDeploy: the newest deploy in the file");
ok((await lastDeploy(files(file([])), SITE)) === null && (await lastDeploy(files({}, 404), SITE)) === null && (await lastDeploy(async () => { throw new Error("down"); }, SITE)) === null, "lastDeploy: none without a deploy, a file, or a fetch");

const never = async () => { throw new Error("asked off the site"); };
e = fakeEl();
ok((await linkDeploy(e, V, never, now, "127.0.0.1")) === false && e.children.length === 0 && (await lastDeploy(never, "localhost")) === null, "off the site (a checkout's or a test's server): no request, the stamp as it is");

console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks` : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
