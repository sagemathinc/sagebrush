// ci: web-sync.13 order=44 chrome
// A host's folder saved in Cloud, opened with the account's keys (web/workspace/hostlink/copy-keys.ts), end to end: the
// built Agents page in browsers of their own (headless Chromiums) against the site's Worker, its key chain and the store's
// Worker in Miniflare, and assembled hosts (host/test/drive-page-host.mjs):
//   - saved from a browser signed in long ago: the dialog says who opens the copy, and after a sign-in the recovery code does;
//   - a second browser of the account's, never paired with the host: the copy is a place in its Files, a file is there byte
//     for byte, and goes on under the host's new name and with what's saved later; removed: nothing there opens any more;
//   - the host gone, and every browser: a new one with the recovery code reads it, and puts it back on another host;
//   - an older version of the copy handed out again, and another host's copy under this one's name: not opened, and said;
//   - deleted: nothing of its keys is left; saved again, a removed browser gets nothing of that either;
//   - an account without a key chain: as before, with a word that there is no recovery code, and no key is sent.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/hostdrive/test-hostdrive-keys.mjs
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stage } from "./keys-kit.mjs";

const J = JSON.stringify;
const A = "a9f2a9f2-0011-4a9f-8a9f-a9f2a9f2a911", PLAIN = "a9f2a9f2-0012-4a9f-8a9f-a9f2a9f2a912", SECRET = "a line only the person has";
await stage([A, A, A, PLAIN], async ({ ok, sleep, BYTES, h, db, store, browsers, origins, hosts, host, signedIn, load, tab, MFK, DLG, text, button, press, has, title, type, saved, sheet, place, row, line, there, find, menu, download, pair, api, copies, keyed, status, save }) => {
  // ---- the first browser: My files, a host, its folder saved; the person signed in long ago
  const a = await tab(0), code = await sheet(a);
  await saved(a);
  const H1 = await host("lab box", { "proj/notes.txt": SECRET + "\n", "proj/data.bin": BYTES, "other.txt": "not saved\n" });
  await pair(a, 0, H1);
  await signedIn(0, 3_600_000);
  await save(a, H1);
  ok(await has(a, "Only browsers paired with that computer open this copy yet, not your recovery code.", DLG) && (await keyed(a)).length === 0, "saved, the sign-in an hour old: it's said that the recovery code doesn't open the copy yet", await text(a, DLG));
  ok(await a.until(`/saved, but your recovery code can't open it yet/.test((${place(H1.id)})?.innerText ?? "")`, 10000).then(() => true, () => false), "…on the host's line in Files too", await line(a, H1.id));
  await press(a, "Sign in again", DLG);
  await a.until(`!!window.__opened`, 10000);
  await signedIn(0, 0);
  await a.ev(`(window.dispatchEvent(new Event("focus")), true)`);
  ok(await has(a, "Your other browsers and your recovery code open this copy too.", DLG) && /reauth=1/.test(await a.ev(`window.__opened`)), "signed in again: they do", await text(a, DLG));
  const V1 = (await copies()).find((c) => c.host === H1.id).volume, sealed = await keyed(a);
  ok(sealed.length === 1 && sealed[0].vid === V1, "one more key under the account's chain: that copy's", sealed);
  {
    // (what the site has of it: the row, and HEAD)
    const rows = J(await api(a, `/api/sync/v1/e2e/volume-key/${V1}`)), head = await (await store.get(`vols/${V1}/HEAD`)).text(), password = JSON.parse(readFileSync(join(H1.home, ".sagebrush-host", "drive", "drive.json"), "utf8")), pw = password.data?.drive?.password ?? password.drive?.password;
    ok(typeof pw === "string" && pw.length === 43 && ![rows, head].some((x) => x.includes(pw) || x.includes(Buffer.from(pw, "base64url").toString("base64").slice(0, 40))) && !/lab box|proj|home/.test(head) && typeof JSON.parse(head).about === "string", "the site has neither the password nor the host's name or a folder's", head.slice(0, 300));
  }
  await a.ev(`(${DLG}.close(), true)`);

  // ---- a second browser, never paired with it
  const b = await tab(1);
  await title(b, "Approve this browser");
  ok(!(await line(b, H1.id)), "(a browser that isn't the account's yet: no such place)");
  await title(a, "Is this you?");
  await press(a, "Show code");
  await b.until(`!!${MFK}?.querySelector(".mfk-digits")`, 30000);
  await has(a, "Type the six digits");
  await type(a, await b.ev(`${MFK}.querySelector(".mfk-digits").textContent.replace(/\\D/g, "")`));
  await press(a, "Go on");
  await has(a, "They match");
  await press(b, "They match");
  await press(a, "Done");
  await saved(b);
  ok(await b.until(`/^\\W*lab box\\s+saved in Cloud/.test((${place(H1.id)})?.innerText ?? "")`, 30000).then(() => true, () => false), "approved, it has the host itself in its Files, as the first one has it: the account's hosts are its hosts", await line(b, H1.id));
  ok((await download(b, 1, H1.id, "/proj/data.bin")).equals(BYTES), "a file there is what's on the host, byte for byte");
  ok(await find(b, H1.id, "/proj/notes.txt") && (await find(b, H1.id, "/other.txt")), "and what isn't saved is there too");
  // (another name, and something new in the folder)
  await H1.call({ fn: "name", name: "lab two" });
  await H1.call({ fn: "write", path: "proj/later.txt", bytes: Buffer.from("saved later\n").toString("base64") });
  await status(H1, (s) => s.state === "saved" && s.saved.files === 3);
  await load(b, 1);
  await saved(b);
  ok(await b.until(`/lab box\\s+saved in Cloud/.test((${place(H1.id)})?.innerText ?? "")`, 30000).then(() => true, () => false) && (await download(b, 1, H1.id, "/proj/later.txt")).toString() === "saved later\n", "the host names itself anew and its folder changes: what's new is there after a reload, the host under the name it was paired by", await line(b, H1.id));

  // (one saved from there, which the first browser hasn't met yet)
  const H0 = await host("other box", { "proj/own.txt": "saved from the second browser\n" });
  await pair(b, 1, H0);
  await signedIn(1, 0);
  await save(b, H0);
  await has(b, "Your other browsers and your recovery code open this copy too.", DLG);
  const V0 = (await copies()).find((c) => c.host === H0.id).volume;

  // ---- that browser removed: it opens nothing any more; the first one still does
  await signedIn(0, 0);
  await a.ev(`(document.querySelector("#acctslot .sbacct-btn").click(), [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((x) => x.textContent.startsWith("Browsers and recovery")).click(), true)`);
  await title(a, "Your browsers");
  await press(a, "Remove");
  await a.until(`/^Remove “/.test(${MFK}?.querySelector("h3")?.textContent ?? "")`, 20000);
  await press(a, "Remove");
  const epochs = async () => (await keyed(a)).filter((v) => v.vid === V1 || v.vid === V0).map((v) => v.epoch).join();
  for (let n = 0; n < 300 && (await epochs()) !== "1,1"; n++) await sleep(100);
  ok((await epochs()) === "1,1", "a browser removed: what opens the copies is sealed again, for those that stay, also of one saved from the browser that's removed", await keyed(a));
  await load(b, 1);
  await title(b, "Approve this browser").catch(() => {});
  await sleep(1500);
  ok((await line(b, H1.id)) === null, "removed: the copy's place is gone there", await line(b, H1.id));
  // (its session is still good, so what the site has it can ask for: nothing there opens with the keys it had)
  const opened = await b.ev(`(async () => { const m = await import("/sagebrush-e2e.js"); try { const d = await m.DeviceKeys.load(${J((await api(b, "/api/sync/v1/e2e/chain?from=0")).account)}); const k = new m.VolumeKeys(d, undefined, m.HOST_VOLUME_ID); return (await k.open(${J(V1)})).current; } catch (e) { return String(e.code ?? e.why ?? e); } })()`);
  ok(typeof opened === "string", "…and its keys open nothing that is sealed now", opened);

  // (the host signs for its access: what the removed browser may have kept of its grant opens nothing by itself, so it goes on saving)
  await H1.call({ fn: "write", path: "proj/more.txt", bytes: Buffer.from("more\n").toString("base64") });
  await status(H1, (s) => s.state === "saved" && s.saved.files === 4);
  await a.ev(`(${MFK}?.close(), true)`);
  await load(a, 0);
  await saved(a);
  await there(a, H1.id);
  await menu(a, place(H1.id), "Saved in Cloud…");
  ok(await has(a, "~/proj: saved in Cloud", DLG) && !(await text(a, DLG)).includes("Saving stopped") && (await copies()).find((c) => c.host === H1.id).volume === V1, "a host that signs goes on saving after a browser was removed, into the same copy", await text(a, DLG));

  // ---- a host that stops and every browser lost: the recovery code
  const at1 = await (await store.get(`vols/${V1}/HEAD`)).arrayBuffer();
  await H1.call({ fn: "write", path: "proj/last.txt", bytes: Buffer.from("the last save\n").toString("base64") });
  await status(H1, (s) => s.state === "saved" && s.saved.files === 5);
  await H1.gone();
  await browsers[0].close(); await browsers[1].close();
  const c = await tab(2);
  await title(c, "Approve this browser");
  await press(c, "Use my recovery code");
  await title(c, "Use my recovery code");
  await signedIn(2, 0);
  await type(c, code);
  await press(c, "Go on");
  await has(c, "Your recovery code still works");
  await sleep(1500);
  ok((await line(c, H1.id)) === null, "in with the recovery code: nothing opens till it's said which other browsers stay", await line(c, H1.id));
  await press(c, "Go on");
  await title(c, "Your other browsers"); await has(c, "I still have all of these", MFK);
  await c.ev(`(${MFK}.querySelectorAll("input[type=checkbox]").forEach((x) => { x.checked = true; }), true)`); await press(c, "Remove the ticked ones");
  await title(c, "Make a new recovery code?", 60000); await press(c, "Keep my code");
  await c.until(`!!${button(MFK, "Go on")}`, 60000);
  // (with what its hosts' list came to there, and what the page complained of)
  const why = async () => J([await text(c), await c.ev(`Object.entries(localStorage).filter(([k]) => /host/i.test(k)).map(([k, v]) => k + "=" + v.slice(0, 700))`), c.console.slice(-12), c.errors.slice(-3)]);
  const away = await text(c);
  ok(/lab box isn't connected, and still lets it in, for example on the same network.*once one of your browsers reaches it\./.test(away), "the others removed: the host that's off is named", /lab box/.test(away) ? away : await why());
  ok((await c.ev(`${MFK}.querySelector("h3").textContent`)) === "Before you go on", "…under a title of its own, not the last question's", away);
  await press(c, "Go on");
  await title(c, "Your computers").catch(async (e) => { throw new Error(`${e.message}: ${await why()}`); });
  ok(/It has “other box”, which this browser can't rely on\. This browser doesn't use it until you say so/.test(await text(c)), "a host that the removed browser added isn't used: it is asked about", await text(c));
  await press(c, "Go on");
  await has(c, "Your computers are listed again", MFK);
  ok(/Your computers are listed again: lab box\./.test(await text(c)), "…and the account's hosts are listed, with the way in at each; not the one that was forgotten with the browser that added it", await text(c));
  await press(c, "Go on");
  await c.until(`!${MFK} || !!${button(MFK, "Done")} || !!${button(MFK, "Close")}`, 60000);
  await c.ev(`(${MFK}?.close(), true)`);
  await saved(c);
  ok((await c.until(`/lab box\\s+offline · read only copy/.test((${place(H1.id)})?.innerText ?? "")`, 30000).then(() => true, () => false)), "the host and every browser lost: with the recovery code, a new browser has the copy", await line(c, H1.id));
  ok((await download(c, 2, H1.id, "/proj/data.bin")).equals(BYTES) && (await download(c, 2, H1.id, "/proj/last.txt")).toString() === "the last save\n", "…each file byte for byte, the last save's too");
  ok((await there(c, H0.id)) && (await download(c, 2, H0.id, "/proj/own.txt")).toString() === "saved from the second browser\n", "…and the other host's, saved from a browser that was removed since");
  ok((await keyed(c)).every((v) => v.epoch === 3 || v.epoch === 2) && J(await c.ev(`indexedDB.databases().then((x) => x.map((d) => d.name))`)).includes("sagebrush-host-copies-v1"), "(sealed again for the chain as it is now)", await keyed(c));

  // ---- put back on another host
  const H2 = await host("new box", { "x.txt": "x\n" });
  await pair(c, 2, H2);
  await there(c, H1.id);
  await menu(c, place(H1.id), "Saved in Cloud…");
  ok(await has(c, "lab box is off. Its saved copy is read only.", DLG), "its dialog says that the host is off", await text(c, DLG));
  await press(c, "Restore…", DLG);
  await c.until(`${DLG}?.querySelector("input")?.value === "~/proj"`, 15000).catch(() => {});
  await press(c, "Restore", DLG);
  ok(await has(c, "Restored to ~/proj: 5 files.", DLG) && readFileSync(join(H2.home, "proj", "data.bin")).equals(BYTES), "put back on another host, by a browser that never met the first one", await text(c, DLG));
  await c.ev(`(${DLG}?.close(), true)`);

  // ---- what the site may do: an older version, another host's copy
  const now = await (await store.get(`vols/${V1}/HEAD`)).arrayBuffer();
  await store.put(`vols/${V1}/HEAD`, at1);
  await load(c, 2);
  await saved(c);
  await there(c, H1.id);
  const older = await c.until(`/Cloud has an older copy than this browser has seen/.test((${place(H1.id)})?.innerText ?? "")`, 15000).then(() => true, () => false);
  ok(older, "an older version handed out as the present one: said on the copy's line, and nothing is read from it", await line(c, H1.id));
  // (the names listed before are remembered, as any place's; no file opens)
  await find(c, H1.id, "/proj/notes.txt", 5000);
  ok(await download(c, 2, H1.id, "/proj/notes.txt").then(() => false, () => true), "…no file of it can be downloaded");
  await menu(c, place(H1.id), "Open the older copy…");
  ok(await has(c, "This copy is older than the one you saw from", DLG), "its menu asks first, and says from when both are", await text(c, DLG));
  await press(c, "Open the older copy", DLG);
  ok(await c.until(`/read only copy/.test((${place(H1.id)})?.innerText ?? "") && !document.querySelector("dialog.sb-drive-dlg")`, 15000).then(() => true, () => false) && (await find(c, H1.id, "/proj/notes.txt")) && (await download(c, 2, H1.id, "/proj/notes.txt").then(() => true, () => false)), "the person's yes opens it, and its files can be downloaded", await line(c, H1.id));
  await load(c, 2);
  await saved(c);
  await there(c, H1.id);
  ok(await c.until(`/Cloud has an older copy than this browser has seen/.test((${place(H1.id)})?.innerText ?? "")`, 15000).then(() => true, () => false), "…for as long as the page is open: after a reload it's asked again", await line(c, H1.id));
  // (the same with a number made higher: what the host wrote of it is of another)
  await store.put(`vols/${V1}/HEAD`, J({ ...JSON.parse(Buffer.from(at1).toString()), generation: 99 }));
  await load(c, 2);
  await saved(c);
  await sleep(2500);
  ok(/lab box\s+offline$/.test(await line(c, H1.id)), "…nor under a higher number", await line(c, H1.id));
  await store.put(`vols/${V1}/HEAD`, now);
  const strange = "z".repeat(26);
  await db.prepare("UPDATE host_drives SET host = ?2 WHERE volume = ?1").bind(V1, strange).run();
  await load(c, 2);
  await saved(c);
  await sleep(2500);
  ok((await line(c, strange)) === null && /lab box\s+offline$/.test(await line(c, H1.id)), "the copy under another host's name: not opened", [await line(c, strange), await line(c, H1.id)]);
  await db.prepare("UPDATE host_drives SET host = ?2 WHERE volume = ?1").bind(V1, H1.id).run();
  await load(c, 2);
  ok(await there(c, H1.id) && (await find(c, H1.id, "/proj/last.txt")), "(as it was: there again)");

  // ---- saved for the new host, and the first copy to be deleted: it goes in seven days, and until then it can be kept
  await signedIn(2, 0);
  await save(c, H2);
  ok(await has(c, "Your other browsers and your recovery code open this copy too.", DLG) && (await keyed(c)).length === 3, "another host's folder saved, the sign-in a new one: the recovery code opens it at once", await text(c, DLG));
  await c.ev(`(${DLG}.close(), true)`);
  await menu(c, place(H1.id), "Saved in Cloud…");
  const shown = await line(c, H1.id);
  await press(c, "Delete the copy", DLG);
  const row1 = async () => (await db.prepare("SELECT asked, goes, press, deleting FROM host_drives WHERE volume = ?1").bind(V1).all()).results[0];
  const asks = await has(c, "The copy is deleted after 7 days, and until then you can keep it.", DLG);
  // (the dialog is drawn anew when what it shows has changed, and asks from the start then: each press is on the button that is there)
  const sure = (P) => P.until(`(() => { const it = ${button(DLG, "Delete it")}; if (it) it.click(); else ${button(DLG, "Delete the copy")}?.click(); return !!it; })()`, 30000);
  // (so here: the site's list has another size for the copy from now on)
  await c.ev(`(() => { const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); if (!r.ok || !String(u?.url ?? u).endsWith("/api/drive/v1/hosts")) return r; const v = await r.json(); for (const x of v.hosts) if (x.host === ${J(H1.id)}) x.bytes = (x.bytes ?? 0) + 1000; return new Response(JSON.stringify(v), { status: 200, headers: r.headers }); }; return true; })()`);
  await press(c, "Delete it", DLG);
  ok((await has(c, "This browser was added", DLG)) && (await row1())?.goes === null, "this browser came in by the recovery code just now: it can't delete the copy for its first seven days", [await row1(), await text(c, DLG)]);
  const anew = await c.until(`!!${button(DLG, "Delete the copy")}`, 30000).then(() => true, () => false);
  ok(anew && (await text(c, DLG)).includes("This browser was added") && !(await c.ev(`!!${button(DLG, "Delete it")}`)) && (await row1())?.goes === null, "the dialog was drawn anew as it was pressed: what the site said stands there, and it asks from the start before it deletes", await text(c, DLG));
  const accounts = await h.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync");
  await accounts.get(accounts.idFromName("acct:" + createHash("sha256").update("sagebrush-account\n" + A).digest("hex"))).testChainAge({ ms: 8 * 86400 * 1000 });
  await sure(c);
  const goes = await has(c, "This copy will be deleted on ", DLG), r1 = await row1();
  ok(asks && goes && r1?.goes - r1?.asked === 7 * 86400 && !!r1.press && r1.deleting === null && /read only copy/.test(shown) && /read only copy/.test(await line(c, H1.id)), "asked, and signed by this browser: it goes in seven days, it's said when, and it can still be read", [r1, await text(c, DLG), await line(c, H1.id)]);
  await press(c, "Keep it", DLG);
  ok((await has(c, "The copy stays.", DLG)) && (await row1())?.goes === null, "Keep it: it stays", [await row1(), await text(c, DLG)]);
  await sure(c); await has(c, "This copy will be deleted on ", DLG);
  await c.ev(`(${DLG}.close(), true)`);
  await load(c, 2);
  await saved(c);
  await sleep(2500);
  const at2 = [await text(c, DLG), (await db.prepare("SELECT * FROM host_drives").all()).results];
  ok(/read only copy/.test(await line(c, H1.id)) && (await keyed(c)).some((v) => v.vid === V1) && (await keyed(c)).length === 3, "till its day the copy opens as before, also in a page loaded anew", [await line(c, H1.id), await keyed(c), at2]);
  const V2 = (await copies()).find((x) => x.host === H2.id).volume;
  const put = (i, v) => fetch(`${origins[i].origin}/api/sync/v1/e2e/volume-key/${v}`, { method: "PUT", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.status);
  ok((await put(2, V2)) !== 404 && (await put(2, V1)) !== 404 && (await put(3, V2)) === 404, "a key is taken for the account's own copies only, one that is to go too: not for another account's", [await put(2, V2), await put(2, V1), await put(3, V2)]);

  // ---- an account without a key chain
  // (its sign-in is an hour old, so none is begun)
  await signedIn(3, 3_600_000);
  const d = await tab(3);
  await press(d, "Not now");
  const H3 = await host("plain box", { "proj/notes.txt": "plain\n" });
  await pair(d, 3, H3);
  await save(d, H3);
  await sleep(1500);
  const said = await text(d, DLG), sent = await d.ev(`window.__asked.filter((x) => /volume-key/.test(x))`), chain = (await api(d, "/api/sync/v1/e2e/chain?from=0")).entries?.length ?? 0;
  ok(/saved in Cloud/.test(said) && /You have no recovery code/.test(said) && !/other browsers/.test(said) && sent.length === 0 && chain === 0, "an account without a key chain: saved as before, it's said that there is no recovery code, and no key is sent", { said, sent, chain });
  return [c, d];
});
