// ci: web-artifacts.1 order=100 runner=bun chrome
// "Delete account…" in the Agents page's account menu (page/delete-account.ts), in headless Chrome, with the account's
// real menu (web/workspace/account.ts) and the site's answers given here, as web/cloud/share/server.ts words them:
//   - offered only where the site says it can and the page has it, last in the menu;
//   - it says what goes, what stays and that it can't be undone, and its button works only once the phrase is typed;
//   - a sign-in that isn't recent: nothing is deleted, a link confirms it in a new tab, and the same dialog goes on;
//   - deleted: this browser forgets its hosts and keys, and the page loads again signed out once the person has read it;
//   - refused, another account signed in, signed out, no answer, or one that isn't the site's own: said as it is, and
//     nothing of this browser's goes;
//   - bookmarks, notes or board posts that are in this browser only, or a browser that can't tell: asked first, and no means that
//     neither the site nor this browser deletes anything;
//   - Cancel, Escape, or a page whose edits aren't saved: the site isn't asked.
//   CHROME=google-chrome bun web/agents/test-agents-delete-account.mjs        (SHOTS=dir: also the dialog as PNGs)
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { browser } from "./a14-cases.mjs";
import * as W from "./page/delete-account.ts";
import { DELETE_MAYBE_ONLY_HERE_QUESTION, DELETE_ONLY_HERE_QUESTION } from "../workspace/account.ts";
import { GLOBAL_DB } from "../workspace/hostlink/sign-out.ts";

const { ok, done } = check("agents-delete-account"), here = import.meta.dirname, J = JSON.stringify;
const dir = mkdtempSync(join(tmpdir(), "sb-delete-")), entry = join(dir, "entry.ts");
writeFileSync(entry, `export { mountAccount, signOutGuard } from ${J(join(here, "../workspace/account.ts"))}; export { openDeleteAccount } from ${J(join(here, "page/delete-account.ts"))};`);
const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
rmSync(dir, { recursive: true, force: true });
if (!built.success) throw new Error(built.logs.join("\n"));
const js = await built.outputs[0].text(), styles = [...readFileSync(join(here, "index.html"), "utf8").matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/g)].map((m) => m[0]).join("\n");
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body><div style="position:fixed;left:8px;bottom:8px;width:240px"><div id="slot"></div></div><script type="module">
import { mountAccount, signOutGuard, openDeleteAccount } from "/e.js";
window.T = { left: 0, stayed: 0, save: true }; Object.assign(window, { signOutGuard });
await mountAccount(document.getElementById("slot"), { side: true, beforeNavigate: async () => { T.left++; return T.save; }, stayed: () => { T.stayed++; }, ...(location.search.includes("without") ? {} : { deleteAccount: openDeleteAccount }) }).ready;
window.dlg = () => document.querySelector("dialog.sbacct-dlg[open]");
window.button = (t) => [...document.querySelectorAll("button")].find((b) => b.textContent === t && b.getClientRects().length);
window.ready = true;</script></body></html>`;

let me = "acct-1", offered = true, answer = null, asked = [], drop = false, page = null;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/e.js") return new Response(js, { headers: { "content-type": "text/javascript" } });
  if (u.pathname === "/api/share/me") return me ? Response.json({ account_id: me, name: "Ada", email: "ada@example.org", ...(offered ? { delete_account: true } : {}) }) : Response.json({ error: "sign in first" }, { status: 401 });
  if (u.pathname === W.DELETE_URL) {
    asked.push({ method: r.method, body: await r.json() });
    if (drop) return new Response("<h1>gateway</h1>", { status: 502 });
    if (page) return page();
    const [status, body] = answer ?? [200, { ok: true, request_id: "r-1" }];
    if (status === 200) me = null;
    return Response.json(body, { status });
  }
  return new Response(u.pathname.startsWith("/api/") ? "no" : html, { status: u.pathname.startsWith("/api/") ? 404 : 200, headers: { "content-type": "text/html" } });
} });
const site = `http://127.0.0.1:${server.port}`, ITEM = "Delete account…";
const B = await browser();
try {
  const P = await B.tab();
  const open = async (q = "") => { me = "acct-1"; asked = []; answer = null; drop = false; page = null; await P.send("Page.navigate", { url: `${site}/agents/${q}` }); await P.until(`window.ready === true && location.search === ${J(q)}`, 10000); };
  const menu = async () => { await P.ev(`(document.querySelector(".sbacct-btn").click(), true)`); return P.ev(`[...document.querySelectorAll(".sbacct-menu button")].map((b) => b.textContent)`); };
  const dialog = async () => { await menu(); await P.ev(`(button(${J(ITEM)}).click(), true)`); await P.until(`!!dlg()`); };
  const look = () => P.ev(`dlg() && ({ text: dlg().innerText, off: !!button(${J(W.TITLE)})?.disabled, focus: document.activeElement?.tagName + " " + (document.activeElement?.textContent ?? ""), link: [...dlg().querySelectorAll("a")].filter((a) => a.getClientRects().length).map((a) => a.getAttribute("href") + " " + a.target), fits: dlg().getBoundingClientRect().bottom <= innerHeight && dlg().getBoundingClientRect().top >= 0 })`);
  const type = (t) => P.ev(`(() => { const i = dlg().querySelector("input"); i.value = ${J(t)}; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  const press = () => P.ev(`(button(${J(W.TITLE)}).click(), true)`);
  const says = async (text) => { try { await P.until(`dlg()?.querySelector("[role=status]")?.textContent === ${J(text)}`, 8000); return true; } catch { return false; } };
  // (this browser paired with a host: its record, the device key's database and the site keys')
  const pair = () => P.ev(`(async () => { localStorage.setItem("sb-hosts-v1", '[{"id":"h"}]'); for (const n of ["sagebrush-host-device-v1", "sagebrush-site-key-v1"]) await new Promise((r) => { const q = indexedDB.open(n); q.onsuccess = () => { q.result.close(); r(); }; }); return true; })()`);
  const paired = () => P.ev(`(async () => { const n = (await indexedDB.databases()).map((d) => d.name); return [localStorage.getItem("sb-hosts-v1") !== null, n.includes("sagebrush-host-device-v1"), n.includes("sagebrush-site-key-v1")]; })()`);
  // (replace this browser's copy, including any marks a host already has)
  const records = (rows) => P.ev(`(async () => {
    const db = await new Promise((y, n) => { const q = indexedDB.open(${J(GLOBAL_DB)}); q.onupgradeneeded = () => { q.result.createObjectStore("records", { keyPath: "id" }); q.result.createObjectStore("meta"); }; q.onsuccess = () => y(q.result); q.onerror = () => n(q.error); });
    await new Promise((y, n) => {
      const t = db.transaction("records", "readwrite"), store = t.objectStore("records");
      store.clear(); for (const row of ${J(rows)}) store.put(row);
      t.oncomplete = y; t.onerror = () => n(t.error);
    });
    db.close(); return true;
  })()`);
  const note = (there) => records([{ id: "n1", rec: { kind: "note", data: { text: "only here" } }, there }]);
  const noted = () => P.ev(`(async () => { if (!(await indexedDB.databases()).some((d) => d.name === ${J(GLOBAL_DB)})) return null; const db = await new Promise((y) => { const q = indexedDB.open(${J(GLOBAL_DB)}); q.onsuccess = () => y(q.result); }); const n = await new Promise((y) => { const q = db.transaction("records").objectStore("records").count(); q.onsuccess = () => y(q.result); }); db.close(); return n; })()`);
  // (the browser's own question answered here: what was asked)
  const answers = (yes) => P.ev(`(T.asked = [], window.confirm = (t) => { T.asked.push(t); return ${yes}; }, true)`);
  const shot = async (name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  await P.send("Page.enable");

  offered = false; await open();
  ok(J(await menu()) === J(["Account…", "Sign out"]), "a site that doesn't offer it: not in the menu");
  offered = true; await open("?without");
  ok(J(await menu()) === J(["Account…", "Sign out"]), "a page that hasn't its dialog (the notebook's, the board's): not in the menu");
  await open();
  ok(J(await menu()) === J(["Account…", "Sign out", ITEM]), "offered: last in the menu");
  await P.ev(`(document.querySelector(".sbacct-btn").click(), true)`);

  await dialog();
  let v = await look();
  ok(v.text.includes(W.INTRO("ada@example.org")) && [...W.GOES, ...W.STAYS, W.AFTER, W.TYPE].every((t) => v.text.includes(t)), "it says what goes, what stays, and that it can't be undone", v.text);
  ok(v.off && v.focus.startsWith("INPUT") && !v.link.length && v.fits, "its button is off, the focus in the box", v);
  ok((await P.ev(`getComputedStyle(button(${J(W.TITLE)})).backgroundColor !== getComputedStyle(document.querySelector(".sbacct-av")).backgroundColor`)), "its button hasn't the colour of the ordinary ones");
  await shot("delete-dialog");
  for (const t of ["", "delete", "delete my accounts", "yes"]) { await type(t); ok((await look()).off, `typed ${J(t)}: still off`); }
  await P.ev(`(dlg().querySelector("input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })), true)`);
  await type("  Delete my  account ");
  ok(!(await look()).off && !asked.length, "the phrase, in any case: on, and nothing asked yet");
  await P.ev(`(button("Cancel").click(), true)`); await P.until(`!dlg()`);
  await dialog(); await P.ev(`(dlg().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`); await P.until(`!dlg()`);
  ok(!asked.length && (await P.ev(`T.left`)) === 0, "Cancel and Escape: the site isn't asked, the page isn't left");

  // ---- not deleted
  await pair();
  await dialog(); await type(W.PHRASE);
  answer = [401, { error: "fresh_auth_required", max_age_ms: 900000, reauth: "/auth/login?reauth=1" }];
  await press();
  ok(await says(W.SIGN_IN), "a sign-in that isn't recent: says to confirm it");
  v = await look();
  ok(J(v.link) === J(["/auth/login?reauth=1&return=%2Fagents%2F _blank"]) && v.focus === "A " + W.CONFIRM_IT && !v.off && J(asked) === J([{ method: "POST", body: { confirm: W.PHRASE, account: "acct-1" } }]), "…with its link, in a new tab, and the dialog as it was", { v, asked });
  await shot("delete-confirm");
  for (const [a, said, what] of [[[409, { error: "x" }], W.OTHER, "another account signed in meanwhile"], [[401, { error: "sign in first" }], W.SIGNED_OUT, "signed out meanwhile"], [[403, { error: "x" }], W.REFUSED, "refused"]]) {
    answer = a; await press();
    ok(await says(said) && !(await look()).link.length, `${what}: said so`);
  }
  drop = true; await press();
  ok(await says(W.UNKNOWN), "no answer from the site: it isn't known, and says that");
  drop = false;
  // (a page of something else than the site, whatever its status, is no answer)
  for (const [what, r] of [["a page with 200", () => new Response("<h1>Welcome</h1>", { headers: { "content-type": "text/html" } })], ["a redirect to a page", () => Response.redirect(site + "/agents/", 303)], ["JSON with 200 that isn't the site's", () => Response.json({ status: "ok" })], ["the site's words with an empty id", () => Response.json({ ok: true, request_id: "" }, { status: 202 })], ["an empty 204", () => new Response(null, { status: 204 })],
    ["a page with 401", () => new Response("<h1>Sign in to the network</h1>", { status: 401 })], ["a page with 403", () => new Response("<h1>Blocked</h1>", { status: 403 })], ["a page with 409", () => new Response("no", { status: 409 })]]) {
    page = r; await P.ev(`(dlg().querySelector("[role=status]").textContent = "", true)`); await press();
    ok(await says(W.UNKNOWN) && !!(await P.ev(`!!button("Cancel")`)), `${what}: it isn't known, and says that`);
  }
  page = null;
  ok(J(await paired()) === J([true, true, true]) && (await P.ev(`T.left === T.stayed && T.left === 13`)), "nothing of this browser's went, and the page was put back each time", await P.ev(`T`));
  asked = []; await P.ev(`(T.save = false, true)`); await press();
  ok(await says(W.EDITS) && !asked.length, "edits that aren't saved: the site isn't asked");
  await P.ev(`(T.save = true)`);

  // ---- One bookmark kept before pairing a host. Cancel leaves it here. Only an active local mark counts.
  const mark = (id, extra = {}) => ({ id, rec: { kind: "mark", of: id, data: { title: "Private title" } }, ...extra });
  await records([mark("first")]); await answers(false);
  const leave = await P.ev("signOutGuard()"), warning = await P.ev("T.asked");
  ok(!leave && warning.length === 1 && /^1 bookmark is saved only in this browser\./.test(warning[0]) && /deletes it/i.test(warning[0]) && !warning[0].includes("Private title") && await noted() === 1, "signing out warns about the one local bookmark and Cancel keeps it", warning);
  // (two local marks in different batches, among received and acknowledged ones, a removal and a note)
  const rows = [mark("a"), ...Array.from({ length: 500 }, (_, i) => mark("b" + i, { there: true })), mark("c", { from: "h" }),
    { id: "d", rec: { kind: "mark", of: "d", data: { gone: true } } }, { id: "n", rec: { kind: "note" } }, mark("z")];
  await records(rows); await answers(false);
  const mixed = await P.ev("signOutGuard()"), warnings = await P.ev("T.asked");
  ok(!mixed && warnings.length === 1 && /^2 bookmarks are saved only in this browser/.test(warnings[0]) && /notes/.test(warnings[0]) && await noted() === rows.length, "signing out counts both local bookmarks and still warns about notes", warnings);
  await answers(false); await press();
  ok(await says(W.KEPT) && await P.ev("T.asked.length === 1 && /^2 bookmarks are saved only in this browser/.test(T.asked[0])") && !asked.length && await noted() === rows.length, "deleting the account warns about the same two bookmarks and Cancel keeps them", await P.ev("T.asked"));

  await records([mark("on-host", { there: true }), mark("from-host", { from: "h" })]); await answers(false);
  ok(await P.ev("signOutGuard()") && !(await P.ev("T.asked.length")), "bookmarks a host has need no confirmation");
  const seen = (id, items) => ({ id, rec: { kind: "seen", of: id, data: { items } } });
  await records([seen("s1", [{ kind: "chat", to: "c1", at: 1 }])]); await answers(false);
  ok(await P.ev("signOutGuard()") && !(await P.ev("T.asked.length")), "what was only opened here brings up no question");
  await records([seen("s1", [{ kind: "gone", to: "c1", at: 1 }])]); await answers(false);
  ok(!(await P.ev("signOutGuard()")) && (await P.ev("T.asked.length")) === 1, "…that something of it was removed, and no host has heard it, does");

  // ---- text typed in .tex files, not in them yet
  const TEX = ["sagebrush-tex-kept", "sagebrush-tex-kept-own"], tex = () => P.ev(`indexedDB.databases().then((l) => l.map((d) => d.name).filter((n) => n.startsWith("sagebrush-tex-kept")).sort())`);
  const putTex = () => P.ev(`(async () => { for (const [i, name] of ${J(TEX)}.entries()) await new Promise((ok, no) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore("drafts", { keyPath: ["file", "id"] }); r.onerror = no; r.onsuccess = () => { const t = r.result.transaction("drafts", "readwrite"); t.objectStore("drafts").put({ file: "f" + i, id: "d-" + i, at: 5, place: "browser", text: "typed" }); t.oncomplete = () => { r.result.close(); ok(); }; }; }); return true; })()`);
  await records([]); await putTex(); await answers(false);
  const no = await P.ev("signOutGuard()"), said = await P.ev("T.asked");
  ok(!no && said.length === 1 && /typed in 2 \.tex files/.test(said[0]) && /Signing out deletes it/.test(said[0]) && J(await tex()) === J(TEX), "text typed in .tex files and not saved: a sign-out asks first, and no leaves it", [no, said, await tex()]);
  await answers(true);
  ok(await P.ev("signOutGuard()") && J(await tex()) === J(TEX), "…yes: the sign-out goes on", await tex());
  await P.ev(`(localStorage.setItem("sb-draft-settled:d-0", "5"), localStorage.setItem("sb-draft-settled:d-1", "5"), true)`); await answers(false);
  ok(await P.ev("signOutGuard()") && !(await P.ev("T.asked.length")), "…one that is in its file by now isn't asked about", await P.ev("T.asked"));
  await P.ev(`(localStorage.removeItem("sb-draft-settled:d-0"), true)`);
  answer = null; asked = []; await answers(false); await press();
  ok(await says(W.KEPT) && /typed in a \.tex file .*Deleting your account deletes it/.test((await P.ev("T.asked"))[0]) && !asked.length && J(await tex()) === J(TEX), "Delete account asks about it too, and no: the site isn't asked", [await P.ev("T.asked"), asked]);
  // (with a note no host has: each is asked about)
  await note(false); await answers(true);
  const two = [await P.ev("signOutGuard()"), await P.ev("T.asked")];
  ok(two[0] && two[1].length === 2 && /typed in a \.tex file/.test(two[1][0]) && /notes or board posts/.test(two[1][1]), "…with a note that is only here too: a sign-out asks about both", two);
  await records([]);
  // (the databases fail, or never answer: they aren't said to be empty)
  for (const how of ["fails", "never answers"]) {
    await P.ev(`(window.texOpen = IDBFactory.prototype.open, IDBFactory.prototype.open = function (n, ...v) { if (!/^sagebrush-tex-kept/.test(n)) return texOpen.call(this, n, ...v); if (${J(how)} === "fails") throw new Error("no"); return {}; }, true)`);
    await answers(false);
    const go = await P.ev("signOutGuard()"), q = await P.ev("T.asked");
    ok(!go && q.length === 1 && /can't tell now whether text you typed in \.tex files is only here.*Signing out deletes any such text/.test(q[0]), `a read of them that ${how}: a sign-out says that there may be some, and no stays`, [go, q]);
    answer = null; asked = []; await answers(false); await press();
    ok(await says(W.KEPT) && /can't tell now whether text you typed in \.tex files is only here.*Deleting your account deletes any such text/.test((await P.ev("T.asked"))[0]) && !asked.length && J(await tex()) === J(TEX), "…Delete account too, and no: the site isn't asked", [await P.ev("T.asked"), asked]);
    await P.ev(`(IDBFactory.prototype.open = texOpen, true)`);
  }
  await P.ev(`(localStorage.setItem("sb-draft-settled:d-0", "5"), true)`);

  // ---- notes and board posts that are in this browser only
  answer = null; asked = []; await note(false); await answers(false); await press();
  ok(await says(W.KEPT) && J(await P.ev(`T.asked`)) === J([DELETE_ONLY_HERE_QUESTION]) && !asked.length, "a note no host has: asked about it first, and no: the site isn't asked", { asked, said: await P.ev(`T.asked`) });
  ok((await noted()) === 1 && J(await paired()) === J([true, true, true]) && !(await look()).off, "…and the note is still here, as is all else, and the dialog", await noted());
  // (its database doesn't open: held by a change of version that never ends)
  await P.ev(`(async () => { window.realOpen = IDBFactory.prototype.open; IDBFactory.prototype.open = function (n, ...v) { if (n !== ${J(GLOBAL_DB)}) return realOpen.call(this, n, ...v); return {}; }; return true; })()`);
  await answers(false); await press();
  ok(await says(W.KEPT) && J(await P.ev(`T.asked`)) === J([DELETE_MAYBE_ONLY_HERE_QUESTION]) && !asked.length, "a browser that can't tell: asked too, and no: the site isn't asked", await P.ev(`T.asked`));
  ok(/bookmarks/.test((await P.ev("T.asked"))[0]), "when the browser cannot read the records it mentions possible bookmark loss");
  await P.ev(`(IDBFactory.prototype.open = realOpen, true)`);
  // (yes, and the site refuses: the note stays)
  answer = [403, { error: "x" }]; await answers(true); await press();
  ok(await says(W.REFUSED) && asked.length === 1 && (await noted()) === 1, "yes, but the site refuses: the note stays", await noted());

  // ---- deleted
  answer = null; await P.ev(`(window.before = true)`); await answers(true); await press();
  ok(await says(W.DONE) && (await P.ev(`T.asked.length`)) === 1, "yes, and deleted: says so");
  ok((await noted()) === null, "…and the note went with it, as was said", await noted());
  ok(J(await paired()) === J([false, false, false]) && (await P.ev(`window.before === true && !button("Cancel") && document.activeElement === button("Done")`)), "this browser forgot its hosts and keys, and the page waits to be read", await paired());
  ok(!(await tex()).length, "…nor is anything left of what was typed in .tex files", await tex());
  await shot("delete-done");
  await P.ev(`(button("Done").click(), true)`);
  await P.until(`window.ready === true && !window.before && !!document.querySelector("a.sbacct-in")`, 10000);
  ok(true, "Done: the page loads again, signed out");

  // (what hosts have already isn't asked about)
  await open(); await note(true); await answers(false); await dialog(); await type(W.PHRASE); await press();
  ok(await says(W.DONE) && (await P.ev(`T.asked.length`)) === 0 && (await noted()) === null, "notes that a host has: nothing is asked", await P.ev(`T.asked`));

  // ---- a phone
  await P.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 640, deviceScaleFactor: 1, mobile: true });
  await open(); await dialog(); v = await look();
  ok(v.fits && (await P.ev(`dlg().scrollTop`)) === 0 && (await P.ev(`dlg().scrollWidth <= dlg().clientWidth && (button(${J(W.TITLE)}).scrollIntoView(), true)`)), "a phone: the dialog is in the window, shown from its top, and scrolls", v);
  await P.ev(`(dlg().scrollTop = 0, true)`); await shot("delete-phone");
  ok(!P.errors.length, "no errors", P.errors);
} finally {
  await B.close();
  server.stop(true);
}
done();
