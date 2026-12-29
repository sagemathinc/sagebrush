// ci: web-hosts.1 order=68 runner=bun chrome
// A host whose version doesn't take what this page writes for every host, in headless Chromium: one with no shared records
// at all (0.1.21). Where a post for every host is written, and on its thread, the Board names that host; nothing moves for
// it; and it goes by itself once the host is a later one that has the post. The host is of this version, with those calls
// answered as the earlier one does.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-behind.mjs
import "../own-home.mjs";
import { hostPage } from "./host-page-kit.mjs";
import { ERR } from "../../host/src/protocol.ts";
import { VerbError, VerbTable } from "../../host/src/verbs.ts";

/** what the host is now: 21, or 0 for this version */
let like = 21;
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) {
  if (!v.name.startsWith("global.")) return register.call(this, v);
  return register.call(this, { ...v, handler: async (p, c) => {
    if (like === 21) throw new VerbError(ERR.UNKNOWN_METHOD, `no method "${v.name}"`);
    return v.handler(p, c);
  } });
};

await hostPage("agents-host-behind", { ms: 5 }, async (K) => {
  const { ok, ev, seen, until, sleep, press } = K, js = JSON.stringify, NAME = "lab box", P = "#board-page .b-main ";
  const ON = `!!document.querySelector("#threads .thost .conn.on")`, OFF = `!document.querySelector("#threads .thost .conn.on")`;
  const text = (q) => ev(`document.querySelector(${js(q)})?.innerText.replace(/\\s+/g, " ").trim() ?? ""`);
  const button = (q, name) => `[...document.querySelectorAll(${js(`${q} button`)})].find((b) => b.textContent.trim() === ${js(name)})`;
  const LINE = "lab box needs an update to get this.", LATE = "lab box needs an update before its agents get this.";
  const says = (q, is, ms = 8000) => seen(`(document.querySelector(${js(q)})?.innerText.replace(/\\s+/g, " ") ?? "").includes(${js(is)})`, ms), not = (q, is, ms = 15000) => seen(`!(document.querySelector(${js(q)})?.innerText.replace(/\\s+/g, " ") ?? "").includes(${js(is)})`, ms);
  /** where the reply's box is, in a window, a narrow one and on a phone, and whether the line under it is all to be seen there */
  const places = async () => {
    const out = [];
    for (const [width, height] of [[1280, 800], [901, 700], [320, 568]]) {
      await K.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 }); await sleep(300);
      out.push(await top(P + ".reply .box"), await ev(`(() => { const l = document.querySelector(${js(P + ".reply .late")}), r = l.getBoundingClientRect(); return r.bottom <= innerHeight && l.scrollHeight <= l.clientHeight && [...l.querySelectorAll(".limit, .limit > *")].every((x) => x.scrollWidth <= x.clientWidth); })()`));
    }
    await K.send("Emulation.clearDeviceMetricsOverride"); await sleep(300);
    return js(out);
  };
  const top = (q) => ev(`Math.round(document.querySelector(${js(q)}).getBoundingClientRect().top)`);
  let H = K.host(NAME);
  /** the same host, as another version */
  const as = async (v) => { H.stop(); await until(OFF, 15000); like = v; H = K.host(NAME); await until(ON, 60000); };
  await K.pair(H); await until(ON, 20000);

  // ---- where the post is written
  await ev(`(document.querySelector("#side-board").click(), true)`); await until(`!!${button("#board-page .list-top", "Post an instruction")}`, 15000);
  await press(button("#board-page .list-top", "Post an instruction")); await until(`!!document.querySelector("#board-page .form select[aria-label=Computer]")`);
  // (the list has a host, and Every host, once they are known here)
  const pick = async (v) => (await until(`!!document.querySelector("#board-page .form select[aria-label=Computer] option[value=${js(js(v)).slice(1, -1)}]")`), await ev(`(() => { const s = document.querySelector("#board-page .form select[aria-label=Computer]"); s.value = ${js(v)}; s.dispatchEvent(new Event("change")); return s.value; })()`));
  await pick("global");
  ok("HB-form", await says(P + ".form", LATE), "a post for every host: the form names the host that gets it only once it's updated", await text(P + ".form"));
  await pick(H.transport.keys.id);
  ok("HB-form-one", await not(P + ".form", LATE, 3000), "…for that host alone, which has a board: nothing", await text(P + ".form"));
  await pick("global"); await says(P + ".form", LATE);
  const type = (q, t) => ev(`(() => { const i = document.querySelector(${js(q)}); i.value = ${js(t)}; i.dispatchEvent(new Event("input")); return true; })()`);
  await type(P + ".form input[type=text]", "Survey plan"); await type(P + ".form textarea", "Pack a torch and water.");
  // (on a phone the controls are at the foot of the scrolled form when the host gets the update)
  await K.send("Emulation.setDeviceMetricsOverride", { width: 320, height: 568, deviceScaleFactor: 1, mobile: true });
  await sleep(300);
  await ev(`(() => { const f = document.querySelector("${P}.form"); f.scrollTop = f.scrollHeight; return true; })()`);
  const controls = () => ev(`(() => { const f = document.querySelector("${P}.form"); return [f.scrollTop, ...[f.querySelector("textarea"), f.querySelector("select"), ${button(P + ".form", "Post")}].map((x) => Math.round(x.getBoundingClientRect().top))]; })()`);
  const before = await controls(), warned = await says(P + ".form", LATE);
  await as(0);
  const updated = await not(P + ".form", LATE);
  await sleep(300);
  const after = await controls();
  ok("HB-form-phone", warned && updated && before[0] > 0 && before[3] > 0 && before[3] < 568 && js(before) === js(after), "a phone, at the foot of the form: the host is updated and the controls stay put", { before, after });
  await K.send("Emulation.clearDeviceMetricsOverride");
  await as(21);
  await until(`document.querySelector("${P}.form").innerText.includes(${js(LATE)})`, 15000);
  await press(button(P + ".form", "Post")); await until(`/Pack a torch/.test(document.querySelector("#board-page .b-main .instr")?.innerText)`, 10000);
  ok("HB-thread", await says(P + ".reply", LINE), "…and its thread says so, under the reply", await text(P));
  // (done, and opened from the list: a reply opens it again, so it says so there too)
  await press(button(P + ".head", "Mark done")); if (await seen(`!!document.querySelector("#board-page .b-main .ending button")`, 2000)) await press(`document.querySelector("#board-page .b-main .ending button")`);
  await until(`!!${button(P + ".head", "Open again")}`, 10000); await sleep(300);
  const done = (await text(P + ".reply")).includes(LINE);
  await ev(`([...document.querySelectorAll("#board-page .b-chips button")].find((b) => b.textContent.trim() === "Done").click(), true)`);
  await until(`!!document.querySelector("#board-page .threads .th")`); await ev(`(document.querySelector("#board-page .threads .th").click(), true)`); await sleep(500);
  const listed = await says(P + ".reply", LINE, 5000);
  await press(button(P + ".head", "Open again")); await until(`!!${button(P + ".head", "Mark done")}`, 10000); await sleep(300);
  ok("HB-done", done && listed && (await text(P + ".reply")).includes(LINE), "…also of a thread that's done, and one opened again", { done, listed, now: await text(P + ".reply") });
  await ev(`([...document.querySelectorAll("#board-page .b-chips button")].find((b) => b.textContent.trim() === "All").click(), true)`); await until(`!!document.querySelector("#board-page .threads .th")`);

  // ---- the host becomes a later one with the thread open, and the earlier one again: said and unsaid by itself, and nothing moves
  const box0 = await places();
  await as(0);
  ok("HB-had", await not(P + ".reply", LINE), "the host is updated: it has the post, and its thread says nothing any more", await text(P + ".reply"));
  await as(21);
  const back = await says(P + ".reply", LINE, 15000), box1 = await places();
  // (forgotten in another tab, the thread open here; and there again)
  const kept = await ev(`localStorage.getItem("sb-hosts-v1")`), hosts = (v) => ev(`(localStorage.setItem("sb-hosts-v1", ${js("V")}), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`.replace(js("V"), js(v)));
  await hosts("[]");
  ok("HB-forgotten", await not(P + ".reply", LINE, 5000), "the host forgotten in another tab: nothing is said of it any more", await text(P + ".reply"));
  await hosts(kept); await until(ON, 60000);
  await as(0);
  const gone = await not(P + ".reply", LINE), box2 = await places();
  ok("HB-live", back && gone && !box0.includes("false") && box0 === box1 && box1 === box2, "the same page, the host rolled back and updated: said, then gone by itself, and the box stays where it is, in a narrow window and on a phone too, with the line all to be seen", { back, gone, box: [box0, box1, box2] });
});
