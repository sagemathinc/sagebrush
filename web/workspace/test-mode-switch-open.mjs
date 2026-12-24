// ci: web-runner order=374 runner=bun
// The Agents tab's channel (web/workspace/mode-switch.ts, #1620/#1550), its chat-opening messages (#16907's narrow):
// a chat chosen in the Files tab's Agents section, or New chat, opens in the live Agents tab as the Files tab closes.
// Only "open-new" and "open:<id>" (letters, digits, _ and -, at most 64) open anything; anything else is ignored.
//   bun web/workspace/test-mode-switch-open.mjs
const { answerAgentsLive } = await import("./mode-switch.ts");

const results = [];
const check = (ok, what, detail) => { results.push([!!ok, what]); if (!ok) console.log("FAIL", what, JSON.stringify(detail)?.slice(0, 300)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const opened = [];
answerAgentsLive(() => true, { openChat: (id) => opened.push(id) });
const ch = new BroadcastChannel("sb-agents-live");
for (const m of ["open:abc_DEF-123", "open-new", "open:", "open:../x", "open:" + "a".repeat(65), "open:a b", "OPEN:abc", "open:abc extra", 42, { open: "x" }, "release"]) ch.postMessage(m);
await sleep(200);
check(JSON.stringify(opened) === JSON.stringify(["abc_DEF-123", null]), "only open:<id> of the strict form and open-new open a chat; everything else is ignored", opened);

// an idle Agents tab (not live) acts on none of them: it would save its older copy of the chats over the live tab's
{
  const idle = [];
  answerAgentsLive(() => false, { openChat: (id) => idle.push(id) });
  for (const m of ["open:abc", "open-new"]) ch.postMessage(m);
  await sleep(200);
  check(idle.length === 0, "an idle (not live) Agents tab ignores open:<id> and open-new", idle);
}

// (the live answer is unchanged: "live?" is answered "live" while live)
let live = false;
const ch2 = new BroadcastChannel("sb-agents-live");
ch2.onmessage = (e) => { if (e.data === "live") live = true; };
ch.postMessage("live?");
await sleep(200);
check(live, "live? is still answered live while live");
ch.close(); ch2.close();

const failed = results.filter(([ok]) => !ok).length;
console.log(failed ? `test-mode-switch-open: ${failed} failed` : `ok: the Agents tab's chat-opening messages, ${results.length} checks`);
process.exit(failed ? 1 : 0);
