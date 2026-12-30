// ci: web-hosts.1 order=66 runner=bun chrome
// Red and orange on the Agents page, in headless Chrome against an assembled host with stand-ins for its agents: only where
// there is something for the person to do. A chat that works, its spinner and Activity are green; an agent that isn't
// signed in is red until a later message was answered.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-colours.mjs
//   SHOTS=<a folder that is there>: pictures, light and dark
import "../own-home.mjs";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage } from "./host-page-kit.mjs";

await hostPage("agents-colours", { ms: 5 }, async (K) => {
  const { ok, ev, seen, until, sleep } = K, js = JSON.stringify;
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    const take = async (n) => { await sleep(250); writeFileSync(join(process.env.SHOTS, `${n}.png`), Buffer.from((await K.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
    await take(name);
    await K.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] }); await take(`${name}-dark`);
    await K.send("Emulation.setEmulatedMedia", { features: [] });
  };
  /** which colour it's drawn in: "warm" (red or orange), "green", "grey", "none" (see-through) */
  const colour = (sel, prop = "color", pseudo = null) => ev(`(() => { const e = document.querySelector(${js(sel)}); if (!e) return null; const c = document.createElement("canvas").getContext("2d"); c.fillStyle = getComputedStyle(e, ${js(pseudo)}).getPropertyValue(${js(prop)}); c.fillRect(0, 0, 1, 1); const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data; return !a ? "none" : r > g * 1.3 && r > b * 1.3 ? "warm" : g > r * 1.3 && g > b * 1.1 ? "green" : "grey"; })()`);
  const out = join(K.home, "signed-out");
  process.env.STUB_OUT = out;
  const H = K.host("lab box");
  ok("CO-paired", await K.pair(H), "a host is there");

  // ---- a chat that works
  const a = await K.chat(H), dot = `#threads .thread[data-thread="${a}"] .dot`;
  H.chats.send(a, { id: "w1", text: "slower hello" });
  await until(`!!document.querySelector(${js(dot)}) && !!document.querySelector("#log .spinner") && document.querySelector("#activity-btn").classList.contains("on")`);
  const works = { dot: await colour(dot, "background-color"), spinner: await colour("#log .spinner", "border-top-color"), icon: await colour("#activity-btn"), mark: await colour("#activity-btn", "background-color", "::after") };
  ok("CO-works", works.dot === "green" && works.spinner === "green" && works.icon === "grey" && works.mark === "green", "a chat that works: green in the list, in the chat and on Activity", works);
  await shot("works");
  await seen(`/stub reply to: slower hello/.test(document.querySelector("#log").innerText)`, 15000);
  ok("CO-done", await seen(`!document.querySelector("#activity-btn").classList.contains("on")`, 5000) && (await colour("#activity-btn", "background-color", "::after")) === "none", "once nothing runs, Activity has no mark");

  // ---- an agent that isn't signed in, and then is
  writeFileSync(out, "");
  const b = await K.chat(H);
  H.chats.send(b, { id: "s1", text: "hello" });
  await until(`!!document.querySelector("#log .turn-error")`);
  ok("CO-signin", (await colour("#log .turn-error")) === "warm", "an agent that isn't signed in: red", await ev(`document.querySelector("#log").innerText`));
  rmSync(out);
  H.chats.send(b, { id: "s2", text: "again" });
  ok("CO-signin-past", await seen(`/stub reply to/.test(document.querySelector("#log").innerText) && !!document.querySelector("#log .turn-error.past")`, 15000) && (await colour("#log .turn-error")) === "grey", "…once a later message was answered: grey", await ev(`document.querySelector("#log").innerText`));
  await shot("signed-in-again");
});
