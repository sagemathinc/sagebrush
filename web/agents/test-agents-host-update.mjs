// ci: web-runner order=183 runner=bun chrome
// A host's version and its updates on the Agents page (page/host-update.ts), in headless Chromium against the assembled
// host (host/src/main.ts) with its real updater and admin (host/src/release), installed in a folder of the test's own; its
// service is this test, which starts whatever bin/current is when the host exits. Its releases are signed here, with a
// folder whose faults are planted: an expired one, one signed by another key, a download cut short, a folder that doesn't
// answer, and a version that doesn't start.
// - The quiet line, on the host's page and in "Your hosts", and the word on its heading only when an update is ready.
// - An update when idle (it waits for a running turn) and now (it stops it), cancelled, and rolled back; a message sent
//   while it waits is the host's, says when it goes, and can be taken back; while the host is away the page says it
//   restarts, never that something is wrong, and a message sent then goes once it's back.
// - Hosts that can't be updated from here, one too old to say, and one that says anything at all.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-update.mjs
//   SHOTS=<folder>: pictures of each state, in a light and a dark browser
import "../own-home.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { layout, linkVersion } from "../../host/src/release/upgrade.ts";
import { check, until } from "../../host/test/kit.mjs";
import { browser } from "./a14-cases.mjs";
import { at, broken, DAY, dir, end, H, hold, letGo, OTHER, release, set, site, starts } from "./host-update-kit.mjs";

const { ok, done } = check("agents-host-update");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const B = await browser({ plain: true, args: ["--window-size=1280,900"] });
try {
  const P = await B.tab();
  // (every text the page shows of the host as it goes, for what it must never say)
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { window.__said = new Set(); const look = () => { for (const q of ["#toast", ".host-ver", "dialog.host-page-dlg .hp-state", "dialog.host-page-dlg .hp-ver", "#threads .thost-name"]) for (const e of document.querySelectorAll(q)) if (!e.hidden) window.__said.add((e.title ?? "") + "|" + e.innerText); }; new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true, attributes: true }); })()` });
  const seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  const line = `(document.querySelector("dialog[open] .host-ver:not([hidden])")?.innerText.replace(/\\s+/g, " ") ?? "")`;
  const says = async (re, ms) => ({ ok: await seen(`${re}.test(${line})`, ms), line: await P.ev(line) });
  const press = (label) => P.ev(`(() => { const b = [...document.querySelectorAll("dialog[open] .host-ver-acts button")].find((x) => x.textContent.startsWith(${JSON.stringify(label)})); b?.click(); return !!b; })()`);
  const buttons = () => P.ev(`[...document.querySelectorAll("dialog[open] .host-ver-acts button")].map((b) => b.textContent)`);
  const sign = `document.querySelector("#threads .thost-upd")?.title ?? null`, toastNow = `(document.querySelector("#toast").hidden ? "" : document.querySelector("#toast").textContent)`;
  const ID = H.transport.keys.id;
  const page = async () => { await P.ev(`(document.querySelector("dialog[open]")?.close(), document.querySelector('#threads .thost[data-key="host:${ID}"] .thost-name').click(), true)`); await P.until(`!!document.querySelector("dialog.host-page-dlg[open]")`); await P.ev(`([...document.querySelectorAll("dialog.host-page-dlg .hp-ver button")][0].click(), true)`); };
  const close = () => P.ev(`(document.querySelector("dialog[open]")?.close(), true)`);
  const heard = () => P.ev(`[...window.__said]`), forget = () => P.ev(`(window.__said.clear(), true)`);
  const WRONG = /not connected|\boffline|can't reach|couldn't be reached|closed \(|not sent|error|failed/i;
  const box = `(document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").innerText).trim()`;
  const say = async (t) => { await P.draft(t); await sleep(80); await P.key("Enter", { modifiers: 8 }); };
  const said = (t) => H.chats.list().flatMap((c) => H.chats.get(c.id).after(0, 1e6)).filter((e) => e.method === "chat.message" && e.params.text === t).length;
  const newThere = async () => { await P.ev(`(document.querySelector('#threads .thost[data-key="host:${ID}"] .tnew-host').click(), true)`); await P.until(`/^host-/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "") && !${box}`); await sleep(150); };
  const running = (n) => until(() => H.chats.busy() === n, 10_000);
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    mkdirSync(process.env.SHOTS, { recursive: true });
    for (const scheme of ["light", "dark"]) {
      await P.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
      await sleep(120);
      writeFileSync(join(process.env.SHOTS, `${name}-${scheme}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    }
    await P.send("Emulation.setEmulatedMedia", { features: [] });
  };

  await P.navigate(`${site}/agents/?speed=20&setup=1`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);

  // ---- adding one, from a build that names no installer
  await P.navigate(`${site}/agents/?speed=20`);
  await P.until(`!!document.getElementById("sb-hosts-btn")`);
  await P.ev(`(document.getElementById("sb-hosts-btn").click(), true)`);
  const add = await P.ev(`({ text: document.querySelector("dialog.sb-hosts-dlg[open] .sb-hosts-add").innerText, copy: !!document.querySelector("dialog.sb-hosts-dlg .sb-copy") })`);
  // (a preview build serves its own beside the page, and says that one line)
  const its = `curl -fsSL ${site}/host/install.sh | sh`, bare = add.text.replace(its, "");
  ok((bare === add.text ? /can't be added from this site yet/.test(bare) && !add.copy : add.copy) && !/curl|sagebrush host\b/.test(bare), "HU-add-none: a build that names no installer: hosts can't be added from here yet, and no command that wouldn't work", add);
  await shot("add-none");
  await close();

  // ---- paired; its version, quietly
  await P.navigate(`${site}/agents/?speed=20&p=1#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  await page();
  let r = await says(/^0\.1\.3, hasn't looked for updates yet Check now$/);
  ok(r.ok, "HU-idle: the host's page says its version, and that it hasn't looked for updates yet", r.line);
  await press("Check now");
  r = await says(/^0\.1\.3, up to date Check now$/);
  ok(r.ok, "HU-current: Check now: up to date", r.line);
  ok(await P.ev(sign) === null, "HU-no-sign: nothing on its heading while there's nothing to install", await P.ev(sign));
  await shot("up-to-date");

  // ---- a release it must refuse, or can't get: said in plain words, the host's own in the line's title
  const faults = [
    ["expired", () => release("0.1.4", { until: Date.now() - DAY }), /past its date/, /expired/],
    ["badly signed", () => release("0.1.4", { key: OTHER }), /isn't signed the way this host requires/, /signature/],
    ["other bytes", () => release("0.1.4", { served: Buffer.from("#!/bin/sh\necho 9.9.9\n") }), /wasn't what its release says/, /sha256/],
    ["no answer", () => { release("0.1.4"); set({ away: true }); }, /couldn't download/, /HTTP 503/],
  ];
  for (const [name, plant, plainly, own] of faults) {
    plant();
    await press("Check now");
    const s = await seen(`${plainly}.test(${line})`), l = await P.ev(line), t = await P.ev(`document.querySelector("dialog[open] .host-ver-more").title`);
    ok(s && l.startsWith("0.1.3, couldn't get updates") && /keeps running 0\.1\.3/.test(l) && own.test(t) && !own.test(l) && (await P.ev(sign)) === null, `HU-fault: a release ${name}: said plainly, nothing to install`, { l, t });
    if (name === "expired") await shot("expired");
  }
  set({ away: false });

  // ---- one is ready: a word on the heading, no popup
  await close();
  release("0.1.4");
  await seen(`${toastNow} === ""`); // (what pairing said)
  await forget();
  await P.ev(`(document.getElementById("sb-hosts-btn").click(), true)`);
  await P.until(`!!document.querySelector("dialog.sb-hosts-dlg[open] .host-ver-acts button")`);
  await press("Check now");
  r = await says(/^0\.1\.3 · 0\.1\.4 is ready Update$/);
  ok(r.ok, "HU-dialog: \"Your hosts\" says it too, and looks for updates there", r.line);
  ok(/0\.1\.4 is ready/.test(await P.ev(sign) ?? "") && (await P.ev(toastNow)) === "" && (await P.ev(`document.querySelectorAll("dialog[open]").length`)) === 1, "HU-sign: ready: a word on the host's heading, nothing else pops up", { sign: await P.ev(sign), toast: await P.ev(toastNow) });
  await shot("your-hosts-ready");
  await close();
  await shot("sidebar-ready");

  // ---- with a turn running: when idle, or now; idle waits. The version doesn't start: rolled back, with why
  hold();
  await newThere(); await say("hold on, first"); await running(1);
  await P.ev(`(document.querySelector("#threads .thost-upd").click(), true)`);
  await P.until(`!!document.querySelector("dialog.host-page-dlg[open]")`);
  await press("Update");
  r = await says(/^Update to 0\.1\.4: 1 running turn there /);
  ok(r.ok && (await buttons()).join("|") === "When idle|Now (stops 1 running turn)|Not now" && H.admin.upgrading === null, "HU-choice: with a turn running: asked when idle or now, how many it stops, and nothing begun", { line: r.line, b: await buttons() });
  await shot("choice");
  broken.set("0.1.4", "the disk is <b>full</b>");
  await press("When idle");
  r = await says(/^Updating to 0\.1\.4 once 1 running turn ends /);
  ok(r.ok && /Messages sent meanwhile go once it has updated\. If you don't wait, the turn is stopped and goes on after\./.test(r.line) && (await buttons()).join("|") === "Update now (stops 1 running turn)|Cancel", "HU-waits: when idle: it waits for the turn, and can still be told now, or cancelled", { line: r.line, b: await buttons() });
  await shot("waits");
  await close();
  // (a message meanwhile: the host has it, and its line in the chat says when it goes; one of two is taken back)
  await newThere(); await forget();
  const waits = `[...document.querySelectorAll("#log .user.queued")].map((e) => e.innerText.replace(/\\s+/g, " ").trim())`, WAITS = "Goes once the host has updated";
  await say("sent as it waits");
  ok(await seen(`${waits}.some((t) => t.includes("sent as it waits") && t.includes("${WAITS}"))`) && (await P.ev(box)) === "" && said("sent as it waits") === 1 && H.chats.busy() === 1, "HU-kept: a message while it waits is taken by the host, begins nothing, and its line says when it goes", { waits: await P.ev(waits), box: await P.ev(box) });
  // (a command, which has a turn of its own, with one more behind it)
  await say("/compact hold two"); await seen(`${waits}.some((t) => t.includes("/compact"))`);
  await say("after the command"); await seen(`${waits}.some((t) => t.includes("after the command"))`);
  await say("on second thought");
  await seen(`${waits}.some((t) => t.includes("on second thought") && t.includes("${WAITS}"))`);
  await shot("kept");
  await P.ev(`([...document.querySelectorAll("#log .user.queued")].at(-1).querySelector(".att-actions button").click(), true)`);
  const whole = `document.querySelector("#editor").innerText.trim()`; // (a box drawn in its paragraphs: the textarea is the caret's)
  ok(await seen(`${whole} === "on second thought" && !${waits}.some((t) => t.includes("on second thought"))`) && (await P.ev(waits)).length === 3, "HU-kept-back: one taken back is in its box again, and no longer in the chat", { waits: await P.ev(waits), box: await P.ev(whole) });
  await P.draft("");
  await page();
  set({ down: 1500 });
  hold("hold two");
  r = await says(/^Restarting… /);
  ok(r.ok && /connecting|restarting to update/.test(await P.ev(`document.querySelector("dialog.host-page-dlg .hp-state").textContent`)), "HU-restarting: the turn over: \"Restarting…\"", r.line);
  await shot("restarting");
  r = await says(/^0\.1\.3, .*0\.1\.4 didn't start there \(the disk is <b>full<\/b>\), so the host went back to 0\.1\.3\./, 20_000);
  ok(r.ok && starts.join() === "0.1.3,0.1.4,0.1.4,0.1.4 back,0.1.3", "HU-rolled-back: a version that doesn't start: back on the one before, with why, as text", { line: r.line, starts });
  await shot("rolled-back");
  const at2 = () => H.chats.list().find((c) => H.chats.get(c.id).after(0, 1e6).some((e) => e.params.text === "after the command")), queued = () => H.chats.get(at2().id).after(0, 1e6).find((e) => e.params.text === "after the command").params.id;
  const behind = `[...document.querySelectorAll("#log .user")].filter((e) => /after the command|compact/.test(e.innerText)).map((e) => [e.classList.contains("queued"), [...e.querySelectorAll(".att-actions button")].map((b) => b.textContent).join()])`;
  await until(() => at2()?.running && at2().queued === 1, 10_000);
  await sleep(500);
  ok(await seen(`JSON.stringify(${behind}) === '[[false,""],[true,"Take back"]]'`) && H.chats.messageState(at2().id, queued())?.state === "queued", "HU-kept-behind: the command's turn began: the message behind it still waits, says so, and can be taken back", { page: await P.ev(behind), host: H.chats.messageState(at2().id, queued()) });
  await close();
  await P.ev(`([...document.querySelectorAll("#log .user .att-actions button")].at(-1)?.click(), true)`);
  ok(await seen(`${whole}.includes("after the command") && !${waits}.length`) && at2().queued === 0, "HU-kept-behind-back: …and is: its words are in the box, and its host doesn't run it", { box: await P.ev(whole), waits: await P.ev(waits), n: at2().queued });
  await P.draft(""); letGo(); await page();
  const answered = (t) => new Set(H.chats.list().flatMap((c) => H.chats.get(c.id).after(0, 1e6)).filter((e) => e.params.event?.type === "text_delta" && e.params.event.text.endsWith(`reply to: ${t}`)).map((e) => e.params.turn_id)).size;
  ok(await until(() => answered("sent as it waits") === 1, 10_000) && await seen(`!${waits}.length`) && said("sent as it waits") === 1 && !answered("on second thought"), "HU-kept-goes: the message began once the host was back, once, and nothing says it waits; the one taken back never did", { n: answered("sent as it waits"), waits: await P.ev(waits) });
  let h = await heard();
  ok(!h.some((x) => WRONG.test(x)), "HU-no-alarm: all the while nothing on the page called it an error", h.filter((x) => WRONG.test(x)));
  ok(await P.ev(sign) === null, "HU-sign-gone: and the version that failed isn't offered again", await P.ev(sign));
  await press("Check now");
  r = await says(/^0\.1\.3, up to date Check now 0\.1\.4 didn't start there/);
  ok(r.ok, "HU-skipped: …nor by another look", r.line);

  // ---- nothing running: at once
  await running(0);
  release("0.1.5");
  await press("Check now"); await says(/0\.1\.5 is ready/);
  await forget();
  await press("Update");
  r = await says(/^0\.1\.5, .*Updated from 0\.1\.3\./, 20_000);
  h = await heard();
  ok(r.ok && linkVersion(layout(dir).current) === "0.1.5" && h.some((x) => /Restarting…/.test(x)) && !h.some((x) => WRONG.test(x)), "HU-updated: nothing running: updated at once, and it says from what", { line: r.line, wrong: h.filter((x) => WRONG.test(x)) });
  ok(await seen(`!!document.querySelector("#threads .thost .conn.on")`) && (await P.ev(sign)) === null, "HU-updated-sign: connected again by itself, the word on its heading gone");
  await shot("updated");

  // ---- one that was good when it was downloaded and isn't any more: no longer offered
  release("0.1.6", { until: Date.now() + 4000 });
  await press("Check now"); await says(/0\.1\.6 is ready/);
  await sleep(4200);
  await press("Update");
  r = await says(/no longer the version ready there/);
  ok(r.ok && !/is ready/.test(r.line) && (await P.ev(sign)) === null && linkVersion(layout(dir).current) === "0.1.5", "HU-withdrawn: a download past its date by now: not installed, said, and not offered any more", { line: r.line, sign: await P.ev(sign) });

  // ---- cancelled: turns begin again
  await close();
  release("0.1.6");
  hold();
  await newThere(); await say("hold on, second"); await running(1);
  await page(); await press("Check now"); await says(/0\.1\.6 is ready/);
  await press("Update"); await says(/^Update to 0\.1\.6: 1 running turn there/); await press("When idle"); await says(/^Updating to 0\.1\.6 once/);
  await press("Cancel");
  r = await says(/^0\.1\.5 · 0\.1\.6 is ready Update$/);
  ok(r.ok && H.admin.upgrading === null && H.chats.paused === null, "HU-cancel: cancelled: still 0.1.5, 0.1.6 still ready", r.line);

  // ---- now: the turn is stopped; a message sent while the host is away goes after, also from another chat
  // (a turn begun in another tab after the page last asked, before the host has the word: neither is stopped)
  {
    const Q = await B.tab();
    await Q.navigate(`${site}/agents/?speed=20&other=1`);
    await Q.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
    await Q.ev(`(document.querySelector('#threads .thost[data-key="host:${ID}"] .tnew-host').click(), true)`);
    await Q.until(`/^host-/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "") && !${box}`); await sleep(150);
    await Q.draft("hold on, from the other tab"); await sleep(80);
    await press("Update"); await says(/^Update to 0\.1\.6: 1 running turn there/);
    at["host.upgrade"] = async () => { delete at["host.upgrade"]; await Q.key("Enter", { modifiers: 8 }); await running(2); };
    await press("Now (stops 1");
    r = await says(/^Update to 0\.1\.6: 2 running turns there .*It has changed there just now/, 15_000);
    ok(r.ok && H.chats.busy() === 2 && H.admin.upgrading === null && H.chats.paused === null, "HU-other-tab: a turn begun in another tab as Now is pressed: neither stopped, the choice says two", { line: r.line, busy: H.chats.busy() });
    await press("Not now");
    await Q.send("Page.navigate", { url: "about:blank" });
    await P.send("Page.bringToFront"); // (a tab behind another draws no frames, and holds on to what it last drew)
  }
  await press("Update"); await says(/^Update to 0\.1\.6: 2 running turns there/); await forget();
  set({ down: 4000 });
  await press("Now");
  r = await says(/^Restarting… /, 15_000);
  await close();
  await newThere(); await say("one, in another chat");
  await newThere(); await say("sent while it's away");
  await sleep(700);
  ok(r.ok && (await P.ev(box)) === "sent while it's away" && /updating/.test(await P.ev(toastNow)), "HU-away: now: the turn is stopped, the host restarts, and a message meanwhile is in its box", { line: r.line, box: await P.ev(box) });
  ok(await until(() => said("sent while it's away") === 1, 20_000) && linkVersion(layout(dir).current) === "0.1.6", "HU-away-goes: …and goes once it's back, on the new version", { n: said("sent while it's away"), v: linkVersion(layout(dir).current) });
  ok(await until(() => said("one, in another chat") === 1, 10_000), "HU-two-chats: …and so does one sent in a chat that isn't shown any more", said("one, in another chat"));
  await sleep(500);
  h = await heard();
  ok(said("one, in another chat") === 1 && said("sent while it's away") === 1 && !h.some((x) => WRONG.test(x)), "HU-away-quiet: …once, with nothing called an error", { n: said("sent while it's away"), wrong: h.filter((x) => WRONG.test(x)) });
  letGo();

  // ---- begun elsewhere (that computer's command line): shown the same
  release("0.1.7");
  await H.updater.check();
  await page(); await says(/0\.1\.7 is ready/); await forget();
  set({ down: 300 });
  await running(0);
  H.admin.upgrade({ when: "idle" });
  r = await says(/^0\.1\.7, .*Updated from 0\.1\.6\./, 20_000);
  h = await heard();
  ok(r.ok && !h.some((x) => WRONG.test(x)), "HU-elsewhere: an update begun on that computer: the page follows it, no alarm", { line: r.line, wrong: h.filter((x) => WRONG.test(x)) });

  // ---- notebooks that hold variables, and terminals, there: said before anything is asked for. While only notebooks hold
  //      an update up turns still begin there, and so the page sends (what the host says of them is planted here)
  const tellPage = (x) => H.transport.notify("host.status", { ...H.admin.status(), note: undefined, ...x });
  const asked = [];
  let has = { ready: "0.1.8", status: "ready 0.1.8", notebooks: 2, terminals: 1 };
  at["host.status"] = () => ({ result: { ...H.admin.status(), note: undefined, ...has } });
  at["host.upgrade"] = (raw) => {
    asked.push(raw.cancel ? "cancel" : raw.when);
    has = { ...has, draining: raw.cancel ? undefined : { to: "0.1.8", when: raw.when, waiting: 0, paused: raw.when === "now" } };
    tellPage(has);
    return { result: raw.cancel ? { ok: true, cancelled: true } : { ok: true, to: "0.1.8", waiting: 0, notebooks: 2 } };
  };
  tellPage(has);
  await says(/0\.1\.8 is ready/); await press("Update");
  r = await says(/^Update to 0\.1\.8: 2 notebooks with variables and 1 open terminal there /);
  ok(r.ok && (await buttons()).join("|") === "When idle|Now (loses 2 notebooks' variables and ends 1 terminal)|Not now" && /once the notebooks are closed \(a day at most\)\. Restarting ends the terminal either way/.test(r.line) && !asked.length, "HU-loses: notebooks and terminals there: said first, with what becomes of them, and nothing begun", { line: r.line, b: await buttons(), asked });
  await shot("notebooks-choice");
  await press("When idle");
  r = await says(/^Updating to 0\.1\.8 once its notebooks are closed /);
  ok(r.ok && (await buttons()).join("|") === "Update now (loses 2 notebooks' variables and ends 1 terminal)|Cancel" && asked.join() === "idle", "HU-notebooks-wait: when idle: it waits for the notebooks, and can still be told now, or cancelled", { line: r.line, b: await buttons(), asked });
  await shot("notebooks-wait");
  await close();
  await newThere(); await say("sent while notebooks wait");
  ok(await until(() => said("sent while notebooks wait") === 1, 10_000), "HU-notebooks-send: …and messages still go meanwhile", said("sent while notebooks wait"));
  await running(0);
  await page(); await says(/once its notebooks are closed/); await press("Cancel");
  r = await says(/0\.1\.8 is ready/);
  ok(r.ok && asked.join() === "idle,cancel", "HU-notebooks-cancel: …and it's cancelled", { line: r.line, asked });
  has = { ...has, notebooks: 0 };
  tellPage(has);
  await press("Update");
  r = await says(/^Update to 0\.1\.8: 1 open terminal there /);
  ok(r.ok && (await buttons()).join("|") === "Now (ends 1 terminal)|Not now", "HU-terminals: only terminals, which nothing waits for: now, or not now", { line: r.line, b: await buttons() });
  await press("Not now");
  delete at["host.status"]; delete at["host.upgrade"];

  // ---- what's there may have changed since the words beside a button: it's asked again before anything is begun, and what
  //      was read then is never taken for a yes to more, or to another version (planted here)
  const begun = [];
  let now = { ready: "0.1.8", status: "ready 0.1.8", turns: 1 }, mute = false;
  at["host.status"] = () => (mute ? { error: { code: -32603, message: "planted" } } : { result: { ...H.admin.status(), note: undefined, ...now } });
  at["host.upgrade"] = (raw) => { begun.push(raw); return { result: { ok: false, error: "planted: nothing here updates" } }; };
  const asks = async (n) => { tellPage(now); await says(/0\.1\.8 is ready/); await press("Update"); return says(new RegExp(`^Update to 0\\.1\\.8: ${n} running turns? there `)); };
  await asks(1);
  now = { ...now, turns: 2 };
  await press("Now (stops 1");
  r = await says(/^Update to 0\.1\.8: 2 running turns there .*It has changed there just now/);
  ok(r.ok && !begun.length && (await buttons()).join("|") === "When idle|Now (stops 2 running turns)|Not now", "HU-more-turns: another turn started since: nothing begun, the choice says two", { line: r.line, b: await buttons(), begun });
  await shot("changed");
  now = { ...now, turns: 3 };
  r = await says(/^Update to 0\.1\.8: 3 running turns there /, 9000);
  ok(r.ok, "HU-choice-current: …and while it's open it follows what runs there by itself", r.line);
  now = { ready: "0.1.9", status: "ready 0.1.9", turns: 3 };
  await press("When idle");
  r = await says(/0\.1\.9/);
  ok(r.ok && /It has changed there just now/.test(r.line) && !begun.length, "HU-other-version: another version is ready by now: nothing begun, that one is shown", { line: r.line, begun });
  await press("Not now"); await press("Update"); await says(/^Update to 0\.1\.9: 3/); await press("When idle");
  await until(() => begun.length > 0, 5000);
  ok(begun.length === 1 && begun[0].version === "0.1.9" && begun[0].when === "idle", "HU-names-version: …and the host is told which version the person was shown", begun);
  begun.length = 0;
  now = { ready: "0.1.8", status: "ready 0.1.8", turns: 0 };
  tellPage(now); await says(/^0\.1\.7 · 0\.1\.8 is ready/);
  mute = true;
  await press("Update");
  r = await says(/didn't answer just now, so nothing was started/);
  ok(r.ok && !begun.length && /0\.1\.8 is ready/.test(r.line), "HU-no-word: the host doesn't say how it is: nothing begun on what it said before", { line: r.line, begun });
  mute = false;
  now = { ...now, turns: 1, draining: { to: "0.1.8", when: "idle", waiting: 1 } };
  tellPage(now); await says(/^Updating to 0\.1\.8 once 1 running turn ends/);
  mute = true;
  await press("Update now (stops 1");
  r = await says(/^Updating to 0\.1\.8 once 1 running turn ends .*didn't answer just now, so nothing was started/, 4000);
  ok(r.ok && !begun.length, "HU-no-word-waiting: …nor while an update waits: said there too, and it goes on waiting", { line: r.line, begun });
  mute = false;
  now = { ready: "0.1.8", status: "ready 0.1.8", turns: 0 };
  tellPage(now); await says(/didn't go ahead|0\.1\.8 is ready/);

  // (Now, refused because more run there by the time the host has it: `more`, planted)
  const plain = at["host.upgrade"], refuses = (more) => (raw) => { begun.push(raw); mute = true; return { result: { ok: false, error: "planted: more run", more } }; };
  now = { ready: "0.1.8", status: "ready 0.1.8", turns: 1 };
  begun.length = 0;
  await asks(1);
  at["host.upgrade"] = refuses(2);
  await press("Now (stops 1");
  r = await says(/^Update to 0\.1\.8: 2 running turns there .*It has changed there just now/);
  ok(r.ok && begun.length === 1 && (await buttons()).join("|") === "When idle|Now (stops 2 running turns)|Not now", "HU-refused-count: refused, and the host then says nothing more: the choice has the refusal's own count", { line: r.line, b: await buttons(), begun });
  mute = false;
  await press("Not now");
  now = { ...now, turns: 2 };
  begun.length = 0;
  await asks(2);
  now = { ...now, turns: 1 };
  at["host.upgrade"] = plain;
  await press("Now (stops 2");
  await until(() => begun.length > 0, 5000);
  ok(begun.length === 1 && begun[0].turns === 2 && !("rollback" in begun[0]), "HU-agreed: one of the two ended since: the host is told two may be stopped, as the button said", begun);
  await asks(1);
  {
    // (a host from before it kept them: the page does)
    now = { ...now, keeps: false }; tellPage(now);
    let answer;
    const gate = new Promise((f) => (answer = f)), status = at["host.status"];
    at["host.upgrade"] = async () => { await gate; at["host.status"] = () => new Promise(() => {}); return { result: { ok: false, error: "planted: more run", more: 2 } }; };
    await press("Now (stops 1"); await says(/^Updating to 0\.1\.8…/);
    await close(); await newThere(); await say("held till a refusal"); await sleep(300);
    const held = said("held till a refusal") === 0 && (await P.ev(box)) === "held till a refusal";
    answer();
    ok(held && (await until(() => said("held till a refusal") === 1, 5000)), "HU-refused-goes: a message held back for it goes at the refusal, though the host never says how it is after", { held, n: said("held till a refusal"), box: await P.ev(box) });
    at["host.status"] = status;
    await running(0);
  }
  // (while it waits: what came of Now is read, though the host goes on saying how it is; a minute without an answer is made short)
  await page();
  now = { ...now, turns: 1, draining: { to: "0.1.8", when: "idle", waiting: 1 } };
  tellPage(now); await says(/^Updating to 0\.1\.8 once 1 running turn ends/);
  await P.ev(`(() => { const s = window.setTimeout; window.__timers = s; window.setTimeout = (f, ms, ...a) => s(f, ms === 60000 ? 500 : ms, ...a); return true; })()`);
  at["host.upgrade"] = () => new Promise(() => {});
  await press("Update now (stops 1");
  await says(/hasn't answered yet/); await sleep(400);
  tellPage(now); await sleep(200);
  r = { line: await P.ev(line) };
  ok(/^Updating to 0\.1\.8 once 1 running turn ends .*The host hasn't answered yet\./.test(r.line), "HU-no-answer-waiting: Now without an answer while it waits: said, and it stays to be read", r.line);
  await P.ev(`(window.setTimeout = window.__timers, true)`);
  // (one that goes back to an older version, begun on that computer: Now asks for that, not for an update)
  now = { status: "up to date", turns: 1, draining: { to: "0.1.6", when: "idle", waiting: 1 } };
  at["host.upgrade"] = plain; begun.length = 0;
  tellPage(now); await says(/^Going back to 0\.1\.6 once 1 running turn ends/);
  await press("Go back now (stops 1");
  r = await says(/planted: nothing here updates/);
  ok(r.ok && begun.length === 1 && begun[0].rollback === true && begun[0].version === "0.1.6" && begun[0].turns === 1, "HU-back-now: going back, told now: asked for as that, and what the host says to it is read", { line: r.line, begun });
  now = { ready: "0.1.8", status: "ready 0.1.8", turns: 0 };
  begun.length = 0;
  tellPage(now); await says(/didn't go ahead|0\.1\.8 is ready/);

  // (a host that doesn't say how many turns run there: what this page knows of its chats counts, in "Your hosts" too)
  hold();
  await close(); await newThere(); await say("hold on, third"); await running(1);
  // (the page hears of it a moment later: a host tells its list at most every 100 ms)
  await P.until(`!!document.querySelector("#threads .thread.on .dot")`, 5000);
  now = { ready: "0.1.8", status: "ready 0.1.8", turns: undefined };
  tellPage(now);
  await P.ev(`(document.getElementById("sb-hosts-btn").click(), true)`);
  await says(/0\.1\.8 is ready/); await press("Update");
  r = await says(/^Update to 0\.1\.8: 1 running turn there /);
  ok(r.ok && !begun.length && (await buttons()).join("|") === "When idle|Now (stops 1 running turn)|Not now", "HU-older-host: one that doesn't say how many turns run: the choice all the same", { line: r.line, b: await buttons(), begun });
  await close();
  letGo(); await running(0);
  delete at["host.status"]; delete at["host.upgrade"];
  await page();

  // ---- what a host may say of itself
  tellPage({ status: "no update URL", url: false });
  r = await says(/^0\.1\.7, doesn't update itself /, 5000);
  ok(r.ok && /wasn't told where its updates come from/.test(r.line) && /How to update it/.test(r.line) && !(await buttons()).length, "HU-no-url: a host with no update URL: it doesn't update itself, and how to", r.line);
  await P.ev(`(document.querySelector("dialog[open] .host-ver details").open = true)`);
  ok((await P.ev(line)).includes(`Run the host's installer (install.sh) again on that host, from where you got it, with --dir ${dir}.`), "HU-by-hand: …by its installer, run again there, on the folder it's in", await P.ev(line));
  await shot("by-hand");
  tellPage({ service: false, ready: "0.1.8", status: "ready 0.1.8" });
  r = await says(/started by hand/);
  ok(r.ok && !(await buttons()).length && (await P.ev(sign)) === null, "HU-no-service: one started by hand: no Update that it would refuse", { line: r.line, b: await buttons() });
  ok(/Stop it where it runs, then run the host's installer/.test(r.line), "HU-no-service-stop: …and it's stopped first: its installer goes over none that runs by hand", r.line);
  tellPage({ service: false, dir: "/srv/a b/it's\nhere" });
  r = await says(/from where you got it\. It keeps/);
  ok(r.ok, "HU-odd-folder: a folder's name that can't stand in a line to run is left out", r.line);
  tellPage({ ready: "0.1.9", status: "ready 0.1.9", note: { kind: "rolled-back", from: "0.1.7", to: "0.1.8", at: 1, text: "the upgrade to 0.1.8 failed: not enough memory; rolled back to 0.1.7." } });
  r = await says(/0\.1\.9 is ready/);
  ok(/0\.1\.8 didn't start there \(not enough memory\), so the host went back to 0\.1\.7\./.test(r.line), "HU-back-and-newer: a newer one ready doesn't hide that the last one failed, nor why", r.line);
  const nasty = `<img src=x onerror="window.__got=1">`, long = `${nasty}\u202e${"very long ".repeat(9000)}`;
  tellPage({ status: `error ${long}` });
  r = await says(/last look for a new version failed/);
  const t = await P.ev(`document.querySelector("dialog[open] .host-ver-more").title`);
  ok(r.ok && t.includes("<img") && t.length < 260 && !t.includes("\u202e"), "HU-untrusted: a host's words are text, cut short, without direction marks", { n: t.length, t: t.slice(0, 80) });
  tellPage({ status: `up to date`, note: { kind: "rolled-back", from: nasty, to: "0.1.8", at: 1, text: `the upgrade to 0.1.8 failed: ${long}; rolled back to 0.1.7.` } });
  r = await says(/0\.1\.8 didn't start there/);
  ok(r.ok && r.line.length < 400, "HU-untrusted-note: …nor those of a rollback's note", { n: r.line.length });
  tellPage({ version: nasty, ready: nasty, draining: { to: nasty, when: nasty, waiting: "lots" } });
  r = await says(/^This page can't read its version$/);
  ok(r.ok && !(await P.ev(`!!window.__got || !!document.querySelector(".host-ver img, .host-page-dlg img")`)), "HU-odd: a version that isn't one is never shown", r.line);

  // (one with no host.check yet, and one from before host.status)
  await close();
  at["host.check"] = () => ({ error: { code: -32601, message: "no method" } });
  await P.navigate(`${site}/agents/?speed=20&again=1`);
  await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  await page(); await says(/Check now/); await press("Check now");
  r = await says(/looks for updates by itself, every hour/);
  ok(r.ok, "HU-no-check: a host that can't be asked to look: it looks by itself", r.line);
  await close();
  at["host.status"] = () => ({ error: { code: -32601, message: "no method" } });
  await P.navigate(`${site}/agents/?speed=20&again=2`);
  await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  await page();
  r = await says(/^Works, but needs an update by hand How to update it/);
  ok(r.ok && !(await buttons()).length, "HU-old: a host from before it could say its version: how to update it there", r.line);
  await shot("too-old");
  { // (on a phone: every word of it, on two lines if need be, also before Updates… is pressed)
    await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(400);
    const v = await P.ev(`(() => { const e = document.querySelector("dialog.host-page-dlg .hp-ver .hp-v"), r = e.getBoundingClientRect(), b = e.parentElement.getBoundingClientRect(); return { text: e.textContent, cut: e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight + 1 || r.bottom > b.bottom + 1 || r.width < 50, lines: getComputedStyle(e).whiteSpace }; })()`);
    ok(v.text === "Works, but needs an update by hand" && !v.cut && v.lines === "normal", "HU-old-phone: …its words whole at a phone's width", v); await shot("too-old-phone");
    await P.send("Emulation.clearDeviceMetricsOverride"); await sleep(200);
  }
  // ---- a host's page closed: nothing of it is kept (each one's line follows the host while it's open)
  delete at["host.status"]; delete at["host.check"];
  await P.navigate(`${site}/agents/?speed=20&again=3`);
  await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  await P.ev(`(window.__was = [], true)`);
  for (let i = 0; i < 8; i++) { await page(); await says(/Check now/); await P.ev(`(window.__was.push(new WeakRef(document.querySelector("dialog.host-page-dlg"))), true)`); await close(); await sleep(60); }
  await P.ev(`(document.getElementById("sb-hosts-btn").click(), true)`); await says(/Check now/); await close(); await sleep(100);
  for (let i = 0; i < 3; i++) { await P.send("HeapProfiler.collectGarbage"); await sleep(150); }
  const left = await P.ev(`window.__was.filter((w) => w.deref()).length`);
  ok(left <= 1, "HU-let-go: eight of a host's pages opened and closed: let go of", left);
  ok(P.errors.length === 0, "HU-errors: no page exceptions", P.errors);
} catch (e) {
  ok(false, `stopped: ${String(e?.stack ?? e).slice(0, 700)}`);
} finally {
  end();
  await B.close();
}
done();
