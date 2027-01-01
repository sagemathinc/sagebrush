// ci: web-sync.5 order=23 chrome
// The Sync panel (web/workspace/sync-e2e-panel.ts) once this browser came in with the recovery code, in headless Chromium, over
// keys and a relay made up here:
//   - which of the account's other devices stay is asked; the ticked ones are removed, and what is kept can still open everything;
//   - none is ticked and no button highlighted; where one of them may have to finish an earlier removal, that is said;
//   - a removal that fails, or wants a sign-in first, is said to be not done, and can be tried again;
//   - whom the account's computers let in: this page can't ask them, so each is named with what to run there;
//   - then the relay tokens and keys that the account still has, after a Remove… in the list too;
//   - "Delete my synced data…" where the server wants the sign-in confirmed first: nothing is deleted, and where to confirm it;
//   - with nothing to ask there is no dialog, and one that is open goes with the panel.
// (The panel against the real server: test-sync-e2e-panel.mjs.)
//   CHROME=google-chrome node web/workspace/test-panel-recovery-end.mjs
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { browser } from "../agents/a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 600) : "")); if (!c) failures++; };
const dir = mkdtempSync(join(tmpdir(), "sb-panel-end-")), entry = join(dir, "entry.ts");
writeFileSync(entry, `export { e2eSection } from ${J(join(here, "sync-e2e-panel.ts"))}; export { accountHash } from ${J(join(here, "../sync-protocol/protocol.ts"))}; export { hostRecords } from ${J(join(here, "hostlink/hosts.ts"))}; export { Workspace, syncSection, SyncClient, SYNC_E2E_HOOK } from ${J(join(here, "index.ts"))};`);
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><div id="box"></div><script type="module">import * as m from "/s.js";
const T = (id, created) => ({ id, label: "Token " + id, created, last_used: null, last_host: null, revoked: null });
window.S = null; window.m_hosts = m.hostRecords;
window.begin = async (o = {}) => {
  S?.section?.dispose(); for (const d of document.querySelectorAll("dialog")) d.remove();
  window.S = { can: true, yes: true, confirmed: "", say: [], asked: [], gone: [], others: ["Lost", "Desk"], unfinished: 0, fail: [], tokens: [T("t1", 1000)], keys: [], relay: true, here: false, ...o };
  const device = {
    device: { id: "me" }, recoveryUnconfirmed: false, recoverySaved: true, resumeEnrollments: async () => [], heldEnrollments: async () => [], waitingEnrollments: async () => [],
    devices: async (o) => [{ current: true, at: 1, device: { id: "me", name: "Here", kind: "browser" } }, ...S.others.map((name) => ({ current: false, at: 1, device: { id: name, name, kind: "browser", by: S.by?.[name] ?? null } })), ...(o?.removed ? S.gone : [])],
    goes: async (id) => { S.asked.push("remove " + id); const code = S.fail.shift(); if (code) throw Object.assign(new Error(code), { code }); S.others = S.others.filter((x) => x !== id); S.gone.push({ current: false, at: 1, device: { id, name: id, kind: "browser", by: null } }); },
    codeMadeBy: () => null, codeKnownTo: () => [],
  };
  const chunk = { removeBrowser: (k, id) => k.goes(id), DeviceKeys: { load: async () => (S.here ? device : null), recover: async () => { S.here = true; return device; } }, openAll: async () => {}, sealAgain: async () => ({ left: 0 }), unfinished: async () => { if (S.unfinished === "?") throw new Error("offline"); return Array(S.unfinished); } };
  const hash = await m.accountHash("a");
  S.section = m.e2eSection(document.getElementById("box"), { chain: async () => ({ status: 200, entries: ["x"] }), chunk: async () => chunk, hash: async () => hash, sync: () => ({ on: false, used: false }), offer: () => true, enable: async () => {}, reason: () => undefined, reconcile() {}, confirm: (t) => { S.confirmed = t; return S.yes; }, prompt: (_, v) => v });
  await S.section.refresh();
};
window.fetch = async (u, i) => {
  if (u === "/api/share/me") return Response.json({ account_id: "a", sign_out_others: S.can });
  if (u === "/auth/logout-others") { S.asked.push("out " + JSON.parse(i.body).account); const [status, v] = S.say.shift() ?? [200, { ended: "others" }]; return Response.json(v, { status }); }
  if (!S.relay || !String(u).startsWith("/api/relay/v1/")) return new Response("", { status: 404 });
  const path = u.slice(14); if (i.body) { S.asked.push(path + " " + JSON.parse(i.body).id); return Response.json({ ok: true }); }
  return Response.json(path === "keys" ? { account: "a", keys: S.keys } : { tokens: S.tokens });
};
// (the whole section, as the Storage panel has it: the server's answers to a deletion are \`say\`)
window.synced = async (say) => {
  m.SYNC_E2E_HOOK.client = (w, o) => new m.SyncClient(w, o);
  const w = await m.Workspace.open({ name: "ws-del", mainName: "main-del" }), hash = await m.accountHash("a"), box = document.getElementById("box");
  window.D = { posts: [], section: null }; box.replaceChildren();
  const f = async (u, i = {}) => {
    u = String(u).replace(location.origin, "");
    if (u === "/api/share/me") return Response.json({ account_id: "a" });
    if (u === "/api/sync/v1/status") return Response.json({ available: true, state: "active", generation: 3, account: hash, limit_bytes: null, used_bytes: null });
    if (i.method === "POST") { D.posts.push(u); const [status, v] = say.shift(); return Response.json(v, { status }); }
    return new Response("{}", { status: 404 });
  };
  D.section = m.syncSection(w, box, { say() {}, fail() {}, usage: () => w.usage(), confirm: () => true, prompt: () => "delete" }, { fetch: f });
};
window.dlg = () => [...document.querySelectorAll("dialog[open]")].at(-1);
window.press = (l, at = dlg()) => { const b = [...at.querySelectorAll("button")].find((b) => b.textContent.startsWith(l)); if (!b) throw new Error("no " + l + " in " + at.innerText); b.click(); };
window.ready = true;</script>`;
const server = createServer((q, r) => (q.url === "/s.js" ? r.writeHead(200, { "content-type": "text/javascript" }).end(js) : q.url === "/" ? r.writeHead(200, { "content-type": "text/html" }).end(html) : r.writeHead(404).end()));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const B = await browser();
try {
  const P = await B.tab();
  await P.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  await P.until(`window.ready === true`, 10000);
  const has = (t) => P.until(`(dlg()?.innerText ?? "").includes(${J(t)})`, 10000), gone = () => P.until(`!dlg()`, 10000);
  const press = (l) => P.ev(`(press(${J(l)}), true)`), text = () => P.ev(`dlg()?.innerText ?? ""`), box = () => P.ev(`document.getElementById("box").innerText`), asked = () => P.ev(`S.asked.join()`);
  const tick = (...l) => P.ev(`(${J(l)}.forEach((i) => { dlg().querySelectorAll("input[type=checkbox]")[i].checked = true; }), true)`);
  const ticks = () => P.ev(`[...dlg().querySelectorAll("input[type=checkbox]")].map((t) => t.checked).join()`);
  /** this browser in, with the recovery code */
  const recover = async (o) => {
    await P.ev(`begin(${J(o ?? {})}).then(() => true)`);
    await P.ev(`(press("Use your recovery code", document.getElementById("box")), true)`); await has("Enter your recovery code"); await has("but not your computers: to get back into those, make a new link on each");
    await P.ev(`(() => { const i = dlg().querySelector("input,textarea"); i.value = "code"; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`); await press("Set up this browser");
  };
  const OTHERS = "Your other devices", RELAY = "Relay tokens and keys";

  await recover(); await has(OTHERS);
  const first = await text(), on = await ticks();
  const lit = await P.ev(`dlg().querySelectorAll("button.primary").length`);
  await press("Remove the ticked ones"); await has("Tick the ones to remove first"); await tick(0); await press("Remove the ticked ones"); await has(RELAY);
  const relay = await text(), did = await asked(); await press("Remove"); const warns = await text(); await press("Remove it"); await has("Removed"); await press("Done"); await has("These can still open your files"); await press("Go on"); await gone(); await P.until(`document.getElementById("box").innerText.includes("Removed “Lost”")`, 10000);
  ok(/Lost/.test(first) && /Desk/.test(first) && on === "false,false" && lit === 0 && /Which of these do you no longer have/.test(first) && did === "remove Lost,out a" && /Your other browsers are signed out/.test(await box()), "in with the recovery code: which other devices stay is asked, none ticked and no button highlighted; only the one ticked is removed", [first, on, lit, did]);
  ok(/Token t1/.test(relay) && /won't hear any more that the browser was removed/.test(warns) && (await asked()) === "remove Lost,out a,tokens/revoke t1" && /Make a new code/.test(await box()), "…then the relay tokens and keys that are left, and in the panel a new code is offered", [relay, warns, await asked(), await box()]);

  await recover(); await has(OTHERS); await press("I still have all of these"); await has(RELAY); const kept = await text(); await press("Done"); await has("These can still open your files"); const stay = await text(); await press("Go on"); await gone();
  ok((await asked()) === "" && /Lost[^]*Desk/.test(stay) && /Token t1/.test(kept) && !/Removed/.test(await box()), "all kept: nothing is removed, and the tokens and keys are listed all the same", [await asked(), kept]);

  for (const unfinished of [1, "?"]) {
    await recover({ unfinished }); await has(OTHERS); const said = await text(), none = await ticks(); await press("I still have all of these"); await has(RELAY);
    ok(none === "false,false" && /may have to finish removing another/.test(said) && (await asked()) === "", `an earlier removal ${unfinished === 1 ? "isn't finished" : "can't be looked up"}: that is said`, [none, said]);
    await press("Done"); await press("Go on"); await gone();
  }

  await recover({ fail: ["server", "fresh_auth_required"] }); await has(OTHERS); await tick(0, 1); await press("Remove the ticked ones"); await has("aren't removed yet"); const no = await text();
  await press("Remove the ticked ones"); await has("signing in again"); const href = await P.ev(`dlg().querySelector("a")?.getAttribute("href")`); await press("Remove the ticked ones"); await has(RELAY); await press("Done"); await gone();
  ok(!/Removed “/.test(no) && /reauth=1/.test(href) && (await asked()) === "remove Lost,remove Lost,remove Lost,remove Desk,out a", "a removal that fails, then one that wants a sign-in: said so each time, and done on another try", [no, href, await asked()]);

  await recover({ by: { Desk: "Lost" } }); await has("let in by “Lost”"); await tick(0); await press("Remove the ticked ones"); await has("“Desk” was let in by one that you're removing"); const none = [await asked(), await ticks()];
  await press("Remove the ticked ones"); await has(RELAY); await press("Done"); await has("These can still open your files"); await press("Go on"); await gone();
  ok(J(none) === J(["", "true,false"]) && (await asked()) === "remove Lost,out a", "a device that the lost one let in: asked about before anything is removed, never ticked by itself, and kept if the person says so again", none);

  await recover({ others: [], tokens: [] }); await P.until(`document.getElementById("box").innerText.includes("bin/current pair on it")`, 10000); await new Promise((r) => setTimeout(r, 300));
  ok(!(await P.ev(`!!dlg()`)) && /This browser is set up/.test(await box()), "no other device, and no token or key: nothing is asked; how to get back into a computer is said");
  await recover({ relay: false }); await has(OTHERS); await press("I still have all of these"); await has("These can still open your files"); await press("Go on"); await gone(); ok(true, "a site without a relay: only the devices are asked about");

  // (the account's other sign-ins, which don't end at once, or can't here)
  await recover({ say: [[401, { error: "fresh_auth_required" }], [200, { ended: "others" }]] }); await has(OTHERS); const says = await text(); await tick(0, 1); await press("Remove the ticked ones"); await has(RELAY); await press("Done"); await gone(); await P.until(`document.getElementById("box").innerText.includes("still signed in to your account")`, 10000);
  const owed = await P.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sagebrush-end-sign-ins")).length`); await P.ev(`(press("Sign them out", document.getElementById("box")), true)`); await P.until(`document.getElementById("box").innerText.includes("Your other browsers are signed out")`, 10000);
  ok(/all of them are signed out/.test(says) && owed === 1 && (await P.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sagebrush-end-sign-ins")).length`)) === 0, "the other sign-ins don't end at once: said, written down, and done by its button", [says, owed]);
  await recover({ can: false }); await has(OTHERS); await tick(0, 1); await press("Remove the ticked ones"); await has(RELAY); await press("Done"); await gone(); await P.until(`document.getElementById("box").innerText.includes("can't end sign-ins from here")`, 10000); ok((await asked()) === "remove Lost,remove Desk", "a site that can't end them: said, and not asked", await asked());

  await P.ev(`begin({ here: true, by: { Desk: "Lost" } }).then(() => true)`); await P.until(`[...document.querySelectorAll("#box button")].some((b) => b.textContent.startsWith("Remove"))`, 10000);
  await P.ev(`(press("Remove", document.getElementById("box")), true)`); await has(RELAY); const named = await text(); await press("Done"); await gone(); await P.until(`document.getElementById("box").innerText.includes("Removed “Lost”")`, 10000);
  ok(/Whoever had “Lost”/.test(named) && (await asked()) === "remove Lost,out a" && /up to 15 minutes/.test(await box()) && /“Desk” was let in by it, and can still open your files/.test(await box()), "Remove… in the list: the tokens and keys are asked about too, once it's removed", [named, await asked()]);

  // (the account's computers, which this page has no connection to: named, with what to run there, before the tokens)
  await P.ev(`(localStorage.setItem("sb-hosts-v1", JSON.stringify([{ id: "a".repeat(26), name: "lab", key: "A".repeat(43), port: 8123, paired: 1 }])), begin({ here: true }).then(() => true))`); await P.until(`[...document.querySelectorAll("#box button")].some((b) => b.textContent.startsWith("Remove"))`, 10000);
  const known = await P.ev(`m_hosts().length`); await P.ev(`(press("Remove", document.getElementById("box")), true)`); await has("Browsers at your computers"); const there = await text(); await press("Done"); await has(RELAY); await press("Done"); await gone();
  ok(known === 1 && /lab\s+Off, or not connected to this page\. It will learn of the removal/.test(there) && /browsers remove CODE/.test(there) && !/Removed there/.test(there), "a computer of the account: named with what to run there, and not said to have let go of it", [known, there]);
  await P.ev(`(localStorage.removeItem("sb-hosts-v1"), true)`);

  const question = await P.ev(`S.confirmed`), remove = async (o) => { await P.ev(`begin(${J({ here: true, ...o })}).then(() => true)`); await P.until(`[...document.querySelectorAll("#box button")].some((b) => b.textContent.startsWith("Remove"))`, 10000); await P.ev(`(press("Remove", document.getElementById("box")), true)`); await P.until(`S.confirmed !== ""`, 10000); return P.ev(`S.confirmed`); };
  const cant = await remove({ can: false, yes: false }), refused = await remove({ yes: false }); await new Promise((r) => setTimeout(r, 200));
  ok(/All your other browsers are signed out: sign in there again to go on/.test(question) && /All your other/.test(refused) && !/signed out/.test(cant) && (await asked()) === "", "…and before it, that the other browsers are signed out, where the site can do that; a No removes nothing", [question, cant, refused, await asked()]);

  await P.ev(`(S.section.dispose(), synced([[401, { error: "fresh_auth_required", max_age_ms: 900000, reauth: "/auth/login?reauth=1" }], [202, { state: "none" }]]).then(() => true))`);
  const canDelete = `[...document.querySelectorAll("#box button")].some((b) => b.textContent.startsWith("Delete my synced"))`, del = async () => { await P.until(canDelete, 10000); await P.ev(`(press("Delete my synced", document.getElementById("box")), true)`); };
  await del(); await P.until(`document.getElementById("box").innerText.includes("Nothing was deleted yet: confirm it's you, then delete again.")`, 10000);
  const link = await P.ev(`[...document.querySelectorAll("#box a")].filter((a) => a.textContent === "Confirm it's you").map((a) => a.getAttribute("href") + " " + a.target).join()`);
  await del(); await P.until(`document.getElementById("box").innerText.includes("There's no synced data to delete")`, 10000);
  ok(link === "/auth/login?reauth=1&return=%2F _blank" && !/Confirm it's you/.test(await box()) && (await P.ev(`D.posts.join()`)) === "/api/sync/v1/delete,/api/sync/v1/delete", "deleting the synced data wants the sign-in confirmed first: said, with where to; and pressed again it's sent again", link);
  await P.ev(`(D.section.dispose(), true)`);

  await recover(); await has(OTHERS); await P.ev(`(S.section.dispose(), true)`); await gone(); ok((await asked()) === "", "the panel gone: its question goes with it, and nothing is removed");
} catch (e) { ok(false, "the test ran to its end: " + (e?.stack ?? e)); } finally { await B.close?.(); server.close(); }
console.log(failures ? `panel-recovery-end: ${failures} of ${count} failed` : `panel-recovery-end: all ${count} passed`);
process.exit(failures ? 1 : 0);
