// ci: web-hosts.1 order=70 runner=bun chrome
// Agents outside that another browser of the person's let in (page/host-browsers.ts, page/outside.ts), in headless Chrome
// with a host: they're shown here; as that browser is removed from the host, the page says which end with it, and lets in
// the ones the person ticks, before the removal.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-outside-browsers.mjs
import { randomBytes } from "node:crypto";
import { b32lower } from "../../host/src/relay/wire.ts";
import { give, person } from "../../host/test/outside-kit.mjs";
import { rig, until } from "./projects-kit.mjs";

await rig("agents-outside-browsers", async (K) => {
  const { ok, P, H1, H2, seen } = K, newKey = () => ({ key: randomBytes(32).toString("base64url"), id: b32lower(randomBytes(17)).slice(0, 26) });
  const Dh = `document.querySelector("dialog.host-page-dlg[open]")`, Q = `document.querySelector("dialog.ou-stay[open]")`, note = () => P.ev(`${Dh}?.querySelector(".hp-paired-note")?.textContent`);
  await K.pair(H1); await K.pair(H2);
  const S = await K.project("Sagebrush"), lets = () => H1.peers.outside().map((x) => x.name).sort().join();
  // (another browser of theirs, paired with the host, which lets two in)
  const other = await person(), c = await other.pair(H1, true), a = newKey(), b = newKey();
  await give(c, await other.lets({ ...a, name: "on-the-laptop" }, [S]), await other.lets({ ...b, name: "not-known" }, [S]));
  ok(!!(await until(() => lets() === "not-known,on-the-laptop")), "both are let in on the host", lets());
  await K.open();
  await P.ev(`(document.querySelector('#threads .thost[data-key="host:${K.idOf(H1)}"] .thost-name').click(), true)`);
  await P.until(`!!${Dh}`);
  await P.ev(`(${Dh}.querySelector(".hp-details").open = true, true)`);
  await seen(`[...${Dh}.querySelectorAll(".hp-b button")].length === 1`);
  const remove = () => P.ev(`(${Dh}.querySelector(".hp-b button").click(), true)`);
  await remove();
  ok(await seen(`/on-the-laptop/.test(${Q}?.innerText ?? "") && /not-known/.test(${Q}.innerText) && ![...${Q}.querySelectorAll("input")].some((i) => i.checked)`), "OB-which: Remove says which agents outside only that browser let in, none of them chosen", await P.ev(`${Q}?.innerText`));
  await K.shot("outside-browser");
  await P.ev(`([...${Q}.querySelectorAll("button")].find((x) => x.textContent === "Cancel").click(), true)`);
  ok(await seen(`!${Q}`) && lets() === "not-known,on-the-laptop" && (await P.ev(`${Dh}.querySelectorAll(".hp-b").length`)) === 2, "OB-cancel: Cancel: nothing is removed");
  await remove(); await seen(`!!${Q}`);
  await P.ev(`(() => { const l = [...${Q}.querySelectorAll("label")].find((x) => x.textContent.startsWith("on-the-laptop")); l.querySelector("input").click(); [...${Q}.querySelectorAll("button")].find((x) => x.textContent === "Continue").click(); return true; })()`);
  ok(await seen(`/^Removed /.test(${Dh}.querySelector(".hp-paired-note").textContent)`), "the browser is removed", await note());
  ok(!!(await until(() => lets() === "on-the-laptop")), "OB-keep: the one that was ticked stays, let in by this browser; the other one ends", lets());
  // ---- shown here, and by whom
  await P.ev(`(${Dh}.close(), document.querySelector('${K.sec(S)} .thost-name').click(), true)`);
  ok(await seen(`/^on-the-laptop/.test(document.querySelector("dialog.project-page[open] .pp-outs")?.innerText ?? "") && document.querySelectorAll(".pp-outs button").length === 1`), "OB-shown: it's in its project's window, the ended one isn't", await P.ev(`document.querySelector("dialog.project-page[open] .pp-outs")?.innerText + " / " + document.querySelectorAll(".pp-outs button").length`));
});
