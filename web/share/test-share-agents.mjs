// ci: web-sync.2 order=63 chrome
// Share… of a notebook beside a chat on the Agents page (web/share-client/notebook-pane.ts, notebook-share.ts,
// publish.ts, sent.ts), in headless Chromium against the share API in Miniflare (serve-dev.mjs):
//   - signed out: it says so, and signing in comes back to the page;
//   - published: a link anybody opens, with the files its code reads and no others; its earlier versions only when asked;
//   - published again after a change: a new version at the same link;
//   - a try again after an answer that was lost, the page loaded anew in between, finds the share that was made, and makes no
//     second one, also with hardly any storage left; what the site says for certain replaces "may have been published";
//     not a byte goes when it can't be recorded here first;
//   - a link that was deleted is let go, said, and the next is a new one;
//   - one way to share, a published link: no tabs.
// (The dialog's file list: test-share-dialog.mjs.)
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && node web/share/test-share-agents.mjs
import { startDev } from "./serve-dev.mjs";
import { device } from "../workspace/cloud-devices.mjs";

const A = "a1a1a1a1-0011-4a1a-8a1a-a1a1a1a1a111", J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dev = await startDev({ sitePort: 0, filesPort: 0, limits: { [A]: { tier: "dev", storage_bytes: 1e8, max_file_bytes: 1e7, private_links: false } } });
let failures = 0, count = 0, made = 0;
const before = new Set(); // (the shares made before the one looked for)
const ok = (id, c, msg, detail) => { count++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + J(detail).slice(0, 900) : ""}`); if (!c) failures++; };
const D = await device();
const PANE = `document.querySelector("#artifacts .pane-host:not([hidden])")`, CELLS = `${PANE}.querySelector(".file-body > .nb-artifact .nb-root")`, DLG = `document.querySelector("#sharedlg[open]")`;
const REG = `globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")`;
const text = (sel) => `(${DLG}?.querySelector(${J(sel)})?.textContent ?? "")`;
const doc = (code) => J({ cells: [{ cell_type: "code", id: "c1", metadata: {}, execution_count: null, outputs: [], source: [code] }, { cell_type: "markdown", id: "m1", metadata: {}, source: ["# Títle"] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 });
const load = async (P) => {
  await P.send("Page.navigate", { url: dev.site + "/agents/?ui=next&chat&speed=20&setup=0" });
  await P.until(`document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block") && !!${REG}`, 40000);
};
const show = async (P, name) => {
  const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === ${J(name)})`;
  await P.until(`!!${row}`, 15000);
  await P.ev(`(${row}.click(), true)`);
  await P.until(`!!${CELLS}?.querySelector(".cell textarea") && ${PANE}.querySelector(".hnb-saved")?.textContent === "Saved"`, 20000);
  await sleep(600); // (the page gives the message box its focus back once the notebook is drawn)
};
const share = async (P) => {
  await P.ev(`([...document.querySelectorAll('[data-f="share"]')].at(-1).click(), true)`);
  await P.until(`${text("#sharechecking")} && ${DLG}.querySelector("#sharechecking").dataset.state === "done"`, 20000);
};
const publish = async (P) => {
  await P.until(`${DLG}.querySelector("#shareupload").offsetParent !== null && !${DLG}.querySelector("#shareupload").disabled`, 15000);
  await P.ev(`(${DLG}.querySelector("#shareupload").click(), true)`);
  await P.until(`/^Published version \\d/.test(${text("#sharestate")}) && ${text("#shareresult")} || /failed|deleted|No answer|earlier try/.test(${text("#shareresult")})`, 30000).catch(async (e) => {
    // (seen a few times in CI, never when repeated: what the dialog, its requests and its locks were waiting at)
    const at = await P.ev(`navigator.locks.query().then((q) => ({ dialog: ${DLG}?.innerText, button: ${DLG}?.querySelector("#shareupload")?.disabled, saved: ${PANE}?.querySelector(".hnb-saved")?.textContent, held: q.held.map((x) => x.name), waiting: q.pending.map((x) => x.name), at: Math.round(performance.now()), answered: performance.getEntriesByType("resource").filter((r) => /\\/api\\//.test(r.name)).slice(-10).map((r) => [new URL(r.name).pathname, Math.round(r.startTime), Math.round(r.duration)]) }))`).catch((x) => String(x));
    console.log("SA-run stood at:", J(at), J(P.errors ?? []));
    throw e;
  });
  return P.ev(`({ state: ${text("#sharestate")}, result: ${text("#shareresult")}, button: ${text("#shareupload")}, url: ${DLG}.querySelector("#sharecardlink").getAttribute("href") })`);
};
const close = async (P) => { await P.ev(`(${DLG}.querySelector('[aria-label="Close"]').click(), true)`); await P.until(`!document.querySelector("#sharedlg")`, 5000); };
const manifest = async (url) => (await (await fetch(`${dev.site}/api/share/c/${/\/s\/([a-z2-7]{12})/.exec(url)[1]}`)).json()).manifest;
const stored = (P, path) => P.ev(`(async () => { const e = await window.__pageFiles.w.stat(${J(path)}); return new Promise((ok, no) => { const o = indexedDB.open("sagebrush"); o.onerror = () => no(o.error); o.onsuccess = () => { const r = o.result.transaction("notebooks").objectStore("notebooks").get(e.ref); r.onsuccess = () => { o.result.close(); ok({ ref: e.ref, share_id: r.result?.share_id ?? null, share_attempt: r.result?.share_attempt ?? null }); }; }; }); })()`);
const records = (P, put = []) => P.ev(`new Promise((ok, no) => { const o = indexedDB.open("sagebrush-share-sent"); o.onerror = () => no(o.error); o.onsuccess = () => { const db = o.result, t = db.transaction("records", "readwrite"), s = t.objectStore("records"); for (const r of ${J(put)}) s.put(r); const all = s.getAll(); t.oncomplete = () => { db.close(); ok(all.result); }; }; })`);
const type = async (P, t) => { await P.ev(`(() => { const t = ${CELLS}.querySelector(".cell textarea"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`); await P.send("Input.insertText", { text: t }); await sleep(700); await P.until(`${PANE}.querySelector(".hnb-saved")?.textContent === "Saved"`, 10000); };
const collections = async () => (await dev.db.prepare("SELECT id FROM collections").all()).results.length;

try {
  const P = await D.tab();
  await load(P);
  const make = (path, t) => P.ev(`${REG}.createByPerson(${J(path)}, new TextEncoder().encode(${J(t)})).then(() => true)`);
  await make("/data.csv", "a,b\n1,2\n");
  await make("/private.txt", "not to be shared\n");
  await make("/First.ipynb", doc(`print(open("data.csv").read())`));
  await make("/Second.ipynb", doc("x = 1"));
  await show(P, "First.ipynb");
  const head = await P.ev(`(() => { const h = document.querySelector("#artifacts .pane-host:not([hidden])"), b = [...h.querySelectorAll(".place-head button")].filter((x) => x.offsetWidth).map((x) => x.textContent); return { b, copy: !!document.querySelector('[data-f="copyaddr"]') }; })()`);
  await P.ev(`(document.querySelector("#artifacts .pane-host:not([hidden]) .place-share")?.click(), true)`);
  await P.until(`${text("#sharechecking")} && ${DLG}.querySelector("#sharechecking").dataset.state === "done"`, 20000).catch(() => {});
  ok("SA-head", head.b.includes("Share") && !head.b.includes("Copy address") && head.copy && (await P.ev(`!!${DLG}?.open`)), "Share is in the notebook's head and opens the window; Copy address is in its File menu", head);
  ok("SA-says", /Sharing publishes a copy, with a link anyone can open\. The notebook itself stays here\./.test(await P.ev(`${DLG}.innerText`)), "signed out, the window says what sharing does", await P.ev(`${DLG}.innerText`));
  await close(P);
  await share(P);
  ok("SA-signed-out", /Sign in to publish/.test(await P.ev(text("#sharechecking"))) && (await P.ev(`decodeURIComponent(${DLG}.querySelector("#signin").getAttribute("href"))`)).startsWith("/auth/login?return=/agents/") && (await P.ev(`${DLG}.querySelector("#shareform").hidden`)), "signed out: it says to sign in, which comes back here", await P.ev(`${DLG}.innerText`));

  ok("SA-one-way", await P.ev(`!${DLG}.querySelector('[role="tab"], [role="tabpanel"], #sharelink') && !/quick link/i.test(${DLG}.textContent)`), "one way to share, a published link: no tabs", await P.ev(`${DLG}.innerText`));
  await close(P);

  // ---- published
  await P.ev(`fetch("/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: ${J(J({ token: "dev-token", account_id: A }))} }).then((r) => r.status)`);
  await load(P);
  await show(P, "First.ipynb");
  await P.ev(`(window.__early = null, new MutationObserver((_, o) => { const f = document.querySelector("#sharedlg[open] #shareform"); if (f && !f.hidden) { o.disconnect(); window.__early = document.querySelector("#shareupload").disabled; } }).observe(document.documentElement, { subtree: true, attributes: true, childList: true }), true)`);
  await share(P);
  await P.until(`${text("#sharestate")} !== "Checking…"`, 15000).catch(() => {});
  ok("SA-not-yet", (await P.ev("window.__early")) === true && await P.until(`!${DLG}.querySelector("#shareupload").disabled`, 15000).then(() => true, () => false), "Publish link can't be pressed before the files are listed, when a press would do nothing, and can after", await P.ev("window.__early"));
  ok("SA-unpublished", (await P.ev(text("#sharestate"))) === "Not published yet" && (await P.ev(`${DLG}.querySelector("#sharetitlein").value`)) === "First" && (await collections()) === 0, "signed in: not published, and nothing sent by opening it", await P.ev(`${DLG}.innerText`));
  await P.until(`/its code wasn't analyzed/.test(${DLG}.innerText)`, 15000).catch(() => {});
  const seenShut = await P.ev(`${DLG}.innerText`), seenOpen = await P.ev(`(${DLG}.querySelector("#shareopts").open = true, ${DLG}.querySelector("#shareaddfiles").click(), ${DLG}.innerText)`);
  ok("SA-not-run", [seenShut, seenOpen].every((t) => /its code wasn't analyzed/.test(t)), "never run since it was opened: it says its files weren't looked for", await P.ev(`${DLG}.innerText`));
  await close(P);
  await P.ev(`(${CELLS}.querySelector(".cell .runb").click(), true)`);
  await P.until(`/a,b\\s+1,2|FileNotFoundError/.test(${CELLS}.querySelector(".cell").innerText)`, 40000).catch(async () => ok("SA-ran", false, "its cell runs", await P.ev(`${PANE}.innerText`)));
  await P.until(`${PANE}.querySelector(".hnb-saved")?.textContent === "Saved"`, 10000);
  await share(P);
  await P.until(`/and 1 more file/.test(${text("#sharefilesum")})`, 15000).catch(() => {});
  await P.until(`/^Checked 1 file/.test(${text("#sharestatus")})`, 15000).catch(() => {});
  const quiet = await P.ev(`${DLG}.innerText`), told = await P.ev(`(${DLG}.querySelector("#shareopts").open = true, ${DLG}.innerText)`);
  ok("SA-ran-says", !/Checked 1 file/.test(quiet) && /Checked 1 file this notebook uses/.test(told), "looked through: which files it uses is said with Options, not before", [quiet, told]);
  // (opened again at once, its files listed late: what was chosen the time before isn't chosen)
  const again = await P.ev(`(async () => {
    const w = window.__pageFiles.w, list = w.list, d = ${DLG}, seen = () => ({ off: d.querySelector("#shareupload").disabled, files: d.querySelector("#sharefilesum").textContent, count: d.querySelector("#sharecount").textContent });
    let go; const held = new Promise((ok) => (go = ok));
    w.list = async function (...a) { await held; return list.apply(this, a); };
    const before = seen();
    d.querySelector('[aria-label="Close"]').click();
    [...document.querySelectorAll('[data-f="share"]')].at(-1).click();
    await new Promise((ok) => setTimeout(ok, 1500));
    const early = { open: d.open, same: d === ${DLG}, ...seen() };
    delete w.list; if (w.list !== list) w.list = list;
    go();
    return { before, early };
  })()`);
  await P.until(`!${DLG}.querySelector("#shareupload").disabled && /and 1 more file/.test(${text("#sharefilesum")})`, 15000).catch(() => {});
  ok("SA-again-at-once", again.before.off === false && again.early.off === true && again.early.files === "This notebook" && again.early.count === "" && !(await P.ev(`${DLG}.querySelector("#shareupload").disabled`)), "closed and opened again at once, its files listed late: nothing to press, and no files said, till they are", again);
  const one = await publish(P), m1 = await manifest(one.url);
  ok("SA-published", /^Published version 1/.test(one.state) && J(m1.files.map((f) => f.path).sort()) === J(["First.ipynb", "data.csv"]) && m1.title === "First", "published with the file its code reads, and no other", [one, m1]);
  const s1 = await stored(P, "/First.ipynb");
  ok("SA-kept", one.url.endsWith("/s/" + s1.share_id) && s1.share_attempt === null, "its link is kept with the notebook", s1);
  await close(P);
  for (let i = 0; i < 40 && (await records(P)).length; i++) await sleep(100);
  ok("SA-settled", (await records(P)).length === 0, "nothing is waited for any more", await records(P));

  // ---- again, with its earlier versions
  await type(P, "\ny = 2");
  await share(P);
  await P.until(`/changed it since version 1/.test(${text("#sharestate")})`, 15000).catch(() => {});
  ok("SA-changed", /changed it since version 1/.test(await P.ev(text("#sharestate"))), "changed since: it says so", await P.ev(text("#sharestate")));
  await P.ev(`(${DLG}.querySelector("#shareopts").open = true, ${DLG}.querySelector("#sharehist").click(), true)`);
  await P.until(`/included \\(\\d+ versions\\)/.test(${text("#sharehistnote")})`, 15000).catch(() => {});
  const two = await publish(P), m2 = await manifest(two.url);
  ok("SA-again", two.url === one.url && /^Published version 2/.test(two.state) && (await collections()) === 1, "a new version at the same link", two);
  ok("SA-history", m2.files.some((f) => f.path === "First.sbreplay") && !m1.files.some((f) => /sbreplay/.test(f.path)), "its earlier versions are in it only when asked for", [await P.ev(text("#sharehistnote")), m2.files.map((f) => f.path)]);
  await close(P);

  // ---- left while its files were on their way: it was never asked for, so it isn't "may have been published"
  await make("/Left.ipynb", doc("l = 1"));
  await show(P, "Left.ipynb");
  await share(P);
  // (off until its files are listed: a press before that does nothing)
  await P.until(`!${DLG}.querySelector("#shareupload").disabled`, 15000);
  await P.ev(`(() => { const f = window.fetch; window.fetch = (u, i) => (/share\\/(check|blob)/.test(String(u)) ? new Promise(() => {}) : f(u, i)); ${DLG}.querySelector("#shareupload").click(); return true; })()`);
  for (let i = 0; i < 50 && !(await records(P)).length; i++) await sleep(100);
  const going = await records(P);
  await load(P);
  await show(P, "Left.ipynb");
  await share(P);
  await P.until(`${text("#sharestate")} !== "Checking…"`, 5000).catch(() => {});
  ok("SA-left", going.length === 1 && (await P.ev(text("#sharestate"))) === "Not published yet" && (await P.ev(text("#shareupload"))) === "Publish link" && (await collections()) === 1, "left while its files were on their way: recorded, and not published", [going, await P.ev(text("#sharestate"))]);
  await close(P);
  await records(P);
  await P.ev(`new Promise((ok) => { const o = indexedDB.open("sagebrush-share-sent"); o.onsuccess = () => { const t = o.result.transaction("records", "readwrite"); t.objectStore("records").clear(); t.oncomplete = () => { o.result.close(); ok(true); }; }; })`);

  // ---- the answer lost
  await show(P, "Second.ipynb");
  await share(P);
  await P.ev(`(() => { const f = window.fetch; window.fetch = async (u, i) => { const r = await f(u, i); if (/first-upload/.test(String(u))) { window.fetch = f; throw new TypeError("Failed to fetch"); } return r; }; return true; })()`);
  const lost = await publish(P);
  const s2 = await stored(P, "/Second.ipynb"), left = await records(P);
  ok("SA-lost", /^It may have been published/.test(lost.state) && lost.button === "Try again" && /^No answer from the site/.test(lost.result) && !/nothing was published/.test(lost.state) && (await collections()) === 2 && s2.share_id === null && left.length === 1 && left[0].attempt === s2.share_attempt && left[0].notebook === s2.ref, "the answer was lost: it may have been published, it says, and what was asked is kept", [lost, s2, left]);
  await close(P);
  await load(P);
  await show(P, "Second.ipynb");
  // (what it says from its opening on: its record is read slowly here)
  await P.ev(`(() => { const p = IDBTransaction.prototype, d = Object.getOwnPropertyDescriptor(p, "oncomplete"); Object.defineProperty(p, "oncomplete", { ...d, set(f) { d.set.call(this, this.db.name === "sagebrush-share-sent" && f ? function (e) { setTimeout(() => f.call(this, e), 300); } : f); } }); window.__quick = () => Object.defineProperty(p, "oncomplete", d); window.__said = []; const t = setInterval(() => { const s = document.querySelector("#sharestate"); if (s && s.offsetParent && __said.at(-1) !== s.textContent) __said.push(s.textContent); }, 5); setTimeout(() => clearInterval(t), 8000); return true; })()`);
  await share(P);
  await P.until(`/^It may have been published/.test(${text("#sharestate")})`, 5000).catch(() => {});
  await sleep(50);
  const said = await P.ev(`(window.__quick(), window.__said)`);
  ok("SA-checking", said.at(0) === "Checking…" && said.length === 2 && /^It may have been/.test(said[1]), "until its record is read it says Checking…, never that it isn't published", said);
  ok("SA-lost-again", /^It may have been published/.test(await P.ev(text("#sharestate"))) && (await P.ev(text("#shareupload"))) === "Try again", "…and says so when it's opened again, after a reload too", await P.ev(text("#sharestate")));
  const found = await publish(P);
  ok("SA-found", /^Published/.test(found.state) && (await collections()) === 2 && found.url.endsWith("/s/" + (await stored(P, "/Second.ipynb")).share_id), "tried again after a reload: that share is found, no second one made", [found, await collections()]);
  await close(P);

  // ---- the answer lost, then hardly any storage left: the site has its files already, so it's asked
  const lose = `(() => { const f = window.fetch; window.fetch = async (u, i) => { const r = await f(u, i); if (/first-upload/.test(String(u))) { window.fetch = f; throw new TypeError("Failed to fetch"); } return r; }; return true; })()`;
  await make("/Tight.ipynb", doc("t = 1"));
  await show(P, "Tight.ipynb");
  await share(P);
  await P.ev(lose);
  await publish(P);
  await close(P);
  await P.ev(`(() => { const f = window.fetch; window.__full = () => (window.fetch = f); window.fetch = async (u, i) => { const r = await f(u, i); if (!/share\\/me$/.test(String(u))) return r; const m = await r.json(); return Response.json({ ...m, usage: m.limits.storage_bytes - 100 }); }; return true; })()`);
  await share(P);
  await sleep(500);
  const tight = await publish(P).catch(async (e) => ({ state: String(e), said: await P.ev(`${DLG}.innerText`) }));
  ok("SA-tight-found", /^Published/.test(tight.state) && (await collections()) === 3 && tight.url.endsWith("/s/" + (await stored(P, "/Tight.ipynb")).share_id), "its share is found with 100 bytes of storage left", [tight, await collections()]);
  await close(P);
  await make("/Tight2.ipynb", doc("t = 2"));
  await show(P, "Tight2.ipynb");
  await share(P);
  await sleep(500);
  ok("SA-tight-new", (await P.ev(`${DLG}.querySelector("#shareupload").disabled`)) && /more than your storage has left/.test(await P.ev(text("#sharecount"))), "one never sent, too large for what is left: not to be pressed", await P.ev(`${DLG}.innerText`));
  await P.ev(`(window.__full(), true)`);
  await close(P);

  // ---- the answer lost, and that share deleted, or the notebook changed, before the next try: the site knows, so it's said
  for (const r of (await dev.db.prepare("SELECT id FROM collections").all()).results) before.add(r.id);
  for (const [name, what] of [["Retired", "deleted"], ["Used", "changed"]]) {
    await make(`/${name}.ipynb`, doc(`${name.toLowerCase()} = 1`));
    await show(P, `${name}.ipynb`);
    await share(P);
    await P.ev(lose);
    const was = (await collections()), l = await publish(P), id = (await dev.db.prepare("SELECT id FROM collections").all()).results.map((r) => r.id).filter((x) => !(before.has(x)))[0];
    before.add(id);
    if (what === "deleted") await P.ev(`fetch("/api/share/collections/" + ${J(id)}, { method: "DELETE" }).then((r) => r.status)`);
    else { await close(P); await type(P, "\nmore = 2"); await share(P); await sleep(300); }
    const now = await publish(P);
    await P.until(`!/^(Published|Checking…)$/.test(${text("#sharestate")})`, 8000).catch(() => {});
    const all = await P.ev(`${DLG}.innerText`), button = await P.ev(text("#shareupload")), url = await P.ev(`(() => { const a = ${DLG}.querySelector("#sharecardlink"); return a.offsetParent ? a.href : ""; })()`);
    ok(`SA-settled-${what}`, /^It may have been published/.test(l.state) && !/may have been published|Try again/.test(all) && (what === "deleted" ? /link was deleted/.test(all) && button === "Publish link" && !url : /An earlier try of this notebook was published/.test(all) && button === "Publish version 2" && url.endsWith("/s/" + id)) && (await collections()) >= was, `its share was ${what === "deleted" ? "deleted" : "made with what it had before"}: said, and no longer "may have been"`, [l, all, button, url]);
    const next = await publish(P);
    ok(`SA-next-${what}`, /^Published/.test(next.state) && (what === "deleted") === !next.url.endsWith("/s/" + id), "and the next is what it said it would be", next);
    before.add(next.url.match(/\/s\/([a-z2-7]{12})/)[1]);
    await close(P);
  }
  for (let i = 0; i < 40 && (await records(P)).length; i++) await sleep(100);
  made = await collections();

  // ---- the answer broke off after its status: the same
  await make("/Cut.ipynb", doc("c = 6"));
  await show(P, "Cut.ipynb");
  await share(P);
  await P.ev(`(() => { const f = window.fetch; window.fetch = async (u, i) => { const r = await f(u, i); if (/first-upload/.test(String(u))) { window.fetch = f; return new Response((await r.text()).slice(0, 12), { status: r.status }); } return r; }; return true; })()`);
  const cut = await publish(P), s6 = await stored(P, "/Cut.ipynb"), kept6 = await records(P);
  ok("SA-cut", /^It may have been published/.test(cut.state) && cut.button === "Try again" && s6.share_id === null && !!s6.share_attempt && kept6.length === 1 && (await collections()) === made + 1, "a 200 whose text is cut is no answer: it may have been published, and what was asked is kept", [cut, s6, kept6]);
  const again6 = await publish(P);
  ok("SA-cut-found", /^Published/.test(again6.state) && (await collections()) === made + 1 && again6.url.endsWith("/s/" + (await stored(P, "/Cut.ipynb")).share_id), "tried again: that share is found, no second one made", [again6, await collections()]);
  await close(P);
  for (let i = 0; i < 40 && (await records(P)).length; i++) await sleep(100);

  // ---- failed before its last step, and refused by the server at it: nothing was published, now and on opening it again
  await make("/Fifth.ipynb", doc("v = 5"));
  await show(P, "Fifth.ipynb");
  for (const [what, js] of [["check", `throw new TypeError("Failed to fetch")`], ["first-upload", `return new Response(JSON.stringify({ error: "your plan is full" }), { status: 413 })`]]) {
    await share(P);
    await P.ev(`(() => { const f = window.fetch; window.fetch = async (u, i) => { if (/share\\/${what}/.test(String(u))) { window.fetch = f; ${js}; } return f(u, i); }; return true; })()`);
    const no = await publish(P);
    await close(P);
    await share(P);
    await sleep(500);
    const now = await P.ev(text("#sharestate"));
    ok(`SA-no-${what}`, /^Publishing failed/.test(no.result) && !/may have been/.test(no.state) && now === "Not published yet" && (await collections()) === made + 1 && !(await records(P)).length, "it failed for certain: nothing was published, it says, also when it's opened again", [no, now, await records(P)]);
    await close(P);
  }

  // ---- can't be recorded: nothing sent
  await make("/Third.ipynb", doc("z = 3"));
  const third = await P.ev(`window.__pageFiles.w.stat("/Third.ipynb").then((e) => e.ref)`);
  await records(P, [{ key: `${A}|${third}`, account: A, notebook: third, attempt: "f".repeat(32), at: 1 }, { key: `${A}|folder:x`, account: A, notebook: "folder:x", attempt: "not one", at: 1 }]);
  await show(P, "Third.ipynb");
  await share(P);
  const other = await publish(P);
  ok("SA-recorded-attempt", /^Published/.test(other.state) && (await collections()) === made + 2, "an attempt recorded here is the one that is used", other);
  await close(P);
  await make("/Fourth.ipynb", doc("w = 4"));
  await records(P, Array.from({ length: 100 }, (_, i) => ({ key: `${A}|doc:${i}`, account: A, notebook: `doc:${i}`, attempt: "a".repeat(32), at: 1 })));
  await show(P, "Fourth.ipynb");
  await share(P);
  await P.ev(`(() => { const f = window.fetch; window.__asked = []; window.__still = () => (window.fetch = f); window.fetch = (u, i) => { if ((i?.method ?? "GET") !== "GET") __asked.push(String(u)); return f(u, i); }; return true; })()`);
  const full = await publish(P), asked = await P.ev(`(window.__still(), window.__asked)`);
  ok("SA-full", /this browser has 100 first uploads whose outcome it hasn't confirmed yet, so nothing was shared/.test(full.result) && !asked.length && (await collections()) === made + 2, "no room for its record: refused in words, and nothing sent", [full, asked]);
  await close(P);

  // ---- its link deleted
  await P.ev(`fetch("/api/share/collections/" + ${J(s1.share_id)}, { method: "DELETE" }).then((r) => r.status)`);
  await show(P, "First.ipynb");
  await type(P, "\nz = 3");
  await share(P);
  const gone = await publish(P);
  ok("SA-gone", /^This notebook's link was deleted\. Publish link makes a new one/.test(gone.result) && (await stored(P, "/First.ipynb")).share_id === null, "its link was deleted: said, and let go", [gone, await stored(P, "/First.ipynb")]);
  await records(P); // (the hundred are still there: let go, so the next can be recorded)
  await P.ev(`new Promise((ok) => { const o = indexedDB.open("sagebrush-share-sent"); o.onsuccess = () => { const t = o.result.transaction("records", "readwrite"); t.objectStore("records").clear(); t.oncomplete = () => { o.result.close(); ok(true); }; }; })`);
  await close(P);
  await share(P);
  const anew = await publish(P);
  ok("SA-anew", /^Published/.test(anew.state) && anew.url !== one.url, "the next is a new link", anew);
  ok("SA-errors", !P.errors?.length, "no error in the page", P.errors);
} catch (e) {
  ok("SA-run", false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally { await D.close(); await dev.close(); }
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
