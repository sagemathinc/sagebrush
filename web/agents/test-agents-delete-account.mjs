// ci: web-artifacts.1 order=100 runner=bun chrome
// "Delete account…" in the Agents page's account menu (page/delete-account.ts), in headless Chrome, with the account's
// real menu (web/workspace/account.ts) and the site's answers given here, as web/cloud/share/server.ts words them:
//   - offered only where the site says it can and the page has it, last in the menu;
//   - it says what goes, what stays and that it can't be undone, and its button works only once the phrase is typed;
//   - a sign-in that isn't recent: nothing is deleted, a link confirms it in a new tab, and the same dialog goes on;
//   - deleted: this browser forgets its hosts and keys, the account's keys for open models and what it allowed (another
//     account's stay), and the page loads again signed out once the person has read it;
//   - refused, another account signed in, signed out, no answer, or one that isn't the site's own: said as it is, and
//     nothing of this browser's goes;
//   - bookmarks, notes or board posts that are in this browser only, or a browser that can't tell: asked first, and no means that
//     neither the site nor this browser deletes anything;
//   - a sign-out, or another account's sign-in, says first that keys of private links go (share-client/link-keys.ts);
//   - Cancel, Escape, or a page whose edits aren't saved: the site isn't asked.
//   CHROME=google-chrome bun web/agents/test-agents-delete-account.mjs        (SHOTS=dir: also the dialog as PNGs)
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { browser } from "./a14-cases.mjs";
import * as W from "./page/delete-account.ts";
import { DELETE_MAYBE_ONLY_HERE_QUESTION, DELETE_ONLY_HERE_QUESTION, linksGoing, MAYBE_LINKS_GOING, OTHERS_KEYS, triesGoing } from "../workspace/account.ts";
import { GLOBAL_DB, LINK_KEYS_DB, OWNER_KEY } from "../workspace/hostlink/sign-out.ts";
import { SIGNED_IN_KEY } from "../workspace/signed-in.ts";

const { ok, done } = check("agents-delete-account"), here = import.meta.dirname, J = JSON.stringify;
const dir = mkdtempSync(join(tmpdir(), "sb-delete-")), entry = join(dir, "entry.ts");
writeFileSync(entry, `export { mountAccount, signOutGuard } from ${J(join(here, "../workspace/account.ts"))}; export { openDeleteAccount } from ${J(join(here, "page/delete-account.ts"))}; export * as K from ${J(join(here, "om/kept-for.ts"))}; export { setSignedInHere } from ${J(join(here, "../workspace/signed-in.ts"))};`);
const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
rmSync(dir, { recursive: true, force: true });
if (!built.success) throw new Error(built.logs.join("\n"));
const js = await built.outputs[0].text(), styles = [...readFileSync(join(here, "index.html"), "utf8").matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/g)].map((m) => m[0]).join("\n");
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body><div style="position:fixed;left:8px;bottom:8px;width:240px"><div id="slot"></div></div><script type="module">
import { mountAccount, signOutGuard, openDeleteAccount, K, setSignedInHere } from "/e.js";
window.T = { left: 0, stayed: 0, save: true, chats: [], saved: 0 }; Object.assign(window, { K, setSignedInHere, signOutGuard });
await mountAccount(document.getElementById("slot"), { side: true, beforeNavigate: async () => { T.left++; return T.save; }, stayed: () => { T.stayed++; }, ...(location.search.includes("without") ? {} : { deleteAccount: (o) => openDeleteAccount(o, { models: () => T.chats, save: () => { T.saved++; } }) }) }).ready;
window.dlg = () => document.querySelector("dialog.sbacct-dlg[open]");
window.button = (t) => [...document.querySelectorAll("button")].find((b) => b.textContent === t && b.getClientRects().length);
window.ready = true;</script></body></html>`;

let me = "acct-1", offered = true, answer = null, got = [], outs = 0, stuck = false, asked = [], drop = false, page = null;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => {
  const u = new URL(r.url);
  got.push(J([r.url, [...r.headers], await r.clone().text()]));
  if (u.pathname === "/e.js") return new Response(js, { headers: { "content-type": "text/javascript" } });
  if (u.pathname === "/api/share/me") return me ? Response.json({ account_id: me, name: "Ada", email: "ada@example.org", ...(offered ? { delete_account: true } : {}) }) : Response.json({ error: "sign in first" }, { status: 401 });
  if (u.pathname === "/auth/logout") { outs++; if (stuck === "silent") return new Promise(() => {}); if (stuck) return Response.json({ error: "x" }, { status: 503 }); me = null; return Response.json({ ok: true }); }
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

  // ---- the keys of private links go with a sign-out: said first, only where there are some, with the links to copy
  await records([]); await answers(true);
  const dbs = () => P.ev(`indexedDB.databases().then((l) => l.some((d) => d.name === ${J(LINK_KEYS_DB)}))`);
  ok(await P.ev("signOutGuard()") && !(await dbs()), "no private link was made here: nothing is asked, and nothing is left behind by looking");
  const keep = (rows) => P.ev(`(async () => {
    const db = await new Promise((y, n) => { const q = indexedDB.open(${J(LINK_KEYS_DB)}, 1); q.onupgradeneeded = () => q.result.createObjectStore("links", { keyPath: ["account", "attempt"] }); q.onsuccess = () => y(q.result); q.onerror = () => n(q.error); });
    await new Promise((y, n) => { const t = db.transaction("links", "readwrite"), s = t.objectStore("links"); s.clear(); for (const r of ${J(rows)}) s.put(r); t.oncomplete = y; t.onerror = () => n(t.error); });
    db.close(); return true;
  })()`);
  const linkRow = (n, more = {}) => ({ account: "acct-1", attempt: "a" + n, key: "KEY" + n, title: "Link " + n, at: n, id: "id" + n, ...more });
  const goes = async (press, name) => {
    await P.ev(`(T.go = null, signOutGuard().then((x) => { T.go = x; }), true)`);
    await P.until(`T.go !== null || !!document.querySelector("dialog.sbacct-out[open]")`, 10000);
    const said = await P.ev(`document.querySelector("dialog.sbacct-out[open]")?.innerText ?? null`);
    if (name) await shot(name);
    for (const t of press) { await P.ev(`([...document.querySelectorAll("dialog.sbacct-out[open] button")].find((b) => b.textContent === ${J(t)})?.click(), true)`); if (said && t === "Copy the links") await P.until(`T.copied !== null || !!document.querySelector("dialog.sbacct-out textarea")`, 5000); }
    if (press.length) await P.until(`T.go !== null`, 5000);
    return { said, go: await P.ev(`T.go`) };
  };
  const clip = (body) => P.ev(`(T.copied = null, Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: ${body} } }), true)`);
  await clip(`async (t) => { T.copied = t; }`);
  await keep([linkRow(1, { id: undefined })]);
  const tried = await goes(["Stay"]);
  ok(tried.go === false && tried.said?.includes(triesGoing(1)) && !/You have|Copy the links/.test(tried.said), "a try that had no answer, which may be a link: said by itself, with nothing to copy", tried);
  await keep([linkRow(1), linkRow(2, { id: undefined }), linkRow(3, { id: undefined })]);
  const both = await goes(["Copy the links", "Sign out"], "sign-out-links-and-tries");
  ok(both.go === true && both.said?.includes(linksGoing(1)) && both.said?.includes(triesGoing(2)) && (await P.ev(`T.copied`)) === `Link 1\n${site}/s/id1#k=KEY1`, "a link and two such tries: both said, and the link is what's copied", { both, copied: await P.ev(`T.copied`) });
  await clip(`async (t) => { T.copied = t; }`);
  await keep([linkRow(1)]);
  const one = await goes(["Stay"]);
  ok(one.said.includes(linksGoing(1)) && /You have 1 private link\. /.test(one.said) && !/no answer/.test(one.said) && one.go === false, "one private link: said, and Stay stays", one);
  await keep([linkRow(1), linkRow(2), linkRow(3)]);
  const three = await goes(["Copy the links", "Sign out"], "sign-out-links");
  ok(three.said.includes(linksGoing(3)) && /You have 3 private links\. /.test(three.said) && three.go === true && (await P.ev(`T.copied`)) === [1, 2, 3].map((n) => `Link ${n}\n${site}/s/id${n}#k=KEY${n}`).join("\n\n"), "three: said, copied with their titles and whole addresses, and Sign out goes on", { three, copied: await P.ev(`T.copied`) });
  await clip(`async () => { throw new Error("not allowed"); }`);
  await P.ev(`(T.go = null, signOutGuard().then((x) => { T.go = x; }), true)`);
  await P.until(`!!document.querySelector("dialog.sbacct-out[open]")`, 10000);
  await P.ev(`([...document.querySelectorAll("dialog.sbacct-out[open] button")].find((b) => b.textContent === "Copy the links").click(), true)`);
  await P.until(`!!document.querySelector("dialog.sbacct-out textarea")`, 5000).catch(() => {});
  ok((await P.ev(`document.querySelector("dialog.sbacct-out textarea")?.value ?? ""`)).includes(`${site}/s/id2#k=KEY2`), "the clipboard refused: the links are there to copy by hand");
  await P.ev(`([...document.querySelectorAll("dialog.sbacct-out[open] button")].find((b) => b.textContent === "Stay").click(), true)`);
  await P.until(`T.go !== null`, 5000);
  // (whose the keys are isn't certain, or they can't be read: said, and nothing is there to copy)
  const unsure = async (what, before, after) => {
    await P.ev(`(${before}, true)`);
    const x = await goes(["Stay"]);
    await P.ev(`(${after}, true)`);
    ok(x.go === false && x.said?.includes(MAYBE_LINKS_GOING) && !/You have|Copy the links|Link \d/.test(x.said), what, x);
  };
  const OWNER = J(OWNER_KEY), IN = J(SIGNED_IN_KEY);
  await unsure("this browser doesn't know whose it is: said, none counted or copied", `T.was = localStorage.getItem(${OWNER}), localStorage.removeItem(${OWNER})`, `localStorage.setItem(${OWNER}, T.was)`);
  await unsure("…or another account is signed in than the one it knows", `T.was = localStorage.getItem(${IN}), localStorage.setItem(${IN}, "somebody-else")`, `localStorage.setItem(${IN}, T.was)`);
  await unsure("…or that changes while the keys are read", `T.was = localStorage.getItem(${OWNER}), T.open = indexedDB.open, indexedDB.open = function (n, ...a) { if (n === ${J(LINK_KEYS_DB)}) localStorage.setItem(${OWNER}, "acct-2"); return T.open.call(indexedDB, n, ...a); }`, `delete indexedDB.open, localStorage.setItem(${OWNER}, T.was)`);
  await unsure("…or the storage fails at once as it's opened: that isn't taken for none", `T.open = indexedDB.open, indexedDB.open = function (n, ...a) { if (n === ${J(LINK_KEYS_DB)}) throw new DOMException("no", "SecurityError"); return T.open.call(indexedDB, n, ...a); }`, `delete indexedDB.open`);
  await keep([linkRow(1), linkRow(2, { account: "acct-2" })]);
  await unsure("…or some are another account's", `0`, `0`);
  ok(got.some((x) => x.includes("/api/share/me")) && !got.some((x) => /KEY\d/.test(x)), "no key was in a request of the page's, its address, headers or body, with all of these", got.filter((x) => /KEY\d/.test(x)));
  await P.ev(`new Promise((y) => { const q = indexedDB.deleteDatabase(${J(LINK_KEYS_DB)}); q.onsuccess = q.onerror = () => y(true); })`);
  // ---- text typed in .tex files, not in them yet
  const TEX = ["sagebrush-tex-kept", "sagebrush-tex-kept-own"], tex = () => P.ev(`indexedDB.databases().then((l) => l.map((d) => d.name).filter((n) => n.startsWith("sagebrush-tex-kept")).sort())`);
  const putTex = () => P.ev(`(async () => { for (const [i, name] of ${J(TEX)}.entries()) await new Promise((ok, no) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore("drafts", { keyPath: ["file", "id"] }); r.onerror = no; r.onsuccess = () => { const t = r.result.transaction("drafts", "readwrite"); t.objectStore("drafts").put({ file: "f" + i, id: "d-" + i, at: 5, place: "browser", text: "typed" }); t.oncomplete = () => { r.result.close(); ok(); }; }; }); return true; })()`);
  await records([]); await putTex(); await answers(false);
  const texNo = await P.ev("signOutGuard()"), texSaid = await P.ev("T.asked");
  ok(!texNo && texSaid.length === 1 && /typed in 2 \.tex files/.test(texSaid[0]) && /Signing out deletes it/.test(texSaid[0]) && J(await tex()) === J(TEX), "text typed in .tex files and not saved: a sign-out asks first, and no leaves it", [texNo, texSaid, await tex()]);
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

  // ---- another account signs in where keys of private links are left: asked before they go, and either answer is the person's
  const ASK = `[...document.querySelectorAll("dialog.sbacct-out[open]")].find((d) => d.innerText.includes(${J(OTHERS_KEYS)}))`;
  const keysHere = () => P.ev(`new Promise((y) => { const q = indexedDB.open(${J(LINK_KEYS_DB)}, 1); q.onupgradeneeded = () => q.result.createObjectStore("links", { keyPath: ["account", "attempt"] }); q.onsuccess = () => { const r = q.result.transaction("links").objectStore("links").getAll(); r.onsuccess = () => { q.result.close(); y(r.result.map((x) => x.account + " " + x.attempt)); }; }; })`);
  const comes = async (id) => { me = id; await P.send("Page.navigate", { url: `${site}/agents/?as=${id}-${++n}` }); await P.until(`window.ready === true && location.search === "?as=${id}-${n}"`, 10000); };
  const pick = (t) => P.ev(`([...${ASK}.querySelectorAll("button")].find((b) => b.textContent === ${J(t)}).click(), true)`), asks = () => P.until(`!!${ASK}`, 8000).then(() => true, () => false);
  let n = 0;
  await comes("acct-1"); await keep([linkRow(1), linkRow(2, { id: undefined })]);
  await comes("acct-1"); await new Promise((r) => setTimeout(r, 1000));
  ok(!(await P.ev(`!!${ASK}`)) && (await keysHere()).length === 2, "the same account again: nothing is asked, its keys stay");
  await comes("acct-2");
  const asking = await asks(), words = asking && (await P.ev(`({ text: ${ASK}.innerText, focus: document.activeElement?.textContent, buttons: [...${ASK}.querySelectorAll("button")].map((b) => b.textContent) })`));
  ok(asking && !/Link 1|acct|ada@|KEY|\d/.test(words.text) && J(words.buttons) === J(["Go back", "Go on"]) && words.focus === "Go back" && (await keysHere()).length === 2, "another account: asked, naming nobody and no link, and no key has gone", { asking, words, keys: await keysHere() });
  await shot("others-keys");
  await P.ev(`(${ASK}.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`);
  ok(await P.ev(`!!${ASK}`), "Escape doesn't answer it");
  stuck = true; await pick("Go back");
  await P.until(`/Couldn't sign out/.test(${ASK}?.innerText ?? "")`, 5000).catch(() => {});
  ok((await P.ev(`${ASK}.innerText`)).includes("Couldn't sign out") && (await keysHere()).length === 2, "Go back, and the site doesn't answer: said, still asked, the keys are here");
  stuck = false; await P.ev(`(window.ready = false, true)`); await pick("Go back");
  await P.until(`window.ready === true && !!document.querySelector("a.sbacct-in")`, 10000);
  ok(me === null && outs === 2 && (await keysHere()).length === 2, "Go back: signed out again, and every key is still here", { me, outs, keys: await keysHere() });
  await comes("acct-1"); await new Promise((r) => setTimeout(r, 1000));
  ok(!(await P.ev(`!!${ASK}`)) && (await keysHere()).length === 2, "…the first account back: its keys are here, and nothing is asked");
  await keep([linkRow(1), linkRow(2, { id: undefined }), linkRow(3, { account: "acct-0" }), linkRow(4, { account: "acct-2" }), linkRow(5, { account: "acct-3" })]);
  await comes("acct-2"); await asks(); await pick("Go on");
  await P.until(`!${ASK}`, 8000).catch(() => {});
  ok(J(await keysHere()) === J(["acct-2 a4"]) && me === "acct-2", "Go on: every other account's keys go, this one's stay", await keysHere());
  // (Go back fails once, and by then a third account is signed in, from another tab: it isn't the one that is signed out)
  await keep([linkRow(1), linkRow(4, { account: "acct-2" })]);
  await comes("acct-2"); await asks(); stuck = true; await pick("Go back");
  await P.until(`/Couldn't sign out/.test(${ASK}?.innerText ?? "")`, 5000).catch(() => {});
  stuck = false; const was = outs; me = "acct-3";
  await P.ev(`(async () => { const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("sagebrush-account\\nacct-3")))].map((x) => x.toString(16).padStart(2, "0")).join(""); localStorage.setItem(${J(OWNER_KEY)}, "acct-3"); localStorage.setItem(${J(SIGNED_IN_KEY)}, hash); window.ready = false; return true; })()`);
  await pick("Go back"); await P.until(`window.ready === true`, 10000).catch(() => {});
  ok(outs === was && me === "acct-3" && (await keysHere()).length === 2, "Go back once a third account is signed in: that one isn't signed out, and every key is here", { outs: outs - was, me, keys: await keysHere() });
  // (the site gives no answer at all: the wait has an end, and it can be pressed again)
  await comes("acct-2"); await asks(); stuck = "silent"; await pick("Go back");
  await P.until(`/Couldn't sign out/.test(${ASK}?.innerText ?? "")`, 15000).catch(() => {});
  ok((await P.ev(`/Couldn't sign out/.test(${ASK}?.innerText ?? "") && ![...${ASK}.querySelectorAll("button")].some((b) => b.disabled)`)) && (await keysHere()).length === 2, "Go back, and no answer ever comes: said after a while, and it can be tried again");
  stuck = false;

  // ---- an account is deleted where another one's keys are, and nobody could be asked: the browser couldn't read them as it signed in
  const unread = `IDBFactory.prototype.open = new Proxy(IDBFactory.prototype.open, { apply(f, me, a) { if (a[0] === ${J(LINK_KEYS_DB)} && !window.reads) throw new Error("no storage now"); return Reflect.apply(f, me, a); } });`;
  await keep([linkRow(1), linkRow(4, { account: "acct-2" })]);
  const { identifier } = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: unread });
  await comes("acct-2"); await new Promise((r) => setTimeout(r, 1000));
  ok(!(await P.ev(`!!${ASK}`)), "(the keys can't be read as another account signs in: nothing is asked)");
  await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  await P.ev(`(window.reads = true)`); answer = null; await answers(true); await dialog(); await type(W.PHRASE); await press();
  ok((await says(W.DONE)) && J(await keysHere()) === J(["acct-1 a1"]), "it's deleted: its own keys go with its links, the other account's stay", await keysHere());
  await P.ev(`(window.ready = false, button("Done").click(), true)`); await P.until(`window.ready === true && !!document.querySelector("a.sbacct-in")`, 10000);
  await new Promise((r) => setTimeout(r, 1000));
  ok(J(await keysHere()) === J(["acct-1 a1"]), "…also once the page has loaded again, signed out", await keysHere());
  await comes("acct-1"); await new Promise((r) => setTimeout(r, 1000));
  ok(!(await P.ev(`!!${ASK}`)) && J(await keysHere()) === J(["acct-1 a1"]), "…and that account finds its key here when it signs in again", await keysHere());
  await P.ev(`new Promise((y) => { const q = indexedDB.deleteDatabase(${J(LINK_KEYS_DB)}); q.onsuccess = q.onerror = () => y(true); })`);

  // ---- open models: two accounts, each with a key in the browser and one in this tab, a model it always allows, and its
  //      answers in two chats
  const kept = (id) => P.ev(`(async () => { await setSignedInHere(${J(id)}); return [K.theirKey("openrouter")?.key ?? "", K.theirKey("https://a.example/v1")?.key ?? "", K.allowedAlways().length, K.askedBefore(), ...T.chats.map((m) => K.mayTrain(m))]; })()`);
  await open();
  await P.ev(`(async () => { T.chats = [{ model: "tiny/a", allowCollection: true }, { model: "tiny/a", allowCollection: true }, { model: "tiny/c" }];
    for (const [id, n] of [["acct-2", 1], ["acct-1", 0]]) { await setSignedInHere(id); K.keepKey("openrouter", "sk-fake-kept-" + id, true); K.keepKey("https://a.example/v1", "sk-fake-tab-" + id, false); K.allowAlways("tiny/b"); K.nowAsked(); K.allowTraining(T.chats[n], true); K.allowTraining(T.chats[1 - n], false); } return true; })()`);
  const its = [await kept("acct-2"), await kept("acct-1")], full = (id, ...may) => [`sk-fake-kept-${id}`, `sk-fake-tab-${id}`, 1, true, ...may, false];
  await dialog(); await type(W.PHRASE); answer = [403, { error: "x" }]; await press(); await says(W.REFUSED);
  ok(J([...its, await kept("acct-1"), await P.ev(`T.saved`)]) === J([full("acct-2", false, true), full("acct-1", true, false), full("acct-1", true, false), 0]), "not deleted: the account's keys for open models and its answers are still here", its);
  answer = null; await press(); const said = await says(W.DONE), after = [await P.ev(`T.saved`), await P.ev(`K.everyKey().sort()`), await P.ev(`T.chats.map((m) => [m.allowBy?.length ?? 0, m.refusedBy?.length ?? 0])`), await kept("acct-1"), await kept("acct-2")];
  ok(said && J(after) === J([1, ["sk-fake-kept-acct-2", "sk-fake-tab-acct-2"], [[0, 1], [1, 0], [0, 0]], ["", "", 0, false, false, false, false], full("acct-2", false, true)]), "deleted: its keys go, also this tab's, with what it allowed and its answers in the chats, which are saved; the other account's stay", after);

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
