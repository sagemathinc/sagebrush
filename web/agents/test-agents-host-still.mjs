// ci: web-hosts.1 order=65 runner=bun chrome
// A host that stands still for some seconds (its disk is busy, say) while the page is connected to it directly
// (page/host-live.ts), in headless Chromium against the assembled host and a relay that is 100 ms away each way: a file
// saved, a line typed in a terminal and a chat message sent meanwhile are each done once and answered, on the connection
// they went out on; nothing is said of a lost connection. And one that stands still for longer than a connection is given;
// and the direct way gone without a word while the host is well: the same three, through the relay.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-still.mjs
import "../own-home.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { hostPage } from "./host-page-kit.mjs";

// (what reaches the host, call by call)
const calls = [], register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) { return register.call(this, { ...v, handler: (p, c) => { calls.push([v.name, c.conn?.via]); return v.handler(p, c); } }); };
const count = (name) => calls.filter(([n]) => n === name).length;

await hostPage("host-still page", { ms: 100 }, async (K) => {
  const { ok, ev, seen, until, sleep, far } = K;
  const file = join(K.home, "work", "notes.txt");
  writeFileSync(file, "# Notes\n\nfirst");
  const H = K.host("lab box", { origins: [], direct: "local" }), T = H.transport;
  const direct = async (ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (T.direct.size === 1 && far.size === 0) return true; return false; };
  ok("HS-paired", await K.pair(H), "paired through the relay");
  const id = await K.chat(H);
  ok("HS-direct", await direct(), "direct", [T.direct.size, far.size]);

  // ---- a file, a terminal and the chat's box, each with words that wait to go
  const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => (r.dataset.place ?? "").startsWith("machine:") && r.dataset.path?.split("/").pop() === ${JSON.stringify(name)})`;
  await until(`!!${row("work")}`); await K.press(row("work"));
  await until(`!!${row("notes.txt")}`); await K.press(row("notes.txt"));
  const toggle = `[...document.querySelectorAll("#artifacts .mode-toggle")].find((b) => !b.hidden && b.offsetParent !== null)`;
  const area = `document.querySelector("#artifacts textarea.lf-edit")`, saved = `(document.querySelector("#artifacts .saved")?.textContent ?? "")`;
  // (the file may still be on its way as the button is there: pressed once its words are)
  await until(`!!${toggle} && document.querySelector("#artifacts").innerText.includes("first")`);
  for (let i = 0; i < 5 && !(await seen(`!!${area}`, 4000)); i++) await K.press(toggle);
  await until(`!!${area}`);
  await ev(`(document.querySelector(".ht-open").click(), true)`);
  const term = `document.querySelector("#host-term .ht-body:not([hidden]) textarea")`;
  const rows = `[...document.querySelectorAll("#host-term .ht-body:not([hidden]) .xterm-rows > div")].map((r) => r.textContent.replace(/\\u00a0/g, " ").trimEnd()).join("\\n")`;
  await until(`!!${term} && ${rows}.trim() !== ""`);
  const type = (into, text) => `(${into}.focus(), document.execCommand("insertText", false, ${JSON.stringify(text)}))`;
  const enter = `["keydown", "keyup"].forEach((t) => ${term}.dispatchEvent(new KeyboardEvent(t, { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true })))`;

  /** The host stands still for `ms` (0: it doesn't, but the direct way says nothing more); as it begins to, the page does all
   *  three. */
  async function still(ms, word) {
    await direct(); await sleep(1500); await K.listen();
    await ev(`(window.words = [], clearInterval(window.eye), window.eye = setInterval(() => { for (const w of [${saved}, document.querySelector("#host-term")?.innerText ?? ""]) if (/not connected|reconnecting|not typed|changed elsewhere|wasn't saved|couldn't/i.test(w)) window.words.push(w.slice(0, 200)); }, 50), true)`);
    await ev(`(document.querySelector("#editor textarea") ? 0 : document.querySelector("#editor .mb-block").click(), true)`);
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) { const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const t of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type: t, x, y, button: "left", clickCount: 1 }); await until(`!!document.querySelector("#editor textarea")`, 5000); }
    await ev(`(document.querySelector("#editor textarea").focus(), true)`); await K.send("Input.insertText", { text: `chat ${word}.` });
    const pid = T.direct.pid, was = { write: count("fs.write"), send: count("chat.send") };
    await ev(`(setTimeout(() => {
      document.getElementById("send").click();
      ${type(term, `echo "[$((40 + 2)) ${word}]"`)}; ${enter};
      ${area}.focus(); ${area}.setSelectionRange(${area}.value.length, ${area}.value.length); ${type(area, ` ${word}`)};
    }, 300), true)`);
    if (ms) Bun.sleepSync(ms); else process.kill(pid, "SIGSTOP");
    const at = Date.now();
    const answered = await seen(`document.querySelector("#log").innerText.includes("stub reply to: chat ${word}.")`, 20000);
    const ran = await seen(`${rows}.includes("[42 ${word}]")`, 10000), kept = await seen(`/^Saved/.test(${saved})`, 10000);
    await sleep(1500);
    return {
      took: Date.now() - at, answered, ran, kept, onHost: readFileSync(file, "utf8").endsWith(` ${word}`), once: K.said(H, id).filter((x) => x === `chat ${word}.`).length === 1 && (await ev(rows)).split(`\n[42 ${word}]`).length === 2,
      calls: { write: count("fs.write") - was.write, send: count("chat.send") - was.send }, words: await ev(`window.words`), away: await ev(`window.away`), term: ran ? undefined : (await ev(rows)).slice(-300), same: T.direct.pid === pid && T.direct.size === 1 && far.size === 0,
    };
  }
  const fine = (r) => r.answered && r.ran && r.kept && r.onHost && r.once && r.calls.write === 1 && r.calls.send === 1 && r.words.length === 0 && r.away.every((x) => /wait/.test(x));
  const three = await still(3000, "three");
  ok("HS-three", fine(three), "the host stands still for 3 seconds: the file saved, the line run and the message answered, each once, and nothing said", three);
  ok("HS-three-same", three.same, "…on the direct connection, which goes on", three);
  const six = await still(6000, "six");
  ok("HS-six", fine(six), "for 6 seconds: the same", six);
  ok("HS-six-same", six.same, "…on the same connection", six);

  // ---- for longer: that connection is given up, and all is there once the host goes on
  const long = await still(14_000, "long");
  ok("HS-long", long.answered && long.ran && long.onHost && long.once && await seen(`/^Saved/.test(${saved})`, 20000), "for 14 seconds: all of it is done once as the host goes on", long);

  // ---- the way itself gone, and the host well: what went out on it goes again through the relay
  // (it was tried again a while later only, for it had broken within a minute; at once when the network is back)
  await ev(`(window.dispatchEvent(new Event("online")), true)`);
  ok("HS-again", await direct(), "direct again", [T.direct.size, far.size]);
  const way = await still(0, "way");
  ok("HS-way", way.answered && way.ran && way.onHost && way.kept && way.once && way.calls.send === 1 && way.away.length === 0 && way.took < 15_000, "the direct way says nothing more: through the relay, all of it is done once, within seconds", way);
});
