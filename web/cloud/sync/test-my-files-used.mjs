// ci: web-sync.10 order=51 chrome
// What My files takes in Cloud (my-files.ts askUsed, cloud-route.ts GET volumes/<vid>/usage), against the real
// /api/cloud/v1 in Miniflare, in headless Chromium:
//   - the figure is the bucket's: every object of the volume as it is stored, with the versions it keeps; another
//     account's session, or none, is told nothing;
//   - asked only once something changed there, and not again by a look that finds nothing; the other tab of the browser,
//     which doesn't sync, has it too;
//   - a site that doesn't tell it: nothing is said, the sync as ever, and it isn't asked again;
//   - 300 small files are read by another browser with a few requests, for they lie together in Cloud;
//   - the built Agents page: beside "My files" in Files, in few words, the line under it as it was.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/cloud/sync/test-my-files-used.mjs
import { checks, PLACE, rig } from "./my-files-rig.mjs";

const A = "a9f1a9f1-0001-4a9f-8a9f-a9f1a9f1b001", B = "a9f1a9f1-0002-4a9f-8a9f-a9f1a9f1b002";
const { ok, done } = checks();
const asks = `requests.filter((x) => x.endsWith("/usage")).length`;
try {
  const r = await rig({ account: A, n: 2, more: { accounts: [A, B] } });
  try {
    const a = await r.tab(0);
    const got = await a.ev(`[0, 999, 1000, 1449, 9949, 9950, 12345, 999499, 999500, 12300000, 1440000000, 5e15].map(m.sizeWords)`);
    ok(JSON.stringify(got) === JSON.stringify(["0 B", "999 B", "1 KB", "1.4 KB", "9.9 KB", "10 KB", "12 KB", "999 KB", "1 MB", "12 MB", "1.4 GB", "5000 TB"]), "a size in a few characters", got);
    await a.ev(`boot("dev-a")`);
    await a.until(`settled() && mf.view.used !== undefined`);
    const vid = await a.ev(`mf.view.vid`);
    ok((await a.ev(`mf.view.used`)) === (await r.stored(vid)), "a new My files: what its few objects take in the bucket");
    const big = "x".repeat(200_000);
    await a.ev(`(m.MY_FILES.usedMs = 200, put("/big.txt", ${JSON.stringify(big)} + crypto.randomUUID()))`);
    await a.until(`settled() && mf.view.used > 200000`);
    ok((await a.ev(`mf.view.used`)) === (await r.stored(vid)), "a file of 200 KB: the figure follows, still the bucket's");
    const one = await a.ev(`mf.view.used`);
    await a.ev(`ws.remove("/big.txt").then(() => mf.flush())`);
    await a.until(`settled() && mf.view.used !== ${one}`);
    ok((await a.ev(`mf.view.used`)) === (await r.stored(vid)) && (await a.ev(`mf.view.used`)) > one, "…removed: Cloud keeps it, and the figure says so");
    const n = await a.ev(asks);
    await a.ev(`mf.flush().then(() => mf.flush()).then(() => new Promise((r) => setTimeout(r, 1000)))`);
    ok((await a.ev(asks)) === n, "looks that find nothing: not asked again", [n, await a.ev(asks)]);

    const a2 = await r.tab(0);
    await a2.ev(`boot("dev-a")`);
    await a2.until(`mf.view.used !== undefined`);
    ok((await a2.ev(`!mf.view.holder && mf.view.used`)) === (await a.ev(`mf.view.used`)) && (await a2.ev(asks)) === 0, "the browser's other tab has the figure from the one that syncs, without asking");

    const cookie = await r.h.signIn(B), origin = r.h.url;
    const { token } = await (await r.h.fetchAt(origin, "/api/cloud/v1/token", { headers: { cookie, origin } })).json();
    const ask = (h) => r.h.fetchAt(origin, `/api/cloud/v1/volumes/${vid}/usage`, { headers: { cookie, origin, ...h } });
    const other = await ask({ authorization: "Bearer " + token }), none = await ask({});
    ok(other.status === 403 && !/bytes/.test(await other.text()) && none.status === 401, "another account is told nothing of it, nor is a request without a token", [other.status, none.status]);

    // (300 small files, sent together: a browser new to them reads them with a few requests, not two for each)
    await a.ev(`Promise.all(Array.from({ length: 300 }, (_, i) => put("/many/f" + i + ".txt", "file " + i + " " + crypto.randomUUID()))).then(() => true)`);
    await a.until(`settled()`, 60000);
    r.origins[1].rewrite((url) => (url.endsWith("/usage") ? 404 : null));
    const b = await r.tab(1);
    await b.ev(`(m.MY_FILES.usedMs = 0, boot("dev-b"))`);
    await b.until(`settled() && ${asks} === 1`, 120000);
    const pieces = await b.ev(`requests.filter((x) => /^GET .*[/]objects[/]data[/]/.test(x)).length`);
    ok((await b.ev(`get("/many/f299.txt")`))?.startsWith("file 299 ") && pieces > 0 && pieces < 10, "300 small files, in a browser that has none of them: there with a few requests", pieces);
    await b.ev(`put("/b.txt", "from b").then(() => mf.flush())`);
    await b.until(`settled()`);
    await b.ev(`new Promise((r) => setTimeout(r, 500))`);
    ok((await b.ev(`mf.view.used === undefined && mf.view.line === "saved"`)) && (await b.ev(asks)) === 1, "a site that doesn't tell it: nothing said, the file saved, and not asked again", await b.ev(`mf.view`));
  } finally { await r.close(); }

  const p = await rig({ account: A, n: 1, built: true });
  try {
    const a = await p.tab(0);
    await a.until(`(${PLACE}).used !== ""`, 20000);
    const at = await a.ev(PLACE), stored = await p.stored(await a.ev(`fetch("/api/cloud/v1/token").then((r) => r.json()).then((t) => fetch("/api/cloud/v1/own", { headers: { authorization: "Bearer " + t.token } })).then((r) => r.json()).then((o) => o.vid)`));
    ok(stored < 1000 && at.used === `${stored} B used` && at.line === "saved" && /encrypted, with the earlier versions/.test(at.usedTitle), "the Agents page: beside My files, what it takes, the line under it as it was", at);
    ok(await a.ev(`(() => { const row = document.querySelector('#side-files-body .ft-place[data-place="browser"]'), n = row.querySelector(".ft-name"), u = row.querySelector(".ft-root"); return n.scrollWidth <= n.clientWidth && u.scrollWidth <= u.clientWidth && Math.abs(n.getBoundingClientRect().top - u.getBoundingClientRect().top) < 8; })()`), "…on the name's line, both whole");
    // (its name in Files: the window that tells about it, as a host's name opens the host's)
    const row = `document.querySelector('#side-files-body .ft-place[data-place="browser"]')`, open = `${row}.getAttribute("aria-expanded")`, was = await a.ev(open);
    await a.ev(`(${row}.querySelector(".ft-name").click(), true)`);
    const w = await a.ev(`(document.querySelector("dialog.om-set-dlg[open]")?.innerText ?? "").replace(/\\s+/g, " ")`);
    ok(/^My files × Now Saved/.test(w) && w.includes(`${stored} B in Cloud`) && (await a.ev(open)) === was, "a click on My files: how it is and what it takes, and its files stay open or closed as they were", w);
    const SAYS = `(document.querySelector("dialog.om-set-dlg[open]")?.innerText ?? "").replace(/\\s+/g, " ")`;
    await a.ev(`window.__pageFiles.w.putFile("/large.txt", new TextEncoder().encode(${JSON.stringify("y".repeat(200_000))} + crypto.randomUUID())).then(() => true)`);
    const followed = await a.until(`/^[0-9]{3} KB used$/.test((${PLACE}).used) && (${PLACE}).line === "saved" && ${SAYS}.includes((${PLACE}).used.replace(" used", " in Cloud")) && /Now Saved/.test(${SAYS})`, 60_000).then(() => true, () => false);
    ok(followed, "…a file of 200 KB written while it's open: it says the new size, as the row does", await a.ev(`({ row: ${PLACE}, window: ${SAYS} })`));
    await a.ev(`(document.querySelector("dialog.om-set-dlg[open]").close(), ${row}.querySelector(".ft-caret").click(), true)`);
    ok((await a.ev(open)) !== was && !(await a.ev(`!!document.querySelector("dialog[open]")`)), "…on its triangle: opened or closed, no window");
    await a.ev(`(${row}.querySelector(".ft-caret").click(), true)`);
  } finally { await p.close(); }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
}
done();
