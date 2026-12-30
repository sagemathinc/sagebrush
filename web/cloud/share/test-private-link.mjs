// ci: web-sync.2 order=59 chrome
// A private link end to end: made in one browser, opened in another that isn't signed in, in headless Chromiums on the built
// site, against this directory's share server in Miniflare and its files on another origin (web/share/serve-dev.mjs).
//   - without a plan none is made, and nothing public in its place; with one, what goes up and what is stored can't be read;
//   - the whole link opens: title, files, a notebook that runs and reads a file beside it, a download, a copy; the key is out of the
//     address at once, never in a request, and still here after a reload;
//   - without its key, or with a wrong one, it says so and shows nothing; the key put behind it in the same tab opens it;
//   - a new version comes at the same link; only a browser with the key can make one; a file changed on the server isn't shown;
//   - Your shares lists it with its title and its whole link where its key is; elsewhere it can only be deleted;
//   - a sign-out takes the keys, and none is written after it;
//   - an answer that was lost: the same try again finds the link, with the key that opens it; where that key isn't, no other is
//     taken for it; a link of another account isn't ended, nor said to be.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/share/test-private-link.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrations } from "./migrations.mjs";
import { browser } from "../../agents/a14-cases.mjs";
import { open } from "../../workspace/cloud-devices.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify;
Object.assign(process.env, { SHARE_DEV_ENTRY: join(here, "test-entry.ts"), SHARE_DEV_MIGRATIONS: J(migrations().map((m) => m.path)), SHARE_DEV_EXPECT: "hosted" });
const { startDev } = await import("../../share/serve-dev.mjs");
let count = 0, failures = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
if (!existsSync(join(here, "../../dist/sagebrush-share-private-publish.js"))) { console.log("FAIL web/dist isn't built: SAGEBRUSH_AGENTS=1 bun web/build.ts first"); process.exit(1); }

const A = "a11ce000-0000-4000-8000-00000000000a", dev = await startDev({ sitePort: 0, filesPort: 0 }), makers = await browser(), readers = await browser();
const now = Math.floor(Date.now() / 1000), plan = () => dev.db.prepare("INSERT INTO grants (id, account_id, private_links, valid_from, valid_until, source, created_at, created_by) VALUES (?1, ?2, 1, ?3, ?4, 'admin', 1, 'test')").bind("p".repeat(26), A, now - 100, now + 1e6).run();
const sha = (b) => createHash("sha256").update(b).digest("hex");
const SECRET = "the plans for spring", CSV = "town,people\nAda,41\n";
const NB = J({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", language: "python", display_name: "Python 3" } }, cells: [{ cell_type: "markdown", id: "a", metadata: {}, source: [`# ${SECRET}`] }, { cell_type: "code", id: "b", metadata: {}, execution_count: null, outputs: [], source: ["print(open('data/towns.csv').read().split()[1] + '!')"] }] });
const FILES = { "plans.ipynb": NB, "data/towns.csv": CSV, "empty.txt": "" };
try {
  const a = await makers.tab();
  await open(a, dev.site + "/s/", "true");
  await a.ev(`fetch("/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: ${J(A)} }) }).then((r) => r.status)`);
  await dev.db.prepare("INSERT OR REPLACE INTO test_plans (account_id, plan) VALUES (?1, ?2)").bind(A, J({ tier: "member", storage_bytes: 1e8, max_file_bytes: 1e7, private_links: false })).run().catch(() => {});
  const loadMod = (P) => P.ev(`import("/sagebrush-share-private-publish.js").then((m) => { window.P = m; return true; })`);
  await loadMod(a);
  const publish = (P, o) => P.ev(`(async () => { const files = ${J(o.files ?? FILES)}; try { return await window.P.publishPrivate({ account: ${J(A)}, id: ${J(o.id ?? null)}, attempt: ${J(o.attempt)}, title: ${J(o.title ?? "Spring in Oslo")}, license: "CC-BY-4.0", author: "Ada Lovelace",
    files: Object.entries(files).map(([path, text]) => ({ path, size: new TextEncoder().encode(text).length, read: async () => new TextEncoder().encode(text) })) }); } catch (e) { return { error: e.message, code: e.code ?? null, kind: e.kind ?? null, key: e.share?.key ?? null }; } })()`);
  const collections = async () => (await dev.db.prepare("SELECT id, kind, title FROM collections ORDER BY created").all()).results;

  const no = await publish(a, { attempt: "1".repeat(32) }), may0 = await a.ev(`P.mayBePrivate()`);
  ok(no.code === "plan" && may0 === "no" && (await collections()).length === 0 && (await a.ev(`P.privateLinksHere(${J(A)}).then((x) => x.length)`)) === 0, "without a plan: said, and neither a private link nor a public one is made", { no, may0 });
  await plan();
  const made = await publish(a, { attempt: "1".repeat(32) }), link = new URL(made.url ?? "http://x/");
  const key = link.hash.slice(3), all = await collections();
  ok(/^\/s\/[a-z2-7]{12}$/.test(link.pathname) && /^[A-Za-z0-9_-]{43}$/.test(key) && (await a.ev(`P.mayBePrivate()`)) === "yes" && all.length === 1 && all[0].kind === "private" && all[0].title === "", "with one: made, its key behind the # and nowhere on the server", { made, all });
  {
    const stored = [];
    for (const o of (await dev.bucket.list()).objects) stored.push(Buffer.from(await (await dev.bucket.get(o.key)).arrayBuffer()).toString("latin1"));
    const rows = J((await dev.db.prepare("SELECT * FROM collections").all()).results) + J((await dev.db.prepare("SELECT * FROM versions").all()).results) + J((await dev.db.prepare("SELECT * FROM upload_receipts").all()).results);
    const seen = [SECRET, "Oslo", "Ada", "towns", "plans", "CC-BY", key, sha(NB), sha(CSV)].filter((w) => [...stored, rows].some((s) => s.includes(w)));
    ok(stored.length >= 5 && !seen.length, "nothing of it, not a name nor a file's own hash, can be read in what the server keeps", { seen, stored: stored.length });
  }

  // ---- another browser, nobody signed in
  const r = await readers.tab(), said = (P) => P.ev(`document.querySelector("#status").textContent`), title = (P) => P.ev(`document.querySelector("#title").textContent`);
  const at = (P, url, until) => P.send("Page.navigate", { url }).then(() => P.until(until, 40000));
  dev.log.site.length = dev.log.files.length = 0;
  await r.send("Page.enable", {});
  await at(r, made.url, `document.querySelector("#title")?.textContent === "Spring in Oslo"`);
  const page = await r.ev(`({ url: location.href, files: [...document.querySelectorAll("#files li")].map((x) => x.innerText.replace(/\\s+/g, " ")), meta: document.querySelector("#meta").innerText })`);
  ok(page.url === dev.site + link.pathname && page.files.length === 3 && /by Ada Lovelace/.test(page.meta) && /Private link/.test(page.meta), "opened with the whole link: its title, its files and who it's by; the key is gone from the address", page);
  await r.until(`document.body.innerText.includes(${J(SECRET)})`, 40000);
  const cell = `[...document.querySelectorAll(".cell")].find((c) => (c.querySelector("textarea")?.value ?? c.innerText).includes("towns.csv"))`;
  await r.until(`!!${cell}`, 20000);
  await r.ev(`(() => { const c = ${cell}, b = [...c.querySelectorAll("button")].find((b) => /run/i.test(b.title + b.ariaLabel + b.textContent)); b.click(); return true; })()`);
  await r.until(`${cell}.innerText.includes("Ada,41!")`, 90000).catch(() => {});
  ok(await r.ev(`${cell}.innerText.includes("Ada,41!")`), "its notebook runs, and reads the file beside it", await r.ev(`[${cell}.innerText, document.querySelector("#status").textContent]`));
  await r.ev(`(() => { window.saved = []; const f = URL.createObjectURL; URL.createObjectURL = (b) => { b.text().then((t) => saved.push(t)); return f.call(URL, b); }; [...document.querySelectorAll("#files li")].find((x) => x.innerText.includes("towns")).querySelector(".dl").click(); return true; })()`);
  await r.until(`saved.length === 1`, 10000).catch(() => {});
  ok((await r.ev(`saved[0]`)) === CSV, "a file downloaded is the file as it was", await r.ev(`saved`));
  await r.ev(`(navigator.clipboard.writeText = (t) => { window.copied = t; return Promise.resolve(); }, [...document.querySelectorAll("#meta button")].find((b) => b.textContent === "Copy link").click(), true)`);
  ok((await r.ev(`copied`)) === made.url, "Copy link beside it gives the whole link, which the address no longer is", await r.ev(`copied`));
  const asked = [...dev.log.site, ...dev.log.files].filter((u) => u.includes(key.slice(0, 12)) || u.includes("k="));
  ok(!asked.length, "the key is in no request", asked);
  await r.send("Page.reload", {});
  await r.until(`document.querySelector("#title")?.textContent === "Spring in Oslo" && performance.getEntriesByType("navigation")[0].type === "reload"`, 40000).catch(() => {});
  ok((await title(r)) === "Spring in Oslo" && !(await r.ev(`location.href`)).includes("#"), "loaded again in this tab: it opens", [await title(r), await said(r)]);

  // ---- the key leaves the browser in nothing: this tab's own requests with their headers (the referrer) and bodies, to any site, and
  //      what this site and its files host got from anywhere, headers too, while
  //      the link is opened, somebody signs in from the page and comes back, and the page has an error
  {
    const s = await readers.tab(), sent = [];
    readers.handlers.add((m) => { if (m.sessionId === s.sessionId && /^Network\.(requestWillBeSent|requestWillBeSentExtraInfo|webSocketCreated|webSocketFrameSent)$/.test(m.method)) { const { url, headers, postData } = m.params.request ?? m.params; sent.push(J([url, headers, postData, m.params.response?.payloadData])); } });
    await s.send("Page.enable", {}); await s.send("Network.enable", { maxPostDataSize: 1e6 });
    dev.log.heads.length = 0;
    await at(s, made.url, `document.querySelector("#title")?.textContent === "Spring in Oslo"`);
    await s.ev(`(import("/sagebrush-share-mine.js").then((m) => m.openYourShares()), true)`);
    await s.until(`!!document.querySelector('#sbminedlg a[href^="/auth/login"]')`, 15000).catch(() => {});
    const back = new URL(await s.ev(`document.querySelector('#sbminedlg a[href^="/auth/login"]')?.href ?? location.origin`)).searchParams.get("return");
    ok(back === link.pathname, "signing in from it: the address to come back to is the link's, without the key", back);
    // (the sign-in's own pages are another server's: here the tab goes to another page of the site, is signed in, and comes back)
    await at(s, dev.site + "/s/", `location.pathname === "/s/" && document.readyState === "complete"`);
    await s.ev(`fetch("/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: "b0b00000-0000-4000-8000-00000000000b" }) }).then((r) => r.status)`);
    await at(s, dev.site + back, `document.querySelector("#title")?.textContent === "Spring in Oslo"`).catch(() => {});
    ok((await title(s)) === "Spring in Oslo", "…and back there, signed in, the link opens: this tab has kept the key", [await title(s), await said(s)]);
    await s.ev(`(setTimeout(() => { throw new Error("an error of the page's"); }), void Promise.reject(new Error("and another")), true)`);
    await s.ev(`fetch("/api/share/me?last").then(() => true)`);
    const has = (l) => l.filter((x) => x.includes(key.slice(0, 12)) || /[#?&]k=|%23k%3D/i.test(x));
    ok(s.errors.length >= 2 && sent.some((x) => x.includes("me?last")) && dev.log.heads.some((x) => /"referer"/.test(x)) && !has(sent).length && !has(dev.log.heads).length, "the key is in none of this tab's requests, their headers (the referrer) or bodies, nor in what the two servers got, also after an error on the page", { errors: s.errors, sent: sent.length, heads: dev.log.heads.length, has: [...has(sent), ...has(dev.log.heads)].slice(0, 3) });
  }

  // ---- not the whole link
  const r2 = await readers.tab();
  await r2.send("Page.enable", {});
  const nothing = async (P) => (await P.ev(`document.querySelectorAll("#files li").length`)) === 0 && !(await P.ev(`document.body.innerText`)).includes("Oslo");
  await at(r2, dev.site + link.pathname, `/private link/.test(document.querySelector("#status")?.textContent)`);
  ok(/the end of it is missing/.test(await said(r2)) && (await nothing(r2)), "without its key, in another tab: said, and nothing of it is shown", await said(r2));
  const wrong = (key[0] === "A" ? "B" : "A") + key.slice(1);
  await r2.ev(`(location.hash = ${J("#k=" + wrong)}, true)`);
  await r2.until(`/doesn't open/.test(document.querySelector("#status")?.textContent)`, 20000).catch(() => {});
  ok(/doesn't open/.test(await said(r2)) && (await nothing(r2)), "with another key: said, and nothing of it is shown", await said(r2));
  await r2.ev(`(location.hash = ${J("#k=" + key)}, true)`);
  await r2.until(`document.querySelector("#title")?.textContent === "Spring in Oslo"`, 20000).catch(() => {});
  ok((await title(r2)) === "Spring in Oslo", "the whole link put into the same tab: it opens", [await title(r2), await said(r2)]);

  // ---- a new version, and a browser without the key
  const id = link.pathname.slice(3), two = await publish(a, { id, title: "Spring in Bergen", files: { "a.txt": "two" } });
  await at(r2, made.url, `document.querySelector("#title")?.textContent === "Spring in Bergen"`).catch(() => {});
  ok(two.url === made.url && two.version !== made.version && (await title(r2)) === "Spring in Bergen", "a new version is at the same link", { two, title: await title(r2) });
  const newer = await readers.tab();
  await newer.send("Page.enable", {});
  await at(newer, `${dev.site}${link.pathname}@${made.version.slice(0, 16)}#k=${key}`, `document.querySelector("#title")?.textContent === "Spring in Oslo"`).catch(() => {});
  await newer.ev(`([...document.querySelectorAll("#meta a")].find((x) => /newer version/.test(x.textContent))?.click(), true)`);
  await newer.until(`document.querySelector("#title")?.textContent === "Spring in Bergen"`, 20000).catch(() => {});
  ok((await title(newer)) === "Spring in Bergen" && !(await newer.ev(`location.href`)).includes("#"), "from an older version to the newest: it opens too", [await title(newer), await said(newer)]);
  const c = await readers.tab();
  await open(c, dev.site + "/s/", "true");
  await c.ev(`fetch("/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: ${J(A)} }) }).then((r) => r.status)`);
  await loadMod(c);
  const away = await publish(c, { id });
  ok(away.code === "elsewhere", "the same account in a browser that hasn't the key: no new version, and said why", away);

  // ---- an answer that was lost
  const lost = await a.ev(`(async () => { const f = window.fetch; window.fetch = async (u, i) => { const r = await f(u, i); if (String(u).endsWith("first-upload")) { window.fetch = f; throw new TypeError("Failed to fetch"); } return r; }; return true; })()`) && (await publish(a, { attempt: "2".repeat(32), title: "Lost" }));
  // (until it's tried again, the only key to it is in a row without an id: a sign-out has to say so)
  const waiting = await a.ev(`P.linkKeys.all(${J(A)}).then((x) => x.filter((r) => !r.id).map((r) => r.attempt[0]))`), told = await a.ev(`P.linksHere().then((x) => x.filter((r) => !r.id).map((r) => r.attempt[0]))`);
  ok((await collections()).length === 2 && J(waiting) === J(["2"]) && J(told) === J(["2"]), "a link was made whose answer was lost: its key is here without an id, and a sign-out is told of it", { waiting, told });
  const again = await publish(a, { attempt: "2".repeat(32), title: "Lost" }), list = await a.ev(`P.privateLinksHere(${J(A)})`), found = list.find((x) => x.title === "Lost");
  await at(r2, found?.url ?? dev.site, `document.querySelector("#title")?.textContent === "Lost"`).catch(() => {});
  ok(lost.error && again.kind === "used" && (await collections()).length === 2 && (await title(r2)) === "Lost", "a try whose answer was lost, again: the link it made is found, and its key opens it", { lost, again, list, title: await title(r2) });

  // (…again where the key isn't: in another browser of the account, which makes one of its own for the same attempt, twice)
  const LOST = list.find((x) => x.title === "Lost")?.id, rowsIn = (P) => P.ev(`P.linkKeys.all(${J(A)}).then((x) => x.map((r) => [r.attempt[0], r.id ?? null, r.key]))`);
  ok(again.key === true, "…and it says that its key is here", again);
  const c1 = await publish(c, { attempt: "2".repeat(32), title: "Lost" }), c2 = await publish(c, { attempt: "2".repeat(32), title: "Lost" });
  ok([c1, c2].every((x) => x.kind === "used" && x.key === false) && !(await rowsIn(c)).length && (await collections()).length === 2, "…in a browser without its key, twice: the link is found, said to have no key here, and no other key is kept for it", { c1, c2, rows: await rowsIn(c) });
  // (…and where a try that never got as far left a key of its own)
  await c.ev(`P.linkKeys.put({ account: ${J(A)}, attempt: "2".repeat(32), key: ${J("B".repeat(42) + "A")}, title: "Lost", at: 1 }).then(() => true)`);
  const c3 = await publish(c, { attempt: "2".repeat(32), title: "Lost" });
  ok(c3.kind === "used" && c3.key === false && (await rowsIn(c)).every((x) => x[1] === null) && !(await c.ev(`P.privateLinksHere(${J(A)}).then((x) => x.length)`)), "…with a key that isn't the link's: it isn't given as the link's", { c3, rows: await rowsIn(c) });
  // (…and where that can't be told: the link's list doesn't come)
  await a.ev(`P.linkKeys.byId(${J(A)}, ${J(LOST)}).then(({ id, ...r }) => P.linkKeys.put(r)).then(() => true)`);
  const cut = await a.ev(`(() => { const f = window.fetch; window.fetch = (u, i) => (String(u).includes("/api/share/c/") ? Promise.reject(new TypeError("Failed to fetch")) : f(u, i)); window.uncut = () => { window.fetch = f; }; return true; })()`) && (await publish(a, { attempt: "2".repeat(32), title: "Lost" })), cutRows = await rowsIn(a);
  await a.ev(`(uncut(), true)`);
  const uncut = await publish(a, { attempt: "2".repeat(32), title: "Lost" });
  ok(cut.code === "unchecked" && cutRows.find((x) => x[0] === "2")?.[1] === null && uncut.key === true && (await a.ev(`P.privateLinksHere(${J(A)})`)).find((x) => x.id === LOST)?.url === found.url, "…not to be told just now: said, nothing taken for its key; the next try finds it", { cut, cutRows, uncut });
  // (…and where the server says that it was made as a public one: a key that was here before isn't thrown away for that, one made now is)
  const says = await a.ev(`(async () => {
    const f = window.fetch, out = [];
    window.fetch = async (u, i) => (String(u).endsWith("first-upload") ? new Response(JSON.stringify({ error: "attempt_used", collection: ${J(LOST)}, version: "0".repeat(64), url: "/s/x", kind: "public" }), { status: 409, headers: { "content-type": "application/json" } }) : f(u, i));
    try {
      await P.linkKeys.put({ account: ${J(A)}, attempt: "7".repeat(32), key: ${J("B".repeat(42) + "A")}, title: "Here before", at: 1 });
      for (const d of ["7", "8"]) await P.publishPrivate({ account: ${J(A)}, id: null, attempt: d.repeat(32), title: "x", files: [{ path: "x.txt", size: 1, read: async () => new Uint8Array([65]) }] }).catch((e) => out.push(e.kind + " " + e.share?.kind));
    } finally { window.fetch = f; }
    const left = (await P.linkKeys.all(${J(A)})).filter((r) => /^[78]/.test(r.attempt)).map((r) => [r.attempt[0], r.id ?? null]);
    await P.linkKeys.drop(${J(A)}, "7".repeat(32));
    return { out, left };
  })()`);
  ok(J(says) === J({ out: ["used public", "used public"], left: [["7", null]] }), "…said by the server to be public: a key that was here before stays, one made just now goes", says);
  {
    // ---- ending a link: another account's isn't ended, and isn't said to be
    const d = await (await browser()).tab(), end = (P) => P.ev(`P.endLink(${J(LOST)})`);
    await open(d, dev.site + "/s/", "true");
    await d.ev(`fetch("/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "dev-token", account_id: "b0b00000-0000-4000-8000-00000000000b" }) }).then((r) => r.status)`);
    await loadMod(d);
    const there = async () => (await collections()).some((x) => x.id === LOST);
    const other = await end(d), still = await there();
    const off = await d.ev(`(async () => { const f = window.fetch; window.fetch = (u, i) => (i?.method === "DELETE" ? f(u, i) : Promise.reject(new TypeError("Failed to fetch"))); try { return await P.endLink(${J(LOST)}); } finally { window.fetch = f; } })()`);
    ok(other === "another" && off === "there" && still, "another account's link isn't ended, and it says so; without an answer it isn't said to have ended", { other, off, still });
  }

  // ---- the server has other bytes than those that went up
  const files = (await (await fetch(`${dev.site}/api/share/c/${id}`)).json()).manifest.files, zero = files.find((f) => f.path === "0"), row = await dev.db.prepare("SELECT key FROM holdings WHERE sha256 = ?1").bind(zero.sha256).first();
  const b = Buffer.from(await (await dev.bucket.get(row.key)).arrayBuffer());
  b[40] ^= 1;
  await dev.bucket.put(row.key, b);
  const r3 = await (await browser()).tab();
  await r3.send("Page.enable", {});
  await at(r3, made.url, `document.querySelector("#title")?.textContent === "Spring in Bergen"`);
  await r3.ev(`(document.querySelector("#files .dl").click(), true)`);
  await r3.until(`/isn't the file/.test(document.querySelector("#status").textContent)`, 15000).catch(() => {});
  ok(/a\.txt couldn't be opened: what the server has isn't the file/.test(await said(r3)), "a file changed on the server: not given, and said", await said(r3));

  // ---- Your shares
  const mine = async (P) => {
    await P.ev(`(import("/sagebrush-share-mine.js").then((m) => m.openYourShares()), true)`);
    await P.until(`!!document.querySelector("#sbminedlg .row")`, 15000);
    return P.ev(`[...document.querySelectorAll("#sbminedlg .row")].map((r) => ({ id: r.dataset.id, text: r.querySelector(".what").innerText, tip: r.querySelector("b").title, buttons: [...r.querySelectorAll("button")].map((b) => b.textContent) }))`);
  };
  const press = (P, id, text) => P.ev(`([...document.querySelectorAll('#sbminedlg .row[data-id="${id}"] button')].find((b) => b.textContent === ${J(text)}).click(), true)`);
  const listed = (await mine(a)).find((x) => x.id === id), there = (await mine(c)).find((x) => x.id === id);
  await a.ev(`(navigator.clipboard.writeText = (t) => { window.copied = t; return Promise.resolve(); }, true)`);
  await press(a, id, "Copy link");
  ok(/Spring in Bergen/.test(listed.text) && /Private link/.test(listed.text) && !listed.tip && J(listed.buttons) === J(["Versions", "Copy link", "Open", "Delete"]) && (await a.ev(`copied`)) === made.url, "Your shares: its title, and the whole link to copy, where its key is", { listed, copied: await a.ev(`copied`) });
  await press(a, id, "Versions");
  await a.until(`document.querySelectorAll("#sbminedlg .vers a").length === 2`, 10000).catch(() => {});
  ok((await a.ev(`[...document.querySelectorAll("#sbminedlg .vers a")].every((x) => x.href.endsWith("#k=" + ${J(key)}))`)), "…its versions' links have it too");
  ok(/^Private link/.test(there.text) && /key isn't in this browser/.test(there.text) && J(there.buttons) === J(["Delete"]), "…in another browser: that it's there, and only to delete", there);
  await press(c, id, "Delete"); await press(c, id, "Delete");
  await c.until(`!document.querySelector('#sbminedlg .row[data-id="${id}"]')`, 15000).catch(() => {});
  ok((await fetch(`${dev.site}/api/share/c/${id}`)).status === 410 || !(await collections()).some((x) => x.id === id), "…and deleted from there it's gone for everybody", await collections());

  // (the list lacks one that is still there: an answer cut short)
  const short = await a.ev(`(async () => { const f = window.fetch, asked = []; window.fetch = async (u, i) => { const r = await f(u, i), p = String(u); if (p.includes("/api/share/c/")) asked.push([p.slice(-12), r.status]); return p.endsWith("/api/share/mine") ? new Response(JSON.stringify({ collections: [] })) : r; };
    void import("/sagebrush-share-mine.js").then((m) => m.openYourShares());
    for (let i = 0; i < 100 && asked.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300)); window.fetch = f; return { asked, left: (await P.privateLinksHere(${J(A)})).map((x) => x.title) }; })()`);
  ok(short.asked.length === 2 && J(short.asked.map((x) => x[1]).sort()) === "[200,404]" && short.left.length === 2, "a list that lacks two links, one of them still there: both keys stay", short);
  await mine(a);
  await a.until(`!!document.querySelector('#sbminedlg .row[data-id="${id}"]')`, 10000).catch(() => {});
  const lostRow = await a.ev(`(() => { const r = document.querySelector('#sbminedlg .row[data-id="${id}"]'); return r && { text: r.innerText, buttons: r.querySelectorAll("button").length }; })()`), kept = await a.ev(`P.privateLinksHere(${J(A)}).then((x) => x.map((y) => y.title))`);
  ok(kept.length === 2 && kept.includes("Lost") && /Spring in Bergen/.test(lostRow?.text ?? "") && /Not found/.test(lostRow.text) && lostRow.buttons === 1, "…the one the server doesn't find is said to be not found, and its key is kept", { kept, lostRow });
  const titles = () => a.ev(`P.privateLinksHere(${J(A)}).then((x) => x.map((y) => y.title))`);
  await press(a, id, "Forget this key"); await press(a, id, "Keep it");
  const stays = await titles();
  await press(a, id, "Forget this key"); await press(a, id, "Forget it");
  await a.until(`!document.querySelector('#sbminedlg .row[data-id="${id}"]')`, 10000).catch(() => {});
  ok(stays.length === 2 && J(await titles()) === J(["Lost"]), "…Forget this key asks first; Keep it keeps it; then that key goes, and no other", { stays, left: await titles() });

  // ---- its owner's plan ended more than 30 days ago: closed for others, and its owner still opens it, files and all
  {
    const x = (await a.ev(`P.privateLinksHere(${J(A)})`)).find((y) => y.id === LOST), until = (t) => dev.db.prepare("UPDATE grants SET valid_from = ?1, valid_until = ?2").bind(Math.min(t, now) - 100, t).run();
    await until(now - 31 * 86400);
    const o = await (await browser()).tab();
    await o.send("Page.enable", {});
    await at(o, x.url, `/isn't open any more/.test(document.querySelector("#status")?.textContent ?? "")`).catch(() => {});
    ok((await said(o)) === "This private link isn't open any more. Ask whoever sent it to you." && (await o.ev(`document.querySelectorAll("#files li").length`)) === 0 && !(await o.ev(`document.body.innerText`)).includes("Lost"), "30 days after the plan's end: others are told that it isn't open any more, and see nothing of it", await said(o));
    const w = await makers.tab();
    await w.send("Page.enable", {});
    dev.log.files.length = 0;
    await at(w, x.url, `document.querySelector("#title")?.textContent === "Lost" && document.body.innerText.includes(${J(SECRET)})`).catch(() => {});
    await w.ev(`(() => { window.saved = []; const f = URL.createObjectURL; URL.createObjectURL = (b) => { b.text().then((t) => saved.push(t)); return f.call(URL, b); }; [...document.querySelectorAll("#files li")].find((x) => x.innerText.includes("towns"))?.querySelector(".dl").click(); return true; })()`);
    await w.until(`saved.length === 1`, 10000).catch(() => {});
    ok((await title(w)) === "Lost" && (await w.ev(`saved[0]`)) === CSV && dev.log.files.length >= 3 && dev.log.files.every((u) => u.startsWith("/o/")), "…its owner opens it all the same, and downloads a file, each from its signed address", { title: await title(w), said: await said(w), saved: await w.ev(`saved`), files: dev.log.files.slice(0, 3) });
    await until(now + 1e6);
    await at(o, x.url, `document.querySelector("#title")?.textContent === "Lost"`).catch(() => {});
    ok((await title(o)) === "Lost", "…paid again: it opens for everybody at the same address", await said(o));
  }

  // ---- what the sealed list doesn't take is said before anything goes
  {
    const posts = () => dev.log.site.length, n = posts(), stored = (await dev.bucket.list()).objects.length;
    const bad = [];
    for (const files of [{ "a/../b.txt": "x" }, { "a\\b.txt": "x" }, {}]) bad.push(await publish(a, { attempt: "4".repeat(32), files }));
    ok(bad.every((x) => /Nothing was uploaded|no files/.test(x.error ?? "")) && posts() === n && (await dev.bucket.list()).objects.length === stored, "a name that can't be shared: said before anything goes", bad);
    const long = await publish(a, { attempt: "5".repeat(32), title: "é".repeat(199) + "🌲 and more" }), r5 = await readers.tab();
    await at(r5, long.url ?? dev.site, `document.querySelector("#title")?.textContent.startsWith("éé")`).catch(() => {});
    ok(long.url && (await title(r5)) === "é".repeat(199), "a title that is too long is cut, not in the middle of a character", long);
    // (the server says that it's a public one)
    await dev.db.prepare("UPDATE collections SET kind = 'public' WHERE id = ?1").bind(long.id).run();
    const r6 = await readers.tab();
    await at(r6, long.url, `/isn't the private link/.test(document.querySelector("#status")?.textContent ?? "")`).catch(() => {});
    ok(/isn't the private link you were given/.test(await said(r6)) && (await nothing(r6)), "a link with a key that the server calls public: said, and nothing of it is shown", await said(r6));
    await dev.db.prepare("UPDATE collections SET kind = 'private' WHERE id = ?1").bind(long.id).run();
  }

  // ---- a sign-out, by the page's own way
  // (hostlink/sign-out.ts, which every page's Sign out goes through: a second copy of it in the page is one with the first)
  const out = execFileSync("bun", ["build", join(here, "../../workspace/hostlink/sign-out.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8" });
  await a.ev(`(() => { ${out.replace(/export\s*\{[^}]*\};?\s*$/, "")}; window.signOutHere = forgetHosts; return true; })()`);
  const outs = await a.ev(`(async () => { const before = (await P.privateLinksHere(${J(A)})).length; await signOutHere(); return { before, after: (await P.privateLinksHere(${J(A)})).length }; })()`);
  ok(outs.before >= 1 && outs.after === 0, "a sign-out: this browser's keys go", outs);
  // (another tab's, heard here only once a key was written after its deletion)
  const heard = await a.ev(`P.linkKeys.put({ account: ${J(A)}, attempt: "6".repeat(32), key: "k", title: "t", at: 1 }).then(() => P.linkKeys.all(${J(A)})).then((x) => x.length)`), other = await makers.tab();
  await open(other, dev.site + "/s/", "true");
  await other.ev(`(localStorage.setItem("sb-hosts-forget", "forget 1"), localStorage.removeItem("sb-hosts-forget"), true)`);
  await a.until(`P.linkKeys.all(${J(A)}).then((x) => !x.length)`, 5000).catch(() => {});
  ok(heard === 1 && (await a.ev(`P.linkKeys.all(${J(A)}).then((x) => x.length)`)) === 0, "…another tab's, heard late: a key written meanwhile goes too");
  const late = await a.ev(`(async () => { const f = window.fetch; let n = 0; window.fetch = async (u, i) => { if (i?.method === "POST" && !n++) await signOutHere(); return f(u, i); }; try { await P.publishPrivate({ account: ${J(A)}, id: null, attempt: "3".repeat(32), title: "Late", files: [{ path: "x.txt", size: 1, read: async () => new Uint8Array([65]) }] }); return { made: true }; } catch (e) { return { error: e.message }; } finally { window.fetch = f; } })()`), left = await a.ev(`P.linkKeys.all(${J(A)}).then((x) => x.length)`);
  ok(/signed out/.test(late.error ?? "") && left === 0, "…also of one being made meanwhile, and said", { late, left });
  ok(![...a.errors, ...r.errors, ...r2.errors, ...r3.errors].length, "no page errors", [...a.errors, ...r.errors, ...r2.errors, ...r3.errors].slice(0, 3));
} catch (e) { ok(false, "the run threw: " + String(e?.stack ?? e).slice(0, 900)); } finally { await dev.close().catch(() => {}); }
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
