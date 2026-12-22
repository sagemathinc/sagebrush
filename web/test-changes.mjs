// ci: checks.3 order=52 runner=bun
// "What changed" (web/deploys.ts, web/changes.ts, web/version.ts linkDeploy): /deploys.json's checks, the stamp's
// "deployed 4:08 AM" and its link, and the page /changes the site's Worker renders from the file.
//   bun web/test-changes.mjs
import { createHash } from "node:crypto";
import { deployFor, deployedText, lastDeploy, onSite, parseDeploys } from "./deploys.ts";
import { changesJson, changesPage, handleChanges, viewOf } from "./changes.ts";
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
// (a change as the file has it: its note's fields, or none while the note is being written)
const pr = (n, headline, at = "2026-12-08T11:00:00.000Z", note = {}) => ({ number: n, url: `https://github.com/sagemathinc/sagebrush/pull/${n}`, merged_at: at,
  ...(headline === null ? { headline: null, summary: null, tags: null, audience: null } : { headline, summary: "A summary.", tags: ["files", "new"], audience: "user", ...note }) });
const deploy = (at, core, n, prs, extra = {}) => ({ at, env: "prod", core, previous_core: null, n, run: "https://github.com/sagemathinc/sagebrush/actions/runs/123", prs, ...extra });
const file = (deploys) => ({ format: "sagebrush-deploys-1", deploys });

// ---- the file's checks
const good = file([deploy("2026-12-08T12:08:31.000Z", A, 18, [pr(6339, "Files panel: preview a PDF")], { previous_core: B }), deploy("2026-12-07T20:00:00.000Z", B, 17, [])]);
const d = parseDeploys(good);
ok(d?.length === 2 && d[0].n === 18 && d[0].prs[0].note?.headline === "Files panel: preview a PDF", "a good file: its deploys, newest first");
// (a note: checked; one that isn't right, or none yet, is the change's note to come; a title is never read)
const notes = parseDeploys(file([deploy("2026-12-08T12:00:00.000Z", A, 5, [pr(1, null), { ...pr(2, null), title: "Internal title" }, pr(3, "Bad audience", undefined, { audience: "all" }),
  pr(4, "Too many tags", undefined, { tags: ["a", "b", "c", "d", "e"] }), pr(5, "A tag that isn't a word", undefined, { tags: ["<b>"] }), pr(6, "Fine", undefined, { tags: ["files", "new"] })])]))[0].prs;
ok(notes.map((p) => p.note === null).join() === "true,true,true,true,true,false", "no note, or one not right: none (its note to come): " + JSON.stringify(notes.map((p) => p.note)));
// (a note its writer wouldn't write is its note to come, never mended or cut)
const strict = parseDeploys(file([deploy("2026-12-08T12:00:00.000Z", A, 6, [pr(31, "Blank summary", undefined, { summary: " " }), pr(32, "User tagged internal", undefined, { tags: ["internal", "fix"] }),
  pr(33, "Internal untagged", undefined, { audience: "internal", tags: ["fix"] }), pr(34, "Unknown tag", undefined, { tags: ["fancy"] }), pr(35, "Repeated", undefined, { tags: ["fix", "fix"] }),
  pr(36, "x".repeat(98) + "\u{1F600}"), pr(37, "x".repeat(99) + "\u{1F600}"), pr(38, "Internal change", undefined, { summary: "", tags: ["internal"], audience: "internal" }),
  pr(39, "Build tidy-up", undefined, { summary: "", tags: ["internal"], audience: "internal" })])]))[0].prs;
ok(strict.map((p) => p.note === null).join() === "true,true,true,true,true,false,true,false,true", "blank user summary, internal tag on a user note or missing on an internal one, an unknown or repeated tag, a headline over 100 (counted as the writer counts, an emoji 2), an empty summary off the writer's fallback: none: " + JSON.stringify(strict.map((p) => p.note === null)));
ok(strict[5].note.headline.endsWith("\u{1F600}"), "a headline at the cap with an emoji: whole, never split");
ok(!JSON.stringify(notes).includes("Internal title"), "a pull request's title, if the file has one, is never kept");
ok(parseDeploys({ ...good, format: "other" }) === null && parseDeploys(null) === null && parseDeploys([]) === null && parseDeploys({ format: "sagebrush-deploys-1" }) === null, "another format, or none, is no list");
ok(parseDeploys({ ...good, extra: 1, deploys: [{ ...good.deploys[0], unknown: "x" }] })?.length === 1, "keys it doesn't know are ignored");
const bad = parseDeploys(file([deploy("yesterday", A, 1, []), deploy("2026-12-08T12:00:00.000Z", "abc", 1, []), deploy("2026-12-08T12:00:00.000Z", A, 0, []),
  { ...deploy("2026-12-08T12:00:00.000Z", A, 2, []), env: "staging" }, deploy("2026-12-08T12:00:00.000Z", A, 3, [])]));
ok(bad?.length === 1 && bad[0].n === 3, "an entry that isn't right is left out, the rest kept: " + JSON.stringify(bad?.map((x) => x.n)));
const odd = parseDeploys(file([deploy("2026-12-08T12:00:00.000Z", A, 4, [{ ...pr(7, "t"), url: "javascript:alert(1)" }, { number: "8", headline: "x", merged_at: "2026-12-08T11:00:00.000Z" }], { run: "https://evil.example/x" })]));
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
ok(page.includes('<strong>&lt;script&gt;alert(1)&lt;/script&gt; &amp; co</strong> <span class=sum>A summary.</span>') && page.includes('<a class=num href="https://github.com/sagemathinc/sagebrush/pull/9">#9</a>'), "a change: its headline, escaped, its summary, its number linked to it");
ok(!/<script>alert/.test(page), "no headline is markup");
ok(page.includes('<time datetime="2026-12-08T12:08:31.000Z">2026-12-08 12:08 UTC</time>') && page.includes("<span class=chip>n18</span>") && page.includes("<span class=chip>prod</span>"), "each deploy: its time (UTC until the script shows it locally), where it went, its release n");
ok(page.includes("No changes since the deploy before."), "a deploy with none says so");
ok(page.includes('<meta name=viewport content="width=device-width, initial-scale=1">'), "laid out for a phone");
ok(page.indexOf("n18") < page.indexOf("n17"), "newest first");
ok(changesPage(null).includes("isn't available right now") && changesPage([]).includes("No deploys recorded yet."), "no file, or no deploys, said");

// ---- notes on the page: tags as filters, internal changes folded, notes to come
const mixed = file([deploy("2026-12-08T12:00:00.000Z", A, 20, [pr(11, "Plot a surface", undefined, { tags: ["sage", "plotting"] }), pr(12, "Faster numpy sums", undefined, { tags: ["numpy", "performance"] }),
  pr(13, "Internal change", undefined, { summary: "", tags: ["internal"], audience: "internal" }), pr(14, "Build tidy-up", undefined, { summary: "The build is shorter.", tags: ["internal"], audience: "internal" }), pr(15, null)], { previous_core: B }),
  deploy("2026-12-07T12:00:00.000Z", B, 19, [pr(16, "Sage plots in 3-D", undefined, { tags: ["sage", "new"] }), pr(17, "Internal change", undefined, { summary: "", tags: ["internal"], audience: "internal" })], { previous_core: A })]);
const md = parseDeploys(mixed);
const all = changesPage(md);
ok(all.includes("<strong>Plot a surface</strong>") && all.includes("<strong>Faster numpy sums</strong>") && !all.includes("Build tidy-up"), "the notes for users listed; internal ones not");
ok(all.includes('<p class=more>and <a href="/changes?internal=1#d20-prod-20261208T120000">2 internal changes</a></p>') && all.includes('and <a href="/changes?internal=1#d19-prod-20261207T120000">1 internal change</a>') && all.includes('<section class=dep id="d19-prod-20261207T120000">'), "…folded as \"and N internal changes\", a link that lists them, opening at that deploy");
// (a redeploy of the same release: its own section id, so the older deploy's fold opens the older deploy)
const redeploy = changesPage(parseDeploys(file([deploy("2026-12-08T10:00:00.000Z", A, 80, [], { previous_core: A }), deploy("2026-12-08T09:00:00.000Z", A, 80, [pr(41, "Internal change", undefined, { summary: "", tags: ["internal"], audience: "internal" })], { previous_core: B })])));
const ids = [...redeploy.matchAll(/<section class=dep id="([^"]+)">/g)].map((m) => m[1]);
ok(ids.length === 2 && new Set(ids).size === 2 && redeploy.includes(`href="/changes?internal=1#${ids[1]}"`), "a redeploy of release 80: two sections, two ids, the fold linking to the 09:00 one: " + JSON.stringify(ids));
const twins = changesPage(parseDeploys(file([deploy("2026-12-08T09:00:00.000Z", A, 81, []), deploy("2026-12-08T09:00:00.000Z", A, 81, [])])));
ok(new Set([...twins.matchAll(/<section class=dep id="([^"]+)">/g)].map((m) => m[1])).size === 2, "even two deploys of the same release at the same instant: two ids");
const intTag = changesPage(md, { tags: ["internal"], internal: false });
ok(!intTag.includes("Show internal changes") && !intTag.includes("Hide internal changes") && !changesPage(md, { tags: ["internal"], internal: true }).includes("internal changes</a>") && intTag.includes("<strong>Build tidy-up</strong>"), "?tag=internal: its changes listed, and no internal toggle that would change nothing");
const eight = { tags: ["sage", "new", "fix", "files", "docs", "r", "cli", "gpu"], internal: false };
const full = changesPage(md, eight);
ok(full.includes('<span class="chip tag off" title="At most 8 tags at once">plotting</span>') && !/tag=plotting/.test(full), "8 tags chosen: the others plain text, not a link to a 9th the page would drop");
ok(all.includes('<li class=pending><span class=coming>Description coming</span> <a class=num href="https://github.com/sagemathinc/sagebrush/pull/15">#15</a></li>'), "a change whose note isn't written yet: \"Description coming\", its number");
const withInt = changesPage(md, { tags: [], internal: true });
ok(withInt.includes("<li class=internal><strong>Build tidy-up</strong>") && !withInt.includes("class=more") && withInt.includes('href="/changes">Hide internal changes'), "?internal=1: the internal changes listed, the toggle back");
ok(all.includes('<a class="chip tag" href="/changes?tag=sage" title="Only changes tagged sage">sage</a>') && all.indexOf(">sage</a>") < all.indexOf(">numpy</a>"), "the tags in use as filter chips, the most used first");
const sage = changesPage(md, viewOf(new URL("https://x/changes?tag=sage")));
ok(sage.includes("Plot a surface") && sage.includes("Sage plots in 3-D") && !sage.includes("Faster numpy sums") && !sage.includes("Description coming") && !sage.includes("class=more"), "?tag=sage: only the changes tagged sage");
ok(sage.includes('<a class="chip tag on" href="/changes" aria-label="sage, chosen: remove this filter">sage</a>') && !sage.includes("aria-pressed") && sage.includes('<a class=clear href="/changes">Show all</a>'), "…its chip on, a link that removes it, said in its label (no pressed state on a link); Show all");
const both = changesPage(md, viewOf(new URL("https://x/changes?tag=sage&tag=new")));
ok(both.includes("Sage plots in 3-D") && !both.includes("Plot a surface") && !both.includes("n20"), "two tags: only the changes with both, and deploys with none left out");
ok(viewOf(new URL("https://x/changes?tag=Sage,new&tag=%3Cb%3E")).tags.join() === "sage,new", "tags: comma separated or repeated, lowercased; one that isn't a tag's shape dropped");
ok(changesPage(md, { tags: ["nothing"], internal: false }).includes("No changes have that tag yet."), "a tag nothing has: said");
ok(changesPage(md, { tags: ["internal"], internal: false }).includes("<strong>Build tidy-up</strong>"), "?tag=internal: the internal changes");
ok(all.includes('<a href="/changes.json">This list as JSON</a>') && sage.includes('<a href="/changes.json?tag=sage">This list as JSON</a>') && all.includes('<link rel=alternate type="application/json" href="/changes.json"'), "the JSON linked, under the same view");
const j = changesJson(md, viewOf(new URL("https://x/changes.json?tag=sage")));
ok(j.format === "sagebrush-changes-1" && j.deploys.length === 2 && j.deploys[0].changes.map((c) => c.number).join() === "11" && j.deploys[0].changes[0].headline === "Plot a surface" && j.deploys[0].changes[0].status === "done", "changesJson: the changes under the tags, each its note");
const jall = changesJson(md);
ok(jall.deploys[0].changes.length === 5 && jall.deploys[0].changes.find((c) => c.number === 15)?.status === "pending" && !("headline" in jall.deploys[0].changes.find((c) => c.number === 15)) && jall.deploys[0].changes.find((c) => c.number === 14)?.audience === "internal", "…every change, internal ones with their audience, a pending one with no note");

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
const rj = await handleChanges(req("/changes.json?tag=sage"), load(mixed));
ok(rj.status === 200 && rj.headers.get("content-type") === "application/json; charset=utf-8" && rj.headers.get("cache-control") === "no-store" && rj.headers.get("access-control-allow-origin") === "*" && (await rj.json()).deploys[0].changes[0].number === 11, "GET /changes.json: the list as JSON, under ?tag=, never cached, readable from anywhere");
const rj503 = await handleChanges(req("/changes.json"), load("nope", 404));
ok(rj503.status === 503 && /isn't available/.test((await rj503.json()).error), "…no file: 503 with what is wrong");
ok((await (await handleChanges(req("/changes?tag=numpy"), load(mixed))).text()).includes("Faster numpy sums"), "GET /changes?tag=: filtered");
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
  if (url !== "/deploys.json?brief=1" || init?.cache !== "no-store") throw new Error("unexpected request " + url);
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
