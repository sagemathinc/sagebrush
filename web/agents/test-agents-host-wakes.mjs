// ci: web-runner order=184 runner=bun chrome
// How often a host's agents may be woken, in its own window (page/host-wakes.ts), in headless Chromium against the
// assembled host: under Details with its value and one plain sentence; a number set, refused, given back; 1,000 more for a
// day; all wake-ups paused; each as the host then has it; found from Settings by plain words. What another browser changes is shown, but never over a number
// being typed; an answer from before a change says nothing; what the host refuses is said; one too old for it says so.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-wakes.mjs
//   SHOTS=<folder>: pictures of it, wide and on a phone
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { check, tempHome } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { ok, done } = check("agents-host-wakes");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const home = tempHome("sb-agents-hostwakes-"), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
// (`at`: a call answered in the host's place, or held before it)
const at = {}, call0 = VerbTable.prototype.call;
let table, ctx0;
VerbTable.prototype.call = async function (name, raw, ctx) { table = this; if (name === "sensor.list") ctx0 = ctx; return (await at[name]?.(() => call0.call(this, name, raw, ctx))) ?? call0.call(this, name, raw, ctx); };
const H = await startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), port: 0, origins: [site], site, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const ID = H.transport.keys.id;
// (as the host has it; and changed as from another browser)
const verb = async (name, p = {}) => (await call0.call(table, name, p, ctx0)).result;
const budget = async () => (await verb("sensor.list")).budget;

const B = await browser({ args: ["--window-size=1280,900"] });
try {
  const P = await B.tab();
  const seen = async (expr, ms = 8000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  const D = `document.querySelector("dialog.host-page-dlg[open]")`, W = `${D}.querySelector(".hp-wakes")`, box = `${W}.querySelector("input[type=text]")`;
  const name = `document.querySelector('#threads .thost[data-key="host:${ID}"] .thost-name')`;
  const size = (w, h, mobile = false) => P.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile });
  const shot = async (n) => { if (!process.env.SHOTS) return; await sleep(150); writeFileSync(join(process.env.SHOTS, `${n}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const press = (label) => P.ev(`(() => { const b = [...${W}.querySelectorAll("button")].find((x) => x.textContent === ${JSON.stringify(label)} && !x.disabled && !x.hidden); b?.click(); return !!b; })()`);
  const type = async (t) => { await P.ev(`(${box}.focus(), ${box}.select(), true)`); await P.send("Input.insertText", { text: t }); };
  const enter = async (key = "Enter", code = 13) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }); };
  const text = () => P.ev(`${W}.innerText`), said = (re, ms) => seen(`${re}.test(${W}?.innerText ?? "")`, ms);
  const open = async () => {
    await P.navigate(`${site}/agents/?speed=20&n=${Math.random()}`);
    await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
    await P.ev(`(${name}.click(), true)`); await P.until(`!!${D}`);
    await P.ev(`(${D}.querySelector("summary").click(), true)`);
  };
  await P.navigate(`${site}/agents/?speed=20&setup=1`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await P.navigate(`${site}/agents/?speed=20#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);

  await open();
  ok(await seen(`${box}?.value === "2000" && !${box}.disabled`), "HK-value: under Details, how many wakes a day, with the control", await text());
  ok(await said(/0 used in the last 24 hours/) && await said(/Each wake starts a turn, which uses your subscription or costs money\. A higher number breaks nothing\./), "HK-words: how many were used, and in plain words what the limit is for", await text());
  ok(!/Usual number/.test(await text()), "HK-usual-not: the host's own number holds: nothing to give back");
  for (const [w, h, where] of [[1280, 900, "wide"], [390, 844, "phone"]]) {
    await size(w, h, where === "phone"); await P.ev(`(${W}.scrollIntoView({ block: "center" }), true)`);
    const fits = await P.ev(`(() => { const d = ${D}, w = ${W}.getBoundingClientRect(); return d.scrollWidth <= d.clientWidth && w.right <= innerWidth && [...${W}.querySelectorAll("button, input")].filter((x) => !x.hidden).every((x) => { const r = x.getBoundingClientRect(); return r.left >= w.left - 1 && r.right <= w.right + 1; }); })()`);
    ok(fits, `HK-fits: ${where}: nothing cut off`); await shot(`${where}-wakes`);
  }
  await size(1280, 900);

  for (const bad of ["0", "100001", "many", "1.5", "1,5", "100,0", "1,0000", ""]) { await type("5"); await type(bad || " "); await press("Set"); if (!(await said(/whole number from 1 to 100,000/)) || (await budget()).daily !== null) { ok(false, `HK-bad: ${bad || "nothing"} is refused`, await text()); } }
  ok((await budget()).daily === null, "HK-bad: what isn't a number of wakes is refused, and the limit stays");
  await enter("Escape", 27);
  ok(await seen(`!!${D} && ${box}.value === "2000"`), "HK-escape: Escape gives back the number that holds, and the window stays open");
  await type("3500"); await enter();
  ok(await said(/Saved: 3,500/) && (await budget()).daily === 3500, "HK-set: a number of the person's, by Enter: the host has it", [await text(), await budget()]);
  await type("5,000"); await enter();
  ok(await said(/Saved: 5,000/) && (await budget()).daily === 5000, "HK-comma: 5,000, as it's written here", await budget());
  await type("3500"); await enter(); await said(/Saved: 3,500/);
  await press("1,000 more for 24 hours");
  ok(await said(/of 4,500: 1,000 more are allowed for now/) && (await budget()).limit === 4500 && (await P.ev(`${box}.value`)) === "3500", "HK-more: 1,000 more for a day, said apart from the number a day", [await text(), await budget()]);
  await press("Usual number");
  ok(await seen(`${box}.value === "2000"`) && (await budget()).daily === null, "HK-usual: given back", await budget());

  // ---- each chat on a paid model
  const paid = `${W}.querySelector(".hp-wakes-paid input")`, had = (await budget()).limit;
  ok(await P.ev(`!${W}.querySelector(".hp-wakes-paid").hidden && ${paid}.value !== ""`), "HK-paid: a limit of its own for each chat on a paid model", await text());
  ok(await P.ev(`${W}.querySelector(".hp-wakes-old").getClientRects().length === 0`) && !/older host program/.test(await text()), "HK-paid-new: and nothing there of an older host program", await text());
  await P.ev(`(${paid}.focus(), ${paid}.select(), true)`); await P.send("Input.insertText", { text: "99" }); await enter();
  ok(await said(/whole number from 100 to 100,000/), "HK-paid-bad: fewer than its computer takes is refused");
  await P.ev(`(${paid}.select(), true)`); await P.send("Input.insertText", { text: "100,0" }); await enter(); await sleep(200);
  ok(await said(/whole number from 100 to 100,000/) && (await budget()).paidDaily === 100, "HK-paid-comma: 100,0 isn't read as 1000", await budget());
  await P.ev(`(${paid}.select(), true)`); await P.send("Input.insertText", { text: "1,000" }); await enter();
  ok(await said(/Saved: 1,000 for each of those chats/) && (await budget()).paidDaily === 1000, "HK-paid-comma-kept: 1,000 is", await budget());
  await P.ev(`(${paid}.select(), true)`); await P.send("Input.insertText", { text: "250" }); await enter();
  ok(await said(/Saved: 250 for each of those chats/) && (await budget()).paidDaily === 250 && (await budget()).limit === had, "HK-paid-set: changed without the host's own", await budget());
  // ---- changed in another browser (1,000 more are allowed for now)
  const reopen = async () => { await P.ev(`(${D}.querySelector("summary").click(), true)`); await sleep(100); await P.ev(`(${D}.querySelector("summary").click(), true)`); };
  await type("300"); await enter(); await said(/Saved: 1,300/); await verb("sensor.budget", { daily: 700 });
  ok(await seen(`${box}.value === "700"`) && !(await said(/Saved: 1,300/, 300)), "HK-other: what another browser set is shown, Details left open, and “Saved” of the number before goes", await text());
  await verb("sensor.pause", { paused: true }); await seen(`${W}.querySelector("input[type=checkbox]").checked`);
  at["sensor.budget"] = async (real) => { const r = await real(); await verb("sensor.pause", { paused: false }); await sleep(300); return r; };
  await type("750"); await enter();
  ok(await said(/Saved: 1,750/) && await seen(`!${W}.querySelector("input[type=checkbox]").checked`), "HK-other-meanwhile: resumed elsewhere while a number was being saved here: shown", await verb("sensor.list"));
  delete at["sensor.budget"];
  await type("1234"); await verb("sensor.budget", { daily: 800 }); await verb("sensor.pause", { paused: true }); await reopen();
  ok(await seen(`${W}.querySelector("input[type=checkbox]").checked`) && (await P.ev(`${box}.value`)) === "1234", "HK-typing: but never over a number being typed", await P.ev(`${box}.value`));
  await P.ev(`(${box}.focus(), true)`); await enter("Escape", 27); await seen(`${box}.value === "800"`);
  await P.ev(`(${W}.querySelector("input[type=checkbox]").click(), true)`);
  ok(await seen(`!${W}.querySelector("input[type=checkbox]").checked && !${W}.querySelector("input[type=checkbox]").disabled`) && (await verb("sensor.list")).paused === false, "HK-pause: all wake-ups paused, and on again");

  // ---- found from Settings, by plain words
  await P.ev(`(${D}.close(), true)`);
  const S = `document.querySelector("dialog.om-set-dlg[open]")`, find = `${S}.querySelector(".set-find input")`, found = () => P.ev(`[...${S}.querySelectorAll(".set-found button")].map((b) => b.innerText.replace(/\\s+/g, " "))`);
  const settings = async (q) => { await P.ev(`(document.querySelector("#side-settings").click(), true)`); await P.until(`!!${S}`); await P.ev(`(${find}.focus(), true)`); if (q) await P.send("Input.insertText", { text: q }); };
  await P.navigate(`${site}/agents/?speed=20&n=${Math.random()}`); await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  const fetched = () => P.ev(`performance.getEntriesByType("resource").filter((x) => x.name.includes("/agents/settings.js")).length`);
  ok((await fetched()) === 0, "HK-lazy: Settings' own file isn't fetched before it's opened", await fetched());
  await P.ev(`(document.querySelector("#side-settings").click(), document.querySelector("#side-settings").click(), true)`); await P.until(`!!${S}`); await sleep(300);
  ok((await P.ev(`document.querySelectorAll("dialog.om-set-dlg").length`)) === 1 && (await fetched()) === 1, "HK-twice: pressed twice while it loads, it opens once", await fetched());
  await P.ev(`(${S}.close(), true)`); await P.until(`!document.querySelector("dialog.om-set-dlg")`);
  await settings("");
  ok((await fetched()) === 1, "HK-again: opened again without fetching it again", await fetched());
  ok(await P.ev(`[...${S}.querySelectorAll(".om-set-sec")].some((s) => /^lab box/.test(s.innerText.trim()) && !!s.querySelector("button"))`), "HK-settings: Settings has a line for the computer", await P.ev(`${S}.innerText`));
  await P.send("Input.insertText", { text: "how often may my agents wake" });
  ok((await found())[0] === "Wakes a day lab box, Details", "HK-find: a question in plain words finds the wakes a day, and says where they stand", await found());
  await shot("wide-find");
  await enter();
  ok(await seen(`${D}?.querySelector(".hp-details").open && document.activeElement === ${box} && ${box}.value === "800"`) && await P.ev(`!${S}`), "HK-goes: Enter goes there, the caret in the number", await P.ev(`document.activeElement?.outerHTML.slice(0, 200)`));
  await P.ev(`(${D}.close(), true)`);
  await settings("dark");
  ok((await found())[0] === "Appearance Settings", "HK-find-own: one of the window's own too", await found());
  await enter();
  ok(await P.ev(`${S}.querySelector(".set-found").hidden && document.activeElement.name === "set-Appearance"`), "HK-own: shown in its place, the keyboard on it");
  await P.ev(`(${find}.focus(), true)`); await P.send("Input.insertText", { text: "zebra" });
  ok(/No setting has these words/.test(await P.ev(`${S}.innerText`)) && !(await found()).length, "HK-none: words no setting has: said");
  await enter("Escape", 27);
  ok(await P.ev(`!!${S} && ${find}.value === "" && !${S}.classList.contains("finding")`), "HK-find-escape: the first Escape leaves the search, not the window");
  for (const text of ["notif", "Turn off notifications", "locked screen", "open tab", "push service"]) {
    await P.send("Input.insertText", { text });
    ok((await found())[0] === "Notifications Settings", `HK-notifications: “${text}” finds them`, await found());
    await enter("Escape", 27);
  }
  await P.send("Input.insertText", { text: "notif" }); await enter();
  ok(await P.ev(`${S}.querySelector(".set-found").hidden && document.activeElement.className === "set-notices"`), "HK-notifications: …and Enter goes to their switch", await P.ev(`document.activeElement?.outerHTML.slice(0, 200)`));
  await P.ev(`(${find}.focus(), true)`);
  for (const [w, h, where] of [[390, 844, "phone"]]) { await size(w, h, true); await P.send("Input.insertText", { text: "wakes" }); ok(await P.ev(`${S}.scrollWidth <= ${S}.clientWidth && ${S}.getBoundingClientRect().bottom <= innerHeight`), `HK-find-fits: ${where}`); await shot(`${where}-find`); await size(1280, 900); }
  await P.ev(`(${S}.close(), true)`);
  // (a chat whose own name has the word: its settings are found, and the notifications' with them)
  const fixing = H.chats.create("claude", "Fix notifications").id;
  await P.navigate(`${site}/agents/?speed=20&chat=${fixing}&n=${Math.random()}`); await P.until(`!!document.querySelector("#threads .thost .conn.on") && document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(fixing)}`, 15_000);
  await settings("notifications");
  ok((await found()).includes("Notifications Settings"), "HK-notifications-named: in a chat with that word in its name too", await found());
  await P.navigate(`${site}/agents/?speed=20&n=${Math.random()}`); await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  await open(); await seen(`${box}?.value === "800"`);
  // (a chat's name, by either name its line has: "Name and tags", or with projects "Name and project", in its own menu)
  await P.ev(`(${D}.close(), true)`);
  const chat = (await verb("chat.create", { agent: "claude", title: "harbor" })).conversation.id, its = `document.querySelector('#threads .thread[data-thread="${chat}"]')`;
  await P.until(`!!${its}`); await P.ev(`(${its}.click(), true)`); await P.until(`${its}?.classList.contains("on")`);
  await settings("rename"); const title0 = await found(); await enter();
  ok(title0[0] === "Rename this chat “harbor”, this chat" && await seen(`document.activeElement?.getAttribute("aria-label") === "Chat name" && document.activeElement.value === "harbor"`), "HK-rename: “rename” finds the chat's title, and opens it for typing", title0);
  await enter("Escape", 27); await seen(`!!${its}`);
  await settings("tags"); const named0 = await found(); await enter();
  ok(/^Name and (tags|project) “harbor”, this chat/.test(named0[0]) && await seen(`[...document.querySelectorAll("dialog[open] h3")].some((h) => /^Name and (tags|project)/.test(h.textContent))`), "HK-tags: “tags” finds the name its agent is written to by, and opens its window", named0);
  await open(); await seen(`${box}?.value === "800"`);
  // (signed out while Settings names the computer)
  await P.ev(`(${D}.close(), true)`); await settings("");
  const named = await P.ev(`/lab box/.test(${S}.innerText)`);
  await P.ev(`(dispatchEvent(new CustomEvent("sb-hosts-forgotten", { detail: "signed out" })), true)`);
  ok(named && await seen(`!${S}`), "HK-signed-out: a sign-out closes Settings that names a computer", named);
  await open(); await seen(`${box}?.value === "800"`);

  // ---- an answer from before a change
  let go; at["sensor.list"] = async (real) => { const r = await real(); await new Promise((f) => (go = f)); return r; };
  await reopen(); for (let i = 0; i < 80 && !go; i++) await sleep(50);
  delete at["sensor.list"]; await type("900"); await press("Set"); await said(/Saved: 900/); go?.(); await sleep(400);
  ok(!!go && (await P.ev(`${box}.value`)) === "900", "HK-late: an answer begun before a change says nothing after it", await P.ev(`${box}.value`));

  // ---- refused, and a host from before it
  at["sensor.budget"] = async () => ({ error: { code: -32000, message: "the disk is full" } });
  await type("950"); await press("Set");
  ok(await said(/Not changed: the disk is full/) && (await budget()).daily === 900, "HK-refused: what the host refuses is said", await text());
  delete at["sensor.budget"];
  at["sensor.list"] = async (real) => { const r = await real(); const { paidDaily, ...b } = r.result.budget; return { ...r, result: { ...r.result, budget: b } }; };
  await open();
  ok(await seen(`${box}?.value === "900" && ${W}.querySelector(".hp-wakes-paid").hidden`), "HK-0.1.23: a host from before the paid limit: all but that line", await text());
  // (found by search all the same: it's said, and what is typed next changes no other number)
  await P.ev(`(${D}.close(), true)`); await settings("paid"); const paid0 = (await found())[0], had0 = await budget(); await enter();
  ok(/^Wakes a day for each paid chat/.test(paid0) && await said(/no limit for each paid chat\. Update it there/) && await P.ev(`document.activeElement?.className === "hp-wakes-old" && ${box}.value === "900"`), "HK-paid-old: its limit for paid chats, asked for there: said that it has none, the caret in no other number", [paid0, await P.ev(`document.activeElement?.outerHTML.slice(0, 200)`)]);
  await P.send("Input.insertText", { text: "250" }); await enter(); await sleep(300);
  ok(JSON.stringify(await budget()) === JSON.stringify(had0) && (await P.ev(`${box}.value`)) === "900", "HK-paid-old-kept: a number typed then, with Enter, leaves the computer's own limit alone", [had0, await budget()]);
  at["sensor.list"] = async () => ({ error: { code: -32601, message: "no such method" } });
  await open();
  ok(await said(/lab box runs an older host program, which has no such limit/) && await P.ev(`${box}.disabled`), "HK-old: a host from before it says so, with nothing to press", await text());
  await verb("chat.create", { agent: "claude", title: "another" }); await seen(`/2 chats/.test(${D}.innerText)`);
  ok(await said(/lab box runs an older host program/, 500), "HK-old-stays: and goes on saying so as the window is drawn again", await text());
  ok(!P.errors.length, "HK-errors: no error in the page", P.errors);
} catch (e) { ok(false, "stopped early", String(e?.stack ?? e).slice(0, 600)); }
finally { try { H.stop(); } catch {} server.kill(); await B.close(); }
done();
