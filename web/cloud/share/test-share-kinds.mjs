// ci: web-sync.2 order=64 chrome
// Share… of a notebook beside a chat on the Agents page, where a link may be private or public (web/share-client/dialog.ts,
// notebook-share.ts, publish.ts), in headless Chromium against this directory's share server in Miniflare:
//   - which kind it will be, and who can read it, is said before anything is sent, and on the link afterwards;
//   - private never becomes public by itself: not without a plan, not when that can't be asked, not when sealing fails;
//   - a link stays what it is: the other kind is a new link, and the one before ends only when the person says so;
//   - an answer that was lost: the try is finished as the kind it was, and what the site made is called what it is;
//   - without its key a private link isn't shown, and a new one can be made;
//   - a private link is never taken for a public one on the site's word, nor where the notebook has lost its kind: not a file
//     goes readable, from this page or the old one; and a copy of a notebook has none of its links.
// (A private link's own page: test-private-link.mjs.)
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/share/test-share-kinds.mjs
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrations } from "./migrations.mjs";
import { device } from "../../workspace/cloud-devices.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
Object.assign(process.env, { SHARE_DEV_ENTRY: join(here, "test-entry.ts"), SHARE_DEV_MIGRATIONS: J(migrations().map((m) => m.path)), SHARE_DEV_EXPECT: "hosted" });
const { startDev } = await import("../../share/serve-dev.mjs");
const A = "a11ce000-0000-4000-8000-00000000000a", dev = await startDev({ sitePort: 0, filesPort: 0 });
const now = Math.floor(Date.now() / 1000);
const plan = () => dev.db.prepare("INSERT OR REPLACE INTO grants (id, account_id, private_links, valid_from, valid_until, source, created_at, created_by) VALUES (?1, ?2, 1, ?3, ?4, 'admin', 1, 'test')").bind("p".repeat(26), A, now - 100, now + 1e6).run();
const planEnds = () => dev.db.prepare("UPDATE grants SET valid_until = ?1").bind(now - 1).run();
let failures = 0, count = 0;
const ok = (id, c, msg, detail) => { count++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + J(detail)?.slice(0, 1200) : ""}`); if (!c) failures++; };
const D = await device();
const PANE = `document.querySelector("#artifacts .pane-host:not([hidden])")`, CELLS = `${PANE}.querySelector(".file-body > .nb-artifact .nb-root")`, DLG = `document.querySelector("#sharedlg[open]")`;
const REG = `globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")`;
const text = (sel) => `(${DLG}?.querySelector(${J(sel)})?.textContent ?? "")`, seen = (sel) => `!!${DLG}?.querySelector(${J(sel)})?.offsetParent`;
const doc = (code) => J({ cells: [{ cell_type: "code", id: "c1", metadata: {}, execution_count: null, outputs: [], source: [code] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 });
const PRIVATE = "Anyone with the link can read this. Sagebrush's servers can't.", PUBLIC = "Anyone with the link can read this, and so can Sagebrush.";
const load = async (P) => {
  await P.send("Page.navigate", { url: dev.site + "/agents/?ui=next&chat&speed=20&setup=0" });
  await P.until(`document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block") && !!${REG}`, 40000);
};
const CODE = { Free: "free = 1", Mine: "secret_of_mine = 1", Pub: "pub = 1", LostPub: "lostpub = 1", LostPriv: "lostpriv = 1", Swap: "swap = 1", Fail: "fail = 1", NoKey: "nokey = 1", Doubt: "doubt = 1" };
const show = async (P, name) => {
  const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === ${J(name)})`;
  await P.until(`!!${row}`, 15000);
  await P.ev(`(${row}.click(), true)`);
  await P.until(`${CELLS}?.querySelector(".cell textarea")?.value.startsWith(${J(CODE[name.replace(".ipynb", "")])}) && ${PANE}.querySelector(".hnb-saved")?.textContent === "Saved"`, 20000);
  await sleep(600);
};
const share = async (P) => {
  // (the menu of the notebook that is to be seen: each open one has its own, all of them under the page's body)
  await P.ev(`(() => { [...document.querySelectorAll('[aria-haspopup="menu"]')].find((b) => b.offsetParent && b.textContent.trim().startsWith("File")).click(); [...document.querySelectorAll('[data-f="share"]')].find((b) => b.offsetParent || b.getClientRects().length).click(); return true; })()`);
  await P.until(`${text("#sharechecking")} && ${DLG}.querySelector("#sharechecking").dataset.state === "done" && ${text("#sharestate")} && ${text("#sharestate")} !== "Checking…"`, 20000);
  await sleep(400); // (what the site has of the link, and of an earlier try, is read)
};
const look = (P) => P.ev(`(() => { const d = ${DLG}, vis = (s) => { const e = d.querySelector(s); return e?.offsetParent ? e.innerText.replace(/\\s+/g, " ").trim() : null; };
  return { state: vis("#sharestate"), result: d.querySelector("#shareresult").textContent, button: vis("#shareupload"), href: vis("#sharecardlink") === null ? null : d.querySelector("#sharecardlink").href, shown: vis("#sharecardlink"), who: vis("#sharewho"), keep: vis("#sharekeep"),
    kinds: d.querySelector("#sharekind").offsetParent ? [...d.querySelectorAll("#sharekind input")].map((r) => ({ kind: r.value, on: r.checked, off: r.disabled, says: r.closest("label").innerText.replace(/\\s+/g, " ").trim() })) : null,
    note: vis("#sharekindnote"), before: vis("#sharebefore"), title: d.querySelector("#sharetitlein").value, author: d.querySelector("#shareauthor").value }; })()`);
const dayOf = (t) => new Date(t * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric" });
// (Your shares, from the Share window's foot: each row's line, and its kind as the server has it)
const mineRows = async (P) => {
  await P.ev(`(${DLG}.querySelector("#sharemine").click(), true)`);
  await P.until(`document.querySelectorAll("#sbminedlg .row").length > 0`, 15000);
  const kinds = new Map((await all()).map((c) => [c.id, c.kind]));
  return (await P.ev(`[...document.querySelectorAll("#sbminedlg .row[data-id]")].map((r) => ({ id: r.dataset.id, when: r.querySelector(".when")?.textContent ?? "" }))`)).map((r) => ({ ...r, kind: kinds.get(r.id) }));
};
const rowsOf = (rows, kind) => rows.filter((r) => r.kind === kind);
const closeMine = async (P) => { await P.ev(`(document.querySelector('#sbminedlg [aria-label="Close"]').click(), true)`); await P.until(`!document.querySelector("#sbminedlg")`, 5000); };
const press = async (P) => {
  await P.until(`${seen("#shareupload")} && !${DLG}.querySelector("#shareupload").disabled`, 15000);
  await P.ev(`(${DLG}.querySelector("#shareupload").click(), true)`);
  await P.until(`${DLG}.querySelector("#shareupload").getAttribute("aria-busy") === "false" && !!${text("#shareresult")}`, 30000);
  await sleep(400);
  return look(P);
};
const pick = (P, kind) => P.ev(`(${DLG}.querySelector('#sharekind input[value="${kind}"]').click(), true)`);
const instead = (P) => P.ev(`(${DLG}.querySelector("#sharecardmore").click(), ${DLG}.querySelector("#sharekindother").offsetParent ? (${DLG}.querySelector("#sharekindother").click(), true) : false)`);
const close = async (P) => { await P.ev(`(${DLG}.querySelector('[aria-label="Close"]').click(), true)`); await P.until(`!document.querySelector("#sharedlg")`, 5000); };
const stored = (P, path) => P.ev(`(async () => { const e = await window.__pageFiles.w.stat(${J(path)}); return new Promise((ok, no) => { const o = indexedDB.open("sagebrush"); o.onerror = () => no(o.error); o.onsuccess = () => { const r = o.result.transaction("notebooks").objectStore("notebooks").get(e.ref); r.onsuccess = () => { o.result.close(); ok(Object.fromEntries(Object.entries(r.result ?? {}).filter(([k, v]) => k.startsWith("share_") && v !== null))); }; }; }); })()`);
const clear = (P, db, store) => P.ev(`new Promise((ok, no) => { const o = indexedDB.open(${J(db)}); o.onerror = () => no(o.error); o.onsuccess = () => { const t = o.result.transaction(${J(store)}, "readwrite"), s = t.objectStore(${J(store)}), n = s.count(); s.clear(); t.oncomplete = () => { o.result.close(); ok(n.result); }; }; })`);
const type = async (P, t) => { await P.ev(`(() => { const t = ${CELLS}.querySelector(".cell textarea"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`); await P.send("Input.insertText", { text: t }); await sleep(700); await P.until(`${PANE}.querySelector(".hnb-saved")?.textContent === "Saved"`, 10000); };
const shot = async (P, name) => { if (!process.env.SHOTS) return; const { data } = await P.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from(data, "base64")); };
const all = async () => (await dev.db.prepare("SELECT id, kind, title FROM collections").all()).results;
const kindAt = async (href) => { const id = /\/s\/([a-z2-7]{12})/.exec(href ?? "")?.[1]; return (await all()).find((c) => c.id === id)?.kind ?? null; };
/** The page's next answer to `path` is lost, or is `js`; and all it sends from now on is kept in __sent. */
const lose = (P, path = "first-upload") => P.ev(`(() => { const f = window.fetch; window.fetch = async (u, i) => { const r = await f(u, i); if (String(u).includes(${J(path)})) { window.fetch = f; throw new TypeError("Failed to fetch"); } return r; }; return true; })()`);
const answer = (P, answers) => P.ev(`(() => { const f = window.fetch; window.__back = () => { window.fetch = f; return __sent; }; window.__sent = []; window.fetch = async (u, i) => { if ((i?.method ?? "GET") !== "GET") __sent.push(String(u)); for (const [path, status, body] of ${J(answers)}) if (String(u).includes(path)) { if (status) return Response.json(body, { status }); const r = await f(u, i); return r.ok ? Response.json({ ...(await r.json()), ...body }) : r; } return f(u, i); }; return true; })()`);
const back = (P) => P.ev(`window.__back()`);
let front = async () => {}; // (a tab behind another draws nothing, and its dialogs don't close)
const opens = async (href, word) => { const R = await D.tab(); try { await R.send("Page.navigate", { url: "about:blank" }); await R.send("Page.navigate", { url: href }); await R.until(`document.body?.innerText.includes(${J(word)}) || [...document.querySelectorAll("textarea")].some((t) => t.value.includes(${J(word)}))`, 30000); return true; } catch { return R.ev("document.body.innerText.slice(0, 300)").catch(() => "?"); } finally { await R.close?.(); await front(); } };

try {
  const P = await D.tab();
  front = () => P.send("Page.bringToFront");
  await load(P);
  const make = (path, t) => P.ev(`${REG}.createByPerson(${J(path)}, new TextEncoder().encode(${J(t)})).then(() => true)`);
  for (const [n, c] of Object.entries(CODE)) await make(`/${n}.ipynb`, doc(c));
  await P.ev(`fetch("/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: ${J(J({ token: "dev-token", account_id: A }))} }).then((r) => r.status)`);
  await dev.db.prepare("INSERT OR REPLACE INTO test_plans (account_id, plan) VALUES (?1, ?2)").bind(A, J({ tier: "member", storage_bytes: 1e8, max_file_bytes: 1e7, private_links: false })).run().catch(() => {});
  await load(P);

  // ---- no plan: public, said before
  await show(P, "Free.ipynb");
  await share(P);
  const free = await look(P);
  ok("SK-free", free.kinds?.length === 2 && free.kinds[0].off && !free.kinds[0].on && free.kinds[0].says === `Private link ${PRIVATE} Private links come with a plan or a trial.` && free.kinds[1].on && free.kinds[1].says === `Public link ${PUBLIC}` && free.button === "Publish link" && (await all()).length === 0, "without a plan: public is chosen, who can read it is said for both, private says what it takes; nothing is sent by looking", free);
  await shot(P, "0-free");
  const free1 = await press(P);
  ok("SK-free-link", (await kindAt(free1.href)) === "public" && !free1.href.includes("#") && free1.who.startsWith(`Public link. ${PUBLIC}`) && free1.keep === null && free1.kinds === null && /^Published version 1/.test(free1.state) && !("share_kind" in (await stored(P, "/Free.ipynb"))), "published: the link says it is public and that Sagebrush can read it", [free1, await stored(P, "/Free.ipynb")]);
  ok("SK-free-instead", (await instead(P)) === false, "no private one is offered in its place without a plan");
  await close(P);

  // ---- a plan: private unless the person says otherwise
  await plan();
  await show(P, "Mine.ipynb");
  await share(P);
  const p0 = await look(P);
  ok("SK-plan", p0.kinds[0].on && !p0.kinds[0].off && p0.kinds[0].says === `Private link ${PRIVATE}` && !p0.kinds[1].on && !p0.kinds[1].off && p0.button === "Make private link", "with a plan: private is chosen, and said", p0);
  await P.ev(`(() => { const a = ${DLG}.querySelector("#shareauthor"); a.value = "Ada Lovelace"; a.dispatchEvent(new Event("input")); const t = ${DLG}.querySelector("#sharetitlein"); t.value = "Notes of mine"; t.dispatchEvent(new Event("input")); return true; })()`);
  await shot(P, "1-choice");
  if (process.env.SHOTS) { await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true }); await sleep(500); await shot(P, "5-phone"); await P.send("Emulation.clearDeviceMetricsOverride"); await sleep(500); }
  const p1 = await press(P), row1 = (await all()).find((c) => p1.href?.includes(c.id)), key1 = p1.href?.split("#k=")[1] ?? "";
  ok("SK-private", row1?.kind === "private" && row1.title === "" && key1.length === 43 && p1.who.startsWith(`Private link. ${PRIVATE}`) && /^Keep this link: Sagebrush doesn't have its key/.test(p1.keep ?? "") && /^Private link made/.test(p1.state) && (await stored(P, "/Mine.ipynb")).share_kind === "private", "made: private at the site, its title not there, the link says who can read it, and to keep it", [p1, row1]);
  ok("SK-key-unseen", /#…$/.test(p1.shown) && !(await P.ev(`${DLG}.innerText`)).includes(key1), "its key isn't on the screen", p1.shown);
  ok("SK-opens", (await opens(p1.href, "secret_of_mine")) === true, "the whole link opens it");
  await close(P);

  // ---- a new version: at the same link, still private
  await type(P, "\nmore = 2");
  await share(P);
  await P.until(`/changed it since version 1/.test(${text("#sharestate")})`, 15000).catch(() => {});
  const p2 = await look(P);
  ok("SK-changed", /changed it since version 1: 1 cell edited/.test(p2.state) && p2.kinds === null && p2.title === "Notes of mine" && p2.author === "Ada Lovelace" && p2.href === p1.href && p2.button === "Publish version 2", "opened again: its link with its key, what changed since, its title and names as before", p2);
  const p3 = await press(P);
  ok("SK-version", p3.href === p1.href && /^Published version 2/.test(p3.state) && (await all()).length === 2 && (await kindAt(p3.href)) === "private", "a new version at the same link, still private", p3);

  // ---- the other kind: a new link; the one before ends when the person says so, and only then
  const had = await instead(P), q0 = await look(P);
  ok("SK-instead", had && /^This makes a new, public link, which Sagebrush can read\. The private one works until you end it\./.test(q0.note ?? "") && q0.button === "Make public link" && (await all()).length === 2, "public instead: what that means is said first, and nothing is sent yet", q0);
  await P.ev(`(${DLG}.querySelector("#sharekindback").click(), true)`);
  const q1 = await look(P);
  ok("SK-cancel", q1.note === null && q1.button !== "Make public link" && q1.who.startsWith("Private link."), "Cancel: as it was", q1);
  await instead(P);
  await shot(P, "2-instead");
  const q2 = await press(P);
  ok("SK-public", q2.href !== p1.href && (await kindAt(q2.href)) === "public" && (await kindAt(p1.href)) === "private" && q2.who.startsWith(`Public link. ${PUBLIC}`) && q2.keep === null && /^The private link you had, 127\.0\.0\.1:\d+\/s\/[a-z2-7]{12}, still works\. End it\?/.test(q2.before ?? ""), "a new, public link; the private one still there, and asked about", [q2, await all()]);
  await shot(P, "3-asked");
  await close(P);
  await share(P);
  const q3 = await look(P);
  ok("SK-asked-again", /^The private link you had, .* still works/.test(q3.before ?? ""), "not answered: asked again the next time", q3);
  await answer(P, [["share/collections/", 500, { error: "x" }]]);
  await P.ev(`([...${DLG}.querySelectorAll("#sharebefore button")].find((b) => b.textContent === "End it").click(), true)`);
  await P.until(`/couldn't be ended/.test(${text("#sharebefore")})`, 8000).catch(() => {});
  const q4 = await look(P);
  await back(P);
  ok("SK-not-ended", /^It couldn't be ended: it still works/.test(q4.before ?? "") && (await kindAt(p1.href)) === "private", "it can't be ended: said, and it's still there", q4);
  // (the server doesn't find it, as one put back to an older copy of its data wouldn't: not said to have ended, still asked about, its key kept)
  await answer(P, [["share/collections/", 404, { error: "x" }], ["share/c/", 404, { error: "x" }]]);
  await P.ev(`([...${DLG}.querySelectorAll("#sharebefore button")].find((b) => b.textContent === "End it").click(), true)`);
  await P.until(`/doesn't find this link/.test(${text("#sharebefore")})`, 8000).catch(() => {});
  const q5 = await look(P);
  await back(P);
  const keyKept = await P.ev(`import("/sagebrush-share-private-publish.js").then((m) => m.linkKeys.all(${J(A)})).then((x) => x.some((r) => r.id === ${J(p1.href.match(/\/s\/([a-z2-7]{12})/)[1])}))`);
  ok("SK-not-found", /^Sagebrush's server doesn't find this link now, so it couldn't be ended/.test(q5.before ?? "") && /End it/.test(q5.before) && keyKept && !!(await stored(P, "/Mine.ipynb")).share_before?.length, "a link the server doesn't find: not said to have ended, still asked about, its key kept", { q5, keyKept });
  await P.ev(`([...${DLG}.querySelectorAll("#sharebefore button")].find((b) => b.textContent === "End it").click(), true)`);
  await P.until(`/has ended/.test(${text("#sharebefore")})`, 8000).catch(() => {});
  for (let i = 0; i < 40 && (await stored(P, "/Mine.ipynb")).share_before; i++) await sleep(100);
  ok("SK-ended-link", /^The private link you had has ended/.test((await look(P)).before ?? "") && (await kindAt(p1.href)) === null && (await kindAt(q2.href)) === "public" && !(await stored(P, "/Mine.ipynb")).share_before, "ended, and only that one", [await look(P), await all()]);
  await close(P);

  // ---- public first, then private; the public one left be
  await show(P, "Pub.ipynb");
  await share(P);
  await pick(P, "public");
  const b1 = await look(P), b2 = await press(P);
  ok("SK-choose-public", b1.button === "Publish link" && (await kindAt(b2.href)) === "public", "public chosen with a plan", [b1, b2]);
  await instead(P);
  const b3 = await look(P), b4 = await press(P);
  ok("SK-to-private", /what was public may have been copied/.test(b3.note ?? "") && (await kindAt(b4.href)) === "private" && (await kindAt(b2.href)) === "public" && /^The public link you had, .* still works, and Sagebrush can read it/.test(b4.before ?? ""), "private instead: what was public may have been copied, it says; the public one is still there, and asked about", [b3, b4]);
  await P.ev(`([...${DLG}.querySelectorAll("#sharebefore button")].find((b) => b.textContent === "Keep it").click(), true)`);
  await sleep(300);
  await close(P);
  await share(P);
  await P.until(`!!${DLG}`, 5000);
  ok("SK-kept", !(await look(P)).before && (await kindAt(b2.href)) === "public", "kept: not asked again, and it's still there", await look(P));
  await close(P);

  // ---- the answer lost: finished as the kind it was
  await show(P, "LostPriv.ipynb");
  await share(P);
  await lose(P);
  const l1 = await press(P);
  ok("SK-lost", /^It may have been published/.test(l1.state) && l1.button === "Try again" && l1.kinds?.[0].on && l1.kinds[1].off, "a private one's answer lost: it may have been made; the other kind can't be chosen till that is known", l1);
  await close(P);
  await load(P);
  await show(P, "LostPriv.ipynb");
  await share(P);
  const l2 = await look(P), n2 = (await all()).length, l3 = await press(P);
  ok("SK-lost-found", l2.button === "Try again" && l2.kinds?.[0].on && l2.kinds[1].off && (await all()).length === n2 && (await kindAt(l3.href)) === "private" && l3.who.startsWith("Private link.") && (await opens(l3.href, "lostpriv")) === true, "after a reload the same: tried again, that link is found, with the key that opens it", [l2, l3]);
  await close(P);

  // ---- a public one's answer lost, and this browser's record of it too: private asked for now. It is called what it is
  await show(P, "LostPub.ipynb");
  await share(P);
  await pick(P, "public");
  await lose(P);
  await press(P);
  await close(P);
  await clear(P, "sagebrush-share-sent", "records");
  await share(P);
  const m1 = await look(P);
  await pick(P, "private");
  const n3 = (await all()).length, m2 = await press(P);
  ok("SK-made-public", m1.kinds?.[0].on && (await all()).length === n3 && (await kindAt(m2.href)) === "public" && !m2.href.includes("#") && m2.who.startsWith(`Public link. ${PUBLIC}`) && /was published as a public link/.test(m2.result) && /No private link was made/.test(m2.result) && !("share_kind" in (await stored(P, "/LostPub.ipynb"))), "the site has it as a public link: said, and never called private", [m1, m2]);
  await close(P);

  // ---- in place of one it has, and that answer lost
  await show(P, "Swap.ipynb");
  await share(P);
  await pick(P, "public");
  const s1 = await press(P);
  await instead(P);
  await lose(P);
  const s2 = await press(P);
  await close(P);
  await load(P);
  await show(P, "Swap.ipynb");
  await share(P);
  const s3 = await look(P), n4 = (await all()).length, s4 = await press(P);
  ok("SK-swap-lost", /^A new private link may have been made/.test(s2.state) && s2.href === s1.href && /^A new private link may have been made/.test(s3.state) && s3.button === "Try again" && s3.who.startsWith("Public link.") && (await all()).length === n4 && (await kindAt(s4.href)) === "private" && s4.href !== s1.href && /^The public link you had/.test(s4.before ?? ""), "the link it has goes on, and is called what it is; tried again, the new one is found", [s2, s3, s4]);
  await close(P);

  // ---- sealing can't be done, or whether there is a plan can't be asked: nothing goes, nothing public in its place
  await show(P, "Fail.ipynb");
  const n5 = (await all()).length;
  await share(P);
  await answer(P, []);
  await P.ev(`(() => { const e = SubtleCrypto.prototype.encrypt; window.__enc = () => (SubtleCrypto.prototype.encrypt = e); SubtleCrypto.prototype.encrypt = () => Promise.reject(new Error("no")); return true; })()`);
  const f1 = await press(P), sent1 = await back(P);
  await P.ev(`(window.__enc(), true)`);
  ok("SK-no-seal", /^Publishing failed/.test(f1.result) && f1.kinds?.[0].on && !sent1.length && (await all()).length === n5, "it can't be sealed: nothing is sent", [f1, sent1]);
  await close(P);
  await share(P);
  ok("SK-no-seal-after", (await look(P)).state === "Not published yet", "and it says so when opened again", await look(P));
  await close(P);
  await answer(P, [["share/me", 0, { private_link: "unknown" }], ["first-upload", 503, { error: "plan_unknown" }]]);
  await share(P);
  const u1 = await look(P), u2 = await press(P);
  await back(P);
  ok("SK-unknown", u1.kinds?.[0].on && u2.result === "We can't check your plan right now. Please try again." && u2.state === "Not published yet" && u2.kinds?.[0].on && (await all()).length === n5, "the plan can't be asked: said, neither kind is made, and the choice stays", [u1, u2]);
  await close(P);

  // ---- the plan over: private links stay, and get no new version; its key gone: not shown, and a new one can be made
  await planEnds();
  await show(P, "Pub.ipynb");
  await type(P, "\nlater = 3");
  await share(P);
  const e1 = await look(P);
  ok("SK-plan-over", e1.href === b4.href && e1.button === null && (e1.keep ?? "").endsWith(`You can no longer create or update private links. This link opens for others until ${dayOf(now - 1 + 30 * 86400)}. After that only you can open it. A new version needs a plan or a trial.`) && e1.who.startsWith(`Private link. ${PRIVATE}`) && (await kindAt(b4.href)) === "private", "the plan over: the private link stays, till when for others is said, a new version isn't offered, and why", e1);
  await shot(P, "6-until");
  const y1a = await mineRows(P);
  ok("SK-mine-until", rowsOf(y1a, "private").length > 0 && rowsOf(y1a, "private").every((r) => r.when.endsWith(` · Opens for others until ${dayOf(now - 1 + 30 * 86400)}`)) && rowsOf(y1a, "public").length > 0 && rowsOf(y1a, "public").every((r) => !/others|Only you/.test(r.when)), "Your shares: the day on each private link, nothing on a public one", y1a);
  await shot(P, "7-mine-until");
  // ---- …for 30 days and more: only its owner has it, and the window says so; what it was and what changed since still come
  await dev.db.prepare("UPDATE grants SET valid_from = ?1, valid_until = ?2").bind(now - 60 * 86400, now - 31 * 86400).run();
  await closeMine(P);
  await share(P);
  await P.until(`/changed it since version/.test(${text("#sharestate")})`, 15000).catch(() => {});
  const c1 = await look(P);
  ok("SK-closed", c1.href === b4.href && c1.button === null && c1.who.startsWith("Private link. Only you can open this now. Sagebrush's servers can't read it.") && !/Anyone with the link/.test(c1.who) && /You can no longer create or update private links\. With a plan or a site licence it opens for others again\.$/.test(c1.keep ?? ""), "30 days on: nobody is told that others can open it", c1);
  ok("SK-closed-changed", c1.state === e1.state && /^You've changed it since version/.test(c1.state) && c1.title === e1.title && c1.author === e1.author, "…its title and what changed since are read the owner's way", [e1, c1]);
  await shot(P, "8-closed");
  const cw = await instead(P), c2 = await look(P);
  ok("SK-closed-instead", cw && /The private one stays until you end it\./.test(c2.note ?? ""), "public instead: the private one isn't said to work", c2);
  await P.ev(`(${DLG}.querySelector("#sharekindback").click(), true)`);
  const y2a = await mineRows(P);
  ok("SK-mine-closed", rowsOf(y2a, "private").length === rowsOf(y1a, "private").length && rowsOf(y2a, "private").every((r) => r.when.endsWith(" · Only you can open it now")), "Your shares: only you can open it", y2a);
  await shot(P, "9-mine-closed");
  await closeMine(P);
  // ---- …closed, and no day is known: none is named; and where the site can't say whether it opens, nobody is told that it does
  const had0 = (await dev.db.prepare("SELECT id, valid_from, valid_until FROM grants").all()).results;
  await dev.db.prepare("DELETE FROM grants").run();
  await share(P);
  const nd1 = await look(P);
  ok("SK-closed-no-day", nd1.who.startsWith("Private link. Only you can open this now. Sagebrush's servers can't read it.") && /on another device\. With a plan or a site licence it opens for others again\.$/.test(nd1.keep ?? ""), "closed with no day known: said, and no day or ended plan is made up", nd1);
  await close(P);
  await plan();
  await answer(P, [["share/mine", 503, { error: "not now" }]]);
  await share(P);
  const nd2 = await look(P);
  await back(P);
  ok("SK-opens-unknown", nd2.who.startsWith("Private link. Sagebrush's servers can't read it.") && !/Anyone|Only you/.test(nd2.who) && !/still works|You can no longer/.test(nd2.keep ?? ""), "the site can't say whether it opens: neither is said", nd2);
  await close(P);
  await dev.db.prepare("DELETE FROM grants").run();
  for (const g of had0) await dev.db.prepare("INSERT INTO grants (id, account_id, private_links, valid_from, valid_until, source, created_at, created_by) VALUES (?1, ?2, 1, ?3, ?4, 'admin', 1, 'test')").bind(g.id, A, g.valid_from, g.valid_until).run();
  await planEnds();
  await share(P);
  await close(P);
  await show(P, "Fail.ipynb");
  await answer(P, [["share/me", 0, { private_link: "yes" }]]);
  await share(P);
  const e2 = await press(P);
  await back(P);
  ok("SK-plan-just-over", /^Private links come with a plan or a trial\. Nothing was uploaded/.test(e2.result) && (await all()).length === n5, "over as it's made: said, and nothing public in its place", e2);
  await close(P);
  await dev.db.prepare("DELETE FROM grants").run();
  await clear(P, "sagebrush-link-keys", "links");
  await show(P, "Pub.ipynb");
  await share(P);
  const k0 = await look(P), y3a = await mineRows(P), y3 = await P.ev(`document.querySelector("#sbminedlg").innerText`);
  ok("SK-keyless-closed", /key isn't in this browser/.test(k0.keep ?? "") && !/still works/i.test(k0.keep) && !/Anyone with the link/.test(k0.who) && rowsOf(y3a, "private").length > 0 && /key isn't in this browser/.test(y3) && !/still works/i.test(y3), "closed, no day known and no key here: neither window says that it works", [k0, y3]);
  await closeMine(P);
  await plan();
  await share(P);
  const k1 = await look(P);
  ok("SK-keyless", k1.href === null && /key isn't in this browser/.test(k1.keep ?? "") && k1.kinds?.[0].on && k1.button === "Make private link", "its key isn't here: no link without it is shown, and a new one can be made", k1);
  await shot(P, "4-keyless");
  const k2 = await press(P);
  ok("SK-keyless-new", (await kindAt(k2.href)) === "private" && k2.href.split("#")[0] !== b4.href.split("#")[0] && (await kindAt(b4.href)) === "private" && /^The private link you had, .* still works/.test(k2.before ?? ""), "a new one, and the old one asked about", k2);
  await close(P);
  // ---- private links taken down, with a plan: no place says that one opens (the window; the link before; one that couldn't be ended; Your shares)
  await dev.db.prepare("UPDATE collections SET taken_at = 1 WHERE kind = 'private'").run();
  await share(P);
  const tk = await look(P);
  ok("SK-taken", tk.href === k2.href && tk.who.startsWith("Private link. Sagebrush's servers can't read it.") && !/Anyone|Only you/.test(tk.who) && !/still works|others/.test(tk.keep ?? ""), "taken down: the window doesn't say who can open it", tk);
  ok("SK-taken-before", /^The private link you had, \S+, is still there\. End it\?/.test(tk.before ?? ""), "…nor that the one before still works", tk);
  await answer(P, [["share/collections/", 500, { error: "x" }]]);
  await P.ev(`([...${DLG}.querySelectorAll("#sharebefore button")].find((b) => b.textContent === "End it").click(), true)`);
  await P.until(`/couldn't be ended/.test(${text("#sharebefore")})`, 8000).catch(() => {});
  const tk2 = await look(P);
  await back(P);
  ok("SK-taken-not-ended", /^It couldn't be ended\. Try again in a moment\./.test(tk2.before ?? "") && (await kindAt(b4.href)) === "private", "…nor when it can't be ended", tk2);
  const tk3 = await mineRows(P), tk4 = await P.ev(`document.querySelector("#sbminedlg").innerText`);
  ok("SK-taken-mine", rowsOf(tk3, "private").length > 1 && rowsOf(tk3, "private").every((r) => !/others|Only you/.test(r.when)) && /key isn't in this browser/.test(tk4) && !/still works/i.test(tk4), "…nor does Your shares, of one whose key isn't here either", tk4);
  await closeMine(P);
  await dev.db.prepare("UPDATE collections SET taken_at = NULL WHERE kind = 'private'").run();
  // ---- the site calls a private link public: it stays private here, and nothing goes to it
  const blobs = (sent) => sent.filter((u) => /share\/(blob|check|first-upload)|\/versions/.test(u)).length, pubId = /\/s\/([a-z2-7]{12})/.exec(k2.href)[1];
  await answer(P, [["share/c/" + pubId, 0, { kind: "public" }]]);
  await share(P);
  const d1 = await look(P), ds = await stored(P, "/Pub.ipynb");
  ok("SK-site-says-public", /^Made as a private link\./.test(d1.who) && /server says that this link is public, though it was made as a private one here/.test(d1.keep ?? "") && d1.button === "Make private link" && d1.kinds?.[0].on && ds.share_kind === "private" && !blobs(await P.ev("__sent")), "the site calls it public: it stays private here, nothing goes to it, a new link is offered", [d1, ds]);
  await close(P);
  await back(P);
  // (it says so only as the new version is made: what went was sealed, and the notebook's record stays)
  await type(P, "\nagain = 4");
  await share(P);
  const d2 = await look(P);
  await answer(P, [["/versions", 409, { error: "other_kind", kind: "public" }]]);
  await P.ev(`(() => { const f = window.fetch; window.__bodies = []; window.fetch = async (u, i) => { if (/share\\/blob/.test(String(u))) __bodies.push(new TextDecoder("latin1").decode(await new Response(i.body).arrayBuffer())); return f(u, i); }; return true; })()`);
  const d3 = await press(P), went = await P.ev("window.__bodies");
  await back(P);
  ok("SK-site-says-public-late", d2.button === "Publish version 2" && /though it was made as a private one here\. Nothing was published/.test(d3.result) && (await stored(P, "/Pub.ipynb")).share_kind === "private" && went.length >= 2 && !went.some((b) => /again = 4|nbformat/.test(b)), "said only as a version is made: what went was sealed, and it isn't taken for a public one", [d2, d3, went.length]);
  await close(P);

  // ---- a site that leaves out whether there are private links
  await P.ev(`(() => { const f = window.fetch; window.__me = () => (window.fetch = f); window.fetch = async (u, i) => { const r = await f(u, i); if (!/share\\/me$/.test(String(u))) return r; const { private_link, ...m } = await r.json(); return Response.json(m); }; return true; })()`);
  await share(P);
  const d4 = await look(P);
  await P.ev(`(window.__me(), true)`);
  ok("SK-site-says-nothing", d4.who.startsWith(`Private link. ${PRIVATE}`) && d4.href === k2.href, "the site says nothing of private links: this one is still called private", d4);
  await close(P);

  // ---- the notebook has lost its link's kind (a merge, an older page): its key here says it; with neither, the site is asked first
  const lost = (path) => P.ev(`(async () => { const e = await window.__pageFiles.w.stat(${J(path)}); return new Promise((ok, no) => { const o = indexedDB.open("sagebrush"); o.onerror = () => no(o.error); o.onsuccess = () => { const t = o.result.transaction("notebooks", "readwrite"), s = t.objectStore("notebooks"), r = s.get(e.ref); r.onsuccess = () => { const { share_kind, ...rest } = r.result; s.put(rest); }; t.oncomplete = () => { o.result.close(); ok(true); }; }; }); })()`);
  const without = async (name) => { await P.send("Page.navigate", { url: dev.site + "/s/" }); await sleep(500); await load(P); await lost("/" + name); await load(P); await show(P, name); };
  await without("Pub.ipynb");
  const kindGone = !(await stored(P, "/Pub.ipynb")).share_kind;
  await answer(P, [["share/c/", 500, {}]]);
  await share(P);
  const h1 = await look(P);
  await close(P);
  await back(P);
  ok("SK-kind-by-key", kindGone && h1.who.startsWith("Private link.") && h1.href === k2.href, "its kind lost here: its key says that it's private, without the site", [kindGone, h1]);
  await clear(P, "sagebrush-link-keys", "links");
  await answer(P, [["share/c/", 500, {}]]);
  await share(P);
  await P.ev(`(() => { const t = ${DLG}.querySelector("#sharetitlein"); t.value = "Other title"; t.dispatchEvent(new Event("input")); return true; })()`);
  const h2 = await press(P), hs = await P.ev("window.__sent");
  await back(P);
  ok("SK-kind-unasked", /didn't say what kind of link this is, so nothing was sent/.test(h2.result) && !blobs(hs), "its key gone too, and the site doesn't answer: not a file goes", [h2, hs]);
  await answer(P, []);
  const h3 = await press(P), hs3 = await back(P);
  ok("SK-kind-asked", /^This link is a private one, and stays that\. Nothing was sent/.test(h3.result) && !blobs(hs3) && (await stored(P, "/Pub.ipynb")).share_kind === "private" && h3.who.startsWith("Private link."), "the site answers: it's private; not a file goes, and it's kept", [h3, hs3]);
  await close(P);

  // ---- a private one's answer lost, then its key too (a sign-out between): found, and shown as one whose key isn't here
  await show(P, "NoKey.ipynb");
  await share(P);
  await lose(P);
  await press(P);
  await close(P);
  await clear(P, "sagebrush-link-keys", "links");
  await share(P);
  const y1 = await press(P);
  ok("SK-found-keyless", /as a private link, with what it had then, but its key isn't in this browser/.test(y1.result) && y1.href === null && /key isn't in this browser/.test(y1.keep ?? "") && y1.kinds?.[0].on && y1.button === "Make private link" && (await stored(P, "/NoKey.ipynb")).share_kind === "private", "found without its key: no address to copy is shown, and it says why", y1);
  await close(P);

  // ---- a private one's answer lost, and the site then calls it public
  await show(P, "Doubt.ipynb");
  await share(P);
  await lose(P);
  await press(P);
  const yid = (await all()).at(-1).id;
  await answer(P, [["first-upload", 409, { error: "attempt_used", collection: yid, version: "0".repeat(64), url: "/s/" + yid, kind: "public" }]]);
  const y2 = await press(P);
  await back(P);
  ok("SK-found-doubt", /though it was made as a private one here\. Nothing was published/.test(y2.result) && y2.who && !y2.who.startsWith("Public") && (await stored(P, "/Doubt.ipynb")).share_kind === "private", "sent as a private one, found as public by the site's word: it stays private here", [y2, await stored(P, "/Doubt.ipynb")]);
  await close(P);

  // ---- copies: none of the links, nor what was asked about them
  const cp = await P.ev(`(async () => { const w = window.__pageFiles.w; return [(await w.duplicate("/Pub.ipynb", "/Copy1.ipynb")).path, (await w.createCopyOf(await w.stat("/Pub.ipynb"), "/Copy2.ipynb", { content: await w.contents(await w.stat("/Pub.ipynb")) })).path]; })()`);
  const from = await stored(P, "/Pub.ipynb"), copies = [];
  for (const p of cp) copies.push(await stored(P, p));
  ok("SK-copies", !!from.share_id && !!from.share_before?.length && copies.length === 2 && copies.every((c) => !Object.keys(c).length), "Duplicate, and Save as a copy: neither the link nor the ones before it", [from, copies]);

  // ---- another account in this browser: it can't end the first one's link, and isn't told that it did
  const B = "b0b00000-0000-4000-8000-00000000000b";
  await P.ev(`fetch("/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: ${J(J({ token: "dev-token", account_id: B }))} }).then((r) => r.status)`);
  const theirs = await P.ev(`import("/sagebrush-share-private-publish.js").then((m) => m.endLink(${J(from.share_before[0].id)}))`);
  ok("SK-another", theirs === "another" && (await all()).some((c) => c.id === from.share_before[0].id), "another account's link: it isn't ended, and that's what is said", theirs);
  // (B's own plan ended long ago, and A's goes on: B is told nothing of a plan, nor who can open A's links)
  await dev.db.prepare("INSERT INTO grants (id, account_id, private_links, valid_from, valid_until, source, created_at, created_by) VALUES (?1, ?2, 1, ?3, ?4, 'admin', 1, 'test')").bind("b".repeat(26), B, now - 60 * 86400, now - 31 * 86400).run();
  await load(P);
  await show(P, "Pub.ipynb");
  await share(P);
  const z0 = await look(P);
  ok("SK-another-plan", z0.who.startsWith("Private link. Sagebrush's servers can't read it.") && !/Only you|Anyone/.test(z0.who) && !!z0.keep && !/plan|still works|others/i.test(z0.keep) && /^The private link you had, \S+, is still there\. End it\?/.test(z0.before ?? ""), "another account's links, the one it has and the one before: nothing of this account's plan is said of them", z0);
  await P.ev(`([...${DLG}.querySelectorAll("#sharebefore button")].find((b) => b.textContent === "End it").click(), true)`);
  await P.until(`/another account|couldn't be ended|has ended/.test(${text("#sharebefore")})`, 8000).catch(() => {});
  const z1 = await look(P);
  ok("SK-another-said", /^This link belongs to another account, so it wasn't ended\. Sign in to that account/.test(z1.before ?? "") && (await stored(P, "/Pub.ipynb")).share_before?.length === from.share_before.length, "…said so in the window, and still asked about", z1);
  await close(P);
  await P.ev(`fetch("/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: ${J(J({ token: "dev-token", account_id: A }))} }).then((r) => r.status)`);

  // ---- a private one tried on another device, of which this browser has no record; the site calls it public
  await make("/Elsewhere.ipynb", doc((CODE.Elsewhere = "6 * 7")));
  await P.ev(`(async () => { const w = window.__pageFiles.w, g = await w.read("/Elsewhere.ipynb"); await w.write("/Elsewhere.ipynb", { ...g.content, share_attempt: "e".repeat(32), share_attempt_kind: "private" }, { base: g.rev }); return true; })()`);
  await load(P);
  await show(P, "Elsewhere.ipynb");
  await share(P);
  const v0 = await stored(P, "/Elsewhere.ipynb");
  await answer(P, [["first-upload", 409, { error: "attempt_used", collection: yid, version: "0".repeat(64), url: "/s/" + yid, kind: "public" }]]);
  const v1 = await press(P);
  await back(P);
  const v2 = await stored(P, "/Elsewhere.ipynb");
  ok("SK-found-elsewhere", v0.share_attempt_kind === "private" && /though it was made as a private one here\. Nothing was published/.test(v1.result) && v1.who && !v1.who.startsWith("Public") && v2.share_id === yid && v2.share_kind === "private", "tried as a private one on another device, public by the site's word: it stays private here too", [v0, v1, v2]);
  await close(P);

  // ---- the old notebook page: it can't share this one, and sends nothing of it
  await P.send("Page.navigate", { url: dev.site + "/" });
  await P.until(`document.querySelector("#status")?.textContent.startsWith("ready") && !!window.sagebrush?.notebook`, 60000);
  const oldId = (v) => P.ev(`(window.sagebrush.notebook.setMeta(${J(v)}), true)`), oldPress = async () => { await answer(P, []); await P.ev(`(document.querySelector("#sharemenu").click(), true)`); await sleep(1500); const v = await P.ev(`({ status: document.querySelector("#status").textContent, open: document.querySelector("#sharedlg").open })`); return { ...v, sent: await back(P) }; };
  await oldId({ share_id: pubId, share_kind: "private" });
  const o1 = await oldPress();
  await oldId({ share_id: null, share_kind: null, share_attempt: "c".repeat(32), share_attempt_kind: "private" });
  const o2 = await oldPress();
  ok("SK-old-page", [o1, o2].every((o) => !o.open && /share it on the Agents page/.test(o.status) && !blobs(o.sent)), "the old page: a private link, and a try of one, are the Agents page's; nothing is sent", [o1, o2]);
  // (its kind lost on the way there: the site is asked before a file goes)
  await oldId({ share_id: pubId, share_kind: null, share_attempt: null, share_attempt_kind: null });
  await answer(P, []);
  await P.ev(`(document.querySelector("#sharemenu").click(), true)`);
  await P.until(`document.querySelector("#sharedlg").open && document.querySelector("#shareupload").offsetParent && !document.querySelector("#shareupload").disabled`, 20000);
  await sleep(800);
  await P.ev(`(document.querySelector("#sharetitlein").value = "Mine", document.querySelector("#sharetitlein").dispatchEvent(new Event("input")), document.querySelector("#shareupload").click(), true)`);
  await P.until(`!!document.querySelector("#shareresult").textContent && document.querySelector("#shareupload").getAttribute("aria-busy") === "false"`, 20000).catch(() => {});
  const o3 = await P.ev(`document.querySelector("#shareresult").textContent`), o3s = await back(P);
  ok("SK-old-page-asked", /^This is a private link, and stays that\. Nothing was sent/.test(o3) && !blobs(o3s), "…its kind lost: the site is asked, and not a file goes", [o3, o3s]);
  // (a file with its history, saved from there)
  await oldId({ share_id: pubId, share_kind: "private", share_attempt: "c".repeat(32), share_before: [{ id: pubId, kind: "public" }] });
  const o6 = await P.ev(`(async () => { const b = await new Response(new Blob([await window.sagebrush.bundle()]).stream().pipeThrough(new DecompressionStream("gzip"))).json(); return { cells: b.notebook.cells.length, keys: Object.keys(b.notebook).filter((k) => k.startsWith("share_")) }; })()`);
  ok("SK-old-page-file", o6.cells > 0 && !o6.keys.length, "…nor does its file with the history name any of its links", o6);
  // (a copy made there)
  await oldId({ share_id: pubId, share_kind: "private", share_before: [{ id: pubId, kind: "public" }] });
  await sleep(800);
  await P.ev(`(window.prompt = () => "Copy of it", window.confirm = () => true, document.querySelector("#filemenu [data-f=duplicate]").click(), true)`);
  await P.until(`window.sagebrush.notebook.snapshot().name === "Copy of it" || /Copy of it/.test(document.title + document.querySelector("#docname, #title, [id*=name]")?.value)`, 15000).catch(() => {});
  await sleep(1000);
  const o4 = await P.ev(`(() => { const d = window.sagebrush.notebook.snapshot(); return { name: d.name, keys: Object.entries(d).filter(([k, v]) => k.startsWith("share_") && v != null).map(([k]) => k) }; })()`);
  ok("SK-old-page-copy", !o4.keys.length && (await P.ev(`document.title`)).includes("Copy of it"), "…and Save a copy there: none of the links", [o4, await P.ev("document.title")]);
  // (…and what the page keeps by itself as a copy, when the notebook changed elsewhere: as it's made, and written again)
  await P.ev(`(async () => {
    const nb = window.sagebrush.notebook, keep = nb.onDetachedConflict(null), key = {}; nb.onDetachedConflict(keep);
    const doc = { ...nb.snapshot(), name: "Kept", share_id: ${J(pubId)}, share_kind: "private", share_attempt: "c".repeat(32), share_attempt_kind: "private", share_before: [{ id: ${J(pubId)}, kind: "public" }] };
    await keep(doc, null, key); await keep(doc, null, key); return true;
  })()`);
  await load(P);
  const o5 = await stored(P, "/Kept (your changes, made while it changed elsewhere).ipynb");
  ok("SK-old-page-kept", !!o5 && !Object.keys(o5).some((k) => k.startsWith("share_") && o5[k] != null), "…nor has a copy that page keeps by itself", o5);
  ok("SK-errors", !P.errors?.length, "no error in the page", P.errors);
} catch (e) {
  ok("SK-run", false, "the run threw: " + String(e?.stack ?? e).slice(0, 700));
} finally { await D.close(); await dev.close(); }
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
