// ci: web-artifacts.1 order=99 runner=bun chrome
// The next UI's dialogs and menus, each opened as a person does, in headless Chromium with a host paired: nothing on the
// page moves for one, and it keeps its place; its main button is the one green; its words can be read (contrast);
// Escape closes it, and the keyboard is back where it was opened from. SHOTS=dir keeps a picture of each.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-dialogs.mjs
import "../own-home.mjs";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";
import { startHost } from "../../host/src/main.ts";
import { chatId, synthChat } from "../../host/test/synth-chats.mjs";

const here = new URL(".", import.meta.url).pathname, STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify;
let failures = 0;
const ok = (id, c, msg, detail) => { console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + J(detail).slice(0, 900) : ""}`); if (!c) failures++; };

let server, H, B;
const home = mkdtempSync(join(tmpdir(), "sb-agents-dialogs-"));
try {
  const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  const site = `http://127.0.0.1:${port}`;
  process.env.STUB_LOG = join(home, "stub.log");
  const dir = join(home, ".sagebrush-host"), HC = chatId(1);
  synthChat(join(dir, "chats"), { id: HC, title: "On the host", turns: 2, at: Date.now() - 86_400_000 });
  H = startHost({ dir, name: "lab box", home, work: join(home, "work"), origins: [site], site, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, release: { version: "0.1.37", keys: { active: "", recovery: "" }, channel: "dev", service: false }, log: () => {}, port: 0 });
  B = await browser();
  const P = await B.tab(), seen = async (f, ms = 5000) => { try { await P.until(f, ms); return true; } catch { return false; } };
  // (signed in, as the site would say)
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const f = window.fetch; window.fetch = (u, o) => (String(u?.url ?? u).includes("/api/share/me") ? Promise.resolve(Response.json({ name: "Ada", email: "ada@example.org", account_id: "a1" })) : f(u, o)); })();` });
  await P.send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
  await P.navigate(`${site}/agents/?speed=20&chat`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  await P.navigate(`${site}/agents/?speed=20&chat&pair#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector("dialog[open] .sb-yes")`, 10_000);
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  await P.until(`!!document.querySelector('#threads .thread[data-thread="${HC}"]')`, 15_000);

  // ---- what each is held to
  const TOP = `[...document.querySelectorAll('dialog[open], .cl-dlg > *, .om-dlg > *, .sbag-box, .tmenu, #plus-menu, .new-menu, .sbacct-menu:not([hidden]), .mic-ask:not([hidden])')].filter((e) => e.getClientRects().length).at(-1)`;
  const page = () => P.ev(`JSON.stringify([".top", "#new", "#threads", "#side-board", ".composer", "#attach-add", "#send"].map((q) => { const r = document.querySelector(q)?.getBoundingClientRect(); return r ? [q, r.x, r.y, r.width, r.height].map((x) => (typeof x === "number" ? Math.round(x) : x)) : q; }))`);
  const look = () => P.ev(`(() => { const d = ${TOP}; if (!d) return null;
    const rgb = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return m.length < 4 ? [...m, 1] : m; };
    const under = (e) => { for (let x = e; x; x = x.parentElement) { const b = rgb(getComputedStyle(x).backgroundColor); if (b[3] > 0.9) return b; } return [255, 255, 255]; };
    const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const faint = [...d.querySelectorAll("*")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden" && !e.closest(":disabled, label:has(:disabled)")).filter((e) => { const a = lum(under(e)), t = lum(rgb(getComputedStyle(e).color)); return (Math.max(a, t) + 0.05) / (Math.min(a, t) + 0.05) < 4.5; }).map((e) => e.textContent.trim().slice(0, 40));
    const r = d.getBoundingClientRect(), main = [...d.querySelectorAll("button.primary, .sbacct-foot button:last-child")].filter((b) => b.getClientRects().length);
    return { box: [r.x, r.y, r.width, r.height].map(Math.round), faint, main: main.map((b) => getComputedStyle(b).backgroundColor), greens: [...d.querySelectorAll("button")].filter((b) => b.getClientRects().length && getComputedStyle(b).backgroundColor === "rgb(74, 107, 73)").length, inside: d.contains(document.activeElement), words: d.innerText.split(/\\s+/).length }; })()`);
  const press = async (q, button = "left") => {
    const at = await P.ev(`(() => { const e = ${q}; if (!e) return null; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    if (!at) throw new Error("nothing to press: " + q);
    for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button, clickCount: 1 });
    await sleep(80);
  };
  const $ = (q) => `document.querySelector(${J(q)})`, item = (within, re) => `[...document.querySelectorAll(${J(within + " button")})].find((b) => ${re}.test(b.textContent) && b.getClientRects().length)`;
  const GREEN = "rgb(74, 107, 73)";
  /** `steps` pressed one after another open it; Escape closes it, back on `back`; it has a main button or not. */
  async function check(id, what, steps, back, { main = 0, words = 80 } = {}) {
    const before = await page();
    try { for (const [q, button] of steps) await press(q, button); } catch (e) { ok(id, false, `${what}: opens`, String(e.message)); return; }
    await seen(`!!${TOP}`);
    const a = await look();
    await sleep(700);
    const b = await look(), after = await page();
    if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${id}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    ok(id, !!b && b.inside && J(a.box) === J(b.box) && before === after, `${what}: opens with the keyboard in it, and nothing moves, on the page or in it`, { a, b, before, after });
    ok(`${id}-look`, !!b && !b.faint.length && b.main.length === main && b.greens === main && b.main.every((c) => c === GREEN) && b.words <= words, `…its main button the one green, its words few and easy to read`, b);
    await P.key("Escape");
    // (a dialog's "close" comes just after it's gone, and gives the keyboard back)
    const gone = await seen(`!${TOP}`, 1500) && (await seen(`!!document.activeElement?.matches(${J(back)})`, 1500), true), at = await P.ev(`(document.activeElement?.matches(${J(back)}) || document.activeElement?.outerHTML.slice(0, 120))`);
    ok(`${id}-esc`, gone && at === true, `…Escape closes it, back where it was opened`, { gone, at });
    await P.ev(`(document.querySelectorAll("dialog[open]").forEach((d) => d.close()), true)`);
  }
  await P.navigate(`${site}/agents/?speed=20&chat=${HC}`);
  await P.until(`!!${$(".sbacct-btn")} && !!${$("#threads .thost .conn.on")} && /Question 2/.test(${$("#log")}.innerText)`, 15_000);
  await sleep(1500);

  const row = $(`#threads .thread[data-thread="${HC}"]`), ACC = ".sbacct-btn", WHO = "#who";
  // (22 before; and the label "Name for messages" and "New project…", which are new things to choose there)
  await check("DG-new", "＋ New chat", [[$("#new")]], "#new", { words: 30 });
  await check("DG-hosts", "Your hosts", [[$("#sb-hosts-btn")]], "#sb-hosts-btn");
  await check("DG-hosts-new", "Add a computer…, from ＋ New chat", [[$("#new")], [item(".new-menu", "/Add a computer/")]], "#new");
  await check("DG-chat-menu", "a chat's menu", [[row, "right"]], ".thread");
  await check("DG-agent-menu", "Agent and model…, from it", [[row, "right"], [item(".tmenu", "/Agent and model/")]], ".thread", { main: 1 });
  await check("DG-agent", "the header's agent", [[$(WHO)]], WHO, { main: 1 });
  await check("DG-host", "a host's page", [[$("#threads .thost .thost-name")]], ".thost-name", { main: 1 });
  await check("DG-may", "What it may do…", [[$("#attach-add")], [item("#plus-menu", "/What it may/")]], "#attach-add", { words: 130 });
  await check("DG-mic", "the microphone's question", [[$("#mic")]], "#mic", { main: 1, words: 25 });
  await check("DG-account", "Account…", [[$(ACC)], [item(".sbacct-menu", "/^Account/")]], ACC, { main: 1 });
  // ---- About: which version this page, the site and each host are
  {
    const about = [[$(ACC)], [item(".sbacct-menu", "/^About/")]], rows = `[...document.querySelectorAll("#about-rows > *")].map((r) => r.innerText.replace(/\\s+/g, " ").trim())`, again = item("dialog[open]", "/^Reload$/");
    await check("DG-about", "About…", about, ACC, { words: 60 });
    const names = await (async () => { await press($(ACC)); const l = await P.ev(`[...document.querySelectorAll(".sbacct-menu button")].map((b) => b.textContent.trim())`); await P.key("Escape"); return l; })();
    ok("DG-about-place", /^About/.test(names.at(-2)) && /^Sign out/.test(names.at(-1)), "…the last in the menu before Sign out", names);
    for (const [q] of about) await press(q);
    const host = await seen(`/^lab box host \\d+\\.\\d+\\.\\d+/.test(${rows}.at(-1))`), l = await P.ev(rows), made = JSON.parse(execFileSync("cat", [join(here, "..", "dist", "agents", "build.json")], { encoding: "utf8" }));
    ok("DG-about-says", host && l.length === 3 && (made.commit ? l[0].startsWith(`Page ${made.commit.slice(0, 8)}`) && /, .*\d{4}/.test(l[0]) : l[0] === "Page not known") && l[1] === "Site the same version" && !(await P.ev(`!!${again}`)), "this page's commit and its time, the site's, and each host's version; no Reload where they are the same", { l, made });
    await P.ev(`(window.__copied = "", navigator.clipboard.writeText = async (t) => { window.__copied = t; }, true)`); await press(item("dialog[open]", "/^Copy$/"));
    ok("DG-about-copy", (await P.ev("window.__copied")).split("\n").length === 3 && /^Page: /.test(await P.ev("window.__copied")) && /\nlab box: host \d/.test(await P.ev("window.__copied")), "Copy: all of it as text", await P.ev("window.__copied"));
    await P.key("Escape");
    await P.ev(`(() => { const f = window.fetch; window.fetch = (u, o) => (String(u?.url ?? u).endsWith("/build.json") ? Promise.resolve(Response.json({ build: "0123456789abcdef", commit: "${"ab".repeat(20)}", at: "2027-01-02T20:00:00.000Z" })) : f(u, o)); return true; })()`);
    for (const [w, h] of [[1500, 900], [390, 780], [223, 446]]) {
      await P.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 }); await sleep(200);
      if (w < 900) await P.ev(`(document.querySelector("#menu")?.click(), true)`); await sleep(300);
      for (const [q] of about) await press(q);
      const newer = await seen(`/^Site abababab, /.test(${rows}[1]) && !!${again}`), fits = await P.ev(`(() => { const d = document.querySelector("dialog[open]"), r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && d.scrollWidth <= d.clientWidth + 1; })()`);
      ok(`DG-about-newer-${w}`, newer && fits, "a newer one on the site: which, with Reload beside it, inside the window", { l: await P.ev(rows), fits });
      if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `about-${w}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
      await P.ev(`(document.querySelectorAll("dialog[open]").forEach((d) => d.close()), document.body.classList.remove("nav-open"), true)`);
    }
    await P.send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(200);
  }
  await check("DG-out", "Sign out", [[$(ACC)], [item(".sbacct-menu", "/^Sign out/")]], ACC, { main: 1 });
  ok("DG-out-stays", await P.ev(`!!${$(ACC)} && !!${row}`), "…and nobody is signed out by it");

  // ---- a chat of this browser's
  await press($("#new")); await press(item(".new-menu", "/^In this browser/"));
  await P.until(`/scripted demo/.test(${$(WHO)}.textContent)`, 5000);
  await sleep(500);
  const own = `document.querySelector("#threads .thread.on")`;
  await check("DG-clone", "Clone…", [[own, "right"], [item(".tmenu", "/^Clone/")]], ".thread", { main: 1, words: 40 });
  await check("DG-connect", "Connect sagebrush-agent…", [[$(WHO)], [item("#who-info", "/^Connect sagebrush/")]], WHO, { main: 1 });
  await check("DG-uses", "What it may use…", [[$("#attach-add")], [item("#plus-menu", "/What it may/")]], "#attach-add");
  // (Enter in the clone's name makes it)
  await press(own, "right"); await press(item(".tmenu", "/^Clone/")); await press($(".cl-title"));
  await P.key("Enter");
  ok("DG-clone-enter", await seen(`!${$(".cl-dlg")} && /\\(clone\\)/.test(${own}?.textContent)`), "Enter in the clone's name makes it");

  await press($(ACC)); await press(item(".sbacct-menu", "/^About/"));
  const named = await seen(`document.querySelector("dialog[open] #about-rows")?.textContent.includes("lab box")`);
  await P.ev(`(localStorage.removeItem("sb-hosts-v1"), dispatchEvent(new CustomEvent("sb-hosts-forgotten", { detail: "out" })), true)`);
  ok("DG-about-forgotten", named && await seen(`!document.querySelector("#about-rows")`), "About closes with the computers it listed when another tab signs out");
} catch (e) {
  ok("DG-ran", false, "the suite ran", String(e?.stack ?? e));
} finally {
  try { await B?.close(); } catch {}
  try { H?.stop(); } catch {}
  server?.kill("SIGKILL");
  rmSync(home, { recursive: true, force: true });
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
