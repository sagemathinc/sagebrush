// ci: web-hosts.1 order=61 runner=bun chrome
// How fast the subscriptions are used, at the top of the Usage window (web/agents/usage/rate.ts, weeks.ts), in headless
// Chromium against three assembled hosts (host/src/main.ts): two whose answers are made up here, one with its clock two
// hours ahead, and one too old to be asked. What's left, used and renewed, whether it lasts, each subscription by its next
// reset, one that is signed in on two hosts once; what isn't known said to be so; on a phone too. PICS=<folder>: pictures.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-usage-rate.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { paidLine } from "./usage/line.ts";
import { weekRate } from "../workspace/agent-chat/week-rate.ts";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url)), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify;
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + J(detail).slice(0, 900) : ""}`); };

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port, origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-rate-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// ---- the hosts. Tuesday, 8 PM where the page is; each answers with `weeks[name]`, by its own clock
const HOUR = 3_600_000, NOW = Date.UTC(2026, 11, 30, 4), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname, homes = [], weeks = {}, tables = new Map(), { register, call } = VerbTable.prototype;
let making = "", asks = 0;
VerbTable.prototype.register = function (v) { tables.set(this, making); if (making !== "old mac" || !v.name.startsWith("usage.")) register.call(this, v); };
VerbTable.prototype.call = async function (name, ...a) { const w = name === "usage.weeks" && weeks[tables.get(this)]; if (!w) return call.call(this, name, ...a); asks++; const r = await w(); return r.error ? r : { result: r }; };
const host = (name) => {
  const home = mkdtempSync(join(tmpdir(), "sb-agents-hrate-")); homes.push(home); making = name;
  return startHost({ dir: join(home, ".sagebrush-host"), name, home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
};
const AHEAD = 2 * HOUR;
/** left now, hours to its reset, and what of it was used since yesterday */
const sub = (agent, id, of, left, hours, day, more = {}) => ({ agent, id, of, samples: [[NOW - 24 * HOUR, 1 - left - day, NOW + hours * HOUR], [NOW - 60_000, 1 - left, NOW + hours * HOUR]], ...more });
const by = (ms, l) => l.map((s) => ({ ...s, ...(s.limited ? { limited: s.limited + ms } : {}), samples: s.samples.map(([t, used, resets]) => [t + ms, used, resets + ms]) }));
let since = NOW - 120 * HOUR;
const lab = [sub("claude", "default", "c1", 0.41, 25, 0.14), sub("claude", "work", "c2", 0.75, 9, 0.05), sub("codex", "default", "x1", 0.22, 92, 0.5)];
let labNow = lab;
weeks["lab box"] = () => ({ now: NOW, since, subs: labNow });
weeks["far box"] = () => ({ now: NOW + AHEAD, since: since + AHEAD, subs: by(AHEAD, [sub("claude", "default", "c1", 0.41, 25, 0.14), { agent: "claude", id: "spare", samples: [] }, sub("codex", "default", "x2", 0.34, 138, 0.3)]) });
const hosts = ["lab box", "far box", "old mac"].map(host);
VerbTable.prototype.register = register;

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const exceptions = [], waiting = new Map();
  cdp.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id)); else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(J({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const seen = async (expr, ms = 10_000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await ev(expr).catch(() => false)) return true; return false; };
  const until = async (expr, ms = 20_000) => { if (!(await seen(expr, ms))) throw new Error("timeout: " + expr); };
  await send("Runtime.enable"); await send("Page.enable"); await plainBox(send);
  const size = (width, height, mobile = false) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  await size(1280, 900); await send("Emulation.setTimezoneOverride", { timezoneId: "America/Los_Angeles" });
  const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); await until(`document.readyState === "complete" && !!document.querySelector("#editor .mb, #editor textarea")`); await sleep(300); };
  const shot = async (name) => { if (process.env.PICS) writeFileSync(join(process.env.PICS, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const D = "dialog.win", clock = (at) => ev(`(Date.now = () => ${at}, true)`), press = (k) => ev(`(document.querySelector(${J(`${D} [data-key="${k}"]`)})?.focus(), document.querySelector(${J(`${D} [data-key="${k}"]`)})?.click(), true)`);
  const block = (p) => `document.querySelector('${D} .pace[aria-label="${p} subscriptions"]')`, words = (p, q) => ev(`(${block(p)}?.querySelector("${q}")?.innerText ?? "").replace(/\\s+/g, " ").trim()`);
  const tiles = (p) => ev(`[...(${block(p)}?.querySelectorAll(".pace-tiles > div") ?? [])].map((x) => [...x.children].map((y) => y.innerText.replace(/\\s+/g, " ").trim()).join(": "))`);
  const rows = (p) => ev(`[...(${block(p)}?.querySelectorAll(".pace-sub") ?? [])].map((x) => [...x.children].filter((y) => !y.matches(".pace-bar")).map((y) => y.innerText.trim()).filter(Boolean).join(", "))`);
  const open = async () => { await ev(`(document.querySelector("#usage-btn").click(), true)`); await until(`!!document.querySelector("${D}[open]")`); }, shut = async () => { await press("close"); await until(`!document.querySelector("${D}")`); };

  await go(`${origin}/agents/connect/`).catch(() => {});
  await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  for (const [i, h] of hosts.entries()) {
    await go(`${origin}/agents/?speed=20&p=${i + 1}#${h.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`); await ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
    await until(`[...document.querySelectorAll("#threads .thost")].some((x) => x.innerText.toLowerCase().includes("${["lab box", "far box", "old mac"][i]}") && x.querySelector(".conn.on"))`);
  }
  await clock(NOW); await open();
  ok("UR-both", await seen(`${block("Claude")}?.querySelectorAll(".pace-sub").length === 3 && ${block("Codex")}?.querySelectorAll(".pace-sub").length === 2`), "Claude and Codex, each on its own; a subscription signed in on two hosts is there once", [await rows("Claude"), await rows("Codex")]);
  await seen(`!!document.querySelector("${D} .pace-not")`);
  ok("UR-first", await ev(`document.querySelector("${D} .win-body").firstElementChild === ${block("Claude")}`), "first in the window");

  // (1.16 of two known; 0.19 used since yesterday; two renew in a week)
  const claude = await tiles("Claude"), codex = await tiles("Codex");
  ok("UR-more", (await words("Claude", ".pace-state")) === "Room to use more" && claude.length === 4 && claude[0] === "weekly limits left: 1.2 of 2" && claude[1] === "used, last 24 h: 0.19 a day" && claude[2] === "renewed: 0.29 a day" && /^would last the week: 0\.\d\d a day$/.test(claude[3]), "in a few words, then what's left, used, renewed, and what would last", [await words("Claude", ".pace-state"), claude]);
  // (0.56 left at 0.8 a day: 17 hours)
  ok("UR-out", (await words("Codex", ".pace-state")) === "Runs out Wed 1 PM" && codex[0] === "weekly limits left: 0.6 of 2" && codex[1] === "used, last 24 h: 0.8 a day", "…when it runs out, where the person is", [await words("Codex", ".pace-state"), codex]);
  ok("UR-icon", await ev(`[...document.querySelectorAll("${D} .pace-state")].every((x) => !!x.querySelector("svg path")) && ${block("Claude")}.querySelector(".pace-state path").getAttribute("d") !== ${block("Codex")}.querySelector(".pace-state path").getAttribute("d")`), "the state has a shape of its own, not only a colour");
  const g = await ev(`["Claude", "Codex"].map((p) => { const b = document.querySelector('${D} .pace[aria-label="' + p + ' subscriptions"]'), r = (q) => b.querySelector(q).getBoundingClientRect(), t = r(".pace-track"); return { used: r(".pace-used").width / t.width, lasts: (r(".pace-tick").left + 1 - t.left) / t.width, over: b.querySelector(".pace-over") ? r(".pace-over").width / t.width : 0, inside: r(".pace-lasts").left >= t.left && r(".pace-lasts").right <= t.right, label: b.querySelector(".pace-gauge").getAttribute("aria-label") }; })`);
  ok("UR-gauge", g[0].used < g[0].lasts && g[1].used > g[1].lasts && !g[0].over && Math.abs(g[1].over - (g[1].used - g[1].lasts)) < 0.01 && g.every((x) => x.inside && x.lasts > 0 && x.lasts < 1) && /^Used a day: 0\.8\. What would last the week: 0\.\d\d a day\.$/.test(g[1].label), "the pace against the mark at what lasts, what goes beyond it drawn as such, and in words for who can't see it", g);
  const rowsNow = await rows("Claude");
  ok("UR-rows", J(rowsNow) === J(["work, 75% left, resets Wed 5 AM, 68% unused then", "lab box's own, 41% left, resets Wed 9 PM, 28% unused then", "spare, not reported yet"]), "each by its next reset, what will be unused then; one with no number yet last, never 0%", rowsNow);
  ok("UR-clock", J(await rows("Codex")) === J(["lab box's own, 22% left, resets Sat 4 PM", "far box's own, 34% left, resets Mon 2 PM"]), "a host whose clock is ahead: its times are moved to this one's", await rows("Codex"));
  ok("UR-empty", await ev(`(() => { const l = [...${block("Claude")}.querySelectorAll(".pace-sub")], b = l[2].querySelector(".pace-bar"); return b.matches(".unknown") && !b.children.length && Math.abs(l[0].querySelector(".pace-bar i").getBoundingClientRect().width / l[0].querySelector(".pace-bar").getBoundingClientRect().width - 0.75) < 0.02; })()`), "its bar is an empty outline; the others are filled by what's left");
  ok("UR-old", await seen(`/Subscriptions on old mac aren't counted\\./.test(document.querySelector("${D} .pace-not")?.innerText ?? "")`), "a host too old to say is named", await ev(`document.querySelector("${D} .pace-not")?.innerText`));
  const S = `[...document.querySelectorAll("${D} .use-subscription")].map((x) => x.innerText.replace(/\\s+/g, " ").trim())`;
  ok("UR-five", await seen(`${S}.some((x) => x.includes("lab box's own")) && ${S}.filter((x) => x.includes("lab box's own") || x.includes("far box's own")).every((x) => x.includes("5-hour") && !x.includes("Week")) && ${S}.filter((x) => x.includes("old mac's own")).every((x) => x.includes("Week"))`), "below, only the 5 hours of those; the week too of the host that isn't counted", await ev(S));
  await shot("rate-1280-light");

  // ---- how it's counted: only when asked
  ok("UR-quiet", await ev(`!document.querySelector("${D} .pace-note")`), "nothing explains itself unasked");
  await press("pace how claude");
  ok("UR-how", await seen(`/Used is counted since Mon 8 PM/.test(${block("Claude")}.querySelector(".pace-note")?.innerText ?? "") && !${block("Codex")}.querySelector(".pace-note") && document.activeElement?.dataset.key === "pace how claude" && document.activeElement.getAttribute("aria-expanded") === "true"`), "the question mark says how it's counted and since when", await words("Claude", ".pace-note"));
  await press("pace how claude");

  // ---- more is heard with the window open
  const asked = asks; labNow = lab.map((s) => (s.id === "work" ? sub("claude", "work", "c2", 0.55, 9, 0.25) : s)); await clock(NOW + 10_000);
  hosts[0].accounts.report("claude", "default", { rateLimitType: "five_hour", utilization: 0.42, resetsAt: Math.floor(Date.now() / 1000) + 900 });
  ok("UR-told", (await seen(`${block("Claude")}?.innerText.includes("55% left")`)) && asks > asked, "a subscription's use changes: the window has it without being opened again", await rows("Claude"));

  // ---- many of them; one that takes no turn for now
  await shut(); await clock(NOW);
  labNow = [...lab, ...[1, 2, 3, 4, 5].map((i) => sub("claude", `team-${i}`, `t${i}`, 0.5, 30 + i, 0.1, i === 1 ? { limited: NOW + 2 * HOUR } : {}))];
  await open(); await seen(`${block("Claude")}?.querySelectorAll(".pace-sub").length === 6`);
  const few = await rows("Claude");
  ok("UR-few", few.length === 6 && few[2] === "team-1, 50% left, resets Thu 3 AM, limited until 10 PM", "the first six, and until when one of them is limited", few);
  await press("pace all claude");
  ok("UR-all", (await seen(`${block("Claude")}?.querySelectorAll(".pace-sub").length === 8`)) && await ev(`document.activeElement?.dataset.key === "pace all claude" && document.activeElement.innerText === "Show fewer"`), "Show all: all of them, with the focus where it was", await rows("Claude"));

  // ---- one of them has no number yet: the others run out
  await shut(); labNow = [...lab, { agent: "codex", id: "new", samples: [] }]; await open();
  ok("UR-known", await seen(`${block("Codex")}?.querySelector(".pace-state")?.innerText.trim() === "2 of 3 run out Wed 1 PM"`), "one has no number yet: how many of them run out is said, not all", await words("Codex", ".pace-state"));
  // (0.15 and a little: what's shown lasts)
  const most = Number(/([\d.]+) a day$/.exec((await tiles("Codex"))[3])?.[1]), real = weekRate([[0.22, 92], [0.34, 138]].map(([left, h], i) => ({ name: `${i}`, since: NOW - 120 * HOUR, samples: [{ t: NOW - 60_000, used: 1 - left, resets: NOW + h * HOUR }] })), NOW).lasts;
  ok("UR-down", most <= real && real - most < 0.01, "what would last is rounded down", [most, real]);
  labNow = [...lab, ...[1, 2, 3, 4, 5].map((i) => sub("claude", `team-${i}`, `t${i}`, 0.5, 30 + i, 0.1, i === 1 ? { limited: NOW + 2 * HOUR } : {}))]; await shut(); await open(); await seen(`${block("Claude")}?.querySelectorAll(".pace-sub").length === 6`);

  // ---- a phone, dark
  await size(360, 740, true); await ev(`(document.documentElement.dataset.theme = "dark", true)`); await sleep(300);
  ok("UR-phone", await ev(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("${D} .pace, ${D} .pace *")].every((x) => { const r = x.getBoundingClientRect(); return !r.width || (r.left >= 0 && r.right <= innerWidth); }) && [...document.querySelectorAll("${D} .pace-sub > span")].every((x) => x.scrollWidth <= x.clientWidth + 1)`), "on a phone all of it fits, and nothing is cut");
  await shot("rate-360-dark");
  await size(1280, 900); await ev(`(delete document.documentElement.dataset.theme, true)`);

  // ---- the end of a limit, where its program said it; tomorrow's with its day
  for (const [id, unsaid, says] of [["UR-until", {}, "limited until Wed 1 AM"], ["UR-unsaid", { unsaid: true }, "limited"]]) {
    await shut(); labNow = lab.map((s) => (s.of === "c1" ? { ...s, limited: NOW + 5 * HOUR, ...unsaid } : s)); await open();
    const want = `lab box's own, 41% left, resets Wed 9 PM, ${says}`;
    ok(id, await seen(`[...(${block("Claude")}?.querySelectorAll(".pace-sub") ?? [])].some((x) => [...x.children].filter((y) => !y.matches(".pace-bar")).map((y) => y.innerText.trim()).join(", ") === ${J(want)})`), unsaid.unsaid ? "…a guess of its host's isn't told as one" : "limited until when, with the day", await rows("Claude"));
  }

  // ---- times: near the end to the minute; a moment before midnight is the next day's; one from days ago with its date
  const far = weeks["far box"]; weeks["far box"] = () => ({ now: NOW, since, subs: [] });
  await shut(); labNow = [sub("claude", "default", "c1", 0.01, 148 - 1 / 3600, 0.6), { agent: "codex", id: "default", of: "x1", samples: [[NOW - 160 * HOUR, 0.5, NOW + 8 * HOUR]] }]; await open();
  ok("UR-minutes", await seen(`${block("Claude")}?.querySelector(".pace-state")?.innerText.trim() === "Runs out 8:24 PM"`), "24 minutes left: to the minute, never a time that's past", await words("Claude", ".pace-state"));
  ok("UR-midnight", (await rows("Claude"))[0] === "lab box's own, 1% left, resets Jan 5, 12 AM", "a second before midnight: the date and the hour are of the same moment", await rows("Claude"));
  await press("pace how codex");
  ok("UR-date", await seen(`(${block("Codex")}?.querySelector(".pace-note")?.innerText ?? "").includes("the oldest number here is from Dec 23, 4 AM")`), "a number from most of a week ago: its date", await words("Codex", ".pace-note"));

  // ---- some of the use isn't known: a reset with no number for hours before it
  const gap = (agent, of, used) => ({ agent, id: "default", of, samples: [[NOW - 24 * HOUR, 0.6, NOW - 10 * HOUR], [NOW - 60_000, used, NOW + 158 * HOUR]] });
  await shut(); labNow = [gap("claude", "c1", 0.05), gap("codex", "x1", 0.22)]; await open();
  ok("UR-least", (await seen(`${block("Claude")}?.querySelector(".pace-state")?.innerText.trim() === "Measuring since Mon 8 PM"`)) && (await tiles("Claude"))[1] === "used, last 24 h: at least 0.03 a day" && /^Used a day: at least 0\.03\./.test(await ev(`${block("Claude")}.querySelector(".pace-gauge").getAttribute("aria-label")`)) && !/unused then/.test((await rows("Claude"))[0]), "the rate is said as at least that, and nothing follows from it that it leaves open", [await words("Claude", ".pace-state"), await tiles("Claude"), await rows("Claude")]);
  ok("UR-by", (await words("Codex", ".pace-state")) === "Runs out by Sat 4 PM", "…and when it runs out as the latest it can be", await words("Codex", ".pace-state"));
  await press("pace how claude");
  ok("UR-why", await seen(`/some of the use isn't known/.test(${block("Claude")}?.querySelector(".pace-note")?.innerText ?? "")`), "…why, where it says how it's counted");
  await press("pace how claude"); await shot("rate-least");
  const fits = `[...document.querySelectorAll("${D} .pace-tiles dd, ${D} .pace-sub > span")].every((x) => x.scrollWidth <= x.clientWidth + 1 && x.offsetHeight < 45)`, wide = await ev(fits);
  await size(360, 740, true); await sleep(200);
  ok("UR-least-fits", wide && await ev(fits), "nothing of it is cut or takes a second line, on a phone either", [wide]);
  await shot("rate-least-phone"); await size(1280, 900);
  // (long numbers side by side; a phone at 175%; and a wide font, where it's there)
  labNow = [{ agent: "claude", id: "default", of: "c1", samples: [[NOW - 24 * HOUR, 0.91, NOW + 48 * HOUR], [NOW - 2 * HOUR, 0.96, NOW + 48 * HOUR]] }, gap("codex", "x1", 0.22)]; await shut(); await open();
  await seen(`${block("Claude")}?.innerText.includes("under 0.1")`);
  const narrow = [], beyond = `(() => { const b = document.querySelector("${D} .win-body"), r = b.getBoundingClientRect(); return [b.scrollWidth - b.clientWidth, document.documentElement.scrollWidth - innerWidth, ...[...b.querySelectorAll(".pace *")].filter((x) => x.getBoundingClientRect().right > x.closest(".pace").getBoundingClientRect().right).map((x) => x.className), ...[...b.querySelectorAll(".lim")].filter((x) => { const l = [...x.querySelectorAll(".lim-k, .lim-when, .lim-heard, .lim-full")].filter((y) => y.innerText.trim()).map((y) => y.getBoundingClientRect()); return l.some((p, i) => l.slice(i + 1).some((q) => p.top < q.bottom - 1 && q.top < p.bottom - 1 && p.left < q.right && q.left < p.right)); }).map((x) => "over: " + x.innerText)]; })()`;
  for (const font of ["", "DejaVu Sans"]) {
    await ev(`(document.querySelector("#wide-font")?.remove(), document.head.insertAdjacentHTML("beforeend", ${J(font ? `<style id="wide-font">* { font-family: "${font}" !important; }</style>` : "")}), true)`);
    for (const w of [390, 360, 320, 223]) { await size(w, 740, true); await sleep(200); narrow.push([font, w, await ev(beyond), await ev(`${block("Claude")}.innerText.includes("under 0.1")`)]); await shot(`narrow-${w}${font && "-wide"}`); }
  }
  // (what's below the blocks too)
  ok("UR-narrow", narrow.every(([, , [body, page, ...out], there]) => body <= 0 && page <= 0 && !out.length && there), "no wider than its window, however narrow, and nothing over another", narrow);
  await ev(`(document.querySelector("#wide-font")?.remove(), true)`); await size(1280, 900);

  // ---- no number at all: nothing to say how it's counted
  await shut(); labNow = [{ agent: "claude", id: "default", samples: [] }]; await open();
  ok("UR-none", (await seen(`${block("Claude")}?.querySelector(".pace-state")?.innerText.trim() === "Not reported yet"`)) && await ev(`!${block("Claude")}.querySelector(".pace-how")`), "nothing reported: no question mark that opens nothing");

  // ---- a host that doesn't answer any more: said till it answers, also while it's asked again
  const note = `(document.querySelector("${D} .pace-not")?.innerText ?? "")`, stale = `${note}.includes("No answer from far box: its subscriptions are as it last said.")`;
  let answer; const hangs = () => new Promise((r) => (answer = r)), busy = { error: { code: -32000, message: "busy" } };
  labNow = lab; weeks["far box"] = far; await shut(); await open(); await seen(`${block("Claude")}?.querySelectorAll(".pace-sub").length === 3`);
  await shut(); weeks["far box"] = () => busy; await open(); const first = await seen(stale);
  await shut(); weeks["far box"] = hangs; await open(); await sleep(500); const asking = !!answer && await ev(stale);
  answer?.(busy); await sleep(300); const after = await ev(stale);
  ok("UR-stale", first && asking && after, "its last numbers are said to be old, while it's asked again too", [first, asking, after, await ev(note)]);
  await shut(); weeks["far box"] = far; await open();
  ok("UR-again", await seen(`!${note}.includes("far box") && ${block("Claude")}?.querySelectorAll(".pace-sub").length === 3`), "…and no more once it answers", await ev(note));

  // ---- the first answer of two: not yet the whole
  answer = undefined; weeks["far box"] = hangs; await go(`${origin}/agents/?speed=20&p=9`); await clock(NOW);
  await until(`document.querySelectorAll("#threads .thost .conn.on").length === 3`); await open();
  ok("UR-part", (await seen(`${block("Claude")}?.querySelectorAll(".pace-sub").length === 2 && ${note}.includes("Still asking far box: its subscriptions aren't counted yet.")`)), "one host hasn't answered yet: it's said not to be counted yet", [await rows("Claude"), await ev(note)]);
  weeks["far box"] = far; answer?.(far());
  ok("UR-whole", await seen(`${block("Claude")}?.querySelectorAll(".pace-sub").length === 3 && !${note}.includes("far box")`), "…till it has", [await rows("Claude"), await ev(note)]);

  // ---- the line at the end of the menu under the message box: of the sign-in this chat uses
  await shut(); labNow = lab;
  const chats = Object.fromEntries(["claude", "codex"].map((k) => [k, hosts[0].chats.create(k, `a ${k} chat`).id])), LINE = "#agent-opts > .om-line", lastRow = `[...document.querySelectorAll(".om-menu button")].at(-1)`;
  const chat = async (k) => { await until(`!!document.querySelector('#threads [data-thread="${chats[k]}"]')`); await ev(`(document.querySelector('#threads [data-thread="${chats[k]}"]').click(), true)`); await until(`document.querySelector("${LINE}")?.dataset.chat === "${chats[k]}"`); };
  const key = async (k) => { const code = { Enter: 13, Escape: 27, End: 35 }[k]; await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: code, ...(k === "Enter" ? { text: "\r" } : {}) }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: code }); };
  const menu = async () => { await ev(`(document.querySelector("${LINE}").focus(), true)`); await key("Enter"); await until(`!!document.querySelector(".om-menu")`); }, says = (t) => seen(`${lastRow}?.textContent.replaceAll("\\u00a0", " ") === ${J(t)}`, 6000), its = () => ev(`${lastRow}?.textContent`);
  await chat("claude"); await menu();
  ok("UL-claude", await says("Claude: 41% of this week left, resets Wed 9 PM"), "a Claude chat's: what's left of its own sign-in's week, and when that resets", await its());
  await shot("line-1280");
  await key("End"); await key("Enter");
  ok("UL-opens", await seen(`document.activeElement?.matches("${D} .pace-sub.here") && document.activeElement.innerText.includes("lab box's own") && document.activeElement.closest(".pace").getAttribute("aria-label") === "Claude subscriptions"`), "by the keyboard too, it opens the window at that sign-in", await ev(`document.activeElement?.outerHTML.slice(0, 200)`));
  await shot("line-opened"); await key("Escape"); await until(`!document.querySelector("${D}")`);
  await chat("codex"); await menu(); ok("UL-codex", await says("Codex: 22% of this week left, resets Sat 4 PM"), "a Codex chat's is Codex's", await its());
  await size(223, 480, true); await sleep(300); await ev(`(document.querySelector(".om-menu") || document.querySelector("${LINE}").click(), true)`); await says("Codex: 22% of this week left, resets Sat 4 PM");
  const box = await ev(`(() => { const m = document.querySelector(".om-menu"), r = m.getBoundingClientRect(), b = ${lastRow}; b.scrollIntoView({ block: "nearest" }); const q = b.getBoundingClientRect(); return [r.left >= 0, r.right <= innerWidth, r.top >= 0, m.scrollWidth <= m.clientWidth, q.bottom <= r.bottom, q.left >= r.left && q.right <= r.right, document.documentElement.scrollWidth <= innerWidth]; })()`);
  ok("UL-narrow", box.every(Boolean), "a phone at 175%: all of it is there", box); await shot("line-223");
  await key("Escape"); await size(1280, 900);
  const only = async (samples) => { labNow = [{ agent: "claude", id: "default", of: "c1", samples }]; await menu(); }, R2 = NOW + 25 * HOUR;
  // (the other one with this subscription says nothing of it for now)
  weeks["far box"] = () => ({ now: NOW, since, subs: [] });
  await chat("claude"); await only([[NOW - 40 * 60_000, 0.76, R2]]);
  ok("UL-old", await says("Claude: 24% of this week left (40 min ago), resets Wed 9 PM"), "an older number says how old it is", await its()); await key("Escape");
  await only([[NOW - 2 * HOUR, 0.6, R2], [NOW - HOUR, 0.65, R2], [NOW - 60_000, 0.64, R2]]); ok("UL-same", await says("Claude: 35% of this week left, resets Wed 9 PM"), "one percent less than before is the same number, as in the window", await its()); await key("Escape");
  await only([[NOW - 24 * HOUR, 0.5, R2], [NOW - 6 * HOUR, 0.6, R2], [NOW, 0.55, R2]]); ok("UL-lower", await says("Claude: 45% of this week left, resets Wed 9 PM"), "five percent less is the truth, here as in the window", await its()); await key("Escape");
  weeks["far box"] = () => ({ now: NOW, since, subs: [{ agent: "claude", id: "x", of: "c1", samples: [[NOW - 60_000, 0.8, R2]] }] });
  await only([[NOW - 3 * HOUR, 0.6, R2]]); ok("UL-elsewhere", await says("Claude: 20% of this week left, resets Wed 9 PM"), "another computer with the same subscription heard of it since: that number, as in the window", await its());
  await key("End"); await key("Enter"); ok("UL-same-there", await seen(`document.querySelector("${D} .pace-sub.here")?.innerText.includes("20% left")`), "…which it opens", await rows("Claude")); await key("Escape"); await until(`!document.querySelector("${D}")`); weeks["far box"] = () => ({ now: NOW, since, subs: [] });
  // (one of the two is forgotten: its number goes from both, also one that comes late)
  const R1 = NOW + 24 * HOUR, theirs = (t, used) => ({ now: NOW, since, subs: [{ agent: "claude", id: "x", of: "c1", samples: [[t, used, R1]] }] }), two = [[NOW - 2 * HOUR, 0.5, R1]];
  weeks["far box"] = () => theirs(NOW, 0.6); await only(two); const both = await says("Claude: 40% of this week left, resets Wed 8 PM"); await key("Escape");
  let late; weeks["far box"] = () => new Promise((r) => (late = r)); await only(two); for (let i = 0; i < 100 && !late; i++) await sleep(50); await key("Escape");
  const kept = await ev(`localStorage.getItem("sb-hosts-v1")`), linked = (v) => ev(`(localStorage.setItem("sb-hosts-v1", ${J(v)}), window.dispatchEvent(new Event("sb-hosts-changed")), true)`);
  await linked(J(JSON.parse(kept, (k, v) => (Array.isArray(v) ? v.filter((x) => x?.name !== "far box") : v))));
  await only(two); const alone = await says("Claude: 50% of this week left (2 h ago), resets Wed 8 PM"); late(theirs(NOW, 0.7)); await sleep(300);
  const then = await its(); await key("End"); await key("Enter");
  ok("UL-forgotten", both && alone && /^Claude: 50%/.test(then) && await seen(`/50% left[^]*from 2 h ago/.test(document.querySelector("${D} .pace-sub.here")?.innerText ?? "")`), "a computer is forgotten: its number is in neither, nor when it comes late", [both, alone, then, await rows("Claude")]);
  await key("Escape"); await until(`!document.querySelector("${D}")`); await linked(kept); weeks["far box"] = () => ({ now: NOW, since, subs: [] });
  await only([[NOW - 60_000, 1, R2]]); ok("UL-out", await says("Claude: this week is used up, resets Wed 9 PM"), "nothing left", await its()); await key("Escape");
  await only([[NOW - 30 * HOUR, 0.6, NOW - HOUR]]); ok("UL-over", await says("Show usage"), "its week is over, and nothing is heard of the new one: no number", await its()); await key("Escape");
  await only([]); ok("UL-none", await says("Show usage"), "nothing known: only that it shows the usage", await its()); await key("End"); await key("Enter");
  ok("UL-none-opens", await seen(`!!document.querySelector("${D}[open]") && !!${block("Claude")}`), "…which it does");
  const day = (more) => ({ days: [{ day: "2026-12-29", src: "openrouter", model: "x/y-1", usd: 1.2 }, { day: "2026-12-30", src: "own", model: "x/y-1", usd: 5 }, { day: "2026-12-30", src: "openrouter", model: "x/z", usd: 7 }], ...more });
  const paid = [paidLine("Why 1", day(), "x/y-1"), paidLine("Why 1", { days: [{ ...day().days[0], none: 5 }] }, "x/y-1"), paidLine("Why 1", { days: [{ ...day().days[0], guess: 1 }] }, "x/y-1"), paidLine("Why 1", day({ reading: { done: 1, total: 2 } }), "x/y-1"), paidLine("Why 1", day(), "x/none")];
  ok("UL-open", J(paid) === J(["Why 1: $1.20 paid in 7 days", "Why 1: at least $1.20 paid in 7 days", "Why 1: about $1.20 paid in 7 days", null, null]), "an open model's: what was paid for it, where all of it is known", paid);

  // ---- whole percents, and numbers that are old
  const at = (id, samples, hours, more = {}) => ({ agent: "claude", id, of: id, samples: samples.map(([h, used]) => [NOW - h * HOUR, used, NOW + hours * HOUR]), ...more }), wasSince = since;
  weeks["far box"] = () => ({ now: NOW, since, subs: [] });
  await shut(); since = NOW - 3.1 * HOUR; labNow = [at("one", [[3.1, 0.81], [0, 0.81]], 70, { rose: NOW - 60_000 }), at("two", [[3.1, 0.76], [0, 0.76]], 80)]; await open();
  ok("UR-step", (await seen(`${block("Claude")}?.querySelector(".pace-state")?.innerText.trim() === "Measuring since 4:54 PM"`)) && (await tiles("Claude"))[1] === "used, last 3 h: under 0.16 a day" && J(await rows("Claude")) === J(["one, 19% left, resets Fri 6 PM, in use now", "two, 24% left, resets Sat 4 AM"]), "no step of a percent in three hours: no verdict, under so much and not 0; its 5 hours say that one is in use", [await words("Claude", ".pace-state"), await tiles("Claude"), await rows("Claude")]);
  await shot("rate-step");
  await shut(); since = NOW - 24 * HOUR; labNow = [at("close", [[24, 0.72], [0, 0.86]], 24)]; await open();
  ok("UR-close", (await seen(`${block("Claude")}?.querySelector(".pace-state")?.innerText.trim() === "Too close to say"`)) && (await words("Claude", ".pace-note")) === "At this rate it may or may not last the week: one percent more or less decides it.", "a day is noted, and a percent decides: that's said, and what it means", [await words("Claude", ".pace-state"), await words("Claude", ".pace-note")]);
  await shot("rate-close"); await size(223, 480, true); await sleep(200); const closeFits = await ev(beyond); ok("UR-close-fits", closeFits[0] <= 0 && closeFits[1] <= 0 && closeFits.length === 2, "…on a very narrow screen too", closeFits); await shot("rate-close-223"); await size(1280, 900);
  await shut(); labNow = [at("asked", [[24, 0.5], [5, 0.6]], 70, { failing: NOW - 4 * HOUR }), at("quiet", [[24, 0.3], [3, 0.4]], 80), at("used", [[24, 0.4], [0, 0.6]], 90), { agent: "claude", id: "silent", samples: [], failing: NOW - 6 * HOUR }, at("off", [[33, 0.4], [9, 0.7]], -3), at("left", [[33, 0.1], [9, 0.9]], -3, { gone: true })]; await open();
  ok("UR-old-number", (await seen(`${block("Claude")}?.querySelectorAll(".pace-sub").length === 5`)) && J(await rows("Claude")) === J(["asked, 40% left, resets Fri 6 PM, no answer for 4 h", "quiet, 60% left, resets Sat 4 AM, from 3 h ago", "used, 40% left, resets Sat 2 PM", "silent, not reported yet, no answer for 6 h", "off, not heard since its reset"]) && (await tiles("Claude"))[1] === "used, over 19 h: about 0.44 a day" && (await words("Claude", ".pace-note")) === "Not counted, as nothing was heard since the reset: off, left.", "a number over an hour old says so on its row, or since when it was asked for in vain; the rate is \"about\"; one that is off since before its reset has none, and it is said that it isn't counted, nor one signed out since", [await rows("Claude"), await tiles("Claude"), await words("Claude", ".pace-note")]);
  const fit = fits.replace(".pace-sub > span", ".pace-sub > span:not(.unknown + span)"), oldFits = await ev(fit); // ("not reported yet" goes on over the empty place of the reset)
  await shot("rate-old"); await size(360, 740, true); await sleep(200);
  ok("UR-old-fits", oldFits && await ev(fit), "…and nothing of it is cut, on a phone either", oldFits); await shot("rate-old-phone"); await size(1280, 900); since = wasSince;

  // ---- too little is noted for a rate
  since = NOW - 43 * 60_000; await shut(); labNow = lab.map((s) => ({ ...s, samples: [[since, ...s.samples[1].slice(1)], s.samples[1]] })); weeks["far box"] = () => ({ now: NOW, since, subs: [] }); await open();
  ok("UR-measuring", (await seen(`${block("Claude")}?.querySelector(".pace-state")?.innerText.trim() === "Measuring since 7:17 PM"`)) && (await tiles("Claude")).length === 1 && await ev(`!document.querySelector("${D} .pace-gauge, ${D} .pace-lost")`), "under three hours noted: since when, what's left, and no rate", [await words("Claude", ".pace-state"), await tiles("Claude")]);
  await shot("rate-measuring");

  // ---- a host's own answer, nothing of it made up here: what its programs reported
  weeks["lab box"] = undefined;
  for (const [agent, utilization] of [["claude", 0.3], ["codex", 1]]) hosts[0].accounts.report(agent, "default", { rateLimitType: "seven_day", status: "allowed", utilization, resetsAt: Math.floor(Date.now() / 1000) + 50 * 3600 });
  await shut(); await open();
  ok("UR-real", (await seen(`${block("Claude")}?.querySelectorAll(".pace-sub").length === 1 && ${block("Claude")}.innerText.includes("70% left")`)) && /^lab box's own, 70% left, resets Thu 10 PM$/.test((await rows("Claude"))[0]) && /^Measuring since /.test(await words("Claude", ".pace-state")) && (await words("Codex", ".pace-state")) === "Used up" && /^lab box's own, used up, /.test((await rows("Codex"))[0]), "a host's real answer: what its programs reported, and since when it's measuring", [await rows("Claude"), await words("Claude", ".pace-state"), await rows("Codex"), await words("Codex", ".pace-state")]);
  ok("UR-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  for (const h of hosts) try { h.stop(); } catch {}
  chrome.kill("SIGKILL"); server?.kill("SIGKILL"); await sleep(200);
  for (const d of [profile, ...homes]) rmSync(d, { recursive: true, force: true });
}
process.exit(code);
