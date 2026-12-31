// ci: web-hosts.1 order=60 runner=bun chrome
// How the Agents page reaches a host (page/host-way.ts), in headless Chromium against the assembled host (host/src/main.ts)
// and a real relay that is far away (100 ms each way): paired through the relay, from a link without the host's port, the
// page learns the port and goes over to it while a chat runs; the host's window says the way and the round trip; that way
// cut in the middle of the chat, the relay takes over with nothing lost or doubled, and the page never says the host is
// away; a host that doesn't take this page on its own port stays on the relay, and says so.
// A terminal that is open goes on over a change, too, and one that is just being opened, or ended.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-way.mjs
import "../own-home.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { hostPage } from "./host-page-kit.mjs";
import { slowWay } from "./slow-way.mjs";

// (the host's own port is reached through one that can be cut: its hello says that one)
let near = null, slowOpen = 0, slowEnd = 0;
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) {
  if (v.name === "term.open") return register.call(this, { ...v, handler: async (p, c) => { const r = await v.handler(p, c); await new Promise((ok) => setTimeout(ok, slowOpen)); return r; } });
  if (v.name === "term.end") return register.call(this, { ...v, handler: async (p, c) => { await new Promise((ok) => setTimeout(ok, slowEnd)); return v.handler(p, c); } });
  if (v.name !== "hello") return register.call(this, v);
  register.call(this, { ...v, handler: async (p, c) => { const r = await v.handler(p, c); return near && r.host.name === "lab box" ? { ...r, loopback: { ...r.loopback, port: near.port } } : r; } });
};

await hostPage("host-way page", { ms: 100 }, async (K) => {
  const { ok, ev, seen, way, sleep, origin, logs, record } = K;
  const H = K.host("lab box", {}), S = K.host("shy box", { origins: [] });
  near = slowWay(H.transport.loopbackPort, 0);
  const online = () => ev(`(window.dispatchEvent(new Event("online")), true)`), over = async (on, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(20)) if (near.size > 0 === on) return true; return false; };

  // ---- a host that doesn't take this page on its own port: the relay it is, and why
  ok("HW-shy-paired", await K.pair(S), "paired through the relay, from a link without a port");
  const far = await way(/^through the relay 127\.0\.0\.1:\d+, encrypted end to end, (2\d\d|3[0-4]\d) ms there and back$/, 15000);
  ok("HW-relay", far.ok, "the host's window says it's reached through the relay, and how long that takes there and back", far);
  await sleep(1500);
  ok("HW-refused", /doesn't take this page, and its log/.test((await way()).title) && logs.filter((l) => l.includes(`[loopback] a page of ${origin} was refused`)).length === 1 && !(await record(S)).port, "a host that doesn't take this page on its own port: the window says so, the host's log says how to allow it, and the port isn't kept", [far.title, logs.filter((l) => l.includes("[loopback]"))]);
  ok("HW-one", S.transport.connections() === 1, "one connection to it", S.transport.connections());
  await K.forget();

  // ---- the port learned from the host, and gone over to while a chat runs
  near.hold(true);
  ok("HW-paired", await K.pair(H), "the second one is paired, the same way");
  const id = await K.chat(H);
  await K.listen();
  ok("HW-first", (await way()).text.startsWith("through the relay"), "while its own port doesn't answer: the relay", await way());
  ok("HW-learned", (await record(H))?.port === near.port, "the port the host said is kept in its record", await record(H));
  near.hold(false);
  const first = K.talk(H, id, "one", 40, 50);
  await sleep(500);
  await online();
  ok("HW-near", await over(true), "its port answers: the page goes over to it");
  await first;
  const one = await K.heard("one", 40);
  ok("HW-moved", one.ok && await K.quiet(), "…in the middle of a chat: none of it lost or doubled, and nothing said about it", [one.got, await ev(`window.away`)]);
  await sleep(2500);
  ok("HW-left", H.transport.connections() === 1 && near.size === 1, "the connection it left is closed", [H.transport.connections(), near.size]);
  const here = await way(new RegExp(`^on this device, port ${near.port}, \\d+ ms there and back$`));
  ok("HW-window", here.ok && /not through the relay/.test(here.title), "the host's window says that it's on this device", here);

  // ---- that way cut in the middle of the chat: the relay again
  const second = K.talk(H, id, "two", 40, 50);
  await sleep(700);
  near.hold(true); near.cut();
  await K.say("typed as it broke");
  await second;
  const two = await K.heard("two", 40);
  ok("HW-back", near.size === 0 && (await way()).text.startsWith("through the relay"), "cut: the relay takes over", await way());
  ok("HW-kept", two.ok && await K.quiet(), "…with nothing of the chat lost or doubled, and the page never says that the host is away", [two.got, await ev(`window.away`)]);
  const typed = await K.once(H, id, "typed as it broke");
  ok("HW-typed", typed.ok, "…and what was sent as it broke is there, once", typed.at);

  // ---- that way says nothing more, and isn't closed
  near.hold(false);
  await online();
  ok("HW-again", await over(true), "its port answers again: gone over to");
  await sleep(1500);
  near.freeze();
  await online();
  ok("HW-frozen", await over(true) && await K.quiet(), "found dead in seconds and its port tried again at once, with nothing said about it", [near.size, await ev(`window.away`)]);

  // ---- a terminal opened through the relay just as the page goes over to the port: the answer comes after that
  near.hold(true); near.cut();
  const slow = await over(false) && (await way()).text.startsWith("through the relay");
  slowOpen = 8000;
  await ev(`(document.querySelector(".ht-open").click(), true)`);
  const rows = `[...document.querySelectorAll("#host-term .ht-body:not([hidden]) .xterm-rows > div")].map((r) => r.textContent.replace(/\\u00a0/g, " ").trimEnd()).join("")`;
  const line = async (t) => { await ev(`(document.querySelector("#host-term .ht-body:not([hidden]) textarea").focus(), true)`); await K.send("Input.insertText", { text: t }); for (const type of ["keyDown", "keyUp"]) await K.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) }); };
  const early = await seen(`!!document.querySelector("#host-term .ht-body:not([hidden]) textarea")`, 10000);
  await line("echo $((40 + 2)) early");
  await sleep(1500);
  near.hold(false);
  await online();
  const gone = await over(true, 5000), dock = `document.querySelector("#host-term").innerText`, notYet = !(await ev(`${rows}.includes("42 early")`));
  ok("HW-term-opening", slow && early && gone && notYet && await seen(`${rows}.includes("42 early")`, 15000) && !/Not typed/.test(await ev(dock)), "a terminal that is being opened as the way changes opens, and what was typed meanwhile goes in", { slow, early, gone, notYet, dock: await ev(dock) });
  slowOpen = 0;
  const shell = await seen(`!!document.querySelector("#host-term .ht-body:not([hidden]) textarea") && ${rows}.trim() !== ""`, 20000);
  await line(`PS1=; clear; for i in $(seq 120); do printf 'n%d ' $i; sleep 0.05; done; read a; echo "[got $a]"`);
  await seen(`/n5 /.test(${rows})`, 10000);
  near.hold(true); near.cut();
  await line("typed as it broke");
  const relayed = await over(false);
  await sleep(1500);
  near.hold(false);
  await online();
  const back = await over(true);
  await seen(`/\\[got [^\\]]*\\]/.test(${rows})`, 20000);
  const drawn = await ev(rows), numbers = [...drawn.matchAll(/n(\d+)/g)].map((m) => Number(m[1])), got = drawn.match(/\[got ([^\]]*)\]/g);
  ok("HW-term", shell && relayed && back && numbers.join() === Array.from({ length: 120 }, (_, i) => i + 1).join() && got?.join() === "[got typed as it broke]", "a terminal's output goes on over both changes, none of it lost or doubled, and what was typed as the way broke went in once", { shell, relayed, back, got, drawn: drawn.slice(0, 300), numbers: numbers.length });

  // ---- End pressed just before the page goes over to the port: answered on the way it was asked on, the shell there or not
  const D = `document.querySelector("#host-term")`, said = `(${D}.querySelector(".ht-say")?.textContent ?? "")`, main = () => [...H.terms.terms.values()].some((t) => t.id === "main" && !t.over);
  const btn = (words) => `[...${D}.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(words)} && b.offsetParent !== null)`;
  const press = async (words) => { await seen(`!!${btn(words)}`, 3000); await ev(`(${btn(words)}.click(), true)`); };
  const end = async () => { await ev(`(${D}.querySelector(".ht-more").click(), true)`); await press("End this shell"); };
  const goesOver = async () => { near.hold(false); await online(); const r = await over(true, 5000); await sleep(800); return r; };
  const toRelay = async () => { near.hold(true); near.cut(); return await over(false) && (await way()).text.startsWith("through the relay"); };
  const far1 = await toRelay();
  await sleep(1500);
  slowEnd = 5000;
  await end();
  const over1 = await goesOver(), during1 = [main(), await ev(said)], ended1 = await seen(`${said} === "Ended."`, 10000);
  ok("HW-term-end", far1 && over1 && during1[0] && during1[1] === "ending…" && ended1 && !main(), "End pressed as the way changes: it waits for the host's answer, and says that the shell ended", { far1, over1, during1, said: await ev(said), main: main() });
  slowEnd = 0;
  const far2 = await toRelay();
  slowOpen = 5000;
  await press("New shell");
  await sleep(300);
  await end();
  const over2 = await goesOver(), during2 = [main(), await ev(said)], ended2 = await seen(`${said} === "Ended."`, 10000);
  ok("HW-term-end-opening", far2 && over2 && during2[0] && during2[1] === "ending…" && ended2 && !main(), "…and pressed before the shell was there: it ends once it is", { far2, over2, during2, said: await ev(said), main: main() });
  slowOpen = 0;
  near.stop();
});
