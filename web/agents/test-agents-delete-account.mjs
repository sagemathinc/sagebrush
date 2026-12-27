// ci: web-artifacts.1 order=100 runner=bun chrome
// "Delete account…" in the Agents page's account menu (page/delete-account.ts), in headless Chrome, with the account's
// real menu (web/workspace/account.ts) and the site's answers given here, as web/cloud/share/server.ts words them:
//   - offered only where the site says it can and the page has it, last in the menu;
//   - it says what goes, what stays and that it can't be undone, and its button works only once the phrase is typed;
//   - a sign-in that isn't recent: nothing is deleted, a link confirms it in a new tab, and the same dialog goes on;
//   - deleted: this browser forgets its hosts and keys, and the page loads again signed out once the person has read it;
//   - refused, another account signed in, signed out, no answer: said as it is, and nothing of this browser's goes;
//   - Cancel, Escape, or a page whose edits aren't saved: the site isn't asked.
//   CHROME=google-chrome bun web/agents/test-agents-delete-account.mjs        (SHOTS=dir: also the dialog as PNGs)
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { browser } from "./a14-cases.mjs";
import * as W from "./page/delete-account.ts";

const { ok, done } = check("agents-delete-account"), here = import.meta.dirname, J = JSON.stringify;
const dir = mkdtempSync(join(tmpdir(), "sb-delete-")), entry = join(dir, "entry.ts");
writeFileSync(entry, `export { mountAccount } from ${J(join(here, "../workspace/account.ts"))}; export { openDeleteAccount } from ${J(join(here, "page/delete-account.ts"))};`);
const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
rmSync(dir, { recursive: true, force: true });
if (!built.success) throw new Error(built.logs.join("\n"));
const js = await built.outputs[0].text(), styles = [...readFileSync(join(here, "index.html"), "utf8").matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/g)].map((m) => m[0]).join("\n");
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body><div style="position:fixed;left:8px;bottom:8px;width:240px"><div id="slot"></div></div><script type="module">
import { mountAccount, openDeleteAccount } from "/e.js";
window.T = { left: 0, stayed: 0, save: true };
await mountAccount(document.getElementById("slot"), { side: true, beforeNavigate: async () => { T.left++; return T.save; }, stayed: () => { T.stayed++; }, ...(location.search.includes("without") ? {} : { deleteAccount: openDeleteAccount }) }).ready;
window.dlg = () => document.querySelector("dialog.sbacct-dlg[open]");
window.button = (t) => [...document.querySelectorAll("button")].find((b) => b.textContent === t && b.getClientRects().length);
window.ready = true;</script></body></html>`;

let me = "acct-1", offered = true, answer = null, asked = [], drop = false;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/e.js") return new Response(js, { headers: { "content-type": "text/javascript" } });
  if (u.pathname === "/api/share/me") return me ? Response.json({ account_id: me, name: "Ada", email: "ada@example.org", ...(offered ? { delete_account: true } : {}) }) : Response.json({ error: "sign in first" }, { status: 401 });
  if (u.pathname === W.DELETE_URL) {
    asked.push({ method: r.method, body: await r.json() });
    if (drop) return new Response("<h1>gateway</h1>", { status: 502 });
    const [status, body] = answer ?? [200, { ok: true }];
    if (status === 200) me = null;
    return Response.json(body, { status });
  }
  return new Response(u.pathname.startsWith("/api/") ? "no" : html, { status: u.pathname.startsWith("/api/") ? 404 : 200, headers: { "content-type": "text/html" } });
} });
const site = `http://127.0.0.1:${server.port}`, ITEM = "Delete account…";
const B = await browser();
try {
  const P = await B.tab();
  const open = async (q = "") => { me = "acct-1"; asked = []; answer = null; drop = false; await P.send("Page.navigate", { url: `${site}/agents/${q}` }); await P.until(`window.ready === true && location.search === ${J(q)}`, 10000); };
  const menu = async () => { await P.ev(`(document.querySelector(".sbacct-btn").click(), true)`); return P.ev(`[...document.querySelectorAll(".sbacct-menu button")].map((b) => b.textContent)`); };
  const dialog = async () => { await menu(); await P.ev(`(button(${J(ITEM)}).click(), true)`); await P.until(`!!dlg()`); };
  const look = () => P.ev(`dlg() && ({ text: dlg().innerText, off: !!button(${J(W.TITLE)})?.disabled, focus: document.activeElement?.tagName + " " + (document.activeElement?.textContent ?? ""), link: [...dlg().querySelectorAll("a")].filter((a) => a.getClientRects().length).map((a) => a.getAttribute("href") + " " + a.target), fits: dlg().getBoundingClientRect().bottom <= innerHeight && dlg().getBoundingClientRect().top >= 0 })`);
  const type = (t) => P.ev(`(() => { const i = dlg().querySelector("input"); i.value = ${J(t)}; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  const press = () => P.ev(`(button(${J(W.TITLE)}).click(), true)`);
  const says = async (text) => { try { await P.until(`dlg()?.querySelector("[role=status]")?.textContent === ${J(text)}`, 8000); return true; } catch { return false; } };
  // (this browser paired with a host: its record, the device key's database and the site keys')
  const pair = () => P.ev(`(async () => { localStorage.setItem("sb-hosts-v1", '[{"id":"h"}]'); for (const n of ["sagebrush-host-device-v1", "sagebrush-site-key-v1"]) await new Promise((r) => { const q = indexedDB.open(n); q.onsuccess = () => { q.result.close(); r(); }; }); return true; })()`);
  const paired = () => P.ev(`(async () => { const n = (await indexedDB.databases()).map((d) => d.name); return [localStorage.getItem("sb-hosts-v1") !== null, n.includes("sagebrush-host-device-v1"), n.includes("sagebrush-site-key-v1")]; })()`);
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
  ok(J(await paired()) === J([true, true, true]) && (await P.ev(`T.left === T.stayed && T.left === 5`)), "nothing of this browser's went, and the page was put back each time", await P.ev(`T`));
  asked = []; await P.ev(`(T.save = false, true)`); await press();
  ok(await says(W.EDITS) && !asked.length, "edits that aren't saved: the site isn't asked");
  await P.ev(`(T.save = true)`);

  // ---- deleted
  answer = null; await P.ev(`(window.before = true)`); await press();
  ok(await says(W.DONE), "deleted: says so");
  ok(J(await paired()) === J([false, false, false]) && (await P.ev(`window.before === true && !button("Cancel") && document.activeElement === button("Done")`)), "this browser forgot its hosts and keys, and the page waits to be read", await paired());
  await shot("delete-done");
  await P.ev(`(button("Done").click(), true)`);
  await P.until(`window.ready === true && !window.before && !!document.querySelector("a.sbacct-in")`, 10000);
  ok(true, "Done: the page loads again, signed out");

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
