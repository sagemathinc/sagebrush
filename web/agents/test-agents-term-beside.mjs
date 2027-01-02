// ci: web-hosts.1 order=77 runner=bun chrome
// A terminal left open while the person goes to a chat on another computer: it says which computer each is on, and nothing
// once they're on the same one again, or the chat is out of sight. The shell neither moves nor changes its size.
// SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-term-beside.mjs
import "../own-home.mjs";
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-term-beside", async (K) => {
  const { H1, H2, P, ok, press, seen } = K;
  const a = K.chat(H1, "Readings"), b = K.chat(H2, "Figures");
  await K.size(1366, 768);
  await K.pair(H1); await K.pair(H2);
  const show = async (id, name) => {
    await P.until(`!!document.querySelector('${K.row(id)}')`);
    await press(K.row(id));
    await P.until(`document.querySelector('.ht-open').title === 'Terminal on ${name}'`);
    await sleep(200);
  };
  const line = async (text) => {
    await P.ev(`(document.querySelector("#host-term .ht-body:not([hidden]) .xterm-helper-textarea").focus(), true)`);
    await P.send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : "" });
  };
  const term = 'document.querySelector("#host-term")', body = `${term}?.querySelector(".ht-body:not([hidden])")`, output = `${body}?.querySelector(".xterm-rows")?.textContent`;
  const status = `${term}.querySelector(".ht-say").textContent`, NOTE = "On lite. This chat is on big-server.";
  const geometry = () => P.ev(`JSON.stringify([${term}, ${body}].map((e) => e.getBoundingClientRect()))`);
  /** all of it can be read: none cut off, and inside the window */
  const whole = `(() => { const s = ${term}.querySelector(".ht-say"), r = s.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && s.scrollWidth <= s.clientWidth && s.scrollHeight <= s.clientHeight; })()`;
  await show(a, "lite");
  await press(".ht-open");
  await P.until(`${output}?.includes("$")`, 15000);
  ok(await P.ev(status) === "", "TB-same: the chat's own computer: nothing is said", await P.ev(status));
  for (const width of [1366, 390]) {
    await K.size(width, 768); await sleep(400);
    const before = await geometry();
    await show(b, "big-server");
    const note = await P.ev(status), after = await geometry();
    ok(note === NOTE && await P.ev(whole), `TB-host-${width}: with a chat on another computer, the terminal says which computer each is on, whole`, note);
    ok(after === before, `TB-still-${width}: and the shell stays where it was`, [before, after]);
    await K.shot("term-beside-" + width);
    await line(`x=${width}; echo shell-$x`);
    await show(a, "lite");
    ok(await seen(`${output}?.includes("shell-${width}")`) && await P.ev(status) === "" && await geometry() === before, `TB-back-${width}: back on the first chat it's the same shell, and nothing is said`, await P.ev(status));
  }
  await K.size(1366, 768); await sleep(400);
  await show(b, "big-server");
  await P.ev(`(document.body.classList.add("board-on"), true)`); await sleep(100);
  const over = await P.ev(status);
  await P.ev(`(document.body.classList.remove("board-on"), true)`); await sleep(100);
  ok(over === "" && await P.ev(status) === NOTE, "TB-covered: with the chat out of sight nothing is said of it, and it's said again after", [over, await P.ev(status)]);
  await press(".ht-open");
  ok(await seen(`${term}.querySelectorAll(".ht-tab").length === 2 && ${output}?.includes("$")`, 15000) && await P.ev(status) === "", "TB-second: this chat's own shell, in a tab beside it: nothing is said", await P.ev(status));
  await press("#host-term .ht-tab[aria-selected=false]");
  ok(await seen(`${status} === ${JSON.stringify(NOTE)}`, 3000), "TB-tab: back on the first shell's tab: said again", await P.ev(status));
});
