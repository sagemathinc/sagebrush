// ci: web-runner order=184 runner=bun chrome
// Every entry of Settings' search, gone to by Enter, in headless Chromium against the assembled host with an account signed
// in: what has the focus then is the thing named, and is in sight, on a wide window and on a phone (390 x 740). An entry
// that isn't in WANT below is red: a new one says here where it leads. With a chat of a computer shown, all of them; in a
// new chat there, in this browser's own chat, at Home and on Bookmarks, those of the chat. On a phone, with a file over the
// chat too, those that open the chat list.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-settings-walk.mjs
//   SHOTS=<folder>: a picture of each that is red; ONLY=<part of a name>: those alone
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/test/host-yes.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { check, tempHome } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify;
const { ok, done } = check("agents-settings-walk");
/** What has the focus: `is`, the words of the control itself (its label, its group's); `in`, the title of the window it's in. */
const WANT = {
  "Appearance": { is: /^Appearance/ }, "Terminal colours": { is: /^Terminal/ }, "Voice": { is: /Dictate with the microphone/ }, "Notifications": { is: /Tell me on the desktop/ },
  "Wakes a day": { is: /^Wakes a day on lab box, at most/ }, "Wakes a day for each paid chat": { is: /^Wakes a day on lab box for each chat with a paid OpenRouter model/ }, "Pause all wake-ups": { is: /^Pause all wake-ups/ },
  "Agents may read each other's chats": { is: /^They may read each other's chats/ }, "Hold agents' messages to each other": { is: /^Hold their messages to each other/ }, "Messages a day from each other computer": { is: /^Messages a day from each other computer/ },
  "Works with your other computers": { is: /^Its agents share notes and the board with your other computers/ }, "Paired browsers": { is: /\(this browser\)/ }, "Forget a computer": { is: /^Forget lab box$/ },
  "Sign-ins": { in: /^Sign-ins on lab box/ }, "Version and updates": { in: /^Version on lab box/ }, "Memory": { in: /Memory/ },
  "Agent and model": { in: /^Agent and model/ }, "Model settings": { in: /^Model settings/ }, "What it may do": { in: /^What it may do/ }, "What it may use": { in: /^What it may use/ },
  "Open model and its API key": { in: /^(Use an open model|Open model in this browser)$/ },
  "Rename this chat": { is: /^Chat name/ }, "Name and project": { in: /^Name and project/ }, "Project": { in: /^Project/ }, "Import an agent": { in: /^Import an agent/ },
  "Account": { is: /^Account…$/ }, "Sync and storage": { is: /^Sync and storage…$/ }, "Browsers and recovery": { is: /^Browsers and recovery…$/ }, "Sign out everywhere": { is: /^Sign out everywhere…$/ }, "Sign out": { is: /^Sign out$/ }, "Delete account": { is: /^Delete account…$/ },
  "Help": { is: /^Help$/ }, "Add a computer": { in: /computer/i }, "Usage and cost": { in: /Usage/ }, "Activity": { in: /Activity/ },
};
const KEYS = "Open model and its API key";
const OF_CHAT = ["Agent and model", "Model settings", "What it may do", "What it may use", "Rename this chat", "Name and project", "Project"];

let dist;
const port = await startServe(() => (dist = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") return Response.json({ account_id: "acct-1", name: "Ada", email: "ada@example.com", usage: 0, limits: null });
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), h = new Headers(a.headers);
  for (const x of ["content-encoding", "content-length", "transfer-encoding"]) h.delete(x);
  return new Response(a.body, { status: a.status, headers: h });
} });
const origin = `http://127.0.0.1:${site.port}`, home = tempHome("sb-settings-walk-"), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log"); writeFileSync(join(home, "notes.txt"), "a line of notes\n");
const call0 = VerbTable.prototype.call; let table, ctx0;
VerbTable.prototype.call = async function (name, raw, ctx) { table = this; if (name === "sensor.list") ctx0 = ctx; return call0.call(this, name, raw, ctx); };
const H = await startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), port: 0, origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const src = readFileSync(join(here, "settings/list.ts"), "utf8"), words = [...new Set([..."abcdefghijklmnopqrstuvwxyz", ...[...src.matchAll(/"([^"\n]*)"/g)].flatMap((m) => m[1].toLowerCase().split(/[^a-z]+/)).filter((w) => w.length > 2)])];
let chat, pairing;

async function walk(W, HT) {
  const B = await browser({ plain: true }), at = `${W} px`;
  try {
    const P = await B.tab();
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: false }); });
    const seen = async (e, ms = 8000) => { try { await P.until(e, ms); return true; } catch { return false; } };
    const S = `document.querySelector("dialog.om-set-dlg[open]")`;
    await P.open(`${origin}/agents/?setup=1`); await sleep(800);
    await P.ev(`(localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
    // (one after the other: a new link ends the one before)
    const before = pairing;
    let paired; pairing = new Promise((r) => (paired = r));
    await before;
    try {
      await P.open(`${origin}/agents/?ui=next&speed=20#${H.transport.pairing().query}`);
      await seen(`!!document.querySelector("dialog[open] .sb-yes")`, 15000); await P.ev(`(document.querySelector("dialog[open] .sb-yes")?.click(), true)`);
      if (!(await seen(`!!document.querySelector("#threads .thost .conn.on")`, 20000))) throw new Error("not paired: " + await P.ev("document.body.innerText.slice(0, 300)"));
    } finally { paired(); }
    // (made as the page would: once it has asked the host for something itself, a moment after it's connected)
    for (const t = Date.now(); !ctx0 && Date.now() - t < 20_000; ) await sleep(50);
    chat ??= call0.call(table, "chat.create", { agent: "claude", title: "harbor" }, ctx0).then((r) => r.result.conversation.id);
    const its = `document.querySelector('#threads .thread[data-thread="${await chat}"]')`;
    await P.send("Emulation.setDeviceMetricsOverride", { width: W, height: HT, deviceScaleFactor: 1, mobile: W < 600 });
    const key = async (k, c) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: c, ...(k === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }); };
    const start = async (where) => {
      await P.open(`${origin}/agents/?ui=next&speed=20&n=${Math.random()}${where === "browser" ? "&chat" : ""}`);
      await seen(`!!document.querySelector("#threads .thost .conn.on")`, 15000); await seen(`!!${its}`);
      if (where !== "browser") { await P.ev(`(${its}.click(), true)`); await seen(`${its}?.classList.contains("on")`); }
      if (where === "home") { await P.ev(`(document.querySelector("#brand").click(), true)`); await seen(`document.body.classList.contains("file-main")`); }
      if (where === "bookmarks") { await P.ev(`(document.querySelector("#side-marks").click(), true)`); await seen(`document.querySelector("#side-marks").getAttribute("aria-current") === "page"`); }
      if (where === "board") { await P.ev(`(document.querySelector("#side-board").click(), true)`); await seen(`document.querySelector("#side-board").getAttribute("aria-current") === "page"`); }
      if (where === "new") { await P.ev(`(document.querySelector('#threads .thost [aria-label^="New"], #threads .thost [title^="New"]').click(), true)`); await seen(`!${its}?.classList.contains("on")`); await sleep(300); }
      await seen(`!!document.querySelector("#acctslot .sbacct-btn")`);
      // (a file its agent opens while Settings is: from the list of files here, which a phone doesn't show)
      if (where === "file") {
        const size = (width, height) => P.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 }), row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.path?.split("/").pop() === "notes.txt")`;
        await size(1400, 900); await seen(`!!${row}`); await P.ev(`(${row}.click(), true)`);
        const there = await seen(`/a line of notes/.test(document.querySelector("#artifacts")?.innerText ?? "")`);
        await size(W, HT); await sleep(300);
        if (!there) throw new Error("the file didn't open");
      }
    };
    const open = async (q) => {
      await P.ev(`(document.querySelector("#acctslot .sbacct-btn").click(), [...document.querySelectorAll(".sbacct-menu [role=menuitem]")].find((b) => b.textContent === "Settings…").click(), true)`);
      if (!(await seen(`!!${S}`))) throw new Error("Settings didn't open");
      await P.ev(`(${S}.querySelector(".set-find input").focus(), true)`);
      if (q) await P.send("Input.insertText", { text: q });
    };
    const LIST = `[...${S}.querySelectorAll(".set-found button")].map((b) => [b.firstChild.textContent, b.querySelector("small").textContent])`;
    /** every entry there is, by asking for every word the list has */
    const entries = async () => { const all = new Map(); for (const l of await P.ev(`(${J(words)}).map((w) => { const i = ${S}.querySelector(".set-find input"); i.value = w; i.dispatchEvent(new Event("input")); return ${LIST}; })`)) for (const [n, w] of l) all.set(`${n} | ${w}`, [n, w]); return [...all.values()]; };
    // (what has the focus: its words, its window's title, and whether it's in sight, nothing over it)
    const NOW = `(() => {
      const e = document.activeElement; if (!e || e === document.body) return { none: true, dlg: document.querySelector("dialog[open]")?.innerText.slice(0, 80) };
      const f = e.matches("input[type=checkbox], input[type=radio]") ? e.closest("label") ?? e : e, r = f.getBoundingClientRect();
      const y = Math.max(r.top + 2, Math.min(r.top + r.height / 2, r.top + 12)), hit = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + Math.min(r.width / 2, 40))), y);
      const win = e.closest("dialog, [role=dialog]");
      return { sight: r.width > 0 && r.height > 0 && r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && y <= innerHeight && !!hit && (f.contains(hit) || hit.contains(f)),
        box: [r.left, r.top, r.right, r.bottom].map(Math.round), is: [e.closest("[role=radiogroup]")?.getAttribute("aria-label"), e.getAttribute("aria-label") || f.innerText].filter(Boolean).join(" ").trim().slice(0, 300),
        in: [...(win?.querySelectorAll("h1, h2, h3") ?? [])].find((h) => h.checkVisibility())?.innerText ?? win?.getAttribute("aria-label") ?? "" };
    })()`;
    const right = (w, r) => !r.none && r.sight && (w.is ? w.is.test(r.is) : w.in.test(r.in));
    async function go(where, n, w) {
      const id = `SW-${where}-${W}`;
      await start(where); await open(n);
      const i = (await P.ev(LIST)).findIndex((x) => x[0] === n && x[1] === w);
      if (i < 0) return ok(false, `${id}: “${n}” (${w}) is found by its own name`);
      for (let j = 0; j <= i && i > 0; j++) await key("ArrowDown", 40);
      await key("Enter", 13);
      const want = WANT[n];
      let r;
      for (const t = Date.now(); Date.now() - t < 6000; await sleep(60)) if (right(want, (r = await P.ev(NOW)))) break;
      // (and stays so, as the rest of that window is filled)
      await sleep(500); r = await P.ev(NOW);
      ok(right(want, r), `${id}: “${n}” (${w}): Enter puts the keyboard on it, in sight`, r);
      if (process.env.SHOTS && !right(want, r)) writeFileSync(join(process.env.SHOTS, `${where}-${W}-${n.replace(/\W+/g, "-")}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    }
    const its4 = { chat: ["Agent and model", "What it may do", "Rename this chat", "Name and project"], new: ["Agent and model"], browser: ["What it may use", "Rename this chat", "Project"], home: [], bookmarks: [] };
    for (const where of ["chat", "new", "browser", "home", "bookmarks"]) {
      await start(where); await open("");
      const all = await entries(), names = all.map(([n]) => n), of = names.filter((n) => OF_CHAT.includes(n));
      ok(names.every((n) => WANT[n]), `SW-${where}-${W}: the test knows where each of the ${all.length} entries leads`, names.filter((n) => !WANT[n]));
      ok(!its4[where].length ? !of.length : its4[where].every((n) => of.includes(n)), `SW-${where}-${W}: ${!its4[where].length ? "no chat is shown, and nothing of one is offered" : "what the chat shown has"}`, of);
      for (const [q, want] of [["API key", ["browser", "home", "bookmarks"].includes(where) ? KEYS : "Agent and model"], ["theme", "Appearance"]]) {
        await P.ev(`(() => { const i = ${S}.querySelector(".set-find input"); i.value = ${J(q)}; i.dispatchEvent(new Event("input")); })()`);
        const got = (await P.ev(LIST)).map(([n]) => n);
        ok(got.includes(want), `SW-${where}-${W}: “${q}” finds ${want}`, got);
      }
      if (where === "chat") {
        ok(names.includes("Help"), `SW-help-${W}: Help in Settings search`);
        ok(all.length >= 18, `SW-${where}-${W}: all the entries there are`, names);
        ok(!names.includes("Browsers and recovery"), `SW-${where}-${W}: an account with no list of browsers: not offered`);
      }
      for (const [n, w] of all) if (WANT[n] && (where === "chat" || OF_CHAT.includes(n) || n === KEYS) && (!process.env.ONLY || n.includes(process.env.ONLY))) await go(where, n, w);
    }
    // (from a place over the chats: the new chat it makes is the one shown once that window is closed, and the address says so)
    for (const where of ["bookmarks", "board"]) {
      const id = `SW-${where}-${W}`, shown = `[...document.querySelectorAll("#side-marks, #side-board")].some((b) => b.getAttribute("aria-current") === "page")`;
      await start(where); await open(KEYS); await key("Enter", 13);
      const win = `!!document.querySelector('[role=dialog][aria-label="Open model"]')?.checkVisibility()`;
      const opened = await seen(win, 6000);
      await sleep(300); await key("Escape", 27); await seen(`!(${win}) && !document.querySelector("dialog[open]")`); await sleep(400);
      // (the box: the plain one, or the Markdown editor in its place, which has a textarea only while it's written in)
      const now = await P.ev(`({ over: ${shown}, box: [...document.querySelectorAll("#editor :is(textarea, [role=textbox])")].some((e) => e.checkVisibility()), search: location.search })`);
      ok(opened && !now.over && now.box && new URLSearchParams(now.search).has("chat") && !new URLSearchParams(now.search).has(where), `${id}: “${KEYS}”: its window closed, the new chat is in sight and in the address`, { opened, ...now });
    }
    // ---- the page behind changes while something is found: another chat shown, its agent's line drawn late
    {
      const id = `SW-changed-${W}`, T = Date.now() - 600_000, c = (id, title, more) => ({ id, title, named: true, applied_seq: 0, artifacts: [], closed: [], entries: [{ kind: "user", id: `${id}-u`, text: "begin", mode: "sent", time: T }], ...more });
      const saved = { current: "c-om", threads: [c("c-om", "With a model", { openModel: { provider: "endpoint", base: "http://127.0.0.1:1/v1", model: "tiny", name: "tiny" } }), c("c-none", "With none")] };
      await P.ev(`(async () => { await window.__sbChatStore?.flush(); localStorage.setItem("sagebrush-agents-preview-v1", ${J(J(saved))}); return true; })()`);
      const line = `!!document.querySelector("#agent-opts .om-line")?.checkVisibility()`, onChat = (x) => `document.querySelector("#threads .thread.on")?.dataset.thread === ${J(x)}`, FOUND = async () => (await P.ev(LIST)).map(([n]) => n);
      await P.open(`${origin}/agents/?ui=next&speed=20&chat=c-om`);
      const a0 = await seen(`${onChat("c-om")} && ${line}`, 15000); await sleep(1000); // (its place is in the address: the next chat is a step of its own)
      await P.ev(`(document.querySelector('#threads .thread[data-thread="c-none"]').click(), true)`); const b0 = await seen(`${onChat("c-none")} && !(${line})`); await sleep(400);
      await open("API key"); const f0 = await FOUND();
      await P.ev(`(${S}.querySelector(".set-found button").focus(), window.__same = true, history.back(), true)`); const back = await seen(`window.__same && ${onChat("c-om")} && ${line}`); await sleep(300);
      if (!(await P.ev(`!!${S}`))) throw new Error("Settings is gone after Back: " + J({ a0, b0, back, f0, now: await P.ev(`({ same: !!window.__same, at: location.search })`) }));
      const f1 = await FOUND(), box = await P.ev(`document.activeElement === ${S}.querySelector(".set-find input")`);
      await key("Enter", 13); await sleep(800); const went = await P.ev(NOW);
      ok(a0 && b0 && back && f0.includes(KEYS) && !f1.includes(KEYS) && f1[0] === "Model settings" && box && /^Model settings/.test(went.in), `${id}: “API key” found in one chat, then Back to one with a model: its own Model settings is found, and Enter opens that`, { a0, b0, back, f0, f1, box, went });
      // (the file with that line held back, as on a slow line)
      let let1; const held = new Promise((r) => (let1 = r)), hold = (m) => { if (m.sessionId === P.sessionId && m.method === "Fetch.requestPaused") void held.then(() => P.send("Fetch.continueRequest", { requestId: m.params.requestId }).catch(() => {})); };
      B.handlers.add(hold); await P.send("Network.setCacheDisabled", { cacheDisabled: true }); await P.send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/open-models*.js*" }] });
      await P.open(`${origin}/agents/?ui=next&speed=20&chat=c-om&n=${Math.random()}`); const a1 = await seen(onChat("c-om"), 15000); await seen(`!!document.querySelector("#acctslot .sbacct-btn")`);
      await open("API key"); const l0 = await FOUND(), early = await P.ev(line);
      let1(); const drawn = await seen(line); await sleep(300); const l1 = await FOUND();
      ok(a1 && !early && !l0.includes("Model settings") && drawn && l1.includes("Model settings"), `${id}: “API key” typed before the model's line is there: Model settings is found once it is`, { a1, early, l0, drawn, l1 });
      await P.send("Fetch.disable"); B.handlers.delete(hold); await P.send("Network.setCacheDisabled", { cacheDisabled: false });
    }
    if (W < 600) for (const [n, w] of [["Account", "Your account's menu"], ["Rename this chat", "“harbor”, this chat"]]) await go("file", n, w);
    ok(!P.errors?.length, `SW-errors-${W}: no error in the page`, P.errors);
  } catch (e) { ok(false, `stopped early at ${at}`, String(e?.stack ?? e).slice(0, 600)); }
  finally { await B.close(); }
}
try { await Promise.all([walk(1400, 900), walk(390, 740)]); }
finally { try { H.stop(); } catch {} site.stop(true); dist.kill(); }
done();
