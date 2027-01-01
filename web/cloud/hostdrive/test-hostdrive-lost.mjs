// ci: web-sync.13 order=145 chrome
// A host's folder saved in Cloud, and everything lost but the recovery code, end to end (keys-kit.mjs):
//   - no host in the account's list, the only one gone, and the only browser: the copy has its place, and its files are there;
//   - a removal of the others that an earlier page sent without the copies' keys, cut there, and that browser gone too: "Look and copy…" shows the copy, each file as
//     it was, and puts it back on another host; nothing is sealed or kept as seen by that;
//   - one whose HEAD doesn't say whose it is, as an older host left it, opens by the person's word too.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/hostdrive/test-hostdrive-lost.mjs
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stage } from "./keys-kit.mjs";

const J = JSON.stringify;
const ALONE = "a9f2a9f2-0013-4a9f-8a9f-a9f2a9f2a913";
await stage([ALONE, ALONE, ALONE, ALONE], async ({ ok, sleep, BYTES, db, store, browsers, hosts, host, signedIn, load, tab, MFK, DLG, text, button, press, has, title, type, saved, sheet, place, line, there, menu, download, pair, copies, keyed, save }) => {
  /** what is asked and said after the others are removed, to its end: the code stays the one there is */
  const through = async (P) => { for (const end = Date.now() + 90000; Date.now() < end; await sleep(200)) { const at = await P.ev(`(() => { const d = ${MFK}; if (!d) return "over"; for (const l of ["Remove", "Keep my code", "Go on", "Done", "Close"]) { const b = [...d.querySelectorAll("button")].find((x) => x.textContent === l && !x.disabled); if (b) { b.click(); return l; } } return ""; })()`); if (at === "over") return; } throw new Error(`the dialogs don't end: ${J(await text(P))}`); };
  // ---- an account whose list of hosts is empty: its only one forgotten, that and the only browser gone; the recovery code
  const e = await tab(0), codeE = await sheet(e);
  await saved(e);
  const LONE = await host("only box", { "proj/data.bin": BYTES, "proj/a/b/deep.txt": "deep\n" });
  await pair(e, 0, LONE);
  await signedIn(0, 0);
  await save(e, LONE);
  ok(await has(e, "Your other browsers and your recovery code open this copy too.", DLG), "saved with the account's keys, the only host there is", await text(e, DLG));
  await e.ev(`(${DLG}.close(), document.querySelector("#sb-hosts-btn").click(), true)`);
  const FORGET = `document.querySelector('dialog[open] [data-id="${LONE.id}"] .sb-forget')`;
  await e.until(`!!${FORGET}`, 20000);
  await e.ev(`(${FORGET}.click(), true)`);
  await e.until(`!${FORGET}`, 30000);
  // (the list as the account's browsers share it, written without that host)
  await sleep(2500);
  await LONE.gone();
  await browsers[0].close();
  const f = await tab(1);
  await title(f, "Approve this browser");
  await signedIn(1, 0);
  await press(f, "Use my recovery code");
  await title(f, "Use my recovery code");
  await type(f, codeE);
  await press(f, "Go on");
  await has(f, "Your recovery code still works"); await press(f, "Go on");
  await title(f, "Your other browsers"); await has(f, "I still have all of these", MFK);
  await f.ev(`(${MFK}.querySelectorAll("input[type=checkbox]").forEach((x) => { x.checked = true; }), true)`); await press(f, "Remove the ticked ones");
  await title(f, "Make a new recovery code?", 60000); await through(f);
  await saved(f);
  const listed = await f.ev(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]")`);
  ok((await there(f, LONE.id)) && listed.length === 0, "no host in the account's list, and none here: with the recovery code its saved copy has a place in Files", { line: await line(f, LONE.id), listed });
  ok((await download(f, 1, LONE.id, "/proj/data.bin")).equals(BYTES) && (await download(f, 1, LONE.id, "/proj/a/b/deep.txt")).toString() === "deep\n", "…each file byte for byte");
  // ---- every browser gone again, and the next one's removal without the volumes' keys, as an earlier page sent it, and cut there; what's left is the code
  const V3 = (await copies()).find((x) => x.host === LONE.id).volume, HEAD3 = `vols/${V3}/HEAD`, recover = async (P, i, cut) => {
    await title(P, "Approve this browser"); await signedIn(i, 0); await press(P, "Use my recovery code"); await title(P, "Use my recovery code"); await type(P, codeE); await press(P, "Go on");
    // (a removal that a lost browser began: the page asks first whether there is a browser that can finish it)
    if (cut) { await title(P, "Removing a browser wasn't finished"); await press(P, "I have none"); }
    await has(P, "Your recovery code still works"); await press(P, "Go on"); await title(P, "Your other browsers"); await has(P, "I still have all of these", MFK);
    await P.ev(`(${MFK}.querySelectorAll("input[type=checkbox]").forEach((x) => { x.checked = true; }), true)`);
  };
  await f.ev(`(${MFK}?.close(), true)`); await browsers[1].close();
  const g = await tab(2); await recover(g, 2);
  await g.ev(`(() => { const f = window.fetch; let dead = false; window.fetch = async (u, o) => { if (dead) return new Promise(() => {}); if ((o?.method ?? "GET") === "POST" && String(u?.url ?? u).includes("/e2e/chain")) { dead = true; const b = JSON.parse(o.body); window.__carried = b.volume_keys?.length ?? 0; delete b.volume_keys; const r = await f(u, { ...o, body: JSON.stringify(b) }); window.__cut = r.status; return new Promise(() => {}); } return f(u, o); }; return true; })()`);
  await press(g, "Remove the ticked ones"); await g.until(`!!window.__cut`, 30000); const [cut, carried] = await g.ev(`[window.__cut, window.__carried]`); await browsers[2].close();
  const k = await tab(3), before = (await db.prepare("SELECT * FROM e2e_volume_keys WHERE vid = ?1").bind(V3).all().catch(() => ({ results: [] }))).results.length;
  await recover(k, 3, true); await press(k, "Remove the ticked ones");
  await through(k);
  const waits = await k.until(`/Look and copy/.test((${place(LONE.id)})?.innerText ?? "")`, 40000).then(() => true, () => false);
  ok(cut < 300 && carried > 0 && waits, "(the keys go with a removal now) one that went without them and was cut there, its browser gone, the kit alone: the copy's line says how it can still be looked at", [cut, carried, await line(k, LONE.id)]);
  const rows = async () => J((await keyed(k)).filter((v) => v.vid === V3)), was = await rows(), sent0 = await k.ev(`window.__asked.length`);
  await menu(k, place(LONE.id), "Look and copy…");
  ok(await has(k, "may have changed this copy", DLG), "it's asked first: whoever was removed may have changed it", await text(k, DLG));
  await press(k, "Look and copy", DLG);
  ok(await k.until(`/read only copy.*may have changed it/.test((${place(LONE.id)})?.innerText ?? "") && !${DLG}`, 30000).then(() => true, () => false), "the person's word shows it, and its line goes on saying so", [await line(k, LONE.id), await text(k, DLG)]);
  ok((await download(k, 3, LONE.id, "/proj/data.bin")).equals(BYTES) && (await download(k, 3, LONE.id, "/proj/a/b/deep.txt")).toString() === "deep\n", "…each file byte for byte");
  const H4 = await host("next box", { "x.txt": "x\n" });
  await pair(k, 3, H4); await there(k, LONE.id); await menu(k, place(LONE.id), "Look and copy…"); await press(k, "Look and copy", DLG);
  await menu(k, place(LONE.id), "Saved in Cloud…"); await press(k, "Restore…", DLG);
  ok(await has(k, "look at what you save before you use it", DLG), "Restore says it too", await text(k, DLG));
  await k.until(`${DLG}?.querySelector("input")?.value === "~/proj"`, 15000).catch(() => {}); await press(k, "Restore", DLG);
  const sum = (b) => createHash("sha256").update(b).digest("hex"), at4 = (p) => sum(readFileSync(join(H4.home, "proj", ...p.split("/"))));
  ok((await has(k, "Restored to ~/proj: 2 files.", DLG)) && at4("data.bin") === sum(BYTES) && at4("a/b/deep.txt") === sum("deep\n"), "put back on another host, each file with its sum", await text(k, DLG));
  const put4 = (await k.ev(`window.__asked`)).filter((x) => /^(PUT|POST|DELETE) .*volume-key/.test(x) && x.includes(V3));
  ok(J(await rows()) === J(was) && !put4.length, "nothing was sealed by that: the copy goes on waiting for a browser that opened it", [was, await rows(), put4, before, sent0]);
  // (its HEAD without the host's own word, as an older host leaves it)
  { const h3 = JSON.parse(await (await store.get(HEAD3)).text()); delete h3.about; await store.put(HEAD3, J(h3)); await load(k, 3); await there(k, LONE.id); await menu(k, place(LONE.id), "Look and copy…"); await press(k, "Look and copy", DLG);
    ok(await k.until(`/older version of Sagebrush/.test((${place(LONE.id)})?.innerText ?? "")`, 30000).then(() => true, () => false), "one that doesn't say whose it is: why it isn't shown, and the way", await line(k, LONE.id));
    await k.until(`!${DLG}`, 15000).catch(() => {}); await menu(k, place(LONE.id), "Look and copy…"); await press(k, "Open this copy", DLG); await k.until(`/read only copy/.test((${place(LONE.id)})?.innerText ?? "")`, 30000).catch(() => {});
    ok((await download(k, 3, LONE.id, "/data.bin")).equals(BYTES) && (await download(k, 3, LONE.id, "/a/b/deep.txt")).toString() === "deep\n", "…the person's word opens it, from its own top, each file byte for byte", await line(k, LONE.id)); }
  return [e, f, g, k];
});
