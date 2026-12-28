// ci: web-hosts.1 order=71 runner=bun chrome
// The file in front beside each chat. SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-pane-tab.mjs
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage } from "./host-page-kit.mjs";

await hostPage("agents-pane-tab", { ms: 20 }, async (K) => {
  const { ev, ok, until, press, seen } = K;
  for (const name of ["one.py", "two.py"]) writeFileSync(join(K.home, name), "print(42)");
  const H = K.host("lab"), b = H.chats.create("claude", "Other chat").id;
  await K.pair(H);
  const a = await K.chat(H);
  await K.say("Compare the two files.");
  await until('document.querySelector("#log").innerText.includes("stub reply")');
  const show = async (id) => {
    const row = `document.querySelector('#threads .thread[data-thread="${id}"]')`;
    await until(`!!${row}`); await press(row);
    await until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${id}"`);
  };
  const tab = 'document.querySelector("#artifacts .tab.on")?.dataset.tab';
  const first = `${tab}?.endsWith("/one.py")`;
  const open = async (name) => {
    const row = `document.querySelector('#side-files-body .ft-row[data-path="/${name}"]')`;
    await until(`!!${row}`);
    await ev(`${row}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
    await until(`${tab}?.endsWith("/${name}")`);
  };
  const load = (id) => K.go(`${K.origin}/agents/?chat=${id}&speed=25`);
  await open("one.py"); await open("two.py");
  const pick = async () => { await press('document.querySelector("#artifacts .tab")'); await until(first); };
  await pick(); await show(b); await show(a);
  ok("PT-return", await ev(first), "the file chosen is in front when the chat is shown again");
  await pick(); await load(a);
  await until('document.querySelectorAll("#artifacts .tab").length === 2');
  ok("PT-reload", await ev(first), "after a reload its first tab is still in front");
  await show(b); await open("one.py"); await load(b);
  ok("PT-empty", await seen(first), "a file opened before the first message is there on reload");
});
