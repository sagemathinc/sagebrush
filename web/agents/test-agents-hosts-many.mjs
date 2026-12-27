// ci: web-hosts.1 order=74 runner=bun chrome
// A person with many hosts, most of them switched off: each is tried again and again, and the Agents page stays quick
// meanwhile. In headless Chrome on the built page, one host that's there and 39 that aren't: the longest that the page stands
// still, and how often it reads through what is stored of the hosts (each try used to draw the whole Files tree anew, and that to
// read all of it for each place in it, so the page did nothing else, and what the account said of its hosts came too late).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-hosts-many.mjs
import "../own-home.mjs";
import { hostPage } from "./host-page-kit.mjs";

await hostPage("agents-hosts-many", { ms: 5 }, async (K) => {
  const { ok, ev, until, sleep } = K;
  await K.pair(K.host("lab box"));
  const rec = (n) => ({ id: "b".repeat(23) + "abcdefghijklmnopqrstuvwxyz234567"[n % 32] + "ab"[n >> 5] + "a", name: `m${n}`, key: Buffer.from(Array.from({ length: 32 }, (_, i) => (i ? 7 : n))).toString("base64url"), port: 39000 + n, paired: 1790000000000 + n });
  await ev(`(localStorage.setItem("sb-hosts-v1", JSON.stringify([...JSON.parse(localStorage.getItem("sb-hosts-v1")), ...${JSON.stringify(Array.from({ length: 39 }, (_, i) => rec(i + 1)))}])), true)`);
  await K.go(await ev(`location.href.replace(/([?&])speed=\\d+/, "$1speed=77")`));
  await until(`document.querySelectorAll("#threads .thost").length >= 40`, 30000);
  await until(`!!document.querySelector("#threads .thost .conn.on")`, 30000);
  await sleep(2000);
  await ev(`(() => {
    const parse = JSON.parse; window.__reads = 0; window.__still = 0;
    JSON.parse = function (s, ...a) { if (typeof s === "string" && s.includes('"id":"bbbbbbbbbbbbbbbbbbbbbbb')) __reads++; return parse.call(this, s, ...a); };
    let t = performance.now(); setInterval(() => { const now = performance.now(); __still = Math.max(__still, now - t); t = now; }, 50);
    return true;
  })()`);
  await sleep(10000);
  const [reads, still] = await ev(`[__reads, Math.round(__still)]`);
  console.log(`  (${reads} reads in 10 s, still for ${still} ms at most)`);
  const lines = await ev(`[...document.querySelectorAll("#side-files-body .ft-status")].map((x) => x.textContent).filter((x) => x === "offline").length`);
  ok("HM-reads", reads < 5000, "39 hosts that are off, tried again and again: what is stored of the hosts isn't read through for each of them all the time", reads);
  ok("HM-still", still < 1500, "…and the page never stands still for long", still);
  ok("HM-said", lines > 0, "…and Files says that they're offline", lines);
});
