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
import { startHost } from "../../host/test/host-yes.mjs";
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
  ok(/Nobody answers in this chat yet/.test(pop) && /Add a computer…/.test(pop) && /Use an open model/.test(pop) && !/Use your own Claude/.test(pop), "a new chat's popover has the ways to an agent", pop);
  ok(/Use an open model…/.test(pop) && pop.includes("Use a model online with your key, or run one in this browser (needs a graphics card)."), "the two ways to run an open model are clear before choosing it", pop);
  await P.ev(`(document.querySelector("#who-info .who-host")?.click(), true)`);
  ok(await seen(`${DLG}?.querySelector("h3")?.textContent === "Connect a computer"`, 3000), "…and its button opens Connect a computer");
  const how = await P.ev(text(DLG));
  const already = how.slice(how.indexOf("Already installed?"));
  ok(already.includes("Already installed?") && already.includes("current pair") && already.includes("follow the instructions in the terminal") && /Without a relay.*same computer.*forward the port/.test(already), "an existing installation says how to get a link and where it works", already);
  const names = await P.ev(`[...document.querySelectorAll("#sb-hosts-btn, #sb-hosts-home")].map((b) => b.textContent)`);
  ok(/Linux computer or Mac/.test(how) && names.length === 2 && names.every(n => n === "Connect a computer"), "Home and Files name the same action as the dialog", { how, names });
  // (an app on a phone's Home Screen can't be opened by a link: it's pasted there)
  const PASTE = `${DLG}?.querySelector(".sb-hosts-add > .sb-hosts-paste")`, paste = async (t) => { await P.ev(`(${PASTE}.querySelector("input").select(), true)`); await P.send("Input.insertText", { text: t }); await P.key("Enter"); };
  await P.until(`!!${PASTE}`);
  await paste("https://example.com/#nothing");
  ok(await seen(`/isn't a pairing link/.test(${text(PASTE)})`, 3000) && /^Connect a computer/.test(await P.ev(text(DLG))), "…and has a place to paste it: something else is refused in words, and the dialog stays", await P.ev(text(DLG)));
  // (with the spaces a terminal's line ends leave in it)
  await paste(link().replace("&key=", " &key= "));
  ok(await seen(`/^Pair this browser with a computer\\?/.test(${text(DLG)}) && /One that someone sent you/.test(${text(DLG)})`, 3000) && H.transport.sessions.list().devices.length === 0, "…a computer's link is asked about there as if it had been opened, with the warning, and nothing is paired yet", await P.ev(text(DLG)));
  ok(await P.ev(`document.querySelectorAll("dialog.sb-hosts-dlg[open]").length === 1`), "…in one dialog, not two");
  await P.ev(`(${DLG}.querySelector(".sb-no").click(), true)`);
  // (on a phone: in sight without unfolding anything, and nothing wider than the screen)
  await P.send("Emulation.setDeviceMetricsOverride", { width: 320, height: 700, deviceScaleFactor: 2, mobile: true });
  await P.ev(`(document.querySelector("#who-info .who-host")?.click(), true)`);
  ok(await seen(`${PASTE}?.checkVisibility() && !${PASTE}.querySelector("input").value && (() => { const i = ${PASTE}.querySelector("input"), r = i.getBoundingClientRect(), b = ${PASTE}.querySelector("button").getBoundingClientRect(); return r.width > 120 && r.left >= 0 && b.right <= 320 && parseFloat(getComputedStyle(i).fontSize) >= 16; })()`, 3000), "…opened again it's empty, and on a phone it fits", await P.ev(`(() => { const r = ${PASTE}?.getBoundingClientRect(); return [r?.left, r?.right, ${DLG}?.innerText]; })()`));
  if (process.env.SHOT) { const { writeFileSync } = await import("node:fs"); await P.ev(`(${PASTE}.scrollIntoView(), true)`); writeFileSync(process.env.SHOT, Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); }
  await P.send("Emulation.clearDeviceMetricsOverride");
  await P.ev(`(${DLG}?.querySelector(".sb-close").click(), true)`);

  for (const id of ["sb-hosts-home", "sb-hosts-btn"]) {
    const words = await P.ev(`(() => {
      const b = document.getElementById("${id}");
      b.click();
      const d = ${DLG};
      return [b.textContent, d?.querySelector("h3")?.textContent];
    })()`);
    ok(words.every(w => w === "Connect a computer"), `${id}: the window title matches the button`, words);
    await P.ev(`(${DLG}?.querySelector(".sb-close").click(), true)`);
    await P.until(`!${DLG}`);
  }

  // ---- its pairing link in the box for an agent's
  // (offered once the workspace is open)
  const CONNECT = `[...document.querySelectorAll("#who-info .who-connect button")].find((b) => /^Connect sagebrush-agent/.test(b.textContent))`;
  await P.until(`!!${CONNECT}`);
  await P.ev(`(${CONNECT}.click(), true)`);
  await P.until(`!!document.querySelector(".sbag-dlg input[type=text]")`);
  const command = await P.ev(`document.querySelector(".sbag-dlg code")?.textContent`);
  ok(command === await P.ev(`document.querySelector("#help pre").textContent.trim()`) && command.endsWith(" --origin " + origin)
    && await P.ev(`document.querySelector(".sbag-dlg").innerText.includes("Needs Node 20 or later, and Claude Code signed in.") && !!document.querySelector('.sbag-dlg a[href="/agents/connect/"]')`),
    "Connect gives this site's command, what it needs and a link to the instructions", command);
  await P.ev(`(() => { const d = document.querySelector(".sbag-dlg"); d.querySelector("input[type=text]").value = ${JSON.stringify(link())}; [...d.querySelectorAll("button")].find((b) => b.textContent === "Connect").click(); return true; })()`);
  ok(await seen(`/^Pair this browser with a computer\\?/.test(${text(DLG)}) && !document.querySelector(".sbag-dlg")`, 3000), "a host's link pasted in Connect: asked about as if it had been opened", await P.ev(`${text(DLG)} + (document.querySelector(".sbag-dlg .err")?.textContent ?? "")`));
  const ask = await P.ev(text(DLG));
  ok(/your computer's own terminal or panel/i.test(ask) && /one that someone sent you would give them your browser/i.test(ask) && H.transport.sessions.list().devices.length === 0, "…with the same warning, and nothing paired until Pair is pressed", ask);
  ok(!/\brelay\b|wss?:/.test(ask) && /on this device, port \d+/.test(ask), "…and says where it is without a relay's address", ask);
  if (!(await P.ev(`!!${DLG}?.querySelector(".sb-yes")`))) await P.navigate(link());
  await P.until(`!!${DLG}?.querySelector(".sb-yes")`);
  await P.ev(`(window.__said = [], new MutationObserver(() => __said.push(document.getElementById("toast").textContent)).observe(document.getElementById("toast"), { childList: true, characterData: true, subtree: true }), ${DLG}.querySelector(".sb-yes").click(), true)`);
  await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  const said = await P.ev(`__said.find((t) => /^Paired/.test(t))`);
  ok(said === "Paired with lab box.", "paired: said in as many words, without the browser's fingerprint", said);

  // ---- the menus, and a link of a host this browser knows
  await P.ev(`(document.getElementById("new").click(), true)`);
  ok(await seen(`/Add a computer…/.test(${text(`document.querySelector(".new-menu")`)}) && !/\\bhosts?\\b/i.test(${text(`document.querySelector(".new-menu")`)})`, 5000), "+ New chat: Add a host, too", await P.ev(text(`document.querySelector(".new-menu")`)));
  await P.key("Escape");
  await P.ev(`(location.hash = ${JSON.stringify(H.transport.pairing().query)}, true)`);
  ok(await seen(`/^Pair this browser with lab box\\?/.test(${text(DLG)})`, 5000), "a link of a host this browser knows: asked about by its name", await P.ev(text(DLG)));
  await P.ev(`(${DLG}?.querySelector(".sb-no").click(), true)`);
  {
    const T = await B.tab();
    await T.navigate(link());
    let named = true;
    try { await T.until(`/^Pair this browser with lab box\\?/.test(${text(DLG)}) && /paired already/.test(${text(DLG)})`, 5000); } catch { named = false; }
    ok(named, "…also where the link opens a new tab", await T.ev(text(DLG)));
    await B.send("Target.closeTarget", { targetId: T.targetId });
  }
  // (a host nobody here knows, reached through a relay that isn't this site's)
  await P.ev(`(location.hash = "host=${"b".repeat(26)}&key=${"A".repeat(43)}&pair=${"C".repeat(26)}&relay=" + encodeURIComponent("wss://relay.sagebrush.example/relay"), true)`);
  await P.until(`!!${DLG}?.querySelector(".sb-yes")`);
  const far = await P.ev(text(DLG));
  ok(/^Pair this browser with a computer\?/.test(far) && /reached through another site, encrypted end to end/.test(far) && !/sagebrush\.example|wss?:/.test(far), "one behind another site's relay: said so, without its address", far);
  await P.ev(`(${DLG}?.querySelector(".sb-no").click(), true)`);

  // ---- it's stopped: why, in words
  H.stop();
  await P.until(`!document.querySelector("#threads .thost .conn.on")`, 15_000);
  await P.ev(`(document.getElementById("sb-hosts-btn").click(), true)`);
  await P.until(`!!${DLG}?.querySelector(".sb-chats")`);
  await P.ev(`(${DLG}.querySelector(".sb-chats").click(), true)`);
  await P.until(`!!document.querySelector("dialog.host-page-dlg[open] .hp-state")`);
  const STATE = `document.querySelector("dialog.host-page-dlg[open] .hp-state .hp-v")?.textContent ?? ""`;
  ok(await seen(`/^not connected · 0 chats · lab box may be off, or Sagebrush not running there$/.test(${STATE})`, 15_000), "a host that isn't there: said so, without a code", await P.ev(STATE));
  ok(!/computer/i.test(await P.ev(text(`document.querySelector("dialog.host-page-dlg[open]")`))), "…and its page calls it a host");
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
