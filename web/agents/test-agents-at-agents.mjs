// ci: web-hosts.1 order=76 runner=bun chrome
// @ in the message box offers the person's agents before the files, in headless Chrome with two hosts: which, in what
// order, what's written for one, and that nothing is sent to it by that.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-at-agents.mjs
//   SHOTS=<a folder that is there>: pictures
import { hostsAs, rankAgents } from "./at-menu.ts";
import { rig, until } from "./projects-kit.mjs";

await rig("agents-at-agents", async (K) => {
  const { ok, P, H1, H2, seen } = K, js = JSON.stringify;
  { // (the order alone)
    const a = (name, title, at) => ({ name, title, host: "h", text: `@${name}`, at }), l = [a("codex-60", "Sixty", 9), a("my-codex-6", "Mine", 8), a("codex-6", "Six", 1), a("other", "About codex-6", 7), a("last", "Last", 20)];
    const by = (q, of = l) => rankAgents(q, of).map((x) => x.name).join();
    ok(by("codex-6") === "codex-6,codex-60,my-codex-6,other" && by("CODEX-6") === by("codex-6"), "AA-order: the name typed, those that begin so, those that have it, then titles", by("codex-6"));
    ok(by("") === "last,codex-60,my-codex-6,other" && by("nobody") === "", "…nothing typed: the few last at work; nobody of that name: none", by(""));
    const as = (own, ...l) => [...hostsAs(own, l.map(([id, name]) => ({ id, name })))].map((x) => x.join("=")).join();
    ok(as("home1", ["home1", "Home"], ["lab11", "Lab"], ["lab22", "Lab"], ["abcd5", "Box.local"], ["efgh6", "home"]) === "lab11=lab-lab1,lab22=lab-lab2,abcd5=box-local,efgh6=home-efgh", "AA-hosts: each host as the chat's own calls it: two of one name, and one named as the own", as("home1", ["home1", "Home"], ["lab11", "Lab"], ["lab22", "Lab"], ["abcd5", "Box.local"], ["efgh6", "home"]));
    const many = Array.from({ length: 400 }, (_, i) => a(`fox-${i}`, `T${i}`, 1000 - i));
    ok(by("fox", [...many, a("fox", "T", 0)]).split(",")[0] === "fox" && rankAgents("fox", many).length === 8, "…the exact one first among 400, and no more than 8 listed", by("fox", many));
  }
  const relay = K.chat(H1, "Relay tests"), docs = K.chat(H1, "The manual"), twin1 = K.chat(H1, "Kernels here"), far = K.chat(H2, "Upgrade the kernels"), twin2 = K.chat(H2, "Kernels there");
  const named = (H, id, handle) => H.messages.setAgent(id, { handle, tags: ["work"] });
  named(H1, relay, "relay-tests"); named(H1, docs, "manual"); named(H1, twin1, "kernels"); named(H2, far, "codex-6"); named(H2, twin2, "kernels");
  await K.pair(H1); await K.pair(H2); await K.open();
  const texts = (H, chat) => H.chats.get(chat).after(0, 100_000).filter((e) => e.method === "chat.message").map((e) => e.params.text);
  const rows = () => P.ev(`[...document.querySelectorAll(".at-menu > *")].map((e) => e.matches(".at-sec") ? "[" + e.textContent + "]" : e.matches(".at-agent") ? e.querySelector("b").textContent.trim() + " | " + e.querySelector("span").textContent : e.matches(".at-file") ? "file" : "hint")`);
  const box = `document.querySelector("#editor textarea, #editor .me-c")`, text = () => P.ev(`(() => { const e = ${box}; return (e.value ?? e.innerText).replace(/\\u00a0/g, " ").replace(/\\u200b/g, ""); })()`);
  const go = async (id) => { await P.until(`!!document.querySelector(${js(K.row(id))})`); await P.ev(`(document.querySelector(${js(K.row(id))}).click(), true)`); await P.until(`!!document.querySelector("#editor .mb, #editor .me-c")`); };
  const type = async (t) => {
    await P.ev(`(() => { const e = ${box} ?? document.querySelector("#editor .mb-block"); if (!e.matches("textarea, .me-c")) e.click(); return true; })()`); await P.until(`!!${box}`);
    // (emptied as a person does it: all of it chosen, and Delete)
    await P.ev(`(${box}.focus(), true)`);
    for (const [k, vk, commands] of [["a", 65, ["selectAll"]], ["Backspace", 8, ["deleteBackward"]]]) for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: k, code: k === "a" ? "KeyA" : k, modifiers: k === "a" ? 2 : 0, windowsVirtualKeyCode: vk, ...(type === "rawKeyDown" ? { commands } : {}) });
    if (!(await seen(`!(${box}.value ?? ${box}.innerText).replace(/\\u200b/g, "").trim()`, 3000))) throw new Error("the message box isn't empty");
    await P.send("Input.insertText", { text: t });
  };
  const key = async (k, vk, mods = 0) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: k, code: k, modifiers: mods, windowsVirtualKeyCode: vk, ...(type === "keyDown" && k === "Enter" ? { text: "\r" } : {}) }); };
  const listed = `document.querySelectorAll(".at-menu .at-agent").length`;

  // ---- which, and what's written
  await go(relay); await type("@"); await seen(`${listed} === 4`);
  let r = await rows();
  ok(r[0] === "[Agents]" && r.filter((x) => x.startsWith("@")).length === 4 && !r.some((x) => x.startsWith("@relay-tests")), "AA-all: @ alone: the agents of both hosts, none of them working, but for the chat's own", r); await K.shot("aa-all");
  await type("ask @codex-6"); await seen(`${listed} === 1`); r = await rows();
  ok(r[1] === "@codex-6 | Upgrade the kernels · big-server", "AA-name: one is found by its name, on another host than the chat's", r); await K.shot("aa-name");
  await key("Enter", 13);
  ok(await seen(`!document.querySelector(".at-menu")`) && (await text()).trimEnd() === "ask @codex-6@big-server", "AA-far: chosen: its name with its host's is written", await text());
  await type("ask @manual"); await seen(`${listed} === 1`); r = await rows(); await key("Enter", 13); await seen(`!document.querySelector(".at-menu")`);
  ok(r[1] === "@manual | The manual" && (await text()).trimEnd() === "ask @manual", "AA-near: one on the chat's own host: the name alone", [r, await text()]);
  await type("@kernels"); await seen(`${listed} === 3`); r = await rows();
  ok(["@kernels | Kernels here · lite", "@kernels | Kernels there · big-server"].every((x) => r.slice(1, 3).includes(x)) && r[3] === "@codex-6 | Upgrade the kernels · big-server", "AA-alike: two of one name: each with its host; then the one whose title has it", r); await K.shot("aa-alike");
  await key("Escape", 27); ok(await seen(`!document.querySelector(".at-menu")`), "Escape closes it");

  // ---- sent: to the chat's agent only
  await type("ask @codex-6"); await seen(`${listed} === 1`); await key("Enter", 13); await seen(`!document.querySelector(".at-menu")`); await P.send("Input.insertText", { text: "how far it is" });
  const before = texts(H2, far).length; await key("Enter", 13, 8);
  ok(await until(() => texts(H1, relay).some((t) => t.startsWith("ask @codex-6@big-server how far it is")), 8000), "AA-sent: the chat's agent has the name in the message", texts(H1, relay));
  await until(() => !H1.chats.isRunning(relay)); await new Promise((f) => setTimeout(f, 500));
  ok(texts(H2, far).length === before, "…and nothing is sent to the one named", texts(H2, far));

  // ---- on a phone
  for (const [w, dark] of [[390, false], [320, true]]) {
    await K.size(w, 700, true); await K.dark(dark); await K.open(); await go(relay); await type("@kernels"); await seen(`${listed} === 3`);
    const m = await P.ev(`(() => { const r = document.querySelector(".at-menu").getBoundingClientRect(), b = [...document.querySelectorAll(".at-menu button")].map((x) => x.getBoundingClientRect().height); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, least: Math.min(...b), box: ${box}.getBoundingClientRect().top, wide: document.documentElement.scrollWidth }; })()`);
    ok(m.left >= 0 && m.right <= w && m.top >= 0 && m.bottom <= m.box + 1 && m.least >= 44 && m.wide <= w, `AA-phone-${w}: above the box, inside the window, rows of 44 px or more`, m); await K.shot(`aa-phone-${w}`);
    const p = await K.at(".at-menu .at-agent"), first = (await rows())[1]; await P.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] }); await P.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    ok(await seen(`!document.querySelector(".at-menu")`) && await text() === `@kernels${/big-server/.test(first) ? "@big-server" : ""} `, "…a tap chooses that one", [first, await text()]);
  }
  await K.size(1280, 900); await K.dark(false); await K.open();

  // ---- a host that's away
  await K.stop(H2); await seen(`document.querySelectorAll("#threads .conn.on").length === 1`); await go(relay); await type("@kernels"); await seen(`${listed} === 1`); r = await rows();
  ok(r[1] === "@kernels | Kernels here" && !r.some((x) => /big-server/.test(x)), "AA-away: a host that isn't connected: its agents aren't offered", r);
});
