// ci: web-runner order=183 runner=bun chrome
// A message taken back while its host updates (page/host-agents.ts, page/host-update.ts), in headless Chromium against the
// updating host of host-update-kit.mjs. Its answer never came; then it's taken back, while the update waits for a turn in
// another chat, or while the host is away. Its words are in the box at once; the host, once it's back, never runs that one;
// and sent again from the box the words run once.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-update-back.mjs
import "../own-home.mjs";
import { layout, linkVersion } from "../../host/src/release/upgrade.ts";
import { check, until } from "../../host/test/kit.mjs";
import { browser } from "./a14-cases.mjs";
import { at, dir, end, H, hold, letGo, release, set, site } from "./host-update-kit.mjs";
import { plainBox } from "./plain-box.mjs";

const { ok, done } = check("agents-host-update-back");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;

const B = await browser({ args: ["--window-size=1280,900"] });
try {
  const P = await B.tab();
  await plainBox(P.send);
  const seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  const click = (sel) => P.ev(`(document.querySelector(${J(sel)})?.click(), true)`);
  const ID = H.transport.keys.id, heading = `#threads .thost[data-key="host:${ID}"]`, on = `!!document.querySelector("#threads .thost .conn.on")`;
  const line = `(document.querySelector("dialog[open] .host-ver:not([hidden])")?.innerText.replace(/\\s+/g, " ") ?? "")`;
  const says = async (re) => ((await seen(`${re}.test(${line})`)) ? null : `${re}: ${await P.ev(line)}`);
  const press = (label) => P.ev(`([...document.querySelectorAll("dialog[open] .host-ver-acts button")].find((x) => x.textContent.startsWith(${J(label)}))?.click(), true)`);
  const box = `(document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").innerText).trim()`;
  const enter = () => P.key("Enter", { modifiers: 8 });
  const say = async (t) => { await P.draft(t); await sleep(80); await enter(); };
  const events = (chat) => (chat ? [chat] : H.chats.list().map((c) => c.id)).flatMap((id) => H.chats.get(id).after(0, 1e6));
  /** the ids it ran with */
  // (those a turn has begun with: one the host only keeps till it has updated hasn't run)
  const ran = (t) => { const began = new Set(events().flatMap((e) => e.params.event?.type === "turn_started" ? e.params.messages ?? [] : [])); return events().filter((e) => e.method === "chat.message" && e.params.text === t && began.has(e.params.id)).map((e) => e.params.id); };
  const running = (n) => until(() => H.chats.busy() === n, 10_000);
  const newThere = async () => { await click(`${heading} .tnew-host`); await P.until(`/^host-/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "") && !${box}`); await sleep(150); };
  const show = (chat) => click(`#threads .thread[data-thread="${chat}"]`);
  const row = (t) => `[...document.querySelectorAll("#log .user")].find((x) => x.innerText.includes(${J(t)}))`;

  await P.navigate(`${site}/agents/?speed=20&setup=1`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await P.navigate(`${site}/agents/?speed=20&p=1#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
  await click("dialog[open] .sb-yes");
  await P.until(on, 15_000);

  let version = 3;
  /** `away`: taken back while the host is away, else while its update waits; `again`: sent again at once, from the box;
   *  `other`: another chat is shown as the host comes back. */
  async function round(id, { away = false, again = false, other = false }) {
    const t = `words of ${id}`, to = `0.1.${++version}`, how = `${away ? "while its host is away for an update" : "while its host's update waits"}${again ? ", and sent again" : ""}${other ? ", another chat shown meanwhile" : ""}`;
    await newThere();
    await say(`begin ${id}`);
    await until(() => ran(`begin ${id}`).length === 1, 10_000);
    await P.until(`/^[a-z2-7]{16}$/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`, 15_000);
    const chat = await P.ev(`document.querySelector("#threads .thread.on").dataset.thread`);
    await running(0);
    // (it never reaches the host, and no answer comes)
    at["chat.send"] = (r) => (r?.text === t ? new Promise(() => {}) : undefined);
    await say(t);
    const doubt = await seen(`/No answer from lab box yet/.test(${row(t)}?.innerText ?? "")`, 45_000);
    // (a turn in another chat keeps the update waiting)
    await newThere();
    hold();
    await say(`hold on, ${id}`);
    await running(1);
    release(to);
    set({ down: 2500 });
    await click(`${heading} .thost-name`);
    await P.until(`!!document.querySelector("dialog.host-page-dlg[open] .hp-ver button")`);
    await click("dialog.host-page-dlg .hp-ver button");
    const not = [await says(/Check now/)];
    await press("Check now"); not.push(await says(new RegExp(`${to.replaceAll(".", "\\.")} is ready`)));
    await press("Update"); not.push(await says(/^Update to .*1 running turn/));
    await press("When idle"); not.push(await says(/^Updating to .* once/));
    await P.ev(`(document.querySelector("dialog[open]")?.close(), true)`);
    ok(doubt && !not.some(Boolean) && !!H.admin.upgrading, `${id}-ready: a message without an answer, and an update that waits for a turn in another chat`, { doubt, not });
    await show(chat);
    await P.until(`!!${row(t)}`);
    delete at["chat.send"];
    const old = H;
    if (away) { letGo(); await P.until(`!(${on})`, 20_000); }
    await P.ev(`([...(${row(t)}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Take back")?.click(), true)`);
    const back = await seen(`${box} === ${J(t)}`, 5000);
    if (again) { await P.draft(""); await enter(); } // (the box focused)
    await sleep(300);
    const early = ran(t).length;
    if (other) await newThere();
    letGo();
    await until(() => H !== old && linkVersion(layout(dir).current) === to, 30_000);
    await P.until(on, 30_000);
    const withdrawn = () => events(chat).filter((e) => e.method === "chat.receipt" && e.params.reason === "withdrawn").map((e) => e.params.id);
    await until(() => withdrawn().length > 0 && (!again || ran(t).length > 0), 15_000);
    await running(0);
    await sleep(1500); // (long enough for one that shouldn't run)
    if (other) { await show(chat); await P.until(`!!${row(`begin ${id}`)}`); await sleep(500); }
    const now = { back, early, ran: ran(t), withdrawn: withdrawn(), box: await P.ev(box), shown: await P.ev(`[...document.querySelectorAll("#log .user")].filter((x) => x.innerText.includes(${J(t)})).length`) };
    ok(back && early === 0 && now.withdrawn.length === 1 && !now.ran.includes(now.withdrawn[0]), `${id}-back: taken back ${how}: its words are in the box at once, and the host never runs that one`, now);
    ok(again ? now.ran.length === 1 && now.box === "" && now.shown === 1 : now.ran.length === 0 && now.box === t && now.shown === 0, `${id}-${again ? "once: …sent again, it runs once, and is in the chat once" : "box: …and they stay in the box"}`, now);
  }
  await round("HUB-waits", {});
  await round("HUB-waits-again", { again: true });
  await round("HUB-away", { away: true, other: true });
  await round("HUB-away-again", { away: true, again: true });
  ok(P.errors.length === 0, "HUB-errors: no page exceptions", P.errors);
} catch (e) {
  ok(false, `stopped: ${String(e?.stack ?? e).slice(0, 700)}`);
} finally {
  end();
  await B.close();
}
done();
