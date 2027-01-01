// ci: web-hosts.1 order=78 runner=bun chrome
// An agent found among many by a few typed letters (workspace/agent-filter.ts, chat-search-ui.ts), in headless Chrome with two
// hosts: "/" or the magnifier, "26", Enter; the arrows; Escape gives the list back; the words in chats stay below; a folded project.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-agent-filter.mjs
import { rig, sleep, until } from "./projects-kit.mjs";

await rig("agents-agent-filter", async (K) => {
  const { ok, P, H1, H2, seen } = K, js = JSON.stringify;
  const say = async (H, id, text) => { H.chats.send(id, { id: `m${Math.random()}`, text }); await until(() => H.chats.list().find((x) => x.id === id)?.running !== true); };
  const ids = {}; for (const n of [2, 9, 10, 12, 26, 27, 126]) { const id = (ids[n] = K.chat(H1, `Work ${String.fromCharCode(64 + n % 26 + 1)}`)); H1.messages.setAgent(id, { handle: `claude-${n}`, tags: ["tables"] }); }
  const other = K.chat(H2, "Fleet 26 plans"); await say(H2, other, "the word 26 is in this message"); await say(H1, ids[2], "nothing of the sort");
  await K.pair(H1); await K.pair(H2); await K.size(1280, 900);
  const key = async (name, code = name, text) => { for (const type of [text ? "keyDown" : "rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: name, code, windowsVirtualKeyCode: { ArrowDown: 40, ArrowUp: 38, Enter: 13, Escape: 27, "/": 191 }[name], ...(text && type === "keyDown" ? { text } : {}) }); await sleep(60); };
  const type = async (text) => { for (const c of text) await P.send("Input.insertText", { text: c }); };
  const found = () => P.ev(`[...document.querySelectorAll(".sb-cs-agents:not([hidden]) [data-agent] b")].map((b) => b.textContent).join()`), blur = () => P.ev(`(document.activeElement?.blur(), true)`);
  const open = `!document.querySelector(".sb-cs").hidden`, listed = `!document.querySelector("#threads").hidden`, shown = (id) => seen(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 8000);
  await seen(`document.querySelectorAll("#threads .thread .tas").length >= 7`, 10000);

  await blur(); await key("/", "Slash", "/");
  ok(await P.ev(`${open} && document.activeElement.matches(".sb-cs input")`) && (await P.ev(`document.activeElement.value`)) === "", "AF-slash: / opens the box, with nothing in it");
  await type("26"); const at = await found();
  ok(at === "@claude-26,Fleet 26 plans,@claude-126", "AF-26: at once: claude-26 first, then one with a 26 in its title or name", at);
  ok(await P.ev(`!${listed}`), "…in place of the list");
  // (a chat's first result is its title's: the message is under its "2 more")
  await seen(`(() => { const b = [...document.querySelectorAll('.sb-cs-group[data-chat="${other}"] .sb-cs-ghead button')].find((b) => /more/.test(b.textContent)); b?.click(); return !!b; })()`, 8000);
  ok(await seen(`[...document.querySelectorAll(".sb-cs-results .sb-cs-hit")].some((x) => /the word 26 is/.test(x.textContent))`, 8000), "AF-words: the words in chats stay below", await P.ev(`document.querySelector(".sb-cs").innerText`));
  await K.shot("filter-26");
  const none = await P.ev(`(() => { const i = document.querySelector(".sb-cs input"), n = () => document.querySelectorAll(".sb-cs-results .sb-cs-hit").length, had = n(); i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); return { had, left: n(), list: ${listed} }; })()`);
  ok(none.had > 0 && none.left === 0 && none.list, "AF-cleared: the words cleared: the results go in the same moment as the list is back", none);
  await P.ev(`(document.querySelector(".sb-cs input").focus(), true)`); await type("26"); await sleep(300);
  await P.ev(`(document.querySelector(".sb-cs input").focus(), true)`);
  await key("Enter", "Enter", "\r");
  ok((await shown(ids[26])) && await P.ev(`${listed} && !(${open})`), "AF-enter: Enter: claude-26 is shown, and the list is back", await P.ev(`document.querySelector("#threads .thread.on")?.textContent`));
  await P.ev(`(document.querySelector(".sb-cs-btn").click(), true)`); await sleep(100);
  ok((await P.ev(`document.querySelector(".sb-cs input").value`)) === "", "…and the box is empty the next time, from the magnifier too");
  await type("claude"); const many = await found();
  ok(many.split(",").length === 7 && many.startsWith("@claude-2,"), "AF-many: of those as near, the latest first", many);
  await key("ArrowDown"); await key("ArrowDown"); const second = await P.ev(`document.activeElement.dataset.agent`), want = await P.ev(`document.querySelectorAll(".sb-cs-agents [data-agent]")[1].dataset.agent`);
  await key("ArrowUp"); await key("ArrowUp"); const back = await P.ev(`document.activeElement.matches(".sb-cs input")`);
  ok(second === want && back, "AF-arrows: down to the second, and up again to the words", { second, want, back });
  await key("Escape"); ok(await P.ev(`${listed} && !(${open})`), "AF-escape: Escape: the list as it was");
  // (pressed right after typing, and let go when the search has been drawn again: the same button is there, and it opens)
  await blur(); await key("/", "Slash", "/"); await P.ev(`(document.activeElement.select(), true)`); await type("claude-9");
  const at9 = await P.ev(`(() => { const b = document.querySelector(".sb-cs-agents [data-agent]"); window.__nine = b; const r = b.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; })()`);
  await K.mouse("mousePressed", at9); await sleep(230);
  const stays = await P.ev(`window.__nine === document.querySelector(".sb-cs-agents [data-agent]") && document.activeElement === window.__nine`); await K.mouse("mouseReleased", at9);
  ok(stays && await shown(ids[9]) && await P.ev(`${listed} && !(${open})`), "AF-press: pressed right after typing and let go after the search was drawn again: it opens", { stays, on: await P.ev(`document.querySelector("#threads .thread.on")?.textContent`) });
  for (const typed of ["tables", "big-server"]) { await blur(); await key("/", "Slash", "/"); await P.ev(`(document.activeElement.select(), true)`); await type(typed); const l = await found(); ok(typed === "tables" ? l.split(",").length === 7 : l === "Fleet 26 plans", `AF-${typed}: by a tag, or a computer`, l); await key("Escape"); }
  // (more agents than fit: the list begins below the whole box, also scrolled, with nothing typed and with something found)
  for (let i = 0; i < 40; i++) K.chat(H1, `Filler ${String.fromCharCode(97 + i % 26)}${i > 25 ? "b" : ""}`);
  await seen(`document.querySelectorAll("#threads .thread").length > 40`, 15000);
  const over = () => P.ev(`(() => { const q = (s) => document.querySelector(s), r = (e) => e.getBoundingClientRect(), box = q(".sb-cs"), l = q("#threads"), rows = [...box.querySelectorAll(".sb-cs-row")].map((e) => r(e)), low = Math.max(...rows.map((x) => x.bottom));
    const at = [...box.querySelectorAll(".sb-cs-row > *")].map((e) => { const x = r(e), on = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2); return !!on && e.contains(on); });
    return { all: at.every(Boolean), apart: rows[1].top >= rows[0].bottom, below: l.hidden || r(l).top >= low, inside: r(box).bottom >= low - .5, list: l.hidden ? 0 : Math.round(r(l).height), tall: l.scrollHeight > l.clientHeight }; })()`);
  for (const [w, h, dark] of [[1280, 900], [1280, 500, true], [390, 780], [320, 568, true], [223, 446]]) {
    await K.size(w, h); await P.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] }); await sleep(200);
    if (await P.ev(`!document.querySelector("#side-agents").checkVisibility()`)) { await P.ev(`(document.querySelector("#menu").click(), true)`); await sleep(400); }
    await P.ev(`(document.querySelector(".sb-cs").hidden && document.querySelector(".sb-cs-btn").click(), true)`); await P.ev(`(() => { const i = document.querySelector(".sb-cs input"); i.focus(); i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`); await sleep(250);
    const top = await over(); await P.ev(`(document.querySelector("#threads").scrollTop = 300, true)`); await sleep(100); const down = await over();
    await K.shot(`filter-box-${w}x${h}`); await type("26"); await sleep(600); const found = await over(); await K.shot(`filter-box-${w}x${h}-26`);
    ok([top, down].every((x) => x.all && x.apart && x.below && x.inside && x.tall && x.list > 60) && found.all && found.apart && found.inside, `AF-box-${w}x${h}: the list begins below the whole search box, at its top and scrolled, and what's found too`, { top, down, found });
    await key("Escape");
  }
  await K.size(1280, 900);
  // (nor behind a window over the page, whatever it's made of)
  await P.ev(`(document.body.append(Object.assign(document.createElement("div"), { id: "over", role: "dialog", textContent: "over the page" })), document.querySelector("#over").setAttribute("role", "dialog"), true)`); await blur(); await key("/", "Slash", "/");
  const behind = await P.ev(open); await P.ev(`(document.querySelector("#over").remove(), true)`); ok(!behind, "AF-over: with a window over the page / opens nothing behind it");
  // (while writing, a / is a /)
  await P.ev(`(document.querySelector("#editor .mb-block")?.click(), document.querySelector("#editor textarea")?.focus(), true)`); await sleep(200);
  const writing = await P.ev(`!!document.activeElement.closest("#editor")`); await key("/", "Slash", "/"); const wrote = await P.ev(`(document.querySelector("#editor textarea")?.value ?? document.querySelector("#editor").innerText).trim()`);
  ok(writing && wrote === "/" && await P.ev(`!(${open})`), "AF-writing: a / typed in a message is a / there, and opens nothing", { writing, wrote }); await key("Escape");
  // (its project folded)
  const S = await K.project("Sagebrush"); H1.messages.setAgent(ids[26], { handle: "claude-26", tags: [S] }); await seen(`!!document.querySelector('${K.sec(S)}')`);
  await P.ev(`(document.querySelector('${K.sec(S)} .tcaret').click(), true)`); await sleep(300);
  await blur(); await key("/", "Slash", "/"); await type("26"); await sleep(100);
  ok((await found()).startsWith("@claude-26") && await P.ev(`/Sagebrush · lite/.test(document.querySelector(".sb-cs-agents .sb-cs-meta").textContent)`), "AF-folded: one in a folded project is found too, with where it is", await P.ev(`document.querySelector(".sb-cs-agents").innerText`));
  await key("Escape");
  for (const [w, h] of [[390, 780], [320, 640], [223, 446]]) {
    await K.size(w, h); await sleep(300); await P.ev(`(document.querySelector(".sb-cs").hidden && document.querySelector(".sb-cs-btn").click(), true)`); await P.ev(`(document.querySelector(".sb-cs input").select(), true)`); await type("claude"); await sleep(400);
    const r = await P.ev(`(() => { const b = document.querySelector(".sb-cs-agents").getBoundingClientRect(), f = document.querySelector(".sb-cs-agents [data-agent]").getBoundingClientRect(); return { left: b.left, right: b.right, first: f.top >= b.top && f.bottom <= innerHeight, wide: document.documentElement.scrollWidth - innerWidth }; })()`);
    ok(r.left >= 0 && r.right <= w && r.first && r.wide <= 0, `AF-${w}: nothing past the edge at ${w} px`, r); await K.shot(`filter-${w}`);
    await key("Escape");
  }
});
