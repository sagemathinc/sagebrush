// ci: web-runner-sync.1 order=63 runner=bun chrome
// A host that no longer knows this browser takes it back with a new pairing link (hostlink/device-key.ts: a key for each
// host), as a person does it on the Agents page, in headless Chromium against the assembled host: the host forgotten here
// and paired again; this browser removed there by another device, which the page says at once and after a reload, and
// paired again; and a second host, which goes on as it was through all of it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-keys.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startHost } from "../../host/src/main.ts";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-host-keys");
const home = mkdtempSync(join(tmpdir(), "sb-agents-hkeys-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
let server, B;
const hosts = [];
try {
  const port = await startServe(() => (server = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  const origin = `http://127.0.0.1:${port}`;
  const host = (name) => { const h = join(home, name), H = startHost({ dir: join(h, ".sagebrush-host"), name, home: h, work: join(h, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 }); hosts.push(H); return H; };
  const den = host("den"), attic = host("attic"), known = (H) => H.transport.sessions.list().devices.map((d) => d.key);
  B = await browser();
  const P = await B.tab();
  // (Forget asks first: yes)
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
  const seen = async (expr, ms = 20_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  const head = (name) => `[...document.querySelectorAll("#threads .thost")].find((x) => x.querySelector(".thost-name").textContent.includes(${JSON.stringify(name)}))`;
  const on = (name) => `!!${head(name)}?.querySelector(".conn.on")`;
  const press = (expr) => P.ev(`(${expr}.click(), true)`);
  const DLG = `document.querySelector("dialog.sb-hosts-dlg[open]")`, PAGE = `document.querySelector("dialog.host-page-dlg[open]")`;
  /** the host's link opened, and Pair pressed: what the page says then */
  const pair = async (H, name) => {
    await P.send("Page.navigate", { url: "about:blank" });
    await P.until(`location.href === "about:blank"`);
    await P.navigate(`${origin}/agents/?pairing#${H.transport.pairing().query}`);
    await P.until(`!!${DLG}?.querySelector(".sb-yes")`);
    await press(`${DLG}.querySelector(".sb-yes")`);
    await seen(`!${DLG} || !!${DLG}.querySelector(".sb-hosts-msg").textContent`);
    return { refused: await P.ev(`${DLG}?.querySelector(".sb-hosts-msg").textContent ?? null`), said: await P.ev(`document.getElementById("toast").textContent`), on: await seen(on(name)) };
  };
  await P.navigate(`${origin}/agents/`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);

  const a = await pair(attic, "attic"), first = await pair(den, "den");
  const [atticKey] = known(attic), [k1] = known(den);
  ok(a.on && first.on && k1 && atticKey && k1 !== atticKey, "two hosts paired: each knows this browser by a key of its own", { a, first });

  // ---- forgotten here
  await press(`${head("den")}.querySelector(".thost-name")`);
  await P.until(`!!${PAGE}`);
  await press(`[...${PAGE}.querySelectorAll("button")].find((b) => b.textContent === "Forget this host")`);
  ok(await seen(`!${head("den")}`) && known(den).length === 0, "Forget this host: gone from the list, and the host has let this browser go", known(den));
  const again = await pair(den, "den"), [k2] = known(den);
  ok(again.refused === null && again.on && /^Paired with den/.test(again.said) && known(den).length === 1 && k2 !== k1, "a new link from it: paired and connected again, as the question before Forget says", again);

  // ---- removed there, by another device of the person's
  const other = "B".repeat(42) + "E", S = den.transport.sessions;
  S.hello(other, { code: den.transport.pairing().code, kind: "browser" });
  await press(`${head("den")}.querySelector(".thost-name")`);
  await P.until(`!!${PAGE}`);
  S.remove(other, k2);
  const SAID = `/den doesn't accept this browser any more: pair it again/.test(${PAGE}?.textContent)`;
  ok(await seen(SAID, 5000) && !(await P.ev(on("den"))), "removed there: said at once, with nothing pressed, and what to do", await P.ev(`${PAGE}?.textContent`));
  await P.navigate(`${origin}/agents/`);
  await P.until(`!!${head("den")}`);
  await press(`${head("den")}.querySelector(".thost-name")`);
  ok(await seen(SAID), "…and after a reload", await P.ev(`${PAGE}?.textContent`));
  const back = await pair(den, "den"), k3 = known(den).find((k) => k !== other);
  ok(back.refused === null && back.on && k3 && k3 !== k2 && (await P.ev(`JSON.parse(localStorage.getItem("sb-hosts-v1")).length`)) === 2, "a new link from it: paired and connected again, in its old place", back);

  ok(await seen(on("attic")) && known(attic).join() === atticKey, "the other host goes on through all of it, by the key it knew");
  ok(!P.errors.length, "no errors on the page", P.errors);
} catch (e) {
  ok(false, "stopped", String(e?.stack ?? e).slice(0, 600));
} finally {
  for (const H of hosts) { try { H.stop(); } catch {} }
  await B?.close();
  server?.kill("SIGKILL");
  rmSync(home, { recursive: true, force: true });
}
done();
