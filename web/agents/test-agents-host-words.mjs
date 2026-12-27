// ci: web-runner-sync.1 order=58 runner=bun chrome
// What the page says about hosts, in the real page in headless Chromium against the assembled host with stand-ins for its
// agents: one name for them, the way from a chat nobody answers yet to one, a host's pairing link pasted where an agent's goes, how
// a second browser gets a link, and why a host isn't connected in words.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-words.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startHost } from "../../host/src/main.ts";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-host-words");
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const home = mkdtempSync(join(tmpdir(), "sb-agents-hwords-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
const B = await browser();
try {
  const P = await B.tab();
  const seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  const DLG = `document.querySelector("dialog.sb-hosts-dlg[open]")`, text = (q) => `(${q}?.innerText ?? "")`;
  const link = () => `${origin}/agents/#${H.transport.pairing().query}`;
  await P.navigate(`${origin}/agents/`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  await P.navigate(`${origin}/agents/`);

  // ---- no way to a host is offered (the preview switch is off): none is promised
  // (the header says which agent there is a moment after the page is up)
  const known = `!!document.getElementById("who").textContent`;
  await P.until(`!!document.querySelector("#editor .mb") && ${known}`);
  await P.ev(`(document.getElementById("who").click(), true)`);
  const none = await P.ev(`document.getElementById("who-info").innerText`);
  ok(/Nobody answers/.test(none) && !/\bhost\b/i.test(none) && !(await P.ev(`!!document.getElementById("sb-hosts-btn")`)), "where the page offers no hosts, a new chat promises none", none);
  await P.ev(`(localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await P.navigate(`${origin}/agents/`);

  // ---- a new person: from a new chat to a host
  await P.until(`!!document.getElementById("sb-hosts-btn") && ${known}`);
  await P.ev(`(document.getElementById("who").click(), true)`);
  const pop = await P.ev(`document.getElementById("who-info").innerText`);
  ok(/Nobody answers in this chat yet/.test(pop) && /Add a host…/.test(pop) && /Use an open model/.test(pop) && !/Use your own Claude/.test(pop), "a new chat's popover has the ways to an agent", pop);
  await P.ev(`(document.querySelector("#who-info .who-host")?.click(), true)`);
  ok(await seen(`/Add a host/.test(${DLG}?.querySelector("h3")?.textContent ?? "")`, 3000), "…and its button opens Add a host");
  await P.ev(`(${DLG}.querySelector(".sb-hosts-already").open = true)`);
  const how = await P.ev(text(DLG));
  ok(/Already added it elsewhere\?/.test(how) && /current pair/.test(how), "a second browser: it says how to get a link from a host there is", how);
  const names = await P.ev(`[...document.querySelectorAll("#sb-hosts-btn, #sb-hosts-home")].map((b) => b.textContent + " " + b.title).join(" ")`);
  ok(!/computer/i.test(how + names) && /\+ Host/.test(names), "a host is called a host, everywhere", { how, names });
  await P.ev(`(${DLG}?.querySelector(".sb-close").click(), true)`);

  // ---- its pairing link in the box for an agent's
  // (offered once the workspace is open)
  const CONNECT = `[...document.querySelectorAll("#who-info .who-connect button")].find((b) => /^Connect sagebrush-agent/.test(b.textContent))`;
  await P.until(`!!${CONNECT}`);
  await P.ev(`(${CONNECT}.click(), true)`);
  await P.until(`!!document.querySelector(".sbag-dlg input[type=text]")`);
  await P.ev(`(() => { const d = document.querySelector(".sbag-dlg"); d.querySelector("input[type=text]").value = ${JSON.stringify(link())}; [...d.querySelectorAll("button")].find((b) => b.textContent === "Connect").click(); return true; })()`);
  ok(await seen(`/^Add this host\\?/.test(${text(DLG)}) && !document.querySelector(".sbag-dlg")`, 3000), "a host's link pasted in Connect: asked about as if it had been opened", await P.ev(`${text(DLG)} + (document.querySelector(".sbag-dlg .err")?.textContent ?? "")`));
  const ask = await P.ev(text(DLG));
  ok(/A link from someone else would give them your browser/.test(ask) && H.transport.sessions.list().devices.length === 0, "…with the same warning, and nothing paired until Add is pressed", ask);
  ok(!/\brelay\b|wss?:/.test(ask) && !/reached/.test(ask) && /^It's reached on this device, port \d+\.$/.test(await P.ev(`${DLG}.querySelector(".sb-hosts-which").title`)), "…where it is on pointing at it, without a relay's address", ask);
  if (!(await P.ev(`!!${DLG}?.querySelector(".sb-yes")`))) await P.navigate(link());
  await P.until(`!!${DLG}?.querySelector(".sb-yes")`);
  await P.ev(`(window.__said = [], new MutationObserver(() => __said.push(document.getElementById("toast").textContent)).observe(document.getElementById("toast"), { childList: true, characterData: true, subtree: true }), ${DLG}.querySelector(".sb-yes").click(), true)`);
  await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  const said = await P.ev(`__said.find((t) => /^Paired/.test(t))`);
  ok(said === "Paired with lab box.", "paired: said in as many words, without the browser's fingerprint", said);

  // ---- the menus, and a link of a host this browser knows
  await P.ev(`(document.getElementById("new").click(), true)`);
  ok(await seen(`/Add a host…/.test(${text(`document.querySelector(".new-menu")`)}) && !/computer/i.test(${text(`document.querySelector(".new-menu")`)})`, 5000), "+ New chat: Add a host, too", await P.ev(text(`document.querySelector(".new-menu")`)));
  await P.key("Escape");
  await P.ev(`(location.hash = ${JSON.stringify(H.transport.pairing().query)}, true)`);
  ok(await seen(`/^Add lab box again\\?/.test(${text(DLG)})`, 5000), "a link of a host this browser knows: asked about by its name", await P.ev(text(DLG)));
  await P.ev(`(${DLG}?.querySelector(".sb-no").click(), true)`);
  {
    const T = await B.tab();
    await T.navigate(link());
    let named = true;
    try { await T.until(`/^Add lab box again\\?/.test(${text(DLG)}) && /here already/.test(${text(DLG)})`, 5000); } catch { named = false; }
    ok(named, "…also where the link opens a new tab", await T.ev(text(DLG)));
    await B.send("Target.closeTarget", { targetId: T.targetId });
  }
  // (a link that has its name, with another key: nothing of the name, and the warning)
  const FAR = "&relay=" + encodeURIComponent("wss://relay.sagebrush.example/relay"), asked = async (hash) => { await P.ev(`(location.hash = ${JSON.stringify(hash)}, true)`); await P.until(`!!${DLG}?.querySelector(".sb-yes")`); return P.ev(`(() => { const d = ${DLG}, w = d.querySelector(".sb-hosts-warn b"); return { h: d.querySelector("h3").textContent, all: d.innerText, warn: w.getClientRects().length > 0 && +getComputedStyle(w).fontWeight >= 600 }; })()`); };
  const real = H.transport.pairing().query, drop = () => P.ev(`(${DLG}?.querySelector(".sb-no").click(), true)`);
  const other = await asked(real.replace(/key=[^&]*/, `key=${"A".repeat(43)}`) + "&name=lab%20box"); await drop();
  ok(other.h === "Add this host?" && !/lab box|already/.test(other.all) && other.warn, "a link of a known host's id and name with another key: asked about in full, with the warning in bold", other);
  // (a known host by a relay that isn't this site's)
  const odd = await asked(real.replace(/&(relay|port)=[^&]*/g, "") + FAR); await drop();
  ok(odd.h === "Add lab box again?" && /reached through relay\.sagebrush\.example, encrypted end to end/.test(odd.all) && !odd.warn, "a known host through another site's relay: that relay is in sight all the same", odd);
  // (a host nobody here knows, reached through a relay that isn't this site's)
  await P.ev(`(location.hash = "host=${"b".repeat(26)}&key=${"A".repeat(43)}&pair=${"C".repeat(26)}&relay=" + encodeURIComponent("wss://relay.sagebrush.example/relay"), true)`);
  await P.until(`!!${DLG}?.querySelector(".sb-yes")`);
  const far = await P.ev(text(DLG));
  ok(/^Add this host\?/.test(far) && /reached through relay\.sagebrush\.example, encrypted end to end/.test(far) && !/wss?:/.test(far), "one behind another site's relay: said so, with its name", far);
  await P.ev(`(${DLG}?.querySelector(".sb-no").click(), true)`);

  // (known as it was asked, and no more by the time it's pressed: the warning comes into sight, and that press adds nothing)
  const look = () => P.ev(`(() => { const d = ${DLG}; return d && [d.querySelector("h3").textContent, d.querySelector(".sb-hosts-warn").getClientRects().length > 0, d.querySelector(".sb-yes").textContent, d.querySelector(".sb-yes").disabled]; })()`), n = H.transport.sessions.list().devices.length;
  const before = await asked(real);
  await P.ev(`(window.__hosts = localStorage.getItem("sb-hosts-v1"), localStorage.removeItem("sb-hosts-v1"), ${DLG}.querySelector(".sb-yes").click(), true)`);
  await seen(`${DLG}?.querySelector(".sb-yes").textContent !== "Adding…"`, 5000);
  const now = await look();
  ok(before.h === "Add lab box again?" && JSON.stringify(now) === JSON.stringify(["Add this host?", true, "Add", false]) && H.transport.sessions.list().devices.length === n, "known at first, then not: one press adds nothing, and the warning is in sight", [before, now]);
  await P.ev(`(localStorage.setItem("sb-hosts-v1", window.__hosts), true)`); await drop();

  // ---- it's stopped: why, in words
  H.stop();
  await P.until(`!document.querySelector("#threads .thost .conn.on")`, 15_000);
  await P.ev(`(document.getElementById("sb-hosts-btn").click(), true)`);
  await P.until(`!!${DLG}?.querySelector(".sb-chats")`);
  await P.ev(`(${DLG}.querySelector(".sb-chats").click(), true)`);
  await P.until(`!!document.querySelector("dialog.host-page-dlg[open] .hp-state")`);
  const STATE = `document.querySelector("dialog.host-page-dlg[open] .hp-state .hp-v")?.textContent ?? ""`;
  ok(await seen(`/^offline$/.test(${STATE}) && /^Turn lab box on; this page connects by itself\\.$/.test(document.querySelector("dialog.host-page-dlg[open] .hp-now").textContent) && /^lab box may be off, or its host program not running$/.test(document.querySelector("dialog.host-page-dlg[open] .hp-now").title)`, 15_000), "a host that isn't there: said so, without a code", await P.ev(STATE));
  ok(!/computer/i.test(await P.ev(text(`document.querySelector("dialog.host-page-dlg[open]")`))), "…and its page calls it a host");
  // (somebody else is signed in, as another tab found: the name goes at once)
  await P.ev(`(document.querySelector("dialog.host-page-dlg[open]").close(), true)`);
  const was = await asked(real);
  await P.ev(`(localStorage.removeItem("sb-hosts-v1"), window.dispatchEvent(new CustomEvent("sb-hosts-forgotten", { detail: "other" })), true)`);
  const gone = await look();
  ok(was.h === "Add lab box again?" && gone?.[0] === "Add this host?" && gone[1], "…forgotten for somebody else as it's asked: its name goes, and the warning is in sight, before any press", [was, gone]);
  ok(P.errors.length === 0, "no exceptions on the page", P.errors);
} catch (e) {
  ok(false, "stopped", String(e?.stack ?? e).slice(0, 500));
} finally {
  try { H.stop(); } catch {}
  await B.close();
  dist?.kill("SIGKILL");
  rmSync(home, { recursive: true, force: true });
}
done();
