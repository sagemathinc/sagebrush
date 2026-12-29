// ci: web-sync.10 order=55 chrome
// The Agents page's Files where this browser holds the recent files of My files only (web/workspace/my-files-room.ts): the
// built page (web/dist) on two devices, as test-agents-my-files.mjs. On the second, new one: every file is listed, and
// opening folders fetches nothing; a folder's menu has Keep on this device, and its files come; the place's menu has how
// much this device holds; and no row moves for any of it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && [SHOTS=<folder>] CHROME=chromium node web/cloud/sync/test-agents-my-files-recent.mjs
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { device, deviceOrigin } from "../../workspace/cloud-devices.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const DIST = join(here, "../..", "dist");
const A = "a9f2a9f2-0002-4a9f-8a9f-a9f2a9f2a902";
let failures = 0, count = 0;
const J = JSON.stringify;
const ok = (c, msg, detail) => {
  count++;
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 700) : ""));
  if (!c) failures++;
};
if (!existsSync(join(DIST, "agents", "agents.js")) || !existsSync(join(DIST, "sagebrush-cloud.js"))) {
  console.log("FAIL web/dist has no built Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first");
  process.exit(1);
}

// (the tree's place row for this browser's files: its label and its line)
const PLACE = `(() => { const n = [...document.querySelectorAll("#side-files-body .ft-name")].find((x) => x.textContent === "My files" || x.textContent === "This browser"); const row = n?.closest(".ft-row"); return n ? { label: n.textContent, line: row?.querySelector(".ft-status")?.textContent ?? row?.querySelector(".ft-dot")?.title ?? "", icon: !!row?.querySelector('[data-icon="mine"]') } : null; })()`;
const W = `window.__pageFiles.w`;

const h = await startCloud({ accounts: [A], cloud: true, bindings: { SYNC_E2E: "1", R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) } });
// (`pages`: what the origins serve in place of the built site's file)
const devices = [], origins = [], pages = {};
try {
  for (const cookie of [await h.signIn(A), await h.signIn(A)]) origins.push(await deviceOrigin({ target: h.url, cookie, files: DIST, pages }));
  for (let i = 0; i < 2; i++) devices.push(await device());
  // (as it is once this browser holds the recent files only, whatever the site's build has)
  pages["/sagebrush-cloud.js"] = { type: "text/javascript", body: readFileSync(join(DIST, "sagebrush-cloud.js"), "utf8").replace(/\blistOnly:\s*(!1|false)/, "listOnly:!0") };
  const tab = async (i) => {
    const P = await devices[i].tab();
    await P.send("Page.navigate", { url: origins[i].origin + "/agents/?ui=next&chat&speed=20" });
    await P.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000);
    return P;
  };
  // (My files' own dialogs: waited for by their title, then a button pressed)
  const DLG = `document.querySelector("dialog.mfk[open]")`;
  const asks = (P, title, ms = 30000) => P.until(`${DLG}?.querySelector("h3")?.textContent === ${J(title)}`, ms);
  const press = async (P, label) => {
    await P.until(`[...(${DLG}?.querySelectorAll("button") ?? [])].some((b) => b.textContent === ${J(label)})`, 30000);
    await P.ev(`([...${DLG}.querySelectorAll("button")].find((b) => b.textContent === ${J(label)}).click(), true)`);
  };
  const line = (P) => P.ev(PLACE);
  const put = (P, p, text) => P.ev(`${W}.putFile(${J(p)}, new TextEncoder().encode(${J(text)})).then(() => true)`);
  const shot = async (P, name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from((await P.send("Page.captureScreenshot")).data, "base64")); };
  const saved = (P) => P.until(`(${PLACE})?.line === "saved"`, 30000);

  // ---- a: signed in, with some files
  const a = await tab(0);
  await asks(a, "Your recovery sheet");
  const end = await a.ev(`${DLG}.querySelector("pre").textContent.slice(-4)`);
  await press(a, "I saved it");
  await asks(a, "Is it there?");
  await a.ev(`(${DLG}.querySelector("input").value = ${J(end)}, true)`);
  await press(a, "Go on");
  await saved(a);
  await a.ev(`(async () => { const w = ${W}; for (const x of ["one", "two"]) await w.putFile("/data/" + x + ".csv", new TextEncoder().encode(x + "\\n")); await w.create("/data/n.ipynb", { content: { mode: "python", cells: [{ code: "1 + 1" }] } }); await w.putFile("/other.txt", new TextEncoder().encode("other")); return true; })()`);
  await a.until(`${W}.list("/", { recursive: true }).then((l) => l.length >= 5)`);
  await saved(a);

  // (a's line may still be from before those files: b isn't asked by itself till something is in Cloud)
  await a.until(`fetch("/api/cloud/v1/token?empty", { cache: "no-store" }).then((r) => r.json()).then((x) => x.empty !== true)`, 30000);

  // ---- b: a new browser, let in from a
  const b = await tab(1);
  await asks(b, "Approve this browser");
  await asks(a, "Is this you?", 40000);
  await press(a, "Show code");
  const digits = await b.until(`!!${DLG}?.querySelector(".mfk-digits")`, 30000).then(() => b.ev(`${DLG}.querySelector(".mfk-digits").textContent`));
  await a.until(`!!${DLG}?.querySelector("input")`, 30000);
  await a.ev(`(${DLG}.querySelector("input").value = ${J(digits)}, true)`);
  await press(a, "Go on");
  await a.until(`/click "They match"/.test(${DLG}?.innerText ?? "")`, 30000);
  await press(b, "They match");
  await press(a, "Done");
  await saved(b);
  const away = (P) => P.ev(`${W}.list("/", { recursive: true }).then((l) => l.filter((e) => e.remote).map((e) => e.path).sort())`);
  const ROW = (name) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.querySelector(".ft-name")?.textContent === ${J(name)})`;
  await b.until(`!!${ROW("data")}`, 20000);
  await b.ev(`(${ROW("data")}.click(), true)`);
  await b.until(`!!${ROW("n.ipynb")} && !!${ROW("one.csv")}`, 20000);
  await new Promise((r) => setTimeout(r, 1500));
  ok(J(await away(b)) === J(["/data/n.ipynb", "/data/one.csv", "/data/two.csv", "/other.txt"]), "a new browser lists every file, and opening their folder fetches none, the notebook neither", await away(b));

  // ---- Keep on this device
  const tops = () => b.ev(`[...document.querySelectorAll("#side-files-body .ft-row")].map((r) => [r.querySelector(".ft-name")?.textContent, Math.round(r.getBoundingClientRect().top), Math.round(r.getBoundingClientRect().height)])`);
  const menu = async (name, item) => {
    await b.ev(`(() => { const r = ${ROW(name)}, x = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x.left + 30, clientY: x.top + 5 })); return true; })()`);
    await b.until(`!!document.querySelector(".ft-menu")`);
    const all = await b.ev(`[...document.querySelectorAll(".ft-menu button")].map((x) => x.querySelector("span").textContent)`);
    if (item && all.includes(item)) await b.ev(`([...document.querySelectorAll(".ft-menu button")].find((x) => x.querySelector("span").textContent === ${J(item)}).click(), true)`);
    else await b.ev(`(document.querySelector(".ft-menu").remove(), true)`);
    return all;
  };
  const were = await tops();
  await shot(b, "listed");
  const items = await menu("data", "Keep on this device");
  ok(items.includes("Keep on this device"), "a folder's menu has Keep on this device", items);
  ok(await b.until(`${W}.list("/data").then((l) => l.every((e) => !e.remote))`, 20000).then(() => true, () => false), "…and what is in it comes by itself, the notebook too", await away(b));
  await b.until(`/^kept$/.test(${ROW("data")}?.querySelector(".ft-state")?.textContent ?? "")`, 20000).catch(() => {});
  const SAID = `["data", "one.csv", "n.ipynb", "other.txt"].map((n) => [...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.querySelector(".ft-name")?.textContent === n)?.querySelector(".ft-state")?.textContent ?? "")`;
  const said = await b.ev(SAID);
  ok(J(said) === J(["kept", "", "", ""]), "…its row says so, and nothing is said of any other", said);
  ok(J(await tops()) === J(were), "…and no row moved", { were, now: await tops() });
  await shot(b, "kept");
  ok((await away(b)).join() === "/other.txt", "…nothing else came", await away(b));
  ok((await menu("data", "Stop keeping on this device")).includes("Stop keeping on this device"), "…and Stop keeping on this device then");
  await b.until(`!${ROW("data")}?.querySelector(".ft-state")`, 20000);

  // ---- how much this device holds
  const top = await menu("My files", "Files on this device…");
  ok(top.includes("Files on this device…"), "My files' menu has how much this device holds", top);
  await asks(b, "Files on this device");
  await b.until(`!!${DLG}?.querySelector("select")`, 20000);
  const dlg = await b.ev(`({ text: ${DLG}.innerText, options: [...${DLG}.querySelectorAll("option")].map((x) => x.textContent), at: ${DLG}.querySelector("select").selectedOptions[0].textContent })`);
  ok(/^Automatic \(/.test(dlg.at) && dlg.options.includes("Everything") && /here now/.test(dlg.text), "…a choice of sizes, automatic at first, and what is here now", dlg);
  await shot(b, "space");
  await b.ev(`(() => { const s = ${DLG}.querySelector("select"); s.value = [...s.options].find((o) => o.textContent === "Everything").value; return true; })()`);
  await press(b, "Save");
  ok(await b.until(`${W}.list("/", { recursive: true }).then((l) => l.every((e) => !e.remote))`, 20000).then(() => true, () => false), "…Everything: every file comes", await away(b));
  ok(b.errors.length === 0, "no page exceptions", b.errors);
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
} finally {
  for (const d of devices) await d.close().catch(() => {});
  for (const o of origins) await o.close().catch(() => {});
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
